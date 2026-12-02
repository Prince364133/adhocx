import 'package:adhocx_employee/features/auth/login/forgot_password_screen.dart';
import 'package:adhocx_employee/features/auth/login/mobile_number_screen.dart';
import 'package:adhocx_employee/features/auth/login/otp_verification_screen.dart';
import 'package:adhocx_employee/features/auth/login/recovery_otp_screen.dart';
import 'package:adhocx_employee/features/auth/login/set_new_password_screen.dart';
import 'package:adhocx_employee/features/profile_settings/profile/change_password_screen.dart';
import 'package:adhocx_employee/models/auth_state.dart';
import 'package:adhocx_employee/models/employee_user.dart';
import 'package:adhocx_employee/repositories/employee_auth_repository.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/state/employee_auth_provider.dart';
import 'package:adhocx_employee/theme/app_theme.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

class _FakeEmployeeAuthRepository
    implements EmployeeAuthRepository, EmployeePasswordResetRepository {
  static const phone = '+91 9876543210';
  static const otp = '123456';

  String password = 'valid-password';
  bool otpRequested = false;
  bool otpExpired = false;
  int otpRequests = 0;

  final user = EmployeeUser(
    id: 'employee-1',
    employeeId: 'AX-1001',
    fullName: 'Test Employee',
    organization: 'AdhocX',
    office: 'Bengaluru',
    email: 'employee@example.com',
    phone: phone,
    isTransportEligible: true,
    createdAt: DateTime.utc(2026, 1, 1),
  );

  bool _isKnownPhone(String value) {
    final compact = value.replaceAll(RegExp(r'\s+'), '');
    return compact == '+919876543210' || compact == '9876543210';
  }

  @override
  Future<EmployeeUser> loginWithPassword({
    required String identifier,
    required String password,
  }) async {
    if (!_isKnownPhone(identifier)) {
      throw const InvalidCredentialsException('No account found.');
    }
    if (password != this.password) {
      throw const InvalidCredentialsException(
        'Incorrect password.',
        allowOtpFallback: true,
      );
    }
    return user;
  }

  @override
  Future<void> sendOtp(String mobileNumber) async {
    if (!_isKnownPhone(mobileNumber)) throw Exception('No account found.');
    otpRequested = true;
    otpExpired = false;
    otpRequests++;
  }

  @override
  Future<EmployeeUser> verifyOtp({
    required String mobileNumber,
    required String otp,
  }) async {
    if (!otpRequested || otpExpired) throw const ExpiredOtpException();
    if (otp != _FakeEmployeeAuthRepository.otp) {
      throw const InvalidOtpException();
    }
    otpRequested = false;
    return user;
  }

  @override
  Future<void> requestPasswordResetOtp(String mobileNumber) =>
      sendOtp(mobileNumber);

  @override
  Future<void> verifyPasswordResetOtp({
    required String mobileNumber,
    required String otp,
  }) async {
    if (!otpRequested || otpExpired) throw const ExpiredOtpException();
    if (otp != _FakeEmployeeAuthRepository.otp) {
      throw const InvalidOtpException();
    }
  }

  @override
  Future<void> resetPassword({
    required String identifier,
    required String otp,
    required String newPassword,
  }) async {
    if (!_isKnownPhone(identifier) || otp != _FakeEmployeeAuthRepository.otp) {
      throw const InvalidOtpException();
    }
    password = newPassword;
    otpRequested = false;
  }

  @override
  Future<EmployeeUser> authenticateWithSso(String companyEmail) =>
      throw UnimplementedError();

  @override
  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  }) async {
    if (currentPassword != password) {
      throw Exception('Current password is incorrect.');
    }
    password = newPassword;
  }

  @override
  Future<void> setPassword({required String password}) async {
    this.password = password;
  }

  @override
  Future<EmployeeUser?> getCurrentUser() async => null;

  @override
  Future<void> signOut() async {}

  @override
  Future<void> deleteAccount() async {}
}

