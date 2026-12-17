import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:adhocx_vendor/user/requirements/user_requirement_details_screen.dart';

void main() {
  testWidgets('renders no-supply waves and retry attempts as separate rows',
      (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: SingleChildScrollView(
            child: DispatchWaveHistorySection(
              isDark: false,
              waveLogs: [
                {
                  'attemptNumber': 1,
                  'waveNumber': 1,
                  'radiusKm': 3.3,
                  'candidatesFound': 1,
                  'offersSent': 1,
                  'outcome': 'OFFERS_SENT',
                  'dispatchedAt': '2026-12-10T10:00:00.000Z',
                },
                {
                  'attemptNumber': 1,
                  'waveNumber': 2,
                  'radiusKm': 6.7,
                  'candidatesFound': 0,
                  'offersSent': 0,
                  'outcome': 'NO_SUPPLY',
                  'dispatchedAt': '2026-12-10T10:01:00.000Z',
                },
                {
                  'attemptNumber': 1,
                  'waveNumber': 3,
                  'radiusKm': 10,
                  'candidatesFound': 1,
                  'offersSent': 1,
                  'outcome': 'OFFERS_SENT',
                  'dispatchedAt': '2026-12-10T10:02:00.000Z',
                },
                {
                  'attemptNumber': 2,
                  'waveNumber': 1,
                  'radiusKm': 3.3,
                  'candidatesFound': 1,
                  'offersSent': 1,
                  'outcome': 'OFFERS_SENT',
                  'dispatchedAt': '2026-12-10T10:03:00.000Z',
                },
              ],
            ),
          ),
        ),
      ),
    );

    expect(find.text('Dispatch Waves (4)'), findsOneWidget);
    expect(find.text('Attempt 1 • Wave 1 • 3 km radius'), findsOneWidget);
    expect(find.text('Attempt 1 • Wave 2 • 7 km radius'), findsOneWidget);
    expect(find.text('Attempt 2 • Wave 1 • 3 km radius'), findsOneWidget);
    expect(find.text('No Drivers in Range'), findsOneWidget);
  });

  testWidgets('hides the history section when no waves exist', (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: DispatchWaveHistorySection(isDark: false, waveLogs: []),
        ),
      ),
    );

    expect(find.textContaining('Dispatch Waves'), findsNothing);
  });
}
