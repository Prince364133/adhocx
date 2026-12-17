import 'dart:async';
import 'dart:convert';

import 'package:adhocx_employee/features/profile_settings/profile_settings.dart';
import 'package:adhocx_employee/models/employee_user.dart';
import 'package:adhocx_employee/repositories/employee_auth_repository.dart';
import 'package:adhocx_employee/repositories/http_employee_rider_repository.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/services/employee_api_client.dart';
import 'package:adhocx_employee/shared/illustrations/profile_illustrations.dart';
import 'package:adhocx_employee/state/employee_auth_provider.dart';
import 'package:adhocx_employee/state/employee_feature_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_theme.dart';
import 'package:adhocx_employee/theme/theme_provider.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _FakeAuthRepository implements EmployeeAuthRepository {
  _FakeAuthRepository({this.signOutCompleter});

  final Completer<void>? signOutCompleter;

  @override
  Future<void> sendOtp(String mobileNumber) async {}
  @override
  Future<EmployeeUser?> getCurrentUser() async => null;
  @override
  Future<EmployeeUser> loginWithPassword({
    required String identifier,
    required String password,
  }) async =>
      throw UnimplementedError('loginWithPassword not stubbed');

  @override
  Future<void> setPassword({required String password}) async {}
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
  Future<void> signOut() => signOutCompleter?.future ?? Future<void>.value();
  @override
  Future<void> deleteAccount() async {}

  @override
  Future<EmployeeUser> verifyOtp({
    required String mobileNumber,
    required String otp,
  }) =>
      throw UnimplementedError();
  @override
  Future<EmployeeUser> authenticateWithSso(String companyEmail) =>
      throw UnimplementedError();
}

final _screens = <String, Widget Function()>{
  'Profile': () => const ProfileOverviewScreen(),
  'Employee details': () => const EmployeeDetailsScreen(),
  'Settings': () => const SettingsOverviewScreen(),
  'Language': () => const SelectLanguageScreen(),
  'Privacy': () => const PrivacyDataScreen(),
  'About': () => const AboutAdhocxScreen(),
  'Notifications': () => const NotificationsCenterScreen(),
  'Notification prefs': () => const NotificationPreferencesScreen(),
  'Trip history': () => const TripHistoryOverviewScreen(),
  'Trip history details': () => const TripHistoryDetailsScreen(),
  'Trip analytics': () => const TripSummaryAnalyticsScreen(),
  'Trip feedback': () => const TripFeedbackFormScreen(),
  'Delete account': () => const DeleteAccountScreen(),
};

late ThemeProvider _theme;

Future<void> _pump(WidgetTester tester, Widget screen,
    {bool dark = false,
    String tripsResponse = '{"data":[]}',
    EmployeeFeatureProvider? featureProvider,
    EmployeeAuthRepository? authRepository}) async {
  tester.view.physicalSize = const Size(360, 640);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  SharedPreferences.setMockInitialValues({});
  _theme = ThemeProvider();
  final riderRepository = HttpEmployeeRiderRepository(
    client: EmployeeApiClient(
      httpClient: MockClient(
        (_) async => http.Response(
          tripsResponse,
          200,
          headers: {'content-type': 'application/json'},
        ),
      ),
    ),
  );
  Widget landed(String r) => Scaffold(body: Text('LANDED $r'));
  final router = GoRouter(
    initialLocation: '/screen',
    routes: [
      GoRoute(path: '/screen', builder: (_, __) => screen),
      GoRoute(
        path: AppRoutes.tripHistoryOverview,
        builder: (_, __) => const TripHistoryOverviewScreen(),
      ),
      GoRoute(
        path: AppRoutes.profileDetails,
        builder: (_, __) => const EmployeeDetailsScreen(),
      ),
      for (final r in [AppRoutes.welcome, AppRoutes.settingsOverview])
        GoRoute(path: r, builder: (_, __) => landed(r)),
    ],
  );
  await tester.pumpWidget(MultiProvider(
    providers: [
      ChangeNotifierProvider(
        create: (_) => EmployeeAuthProvider(
          repository: authRepository ?? _FakeAuthRepository(),
        ),
      ),
      ChangeNotifierProvider.value(
        value: featureProvider ?? EmployeeFeatureProvider(),
      ),
      Provider<HttpEmployeeRiderRepository>.value(value: riderRepository),
      ChangeNotifierProvider.value(value: _theme),
    ],
    child: MaterialApp.router(
      theme: AppTheme.lightTheme,
      darkTheme: AppTheme.darkTheme,
      themeMode: dark ? ThemeMode.dark : ThemeMode.light,
      routerConfig: router,
    ),
  ));
  await tester.pumpAndSettle();
}

