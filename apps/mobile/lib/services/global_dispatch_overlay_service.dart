import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_overlay_window/flutter_overlay_window.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:permission_handler/permission_handler.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../routes/app_routes.dart';
import '../core/networking/api_client.dart';
import '../theme/app_colors.dart';
import '../theme/app_radius.dart';
import '../theme/app_spacing.dart';
import '../theme/app_typography.dart';
import '../utils/dispatch_sound_player.dart';
import '../utils/vehicle_utils.dart';
import './auth_service.dart';
import './driver_service.dart';
import './local_notification_service.dart';
import './offer_dedup_store.dart';
import '../presentation/corporate_ets/logic/corporate_ets_coordinator.dart';

/// Global Dispatch Overlay Service for AdhocX Driver App.
/// Decoupled singleton that manages:
/// 1. Real-time SSE event stream connection for sub-50ms dispatch alerts.
/// 2. Presenting incoming trip offers anywhere across the app via [rootNavigatorKey].
/// 3. Cross-platform audible and haptic dispatch chime alerts.
/// 4. Android SYSTEM_ALERT_WINDOW ("Display over other apps") permission flow.
/// 5. Assistive Floating Bubble & Bottom Sheet Overlay over other apps.
class GlobalDispatchOverlayService {
  GlobalDispatchOverlayService._();
  static final GlobalDispatchOverlayService instance = GlobalDispatchOverlayService._();

  static const MethodChannel _foregroundChannel = MethodChannel('com.adhocx.app/foreground');

  bool _isShowingOffer = false;
  bool _isInAppOfferSheet = false;
  String? _activeOfferId;
  Map<String, dynamic>? _activeOverlayOfferData;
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

  bool _isBubbleActive = false;
  StreamSubscription? _overlayActionSub;
  _OverlayLifecycleObserver? _appResumeObserver;
  Map<String, dynamic>? _lastActiveTrip;
  List<Map<String, dynamic>> _lastOffers = [];

  String? activeChatTripId;
  final Map<String, DateTime> _recentNotificationKeys = {};

  /// offerId -> timestamp of the last time an offer surface was presented.
  /// Used to deduplicate overlapping FCM + SSE triggers for the same offer.
  final Map<String, DateTime> _recentOfferPresentations = {};

  /// offerIds that already reached a terminal UI state (accepted / declined /
  /// expired / dismissed). Late duplicate FCM/SSE payloads for these ids must
  /// never resurrect the offer UI or restart the alert.
  final Set<String> _closedOfferIds = {};
  final Set<String> _inFlightOfferIds = {};
  static const Duration _offerDedupWindow = Duration(seconds: 60);

  bool isOfferClosedSync(String offerId) =>
      offerId.isNotEmpty && _closedOfferIds.contains(offerId);

  void registerOfferScreenOpen(String offerId) {
    final clean = offerId.trim();
    if (clean.isEmpty) return;
    _isShowingOffer = true;
    _isInAppOfferSheet = true;
    _activeOfferId = clean;
    _recentOfferPresentations[clean] = DateTime.now();
  }

  /// Broadcast whenever the active offer is dismissed so full-page offer
  /// screens can auto-close instantly (ringing already stopped by caller).
  final StreamController<Map<String, dynamic>> _offerDismissedController =
      StreamController<Map<String, dynamic>>.broadcast();
  Stream<Map<String, dynamic>> get onOfferDismissed =>
      _offerDismissedController.stream;

  void _emitOfferDismissed(String? offerId, String reason) {
    if (_offerDismissedController.isClosed) return;
    _offerDismissedController.add({'offerId': offerId, 'reason': reason});
  }

  void _pruneOfferDedupe() {
    final now = DateTime.now();
    _recentOfferPresentations.removeWhere(
        (_, ts) => now.difference(ts) > const Duration(minutes: 10));
    if (_closedOfferIds.length > 500) _closedOfferIds.clear();
  }
  final StreamController<Map<String, dynamic>> _tripChatController = StreamController<Map<String, dynamic>>.broadcast();
  final StreamController<Map<String, dynamic>> _tripRealtimeController = StreamController<Map<String, dynamic>>.broadcast();
  final StreamController<Map<String, dynamic>> _notificationEventsController = StreamController<Map<String, dynamic>>.broadcast();

  Stream<Map<String, dynamic>> get tripChatStream => _tripChatController.stream;
  Stream<Map<String, dynamic>> get tripRealtimeStream => _tripRealtimeController.stream;
  Stream<Map<String, dynamic>> get notificationEventsStream => _notificationEventsController.stream;

  void emitTripRealtimeEvent(String event, Map<String, dynamic> payload) {
    if (!_tripRealtimeController.isClosed) {
      _tripRealtimeController.add({'event': event, ...payload});
    }
  }

  /// Unwraps NestJS `@Sse()` `{channel, event, payload, timestamp}` frames when
  /// the server omits an explicit `event:` line (so `currentEvent` is `'message'`),
  /// or when the event wrapper carries a nested `payload` map.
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

  /// Returns true the first time a notification key is seen within a 15s window (prevents FCM+SSE double-chime).
  bool markNotificationHandled(String key) {
    final now = DateTime.now();
    _recentNotificationKeys.removeWhere((_, ts) => now.difference(ts).inSeconds > 15);
    if (_recentNotificationKeys.containsKey(key)) return false;
    _recentNotificationKeys[key] = now;
    return true;
  }

  bool get isShowingOffer => _isShowingOffer;
  String? get activeOfferId => _activeOfferId;
  bool get isListening => _isListening;
  bool get isPaymentFlowActive => _isPaymentFlowActive;
  bool get isBubbleActive => _isBubbleActive;

  /// Call this when entering a payment flow (Razorpay, wallet top-up) to
  /// prevent SSE reconnect loops from flooding the network.
  void pauseForPaymentFlow() {
    _isPaymentFlowActive = true;
    debugPrint('⏸️ [SSE] Paused for payment flow');
  }

