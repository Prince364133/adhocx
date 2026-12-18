import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:http/http.dart' as http;
import 'package:flutter_overlay_window/flutter_overlay_window.dart';
import 'package:vibration/vibration.dart';
import './local_notification_service.dart';
import './global_dispatch_overlay_service.dart';
import './offer_dedup_store.dart';
import '../presentation/corporate_ets/logic/corporate_ets_coordinator.dart';
import '../routes/app_routes.dart';
import '../utils/dispatch_sound_player.dart';

const _terminalOfferStatuses = {
  'ACCEPTED',
  'DECLINED',
  'CANCELLED',
  'WITHDRAWN',
  'SUPERSEDED',
  'FAILED',
  'EXPIRED',
};

const _terminalOfferTypes = {
  'OFFER_EXPIRED',
  'OFFER_CANCELLED',
  'OFFER_ACCEPTED',
  'OFFER_DECLINED',
  'OFFER_WITHDRAWN',
};

/// Top-level background message handler required by FirebaseMessaging
@pragma('vm:entry-point')
Future<void> firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  debugPrint('📬 [FCM BACKGROUND MESSAGE] ${message.messageId} - ${message.data}');
  final type = message.data['type']?.toString().toUpperCase();
  final status = message.data['status']?.toString().toUpperCase();
  final offerId =
      (message.data['offerId'] ?? message.data['id'])?.toString().trim();

  if ((_terminalOfferStatuses.contains(status) ||
          _terminalOfferTypes.contains(type)) &&
      offerId != null &&
      offerId.isNotEmpty) {
    await OfferDedupStore.markClosed(offerId);
    try {
      await Vibration.cancel();
    } catch (error) {
      debugPrint('⚠️ [FCM BACKGROUND MESSAGE] Could not stop vibration: $error');
    }
    await DispatchSoundPlayer.stopAlert();
    await LocalNotificationService.instance
        .cancelIncomingRideNotification(offerId);

    try {
      final isActive = await FlutterOverlayWindow.isActive();
      if (isActive) {
        await FlutterOverlayWindow.shareData(jsonEncode({
          'type': 'DISMISS_OFFER',
          'offerId': offerId,
        }));
      }
    } catch (error) {
      debugPrint('⚠️ [FCM BACKGROUND MESSAGE] Could not dismiss overlay: $error');
    }
    return;
  }

  final isOffer = type == 'TRIP_OFFER' ||
      type == 'NEW_OFFER' ||
      message.data['offerId'] != null;
  if (isOffer) {
    final expiresAt = DateTime.tryParse(message.data['expiresAt']?.toString() ?? '');
    if (offerId == null ||
        offerId.isEmpty ||
        status != 'SENT' ||
        expiresAt == null ||
        !expiresAt.isAfter(DateTime.now())) {
      debugPrint('🚫 [FCM BACKGROUND MESSAGE] Ignoring malformed or terminal offer');
      return;
    }

    if (await OfferDedupStore.isClosed(offerId)) {
      debugPrint('🚫 [FCM BACKGROUND MESSAGE] Dropping offer $offerId: already handled');
      return;
    }

    if (!(await OfferDedupStore.isDriverOnlineCached())) {
      debugPrint('🚫 [FCM BACKGROUND MESSAGE] Suppressing background overlay for $offerId: driver is offline');
      return;
    }

    final isFleet = await OfferDedupStore.isFleetDriverCached() ||
        message.data['isFleetDriver'] == true ||
        message.data['isFleetDriver']?.toString() == 'true';
    final enrichedOfferData = <String, dynamic>{
      ...message.data,
      if (isFleet) 'isFleetDriver': true,
    };

    var offerDeliveredToOverlay = false;
    try {
      var isActive = await FlutterOverlayWindow.isActive();
      if (!isActive) {
        await GlobalDispatchOverlayService.instance.startAssistiveBubble();
        isActive = await FlutterOverlayWindow.isActive();
      }
      if (isActive) {
        await FlutterOverlayWindow.shareData(jsonEncode({
          'type': 'OFFER_RECEIVED',
          ...enrichedOfferData,
        }));
        offerDeliveredToOverlay = true;
      }
    } catch (e) {
      debugPrint('⚠️ [FCM BACKGROUND MESSAGE] Overlay presentation failed: $e');
    }

    if (!offerDeliveredToOverlay) {
      final title = message.notification?.title ??
          message.data['title'] ??
          'New Trip Requirement Available!';
      final body = message.notification?.body ??
          message.data['body'] ??
          'Tap to view and accept the trip offer.';
      await LocalNotificationService.instance.showIncomingRideNotification(
        title: title,
        body: body,
        payload: jsonEncode(enrichedOfferData),
        offerId: offerId,
      );
    }
  }
}

