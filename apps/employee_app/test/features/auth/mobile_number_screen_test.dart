import 'package:adhocx_employee/features/auth/login/mobile_number_screen.dart';
import 'package:adhocx_employee/models/employee_user.dart';
import 'package:adhocx_employee/repositories/employee_auth_repository.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/state/employee_auth_provider.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

class _FakeAuthRepository implements EmployeeAuthRepository {
  final sentTo = <String>[];
  final loginIdentifiers = <String>[];
  final Object? sendOtpError = null;
  final List<({String identifier, String password})> loginAttempts = [];
  final Object? loginError;

  _FakeAuthRepository({this.loginError});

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
  Future<EmployeeUser> loginWithPassword({
    required String identifier,
    required String password,
  }) async {
    loginIdentifiers.add(identifier);
    loginAttempts.add((identifier: identifier, password: password));
    if (loginError != null) throw loginError!;
    return _user;
  }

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
  Future<EmployeeUser?> getCurrentUser() async => null;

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

TextEditingValue _apply(String oldText, String newText) =>
    IndianMobileNumberFormatter().formatEditUpdate(
      TextEditingValue(
        text: oldText,
        selection: TextSelection.collapsed(offset: oldText.length),
      ),
      TextEditingValue(
        text: newText,
        selection: TextSelection.collapsed(offset: newText.length),
      ),
    );

void main() {
  group('IndianMobileNumberFormatter', () {
    test('keeps plain typed digits', () {
      expect(_apply('98765', '987654').text, '987654');
    });

    test('normalises pasted / autofilled international formats', () {
      expect(_apply('', '+91 98765 43210').text, '9876543210');
      expect(_apply('', '+919876543210').text, '9876543210');
      expect(_apply('', '0091 98765 43210').text, '9876543210');
      expect(_apply('', '098765-43210').text, '9876543210');
      expect(_apply('', '(987) 654-3210').text, '9876543210');
    });

    test('rejects an 11th digit instead of mangling the number', () {
      expect(_apply('9198765432', '91987654321').text, '9198765432');
    });

    test('a number that itself starts with 91 is not stripped', () {
      expect(_apply('', '9198765432').text, '9198765432');
    });

    test('drops a leading trunk zero', () {
      expect(_apply('', '0').text, '');
    });
  });

  group('MobileNumberScreen (password sign-in)', () {
    late _FakeAuthRepository repo;

    Finder phoneFinder() => find.byWidgetPredicate(
          (widget) =>
              widget is TextField && widget.keyboardType == TextInputType.phone,
        );

    TextField phoneField(WidgetTester tester) =>
        tester.widget<TextField>(phoneFinder());

    Finder passwordField() => find.byWidgetPredicate(
          (widget) => widget is TextField && widget.obscureText,
        );

    Future<void> enterPhone(WidgetTester tester, String digits) async {
      final controller = phoneField(tester).controller!;
      await tester.enterText(phoneFinder(), '${controller.text}$digits');
      await tester.pump();
    }

    Future<void> enterPassword(WidgetTester tester, String password) async {
      await tester.enterText(passwordField(), password);
      await tester.pump();
    }

    Future<void> pumpScreen(
      WidgetTester tester, {
      Object? loginError,
    }) async {
      repo = _FakeAuthRepository(loginError: loginError);
      final router = GoRouter(
        initialLocation: '/',
        routes: [
          GoRoute(path: '/', builder: (_, __) => const MobileNumberScreen()),
          GoRoute(
            path: AppRoutes.homeUpcomingPickup,
            builder: (_, __) => const Scaffold(body: Text('HOME')),
          ),
          GoRoute(
            path: AppRoutes.employeeVerified,
            builder: (_, __) => const Scaffold(body: Text('VERIFIED')),
          ),
          GoRoute(
            path: AppRoutes.otpVerify,
            builder: (_, __) => const Scaffold(body: Text('OTP SCREEN')),
          ),
          GoRoute(
            path: AppRoutes.forgotPassword,
            builder: (_, __) => const Scaffold(body: Text('FORGOT')),
          ),
          GoRoute(
            path: AppRoutes.welcome,
            builder: (_, __) => const Scaffold(body: Text('WELCOME')),
          ),
        ],
      );
      await tester.pumpWidget(
        ChangeNotifierProvider(
          create: (_) => EmployeeAuthProvider(repository: repo),
          child: MaterialApp.router(routerConfig: router),
        ),
      );
      await tester.pumpAndSettle();
    }

    testWidgets('uses the native phone keyboard without an in-app keypad',
        (tester) async {
      await pumpScreen(tester);

      final field = phoneField(tester);
      expect(field.autofocus, isTrue);
      expect(field.readOnly, isFalse);
      expect(field.enableInteractiveSelection, isTrue);
      expect(field.keyboardType, TextInputType.phone);
      expect(find.text('Mobile Number (India) *'), findsOneWidget);
      expect(find.text('🇮🇳'), findsOneWidget);
      expect(find.text('Password *'), findsOneWidget);
      expect(
        find.byKey(const ValueKey('employee-keypad-backspace')),
        findsNothing,
      );
    });

    testWidgets('offers email and password sign-in for emailed credentials',
        (tester) async {
      await pumpScreen(tester);

      await tester.tap(find.text('Sign in with email and password'));
      await tester.pumpAndSettle();

      expect(find.text('Email address'), findsOneWidget);
      expect(find.text('Password'), findsOneWidget);
      expect(find.text('Sign in'), findsOneWidget);
      expect(find.text('Use SMS OTP instead'), findsOneWidget);
    });

    testWidgets('shows an inset prefix divider inside the outlined phone field',
        (tester) async {
      await pumpScreen(tester);

      final field = phoneField(tester);
      expect(field.decoration!.enabledBorder, isA<OutlineInputBorder>());
      expect(
        find.byKey(const ValueKey('employee-phone-prefix-divider')),
        findsOneWidget,
      );
      expect(
        tester
            .getSize(
              find.byKey(const ValueKey('employee-phone-prefix-divider')),
            )
            .height,
        18,
      );
      expect(
        tester
            .getSize(
              find.byKey(const ValueKey('employee-phone-prefix-divider')),
            )
            .width,
        2,
      );
    });

    testWidgets('signs in with mobile number and password', (tester) async {
      await pumpScreen(tester);

      await enterPhone(tester, '9876543210');
      await enterPassword(tester, 'secret123');
      await tester.tap(find.byType(ElevatedButton));
      await tester.pumpAndSettle();

      expect(repo.loginAttempts, hasLength(1));
      expect(repo.loginAttempts.single.identifier, '9876543210');
      expect(repo.loginAttempts.single.password, 'secret123');
      expect(find.text('HOME'), findsOneWidget);
    });

    testWidgets('offers OTP fallback when password login allows it',
        (tester) async {
      await pumpScreen(
        tester,
        loginError: const InvalidCredentialsException(
          'Incorrect password.',
          allowOtpFallback: true,
        ),
      );

      await enterPhone(tester, '9876543210');
      await enterPassword(tester, 'incorrect-password');
      await tester.tap(find.widgetWithText(ElevatedButton, 'Sign In'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Verify with OTP instead'));
      await tester.pumpAndSettle();

      expect(repo.sentTo, ['+91 9876543210']);
      expect(repo.loginIdentifiers, ['9876543210']);
      expect(find.text('OTP SCREEN'), findsOneWidget);
    });

    testWidgets('native keyboard entry preserves the typed phone number',
        (tester) async {
      await pumpScreen(tester);
      await enterPhone(tester, '73868');

      expect(phoneField(tester).controller!.text, '73868');
    });

    testWidgets('keeps native keyboard input available after a login fails',
        (tester) async {
      await pumpScreen(
        tester,
        loginError: Exception('Invalid mobile number or password'),
      );

      await enterPhone(tester, '9876543210');
      await enterPassword(tester, 'wrongpass');
      await tester.tap(find.byType(ElevatedButton));
      await tester.pumpAndSettle();

      final field = phoneField(tester);
      expect(field.focusNode?.hasFocus, isTrue);
      expect(field.keyboardType, TextInputType.phone);
      expect(
        find.text('Invalid mobile number or password'),
        findsOneWidget,
      );
    });

    testWidgets('Sign In stays disabled until phone and password are entered',
        (tester) async {
      await pumpScreen(tester);

      ElevatedButton button() =>
          tester.widget<ElevatedButton>(find.byType(ElevatedButton));

      await enterPhone(tester, '98765');
      expect(button().onPressed, isNull);

      await enterPhone(tester, '43210');
      expect(button().onPressed, isNull);

      await enterPassword(tester, 'secret123');
      expect(button().onPressed, isNotNull);
    });

    testWidgets('invalid Indian number is rejected without calling the API',
        (tester) async {
      await pumpScreen(tester);

      await enterPhone(tester, '1234567890');
      await enterPassword(tester, 'secret123');
      await tester.tap(find.byType(ElevatedButton));
      await tester.pump();

      expect(repo.loginAttempts, isEmpty);
      expect(
          find.textContaining('valid 10-digit Indian mobile'), findsOneWidget);
    });

    testWidgets('Forgot password link opens the recovery flow', (tester) async {
      await pumpScreen(tester);

      await tester.tap(find.text('Forgot password?'));
      await tester.pumpAndSettle();

      expect(find.text('FORGOT'), findsOneWidget);
    });

    testWidgets('phone and password fields fit a narrow Android viewport',
        (tester) async {
      tester.view.physicalSize = const Size(360, 640);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await pumpScreen(tester);
      await tester.pumpAndSettle();

      expect(tester.takeException(), isNull);
      expect(
        tester.getBottomLeft(find.byType(ElevatedButton)).dy,
        lessThanOrEqualTo(640),
      );
      expect(find.byType(TextField), findsNWidgets(2));
      expect(
        find.byKey(const ValueKey('employee-keypad-digit-1')),
        findsNothing,
      );
    });
  });
}
