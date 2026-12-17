import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import 'package:adhocx_vendor/presentation/08_forgot_password_otp_screen/forgot_password_otp_screen.dart';
import 'package:adhocx_vendor/presentation/09_reset_password_screen/reset_password_screen.dart';
import 'package:adhocx_vendor/routes/app_routes.dart';
import 'package:adhocx_vendor/services/auth_service.dart';

class _FakeAuthService implements AuthService {
  int verifyCalls = 0;
  int resetCalls = 0;
  String? verifiedPhone;
  String? verifiedOtp;
  String? resetIdentifier;
  String? resetOtp;
  String? resetPasswordValue;
  bool failVerification = false;
  bool failReset = false;

  @override
  UserModel? get currentUser => null;

  @override
  Future<void> verifyPasswordResetOtp({
    String? phone,
    String? email,
    required String otp,
  }) async {
    verifyCalls++;
    verifiedPhone = phone;
    verifiedOtp = otp;
    if (failVerification) throw Exception('Invalid OTP');
  }

  @override
  Future<dynamic> resetPassword({
    required String identifier,
    required String otp,
    required String newPassword,
  }) async {
    resetCalls++;
    resetIdentifier = identifier;
    resetOtp = otp;
    resetPasswordValue = newPassword;
    if (failReset) throw Exception('Password reset failed');
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Widget _recoveryApp(_FakeAuthService authService) {
  final router = GoRouter(
    initialLocation: AppRoutes.forgotPasswordOtpScreen,
    routes: [
      GoRoute(
        path: AppRoutes.forgotPasswordOtpScreen,
        builder: (context, state) =>
            const ForgotPasswordOtpScreen(phone: '9876543210'),
      ),
      GoRoute(
        path: AppRoutes.resetPasswordScreen,
        builder: (context, state) {
          final extra = state.extra as Map<String, dynamic>;
          return ResetPasswordScreen(
            phone: extra['phone'] as String?,
            email: extra['email'] as String?,
            otp: extra['otp'] as String?,
          );
        },
      ),
      GoRoute(
        path: AppRoutes.signInScreen,
        builder: (context, state) =>
            const Scaffold(body: Text('SIGN_IN_SCREEN')),
      ),
    ],
  );

  return Provider<AuthService>.value(
    value: authService,
    child: MaterialApp.router(routerConfig: router),
  );
}

void main() {
  testWidgets('OTP verification opens reset form and valid password returns to sign in',
      (WidgetTester tester) async {
    final authService = _FakeAuthService();
    await tester.pumpWidget(_recoveryApp(authService));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField).first, '123456');
    await tester.pumpAndSettle();

    expect(authService.verifyCalls, 1);
    expect(authService.verifiedPhone, '9876543210');
    expect(authService.verifiedOtp, '123456');
    expect(find.byType(ResetPasswordScreen), findsOneWidget);

    final passwordFields = find.byType(TextFormField);
    expect(passwordFields, findsNWidgets(2));
    await tester.enterText(passwordFields.at(0), 'short7');
    await tester.enterText(passwordFields.at(1), 'short7');
    await tester.tap(find.widgetWithText(ElevatedButton, 'Reset Password'));
    await tester.pumpAndSettle();

    expect(authService.resetCalls, 0);
    expect(find.text('Password must be at least 8 characters'), findsOneWidget);

    await tester.enterText(passwordFields.at(0), 'SafePass8');
    await tester.enterText(passwordFields.at(1), 'Different8');
    await tester.tap(find.widgetWithText(ElevatedButton, 'Reset Password'));
    await tester.pumpAndSettle();

    expect(authService.resetCalls, 0);
    expect(find.byType(ResetPasswordScreen), findsOneWidget);

    await tester.enterText(passwordFields.at(1), 'SafePass8');
    authService.failReset = true;
    await tester.tap(find.widgetWithText(ElevatedButton, 'Reset Password'));
    await tester.pumpAndSettle();

    expect(authService.resetCalls, 1);
    expect(find.byType(ResetPasswordScreen), findsOneWidget);

    authService.failReset = false;
    await tester.tap(find.widgetWithText(ElevatedButton, 'Reset Password'));
    await tester.pumpAndSettle();

    expect(authService.resetCalls, 2);
    expect(authService.resetIdentifier, '9876543210');
    expect(authService.resetOtp, '123456');
    expect(authService.resetPasswordValue, 'SafePass8');
    expect(find.text('SIGN_IN_SCREEN'), findsOneWidget);
  });

  testWidgets('failed OTP verification does not open the password reset form',
      (WidgetTester tester) async {
    final authService = _FakeAuthService()..failVerification = true;
    await tester.pumpWidget(_recoveryApp(authService));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField).first, '123456');
    await tester.pumpAndSettle();

    expect(authService.verifyCalls, 1);
    expect(authService.resetCalls, 0);
    expect(find.text('Enter OTP'), findsOneWidget);
    expect(find.byType(ResetPasswordScreen), findsNothing);
  });
}