/// Centralized FCM Push Notification Service for Mobile Client
class FcmService {
  static final FcmService _instance = FcmService._internal();
  factory FcmService() => _instance;
  static FcmService get instance => _instance;
  FcmService._internal();

  String? _fcmToken;
  String? get fcmToken => _fcmToken;
  String? _lastApiBaseUrl;
  String? _lastUserToken;

  /// Retrieve real Firebase FCM token with retry if needed
  Future<String?> _retrieveRealToken(FirebaseMessaging messaging) async {
    for (int attempt = 1; attempt <= 3; attempt++) {
      try {
        final token = await messaging.getToken();
        if (token != null && token.isNotEmpty) {
          _fcmToken = token;
          final prefs = await SharedPreferences.getInstance();
          await prefs.setString('adhocx_fcm_token', token);
          debugPrint('📱 [REAL FCM TOKEN] Token: ${_fcmToken?.substring(0, 20)}... (attempt $attempt)');
          return token;
        }
      } catch (tokenErr) {
        debugPrint('⚠️ [FCM GET TOKEN ATTEMPT $attempt NOTICE] $tokenErr');
        if (attempt < 3) {
          await Future.delayed(Duration(seconds: attempt * 2));
        }
      }
    }
    return null;
  }

  /// Initialize FCM listeners and register token with backend API
  Future<void> initialize({required String apiBaseUrl, String? userToken}) async {
    _lastApiBaseUrl = apiBaseUrl;
    _lastUserToken = userToken;

    try {
      debugPrint('🔔 [FCM SERVICE] Initializing Push Notification handler...');

      if (!kIsWeb) {
        // 1. Request notification permissions from device
        final messaging = FirebaseMessaging.instance;
        final settings = await messaging.requestPermission(
          alert: true,
          announcement: true,
          badge: true,
          carPlay: false,
          criticalAlert: true,
          provisional: false,
          sound: true,
        );

        debugPrint('🔔 [FCM PERMISSION STATUS] ${settings.authorizationStatus}');

        // 2. Retrieve real Firebase FCM registration token
        await _retrieveRealToken(messaging);

        // 3. Listen to token refreshes
        messaging.onTokenRefresh.listen((newToken) {
          debugPrint('🔄 [FCM TOKEN REFRESHED] New token generated');
          _fcmToken = newToken;
          SharedPreferences.getInstance().then((prefs) {
            prefs.setString('adhocx_fcm_token', newToken);
          });
          if (_lastApiBaseUrl != null && _lastUserToken != null) {
            registerTokenWithBackend(apiBaseUrl: _lastApiBaseUrl!, authToken: _lastUserToken!);
          }
        });

        // 4. Foreground message listener -> route urgent offers to alarm sheet/channel and normal/chat alerts to single-chime operational channel
        FirebaseMessaging.onMessage.listen((RemoteMessage message) {
          debugPrint('📬 [FCM FOREGROUND MESSAGE] ${message.notification?.title}: ${message.notification?.body}');
          final title = message.notification?.title ?? message.data['title'] ?? 'AdhocX Notification';
          final body = message.notification?.body ?? message.data['body'] ?? 'You have a new update';
          final type = message.data['type']?.toString();
          final normalizedType = type?.toUpperCase();
          final status = message.data['status']?.toString().toUpperCase();
          final offerId =
              (message.data['offerId'] ?? message.data['id'])?.toString().trim();
          if ((_terminalOfferStatuses.contains(status) ||
                  _terminalOfferTypes.contains(normalizedType)) &&
              offerId != null &&
              offerId.isNotEmpty) {
            GlobalDispatchOverlayService.instance.dismissCurrentOffer(
              offerId: offerId,
              reason: status ?? normalizedType!.toLowerCase(),
            );
            return;
          }
          final isUrgentOffer = LocalNotificationService.isUrgentOfferNotification(type, message.data);

          if (isUrgentOffer) {
            // Foreground urgent offer: route through the dispatch overlay
            // service so the driver gets the ringing alert AND the offer UI
            // instantly (full offer page in-app, floating sheet + heads-up
            // notification when backgrounded). FCM+SSE duplicates for the
            // same offerId are deduplicated inside the service.
            final offerPayload = <String, dynamic>{
              'type': 'TRIP_OFFER',
              ...message.data,
            };
            offerPayload['id'] ??= offerPayload['offerId'];
            offerPayload['offerId'] ??= offerPayload['id'];
            unawaited(
              GlobalDispatchOverlayService.instance.showIncomingOffer(offerPayload),
            );
            return;
          }

          if (type == 'TRIP_CHAT_MESSAGE' || type == 'CHAT_MESSAGE') {
            GlobalDispatchOverlayService.instance.handleRealtimeDispatchEvent('TRIP_CHAT_MESSAGE', {
              ...message.data,
              'id': message.data['messageId'] ?? message.messageId ?? DateTime.now().millisecondsSinceEpoch.toString(),
              'title': title,
              'body': body,
              'text': message.data['text'] ?? body,
              'source': 'FCM',
            });
            return;
          }

          if (type != null && type.startsWith('CORPORATE_')) {
            CorporateEtsCoordinator.instance.handlePushData(message.data);
            GlobalDispatchOverlayService.instance.emitTripRealtimeEvent(type, message.data);
            if (type == 'CORPORATE_ROUTE_OFFER') {
              return;
            }
          }

          if (type == 'PICKUP_NEARBY_100M' ||
              type == 'DROP_NEARBY_100M' ||
              type == 'STOP_REACHED_100M' ||
              type == 'TRIP_DRIVER_ARRIVED' ||
              type == 'TRIP_ROUTE_UPDATED' ||
              type == 'TRIP_CANCELLED') {
            GlobalDispatchOverlayService.instance.emitTripRealtimeEvent(type ?? 'TRIP_UPDATE', message.data);
          }

          final dedupKey = (message.data['notificationKey'] ??
                  message.data['messageId'] ??
                  message.messageId ??
                  '${type ?? 'NOTIF'}:${message.data['tripId'] ?? ''}:$title:$body')
              .toString();
          final imageUrl = message.notification?.android?.imageUrl ??
              message.notification?.apple?.imageUrl ??
              message.data['imageUrl']?.toString();
          if (GlobalDispatchOverlayService.instance.markNotificationHandled(dedupKey)) {
            DispatchSoundPlayer.playNotificationChime(title: title, body: body, withVoice: false);
            LocalNotificationService.instance.showOperationalNotification(
              title: title,
              body: body,
              payload: jsonEncode(message.data),
              imageUrl: imageUrl,
            );
          }
        });

        // 5. App opened from notification in system tray (while backgrounded)
        FirebaseMessaging.onMessageOpenedApp.listen((RemoteMessage message) {
          debugPrint('📬 [FCM ON MESSAGE OPENED APP] ${message.data}');
          final navContext = rootNavigatorKey.currentContext;
          if (navContext != null && navContext.mounted) {
            AppRoutes.handleNotificationNavigation(navContext, message.data);
          } else {
            AppRoutes.pendingNotificationData = message.data;
          }
        });

        // 6. App launched from terminated state via notification click
        final initialMessage = await messaging.getInitialMessage();
        if (initialMessage != null) {
          debugPrint('📬 [FCM INITIAL MESSAGE] ${initialMessage.data}');
          AppRoutes.pendingNotificationData = initialMessage.data;
          WidgetsBinding.instance.addPostFrameCallback((_) {
            final navContext = rootNavigatorKey.currentContext;
            if (navContext != null && navContext.mounted) {
              AppRoutes.handleNotificationNavigation(navContext, initialMessage.data);
            }
          });
        }

        // 7. Background message handler
        FirebaseMessaging.onBackgroundMessage(firebaseMessagingBackgroundHandler);
      }

      // Check saved token or generate fallback token for web / simulated environments only
      if (_fcmToken == null) {
        final prefs = await SharedPreferences.getInstance();
        String? savedToken = prefs.getString('adhocx_fcm_token');
        if (savedToken != null && !savedToken.startsWith('fcm_tok_')) {
          _fcmToken = savedToken;
        } else if (kIsWeb) {
          savedToken ??= 'fcm_tok_${DateTime.now().millisecondsSinceEpoch}_${(1000 + (DateTime.now().microsecond % 9000))}';
          await prefs.setString('adhocx_fcm_token', savedToken);
          _fcmToken = savedToken;
        }
      }

      if (userToken != null && userToken.isNotEmpty) {
        await registerTokenWithBackend(apiBaseUrl: apiBaseUrl, authToken: userToken);
      }
    } catch (e) {
      debugPrint('⚠️ [FCM INIT NOTICE] $e');
    }
  }

