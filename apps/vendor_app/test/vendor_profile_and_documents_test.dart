import 'package:adhocx_vendor/services/onboarding_provider.dart';
import 'package:adhocx_vendor/shared/theme/theme_provider.dart';
import 'package:adhocx_vendor/user/profile/user_identity_documents_screen.dart';
import 'package:adhocx_vendor/user/profile/user_profile_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

void main() {
  group('Vendor Identity Documents & Profile UI', () {
    testWidgets(
      'UserIdentityDocumentsScreen hides DigiLocker & Profile Photo, renders vendor docs & Submit confirmation dialog',
      (tester) async {
        await tester.pumpWidget(
          MaterialApp(
            home: UserIdentityDocumentsScreen(
              initialProfile: {
                'verificationStatus': 'VERIFIED',
                'verificationType': 'ONBOARDING_VERIFICATION',
                'documents': [
                  {
                    'documentType': 'GST_CERTIFICATE',
                    'title': 'GST Certificate',
                    'fileUrl': 'https://cdn.adhocx.com/gst.pdf?sig=1',
                  },
                ],
                'pendingDocumentChanges': {
                  'stagedDocTypes': ['GST_CERTIFICATE'],
                },
              },
            ),
          ),
        );
        await tester.pump();

        expect(find.textContaining('DigiLocker'), findsNothing);
        expect(find.textContaining('Profile Photo'), findsNothing);
        expect(find.text('GST Certificate'), findsOneWidget);
        expect(find.text('Company PAN Card'), findsOneWidget);

        await tester.drag(find.byType(ListView), const Offset(0, -400));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Submit for Verification'));
        await tester.pumpAndSettle();

        expect(find.text('Confirm Document Verification'), findsOneWidget);
        expect(find.text('Confirm for Verification'), findsOneWidget);

        await tester.tap(find.text('Cancel'));
        await tester.pumpAndSettle();
      },
    );

    testWidgets('UserProfileScreen hides redundant Change Photo text',
        (tester) async {
      await tester.pumpWidget(
        MultiProvider(
          providers: [
            ChangeNotifierProvider(create: (_) => ThemeProvider()),
            ChangeNotifierProvider(create: (_) => OnboardingProvider()),
          ],
          child: const MaterialApp(
            home: UserProfileScreen(),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('Change Photo'), findsNothing);
      expect(find.text('Verified Partner'), findsOneWidget);
    });
  });
}
