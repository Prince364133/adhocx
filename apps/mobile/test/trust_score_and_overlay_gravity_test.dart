import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:adhocx/core/utils/trust_score_utils.dart';
import 'package:adhocx/presentation/overlay/driver_bubble_overlay.dart';
import 'package:adhocx/shared/theme/app_colors.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('DriverTrustScoreDisplay parity between Home & Detail screens', () {
    test('uses trust-score breakdown currentScore (85.0) and ROOKIE DRIVER (PROTECTED) over raw profile 61', () {
      final display = DriverTrustScoreDisplay.fromResponses(
        trustScoreResponse: {
          'currentScore': 85.0,
          'tier': 'SILVER',
          'isRookieProtected': true,
          'rookieTripsRemaining': 24,
        },
        profile: {
          'trustScore': 61,
          'totalTrips': 1,
        },
      );

      expect(display.score, 85.0);
      expect(display.formattedScore, '85.0');
      expect(display.isRookieProtected, isTrue);
      expect(display.badgeLabel, 'ROOKIE DRIVER (PROTECTED)');
      expect(display.accentColor, AppColors.accentGreen);
    });

    test('enforces 85.0 rookie floor in profile-only fallback when totalTrips < 25', () {
      final display = DriverTrustScoreDisplay.fromResponses(
        profile: {
          'trustScore': 61,
          'totalTrips': 1,
        },
      );

      expect(display.score, 85.0);
      expect(display.formattedScore, '85.0');
      expect(display.isRookieProtected, isTrue);
      expect(display.badgeLabel, 'ROOKIE DRIVER (PROTECTED)');
    });

    test('maps non-rookie tiers identically to DriverScoreScreen', () {
      expect(
        DriverTrustScoreDisplay.fromResolved(score: 94.0, tier: 'PLATINUM', isRookieProtected: false).badgeLabel,
        'PLATINUM DRIVER',
      );
      expect(
        DriverTrustScoreDisplay.fromResolved(score: 83.5, tier: 'GOLD', isRookieProtected: false).badgeLabel,
        'GOLD DRIVER',
      );
      expect(
        DriverTrustScoreDisplay.fromResolved(score: 74.0, tier: 'SILVER', isRookieProtected: false).badgeLabel,
        'SILVER DRIVER',
      );
      expect(
        DriverTrustScoreDisplay.fromResolved(score: 61.0, tier: 'BRONZE', isRookieProtected: false).badgeLabel,
        'PROBATION RECOVERY',
      );
    });
  });

  group('DriverAssistiveBubbleOverlay bottom gravity, drag down, and auto-collapse on app open', () {
    const foregroundChannel = MethodChannel('com.adhocx.app/foreground');
    const overlayChannel = MethodChannel('x-slayer/overlay');
    const mainOverlayChannel = MethodChannel('x-slayer/overlay_channel');

    final List<MethodCall> foregroundCalls = [];

    setUp(() {
      SharedPreferences.setMockInitialValues({});
      foregroundCalls.clear();

      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(foregroundChannel, (call) async {
        foregroundCalls.add(call);
        if (call.method == 'pinOverlayToBottom') return true;
        if (call.method == 'restoreOverlayBall') return true;
        if (call.method == 'getOverlayWindowPosDp') return {'x': 0, 'y': 220};
        if (call.method == 'bringToFront') return true;
        return null;
      });

      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(overlayChannel, (call) async => true);

      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(mainOverlayChannel, (call) async => true);
    });

    tearDown(() {
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(foregroundChannel, null);
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(overlayChannel, null);
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(mainOverlayChannel, null);
    });

    testWidgets('opening bottom sheet pins window to bottom with Gravity.BOTTOM and dragging down collapses it', (tester) async {
      final controller = StreamController<dynamic>.broadcast();
      addTearDown(controller.close);

      await tester.pumpWidget(
        MaterialApp(
          home: DriverAssistiveBubbleOverlay(overlayStream: controller.stream),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));

      // Tap floating assistive ball to open bottom sheet
      await tester.tap(find.byType(GestureDetector).first);
      await tester.pump(const Duration(milliseconds: 120));
      await tester.pump(const Duration(milliseconds: 350));

      expect(find.text('No Active Ongoing Ride'), findsOneWidget);
      expect(
        foregroundCalls.any(
          (c) =>
              c.method == 'pinOverlayToBottom' &&
              c.arguments is Map &&
              (c.arguments as Map)['enableDrag'] == false,
        ),
        isTrue,
      );

      // Drag down on the bottom sheet top header/handle to dismiss it
      foregroundCalls.clear();
      await tester.drag(find.text('Online'), const Offset(0, 180));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 350));

      expect(find.text('No Active Ongoing Ride'), findsNothing);
      expect(
        foregroundCalls.any((c) => c.method == 'restoreOverlayBall'),
        isTrue,
      );
    });

    testWidgets('APP_OPENED_COLLAPSE_SHEET automatically slides down open bottom sheet', (tester) async {
      final controller = StreamController<dynamic>.broadcast();
      addTearDown(controller.close);

      await tester.pumpWidget(
        MaterialApp(
          home: DriverAssistiveBubbleOverlay(overlayStream: controller.stream),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));

      // Open bottom sheet
      await tester.tap(find.byType(GestureDetector).first);
      await tester.pump(const Duration(milliseconds: 120));
      await tester.pump(const Duration(milliseconds: 350));
      expect(find.text('No Active Ongoing Ride'), findsOneWidget);

      // Simulate MainActivity.onResume / GlobalDispatchOverlayService sending APP_OPENED_COLLAPSE_SHEET
      foregroundCalls.clear();
      controller.add({'type': 'APP_OPENED_COLLAPSE_SHEET'});
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 350));

      expect(find.text('No Active Ongoing Ride'), findsNothing);
      expect(
        foregroundCalls.any((c) => c.method == 'restoreOverlayBall'),
        isTrue,
      );
    });
  });
}