GoRouter _router() => GoRouter(
      initialLocation: AppRoutes.mobileNumber,
      routes: [
        GoRoute(
          path: AppRoutes.mobileNumber,
          builder: (_, __) => const MobileNumberScreen(),
        ),
        GoRoute(
          path: AppRoutes.otpVerify,
          builder: (_, state) => OtpVerificationScreen(
            isPasswordReset: state.extra == true,
          ),
        ),
        GoRoute(
          path: AppRoutes.forgotPassword,
          builder: (_, __) => const ForgotPasswordScreen(),
        ),
        GoRoute(
          path: AppRoutes.recoveryOtp,
          builder: (_, __) => const RecoveryOtpScreen(),
        ),
        GoRoute(
          path: AppRoutes.resetPassword,
          builder: (_, state) {
            final extra = state.extra is Map
                ? state.extra! as Map
                : const <String, dynamic>{};
            return SetNewPasswordScreen(
              identifier: extra['identifier']?.toString() ?? '',
              otp: extra['otp']?.toString() ?? '',
            );
          },
        ),
        GoRoute(
          path: AppRoutes.homeUpcomingPickup,
          builder: (_, __) => const Scaffold(body: Text('Employee Home')),
        ),
        GoRoute(
          path: '/test/profile',
          builder: (context, state) => Scaffold(
            body: TextButton(
              onPressed: () => context.push(AppRoutes.changePassword),
              child: const Text('Open profile password settings'),
            ),
          ),
        ),
        GoRoute(
          path: AppRoutes.changePassword,
          builder: (_, __) => const ChangePasswordScreen(),
        ),
      ],
    );

Future<
    ({
      EmployeeAuthProvider provider,
      _FakeEmployeeAuthRepository repository,
      GoRouter router
    })> _pumpApp(
  WidgetTester tester, {
  required String location,
}) async {
  final repository = _FakeEmployeeAuthRepository();
  final provider = EmployeeAuthProvider(repository: repository);
  await provider.ensureSessionChecked();
  final router = _router()..go(location);
  await tester.pumpWidget(
    ChangeNotifierProvider.value(
      value: provider,
      child: MaterialApp.router(
        theme: AppTheme.lightTheme,
        routerConfig: router,
      ),
    ),
  );
  await tester.pump(const Duration(milliseconds: 400));
  return (provider: provider, repository: repository, router: router);
}

