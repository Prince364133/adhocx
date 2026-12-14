import 'dart:async';

import 'package:adhocx_employee/features/auth/onboarding/splash_screen.dart';
import 'package:adhocx_employee/features/auth/onboarding/welcome_screen.dart';
import 'package:adhocx_employee/features/profile_settings/settings/about_adhocx_screen.dart';
import 'package:adhocx_employee/models/employee_user.dart';
import 'package:adhocx_employee/repositories/employee_auth_repository.dart';
import 'package:adhocx_employee/repositories/http_employee_rider_repository.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/services/employee_api_client.dart';
import 'package:adhocx_employee/state/employee_auth_provider.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/state/employee_feature_provider.dart';
import 'package:adhocx_employee/state/employee_permission_provider.dart';
import 'package:adhocx_employee/theme/theme_provider.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _FakeAuthRepository implements EmployeeAuthRepository {
  EmployeeUser? sessionUser;
  Completer<EmployeeUser?>? sessionGate;
  int signOutCount = 0;

  static final _user = EmployeeUser(
    id: 'emp-1',
    employeeId: 'E1001',
    fullName: 'Test Employee',
    organization: 'AdhocX',
    office: 'HYD-01',
    email: 'emp@example.com',
    phone: '9999999999',
    isTransportEligible: true,
    createdAt: DateTime.utc(2024),
  );

  @override
  Future<EmployeeUser?> getCurrentUser() {
    final gate = sessionGate;
    if (gate != null) return gate.future;
    return Future.value(sessionUser);
  }

  @override
  Future<void> sendOtp(String mobileNumber) async {}

  @override
  Future<EmployeeUser> verifyOtp({
    required String mobileNumber,
    required String otp,
  }) async =>
      _user;

  @override
  Future<EmployeeUser> authenticateWithSso(String companyEmail) async => _user;

  @override
  Future<EmployeeUser> loginWithPassword({
    required String identifier,
    required String password,
  }) async =>
      throw UnimplementedError('loginWithPassword not stubbed');

  @override
  Future<void> requestPasswordResetOtp(String mobileNumber) async {}

  @override
  Future<void> verifyPasswordResetOtp({
    required String mobileNumber,
    required String otp,
  }) async {}

  @override
  Future<void> resetPassword({
    required String identifier,
    required String otp,
    required String newPassword,
  }) async {}

  @override
  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  }) async {}

  @override
  Future<void> setPassword({required String password}) async {}

  @override
  Future<void> signOut() async {
    signOutCount++;
  }

  @override
  Future<void> deleteAccount() async {
    signOutCount++;
  }
}

EmployeeUser _employeeUser() => EmployeeUser(
      id: 'emp-1',
      employeeId: 'E1001',
      fullName: 'Test Employee',
      organization: 'AdhocX',
      office: 'HYD-01',
      email: 'emp@example.com',
      phone: '9999999999',
      isTransportEligible: true,
      createdAt: DateTime.utc(2024),
    );

class _Harness {
  _Harness({
    required this.router,
    required this.authProvider,
    required this.repository,
    required this.dataProvider,
    required this.featureProvider,
  });

  final GoRouter router;
  final EmployeeAuthProvider authProvider;
  final _FakeAuthRepository repository;
  final EmployeeDataProvider dataProvider;
  final EmployeeFeatureProvider featureProvider;

  /// Location of the top-most route match (handles both `go` and `push`).
  String get path =>
      router.routerDelegate.currentConfiguration.last.matchedLocation;
}

Future<_Harness> _pumpRouter(
  WidgetTester tester, {
  required _FakeAuthRepository repository,
  String? initialLocation,
}) async {
  SharedPreferences.setMockInitialValues({});
  final prefs = await SharedPreferences.getInstance();
  final apiClient = EmployeeApiClient(
    baseUrl: 'http://localhost:7001/api/v1',
    httpClient: MockClient((_) async => http.Response('{}', 200)),
  );
  final riderRepository = HttpEmployeeRiderRepository(client: apiClient);
  final dataProvider = EmployeeDataProvider(
    repository: riderRepository,
    preferences: prefs,
  );
  final featureProvider = EmployeeFeatureProvider(
    preferences: prefs,
    dataProvider: dataProvider,
  );
  final authProvider = EmployeeAuthProvider(repository: repository);

  final router = AppRoutes.createRouter(
    authProvider,
    initialLocation: initialLocation,
  );

  await tester.pumpWidget(
    MultiProvider(
      providers: [
        Provider<EmployeeApiClient>.value(value: apiClient),
        Provider<HttpEmployeeRiderRepository>.value(value: riderRepository),
        Provider<SharedPreferences>.value(value: prefs),
        ChangeNotifierProvider<EmployeeDataProvider>.value(
          value: dataProvider,
        ),
        ChangeNotifierProvider<EmployeeAuthProvider>.value(
          value: authProvider,
        ),
        ChangeNotifierProvider(
          create: (_) => EmployeePermissionProvider(),
        ),
        ChangeNotifierProvider<EmployeeFeatureProvider>.value(
          value: featureProvider,
        ),
        ChangeNotifierProvider(create: (_) => ThemeProvider()),
      ],
      child: MaterialApp.router(routerConfig: router),
    ),
  );
  await tester.pump();

  return _Harness(
    router: router,
    authProvider: authProvider,
    repository: repository,
    dataProvider: dataProvider,
    featureProvider: featureProvider,
  );
}

