import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import '../core/networking/api_client.dart';
import './auth_service.dart';
import './local_notification_service.dart';

/// Global Real-Time SSE & Notification Event Service for AdhocX Vendor App.
/// Manages:
/// 1. Persistent SSE event stream connection for live booking/trip updates.
/// 2. Broadcast streams for requirement fulfillment, trip lifecycle, chat & notifications.
/// 3. Deduplication of overlapping FCM + SSE notifications.
class GlobalDispatchOverlayService {
  GlobalDispatchOverlayService._();
  static final GlobalDispatchOverlayService instance =
      GlobalDispatchOverlayService._();

  http.Client? _sseClient;
  StreamSubscription<String>? _sseSubscription;
  Timer? _reconnectTimer;
  bool _isListening = false;
  String? _lastBaseUrl;
  String? _lastToken;
  String? _lastChannel;
  int _reconnectAttempts = 0;
  static const int _maxBackoffShift = 4;
  bool _isPaymentFlowActive = false;

  String? activeChatTripId;
  final Map<String, DateTime> _recentNotificationKeys = {};

  final StreamController<Map<String, dynamic>> _tripChatController =
      StreamController<Map<String, dynamic>>.broadcast();
  final StreamController<Map<String, dynamic>> _tripRealtimeController =
      StreamController<Map<String, dynamic>>.broadcast();
  final StreamController<Map<String, dynamic>> _notificationEventsController =
      StreamController<Map<String, dynamic>>.broadcast();

  Stream<Map<String, dynamic>> get tripChatStream => _tripChatController.stream;
  Stream<Map<String, dynamic>> get tripRealtimeStream =>
      _tripRealtimeController.stream;
  Stream<Map<String, dynamic>> get notificationEventsStream =>
      _notificationEventsController.stream;

  void emitTripRealtimeEvent(String event, Map<String, dynamic> payload) {
    if (!_tripRealtimeController.isClosed) {
      _tripRealtimeController.add({'event': event, ...payload});
    }
  }

  static ({String event, Map<String, dynamic> payload}) unwrapSseFrame(
    String currentEvent,
    Map<String, dynamic> decoded,
  ) {
    final innerEvent = decoded['event']?.toString().trim();
    final innerPayload = decoded['payload'];
    final resolvedEvent = (currentEvent == 'message' || currentEvent.isEmpty) &&
            innerEvent != null &&
            innerEvent.isNotEmpty
        ? innerEvent
        : currentEvent;
    final resolvedPayload = innerPayload is Map
        ? Map<String, dynamic>.from(innerPayload)
        : decoded;
    return (event: resolvedEvent, payload: resolvedPayload);
  }

  bool markNotificationHandled(String key) {
    final now = DateTime.now();
    _recentNotificationKeys
        .removeWhere((_, ts) => now.difference(ts).inSeconds > 15);
    if (_recentNotificationKeys.containsKey(key)) return false;
    _recentNotificationKeys[key] = now;
    return true;
  }

  bool get isListening => _isListening;
  bool get isPaymentFlowActive => _isPaymentFlowActive;

  void pauseForPaymentFlow() {
    _isPaymentFlowActive = true;
    debugPrint('⏸️ [SSE] Paused for payment flow');
  }

  void resumeAfterPaymentFlow() {
    _isPaymentFlowActive = false;
    _reconnectAttempts = 0;
    debugPrint('▶️ [SSE] Resumed after payment flow');
    if (_isListening) {
      _connectSseStream();
    }
  }

  void startRealtimeListener({
    required String apiBaseUrl,
    required String authToken,
    String? channel,
  }) {
    final normalizedChannel = channel ?? 'events';
    final currentChannel = _lastChannel ?? 'events';
    if (_isListening &&
        _lastBaseUrl == apiBaseUrl &&
        _lastToken == authToken &&
        currentChannel == normalizedChannel &&
        _sseSubscription != null) {
      return;
    }
    _lastBaseUrl = apiBaseUrl;
    _lastToken = authToken;
    _lastChannel = channel;
    _reconnectAttempts = 0;
    _isListening = true;
    _connectSseStream();
  }