void main() {
  for (final dark in [false, true]) {
    final mode = dark ? 'dark' : 'light';
    _screens.forEach((name, build) {
      testWidgets('$name renders on a 360x640 phone in $mode mode',
          (tester) async {
        await _pump(tester, build(), dark: dark);
        expect(tester.takeException(), isNull);
        final scaffold = tester.widget<Scaffold>(find.byType(Scaffold).first);
        expect(
          scaffold.backgroundColor,
          dark ? AppColors.bgDark : AppColors.employeeBackground,
        );
      });
    });
  }

  testWidgets('Delete Account signs out and goes to Welcome (no crash)',
      (tester) async {
    await _pump(tester, const DeleteAccountScreen());
    await tester.ensureVisible(find.byType(CheckboxListTile));
    await tester.tap(find.byType(CheckboxListTile));
    await tester.pump();
    await tester.tap(find.widgetWithText(ElevatedButton, 'Delete Account'));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.text('LANDED ${AppRoutes.welcome}'), findsOneWidget);
  });

  testWidgets('Settings no longer contains an Appearance module',
      (tester) async {
    await _pump(tester, const SettingsOverviewScreen());
    expect(find.text('Appearance'), findsNothing);
    expect(find.text('Language'), findsOneWidget);
  });

  testWidgets('one profile toggle shows the opposite theme icon',
      (tester) async {
    await _pump(tester, const ProfileOverviewScreen());

    expect(find.text('Settings'), findsNothing);
    expect(find.text('Language'), findsNothing);
    expect(find.text('Change Password'), findsNothing);
    expect(find.text('Privacy & Terms'), findsNothing);
    expect(find.byTooltip('Switch to dark mode'), findsOneWidget);
    expect(find.byTooltip('Switch to light mode'), findsNothing);

    await tester.tap(find.byTooltip('Switch to dark mode'));
    await tester.pumpAndSettle();
    expect(_theme.themeMode, ThemeMode.dark);
    expect(find.byTooltip('Switch to light mode'), findsOneWidget);
    expect(find.byTooltip('Switch to dark mode'), findsNothing);

    await tester.tap(find.byTooltip('Switch to light mode'));
    await tester.pumpAndSettle();
    expect(_theme.themeMode, ThemeMode.light);
  });

  testWidgets('Profile omits employee details and appearance modules',
      (tester) async {
    await _pump(tester, const ProfileOverviewScreen());

    expect(find.text('Edit Profile'), findsNothing);
    expect(find.text('Employee details'), findsNothing);
    expect(find.text('Appearance'), findsNothing);
    expect(find.text('Trip History'), findsOneWidget);
    expect(find.text('Change Password'), findsNothing);
    expect(find.text('Privacy & Terms'), findsNothing);
    expect(find.text('Employee ID'), findsNothing);
    expect(find.byType(TextField), findsNothing);
  });

  testWidgets('profile address change is displayed as an accessible link',
      (tester) async {
    final featureProvider = EmployeeFeatureProvider()
      ..registeredAddress = const EmployeeAddress(
        addressText: '12 Main Street, Bengaluru, Karnataka, 560001',
      );
    await _pump(
      tester,
      const ProfileOverviewScreen(),
      featureProvider: featureProvider,
    );

    await tester.ensureVisible(find.text('Request change'));
    expect(find.byType(OutlinedButton), findsNothing);
    expect(
      tester.widget<Text>(find.text('Request change')).style?.decoration,
      TextDecoration.underline,
    );
    expect(
      find.byWidgetPredicate(
        (widget) =>
            widget is Semantics &&
            widget.properties.link == true &&
            widget.properties.label == 'Request change' &&
            widget.properties.onTap != null,
      ),
      findsOneWidget,
    );
  });

  testWidgets('Profile opens a sign-out confirmation bottom sheet',
      (tester) async {
    await _pump(tester, const ProfileOverviewScreen());

    await tester.ensureVisible(find.text('Sign out'));
    await tester.tap(find.text('Sign out'));
    await tester.pumpAndSettle();

    expect(find.byType(LogoutConfirmSheet), findsOneWidget);
    expect(find.text('Sign out?'), findsOneWidget);
    expect(find.text('Stay signed in'), findsOneWidget);
    expect(
        tester.getSize(find.byType(SignOutConfirmBadge)), const Size(56, 56));
    expect(
      tester.widget<Text>(find.text('Sign out?')).style?.fontSize,
      18,
    );
    expect(
      tester
          .getSize(
            find.ancestor(
              of: find.text('Sign out'),
              matching: find.byType(ElevatedButton),
            ),
          )
          .height,
      48,
    );
    expect(
      tester.getSize(find.byType(OutlinedButton)).height,
      48,
    );

    await tester.tap(find.text('Stay signed in'));
    await tester.pumpAndSettle();
    expect(find.byType(LogoutConfirmSheet), findsNothing);
  });

  testWidgets('sign-out progress matches the confirmation sheet design',
      (tester) async {
    final signOutCompleter = Completer<void>();
    await _pump(
      tester,
      const ProfileOverviewScreen(),
      authRepository: _FakeAuthRepository(signOutCompleter: signOutCompleter),
    );

    await tester.ensureVisible(find.text('Sign out'));
    await tester.tap(find.text('Sign out'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(ElevatedButton, 'Sign out'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(find.text('Signing out...'), findsOneWidget);
    expect(find.byType(CircularProgressIndicator), findsOneWidget);
    final signOutButton = tester.widget<ElevatedButton>(
      find.ancestor(
        of: find.text('Signing out...'),
        matching: find.byType(ElevatedButton),
      ),
    );
    expect(
      signOutButton.style?.backgroundColor?.resolve(
        const {WidgetState.disabled},
      ),
      const Color(0xFFAF443E),
    );

    signOutCompleter.complete();
    await tester.pumpAndSettle();
  });

  test(
      'profile address formats building, locality and pincode on separate lines',
      () {
    expect(
      formatProfileAddress(
        'Door 12, Lake View Apartments, Koramangala, Bengaluru, Karnataka, 560034',
      ),
      'Door 12, Lake View Apartments\nKoramangala, Bengaluru, Karnataka\n560034',
    );
  });

  testWidgets('Trip History opens from Profile and returns with back',
      (tester) async {
    await _pump(tester, const ProfileOverviewScreen());

    await tester.ensureVisible(find.text('Trip History'));
    await tester.tap(find.text('Trip History'));
    await tester.pumpAndSettle();
    expect(find.text('Trip history'), findsOneWidget);

    await tester.tap(find.byIcon(Icons.arrow_back_rounded));
    await tester.pumpAndSettle();
    expect(find.text('Profile'), findsWidgets);
    expect(find.text('Edit Profile'), findsNothing);
  });

  testWidgets('Trip History exposes only All, Completed and Cancelled filters',
      (tester) async {
    await _pump(tester, const TripHistoryOverviewScreen());

    expect(find.byTooltip('Trip analytics'), findsNothing);
    expect(find.text('Trip Summary'), findsNothing);
    expect(find.text('All'), findsOneWidget);
    expect(find.text('Completed'), findsOneWidget);
    expect(find.text('Cancelled'), findsOneWidget);
    expect(find.text('Pickup'), findsNothing);
    expect(find.text('Drop'), findsNothing);

    await tester.tap(find.text('Completed'));
    await tester.pumpAndSettle();
    final selectedCompletedTab = tester.widget<Semantics>(
      find
          .ancestor(
            of: find.text('Completed'),
            matching: find.byWidgetPredicate(
              (widget) =>
                  widget is Semantics && widget.properties.selected != null,
            ),
          )
          .first,
    );
    expect(selectedCompletedTab.properties.selected, isTrue);
  });

  testWidgets('Trip History only includes completed and cancelled trips',
      (tester) async {
    final tripsResponse = jsonEncode({
      'data': [
        {
          'stopId': 'completed-stop',
          'routeId': 'completed-route',
          'routeStatus': 'COMPLETED',
          'status': 'BOARDED',
          'shiftDate': '2026-12-08',
          'shiftTime': '08:45',
          'direction': 'LOGIN',
          'pickupAddress': 'Completed home',
          'destinationAddress': 'Completed office',
        },
        {
          'stopId': 'cancelled-stop',
          'routeId': 'cancelled-route',
          'routeStatus': 'CANCELLED',
          'status': 'CANCELLED',
          'shiftDate': '2026-12-07',
          'shiftTime': '18:30',
          'direction': 'LOGOUT',
          'pickupAddress': 'Cancelled home',
          'destinationAddress': 'Cancelled office',
        },
        {
          'stopId': 'no-show-stop',
          'routeId': 'no-show-route',
          'routeStatus': 'COMPLETED',
          'status': 'NO_SHOW',
          'shiftDate': '2026-12-06',
          'shiftTime': '08:45',
          'direction': 'LOGIN',
          'pickupAddress': 'No-show home',
          'destinationAddress': 'No-show office',
        },
        {
          'stopId': 'scheduled-stop',
          'routeId': 'scheduled-route',
          'routeStatus': 'PLANNED',
          'status': 'PENDING',
          'shiftDate': '2026-12-05',
          'shiftTime': '08:45',
          'direction': 'LOGIN',
          'pickupAddress': 'Scheduled home',
          'destinationAddress': 'Scheduled office',
        },
        {
          'stopId': 'assigned-stop',
          'routeId': 'assigned-route',
          'routeStatus': 'ASSIGNED',
          'status': 'PENDING',
          'shiftDate': '2026-12-04',
          'shiftTime': '08:45',
          'direction': 'LOGIN',
          'pickupAddress': 'Assigned home',
          'destinationAddress': 'Assigned office',
        },
      ],
    });
    await _pump(
      tester,
      const TripHistoryOverviewScreen(),
      tripsResponse: tripsResponse,
    );

    expect(find.text('Completed home → Completed office'), findsOneWidget);
    expect(find.text('Cancelled home → Cancelled office'), findsOneWidget);
    expect(find.text('No-show home → No-show office'), findsNothing);
    expect(find.text('Scheduled home → Scheduled office'), findsNothing);
    expect(find.text('Assigned home → Assigned office'), findsNothing);

    await tester.tap(find.text('Completed').first);
    await tester.pumpAndSettle();
    expect(find.text('Completed home → Completed office'), findsOneWidget);
    expect(find.text('Cancelled home → Cancelled office'), findsNothing);

    await tester.tap(find.text('Cancelled').first);
    await tester.pumpAndSettle();
    expect(find.text('Cancelled home → Cancelled office'), findsOneWidget);
    expect(find.text('Completed home → Completed office'), findsNothing);
  });
}