/// Splash enforces a ~1.4s minimum brand delay before navigating.
Future<void> _settleSplash(WidgetTester tester) async {
  await tester.pump(const Duration(milliseconds: 1600));
  await tester.pumpAndSettle();
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('route protection', () {
    testWidgets(
        '1. unauthenticated deep link to a protected route lands on '
        'welcome', (tester) async {
      final harness = await _pumpRouter(
        tester,
        repository: _FakeAuthRepository(),
        initialLocation: AppRoutes.aboutAdhocx,
      );
      await _settleSplash(tester);

      expect(harness.path, AppRoutes.welcome);
      expect(find.byType(WelcomeScreen), findsOneWidget);
      expect(find.byType(AboutAdhocxScreen), findsNothing);
    });

    testWidgets('2. authenticated user can open a protected route',
        (tester) async {
      final repository = _FakeAuthRepository()..sessionUser = _employeeUser();
      final harness = await _pumpRouter(tester, repository: repository);
      await harness.authProvider.ensureSessionChecked();
      await tester.pumpAndSettle();

      harness.router.go(AppRoutes.aboutAdhocx);
      await tester.pumpAndSettle();

      expect(harness.path, AppRoutes.aboutAdhocx);
      expect(find.byType(AboutAdhocxScreen), findsOneWidget);
    });

    testWidgets('legacy password-change flag does not block OTP users',
        (tester) async {
      final repository = _FakeAuthRepository()
        ..sessionUser = _employeeUser().copyWith(mustChangePassword: true);
      final harness = await _pumpRouter(tester, repository: repository);
      await _settleSplash(tester);

      expect(harness.path, AppRoutes.homeUpcomingPickup);
      expect(find.textContaining('Password'), findsNothing);
    });

    testWidgets('3. public auth routes stay reachable while signed out',
        (tester) async {
      final harness = await _pumpRouter(
        tester,
        repository: _FakeAuthRepository(),
      );
      await _settleSplash(tester);
      expect(harness.path, AppRoutes.welcome);

      for (final route in [
        AppRoutes.mobileNumber,
        AppRoutes.otpVerify,
        AppRoutes.invalidOtp,
        AppRoutes.transportUnavailable,
      ]) {
        harness.router.go(route);
        await tester.pumpAndSettle();
        final expectedPath =
            route == AppRoutes.otpVerify || route == AppRoutes.invalidOtp
                ? AppRoutes.mobileNumber
                : route;
        expect(harness.path, expectedPath, reason: '$route should stay public');
      }
    });

    testWidgets('4. successful OTP login keeps the user inside the app flow',
        (tester) async {
      final harness = await _pumpRouter(
        tester,
        repository: _FakeAuthRepository(),
        initialLocation: AppRoutes.otpVerify,
      );
      await harness.authProvider.ensureSessionChecked();
      await tester.pumpAndSettle();
      expect(harness.path, AppRoutes.mobileNumber);

      harness.authProvider.setPhoneNumber('9999999999');
      final result = await harness.authProvider.verifyOtp('123456');
      await tester.pumpAndSettle();

      expect(result.name, 'authenticated');
      expect(harness.authProvider.isAuthenticated, isTrue);
      // The OTP screen is not bounced mid-transition; protected navigation
      // works immediately afterwards.
      harness.router.go(AppRoutes.aboutAdhocx);
      await tester.pumpAndSettle();
      expect(harness.path, AppRoutes.aboutAdhocx);
    });

    testWidgets('5. manual logout redirects protected routes to welcome',
        (tester) async {
      final repository = _FakeAuthRepository()..sessionUser = _employeeUser();
      final harness = await _pumpRouter(tester, repository: repository);
      await harness.authProvider.ensureSessionChecked();
      await tester.pumpAndSettle();

      harness.router.go(AppRoutes.aboutAdhocx);
      await tester.pumpAndSettle();
      expect(harness.path, AppRoutes.aboutAdhocx);

      await harness.authProvider.signOut();
      await tester.pumpAndSettle();

      expect(repository.signOutCount, 1);
      expect(harness.authProvider.isAuthenticated, isFalse);
      expect(harness.path, AppRoutes.welcome);
      expect(find.byType(WelcomeScreen), findsOneWidget);
    });

    testWidgets('6. rejected session expiry logs the user out once',
        (tester) async {
      final repository = _FakeAuthRepository()..sessionUser = _employeeUser();
      final harness = await _pumpRouter(tester, repository: repository);
      await harness.authProvider.ensureSessionChecked();
      await tester.pumpAndSettle();

      harness.router.go(AppRoutes.aboutAdhocx);
      await tester.pumpAndSettle();

      // Simulate EmployeeApiClient reporting a definitively rejected
      // session — fired twice to prove the teardown is idempotent.
      harness.authProvider.handleSessionExpired();
      harness.authProvider.handleSessionExpired();
      await tester.pumpAndSettle();

      expect(harness.authProvider.isAuthenticated, isFalse);
      expect(harness.path, AppRoutes.welcome);
    });

    testWidgets(
        '8. deep link to a protected route after logout stays on '
        'welcome', (tester) async {
      final repository = _FakeAuthRepository()..sessionUser = _employeeUser();
      final harness = await _pumpRouter(tester, repository: repository);
      await harness.authProvider.ensureSessionChecked();
      await tester.pumpAndSettle();

      await harness.authProvider.signOut();
      await tester.pumpAndSettle();

      harness.router.go(AppRoutes.profileDetails);
      await tester.pumpAndSettle();
      expect(harness.path, AppRoutes.welcome);

      harness.router.go(AppRoutes.myNoShows);
      await tester.pumpAndSettle();
      expect(harness.path, AppRoutes.welcome);
    });

    testWidgets('9. system back after logout cannot reach protected screens',
        (tester) async {
      final repository = _FakeAuthRepository()..sessionUser = _employeeUser();
      final harness = await _pumpRouter(tester, repository: repository);
      await harness.authProvider.ensureSessionChecked();
      await tester.pumpAndSettle();

      // Build a small stack: protected home -> protected about screen.
      harness.router.go(AppRoutes.home);
      await tester.pumpAndSettle();
      harness.router.push(AppRoutes.aboutAdhocx);
      await tester.pumpAndSettle();
      expect(harness.path, AppRoutes.aboutAdhocx);

      await harness.authProvider.signOut();
      await tester.pumpAndSettle();
      expect(harness.path, AppRoutes.welcome);

      // Browser/system back must not resurrect the protected entry.
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(harness.path, isNot(AppRoutes.aboutAdhocx));
      expect(find.byType(AboutAdhocxScreen), findsNothing);
    });

    testWidgets(
        '10. protected deep link waits on splash while the session '
        'check is pending', (tester) async {
      final gate = Completer<EmployeeUser?>();
      final repository = _FakeAuthRepository()..sessionGate = gate;
      final harness = await _pumpRouter(
        tester,
        repository: repository,
        initialLocation: AppRoutes.aboutAdhocx,
      );
      await tester.pump();

      // Session check still pending: splash is shown, protected content is
      // not reachable yet.
      expect(find.byType(SplashScreen), findsOneWidget);
      expect(find.byType(AboutAdhocxScreen), findsNothing);

      gate.complete(null);
      await _settleSplash(tester);
      expect(harness.path, AppRoutes.welcome);
    });

    testWidgets(
        '11. authenticated navigation resolves Batch 08 routes without Page Not Found',
        (tester) async {
      final repository = _FakeAuthRepository()..sessionUser = _employeeUser();
      final harness = await _pumpRouter(tester, repository: repository);
      await harness.authProvider.ensureSessionChecked();
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));

      const batch08Routes = <String>[
        AppRoutes.historyOverview,
        AppRoutes.historyDetails,
        AppRoutes.historyAnalytics,
        AppRoutes.historyFeedback,
        AppRoutes.notificationsCenter,
        AppRoutes.profileOverview,
        AppRoutes.profileDetails,
        AppRoutes.manageEmergencyContacts,
        AppRoutes.emergencyContactForm,
        AppRoutes.myNoShows,
        AppRoutes.addressRequestStatus,
        AppRoutes.addressUpdateForm,
        AppRoutes.manualTripRequest,
      ];

      for (final route in batch08Routes) {
        harness.router.go(route);
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 50));
        expect(harness.path, route, reason: 'Failed resolving $route');
        expect(find.textContaining('GoException'), findsNothing);
      }
    });

    testWidgets('12. legacy password reset links lead to OTP-only sign-in',
        (tester) async {
      final repository = _FakeAuthRepository();
      final harness = await _pumpRouter(tester, repository: repository);
      await _settleSplash(tester);

      harness.router.push(
        AppRoutes.resetPassword,
        extra: {'phone': '+919876543210', 'otp': '123456'},
      );
      await tester.pumpAndSettle();
      expect(harness.path, AppRoutes.mobileNumber);
      expect(find.widgetWithText(ElevatedButton, 'Sign in'), findsOneWidget);
      expect(find.text('Password'), findsNothing);
    });
  });
}
