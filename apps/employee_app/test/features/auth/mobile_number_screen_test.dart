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
  final Object? sendOtpError;

  _FakeAuthRepository({this.sendOtpError});

  @override
  Future<EmployeeUser> loginWithPassword({
    required String identifier,
    required String password,
  }) async {
    loginIdentifiers.add(identifier);
    throw const InvalidCredentialsException(
      'Incorrect password.',
      allowOtpFallback: true,
    );
  }

  @override
  Future<void> sendOtp(String mobileNumber) async {
    if (sendOtpError != null) throw sendOtpError!;
    sentTo.add(mobileNumber);
  }

  @override
  Future<EmployeeUser?> getCurrentUser() async => null;

  @override
  Future<void> setPassword({required String password}) async {}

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

  @override
  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  }) =>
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

  group('MobileNumberScreen', () {
    late _FakeAuthRepository repo;

    Finder phoneField() => find.byWidgetPredicate(
          (widget) =>
              widget is TextField && widget.keyboardType == TextInputType.phone,
        );

    Finder passwordField() => find.byWidgetPredicate(
          (widget) => widget is TextField && widget.obscureText,
        );

    Future<void> enterDigits(WidgetTester tester, String digits) async {
      final controller = tester.widget<TextField>(phoneField()).controller!;
      await tester.enterText(phoneField(), '${controller.text}$digits');
      await tester.pump();
    }

    Future<void> enterPassword(WidgetTester tester, String password) async {
      await tester.enterText(passwordField(), password);
      await tester.pump();
    }

    Future<void> requestOtpFallback(WidgetTester tester) async {
      await enterDigits(tester, '9876543210');
      await enterPassword(tester, 'incorrect-password');
      await tester.tap(find.widgetWithText(ElevatedButton, 'Sign In'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Verify with OTP instead'));
      await tester.pumpAndSettle();
    }

    Future<void> pumpScreen(
      WidgetTester tester, {
      Object? sendOtpError,
    }) async {
      repo = _FakeAuthRepository(sendOtpError: sendOtpError);
      final router = GoRouter(
        initialLocation: '/',
        routes: [
          GoRoute(path: '/', builder: (_, __) => const MobileNumberScreen()),
          GoRoute(
            path: AppRoutes.otpVerify,
            builder: (_, __) => const Scaffold(body: Text('OTP SCREEN')),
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

      final field = tester.widget<TextField>(phoneField());
      expect(field.autofocus, isTrue);
      expect(field.readOnly, isFalse);
      expect(field.enableInteractiveSelection, isTrue);
      expect(field.keyboardType, TextInputType.phone);
      expect(find.text('Mobile Number (India) *'), findsOneWidget);
      expect(find.text('🇮🇳'), findsOneWidget);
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

      final field = tester.widget<TextField>(phoneField());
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

    testWidgets('native phone keyboard sends OTP for a valid number',
        (tester) async {
      await pumpScreen(tester);

      await requestOtpFallback(tester);

      expect(repo.sentTo, ['+91 9876543210']);
      expect(repo.loginIdentifiers, ['+91 9876543210']);
      expect(find.text('OTP SCREEN'), findsOneWidget);
    });

    testWidgets('native keyboard entry preserves the typed phone number',
        (tester) async {
      await pumpScreen(tester);
      await enterDigits(tester, '73868');

      final controller = tester.widget<TextField>(phoneField()).controller!;
      expect(controller.text, '73868');
    });

    testWidgets('keeps native keyboard input available after a request fails',
        (tester) async {
      await pumpScreen(
        tester,
        sendOtpError: Exception('Authentication service unavailable'),
      );

      await enterDigits(tester, '9876543210');
      await enterPassword(tester, 'incorrect-password');
      await tester.tap(find.widgetWithText(ElevatedButton, 'Sign In'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Verify with OTP instead'));
      await tester.pumpAndSettle();

      await tester.tap(phoneField());
      await tester.pump();
      final field = tester.widget<TextField>(phoneField());
      expect(field.focusNode?.hasFocus, isTrue);
      expect(field.keyboardType, TextInputType.phone);
      expect(
        find.text('Authentication service unavailable'),
        findsOneWidget,
      );
    });

    testWidgets('validates the phone number and password before sign-in',
        (tester) async {
      await pumpScreen(tester);
      await enterDigits(tester, '98765');
      await tester.tap(find.widgetWithText(ElevatedButton, 'Sign In'));
      await tester.pumpAndSettle();

      expect(repo.loginIdentifiers, isEmpty);
      expect(find.text('Enter a valid 10-digit Indian mobile number.'),
          findsOneWidget);
      expect(find.text('Enter your password to continue.'), findsOneWidget);
    });

    testWidgets('invalid Indian number is rejected without calling the API',
        (tester) async {
      await pumpScreen(tester);

      await enterDigits(tester, '1234567890');
      await enterPassword(tester, 'some-password');
      await tester.tap(find.widgetWithText(ElevatedButton, 'Sign In'));
      await tester.pumpAndSettle();

      expect(repo.loginIdentifiers, isEmpty);
      expect(repo.sentTo, isEmpty);
      expect(
          find.textContaining('valid 10-digit Indian mobile'), findsOneWidget);
    });

    testWidgets('phone field and Send button fit a narrow Android viewport',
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
