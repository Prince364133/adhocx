import 'package:adhocx_employee/features/auth/auth.dart';
import 'package:adhocx_employee/models/employee_user.dart';
import 'package:adhocx_employee/repositories/employee_auth_repository.dart';
import 'package:adhocx_employee/state/employee_auth_provider.dart';
import 'package:adhocx_employee/state/employee_permission_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_theme.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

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
  'Splash': () => const SplashScreen(),
  'Welcome': () => const WelcomeScreen(),
  'Mobile number': () => const MobileNumberScreen(),
  'Location permission': () => const LocationPermissionScreen(),
  'Notification permission': () => const NotificationPermissionScreen(),
  'Onboarding schedule': () => const OnboardingScheduleScreen(),
  'Onboarding tracking': () => const OnboardingTrackingScreen(),
  'Onboarding safety': () => const OnboardingSafetyScreen(),
  'Onboarding complete': () => const OnboardingCompleteScreen(),
  'Employee verified': () => const EmployeeVerificationScreen(),
  'Transport unavailable': () => const TransportUnavailableScreen(),
};

void main() {
  for (final dark in [false, true]) {
    final mode = dark ? 'dark' : 'light';
    _screens.forEach((name, build) {
      testWidgets('$name renders on a 360x640 phone in $mode mode',
          (tester) async {
        tester.view.physicalSize = const Size(360, 640);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.reset);

        await tester.pumpWidget(
          MultiProvider(
            providers: [
              ChangeNotifierProvider(
                create: (_) =>
                    EmployeeAuthProvider(repository: _FakeAuthRepository()),
              ),
              ChangeNotifierProvider(
                  create: (_) => EmployeePermissionProvider()),
            ],
            child: MaterialApp(
              theme: AppTheme.lightTheme,
              darkTheme: AppTheme.darkTheme,
              themeMode: dark ? ThemeMode.dark : ThemeMode.light,
              home: build(),
            ),
          ),
        );
        await tester.pump(const Duration(seconds: 1));

        expect(tester.takeException(), isNull);

        // Page background follows the employee palette for the active mode
        // (splash keeps its brand gradient surface).
        if (name == 'Welcome' || name == 'Mobile number') {
          final scaffold = tester.widget<Scaffold>(find.byType(Scaffold).first);
          expect(scaffold.backgroundColor, AppColors.deepPurple);
        } else if (name != 'Splash') {
          final scaffold = tester.widget<Scaffold>(find.byType(Scaffold).first);
          expect(scaffold.backgroundColor,
              dark ? AppColors.bgDark : AppColors.employeeBackground);
        }

        // Dispose (cancels splash timer / entrance animations).
        await tester.pumpWidget(const SizedBox.shrink());
      });
    });
  }

  testWidgets('Welcome matches the supplied copy and CTA color',
      (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: const WelcomeScreen(),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('EMPLOYEE'), findsOneWidget);
    expect(find.text('CORPORATE COMMUTE'), findsOneWidget);
    expect(find.text('Your office ride,\nmade simple.'), findsOneWidget);
    expect(
      find.text(
        'Check your pickup time and track your company cab in one place.',
      ),
      findsOneWidget,
    );
    final cta = tester.widget<ElevatedButton>(
        find.widgetWithText(ElevatedButton, 'Get started'));
    expect(
      cta.style?.backgroundColor?.resolve(const {}),
      AppColors.employeeWelcomeCta,
    );
    expect(tester.takeException(), isNull);
  });
}
