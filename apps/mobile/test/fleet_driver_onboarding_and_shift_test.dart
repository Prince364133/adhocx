import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:adhocx/services/onboarding_provider.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUpAll(() {
    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(
      const MethodChannel('plugins.it_nomads.com/flutter_secure_storage'),
      (MethodCall call) async => null,
    );
  });

  setUp(() {
    SharedPreferences.setMockInitialValues(<String, Object>{});
  });

  test('Fleet-code onboarding skips personal vehicle requirements and enforces them when cleared', () {
    final provider = OnboardingProvider();
    provider.setRole('DRIVER');
    provider.setPersonalDetails(
      fullName: 'Vikram Fleet Driver',
      phone: '+919876543210',
      email: 'vikram@example.com',
      address: 'HSR Layout, Bengaluru',
      emergencyContactName: 'Ravi',
      emergencyContactPhone: '+919876543211',
      dateOfBirth: DateTime(1994, 4, 15),
      gender: 'Male',
    );
    provider.setDocumentUrl('DRIVING_LICENSE', 'https://cdn.example.com/dl.jpg');
    provider.setDocumentUrl('AADHAR_FRONT', 'https://cdn.example.com/adh-f.jpg');
    provider.setDocumentUrl('AADHAR_BACK', 'https://cdn.example.com/adh-b.jpg');
    provider.setDocumentUrl('PAN_CARD', 'https://cdn.example.com/pan.jpg');
    provider.setDocumentUrl('PROFILE_PHOTO', 'https://cdn.example.com/selfie.jpg');

    // Without fleet code: vehicle pillar must fail validation
    final withoutFleet = provider.validateAllForSubmission();
    expect(provider.isJoiningFleet, isFalse);
    expect(withoutFleet.vehicleComplete, isFalse);
    expect(withoutFleet.isAllComplete, isFalse);
    expect(withoutFleet.firstMissingStep, OnboardingStepTarget.vehicleDetails);

    // With validated Fleet Code: vehicle pillar is skipped and checklist passes 100%
    provider.setFleetCode(
      'FLT-APEX01',
      fleetId: 'fleet-1',
      fleetName: 'Apex Travels',
      validated: true,
    );
    final withFleet = provider.validateAllForSubmission();
    expect(provider.isJoiningFleet, isTrue);
    expect(withFleet.vehicleComplete, isTrue);
    expect(withFleet.vehicleMissing, isEmpty);
    expect(withFleet.isAllComplete, isTrue);
    expect(withFleet.firstMissingStep, isNull);

    // Clearing Fleet Code restores personal vehicle requirement
    provider.clearFleetCode();
    final cleared = provider.validateAllForSubmission();
    expect(provider.isJoiningFleet, isFalse);
    expect(cleared.vehicleComplete, isFalse);
    expect(cleared.isAllComplete, isFalse);
  });
}
