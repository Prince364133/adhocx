import 'package:adhocx/core/networking/api_client.dart';
import 'package:adhocx/services/auth_service.dart';
import 'package:adhocx/user/support/user_ticket_details_screen.dart';
import 'package:adhocx/widgets/common/account_reactivation_dialog.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('Phase 9: UserTicketDetailsScreen production UI', () {
    testWidgets('hides Open/In-Progress/Resolved interactive ChoiceChip toggles and renders resolution text',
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

    testWidgets('renders server updates timeline and initial star rating from ticket payload',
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

  group('Phase 10: Disabled account detection & reactivation dialog', () {
    test('extractDisabledAccountChallenge parses HttpExceptionFilter ACCOUNT_DISABLED payload', () {
      final err = ApiException(
        statusCode: 403,
        message: 'Your account already exists and is currently disabled.',
        data: {
          'success': false,
          'error': {
            'code': 'ACCOUNT_DISABLED',
            'message': 'Your account already exists and is currently disabled.',
            'details': {
              'code': 'ACCOUNT_DISABLED',
              'reactivationEligible': true,
              'reactivationToken': 'tok_reactivate_999',
            },
          },
        },
      );

      final challenge = extractDisabledAccountChallenge(err);
      expect(challenge, isNotNull);
      expect(challenge!.reactivationToken, 'tok_reactivate_999');
    });

    testWidgets('showAccountReactivationDialog triggers reactivation callback when Reactivate Account is tapped',
        (tester) async {
      UserModel? resolvedUser;
      String? passedToken;

      final err = ApiException(
        statusCode: 403,
        message: 'Your account already exists and is currently disabled.',
        data: {
          'success': false,
          'error': {
            'code': 'ACCOUNT_DISABLED',
            'details': {
              'code': 'ACCOUNT_DISABLED',
              'reactivationToken': 'tok_reactivate_abc',
            },
          },
        },
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Builder(
            builder: (context) => Scaffold(
              body: ElevatedButton(
                onPressed: () async {
                  resolvedUser = await showAccountReactivationDialog(
                    context: context,
                    error: err,
                    onReactivate: (token) async {
                      passedToken = token;
                      return UserModel(
                        id: 'usr-1',
                        role: 'VENDOR',
                        fullName: 'Test Vendor',
                      );
                    },
                  );
                },
                child: const Text('Trigger Sign In Error'),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Trigger Sign In Error'));
      await tester.pumpAndSettle();

      expect(find.text('Account Already Exists'), findsOneWidget);
      expect(find.text('Reactivate Account'), findsOneWidget);

      await tester.tap(find.text('Reactivate Account'));
      await tester.pumpAndSettle();

      expect(passedToken, 'tok_reactivate_abc');
      expect(resolvedUser, isNotNull);
      expect(resolvedUser!.id, 'usr-1');
    });
  });
}
