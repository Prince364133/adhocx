import 'package:adhocx_employee/shared/components/cards/employee_trip_card.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('keeps Completed aligned with and without the Rate action',
      (tester) async {
    tester.view.physicalSize = const Size(360, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ListView(
            children: const [
              EmployeeTripCard(
                title: 'Login Trip',
                date: '27 Nov 2026',
                status: 'Completed',
              ),
              EmployeeTripCard(
                title: 'Login Trip',
                date: '27 Nov 2026',
                status: 'Completed',
                trailing: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.star_rounded, size: 17),
                    SizedBox(width: 4),
                    Text('Rate'),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );

    final cards = find.byType(EmployeeTripCard);
    final normalCard = tester.getRect(cards.first);
    final rateCard = tester.getRect(cards.last);
    final completedBadges = find.text('Completed');
    final rateAction = tester.getRect(find.text('Rate'));
    final normalBadge = tester.getRect(completedBadges.first);
    final rateBadge = tester.getRect(completedBadges.last);

    expect((rateBadge.center.dy - rateAction.center.dy).abs(), lessThan(2));
    expect(
      ((normalBadge.center.dy - normalCard.top) - (rateBadge.center.dy - rateCard.top)).abs(),
      lessThan(2),
    );
  });
}
