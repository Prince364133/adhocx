import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:adhocx/presentation/waitlist_gate_screen/widgets/waitlist_rejected_widget.dart';
import 'package:adhocx/services/auth_service.dart';
import 'package:adhocx/services/onboarding_provider.dart';
import 'package:adhocx/theme/app_theme.dart';
import 'package:adhocx/widgets/common/app_document_upload_tile.dart';

void main() {
  group('Verification Rejection & Scoped Resubmission', () {
    test('UserModel parses driverProfile.rejectedItems cleanly', () {
      final user = UserModel.fromJson({
        'id': 'usr-1',
        'name': 'Ramesh Kumar',
        'role': 'DRIVER',
        'verificationStatus': 'REJECTED',
        'driverProfile': {
          'verificationStatus': 'REJECTED',
          'rejectionReason': 'PAN card photo is blurry',
          'rejectedItems': [
            {
              'key': 'PAN_CARD',
              'label': 'PAN Card',
              'category': 'IDENTITY_DOC',
              'note': 'Edges are cropped',
            },
            {
              'key': 'FULL_NAME',
              'label': 'Full Legal Name',
              'category': 'BASIC_DETAILS',
              'note': 'Does not match Aadhaar',
            },
          ],
        },
      });

      expect(user.rejectedItems.length, 2);
      expect(user.rejectedItems[0].key, 'PAN_CARD');
      expect(user.rejectedItems[0].note, 'Edges are cropped');
      expect(user.rejectedItems[1].key, 'FULL_NAME');
      expect(user.rejectedItems[1].category, 'BASIC_DETAILS');
    });

    test('OnboardingProvider scopes rejected items, normalizes aliases, tracks resolution & preserves unflagged docs', () {
      final provider = OnboardingProvider();
      provider.hydrateFromDriverProfile({
        'verificationStatus': 'REJECTED',
        'fullName': 'Ramesh Kumar',
        'phone': '+919876543210',
        'aadharFrontUrl': '/uploads/aadhar-f.jpg',
        'aadharBackUrl': '/uploads/aadhar-b.jpg',
        'panDocUrl': '/uploads/pan.jpg',
        'dlFrontUrl': '/uploads/dl.jpg',
        'rcFrontUrl': '/uploads/rc-f.jpg',
        'rejectedItems': [
          {
            'key': 'AADHAAR_FRONT',
            'label': 'Aadhaar Front',
            'category': 'IDENTITY_DOC',
            'note': 'Blurry photo',
          },
          {
            'key': 'INSURANCE',
            'label': 'Insurance Certificate',
            'category': 'VEHICLE_DOC',
            'note': 'Expired policy',
          },
        ],
      });

      expect(provider.isResubmissionMode, isTrue);
      // Canonical normalization AADHAAR_FRONT -> AADHAR_FRONT
      expect(provider.isItemRejected('AADHAR_FRONT'), isTrue);
      expect(provider.isItemRejected('PAN_CARD'), isFalse);
      expect(provider.aadharBackUrl, '/uploads/aadhar-b.jpg');
      expect(provider.drivingLicenseUrl, '/uploads/dl.jpg');

      expect(
        provider.nextUnresolvedRejectedStep(),
        OnboardingStepTarget.identityDocs,
      );

      // Marking non-flagged doc does nothing; marking AADHAR_FRONT advances to vehicleDetails
      provider.markRejectedItemResolved('PAN_CARD');
      expect(provider.areAllRejectedItemsResolved, isFalse);

      provider.markRejectedItemResolved('AADHAR_FRONT');
      expect(provider.isItemResolved('AADHAR_FRONT'), isTrue);
      expect(
        provider.nextUnresolvedRejectedStep(afterStep: OnboardingStepTarget.identityDocs),
        OnboardingStepTarget.vehicleDetails,
      );

      provider.markRejectedItemResolved('INSURANCE');
      expect(provider.areAllRejectedItemsResolved, isTrue);
      expect(provider.nextUnresolvedRejectedStep(), isNull);
    });

    testWidgets('WaitlistRejectedWidget renders exact description, flagged items, and triggers item callback', (tester) async {
      VerificationRejectedItem? tappedItem;
      final items = [
        const VerificationRejectedItem(
          key: 'PAN_CARD',
          label: 'PAN Card',
          category: 'IDENTITY_DOC',
          note: 'Photo is cropped',
        ),
        const VerificationRejectedItem(
          key: 'FULL_NAME',
          label: 'Full Legal Name',
          category: 'BASIC_DETAILS',
          note: 'Include surname',
        ),
      ];

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: Scaffold(
            body: WaitlistRejectedWidget(
              reason: 'Admin rejected PAN and name',
              rejectedItems: items,
              onReApply: () {},
              onReUploadItem: (item) => tappedItem = item,
            ),
          ),
        ),
      );

      expect(find.text('Admin rejected PAN and name'), findsOneWidget);
      expect(find.text('PAN Card'), findsOneWidget);
      expect(find.text('Photo is cropped'), findsOneWidget);
      expect(find.text('Re-Upload'), findsOneWidget);
      expect(find.text('Edit'), findsOneWidget);

      await tester.tap(find.text('Re-Upload'));
      await tester.pump();
      expect(tappedItem?.key, 'PAN_CARD');
    });

    testWidgets('AppDocumentUploadTile unlocks rejected DigiLocker doc and locks preserved doc', (tester) async {
      int rejectedTaps = 0;
      int preservedTaps = 0;

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: Scaffold(
            body: Column(
              children: [
                AppDocumentUploadTile(
                  title: 'Aadhaar Front',
                  subtitle: 'Front side of Aadhaar card',
                  icon: Icons.badge_outlined,
                  isUploaded: true,
                  isVerifiedDigitally: true,
                  isRejected: true,
                  rejectionNote: 'Corner cut off',
                  onUploadTap: () => rejectedTaps++,
                ),
                AppDocumentUploadTile(
                  title: 'PAN Card',
                  subtitle: 'PAN card photo',
                  icon: Icons.credit_card_outlined,
                  isUploaded: true,
                  isPreserved: true,
                  onUploadTap: () => preservedTaps++,
                ),
              ],
            ),
          ),
        ),
      );

      expect(find.text('Re-Upload'), findsOneWidget);
      expect(find.text('Corner cut off'), findsOneWidget);
      expect(find.text('Preserved'), findsOneWidget);

      await tester.tap(find.text('Aadhaar Front'));
      await tester.tap(find.text('PAN Card'));
      await tester.pump();

      expect(rejectedTaps, 1);
      expect(preservedTaps, 0);
    });
  });
}