  void _connectSseStream() async {
    if (!_isListening || _lastBaseUrl == null || _lastToken == null) return;
    if (_isPaymentFlowActive) return;

    _reconnectTimer?.cancel();
    _sseSubscription?.cancel();
    _sseClient?.close();

    final targetChannel = _lastChannel ?? 'events';
    try {
      final freshToken = await ApiClient.instance.getToken();
      if (freshToken != null && freshToken.isNotEmpty) {
        _lastToken = freshToken;
      }
    } catch (_) {}
    final uri =
        Uri.parse('$_lastBaseUrl/notifications/events?channel=$targetChannel');

    try {
      _sseClient = http.Client();
      final request = http.Request('GET', uri)
        ..headers['Authorization'] = 'Bearer $_lastToken'
        ..headers['Accept'] = 'text/event-stream'
        ..headers['Cache-Control'] = 'no-cache';

      final response = await _sseClient!.send(request);

      if (response.statusCode == 200) {
        debugPrint(
            '🟢 [SSE STREAM CONNECTED] Listening on channel: $targetChannel');
        _reconnectAttempts = 0;
        String buffer = '';

        _sseSubscription = response.stream
            .transform(utf8.decoder)
            .listen(
              (chunk) {
                buffer += chunk.replaceAll('\r\n', '\n');
                while (buffer.contains('\n\n')) {
                  final index = buffer.indexOf('\n\n');
                  final message = buffer.substring(0, index);
                  buffer = buffer.substring(index + 2);
                  _processSseMessage(message);
                }
              },
              onError: (err) {
                debugPrint(
                    '⚠️ [SSE STREAM NOTICE] Connection dropped: $err. Reconnecting...');
                _scheduleSseReconnect();
              },
              onDone: () {
                debugPrint(
                    'ℹ️ [SSE STREAM CLOSED] Stream ended. Reconnecting...');
                _scheduleSseReconnect();
              },
              cancelOnError: true,
            );
      } else if (response.statusCode == 401) {
        final refreshed = await ApiClient.instance.attemptTokenRefresh();
        if (refreshed) {
          final updated = await ApiClient.instance.getToken();
          if (updated != null && updated.isNotEmpty) {
            _lastToken = updated;
          }
          _reconnectAttempts = 0;
          _scheduleSseReconnect(delaySeconds: 1);
        } else {
          _isListening = false;
        }
      } else {
        _scheduleSseReconnect(delaySeconds: 5);
      }
    } catch (e) {
      debugPrint('⚠️ [SSE CONNECT EXCEPTION] $e. Retrying...');
      _scheduleSseReconnect(delaySeconds: 4);
    }
  }

  void _processSseMessage(String rawMessage) {
    String currentEvent = 'message';
    String dataContent = '';

    final lines = rawMessage.split('\n');
    for (final line in lines) {
      if (line.startsWith('event:')) {
        currentEvent = line.substring(6).trim();
      } else if (line.startsWith('data:')) {
        final d = line.substring(5).trim();
        dataContent += (dataContent.isEmpty ? '' : '\n') + d;
      }
    }

    if (dataContent.isNotEmpty) {
      try {
        final decoded = jsonDecode(dataContent);
        if (decoded is Map<String, dynamic>) {
          final unwrapped = unwrapSseFrame(currentEvent, decoded);
          if (unwrapped.event == 'heartbeat') return;
          handleRealtimeDispatchEvent(unwrapped.event, unwrapped.payload);
        }
      } catch (e) {
        debugPrint('⚠️ [SSE JSON PARSE ERROR] $e');
      }
    }
  }

  void _scheduleSseReconnect({int delaySeconds = 3}) {
    if (!_isListening || _isPaymentFlowActive) return;
    final shift = _reconnectAttempts.clamp(0, _maxBackoffShift);
    _reconnectAttempts++;
    final backoffDelay = (delaySeconds * (1 << shift)).clamp(3, 30);
    _reconnectTimer?.cancel();
    _reconnectTimer = Timer(Duration(seconds: backoffDelay), () {
      if (_isListening && !_isPaymentFlowActive) {
        _connectSseStream();
      }
    });
  }

  void stopRealtimeListener() {
    _isListening = false;
    _isPaymentFlowActive = false;
    _reconnectAttempts = 0;
    _reconnectTimer?.cancel();
    _sseSubscription?.cancel();
    _sseClient?.close();
    _sseClient = null;
  }

  void clearCachedState() {
    _recentNotificationKeys.clear();
    activeChatTripId = null;
  }

  void _handleTripChatEvent(Map<String, dynamic> payload) {
    final tripId = payload['tripId']?.toString() ?? '';
    final senderId = payload['senderId']?.toString() ?? '';
    final myUserId = AuthService.instance.currentUser?.id ?? '';
    final messageId = payload['id']?.toString() ??
        payload['messageId']?.toString() ??
        '${tripId}_${payload['createdAt'] ?? payload['text']}';

    if (!_tripChatController.isClosed) {
      _tripChatController.add(payload);
    }

    if (senderId.isNotEmpty && myUserId.isNotEmpty && senderId == myUserId) {
      return;
    }
    if (tripId.isNotEmpty && activeChatTripId == tripId) {
      return;
    }

    final dedupKey = 'chat:$messageId';
    if (!markNotificationHandled(dedupKey)) {
      return;
    }

    final senderName = payload['senderName']?.toString() ??
        payload['otherPartyName']?.toString() ??
        'Driver Message';
    final text = payload['text']?.toString() ??
        payload['body']?.toString() ??
        'New message';
    final title =
        payload['title']?.toString() ?? 'New message from $senderName';

    LocalNotificationService.instance.showOperationalNotification(
      title: title,
      body: text,
      payload: jsonEncode({
        ...payload,
        'type': 'TRIP_CHAT_MESSAGE',
        'tripId': tripId,
        'route': tripId.isNotEmpty ? '/trips/$tripId/chat' : '/trips/chat',
      }),
    );
  }

