import 'package:adhocx_employee/features/auth/login/mobile_number_screen.dart';
import 'package:adhocx_employee/models/employee_user.dart';
import 'package:adhocx_employee/repositories/employee_auth_repository.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/state/employee_auth_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

class _FakeAuthRepository implements EmployeeAuthRepository {
  final List<String> sentTo = [];
  final List<String> verifiedCodes = [];
  Object? sendOtpError;
  Object? verifyOtpError;

  static final _user = EmployeeUser(
    id: 'emp-1',
    employeeId: 'E1001',
    fullName: 'Test Employee',
    organization: 'AdhocX',
    office: 'HYD-01',
    email: 'emp@example.com',
    phone: '9876543210',
    isTransportEligible: true,
    createdAt: DateTime.utc(2024),
  );

  @override
  Future<void> sendOtp(String mobileNumber) async {
    if (sendOtpError != null) throw sendOtpError!;
    sentTo.add(mobileNumber);
  }

  @override
  Future<EmployeeUser> verifyOtp({
    required String mobileNumber,
    required String otp,
  }) async {
    verifiedCodes.add(otp);
    if (verifyOtpError != null) throw verifyOtpError!;
    return _user;
  }

  @override
  Future<EmployeeUser?> getCurrentUser() async => null;
  @override
  Future<EmployeeUser> loginWithPassword({
    required String identifier,
    required String password,
  }) async =>
      throw UnimplementedError();
  @override
  Future<EmployeeUser> authenticateWithSso(String companyEmail) async =>
      throw UnimplementedError();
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
}

