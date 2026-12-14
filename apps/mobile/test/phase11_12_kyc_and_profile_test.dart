import 'package:adhocx/core/networking/api_client.dart';
import 'package:adhocx/presentation/13_onboarding_documents_screen/onboarding_documents_screen.dart';
import 'package:adhocx/presentation/profile_screen/edit_personal_info_screen.dart';
import 'package:adhocx/presentation/profile_screen/kyc_verification_screen.dart';
import 'package:adhocx/services/auth_service.dart';
import 'package:adhocx/services/onboarding_provider.dart';
import 'package:adhocx/shared/theme/theme_provider.dart';
import 'package:adhocx/user/profile/user_identity_documents_screen.dart';
import 'package:adhocx/user/profile/user_profile_screen.dart';
import 'package:adhocx/widgets/common/contact_otp_verification_dialog.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

void main() {
  group('Phase 11: Identity Documents Overhaul', () {
    test('resolveDocumentUrl maps localhost URLs to ApiClient origin instead of production', () {
      final expectedOrigin =
          ApiClient.instance.baseUrl.replaceFirst(RegExp(r'/api/v1/?$'), '');
      expect(
        KycVerificationScreen.resolveDocumentUrl('http://localhost:3000/uploads/dl.jpg'),
        '$expectedOrigin/uploads/dl.jpg',
      );
      expect(
        KycVerificationScreen.resolveDocumentUrl('https://cdn.adhocx.com/docs/pan.pdf'),
        'https://cdn.adhocx.com/docs/pan.pdf',
      );
    });

    testWidgets(
      'removes DigiLocker box and Profile Photo row, shows reviewable documents and Submit warning dialog',
      (tester) async {
        await tester.pumpWidget(
          MaterialApp(
            home: KycVerificationScreen(
              initialFilter: 'identity',
              initialProfile: {
                'verificationStatus': 'VERIFIED',
                'dlFrontUrl': 'https://cdn.adhocx.com/dl.jpg',
                'aadharFrontUrl': 'https://cdn.adhocx.com/adh.jpg',
                'panDocUrl': 'https://cdn.adhocx.com/pan.jpg',
                'pendingDocumentChanges': {
                  'stagedDocTypes': ['DRIVING_LICENSE'],
                },
              },
            ),
          ),
        );
        await tester.pump();

        // DigiLocker & Profile Photo / Selfie must be completely removed
        expect(find.textContaining('DigiLocker'), findsNothing);
        expect(find.textContaining('Profile Photo'), findsNothing);

        // Reviewable Identity documents ARE shown
        expect(find.text('Driving License'), findsOneWidget);
        expect(find.text('Aadhaar Card'), findsOneWidget);
        expect(find.text('PAN Card'), findsOneWidget);

        // Submit for Verification button is shown when updated doc is staged
        await tester.drag(find.byType(ListView), const Offset(0, -400));
        await tester.pumpAndSettle();
        final submitBtn = find.text('Submit for Verification');
        expect(submitBtn, findsOneWidget);
        await tester.tap(submitBtn);
        await tester.pumpAndSettle();

        // Warning confirmation dialog appears before submitting
        expect(find.text('Confirm Document Verification'), findsOneWidget);
        expect(find.textContaining('Document Update Verification'), findsWidgets);
        expect(find.text('Confirm for Verification'), findsOneWidget);

        await tester.tap(find.text('Cancel'));
        await tester.pumpAndSettle();
      },
    );

    testWidgets(
      'OnboardingDocumentsScreen removes DigiLocker banner and DigiLocker buttons',
      (tester) async {
        await tester.pumpWidget(
          MultiProvider(
            providers: [
              ChangeNotifierProvider(create: (_) => OnboardingProvider()),
            ],
            child: const MaterialApp(
              home: OnboardingDocumentsScreen(),
            ),
          ),
        );
        await tester.pump();

        expect(find.textContaining('DigiLocker'), findsNothing);
        expect(find.textContaining('Verify with DigiLocker'), findsNothing);
      },
    );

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
  });

  group('Phase 12: Profile Photo UI, Locked Fields & Contact OTP Dialog', () {
    testWidgets('UserProfileScreen hides redundant Change Photo text', (tester) async {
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

    testWidgets(
      'EditPersonalInfoScreen locks Full Name, DOB, Gender and gates Email/Phone behind OTP Update buttons',
      (tester) async {
        await tester.pumpWidget(
          MultiProvider(
            providers: [
              ChangeNotifierProvider(create: (_) => OnboardingProvider()),
            ],
            child: const MaterialApp(
              home: EditPersonalInfoScreen(
                initialProfile: {
                  'fullName': 'Pradeep Kudipudi',
                  'email': 'pradeep@example.com',
                  'phone': '+919663333691',
                  'dateOfBirth': '12 Nov 2002',
                  'gender': 'Male',
                  'address': 'Hyderabad',
                },
              ),
            ),
          ),
        );
        await tester.pump();

        // Locked Name & DOB TextFields are disabled
        final nameFieldFinder = find.widgetWithText(TextField, 'Pradeep Kudipudi');
        expect(nameFieldFinder, findsOneWidget);
        expect(tester.widget<TextField>(nameFieldFinder).enabled, isFalse);

        final dobFieldFinder = find.widgetWithText(TextField, '12 Nov 2002');
        expect(dobFieldFinder, findsOneWidget);
        expect(tester.widget<TextField>(dobFieldFinder).enabled, isFalse);

        // Gender is rendered locked (no DropdownButton)
        expect(find.byType(DropdownButton<String>), findsNothing);
        expect(find.text('Male'), findsOneWidget);

        // Email & Phone have OTP Update triggers (2 Update buttons)
        expect(find.text('Update'), findsNWidgets(2));
      },
    );

    testWidgets('showContactOtpVerificationDialog runs Email OTP request -> verify flow', (tester) async {
      String? requestedChannel;
      String? requestedValue;
      String? verifiedOtp;
      UserModel? resultUser;

      await tester.pumpWidget(
        MaterialApp(
          home: Builder(
            builder: (context) => Scaffold(
              body: ElevatedButton(
                onPressed: () async {
                  resultUser = await showContactOtpVerificationDialog(
                    context: context,
                    channel: 'EMAIL',
                    currentValue: 'old@company.com',
                    onRequestOtp: (ch, val) async {
                      requestedChannel = ch;
                      requestedValue = val;
                    },
                    onVerifyOtp: (ch, val, otp) async {
                      verifiedOtp = otp;
                      return UserModel(
                        id: 'usr-1',
                        role: 'DRIVER',
                        email: val,
                      );
                    },
                  );
                },
                child: const Text('Open OTP Dialog'),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Open OTP Dialog'));
      await tester.pumpAndSettle();

      await tester.enterText(
        find.widgetWithText(TextField, 'New Email Address'),
        'updated@company.com',
      );
      await tester.tap(find.text('Send OTP'));
      await tester.pumpAndSettle();

      expect(requestedChannel, 'EMAIL');
      expect(requestedValue, 'updated@company.com');

      await tester.enterText(
        find.widgetWithText(TextField, '6-Digit Verification OTP'),
        '654321',
      );
      await tester.tap(find.text('Verify & Update'));
      await tester.pumpAndSettle();

      expect(verifiedOtp, '654321');
      expect(resultUser?.email, 'updated@company.com');
    });
  });
}