  /// Resume SSE after payment flow completes or is cancelled.
  void resumeAfterPaymentFlow() {
    _isPaymentFlowActive = false;
    _reconnectAttempts = 0;
    debugPrint('▶️ [SSE] Resumed after payment flow');
    if (_isListening) {
      _connectSseStream();
    }
  }

  /// Starts the persistent Real-Time Server-Sent Events (SSE) listener for driver dispatches.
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
    if (_isPaymentFlowActive) return; // Don't reconnect during payment flows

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
    final uri = Uri.parse('$_lastBaseUrl/notifications/events?channel=$targetChannel');

    try {
      _sseClient = http.Client();
      final request = http.Request('GET', uri)
        ..headers['Authorization'] = 'Bearer $_lastToken'
        ..headers['Accept'] = 'text/event-stream'
        ..headers['Cache-Control'] = 'no-cache';

      final response = await _sseClient!.send(request);

      if (response.statusCode == 200) {
        debugPrint('🟢 [SSE STREAM CONNECTED] Listening on channel: $targetChannel');
        _reconnectAttempts = 0; // Reset on successful connection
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
                debugPrint('⚠️ [SSE STREAM NOTICE] Connection dropped: $err. Reconnecting...');
                _scheduleSseReconnect();
              },
              onDone: () {
                debugPrint('ℹ️ [SSE STREAM CLOSED] Stream ended. Reconnecting in 3s...');
                _scheduleSseReconnect();
              },
              cancelOnError: true,
            );
      } else if (response.statusCode == 401) {
        debugPrint('🔐 [SSE HTTP 401] Refreshing JWT before reconnecting...');
        final refreshed = await ApiClient.instance.attemptTokenRefresh();
        if (refreshed) {
          final updated = await ApiClient.instance.getToken();
          if (updated != null && updated.isNotEmpty) {
            _lastToken = updated;
          }
          _reconnectAttempts = 0;
          _scheduleSseReconnect(delaySeconds: 1);
        } else {
          debugPrint('🛑 [SSE HTTP 401] Token refresh failed; pausing SSE listener.');
          _isListening = false;
        }
      } else {
        debugPrint('⚠️ [SSE HTTP ERROR] Status ${response.statusCode}. Reconnecting in 5s...');
        _scheduleSseReconnect(delaySeconds: 5);
      }
    } catch (e) {
      debugPrint('⚠️ [SSE CONNECT EXCEPTION] $e. Retrying in 4s...');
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
        debugPrint('⚠️ [SSE JSON PARSE ERROR] $e on raw data: $dataContent');
      }
    }
  }

  void _scheduleSseReconnect({int delaySeconds = 3}) {
    if (!_isListening || _isPaymentFlowActive) return;
    final shift = _reconnectAttempts.clamp(0, _maxBackoffShift);
    _reconnectAttempts++;
    // Exponential backoff: 3s, 6s, 12s, 24s, 30s... never stops while listening
    final backoffDelay = (delaySeconds * (1 << shift)).clamp(3, 30);
    _reconnectTimer?.cancel();
    _reconnectTimer = Timer(Duration(seconds: backoffDelay), () {
      if (_isListening && !_isPaymentFlowActive) {
        _connectSseStream();
      }
    });
  }

  /// Stop listening to real-time events (e.g. when driver toggles OFFLINE)
  void stopRealtimeListener() {
    _isListening = false;
    _isPaymentFlowActive = false;
    _reconnectAttempts = 0;
    _reconnectTimer?.cancel();
    _sseSubscription?.cancel();
    _sseClient?.close();
    _sseClient = null;
    debugPrint('⚪ [SSE STREAM STOPPED] Disconnected driver event stream');
  }

  /// Starts the Android Assistive Floating Bubble that draws over other apps.
  /// Remains visible until the driver toggles OFFLINE.
  Future<void> startAssistiveBubble() async {
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return;
    try {
      final isGranted = await FlutterOverlayWindow.isPermissionGranted();
      if (isGranted != true) {
        debugPrint('⚠️ [OverlayService] SYSTEM_ALERT_WINDOW permission not granted yet');
        return;
      }

      final isActive = await FlutterOverlayWindow.isActive();
      if (!isActive) {
        // Compute pixel size for initial showOverlay because Android WindowSetup treats width & height as raw pixels.
        // On modern screens (e.g. 2.75x - 3.5x density), 72 dp = ~198-252 raw pixels.
        final pixelRatio = WidgetsBinding.instance.platformDispatcher.views.firstOrNull?.devicePixelRatio ?? 3.0;
        final bubblePixels = (72 * pixelRatio).round();

        await FlutterOverlayWindow.showOverlay(
          height: bubblePixels,
          width: bubblePixels,
          enableDrag: true,
          overlayTitle: 'AdhocX Driver Online',
          overlayContent: 'Assistive floating bubble is active',
          flag: OverlayFlag.defaultFlag,
          alignment: OverlayAlignment.bottomRight,
          visibility: NotificationVisibility.visibilityPublic,
          positionGravity: PositionGravity.auto,
          startPosition: const OverlayPosition(0, 150),
        );

        // Immediately ensure standard dp size via resizeOverlay (which uses dpToPx on native Android):
        await FlutterOverlayWindow.resizeOverlay(72, 72, true);
      }
      _isBubbleActive = true;
      _listenToOverlayActions();
      _ensureAppResumeObserver();

      // Proactively sync driver metadata & current theme to overlay
      try {
        final prefs = await SharedPreferences.getInstance();
        final storedTheme = prefs.getString('app_theme_mode') ?? 'light';
        final currentUser = AuthService.instance.currentUser;
        await FlutterOverlayWindow.shareData(jsonEncode({
          'type': 'METADATA_UPDATE',
          'driverName': currentUser?.fullName,
          'isFleetDriver': currentUser?.isFleetDriver == true,
          'themeMode': storedTheme,
        }));
      } catch (_) {}

      // Proactively sync latest state to overlay
      if (_lastActiveTrip != null) {
        await syncActiveTripToBubble(_lastActiveTrip);
      }
      if (_lastOffers.isNotEmpty) {
        await syncOffersToBubble(_lastOffers);
      }
      debugPrint('🟢 [OverlayService] Assistive floating bubble activated');
    } catch (e) {
      debugPrint('⚠️ [OverlayService] Failed to start assistive bubble: $e');
    }
  }

  void _ensureAppResumeObserver() {
    if (_appResumeObserver != null) return;
    _appResumeObserver = _OverlayLifecycleObserver(
      onStateChanged: (state) async {
        if (state == AppLifecycleState.resumed) {
          await collapseBottomSheetIfOpen();
        }
      },
    );
    WidgetsBinding.instance.addObserver(_appResumeObserver!);
  }

  /// Automatically slides down the overlay bottom sheet back to the compact
  /// floating ball whenever the driver opens or returns to the main app.
  Future<void> collapseBottomSheetIfOpen() async {
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return;
    try {
      final isActive = await FlutterOverlayWindow.isActive()
          .timeout(const Duration(milliseconds: 300), onTimeout: () => false);
      if (isActive) {
        await FlutterOverlayWindow.shareData(jsonEncode({
          'type': 'APP_OPENED_COLLAPSE_SHEET',
        }));
      }
    } catch (_) {}
  }

  /// Closes and destroys the Android Assistive Floating Bubble (when driver goes OFFLINE).
  Future<void> stopAssistiveBubble() async {
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return;
    try {
      _overlayActionSub?.cancel();
      _overlayActionSub = null;
      if (_appResumeObserver != null) {
        WidgetsBinding.instance.removeObserver(_appResumeObserver!);
        _appResumeObserver = null;
      }
      _isBubbleActive = false;
      final isActive = await FlutterOverlayWindow.isActive()
          .timeout(const Duration(seconds: 2), onTimeout: () => false);
      if (isActive) {
        await FlutterOverlayWindow.closeOverlay()
            .timeout(const Duration(seconds: 2));
      }
      debugPrint('⚪ [OverlayService] Assistive floating bubble closed');
    } catch (e) {
      debugPrint('⚠️ [OverlayService] Error closing overlay: $e');
    }
  }

  /// Syncs active ongoing trip details to the floating assistive bubble and bottom sheet
  Future<void> syncActiveTripToBubble(Map<String, dynamic>? tripData) async {
    _lastActiveTrip = tripData;
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return;
    try {
      final isOverlayActive = await FlutterOverlayWindow.isActive();
      if (isOverlayActive) {
        final driverName = AuthService.instance.currentUser?.fullName;
        if (tripData != null) {
          await FlutterOverlayWindow.shareData(jsonEncode({
            'type': 'ACTIVE_TRIP_UPDATE',
            'trip': tripData,
            'driverName': driverName,
          }));
        } else {
          await FlutterOverlayWindow.shareData(jsonEncode({
            'type': 'TRIP_COMPLETED',
            'driverName': driverName,
          }));
        }
      }
    } catch (_) {}
  }

  /// Proactively syncs current theme mode to the Android assistive bubble overlay.
  Future<void> syncThemeToBubble(String mode) async {
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return;
    try {
      final isOverlayActive = await FlutterOverlayWindow.isActive();
      if (isOverlayActive) {
        await FlutterOverlayWindow.shareData(jsonEncode({
          'type': 'METADATA_UPDATE',
          'themeMode': mode,
        }));
      }
    } catch (_) {}
  }

  /// Syncs list of available incoming ride opportunities to the overlay bottom sheet
  Future<void> syncOffersToBubble(List<dynamic> offers) async {
    _lastOffers = offers.map((o) => Map<String, dynamic>.from(o as Map)).toList();
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return;
    try {
      final isOverlayActive = await FlutterOverlayWindow.isActive();
      if (isOverlayActive) {
        final driverName = AuthService.instance.currentUser?.fullName;
        await FlutterOverlayWindow.shareData(jsonEncode({
          'type': 'OFFERS_LIST_UPDATE',
          'offers': _lastOffers,
          'driverName': driverName,
        }));
      }
    } catch (_) {}
  }

  Future<void> _bringAppToFront() async {
    try {
      await _foregroundChannel.invokeMethod('bringToFront');
    } catch (e) {
      debugPrint('⚠️ [Foreground Channel] Error bringing app to front: $e');
    }
  }

  void _listenToOverlayActions() {
    _overlayActionSub?.cancel();
    _overlayActionSub = FlutterOverlayWindow.overlayListener.listen((data) async {
      if (data == null) return;
      try {
        final decoded = data is Map ? Map<String, dynamic>.from(data) : jsonDecode(data.toString());
        final action = decoded['action']?.toString();
        final offerId = decoded['offerId']?.toString();

        debugPrint('📲 [OverlayAction Received] Action: $action | OfferId: $offerId');

        if (action == 'REQUEST_STATE_SYNC') {
          // 0. Send driver metadata & theme
          try {
            final currentUser = AuthService.instance.currentUser;
            final driverName = currentUser?.fullName;
            final prefs = await SharedPreferences.getInstance();
            final storedTheme = prefs.getString('app_theme_mode') ?? 'light';
            await FlutterOverlayWindow.shareData(jsonEncode({
              'type': 'METADATA_UPDATE',
              'driverName': driverName,
              'themeMode': storedTheme,
              'isFleetDriver': currentUser?.isFleetDriver ?? false,
            }));
          } catch (_) {}

          // 1. Send active trip state
          if (_lastActiveTrip != null) {
            await FlutterOverlayWindow.shareData(jsonEncode({
              'type': 'ACTIVE_TRIP_UPDATE',
              'trip': _lastActiveTrip,
            }));
          } else {
            await FlutterOverlayWindow.shareData(jsonEncode({
              'type': 'TRIP_COMPLETED',
            }));
          }

          // 2. Send available offers
          if (_lastOffers.isNotEmpty) {
            await FlutterOverlayWindow.shareData(jsonEncode({
              'type': 'OFFERS_LIST_UPDATE',
              'offers': _lastOffers,
            }));
          } else {
            // Proactively query backend to populate offers and trips
            try {
              final trips = await DriverService.instance.getTrips();
              final activeTrip = trips.firstWhere(
                (t) =>
                    t['status'] == 'IN_PROGRESS' ||
                    t['status'] == 'ARRIVED' ||
                    t['status'] == 'ASSIGNED' ||
                    t['status'] == 'DRIVER_ASSIGNED',
                orElse: () => null,
              );
              if (activeTrip != null) {
                _lastActiveTrip = Map<String, dynamic>.from(activeTrip as Map);
                await FlutterOverlayWindow.shareData(jsonEncode({
                  'type': 'ACTIVE_TRIP_UPDATE',
                  'trip': _lastActiveTrip,
                }));
              }

              final rawOffers = await DriverService.instance.getOffers();
              _lastOffers = rawOffers.map((o) => Map<String, dynamic>.from(o as Map)).toList();
              await FlutterOverlayWindow.shareData(jsonEncode({
                'type': 'OFFERS_LIST_UPDATE',
                'offers': _lastOffers,
              }));
            } catch (_) {}
          }
        } else if (action == 'OFFER_ACTION_COMPLETED' && offerId != null) {
          final outcome = decoded['outcome']?.toString();
          _lastOffers.removeWhere((o) => (o['id'] ?? o['offerId'])?.toString() == offerId);
          _closedOfferIds.add(offerId);
          unawaited(OfferDedupStore.markClosed(offerId));
          DriverService.instance.invalidateCache(offers: true, trips: outcome == 'accepted');
          syncOffersToBubble(_lastOffers);
          if (_activeOfferId == offerId) {
            _isShowingOffer = false;
            _isInAppOfferSheet = false;
            _activeOfferId = null;
            _activeOverlayOfferData = null;
            _emitOfferDismissed(offerId, 'overlay-action');
            DispatchSoundPlayer.stopAlert();
            unawaited(
              LocalNotificationService.instance
                  .cancelIncomingRideNotification(offerId),
            );
          }
          if (outcome == 'accepted') {
            DriverService.instance.notifyTripChanged(status: 'ASSIGNED');
            await _bringAppToFront();
            final navContext = rootNavigatorKey.currentContext;
            if (navContext != null && navContext.mounted) {
              navContext.go(AppRoutes.homeScreen);
            }
          }
        } else if (action == 'OFFER_EXPIRED' || action == 'DISMISS_OFFER') {
          DispatchSoundPlayer.stopAlert();
          dismissCurrentOffer(offerId: offerId);
        } else if (action == 'OPEN_TRIP_IN_APP') {
          final tripId = decoded['tripId']?.toString();
          await _bringAppToFront();
          if (tripId != null) {
            final navContext = rootNavigatorKey.currentContext;
            if (navContext != null && navContext.mounted) {
              navContext.push('/trips/$tripId');
            }
          }
        } else if (action == 'BRING_APP_TO_FRONT') {
          await _bringAppToFront();
        }
      } catch (e) {
        debugPrint('⚠️ [OverlayAction Error] $e');
      }
    });
  }

  /// Display an incoming trip offer anywhere in the application.
  Future<bool?> showIncomingOffer(Map<String, dynamic> offerData) async {
    final offerId = (offerData['id'] ?? offerData['offerId']) as String? ?? '';
    final req = offerData['requirement'] as Map<String, dynamic>?;

    if (offerId.isNotEmpty) {
      if (_inFlightOfferIds.contains(offerId)) {
        debugPrint('🚫 [OverlayService] Dropping concurrent trigger for offer $offerId');
        return null;
      }
      _inFlightOfferIds.add(offerId);
    }

    try {
      // Deduplicate overlapping FCM + SSE triggers and suppress offers that
      // already reached a terminal state (accepted/declined/expired).
      if (offerId.isNotEmpty) {
        _pruneOfferDedupe();
        if (_closedOfferIds.contains(offerId) ||
            await OfferDedupStore.isClosed(offerId)) {
          _closedOfferIds.add(offerId);
          debugPrint('🚫 [OverlayService] Dropping offer $offerId: already closed');
          return null;
        }
        final lastPresented = _recentOfferPresentations[offerId];
        if (lastPresented != null &&
            DateTime.now().difference(lastPresented) < _offerDedupWindow) {
          debugPrint('🚫 [OverlayService] Dropping duplicate trigger for offer $offerId');
          return null;
        }
      }

      final isAppForegroundNow =
          WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed;
      if (offerId.isNotEmpty &&
          _isShowingOffer &&
          _activeOfferId == offerId &&
          (_isInAppOfferSheet || !isAppForegroundNow)) {
        return null;
      }

      if (!isAppForegroundNow && !(await OfferDedupStore.isDriverOnlineCached())) {
        debugPrint('🚫 [OverlayService] Dropping background offer $offerId: driver is offline');
        return null;
      }

      // Do not alert or open an offer that has already expired
      final rawStatus = offerData['status']?.toString().toUpperCase();
      if (rawStatus != null && rawStatus != 'SENT') {
        debugPrint('🚫 [OverlayService] Dropping incoming offer $offerId: non-pending status $rawStatus');
        return null;
      }
      final expiresAtStr = offerData['expiresAt']?.toString();
      if (expiresAtStr != null && expiresAtStr.isNotEmpty) {
        final expiresAt = DateTime.tryParse(expiresAtStr);
        if (expiresAt != null && !DateTime.now().isBefore(expiresAt)) {
          debugPrint('🚫 [OverlayService] Dropping expired incoming offer $offerId (expired at $expiresAtStr)');
          return null;
        }
      }

      // Keep an incoming offer aligned with the driver's registered category.
      // OPS_MANUAL offers are exempt: ops explicitly audited the assignment (including any
      // vehicle-mismatch override) before the offer was created.
      final isOpsManualOffer = offerData['source']?.toString() == 'OPS_MANUAL' ||
          offerData['manualOverride'] == true;
      if (!isOpsManualOffer) {
        final driverProf = AuthService.instance.currentUser?.driverProfile;
        final driverV = VehicleUtils.extractVehicleType(driverProf);
        final reqV = (req?['vehicleType'] ?? offerData['vehicleType'])?.toString();

        if (!VehicleUtils.isCompatible(driverVehicle: driverV, requiredVehicle: reqV)) {
          debugPrint('🚫 [OverlayService] Dropping incoming offer $offerId: vehicle mismatch (driver: $driverV, req: $reqV)');
          return null;
        }
      }

      _isShowingOffer = true;
      _activeOfferId = offerId;
      if (offerId.isNotEmpty) {
        _recentOfferPresentations[offerId] = DateTime.now();
      }
    } finally {
      if (offerId.isNotEmpty) {
        _inFlightOfferIds.remove(offerId);
      }
    }

    // 1. Trigger audible chime and repeating attention vibration
    DispatchSoundPlayer.playIncomingOfferAlert();

    final isAppForeground =
        WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed;
    final isFleetDriver = AuthService.instance.currentUser?.isFleetDriver == true;
    final pickup =
        LocalNotificationService.resolvePickupAddress(offerData) ??
            'Pickup location available';
    final rate = isFleetDriver ? '' : (offerData['offeredRate'] ?? req?['ratePerVehicle'] ?? '').toString();
    final bodyText = rate.isNotEmpty ? '₹$rate • Pickup: $pickup' : 'Pickup: $pickup';
    final payloadMap = {
      ...offerData,
      'type': 'TRIP_OFFER',
      'offerId': offerId,
      'id': offerId,
      'route': '/offers/$offerId',
    };
    final notificationFuture = isAppForeground
        ? null
        : LocalNotificationService.instance.showIncomingRideNotification(
            title: 'New Ride Requirement Available!',
            body: bodyText,
            payload: jsonEncode(payloadMap),
            offerId: offerId,
          );
    var offerDeliveredToOverlay = false;

    // Show one offer surface at a time: use the system overlay only while the app is backgrounded.
    try {
      if (!isAppForeground &&
          !kIsWeb &&
          defaultTargetPlatform == TargetPlatform.android) {
        var isOverlayActive = await FlutterOverlayWindow.isActive();
        if (!isOverlayActive) {
          await startAssistiveBubble();
          isOverlayActive = await FlutterOverlayWindow.isActive();
        }
        if (isOverlayActive) {
          await FlutterOverlayWindow.shareData(jsonEncode({
            'type': 'OFFER_RECEIVED',
            if (isFleetDriver) 'isFleetDriver': true,
            ...offerData,
          }));
          offerDeliveredToOverlay = true;
        }
      }
    } catch (e) {
      debugPrint('⚠️ [OverlayService] ShareData with floating bubble failed: $e');
    }

    if (notificationFuture != null) {
      await notificationFuture;
      if (offerDeliveredToOverlay) {
        await LocalNotificationService.instance
            .cancelIncomingRideNotification(offerId);
      }
    }

    // 4. Delivery receipt: the driver actually saw this offer (unseen expiries are not penalized)
    if (offerId.isNotEmpty) {
      unawaited(DriverService.instance.markOfferSeen(offerId));
    }

    if (!isAppForeground) {
      if (offerDeliveredToOverlay) {
        _isInAppOfferSheet = false;
        _activeOverlayOfferData = Map<String, dynamic>.from(offerData);
        debugPrint('ℹ️ [OverlayService] App is backgrounded: offer $offerId sent to the floating sheet');
      } else {
        _isShowingOffer = false;
        _isInAppOfferSheet = false;
        _activeOfferId = null;
        _activeOverlayOfferData = null;
        DispatchSoundPlayer.stopAlert();
        debugPrint('ℹ️ [OverlayService] App is backgrounded without an active floating overlay for offer $offerId');
      }
      return null;
    }

    _isInAppOfferSheet = true;
    _activeOverlayOfferData = null;

    // Foreground: dismiss any lingering overlay bottom sheet first so ONLY the
    // full-screen incoming trip page appears while the driver is in-app.
    if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
      try {
        if (await FlutterOverlayWindow.isActive()) {
          await FlutterOverlayWindow.shareData(jsonEncode({
            'type': 'DISMISS_OFFER',
            'offerId': offerId,
          }));
        }
      } catch (_) {}
    }

    final context = rootNavigatorKey.currentContext;
    if (context == null || !context.mounted) {
      _isShowingOffer = false;
      _activeOfferId = null;
      DispatchSoundPlayer.stopAlert();
      unawaited(
        LocalNotificationService.instance.showIncomingRideNotification(
          title: 'New Ride Requirement Available!',
          body: bodyText,
          payload: jsonEncode(payloadMap),
          offerId: offerId,
        ),
      );
      debugPrint('ℹ️ [OverlayService] No active app context for offer $offerId; relying on overlay/notification');
      return null;
    }

    // Foreground: take the driver straight to the full New Trip Offer page.
    // The page owns accept/decline/expiry and reports back via
    // dismissCurrentOffer() / onOfferDismissed.
    try {
      context.push('/offers/$offerId', extra: offerData);
      return null;
    } catch (e) {
      debugPrint('⚠️ [OverlayService] Failed to open offer page: $e');
      _isShowingOffer = false;
      _activeOfferId = null;
      DispatchSoundPlayer.stopAlert();
      return null;
    }
  }

  /// Programmatically dismiss the active dispatch offer (e.g. on wave timeout,
  /// remote cancellation, or the offer page closing itself after accept /
  /// decline / expiry). Always broadcasts [onOfferDismissed] first so any
  /// open offer UI auto-closes even when the service is not tracking a sheet.
  void dismissCurrentOffer({String? offerId, String reason = 'dismissed'}) {
    final effectiveId = offerId ?? _activeOfferId;
    if (effectiveId != null && effectiveId.isNotEmpty) {
      _closedOfferIds.add(effectiveId);
      unawaited(OfferDedupStore.markClosed(effectiveId));
      unawaited(
        LocalNotificationService.instance
            .cancelIncomingRideNotification(effectiveId),
      );
    }
    _emitOfferDismissed(effectiveId, reason);

    if (offerId != null && _activeOfferId != null && _activeOfferId != offerId) {
      return;
    }
    DispatchSoundPlayer.stopAlert();
    try {
      if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
        unawaited(
          Future.sync(() => FlutterOverlayWindow.shareData(jsonEncode({
            'type': 'DISMISS_OFFER',
            'offerId': effectiveId,
          }))).catchError((_) => null),
        );
      }
    } catch (_) {}
    if (!_isShowingOffer) {
      _activeOfferId = null;
      return;
    }

    final navState = rootNavigatorKey.currentState;
    if (_isInAppOfferSheet && navState != null && navState.canPop()) {
      navState.pop();
    }
    _isShowingOffer = false;
    _isInAppOfferSheet = false;
    _activeOfferId = null;
    _activeOverlayOfferData = null;
  }

  /// Promotes an active background overlay offer to the full-screen incoming
  /// offer screen when the driver returns to the foreground app before acting.
  Future<void> promotePendingOverlayOfferToForegroundIfAny() async {
    final pending = _activeOverlayOfferData;
    final offerId = (pending?['id'] ?? pending?['offerId'])?.toString() ?? '';
    if (pending == null || offerId.isEmpty || _isInAppOfferSheet) return;
    if (_closedOfferIds.contains(offerId) || await OfferDedupStore.isClosed(offerId)) {
      _activeOverlayOfferData = null;
      return;
    }
    _activeOverlayOfferData = null;
    _isShowingOffer = false;
    _activeOfferId = null;
    await showIncomingOffer(pending);
  }

  void _handleTripChatEvent(Map<String, dynamic> payload) {
    final tripId = payload['tripId']?.toString() ?? '';
    final senderId = payload['senderId']?.toString() ?? '';
    final myUserId = AuthService.instance.currentUser?.id ?? '';
    final messageId = payload['id']?.toString() ?? payload['messageId']?.toString() ?? '${tripId}_${payload['createdAt'] ?? payload['text']}';

    if (!_tripChatController.isClosed) {
      _tripChatController.add(payload);
    }

    // Never chime/banner for our own messages or when already looking at this exact chat room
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

    final senderName = payload['senderName']?.toString() ?? payload['otherPartyName']?.toString() ?? 'Trip Message';
    final text = payload['text']?.toString() ?? payload['body']?.toString() ?? 'New message';
    final title = payload['title']?.toString() ?? 'New message from $senderName';

    DispatchSoundPlayer.playNotificationChime(title: title, body: text, withVoice: false);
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

  /// Dispatches real-time SSE / WebSocket event to overlay service
  void handleRealtimeDispatchEvent(String event, Map<String, dynamic> payload) {
    if (event == 'heartbeat') return;
    debugPrint('🔔 [REALTIME DISPATCH EVENT] Event: "$event" | Payload ID: ${payload['id'] ?? payload['offerId']}');
    switch (event) {
      case 'OFFER_RECEIVED':
        emitTripRealtimeEvent(event, payload);
        showIncomingOffer(payload);
        break;
      case 'ASSIGNMENT_CONFIRMED':
        DriverService.instance.notifyTripChanged(
          tripId: payload['tripId']?.toString(),
          status: 'ASSIGNED',
        );
        emitTripRealtimeEvent(event, payload);
        syncActiveTripToBubble(payload);
        break;
      case 'CHAT_MESSAGE':
      case 'TRIP_CHAT_MESSAGE':
        _handleTripChatEvent(payload);
        break;
      case 'TRIP_COMPLETED':
      case 'TRIP_CANCELLED':
        DriverService.instance.notifyTripChanged(
          tripId: payload['tripId']?.toString(),
          status: event.replaceFirst('TRIP_', ''),
        );
        emitTripRealtimeEvent(event, payload);
        syncActiveTripToBubble(null);
        break;
      case 'TRIP_STARTED':
      case 'TRIP_ARRIVED':
      case 'TRIP_DRIVER_ARRIVED':
      case 'TRIP_ASSIGNED':
        DriverService.instance.notifyTripChanged(
          tripId: payload['tripId']?.toString(),
          status: event == 'TRIP_DRIVER_ARRIVED' ? 'ARRIVED' : event.replaceFirst('TRIP_', ''),
        );
        emitTripRealtimeEvent(event, payload);
        if (event != 'TRIP_DRIVER_ARRIVED') {
          syncActiveTripToBubble(payload);
        }
        break;
      case 'TRIP_GEOFENCE_UPDATE':
      case 'PICKUP_NEARBY_100M':
      case 'DROP_NEARBY_100M':
      case 'STOP_REACHED_100M':
      case 'POST_OTP_CANCEL_LOCKED':
      case 'TRIP_ROUTE_UPDATED':
        if (event == 'STOP_REACHED_100M') {
          DriverService.instance.notifyTripChanged(tripId: payload['tripId']?.toString());
        }
        emitTripRealtimeEvent(event, payload);
        if (event == 'TRIP_ROUTE_UPDATED') {
          final updatedTripId = payload['tripId']?.toString();
          DriverService.instance.notifyTripChanged(tripId: updatedTripId);
          if (_lastActiveTrip != null &&
              updatedTripId != null &&
              (_lastActiveTrip!['id']?.toString() == updatedTripId ||
                  _lastActiveTrip!['tripId']?.toString() == updatedTripId)) {
            final patchedTrip = Map<String, dynamic>.from(_lastActiveTrip!);
            if (payload['pickupLocation'] != null) patchedTrip['pickupLocation'] = payload['pickupLocation'];
            if (payload['dropLocation'] != null) patchedTrip['dropLocation'] = payload['dropLocation'];
            if (payload['pickupAddress'] != null) patchedTrip['pickupAddress'] = payload['pickupAddress'];
            if (payload['dropAddress'] != null) patchedTrip['dropAddress'] = payload['dropAddress'];
            if (payload['agreedRate'] != null) patchedTrip['agreedRate'] = payload['agreedRate'];
            if (payload['selectedRouteDistanceMeters'] != null) {
              patchedTrip['selectedRouteDistanceMeters'] = payload['selectedRouteDistanceMeters'];
            }
            if (payload['selectedRouteSummary'] != null) {
              patchedTrip['selectedRouteSummary'] = payload['selectedRouteSummary'];
            }
            syncActiveTripToBubble(patchedTrip);
          }
        }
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
        if (realtimeTripTypes.contains(dataType) || realtimeTripTypes.contains(type)) {
          DriverService.instance.notifyTripChanged(
            tripId: data?['tripId']?.toString() ?? payload['tripId']?.toString(),
            status: data?['status']?.toString(),
          );
          if (dataType != null || type != null) {
            emitTripRealtimeEvent(dataType ?? type!, data ?? payload);
          }
        }
        if (LocalNotificationService.isUrgentOfferNotification(type, data) && data != null) {
          showIncomingOffer(data);
        } else {
          final title = payload['title']?.toString() ?? 'AdhocX Notification';
          final body = payload['body']?.toString() ?? payload['message']?.toString() ?? 'You have a new update';
          final dedupKey = (data?['notificationKey'] ??
                  payload['notificationKey'] ??
                  data?['messageId'] ??
                  payload['id'] ??
                  '${dataType ?? type ?? 'SSE'}:${data?['tripId'] ?? ''}:$title:$body')
              .toString();
          if (markNotificationHandled(dedupKey)) {
            DispatchSoundPlayer.playNotificationChime(title: title, body: body, withVoice: false);
            LocalNotificationService.instance.showOperationalNotification(
              title: title,
              body: body,
              payload: jsonEncode(data ?? payload),
            );
          }
        }
        break;
      case 'OFFER_EXPIRED':
      case 'OFFER_CANCELLED':
      case 'OFFER_ACCEPTED':
      case 'OFFER_DECLINED':
      case 'OFFER_WITHDRAWN':
        final offId = payload['offerId'] as String?;
        dismissCurrentOffer(offerId: offId, reason: event.toLowerCase());
        DriverService.instance.invalidateCache(offers: true);
        emitTripRealtimeEvent(event, payload);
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
      case 'WITHDRAWAL_REQUESTED':
      case 'SETTLEMENT_SETTLED':
      case 'SETTLEMENT_FAILED':
      case 'SETTLEMENT_CANCELLED':
      case 'SUBSCRIPTION_RENEWED':
      case 'SUBSCRIPTION_ACTIVATED':
      case 'EMERGENCY_SOS_ACTIVE':
      case 'TICKET_STATUS_UPDATED':
        DriverService.instance.notifyTripChanged(
          tripId: payload['tripId']?.toString(),
          status: payload['status']?.toString(),
        );
        emitTripRealtimeEvent(event, payload);
        if (!_notificationEventsController.isClosed) {
          _notificationEventsController.add({'event': event, ...payload});
        }
        break;
      case 'DRIVER_COOLDOWN':
        emitTripRealtimeEvent(event, payload);
        final minutes = payload['cooldownMinutes']?.toString() ?? '3';
        final cooldownTitle = 'Offers paused for $minutes min';
        final cooldownBody = payload['message']?.toString() ??
            'You skipped several nearby trips in a row. New offers resume automatically.';
        DispatchSoundPlayer.playNotificationChime(title: cooldownTitle, body: cooldownBody, withVoice: false);
        LocalNotificationService.instance.showOperationalNotification(
          title: cooldownTitle,
          body: cooldownBody,
          payload: jsonEncode(payload),
        );
        break;
      case 'DRIVER_COOLDOWN_CLEARED':
        emitTripRealtimeEvent(event, payload);
        const resumedTitle = 'Offers resumed';
        final resumedBody = payload['message']?.toString() ?? 'You can receive new trip offers again.';
        DispatchSoundPlayer.playNotificationChime(title: resumedTitle, body: resumedBody, withVoice: false);
        LocalNotificationService.instance.showOperationalNotification(
          title: resumedTitle,
          body: resumedBody,
          payload: jsonEncode(payload),
        );
        break;
      default:
        if (event.startsWith('CORPORATE_') ||
            event == 'PASSENGER_DROPPED' ||
            event == 'SAFE_DROP_CONFIRMED' ||
            event == 'PASSENGER_CANCELLED') {
          emitTripRealtimeEvent(event, payload);
          CorporateEtsCoordinator.instance.handleRealtimeEvent(event, payload);
        }
        break;
    }
  }

  /// Safely checks whether Android SYSTEM_ALERT_WINDOW ("Display over other apps") is granted.
  static Future<bool> isOverlayPermissionGranted() async {
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return true;
    try {
      final granted = await FlutterOverlayWindow.isPermissionGranted();
      if (granted) return true;
    } catch (_) {}
    try {
      final nativeGranted = await _foregroundChannel.invokeMethod<bool>('canDrawOverlays');
      if (nativeGranted != null) return nativeGranted;
    } catch (_) {}
    try {
      final status = await Permission.systemAlertWindow.status;
      return status.isGranted;
    } catch (_) {
      return false;
    }
  }

  /// Opens Android's "Display over other apps" settings screen and waits for the user to
  /// return to the app (`AppLifecycleState.resumed`), then re-checks the live OS permission.
  ///
  /// Intentionally avoids `FlutterOverlayWindow.requestPermission()` because
  /// `flutter_overlay_window` 0.5.0 does not register `ActivityResultListener` on Android,
  /// causing its Future to hang forever and leaving the UI stuck on "Connecting...".
  static Future<bool> _requestOverlayPermissionViaSettings() async {
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return true;
    if (await isOverlayPermissionGranted()) return true;

    final completer = Completer<bool>();
    final openedAt = DateTime.now();
    bool sawBackground = false;
    bool sawInactive = false;

    final observer = _OverlayLifecycleObserver(
      onStateChanged: (state) async {
        if (state == AppLifecycleState.paused || state == AppLifecycleState.hidden) {
          sawBackground = true;
        } else if (state == AppLifecycleState.inactive) {
          sawInactive = true;
        } else if (state == AppLifecycleState.resumed) {
          final elapsedMs = DateTime.now().difference(openedAt).inMilliseconds;
          if (sawBackground || (sawInactive && elapsedMs >= 300)) {
            // Brief window for Android Settings.canDrawOverlays to settle after user toggles it
            await Future.delayed(const Duration(milliseconds: 250));
            final granted = await isOverlayPermissionGranted();
            if (!completer.isCompleted) {
              completer.complete(granted);
            }
          }
        }
      },
    );

    WidgetsBinding.instance.addObserver(observer);
    Timer? launchCheckTimer;
    Timer? maxWaitTimer;

    try {
      bool launched = false;
      try {
        final res = await _foregroundChannel.invokeMethod<bool>('openOverlaySettings');
        launched = res ?? true;
      } catch (_) {
        launched = false;
      }

      if (!launched) {
        try {
          launched = await openAppSettings();
        } catch (_) {
          launched = false;
        }
      }

      if (!launched) {
        final granted = await isOverlayPermissionGranted();
        if (!completer.isCompleted) completer.complete(granted);
      } else {
        launchCheckTimer = Timer(const Duration(milliseconds: 2500), () async {
          if (!sawBackground && !sawInactive && !completer.isCompleted) {
            final granted = await isOverlayPermissionGranted();
            if (!completer.isCompleted) completer.complete(granted);
          }
        });
        maxWaitTimer = Timer(const Duration(minutes: 5), () async {
          if (!completer.isCompleted) {
            final granted = await isOverlayPermissionGranted();
            if (!completer.isCompleted) completer.complete(granted);
          }
        });
      }

      return await completer.future;
    } finally {
      launchCheckTimer?.cancel();
      maxWaitTimer?.cancel();
      WidgetsBinding.instance.removeObserver(observer);
    }
  }

  /// Mandatory Check & Enforcement for SYSTEM_ALERT_WINDOW ("Display over other apps").
  /// Directly opens system settings if not granted, and if still denied upon return, shows a
  /// mandatory explanation modal. Returns `true` if permission is granted, `false` otherwise.
  static Future<bool> ensureOverlayPermissionMandatory(BuildContext context) async {
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return true;

    bool isGranted = await isOverlayPermissionGranted();
    if (isGranted) return true;

    // 1. Directly open system settings and wait until user returns to the app
    isGranted = await _requestOverlayPermissionViaSettings();
    if (isGranted) return true;

    // 2. If still denied, show firm mandatory bottom sheet explaining that it is required to go online
    if (context.mounted) {
      await showModalBottomSheet<bool>(
        context: context,
        useRootNavigator: true,
        isDismissible: false,
        enableDrag: false,
        backgroundColor: Colors.transparent,
        builder: (ctx) {
          final isDark = Theme.of(ctx).brightness == Brightness.dark;
          bool isChecking = false;
          return StatefulBuilder(
            builder: (ctx, setSheetState) {
              return Container(
                decoration: BoxDecoration(
                  color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                  borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
                ),
                padding: const EdgeInsets.all(AppSpacing.xl),
                child: SafeArea(
                  top: false,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(
                        width: 60,
                        height: 60,
                        decoration: BoxDecoration(
                          color: AppColors.error.withValues(alpha: 0.12),
                          shape: BoxShape.circle,
                        ),
                        child: const Icon(Icons.layers_rounded, size: 32, color: AppColors.error),
                      ),
                      const SizedBox(height: AppSpacing.md),
                      Text(
                        'Permission Mandatory',
                        style: AppTypography.h2(
                          color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      const SizedBox(height: AppSpacing.xs),
                      Text(
                        'To go online and receive floating trip dispatches while using Google Maps or other apps, "Display over other apps" permission is mandatory. Please turn it on in Settings.',
                        textAlign: TextAlign.center,
                        style: AppTypography.caption(
                          color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                        ),
                      ),
                      const SizedBox(height: AppSpacing.xl),
                      SizedBox(
                        width: double.infinity,
                        height: 48,
                        child: ElevatedButton(
                          onPressed: isChecking
                              ? null
                              : () async {
                                  setSheetState(() => isChecking = true);
                                  final navigator = Navigator.of(ctx);
                                  final granted = await _requestOverlayPermissionViaSettings();
                                  if (ctx.mounted) {
                                    if (granted) {
                                      navigator.pop(true);
                                    } else {
                                      setSheetState(() => isChecking = false);
                                    }
                                  }
                                },
                          style: ElevatedButton.styleFrom(
                            backgroundColor: AppColors.primary,
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                          ),
                          child: isChecking
                              ? const SizedBox(
                                  width: 20,
                                  height: 20,
                                  child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2),
                                )
                              : const Text(
                                  'OPEN SETTINGS & ENABLE',
                                  style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
                                ),
                        ),
                      ),
                      const SizedBox(height: AppSpacing.sm),
                      TextButton(
                        onPressed: isChecking ? null : () => Navigator.of(ctx).pop(false),
                        child: Text(
                          'Cancel (Stay Offline)',
                          style: TextStyle(color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight),
                        ),
                      ),
                    ],
                  ),
                ),
              );
            },
          );
        },
      );

      isGranted = await isOverlayPermissionGranted();
    }

    return isGranted;
  }

  /// Clear stale dispatch data cached in memory (offers / active trip).
  void clearCachedState() {
    _lastActiveTrip = null;
    _lastOffers = [];
  }

  /// Close any lingering overlay bubble (e.g., orphaned across app restart/logout).
  Future<void> closeOrphanedOverlayIfActive() async {
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return;
    try {
      final isActive = await FlutterOverlayWindow.isActive();
      if (isActive) {
        await FlutterOverlayWindow.closeOverlay();
      }
    } catch (e) {
      debugPrint('Orphaned overlay cleanup check skipped: $e');
    }
  }

  /// Backward-compatible alias for existing call sites
  static Future<void> promptAndroidOverlayPermission(BuildContext context, {bool force = false}) async {
    await ensureOverlayPermissionMandatory(context);
  }
}

class _OverlayLifecycleObserver with WidgetsBindingObserver {
  final Future<void> Function(AppLifecycleState state) onStateChanged;
  _OverlayLifecycleObserver({required this.onStateChanged});

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    onStateChanged(state);
  }
}
