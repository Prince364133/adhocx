import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:adhocx_vendor/services/app_update_service.dart';

void main() {
  group('AppUpdateInfo Model Tests', () {
    test('Correctly parses full JSON payload from backend API', () {
      final json = {
        'latestVersion': '1.0.24',
        'latestVersionCode': 31,
        'minSupportedVersionCode': 28,
        'hasUpdate': true,
        'forceUpdate': false,
        'title': 'AdhocX Fleet Update',
        'message': 'Performance upgrades and bug fixes.',
        'releaseNotes': [
          'Driver HUD bubble optimization',
          'Fast GPS location tracking',
        ],
        'playStoreUrl': 'market://details?id=com.adhocx.app',
        'webFallbackUrl': 'https://play.google.com/store/apps/details?id=com.adhocx.app',
        'apkUrl': 'https://r2.dev/releases/adhocx.apk',
        'publishedAt': '2026-10-27T10:00:00Z',
      };

      final info = AppUpdateInfo.fromJson(json);

      expect(info.latestVersion, equals('1.0.24'));
      expect(info.latestVersionCode, equals(31));
      expect(info.minSupportedVersionCode, equals(28));
      expect(info.hasUpdate, isTrue);
      expect(info.forceUpdate, isFalse);
      expect(info.title, equals('AdhocX Fleet Update'));
      expect(info.message, contains('Performance upgrades'));
      expect(info.releaseNotes.length, equals(2));
      expect(info.releaseNotes.first, equals('Driver HUD bubble optimization'));
      expect(info.playStoreUrl, equals('market://details?id=com.adhocx.app'));
      expect(info.webFallbackUrl, contains('com.adhocx.app'));
    });

    test('Gracefully handles empty or partial JSON with resilient defaults', () {
      final info = AppUpdateInfo.fromJson({});

      expect(info.latestVersion, equals('1.0.0'));
      expect(info.latestVersionCode, equals(1));
      expect(info.hasUpdate, isFalse);
      expect(info.forceUpdate, isFalse);
      expect(info.releaseNotes, isEmpty);
      expect(info.title, equals('AdhocX Vendor Update Available'));
      expect(info.playStoreUrl, contains('com.adhocx.vendor'));
    });
  });

  group('AppUpdateService Session State Tests', () {
    test('Session dismissal flag toggles properly', () {
      final service = AppUpdateService.instance;

      expect(service.isDismissed, isFalse);

      service.dismissForSession();
      expect(service.isDismissed, isTrue);

      service.resetDismissal();
      expect(service.isDismissed, isFalse);
    });
  });

  group('AppUpdateService Dialog Close Button Tests', () {
    testWidgets('Shows cross close button even when forceUpdate is true and shows again on fresh open', (tester) async {
      final service = AppUpdateService.instance;
      service.resetDismissal();
      service.setUpdateInfoForTest(
        AppUpdateInfo(
          latestVersion: '1.0.2',
          latestVersionCode: 2,
          minSupportedVersionCode: 2,
          hasUpdate: true,
          forceUpdate: true,
          title: 'AdhocX Vendor Update Available',
          message: 'A new version is available on Google Play.',
          releaseNotes: const ['Bug fixes'],
          playStoreUrl: 'market://details?id=com.adhocx.vendor',
          webFallbackUrl: 'https://play.google.com/store/apps/details?id=com.adhocx.vendor',
          apkUrl: '',
        ),
      );

      late BuildContext capturedContext;
      await tester.pumpWidget(
        MaterialApp(
          home: Builder(
            builder: (ctx) {
              capturedContext = ctx;
              return const Scaffold(body: Text('Home'));
            },
          ),
        ),
      );

      unawaited(service.showUpdatePromptIfAvailable(capturedContext));
      await tester.pumpAndSettle();

      expect(find.text('AdhocX Vendor Update Available'), findsOneWidget);
      expect(find.byKey(const Key('app_update_close_button')), findsOneWidget);
      expect(find.byIcon(Icons.close_rounded), findsOneWidget);

      await tester.tap(find.byKey(const Key('app_update_close_button')));
      await tester.pumpAndSettle();

      expect(find.text('AdhocX Vendor Update Available'), findsNothing);

      // Should not re-open during the same open session after closing
      unawaited(service.showUpdatePromptIfAvailable(capturedContext));
      await tester.pumpAndSettle();
      expect(find.text('AdhocX Vendor Update Available'), findsNothing);

      // Fresh app launch resets in-memory session state -> shows again on next open
      service.resetDismissal();
      unawaited(service.showUpdatePromptIfAvailable(capturedContext));
      await tester.pumpAndSettle();
      expect(find.text('AdhocX Vendor Update Available'), findsOneWidget);
    });
  });
}
