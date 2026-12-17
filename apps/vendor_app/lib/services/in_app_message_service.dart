import 'dart:convert';
import 'package:flutter/material.dart';
import './local_notification_service.dart';

/// In-App Messaging Service for AdhocX Vendor.
/// Delegates to high-priority native notifications, avoiding duplicate in-app banners.
class InAppMessageService {
  InAppMessageService._();
  static final InAppMessageService instance = InAppMessageService._();

  void showInAppNotification({
    required String title,
    required String body,
    Map<String, dynamic>? data,
    VoidCallback? onTap,
    bool playSound = true,
  }) {
    LocalNotificationService.instance.showOperationalNotification(
      title: title,
      body: body,
      payload: data != null ? jsonEncode(data) : null,
    );
  }

  void dismissActiveNotification() {}

  void triggerTestNotification() {
    showInAppNotification(
      title: 'AdhocX Vendor Notice',
      body: 'Your booking and fleet tracking notifications are active.',
      data: {'type': 'SYSTEM_TEST'},
    );
  }
}