void main() {
  group('OTP-only employee sign-in', () {
    late _FakeAuthRepository repository;

    Finder phoneField() => find.byWidgetPredicate(
          (widget) =>
              widget is TextField && widget.keyboardType == TextInputType.phone,
        );

    Finder otpField() => find.byWidgetPredicate(
          (widget) =>
              widget is TextField &&
              widget.keyboardType == TextInputType.number,
        );

    Future<void> pumpScreen(
      WidgetTester tester, {
      Object? sendOtpError,
      Object? verifyOtpError,
    }) async {
      repository = _FakeAuthRepository()
        ..sendOtpError = sendOtpError
        ..verifyOtpError = verifyOtpError;
      final router = GoRouter(
        initialLocation: '/',
        routes: [
          GoRoute(path: '/', builder: (_, __) => const MobileNumberScreen()),
          GoRoute(
            path: AppRoutes.homeUpcomingPickup,
            builder: (_, __) => const Scaffold(body: Text('EMPLOYEE HOME')),
          ),
          GoRoute(
            path: AppRoutes.transportUnavailable,
            builder: (_, __) => const Scaffold(body: Text('NOT ELIGIBLE')),
          ),
          GoRoute(
            path: AppRoutes.welcome,
            builder: (_, __) => const Scaffold(body: Text('WELCOME')),
          ),
        ],
      );
      addTearDown(router.dispose);
      await tester.pumpWidget(
        ChangeNotifierProvider(
          create: (_) => EmployeeAuthProvider(repository: repository),
          child: MaterialApp.router(routerConfig: router),
        ),
      );
      await tester.pumpAndSettle();
    }

    Future<void> enterPhone(WidgetTester tester, String digits) async {
      await tester.enterText(phoneField(), digits);
      await tester.pump();
    }

    Future<void> requestOtp(WidgetTester tester) async {
      await tester.tap(find.text('Send OTP'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
    }

    testWidgets('shows phone and OTP only, with no password recovery UI',
        (tester) async {
      await pumpScreen(tester);

      expect(find.widgetWithText(ElevatedButton, 'Sign in'), findsOneWidget);
      final signInButton = tester.widget<ElevatedButton>(
        find.widgetWithText(ElevatedButton, 'Sign in'),
      );
      expect(
        signInButton.style?.backgroundColor?.resolve(
          const {WidgetState.disabled},
        ),
        AppColors.employeeHeader,
      );
      expect(
        signInButton.style?.foregroundColor?.resolve(
          const {WidgetState.disabled},
        ),
        Colors.white,
      );
      expect(find.text('Mobile number'), findsOneWidget);
      expect(find.text('Enter OTP'), findsOneWidget);
      expect(
        find.text(
          'Use your registered mobile number and the 6-digit OTP sent to your phone.',
        ),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey('employee-phone-prefix-divider')),
        findsOneWidget,
      );
      expect(find.text('Password'), findsNothing);
      expect(find.text('Forgot password?'), findsNothing);
      expect(find.text('One-time password'), findsNothing);
      expect(find.textContaining('email and password'), findsNothing);
      expect(phoneField(), findsOneWidget);
      expect(otpField(), findsOneWidget);
      final phoneRect = tester.getRect(phoneField());
      final sendOtpRect = tester.getRect(find.text('Send OTP'));
      final otpLabelRect = tester.getRect(find.text('Enter OTP'));
      expect(sendOtpRect.top, greaterThanOrEqualTo(phoneRect.bottom));
      expect(sendOtpRect.bottom, lessThan(otpLabelRect.top));
      expect(phoneRect.right - sendOtpRect.right, inInclusiveRange(0, 8));
    });

    testWidgets('requests an OTP for the entered Indian number',
        (tester) async {
      await pumpScreen(tester);
      await enterPhone(tester, '9876543210');
      await requestOtp(tester);

      expect(repository.sentTo, ['+919876543210']);
      expect(find.text('Resend OTP'), findsOneWidget);
    });

    testWidgets('does not request OTP for an invalid Indian number',
        (tester) async {
      await pumpScreen(tester);
      await enterPhone(tester, '1234567890');

      expect(
        find.text('Enter a valid 10-digit Indian mobile number.'),
        findsOneWidget,
      );
      expect(repository.sentTo, isEmpty);
      expect(
        tester.widget<TextButton>(find.byType(TextButton)).onPressed,
        isNull,
      );
    });

    testWidgets('verifies OTP and navigates to employee home', (tester) async {
      await pumpScreen(tester);
      await enterPhone(tester, '9876543210');
      await requestOtp(tester);
      await tester.enterText(otpField(), '123456');
      await tester.pump(const Duration(milliseconds: 300));
      await tester.tap(find.widgetWithText(ElevatedButton, 'Sign in'));
      await tester.pumpAndSettle();

      expect(repository.verifiedCodes, ['123456']);
      expect(find.text('EMPLOYEE HOME'), findsOneWidget);
    });

    testWidgets('keeps the user on sign-in and displays invalid OTP errors',
        (tester) async {
      await pumpScreen(
        tester,
        verifyOtpError:
            const InvalidOtpException('Invalid OTP. Please try again.'),
      );
      await enterPhone(tester, '9876543210');
      await requestOtp(tester);
      await tester.enterText(otpField(), '000000');
      await tester.pump(const Duration(milliseconds: 300));
      await tester.tap(find.widgetWithText(ElevatedButton, 'Sign in'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.byType(MobileNumberScreen), findsOneWidget);
      expect(find.text('Invalid OTP. Please try again.'), findsOneWidget);
      expect(find.text('EMPLOYEE HOME'), findsNothing);
    });

    testWidgets('resend stays disabled during cooldown and works afterward',
        (tester) async {
      await pumpScreen(tester);
      await enterPhone(tester, '9876543210');
      await requestOtp(tester);

      var resendButton = tester.widget<TextButton>(find.byType(TextButton));
      expect(resendButton.onPressed, isNull);
      await tester.pump(const Duration(seconds: 24));
      await tester.pump();

      resendButton = tester.widget<TextButton>(find.byType(TextButton));
      expect(resendButton.onPressed, isNotNull);
      await tester.tap(find.text('Resend OTP'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      expect(repository.sentTo, ['+919876543210', '+919876543210']);
    });

    testWidgets('fits a narrow phone viewport without layout overflow',
        (tester) async {
      tester.view.physicalSize = const Size(360, 640);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await pumpScreen(tester);
      await tester.pumpAndSettle();

      expect(tester.takeException(), isNull);
      expect(find.widgetWithText(ElevatedButton, 'Sign in'), findsOneWidget);
      expect(
        tester.getBottomLeft(find.widgetWithText(ElevatedButton, 'Sign in')).dy,
        lessThanOrEqualTo(640),
      );
    });

    testWidgets(
        'tapping Sign in without OTP turns boxes red, jiggles, and asks for OTP',
        (tester) async {
      await pumpScreen(tester);
      await enterPhone(tester, '6207468481');

      await tester.tap(find.widgetWithText(ElevatedButton, 'Sign in'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));

      expect(find.text('Enter the OTP'), findsOneWidget);
      final otpCells = tester.widgetList<AnimatedContainer>(
        find.descendant(
          of: find.byType(MobileNumberScreen),
          matching: find.byType(AnimatedContainer),
        ),
      );
      expect(otpCells, isNotEmpty);
      for (final cell in otpCells) {
        final decoration = cell.decoration as BoxDecoration?;
        final border = decoration?.border as Border?;
        expect(border?.top.color, AppColors.error);
      }

      // Settle shake animation and verify editing clears the error
      await tester.pump(const Duration(milliseconds: 450));
      await tester.enterText(otpField(), '1');
      await tester.pump();
      expect(find.text('Enter the OTP'), findsNothing);
    });

    testWidgets(
        'tapping Sign in for an unregistered number with random OTP shows user not found',
        (tester) async {
      await pumpScreen(
        tester,
        verifyOtpError: const UserNotFoundException(
          'Sorry, user not found. This mobile number is not registered as an employee.',
        ),
      );
      await enterPhone(tester, '8096646736');
      await tester.enterText(otpField(), '234123');
      await tester.pump(const Duration(milliseconds: 300));

      await tester.tap(find.widgetWithText(ElevatedButton, 'Sign in'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      expect(repository.verifiedCodes, ['234123']);
      expect(find.text('User not found'), findsOneWidget);
      expect(find.text('EMPLOYEE HOME'), findsNothing);
    });
  });
}
