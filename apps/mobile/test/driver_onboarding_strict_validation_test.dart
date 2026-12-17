import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import 'package:adhocx/presentation/11_onboarding_personal_screen/onboarding_personal_screen.dart';
import 'package:adhocx/presentation/12_onboarding_vehicle_screen/onboarding_vehicle_screen.dart';
import 'package:adhocx/presentation/13_onboarding_documents_screen/onboarding_documents_screen.dart';
import 'package:adhocx/presentation/14_onboarding_review_screen/onboarding_review_screen.dart';
import 'package:adhocx/routes/app_routes.dart';
import 'package:adhocx/services/auth_provider.dart';
import 'package:adhocx/services/auth_service.dart';
import 'package:adhocx/services/driver_service.dart';
import 'package:adhocx/services/onboarding_provider.dart';
import 'package:adhocx/theme/app_theme.dart';

class _FakeAuthService implements AuthService {
  @override
  UserModel? get currentUser => null;

  @override
  Future<UserModel?> fetchCurrentUser({bool forceRefresh = false}) async => null;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FakeDriverService implements DriverService {
  Map<String, dynamic> profilePayload = <String, dynamic>{};
  bool submitKycCalled = false;
  int submitKycCount = 0;
  String? lastFleetCode;
  String? lastModelYear;
  String? lastColor;
  Map<String, dynamic>? lastVehicleDetails;

  @override
  Future<dynamic> getProfile({bool forceRefresh = false}) async => profilePayload;

  @override
  Future<dynamic> updateProfile(Map<String, dynamic> data) async =>
      <String, dynamic>{'success': true};

  @override
  Future<dynamic> submitKyc({
    String? fleetCode,
    String? referralCode,
    String? licenseNumber,
    DateTime? licenseExpiry,
    required List<String> documentUrls,
    required Map<String, dynamic> vehicleDetails,
    String? phone,
    String? email,
    String? fullName,
    String? profilePhotoUrl,
    String? dateOfBirth,
    String? gender,
    String? address,
    String? emergencyContactName,
    String? emergencyContactPhone,
    String? dlFrontUrl,
    String? dlBackUrl,
    String? rcDocUrl,
    String? rcFrontUrl,
    String? rcBackUrl,
    String? insuranceDocUrl,
    String? vehiclePhotoUrl,
    String? aadharFrontUrl,
    String? aadharBackUrl,
    String? panDocUrl,
    String? dlNumber,
    String? panNumber,
    String? rcNumber,
    String? color,
    String? modelYear,
    String? insurancePolicyNumber,
    String? insuranceCompany,
    String? insuranceExpiry,
  }) async {
    submitKycCalled = true;
    submitKycCount++;
    lastFleetCode = fleetCode;
    lastModelYear = modelYear;
    lastColor = color;
    lastVehicleDetails = vehicleDetails;
    return <String, dynamic>{'success': true, 'verificationStatus': 'UNDER_REVIEW'};
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void _fillBasicDetails(OnboardingProvider p) {
  p.setPersonalDetails(
    fullName: 'Ravi Kumar',
    dateOfBirth: DateTime(1994, 5, 10),
    gender: 'Male',
    phone: '9876543210',
    email: 'ravi@example.com',
    address: 'Plot 12, Madhapur, Hyderabad',
    emergencyContactName: 'Suresh Kumar',
    emergencyContactPhone: '9876500001',
  );
}

void _fillIdentityDocs(OnboardingProvider p) {
  p.setDocumentUrl('DRIVING_LICENSE', 'https://cdn.example.com/dl.jpg');
  p.setDocumentUrl('AADHAR_FRONT', 'https://cdn.example.com/aadhaar_f.jpg');
  p.setDocumentUrl('AADHAR_BACK', 'https://cdn.example.com/aadhaar_b.jpg');
  p.setDocumentUrl('PAN_CARD', 'https://cdn.example.com/pan.jpg');
}

void _fillFaceSelfie(OnboardingProvider p) {
  p.setDocumentUrl('PROFILE_PHOTO', 'https://cdn.example.com/selfie.jpg');
}

void _fillVehicleDetailsAndDocs(OnboardingProvider p) {
  p.setVehicleDetails(
    vehicleType: 'SEDAN',
    carModel: 'Maruti Dzire',
    color: 'White',
    registrationNumber: 'TS09AB1234',
    modelYear: '2024',
  );
  p.setDocumentUrl('RC_FRONT', 'https://cdn.example.com/rc_f.jpg');
  p.setDocumentUrl('RC_BACK', 'https://cdn.example.com/rc_b.jpg');
  p.setDocumentUrl('INSURANCE', 'https://cdn.example.com/ins.jpg');
}

Widget _buildRouterHarness({
  required OnboardingProvider onboarding,
  required _FakeDriverService driverService,
}) {
  final router = GoRouter(
    initialLocation: AppRoutes.onboardingReviewScreen,
    routes: [
      GoRoute(
        path: AppRoutes.onboardingReviewScreen,
        builder: (_, __) => const OnboardingReviewScreen(),
      ),
      GoRoute(
        path: AppRoutes.onboardingPersonalScreen,
        builder: (_, __) => const Scaffold(
          body: Center(child: Text('TARGET_PERSONAL_SCREEN')),
        ),
      ),
      GoRoute(
        path: AppRoutes.onboardingDocumentsScreen,
        builder: (_, __) => const Scaffold(
          body: Center(child: Text('TARGET_DOCUMENTS_SCREEN')),
        ),
      ),
      GoRoute(
        path: AppRoutes.onboardingFaceVerificationScreen,
        builder: (_, __) => const Scaffold(
          body: Center(child: Text('TARGET_FACE_SCREEN')),
        ),
      ),
      GoRoute(
        path: AppRoutes.onboardingVehicleScreen,
        builder: (_, __) => const Scaffold(
          body: Center(child: Text('TARGET_VEHICLE_SCREEN')),
        ),
      ),
      GoRoute(
        path: AppRoutes.welcomeSuccessScreen,
        builder: (_, __) => const Scaffold(
          body: Center(child: Text('TARGET_SUCCESS_SCREEN')),
        ),
      ),
    ],
  );

  return MultiProvider(
    providers: [
      ChangeNotifierProvider<AuthProvider>(create: (_) => AuthProvider()),
      ChangeNotifierProvider<OnboardingProvider>.value(value: onboarding),
      Provider<AuthService>(create: (_) => _FakeAuthService()),
      Provider<DriverService>.value(value: driverService),
    ],
    child: MaterialApp.router(
      theme: AppTheme.lightTheme,
      routerConfig: router,
    ),
  );
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  tearDown(() {
    DigioService.instance.latestByTypeNotifier.value = {};
    DigioService.instance.activeDigilockerRequestId.value = null;
  });

  group('Driver PENDING draft vs verification gate guard', () {
    test('PENDING normal driver with partial draft/DL/vehicle stays isOnboarded == false', () {
      final user = UserModel.fromJson({
        'id': 'drv-1',
        'role': 'DRIVER',
        'phone': '9876543210',
        'fullName': 'Ravi Kumar',
        'hasPassword': true,
        'isOnboarded': true, // Even stale cached true must not lock PENDING drivers
        'driverProfile': {
          'verificationStatus': 'PENDING',
          'dlFrontUrl': 'https://cdn.example.com/dl.jpg',
          'vehicleType': 'SEDAN',
          'vehiclePlate': 'TS09AB1234',
        },
      });

      expect(user.verificationStatus, 'PENDING');
      expect(user.isUnderReview, isFalse);
      expect(user.isVerified, isFalse);
      expect(user.isOnboarded, isFalse);

      for (final stepRoute in const [
        AppRoutes.onboardingPersonalScreen,
        AppRoutes.onboardingDocumentsScreen,
        AppRoutes.onboardingFaceVerificationScreen,
        AppRoutes.onboardingVehicleScreen,
        AppRoutes.onboardingReviewScreen,
      ]) {
        expect(AppRoutes.resolveRedirect(user, stepRoute), isNull,
            reason: 'PENDING driver must not bounce to waitlistGate from $stepRoute');
      }

      expect(
        AppRoutes.resolveRedirect(user, AppRoutes.waitlistGateScreen),
        AppRoutes.onboardingPersonalScreen,
      );
      expect(
        AppRoutes.resolveRedirect(user, AppRoutes.kycUploadScreen),
        AppRoutes.onboardingPersonalScreen,
      );
    });

    test('PENDING fleet driver with partial draft stays isOnboarded == false and navigates freely', () {
      final fleetUser = UserModel.fromJson({
        'id': 'flt-drv-1',
        'role': 'DRIVER',
        'isFleetDriver': true,
        'fleetId': 'fleet-1',
        'fleetCode': 'FLT-CNGQK7',
        'hasPassword': true,
        'isOnboarded': true,
        'driverProfile': {
          'verificationStatus': 'PENDING',
          'isFleetDriver': true,
          'fleetCode': 'FLT-CNGQK7',
          'dlFrontUrl': 'https://cdn.example.com/dl.jpg',
        },
      });

      expect(fleetUser.isFleetDriver, isTrue);
      expect(fleetUser.isOnboarded, isFalse);
      expect(AppRoutes.resolveRedirect(fleetUser, AppRoutes.onboardingDocumentsScreen), isNull);
      expect(AppRoutes.resolveRedirect(fleetUser, AppRoutes.onboardingPersonalScreen), isNull);
      expect(AppRoutes.resolveRedirect(fleetUser, AppRoutes.onboardingReviewScreen), isNull);
    });

    test('UNDER_REVIEW driver redirects away from onboarding to waitlistGateScreen', () {
      final submittedUser = UserModel.fromJson({
        'id': 'drv-2',
        'role': 'DRIVER',
        'hasPassword': true,
        'driverProfile': {
          'verificationStatus': 'UNDER_REVIEW',
          'dlFrontUrl': 'https://cdn.example.com/dl.jpg',
        },
      });

      expect(submittedUser.isUnderReview, isTrue);
      expect(submittedUser.isOnboarded, isTrue);
      expect(
        AppRoutes.resolveRedirect(submittedUser, AppRoutes.onboardingDocumentsScreen),
        AppRoutes.waitlistGateScreen,
      );
    });
  });

  group('OnboardingProvider 4-pillar strict validation & hydration', () {
    test('detects missing sections in exact step order (Basic -> Identity -> Face -> Vehicle)', () {
      final p = OnboardingProvider()..setRole('DRIVER');

      // Nothing filled -> Step 1 Basic Details first
      var res = p.validateAllForSubmission();
      expect(res.isAllComplete, isFalse);
      expect(res.firstMissingStep, OnboardingStepTarget.basicDetails);
      expect(res.basicDetailsMissing, containsAll(['Full Legal Name', 'Emergency Contact Name']));

      // Fill Basic Details -> Step 2 Identity Docs next
      _fillBasicDetails(p);
      res = p.validateAllForSubmission();
      expect(res.basicDetailsComplete, isTrue);
      expect(res.firstMissingStep, OnboardingStepTarget.identityDocs);
      expect(res.identityDocsMissing, containsAll(['Driving License', 'PAN Card']));

      // Fill Identity Docs -> Step 3 Face Verification next
      _fillIdentityDocs(p);
      res = p.validateAllForSubmission();
      expect(res.identityDocsComplete, isTrue);
      expect(res.firstMissingStep, OnboardingStepTarget.faceVerification);
      expect(res.faceMissing, contains('Live Face Verification Selfie'));

      // Fill Face Selfie -> Step 4 Vehicle Details & Docs next
      _fillFaceSelfie(p);
      res = p.validateAllForSubmission();
      expect(res.faceVerified, isTrue);
      expect(res.firstMissingStep, OnboardingStepTarget.vehicleDetails);

      // Partial Vehicle (out-of-range year & missing permit/insurance) stays blocked
      p.setVehicleDetails(
        vehicleType: 'SEDAN',
        carModel: 'Maruti Dzire',
        color: 'White',
        registrationNumber: 'TS09AB1234',
        modelYear: '1850',
      );
      res = p.validateAllForSubmission();
      expect(res.vehicleComplete, isFalse);
      expect(
        res.vehicleMissing.any((m) => m.startsWith('Model Year')),
        isTrue,
      );
      expect(res.vehicleMissing, containsAll([
        'Vehicle RC (Front)',
        'Vehicle RC (Back) / Commercial Permit',
        'Commercial Insurance Certificate',
      ]));

      p.setVehicleDetails(
        vehicleType: 'SEDAN',
        carModel: 'Maruti Dzire',
        color: 'White',
        registrationNumber: 'TS09AB1234',
        modelYear: '2099',
      );
      res = p.validateAllForSubmission();
      expect(res.vehicleComplete, isFalse);
      expect(res.vehicleMissing.any((m) => m.startsWith('Model Year')), isTrue);

      // Complete Vehicle -> All 4 complete!
      _fillVehicleDetailsAndDocs(p);
      res = p.validateAllForSubmission();
      expect(res.isAllComplete, isTrue);
      expect(res.missingItems, isEmpty);
      expect(res.firstMissingStep, isNull);
    });

    test('hydrates draft profile from GET /drivers/profile without clobbering edited fields', () {
      final p = OnboardingProvider()..setRole('DRIVER');
      p.setPersonalDetails(fullName: 'Edited Name');

      p.hydrateFromDriverProfile({
        'fullName': 'Server Name',
        'phone': '9876543210',
        'address': 'Hitec City, Hyderabad',
        'emergencyContactName': 'Anil',
        'emergencyContactPhone': '9998887776',
        'vehicleType': 'SUV',
        'vehicleModel': 'Toyota Innova',
        'vehiclePlate': 'TS08XY9999',
        'vehicleColor': 'Silver',
        'modelYear': '2025',
        'fleetCode': 'FLT-CNGQK7',
        'referralCode': 'OWN-SHARE-CODE',
        'dlFrontUrl': 'https://cdn.example.com/dl.jpg',
        'profilePhotoUrl': 'https://cdn.example.com/selfie.jpg',
      }, notify: false);

      expect(p.fullName, 'Edited Name'); // preserved in-memory edit
      expect(p.phone, '9876543210');
      expect(p.address, 'Hitec City, Hyderabad');
      expect(p.emergencyContactName, 'Anil');
      expect(p.vehicleType, 'SUV');
      expect(p.carModel, 'Toyota Innova');
      expect(p.registrationNumber, 'TS08XY9999');
      expect(p.color, 'Silver');
      expect(p.modelYear, '2025');
      expect(p.fleetCode, isEmpty);
      expect(p.referralCode, isEmpty);
      expect(p.drivingLicenseUrl, 'https://cdn.example.com/dl.jpg');
      expect(p.profilePhotoUrl, 'https://cdn.example.com/selfie.jpg');

      p.setFleetCode('FLT-CNGQK7');
      expect(p.fleetCode, 'FLT-CNGQK7');
    });
  });

  group('OnboardingReviewScreen strict checklist & auto-navigation', () {
    testWidgets('blocks submission & auto-navigates to Identity Docs when Basic complete but Docs missing',
        (WidgetTester tester) async {
      final onboarding = OnboardingProvider()..setRole('DRIVER');
      _fillBasicDetails(onboarding);
      final fakeDriver = _FakeDriverService();

      await tester.pumpWidget(_buildRouterHarness(
        onboarding: onboarding,
        driverService: fakeDriver,
      ));
      await tester.pumpAndSettle();

      expect(find.text('1. Basic Details'), findsOneWidget);
      expect(find.text('1 / 4 Complete'), findsOneWidget);
      expect(find.text('SUBMIT FOR VERIFICATION'), findsOneWidget);

      final submitBtn = find.text('SUBMIT FOR VERIFICATION');
      await tester.ensureVisible(submitBtn);
      await tester.tap(submitBtn);
      await tester.pumpAndSettle();

      expect(fakeDriver.submitKycCalled, isFalse);
      expect(find.text('TARGET_DOCUMENTS_SCREEN'), findsOneWidget);
    });

    testWidgets('blocks submission & auto-navigates to Face Verification when Basic+Docs done but Selfie missing',
        (WidgetTester tester) async {
      final onboarding = OnboardingProvider()..setRole('DRIVER');
      _fillBasicDetails(onboarding);
      _fillIdentityDocs(onboarding);
      final fakeDriver = _FakeDriverService();

      await tester.pumpWidget(_buildRouterHarness(
        onboarding: onboarding,
        driverService: fakeDriver,
      ));
      await tester.pumpAndSettle();

      expect(find.text('2 / 4 Complete'), findsOneWidget);

      final submitBtn = find.text('SUBMIT FOR VERIFICATION');
      await tester.ensureVisible(submitBtn);
      await tester.tap(submitBtn);
      await tester.pumpAndSettle();

      expect(fakeDriver.submitKycCalled, isFalse);
      expect(find.text('TARGET_FACE_SCREEN'), findsOneWidget);
    });

    testWidgets('blocks submission & auto-navigates to Vehicle Screen when Vehicle Details/Docs missing',
        (WidgetTester tester) async {
      final onboarding = OnboardingProvider()..setRole('DRIVER');
      _fillBasicDetails(onboarding);
      _fillIdentityDocs(onboarding);
      _fillFaceSelfie(onboarding);
      final fakeDriver = _FakeDriverService();

      await tester.pumpWidget(_buildRouterHarness(
        onboarding: onboarding,
        driverService: fakeDriver,
      ));
      await tester.pumpAndSettle();

      expect(find.text('3 / 4 Complete'), findsOneWidget);

      final submitBtn = find.text('SUBMIT FOR VERIFICATION');
      await tester.ensureVisible(submitBtn);
      await tester.tap(submitBtn);
      await tester.pumpAndSettle();

      expect(fakeDriver.submitKycCalled, isFalse);
      expect(find.text('TARGET_VEHICLE_SCREEN'), findsOneWidget);
    });

    testWidgets('allows independent driver submission & passes year + color when all 4 pillars complete',
        (WidgetTester tester) async {
      final onboarding = OnboardingProvider()..setRole('DRIVER');
      _fillBasicDetails(onboarding);
      _fillIdentityDocs(onboarding);
      _fillFaceSelfie(onboarding);
      _fillVehicleDetailsAndDocs(onboarding);
      final fakeDriver = _FakeDriverService();

      await tester.pumpWidget(_buildRouterHarness(
        onboarding: onboarding,
        driverService: fakeDriver,
      ));
      await tester.pumpAndSettle();

      expect(find.text('4 / 4 Complete'), findsOneWidget);

      final submitBtn = find.text('SUBMIT FOR VERIFICATION');
      await tester.ensureVisible(submitBtn);
      await tester.tap(submitBtn);
      await tester.pumpAndSettle();

      expect(fakeDriver.submitKycCalled, isTrue);
      expect(fakeDriver.submitKycCount, 1);
      expect(fakeDriver.lastFleetCode, isNull);
      expect(fakeDriver.lastModelYear, '2024');
      expect(fakeDriver.lastColor, 'White');
      expect(find.text('TARGET_SUCCESS_SCREEN'), findsOneWidget);
    });

    testWidgets('allows fleet driver submission & skips vehicle details/docs when 3 identity pillars complete',
        (WidgetTester tester) async {
      final onboarding = OnboardingProvider()..setRole('DRIVER');
      onboarding.setFleetCode('FLT-CNGQK7', fleetId: 'fleet-1', fleetName: 'Goway', validated: true);
      _fillBasicDetails(onboarding);
      _fillIdentityDocs(onboarding);
      _fillFaceSelfie(onboarding);
      final fakeDriver = _FakeDriverService();

      await tester.pumpWidget(_buildRouterHarness(
        onboarding: onboarding,
        driverService: fakeDriver,
      ));
      await tester.pumpAndSettle();

      expect(find.text('3 / 3 Complete'), findsOneWidget);
      expect(find.text('Fleet Code: FLT-CNGQK7'), findsOneWidget);

      final submitBtn = find.text('SUBMIT FOR VERIFICATION');
      await tester.ensureVisible(submitBtn);
      await tester.tap(submitBtn);
      await tester.pumpAndSettle();

      expect(fakeDriver.submitKycCalled, isTrue);
      expect(fakeDriver.submitKycCount, 1);
      expect(fakeDriver.lastFleetCode, 'FLT-CNGQK7');
      expect(fakeDriver.lastModelYear, isNull);
      expect(fakeDriver.lastColor, isNull);
      expect(find.text('TARGET_SUCCESS_SCREEN'), findsOneWidget);
    });
  });

  group('v2 target-screen missing prompt banner & draft preservation', () {
    testWidgets('auto-navigates from OnboardingReviewScreen to real OnboardingDocumentsScreen and renders inline missing-fields banner',
        (WidgetTester tester) async {
      final onboarding = OnboardingProvider()..setRole('DRIVER');
      _fillBasicDetails(onboarding);
      final fakeDriver = _FakeDriverService();

      final router = GoRouter(
        initialLocation: AppRoutes.onboardingReviewScreen,
        routes: [
          GoRoute(
            path: AppRoutes.onboardingReviewScreen,
            builder: (_, __) => const OnboardingReviewScreen(),
          ),
          GoRoute(
            path: AppRoutes.onboardingDocumentsScreen,
            builder: (_, __) => const OnboardingDocumentsScreen(),
          ),
          GoRoute(
            path: AppRoutes.onboardingPersonalScreen,
            builder: (_, __) => const OnboardingPersonalScreen(),
          ),
          GoRoute(
            path: AppRoutes.onboardingVehicleScreen,
            builder: (_, __) => const OnboardingVehicleScreen(),
          ),
        ],
      );

      await tester.pumpWidget(
        MultiProvider(
          providers: [
            ChangeNotifierProvider<AuthProvider>(create: (_) => AuthProvider()),
            ChangeNotifierProvider<OnboardingProvider>.value(value: onboarding),
            Provider<AuthService>(create: (_) => _FakeAuthService()),
            Provider<DriverService>.value(value: fakeDriver),
          ],
          child: MaterialApp.router(
            theme: AppTheme.lightTheme,
            routerConfig: router,
          ),
        ),
      );
      await tester.pumpAndSettle();

      final submitBtn = find.text('SUBMIT FOR VERIFICATION');
      await tester.ensureVisible(submitBtn);
      await tester.tap(submitBtn);
      await tester.pumpAndSettle();

      // Should land cleanly on real OnboardingDocumentsScreen with BOTH toast and inline alert banner displayed
      expect(find.text('Verify Identity'), findsOneWidget);
      expect(
        find.textContaining('Complete all required sections before submitting:'),
        findsAtLeastNWidgets(2),
      );
    });

    testWidgets('OnboardingVehicleScreen preserves typed fields across back navigation without category fallback',
        (WidgetTester tester) async {
      final onboarding = OnboardingProvider()..setRole('DRIVER');
      final router = GoRouter(
        initialLocation: AppRoutes.onboardingVehicleScreen,
        routes: [
          GoRoute(
            path: AppRoutes.onboardingVehicleScreen,
            builder: (_, __) => const OnboardingVehicleScreen(),
          ),
          GoRoute(
            path: AppRoutes.onboardingFaceVerificationScreen,
            builder: (_, __) => const Scaffold(
              body: Center(child: Text('FACE_STEP_BACK_TARGET')),
            ),
          ),
        ],
      );

      await tester.pumpWidget(
        MultiProvider(
          providers: [
            ChangeNotifierProvider<AuthProvider>(create: (_) => AuthProvider()),
            ChangeNotifierProvider<OnboardingProvider>.value(value: onboarding),
            Provider<AuthService>(create: (_) => _FakeAuthService()),
            Provider<DriverService>(create: (_) => _FakeDriverService()),
          ],
          child: MaterialApp.router(
            theme: AppTheme.lightTheme,
            routerConfig: router,
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 200));

      // Without typing carModel, carModel must remain empty (never silently prefilled with category)
      expect(onboarding.carModel, isEmpty);

      // Type Plate & Model Name then navigate Back
      final fields = find.byType(TextFormField);
      await tester.enterText(fields.at(0), 'TS09CD5678');
      await tester.enterText(fields.at(1), 'Kia Carens');
      await tester.pump();

      await tester.tap(find.byIcon(Icons.arrow_back));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(onboarding.registrationNumber, 'TS09CD5678');
      expect(onboarding.carModel, 'Kia Carens');
      expect(find.text('FACE_STEP_BACK_TARGET'), findsOneWidget);
    });
  });
}