  /// Register FCM registration token with AdhocX Backend
  Future<bool> registerTokenWithBackend({
    required String apiBaseUrl,
    required String authToken,
  }) async {
    _lastApiBaseUrl = apiBaseUrl;
    _lastUserToken = authToken;

    // On real devices, if token is missing or still simulated, try to fetch the real FCM token now
    if (!kIsWeb && (_fcmToken == null || _fcmToken!.startsWith('fcm_tok_'))) {
      try {
        final realToken = await FirebaseMessaging.instance.getToken();
        if (realToken != null && realToken.isNotEmpty) {
          _fcmToken = realToken;
          final prefs = await SharedPreferences.getInstance();
          await prefs.setString('adhocx_fcm_token', realToken);
          debugPrint('📱 [FCM REFRESH BEFORE REGISTRATION] Acquired real token: ${_fcmToken?.substring(0, 20)}...');
        }
      } catch (e) {
        debugPrint('⚠️ [FCM PRE-REGISTER TOKEN FETCH NOTICE] $e');
      }
    }

    if (_fcmToken == null) return false;

    try {
      final platformStr = kIsWeb ? 'WEB' : (defaultTargetPlatform == TargetPlatform.iOS ? 'IOS' : 'ANDROID');
      final uri = Uri.parse('$apiBaseUrl/notifications/device-token');

      final response = await http.post(
        uri,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer $authToken',
        },
        body: jsonEncode({
          'token': _fcmToken,
          'platform': platformStr,
          'deviceModel': kIsWeb ? 'Web Browser' : defaultTargetPlatform.toString(),
          'appVersion': '1.0.61+68',
        }),
      );

      if (response.statusCode >= 200 && response.statusCode < 300) {
        debugPrint('✅ [FCM BACKEND SYNC] Device token registered with AdhocX backend successfully.');
        return true;
      } else {
        debugPrint('⚠️ [FCM SYNC NOTICE] Backend returned ${response.statusCode}: ${response.body}');
        return false;
      }
    } catch (e) {
      debugPrint('⚠️ [FCM REGISTER ERROR] $e');
      return false;
    }
  }

  /// Track notification open/click interaction
  Future<void> trackNotificationInteraction({
    required String apiBaseUrl,
    required String authToken,
    required String notificationId,
  }) async {
    try {
      final uri = Uri.parse('$apiBaseUrl/notifications/in-app/$notificationId/interact');
      await http.post(
        uri,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer $authToken',
        },
        body: jsonEncode({'action': 'CLICK', 'timestamp': DateTime.now().toIso8601String()}),
      );
      debugPrint('📊 [FCM INTERACTION TRACKED] Notification ID: $notificationId');
    } catch (e) {
      debugPrint('⚠️ [FCM INTERACTION ERROR] $e');
    }
  }

  /// Unregister device token on logout
  Future<void> unregisterToken({required String apiBaseUrl, required String authToken}) async {
    if (_fcmToken == null) return;
    try {
      final uri = Uri.parse('$apiBaseUrl/notifications/device-token');
      await http
          .delete(
            uri,
            headers: {
              'Content-Type': 'application/json',
              'Authorization': 'Bearer $authToken',
            },
            body: jsonEncode({'token': _fcmToken}),
          )
          .timeout(const Duration(seconds: 3));
      debugPrint('📱 [FCM DEACTIVATED] Token unregistered from backend.');
    } catch (e) {
      debugPrint('⚠️ [FCM UNREGISTER NOTICE] $e');
    }
  }
}
