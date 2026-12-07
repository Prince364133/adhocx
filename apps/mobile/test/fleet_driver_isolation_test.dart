import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:adhocx/presentation/corporate_ets/data/corporate_models.dart';
import 'package:adhocx/presentation/corporate_ets/logic/corporate_ets_coordinator.dart';
import 'package:adhocx/presentation/corporate_ets/widgets/corporate_offer_sheet.dart';
import 'package:adhocx/presentation/fleet_incentives_screen/fleet_incentives_screen.dart';
import 'package:adhocx/presentation/profile_screen/modals/rate_card_modal.dart';
import 'package:adhocx/routes/app_routes.dart';
import 'package:adhocx/services/auth_service.dart';
import 'package:adhocx/services/driver_service.dart';
import 'package:adhocx/services/onboarding_provider.dart';

UserModel _fleetDriver() => UserModel(
      id: 'user-fleet-1',
      phone: '+919876543211',
      fullName: 'Suresh Fleet',
      role: 'DRIVER',
      hasPassword: true,
      isOnboarded: true,
      driverProfile: const {
        'id': 'drv-1',
        'verificationStatus': 'VERIFIED',
        'isFleetDriver': true,
        'fleetId': 'fleet-1',
        'fleetName': 'Metro Logistics',
        'fleetCode': 'FLT-METRO1',
      },
    );

