import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:http/http.dart' as http;
import './local_notification_service.dart';
import './global_dispatch_overlay_service.dart';
import '../routes/app_routes.dart';

/// Top-level background message handler required by FirebaseMessaging
@pragma('vm:entry-point')
Future<void> firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  debugPrint(
      '📬 [FCM BACKGROUND MESSAGE] ${message.messageId} - ${message.data}');
}

/// Centralized FCM Push Notification Service for AdhocX Vendor Client
class FcmService {
  static final FcmService _instance = FcmService._internal();
  factory FcmService() => _instance;
  static FcmService get instance => _instance;
  FcmService._internal();

  String? _fcmToken;
  String? get fcmToken => _fcmToken;
  String? _lastApiBaseUrl;
  String? _lastUserToken;

  Future<String?> _retrieveRealToken(FirebaseMessaging messaging) async {
    for (int attempt = 1; attempt <= 3; attempt++) {
      try {
        final token = await messaging.getToken();
        if (token != null && token.isNotEmpty) {
          _fcmToken = token;
          final prefs = await SharedPreferences.getInstance();
          await prefs.setString('adhocx_fcm_token', token);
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

  Future<void> initialize({required String apiBaseUrl, String? userToken}) async {
    _lastApiBaseUrl = apiBaseUrl;
    _lastUserToken = userToken;

    try {
      if (!kIsWeb) {
        final messaging = FirebaseMessaging.instance;
        await messaging.requestPermission(
          alert: true,
          announcement: true,
          badge: true,
          carPlay: false,
          provisional: false,
          sound: true,
        );

        await _retrieveRealToken(messaging);

        messaging.onTokenRefresh.listen((newToken) {
          _fcmToken = newToken;
          SharedPreferences.getInstance().then((prefs) {
            prefs.setString('adhocx_fcm_token', newToken);
          });
          if (_lastApiBaseUrl != null && _lastUserToken != null) {
            registerTokenWithBackend(
              apiBaseUrl: _lastApiBaseUrl!,
              authToken: _lastUserToken!,
            );
          }
        });

        FirebaseMessaging.onMessage.listen((RemoteMessage message) {
          final title = message.notification?.title ??
              message.data['title'] ??
              'AdhocX Vendor Notification';
          final body = message.notification?.body ??
              message.data['body'] ??
              'You have a new update';
          final type = message.data['type']?.toString();

          if (type == 'TRIP_CHAT_MESSAGE' || type == 'CHAT_MESSAGE') {
            GlobalDispatchOverlayService.instance.handleRealtimeDispatchEvent(
              'TRIP_CHAT_MESSAGE',
              {
                ...message.data,
                'id': message.data['messageId'] ??
                    message.messageId ??
                    DateTime.now().millisecondsSinceEpoch.toString(),
                'title': title,
                'body': body,
                'text': message.data['text'] ?? body,
                'source': 'FCM',
              },
            );
            return;
          }

          if (type == 'PICKUP_NEARBY_100M' ||
              type == 'DROP_NEARBY_100M' ||
              type == 'STOP_REACHED_100M' ||
              type == 'POST_OTP_CANCEL_LOCKED' ||
              type == 'TRIP_DRIVER_ARRIVED' ||
              type == 'TRIP_ROUTE_UPDATED' ||
              type == 'TRIP_ASSIGNED' ||
              type == 'TRIP_STARTED' ||
              type == 'TRIP_COMPLETED' ||
              type == 'TRIP_CANCELLED' ||
              (type != null && type.startsWith('REQUIREMENT_'))) {
            GlobalDispatchOverlayService.instance.emitTripRealtimeEvent(
              type ?? 'TRIP_UPDATE',
              message.data,
            );
          }

          final dedupKey = (message.data['notificationKey'] ??
                  message.data['messageId'] ??
                  message.messageId ??
                  '${type ?? 'NOTIF'}:${message.data['tripId'] ?? ''}:$title:$body')
              .toString();
          final imageUrl = message.notification?.android?.imageUrl ??
              message.notification?.apple?.imageUrl ??
              message.data['imageUrl']?.toString();
          if (GlobalDispatchOverlayService.instance
              .markNotificationHandled(dedupKey)) {
            LocalNotificationService.instance.showOperationalNotification(
              title: title,
              body: body,
              payload: jsonEncode(message.data),
              imageUrl: imageUrl,
            );
          }
        });

        FirebaseMessaging.onMessageOpenedApp.listen((RemoteMessage message) {
          final navContext = rootNavigatorKey.currentContext;
          if (navContext != null && navContext.mounted) {
            AppRoutes.handleNotificationNavigation(navContext, message.data);
          } else {
            AppRoutes.pendingNotificationData = message.data;
          }
        });

        final initialMessage = await messaging.getInitialMessage();
        if (initialMessage != null) {
          AppRoutes.pendingNotificationData = initialMessage.data;
          WidgetsBinding.instance.addPostFrameCallback((_) {
            final navContext = rootNavigatorKey.currentContext;
            if (navContext != null && navContext.mounted) {
              AppRoutes.handleNotificationNavigation(
                  navContext, initialMessage.data);
            }
          });
        }

        FirebaseMessaging.onBackgroundMessage(firebaseMessagingBackgroundHandler);
      }

      if (_fcmToken == null) {
        final prefs = await SharedPreferences.getInstance();
        String? savedToken = prefs.getString('adhocx_fcm_token');
        if (savedToken != null && !savedToken.startsWith('fcm_tok_')) {
          _fcmToken = savedToken;
        } else if (kIsWeb) {
          savedToken ??=
              'fcm_tok_${DateTime.now().millisecondsSinceEpoch}_${(1000 + (DateTime.now().microsecond % 9000))}';
          await prefs.setString('adhocx_fcm_token', savedToken);
          _fcmToken = savedToken;
        }
      }

      if (userToken != null && userToken.isNotEmpty) {
        await registerTokenWithBackend(
          apiBaseUrl: apiBaseUrl,
          authToken: userToken,
        );
      }
    } catch (e) {
      debugPrint('⚠️ [FCM INIT NOTICE] $e');
    }
  }

  Future<bool> registerTokenWithBackend({
    required String apiBaseUrl,
    required String authToken,
  }) async {
    _lastApiBaseUrl = apiBaseUrl;
    _lastUserToken = authToken;

    if (!kIsWeb && (_fcmToken == null || _fcmToken!.startsWith('fcm_tok_'))) {
      try {
        final realToken = await FirebaseMessaging.instance.getToken();
        if (realToken != null && realToken.isNotEmpty) {
          _fcmToken = realToken;
          final prefs = await SharedPreferences.getInstance();
          await prefs.setString('adhocx_fcm_token', realToken);
        }
      } catch (e) {
        debugPrint('⚠️ [FCM PRE-REGISTER TOKEN FETCH NOTICE] $e');
      }
    }

    if (_fcmToken == null) return false;

    try {
      final platformStr = kIsWeb
          ? 'WEB'
          : (defaultTargetPlatform == TargetPlatform.iOS ? 'IOS' : 'ANDROID');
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
          'deviceModel':
              kIsWeb ? 'Web Browser' : defaultTargetPlatform.toString(),
          'appVersion': '1.0.0+1',
        }),
      );

      return response.statusCode >= 200 && response.statusCode < 300;
    } catch (e) {
      debugPrint('⚠️ [FCM REGISTER ERROR] $e');
      return false;
    }
  }

  Future<void> trackNotificationInteraction({
    required String apiBaseUrl,
    required String authToken,
    required String notificationId,
  }) async {
    try {
      final uri = Uri.parse(
          '$apiBaseUrl/notifications/in-app/$notificationId/interact');
      await http.post(
        uri,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer $authToken',
        },
        body: jsonEncode(
            {'action': 'CLICK', 'timestamp': DateTime.now().toIso8601String()}),
      );
    } catch (e) {
      debugPrint('⚠️ [FCM INTERACTION ERROR] $e');
    }
  }

  Future<void> unregisterToken(
      {required String apiBaseUrl, required String authToken}) async {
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
    } catch (e) {
      debugPrint('⚠️ [FCM UNREGISTER NOTICE] $e');
    }
  }
}
