import 'package:adhocx_vendor/user/support/user_ticket_details_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('Vendor Ticket Details Screen UI', () {
    testWidgets(
        'hides Open/In-Progress/Resolved interactive ChoiceChip toggles and renders resolution text',
        (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: UserTicketDetailsScreen(
            initialState: TicketStatusState.resolved,
            ticketData: {
              'id': 'e95c36a3-0000-4000-8000-000000000001',
              'ticketId': 'TKT-E95C36A3',
              'category': 'Trip Assistance Request',
              'subject': 'Money',
              'status': 'RESOLVED',
              'resolutionText':
                  'Your dispute has been reviewed and approved by support.',
              'updatedAt': '2026-12-11T11:39:00.000Z',
            },
          ),
        ),
      );
      await tester.pump();

      expect(find.byType(ChoiceChip), findsNothing);
      expect(find.text('TKT-E95C36A3'), findsOneWidget);
      expect(find.text('Resolved'), findsWidgets);
      expect(
        find.text('Your dispute has been reviewed and approved by support.'),
        findsWidgets,
      );
    });

    testWidgets(
        'renders server updates timeline and initial star rating from ticket payload',
        (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: UserTicketDetailsScreen(
            initialState: TicketStatusState.resolved,
            ticketData: {
              'id': 'tkt-timeline-1',
              'ticketId': 'TKT-TML01',
              'category': 'Trip Assistance Request',
              'subject': 'Invoice issue',
              'status': 'RESOLVED',
              'rating': 4,
              'updates': [
                {
                  'date': '2026-12-12T09:00:00.000Z',
                  'text': 'Ticket received by support desk.',
                },
                {
                  'date': '2026-12-12T10:15:00.000Z',
                  'text': 'Assigned to senior specialist.',
                },
              ],
            },
          ),
        ),
      );
      await tester.pump();

      expect(find.text('Ticket received by support desk.'), findsOneWidget);
      expect(find.text('Assigned to senior specialist.'), findsOneWidget);
      expect(find.byIcon(Icons.star), findsNWidgets(4));
      expect(find.byIcon(Icons.star_border), findsOneWidget);
    });
  });
}