UserModel _normalDriver() => UserModel(
      id: 'user-norm-1',
      phone: '+919876543212',
      fullName: 'Ramesh Normal',
      role: 'DRIVER',
      hasPassword: true,
      isOnboarded: true,
      driverProfile: const {
        'id': 'drv-2',
        'verificationStatus': 'VERIFIED',
        'walletBalance': 1500,
      },
    );

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUpAll(() {
    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(
      const MethodChannel('PonnamKarthik/fluttertoast'),
      (MethodCall call) async => true,
    );
    messenger.setMockMethodCallHandler(
      const MethodChannel('plugins.it_nomads.com/flutter_secure_storage'),
      (MethodCall call) async => null,
    );
  });

  setUp(() {
    SharedPreferences.setMockInitialValues(<String, Object>{});
    AuthService.instance.setCurrentUser(null);
  });

  test('UserModel exposes isFleetDriver, fleetName, fleetCode and canViewDriverPricing', () {
    final fleetUser = _fleetDriver();
    expect(fleetUser.isDriver, isTrue);
    expect(fleetUser.isFleetDriver, isTrue);
    expect(fleetUser.fleetName, 'Metro Logistics');
    expect(fleetUser.fleetCode, 'FLT-METRO1');
    expect(fleetUser.canViewDriverPricing, isFalse);

    final normalUser = _normalDriver();
    expect(normalUser.isFleetDriver, isFalse);
    expect(normalUser.canViewDriverPricing, isTrue);

    final fleetRoleUser = UserModel.fromJson(const {
      'id': 'user-fleet-role',
      'role': 'FLEET_DRIVER',
      'phone': '+919876543299',
    });
    expect(fleetRoleUser.isDriver, isTrue);
    expect(fleetRoleUser.isFleetDriver, isTrue);
    expect(fleetRoleUser.canViewDriverPricing, isFalse);
  });

  test('AppRoutes redirects fleet drivers away from wallet, earnings, rate card, and referral routes', () {
    final fleetUser = _fleetDriver();
    expect(AppRoutes.resolveRedirect(fleetUser, AppRoutes.walletScreen), AppRoutes.homeScreen);
    expect(AppRoutes.resolveRedirect(fleetUser, AppRoutes.earningsWithdrawScreen), AppRoutes.homeScreen);
    expect(AppRoutes.resolveRedirect(fleetUser, AppRoutes.referralScreen), AppRoutes.homeScreen);
    expect(AppRoutes.resolveRedirect(fleetUser, '/wallet'), AppRoutes.homeScreen);
    expect(AppRoutes.resolveRedirect(fleetUser, '/earnings'), AppRoutes.homeScreen);
    expect(AppRoutes.resolveRedirect(fleetUser, '/rate-card'), AppRoutes.homeScreen);
    expect(AppRoutes.resolveRedirect(fleetUser, '/driver/pricing/rate-card'), AppRoutes.homeScreen);

    final normalUser = _normalDriver();
    expect(AppRoutes.resolveRedirect(normalUser, AppRoutes.walletScreen), isNull);
    expect(AppRoutes.resolveRedirect(normalUser, AppRoutes.referralScreen), isNull);
  });

  test('DriverService.getDriverDistanceRateCard returns null immediately for fleet drivers', () async {
    AuthService.instance.setCurrentUser(_fleetDriver());
    expect(await DriverService.instance.getDriverDistanceRateCard(vehicleCategory: 'SEDAN'), isNull);

    AuthService.instance.setCurrentUser(UserModel.fromJson(const {
      'id': 'user-fleet-role-2',
      'role': 'FLEET_DRIVER',
    }));
    expect(await DriverService.instance.getDriverDistanceRateCard(vehicleCategory: 'SEDAN'), isNull);
  });

  testWidgets('RateCardModal blocks fleet drivers by session or profile and never calls loadRateCard', (tester) async {
    var rateCardCalled = false;

    AuthService.instance.setCurrentUser(_fleetDriver());
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: RateCardModal(
            vehicleType: 'SEDAN',
            loadRateCard: (_) async {
              rateCardCalled = true;
              return {'slabs': []};
            },
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(rateCardCalled, isFalse);
    expect(find.text('Rate cards are managed by your fleet.'), findsOneWidget);
    expect(find.textContaining('credited to your wallet'), findsNothing);
  });

  testWidgets('CorporateOfferSheet hides GUARANTEED PAYOUT for fleet drivers', (tester) async {
    final offer = CorporateOffer(
      routeId: 'route-1',
      tenantName: 'Acme Corp',
      direction: 'LOGIN',
      passengerCount: 4,
      stopsCount: 3,
      totalDistanceMeters: 12000,
      farePaise: 95000,
      originAddress: 'Madhapur',
      destinationAddress: 'HITEC Office',
      deadline: DateTime.now().add(const Duration(seconds: 50)),
    );

    final coordinator = CorporateEtsCoordinator();

    AuthService.instance.setCurrentUser(_fleetDriver());
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: CorporateOfferSheet(
            offer: offer,
            coordinator: coordinator,
          ),
        ),
      ),
    );
    await tester.pump();
    expect(find.byKey(const Key('corporate-offer-payout')), findsNothing);
    expect(find.text('GUARANTEED PAYOUT'), findsNothing);

    AuthService.instance.setCurrentUser(_normalDriver());
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: CorporateOfferSheet(
            offer: offer,
            coordinator: coordinator,
          ),
        ),
      ),
    );
    await tester.pump();
    expect(find.byKey(const Key('corporate-offer-payout')), findsOneWidget);
    expect(find.text('GUARANTEED PAYOUT'), findsOneWidget);
  });

  testWidgets('FleetIncentivesScreen renders goals & progress with zero rupee symbols', (tester) async {
    AuthService.instance.setCurrentUser(_fleetDriver());
    await tester.pumpWidget(
      MaterialApp(
        home: FleetIncentivesScreen(
          loader: () async => [
            {
              'id': 'inc-1',
              'name': 'Weekly 20 Trips Challenge',
              'type': 'TARGET_BASED',
              'targetTrips': 20,
              'startsAt': '2026-12-01T00:00:00.000Z',
              'endsAt': '2026-12-07T23:59:59.000Z',
              'progress': {
                'completedCount': 12,
                'activeMinutes': 300,
                'qualified': false,
              },
            },
          ],
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Weekly 20 Trips Challenge'), findsOneWidget);
    expect(find.text('12 / 20 trips'), findsOneWidget);
    expect(find.text('In Progress'), findsOneWidget);
    expect(find.textContaining('₹'), findsNothing);
  });

  test('OnboardingProvider.setFleetCode sets fleet state and clears referralCode', () {
    final onboarding = OnboardingProvider();
    onboarding.setReferralCode('REF123');
    expect(onboarding.referralCode, 'REF123');

    onboarding.setFleetCode(
      'FLT-METRO1',
      fleetId: 'fleet-1',
      fleetName: 'Metro Logistics',
      validated: true,
    );
    expect(onboarding.isJoiningFleet, isTrue);
    expect(onboarding.fleetCode, 'FLT-METRO1');
    expect(onboarding.validatedFleetName, 'Metro Logistics');
    expect(onboarding.referralCode, isEmpty);

    onboarding.clearFleetCode();
    expect(onboarding.isJoiningFleet, isFalse);
  });
}
