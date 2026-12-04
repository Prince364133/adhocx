import 'package:adhocx_employee/features/profile_settings/profile_settings.dart';
import 'package:adhocx_employee/models/employee_user.dart';
import 'package:adhocx_employee/repositories/employee_auth_repository.dart';
import 'package:adhocx_employee/repositories/http_employee_rider_repository.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/services/employee_api_client.dart';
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
  Future<void> signOut() async {}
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
  'Profile': () => const ProfileMyDetailsScreen(),
  'Edit profile': () => const EditProfileScreen(),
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
  'Logout': () => const LogoutConfirmScreen(),
  'Delete account': () => const DeleteAccountScreen(),
};

late ThemeProvider _theme;

Future<void> _pump(WidgetTester tester, Widget screen,
    {bool dark = false}) async {
  tester.view.physicalSize = const Size(360, 640);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  SharedPreferences.setMockInitialValues({});
  _theme = ThemeProvider();
  final riderRepository = HttpEmployeeRiderRepository(
    client: EmployeeApiClient(
      httpClient: MockClient(
        (_) async => http.Response(
          '{"data":[]}',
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
      for (final r in [AppRoutes.welcome, AppRoutes.settingsOverview])
        GoRoute(path: r, builder: (_, __) => landed(r)),
    ],
  );
  await tester.pumpWidget(MultiProvider(
    providers: [
      ChangeNotifierProvider(
        create: (_) => EmployeeAuthProvider(repository: _FakeAuthRepository()),
      ),
      ChangeNotifierProvider(
        create: (_) => EmployeeFeatureProvider(),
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
        expect(scaffold.backgroundColor,
            dark ? AppColors.bgDark : AppColors.bgLight);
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

  testWidgets('Appearance control updates the theme preference',
      (tester) async {
    await _pump(tester, const SettingsOverviewScreen());
    await tester.tap(find.text('Dark'));
    await tester.pumpAndSettle();
    expect(_theme.themeMode, ThemeMode.dark);
  });

  testWidgets('Profile removes redundant options and toggles appearance',
      (tester) async {
    await _pump(tester, const ProfileMyDetailsScreen());

    expect(find.text('Settings'), findsNothing);
    expect(find.text('Language'), findsNothing);
    expect(find.text('Change Password'), findsOneWidget);
    expect(find.byTooltip('Light appearance'), findsOneWidget);
    expect(find.byTooltip('Dark appearance'), findsOneWidget);

    await tester.tap(find.byTooltip('Dark appearance'));
    await tester.pumpAndSettle();
    expect(_theme.themeMode, ThemeMode.dark);

    await tester.tap(find.byTooltip('Light appearance'));
    await tester.pumpAndSettle();
    expect(_theme.themeMode, ThemeMode.light);
  });

  testWidgets('Edit Profile shows the first name initial without a camera action',
      (tester) async {
    await _pump(tester, const EditProfileScreen());

    await tester.enterText(find.byType(TextField).first, 'Nanda Teamate');
    await tester.pump();

    final avatar = find.byType(CircleAvatar).first;
    expect(
      find.descendant(of: avatar, matching: find.text('N')),
      findsOneWidget,
    );
    expect(find.byIcon(Icons.camera_alt_rounded), findsNothing);
  });

  testWidgets('Profile header shows a name initial with no photo edit action',
      (tester) async {
    await _pump(tester, const ProfileMyDetailsScreen());

    final avatar = find.byType(CircleAvatar).first;
    expect(
      find.descendant(of: avatar, matching: find.text('C')),
      findsOneWidget,
    );
    expect(find.byTooltip('Edit profile photo'), findsNothing);
    expect(find.byIcon(Icons.edit_rounded), findsNothing);
  });
}