void main() {
  testWidgets('correct password signs in and opens Employee Home',
      (tester) async {
    final app = await _pumpApp(tester, location: AppRoutes.mobileNumber);
    addTearDown(app.provider.dispose);
    addTearDown(app.router.dispose);

    await tester.enterText(find.byType(TextField).first, '9876543210');
    await tester.enterText(find.byType(TextField).last, 'valid-password');
    await tester.pump();
    await tester.tap(find.widgetWithText(ElevatedButton, 'Sign In'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));

    expect(find.text('Employee Home'), findsOneWidget);
  });

  testWidgets(
      'incorrect password offers OTP; invalid and expired OTP stay out of home',
      (tester) async {
    final app = await _pumpApp(tester, location: AppRoutes.mobileNumber);
    addTearDown(app.provider.dispose);
    addTearDown(app.router.dispose);

    await tester.enterText(find.byType(TextField).first, '9876543210');
    await tester.enterText(find.byType(TextField).last, 'wrong-password');
    await tester.pump();
    await tester.tap(find.widgetWithText(ElevatedButton, 'Sign In'));
    await tester.pump();

    expect(find.text('Incorrect password.'), findsOneWidget);
    expect(find.text('Verify with OTP instead'), findsOneWidget);
    expect(find.text('Employee Home'), findsNothing);

    await tester.tap(find.text('Verify with OTP instead'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('Verify Your Phone Number'), findsOneWidget);
    expect(find.textContaining('+91 ••••••3210'), findsOneWidget);
    expect(find.text(_FakeEmployeeAuthRepository.phone), findsNothing);
    expect(app.repository.otpRequests, 1);
    final otpField = find.descendant(
      of: find.byType(OtpVerificationScreen),
      matching: find.byType(TextField),
    );

    await tester.enterText(otpField, '000000');
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 250));
    expect(
        find.text('Invalid OTP. Please check and try again.'), findsOneWidget);

    app.repository.otpExpired = true;
    await tester.enterText(otpField, '111111');
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 250));
    expect(find.text('OTP has expired. Please request a new code.'),
        findsOneWidget);
    expect(find.text('Employee Home'), findsNothing);

    await tester.pump(const Duration(seconds: 24));
    await tester.tap(find.text('Resend OTP'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));
    expect(app.repository.otpRequests, 2);

    await tester.enterText(otpField, '123456');
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('Employee Home'), findsOneWidget);
  });

  testWidgets('Forgot Password verifies OTP and resets the account password',
      (tester) async {
    final app = await _pumpApp(tester, location: AppRoutes.mobileNumber);
    addTearDown(app.provider.dispose);
    addTearDown(app.router.dispose);

    await tester.tap(find.text('Forgot password?'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.byType(ForgotPasswordScreen), findsOneWidget);

    await tester.enterText(
      find.descendant(
        of: find.byType(ForgotPasswordScreen),
        matching: find.byType(TextField),
      ),
      '9876543210',
    );
    await tester.pump();
    await tester.tap(find.widgetWithText(ElevatedButton, 'Send Verification Code'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.byType(RecoveryOtpScreen), findsOneWidget);

    final otpField = find.descendant(
      of: find.byType(RecoveryOtpScreen),
      matching: find.byType(TextField),
    );
    await tester.enterText(otpField, '000000');
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 250));
    expect(
        find.text('Invalid OTP. Please check and try again.'), findsOneWidget);

    await tester.enterText(otpField, '123456');
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.byType(SetNewPasswordScreen), findsOneWidget);

    final resetFields = find.descendant(
      of: find.byType(SetNewPasswordScreen),
      matching: find.byType(TextField),
    );
    await tester.enterText(resetFields.at(0), 'new-password');
    await tester.enterText(resetFields.at(1), 'new-password');
    await tester.pump();
    await tester.tap(find.widgetWithText(ElevatedButton, 'Reset Password'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(find.byType(MobileNumberScreen), findsOneWidget);
    expect(
      await app.provider.loginWithPassword(
        identifier: _FakeEmployeeAuthRepository.phone,
        password: 'new-password',
      ),
      AuthStatus.authenticated,
    );
  });

  testWidgets(
      'change password requires a matching confirmation and current password',
      (tester) async {
    final app = await _pumpApp(tester, location: '/test/profile');
    addTearDown(app.provider.dispose);
    addTearDown(app.router.dispose);

    await tester.tap(find.text('Open profile password settings'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));

    final fields = find.byType(TextField);
    await tester.enterText(fields.at(0), 'wrong-current');
    await tester.enterText(fields.at(1), 'new-password');
    await tester.enterText(fields.at(2), 'different-password');
    final updateButton = find.widgetWithText(ElevatedButton, 'Update Password');
    expect(tester.widget<ElevatedButton>(updateButton).onPressed, isNull);

    await tester.enterText(fields.at(2), 'new-password');
    await tester.pump();
    expect(tester.widget<ElevatedButton>(updateButton).onPressed, isNotNull);
    await tester.tap(updateButton);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Current password is incorrect.'), findsOneWidget);

    await tester.enterText(fields.at(0), 'valid-password');
    await tester.pump();
    await tester.tap(updateButton);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));

    expect(find.text('Open profile password settings'), findsOneWidget);
    expect(
      find.text('Your password has been changed successfully.'),
      findsOneWidget,
    );
    await app.provider.signOut();
    expect(
      await app.provider.loginWithPassword(
        identifier: _FakeEmployeeAuthRepository.phone,
        password: 'valid-password',
      ),
      AuthStatus.error,
    );
    expect(
      await app.provider.loginWithPassword(
        identifier: _FakeEmployeeAuthRepository.phone,
        password: 'new-password',
      ),
      AuthStatus.authenticated,
    );
  });
}