  void handleRealtimeDispatchEvent(
      String event, Map<String, dynamic> payload) {
    if (event == 'heartbeat') return;
    switch (event) {
      case 'CHAT_MESSAGE':
      case 'TRIP_CHAT_MESSAGE':
        _handleTripChatEvent(payload);
        break;
      case 'ASSIGNMENT_CONFIRMED':
      case 'TRIP_COMPLETED':
      case 'TRIP_CANCELLED':
      case 'TRIP_STARTED':
      case 'TRIP_ARRIVED':
      case 'TRIP_DRIVER_ARRIVED':
      case 'TRIP_ASSIGNED':
      case 'TRIP_GEOFENCE_UPDATE':
      case 'PICKUP_NEARBY_100M':
      case 'DROP_NEARBY_100M':
      case 'STOP_REACHED_100M':
      case 'POST_OTP_CANCEL_LOCKED':
      case 'TRIP_ROUTE_UPDATED':
        emitTripRealtimeEvent(event, payload);
        break;
      case 'NEW_NOTIFICATION':
        if (!_notificationEventsController.isClosed) {
          _notificationEventsController.add({'event': event, ...payload});
        }
        final type = payload['type']?.toString();
        final data = payload['data'] as Map<String, dynamic>?;
        final dataType = data?['type']?.toString() ?? type;
        if (dataType == 'TRIP_CHAT_MESSAGE' || dataType == 'CHAT_MESSAGE') {
          _handleTripChatEvent({
            ...(data ?? const {}),
            'title': payload['title'],
            'body': payload['body'],
            'text': data?['text'] ?? payload['body'],
            'id': data?['messageId'] ?? payload['id'],
          });
          break;
        }
        const realtimeTripTypes = {
          'TRIP_STATUS',
          'TRIP_ASSIGNED',
          'TRIP_STARTED',
          'TRIP_COMPLETED',
          'TRIP_ARRIVED',
          'WALLET_UPDATE',
          'PICKUP_NEARBY_100M',
          'DROP_NEARBY_100M',
          'STOP_REACHED_100M',
          'TRIP_ROUTE_UPDATED',
          'TRIP_DRIVER_ARRIVED',
          'TRIP_CANCELLED',
          'POST_OTP_CANCEL_LOCKED',
          'KYC_APPROVED',
          'KYC_REJECTED',
          'TICKET_STATUS_UPDATED',
        };
        if (realtimeTripTypes.contains(dataType) ||
            realtimeTripTypes.contains(type)) {
          if (dataType != null || type != null) {
            emitTripRealtimeEvent(dataType ?? type!, data ?? payload);
          }
        }
        final title = payload['title']?.toString() ?? 'AdhocX Notification';
        final body = payload['body']?.toString() ??
            payload['message']?.toString() ??
            'You have a new update';
        final dedupKey = (data?['notificationKey'] ??
                payload['notificationKey'] ??
                data?['messageId'] ??
                payload['id'] ??
                '${dataType ?? type ?? 'SSE'}:${data?['tripId'] ?? ''}:$title:$body')
            .toString();
        if (markNotificationHandled(dedupKey)) {
          LocalNotificationService.instance.showOperationalNotification(
            title: title,
            body: body,
            payload: jsonEncode(data ?? payload),
          );
        }
        break;
      case 'REQUIREMENT_FULFILLMENT_UPDATED':
      case 'REQUIREMENT_DISPATCHING':
      case 'REQUIREMENT_NO_DRIVERS':
      case 'REQUIREMENT_MANUAL_QUEUE':
      case 'REQUIREMENT_PARTIAL_EXHAUSTION':
      case 'REQUIREMENT_AUTO_CANCELLED':
      case 'WALLET_REFUNDED':
      case 'SCHEDULED_RIDE_DISPATCH_ALERT':
      case 'SCHEDULED_RIDE_DISPATCHING':
      case 'EMERGENCY_SOS_ACTIVE':
      case 'TICKET_STATUS_UPDATED':
        emitTripRealtimeEvent(event, payload);
        if (!_notificationEventsController.isClosed) {
          _notificationEventsController.add({'event': event, ...payload});
        }
        break;
      default:
        break;
    }
  }
}
