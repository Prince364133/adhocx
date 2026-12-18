import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:adhocx_vendor/presentation/01_splash_screen/splash_screen.dart';
import 'package:adhocx_vendor/presentation/03_sign_in_screen/sign_in_screen.dart';
import 'package:adhocx_vendor/presentation/05_sign_up_screen/sign_up_screen.dart';
import 'package:adhocx_vendor/presentation/06_set_password_screen/set_password_screen.dart';
import 'package:adhocx_vendor/presentation/11_onboarding_personal_screen/onboarding_personal_screen.dart';
import 'package:adhocx_vendor/presentation/15_welcome_success_screen/welcome_success_screen.dart';
import 'package:adhocx_vendor/services/auth_provider.dart';
import 'package:adhocx_vendor/services/auth_service.dart';
import 'package:adhocx_vendor/services/onboarding_provider.dart';
import 'package:adhocx_vendor/shared/theme/theme_provider.dart';
import 'package:adhocx_vendor/theme/app_theme.dart';
import 'package:adhocx_vendor/user/home/user_home_screen.dart';
import 'package:adhocx_vendor/user/profile/user_profile_extended_screen.dart';
import 'package:adhocx_vendor/user/profile/user_profile_screen.dart';

Widget createVendorTestApp(Widget child) {
  final onboarding = OnboardingProvider()..setRole('VENDOR');
  return MultiProvider(
    providers: [
      ChangeNotifierProvider(create: (_) => AuthProvider()),
      ChangeNotifierProvider<OnboardingProvider>.value(value: onboarding),
      ChangeNotifierProvider(create: (_) => ThemeProvider()),
      Provider<AuthService>(create: (_) => AuthService.instance),
    ],
    child: MaterialApp(
      theme: AppTheme.lightTheme,
      home: child,
    ),
  );
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUpAll(() {
    SharedPreferences.setMockInitialValues({});
    final messenger =
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(
      const MethodChannel('plugins.it_nomads.com/flutter_secure_storage'),
      (MethodCall call) async => null,
    );
    messenger.setMockMethodCallHandler(
      const MethodChannel('PonnamKarthik/fluttertoast'),
      (MethodCall call) async => true,
    );
  });

  group('AdhocX Vendor Onboarding & Portal Screen Tests', () {
    testWidgets('Screen 1: Splash Screen renders title and Get Started button',
        (WidgetTester tester) async {
      await tester.pumpWidget(createVendorTestApp(const SplashScreen()));
      expect(find.text('Your ride. Your way.'), findsOneWidget);
      expect(find.text('Get Started'), findsOneWidget);
    });

    testWidgets('Screen 3: Sign In Screen renders mobile + password login',
        (WidgetTester tester) async {
      await tester.pumpWidget(createVendorTestApp(const SignInScreen()));
      expect(find.text('Welcome back!'), findsOneWidget);
      expect(find.text('Mobile Number (India) *'), findsOneWidget);
      expect(find.text('Password *'), findsOneWidget);
      expect(find.text('Sign In'), findsOneWidget);
    });

    testWidgets(
        'Screen 5: Sign Up Screen renders mobile registration with SMS OTP',
        (WidgetTester tester) async {
      await tester.pumpWidget(createVendorTestApp(const SignUpScreen()));
      expect(find.text('Create your account'), findsOneWidget);
      expect(find.text('Mobile Number (India) *'), findsOneWidget);
      expect(find.text('Continue with SMS OTP'), findsOneWidget);
    });

    testWidgets('Screen 6: Set Password Screen renders password fields',
        (WidgetTester tester) async {
      await tester.pumpWidget(createVendorTestApp(const SetPasswordScreen()));
      expect(find.text('Set your password'), findsOneWidget);
      expect(find.text('Continue'), findsOneWidget);
    });

    testWidgets(
        'Screen 11: Vendor Corporate Details Screen renders company fields and official mobile',
        (WidgetTester tester) async {
      await tester
          .pumpWidget(createVendorTestApp(const OnboardingPersonalScreen()));
      expect(find.text('Company Name / Branch Name *'), findsOneWidget);
      expect(find.text('Official Mobile Number *'), findsOneWidget);
      expect(find.text('Company Location / Office Address *'), findsOneWidget);
      expect(find.text('Business Industry / Sector *'), findsOneWidget);
    });

    testWidgets(
        'Screen 15: Welcome Celebration Screen renders vendor celebration',
        (WidgetTester tester) async {
      await tester
          .pumpWidget(createVendorTestApp(const WelcomeSuccessScreen()));
      expect(find.text('Welcome to AdhocX!'), findsOneWidget);
      expect(find.text('Go to App & Verification Status'), findsOneWidget);
    });

    testWidgets(
        'User Dashboard: Home Screen renders requirements summary and post CTA',
        (WidgetTester tester) async {
      await tester.pumpWidget(createVendorTestApp(const UserHomeScreen()));
      expect(
        find.byWidgetPredicate((w) =>
            w is Text &&
            (w.data == 'Good morning,' ||
                w.data == 'Good afternoon,' ||
                w.data == 'Good evening,' ||
                w.data == 'Good night,')),
        findsOneWidget,
      );
      expect(find.text('Active Requirements'), findsOneWidget);
      expect(find.text('+ Post New Requirement'), findsOneWidget);
      expect(find.widgetWithText(FloatingActionButton, 'Post Requirement'), findsOneWidget);
      expect(find.text('Recent Requirements'), findsOneWidget);
    });

    testWidgets(
        'User Profile: Screen renders Profile & Extended User badge cleanly',
        (WidgetTester tester) async {
      await tester.pumpWidget(createVendorTestApp(const UserProfileScreen()));
      await tester.pump();
      expect(find.text('Profile'), findsOneWidget);
      expect(find.text('Verified Partner'), findsOneWidget);

      await tester
          .pumpWidget(createVendorTestApp(const UserProfileExtendedScreen()));
      await tester.pump();
      expect(find.text('User ID: USR-1001'), findsOneWidget);
      expect(find.text('Verified User'), findsOneWidget);
    });
  });
}
