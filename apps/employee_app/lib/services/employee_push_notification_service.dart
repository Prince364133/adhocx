import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';

import 'employee_api_client.dart';

typedef PushPayloadCallback = Future<void> Function(
  Map<String, dynamic> payload,
);

@pragma('vm:entry-point')
Future<void> employeeFirebaseMessagingBackgroundHandler(
  RemoteMessage message,
) async {
  debugPrint(
    '[EmployeePushNotifications] Background message: ${message.messageId}',
  );
}

class EmployeePushNotificationService {
  EmployeePushNotificationService({required EmployeeApiClient apiClient})
      : _apiClient = apiClient;

  final EmployeeApiClient _apiClient;
  StreamSubscription<String>? _tokenSubscription;
  StreamSubscription<RemoteMessage>? _foregroundSubscription;
  StreamSubscription<RemoteMessage>? _openedSubscription;
  PushPayloadCallback? _onMessageOpened;
  void Function(Map<String, dynamic>)? _onForegroundMessage;
  String? _registeredToken;
  bool _initialized = false;

  bool get _isSupported =>
      !kIsWeb &&
      (defaultTargetPlatform == TargetPlatform.android ||
          defaultTargetPlatform == TargetPlatform.iOS);

  Map<String, dynamic> _normalizePayload(RemoteMessage message) {
    final payload = Map<String, dynamic>.from(message.data);
    final title = message.notification?.title?.trim();
    final body = message.notification?.body?.trim();
    final imageUrl = (message.notification?.android?.imageUrl ??
            message.notification?.apple?.imageUrl ??
            payload['imageUrl']?.toString())
        ?.trim();
    if ((payload['title'] == null || payload['title'].toString().trim().isEmpty) &&
        title != null &&
        title.isNotEmpty) {
      payload['title'] = title;
    }
    if ((payload['body'] == null || payload['body'].toString().trim().isEmpty) &&
        body != null &&
        body.isNotEmpty) {
      payload['body'] = body;
    }
    if (imageUrl != null && imageUrl.isNotEmpty) {
      payload['imageUrl'] = imageUrl;
    }
    if (message.messageId != null && payload['messageId'] == null) {
      payload['messageId'] = message.messageId;
    }
    return payload;
  }

  Future<void> initialize({
    required PushPayloadCallback onMessageOpened,
    required void Function(Map<String, dynamic>) onForegroundMessage,
  }) async {
    if (!_isSupported) return;
    _onMessageOpened = onMessageOpened;
    _onForegroundMessage = onForegroundMessage;

    if (Firebase.apps.isEmpty) {
      debugPrint(
        '[EmployeePushNotifications] Firebase is not initialized; push is unavailable.',
      );
      return;
    }

    if (!_initialized) {
      final messaging = FirebaseMessaging.instance;
      FirebaseMessaging.onBackgroundMessage(
        employeeFirebaseMessagingBackgroundHandler,
      );
      _foregroundSubscription = FirebaseMessaging.onMessage.listen((message) {
        _onForegroundMessage?.call(_normalizePayload(message));
      });
      _openedSubscription =
          FirebaseMessaging.onMessageOpenedApp.listen((message) {
        _dispatchOpenedMessage(message);
      });
      // The backend sends Firebase Admin multicast messages to FCM tokens.
      // ignore: deprecated_member_use
      _tokenSubscription = messaging.onTokenRefresh.listen(
        (token) => unawaited(_registerToken(token)),
        onError: (Object error) {
          debugPrint(
            '[EmployeePushNotifications] FCM token refresh failed: $error',
          );
        },
      );
      _initialized = true;

      final initialMessage = await messaging.getInitialMessage();
      if (initialMessage != null) {
        _dispatchOpenedMessage(initialMessage);
      }
    }

    await _registerToken();
  }

  Future<void> syncDeviceToken() => _registerToken();

  Future<void> _registerToken([String? refreshedToken]) async {
    if (!_isSupported || Firebase.apps.isEmpty) return;
    try {
      final messaging = FirebaseMessaging.instance;
      var settings = await messaging.getNotificationSettings();
      if (settings.authorizationStatus == AuthorizationStatus.notDetermined) {
        settings = await messaging.requestPermission(
          alert: true,
          badge: true,
          sound: true,
        );
      }
      if (settings.authorizationStatus != AuthorizationStatus.authorized &&
          settings.authorizationStatus != AuthorizationStatus.provisional) {
        return;
      }
      final token = refreshedToken ?? await _getFcmToken();
      if (token == null || token.isEmpty) return;
      final platform =
          defaultTargetPlatform == TargetPlatform.iOS ? 'IOS' : 'ANDROID';
      await _apiClient.post(
        '/notifications/device-token',
        body: {
          'token': token,
          'platform': platform,
          'deviceModel': platform == 'IOS' ? 'iOS' : 'Android',
          'appVersion': '1.0.0+3',
        },
      );
      _registeredToken = token;
    } catch (error) {
      debugPrint(
        '[EmployeePushNotifications] Device token registration failed: $error',
      );
    }
  }

  Future<void> unregisterDeviceToken() async {
    if (!_isSupported || Firebase.apps.isEmpty) return;
    try {
      final token = _registeredToken ?? await _getFcmToken();
      if (token == null || token.isEmpty) return;
      await _apiClient.delete(
        '/notifications/device-token',
        body: {'token': token},
      );
      _registeredToken = null;
    } catch (error) {
      debugPrint(
        '[EmployeePushNotifications] Device token unregistration failed: $error',
      );
    }
  }

  // The backend sends Firebase Admin multicast messages to FCM registration tokens.
  // ignore: deprecated_member_use
  Future<String?> _getFcmToken() => FirebaseMessaging.instance.getToken();

  void _dispatchOpenedMessage(RemoteMessage message) {
    final payload = _normalizePayload(message);
    final callback = _onMessageOpened;
    if (callback != null) unawaited(callback(payload));
  }

  Future<void> dispose() async {
    await _tokenSubscription?.cancel();
    await _foregroundSubscription?.cancel();
    await _openedSubscription?.cancel();
    _tokenSubscription = null;
    _foregroundSubscription = null;
    _openedSubscription = null;
    _initialized = false;
  }
}
