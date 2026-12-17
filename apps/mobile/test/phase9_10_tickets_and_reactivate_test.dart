import 'package:adhocx/core/networking/api_client.dart';
import 'package:adhocx/services/auth_service.dart';
import 'package:adhocx/widgets/common/account_reactivation_dialog.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {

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
