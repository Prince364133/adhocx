import 'package:adhocx_employee/shared/components/trip/live_wait_countdown.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('shows the backend-provided wait duration without a fixed cap',
      (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: LiveWaitCountdown(initialSeconds: 420),
        ),
      ),
    );

    expect(find.text('Waiting time: 07:00 remaining'), findsOneWidget);
  });

  testWidgets('shows zero and expiration when the backend timer has elapsed',
      (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: LiveWaitCountdown(initialSeconds: 0),
        ),
      ),
    );

    expect(find.text('Waiting time expired · 00:00'), findsOneWidget);
  });
}
