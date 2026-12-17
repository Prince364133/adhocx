import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:adhocx/presentation/01_splash_screen/splash_screen.dart';
import 'package:adhocx/presentation/03_sign_in_screen/sign_in_screen.dart';
import 'package:adhocx/presentation/05_sign_up_screen/sign_up_screen.dart';
import 'package:adhocx/presentation/06_set_password_screen/set_password_screen.dart';
import 'package:adhocx/presentation/11_onboarding_personal_screen/onboarding_personal_screen.dart';
import 'package:adhocx/presentation/12_onboarding_vehicle_screen/onboarding_vehicle_screen.dart';
import 'package:adhocx/presentation/15_welcome_success_screen/welcome_success_screen.dart';
import 'package:adhocx/services/auth_provider.dart';
import 'package:adhocx/services/auth_service.dart';
import 'package:adhocx/services/driver_service.dart';
import 'package:adhocx/services/onboarding_provider.dart';
import 'package:adhocx/shared/theme/theme_provider.dart';
import 'dart:convert';
import 'package:adhocx/theme/app_theme.dart';

Widget createTestApp(Widget child, {String role = 'DRIVER'}) {
  final onboarding = OnboardingProvider();
  onboarding.setRole(role);
  return MultiProvider(
    providers: [
      ChangeNotifierProvider(create: (_) => AuthProvider()),
      ChangeNotifierProvider<OnboardingProvider>.value(value: onboarding),
      ChangeNotifierProvider(create: (_) => ThemeProvider()),
      Provider<AuthService>(create: (_) => AuthService.instance),
      Provider<DriverService>(create: (_) => DriverService.instance),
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
    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(
      const MethodChannel('plugins.it_nomads.com/flutter_secure_storage'),
      (MethodCall call) async => null,
    );
    messenger.setMockMethodCallHandler(
      const MethodChannel('PonnamKarthik/fluttertoast'),
      (MethodCall call) async => true,
    );
  });

  group('AdhocX 16-Screen Mobile Suite Tests', () {
    testWidgets('Screen 1: Splash Screen renders title and Get Started button',
        (WidgetTester tester) async {
      await tester.pumpWidget(createTestApp(const SplashScreen()));

      expect(find.text('Your ride. Your way.'), findsOneWidget);
      expect(find.text('Get Started'), findsOneWidget);
    });

    // Sign-in is mobile + password; OTP is used for sign-up and Forgot Password (759b1e0).
    testWidgets('Screen 3: Sign In Screen renders mobile + password login',
        (WidgetTester tester) async {
      await tester.pumpWidget(createTestApp(const SignInScreen()));

      expect(find.text('Welcome back!'), findsOneWidget);
      expect(find.text('Mobile Number (India) *'), findsOneWidget);
      expect(find.text('Password *'), findsOneWidget);
      expect(find.text('Sign In'), findsOneWidget);
      expect(find.text('Forgot Password?'), findsOneWidget);
      expect(find.text("Don't have an account? "), findsOneWidget);
      // Email Address and Google options are NOT present on Sign In
      expect(find.text('Email Address'), findsNothing);
      expect(find.text('Continue with Google'), findsNothing);
    });

    testWidgets('Screen 5: Sign Up Screen renders mobile registration with SMS OTP and terms checkbox',
        (WidgetTester tester) async {
      await tester.pumpWidget(createTestApp(const SignUpScreen(), role: 'DRIVER'));

      expect(find.text('Create your account'), findsOneWidget);
      expect(find.text('Mobile Number (India) *'), findsOneWidget);
      expect(find.text('Continue with SMS OTP'), findsOneWidget);
      expect(find.text('Already have an account? '), findsOneWidget);
      // Ensure Email Address options are NOT present on Sign Up
      expect(find.text('Email Address'), findsNothing);
      expect(find.text('Corporate Email Address *'), findsNothing);
    });

    testWidgets('Screen 6: Set Password Screen renders password fields',
        (WidgetTester tester) async {
      await tester.pumpWidget(createTestApp(const SetPasswordScreen()));

      expect(find.text('Set your password'), findsOneWidget);
      expect(find.text('Continue'), findsOneWidget);
    });

    testWidgets('Screen 11: Personal Details Screen renders profile fields and mobile phone for drivers',
        (WidgetTester tester) async {
      await tester.pumpWidget(createTestApp(const OnboardingPersonalScreen(), role: 'DRIVER'));

      expect(find.text('Basic Details'), findsOneWidget);
      expect(find.text('Full Legal Name *'), findsOneWidget);
      expect(find.text('Mobile Phone Number *'), findsOneWidget);
      expect(find.text('Male'), findsOneWidget);
      expect(find.text('Female'), findsOneWidget);
    });

    testWidgets('Screen 12: Vehicle Step 2 renders vehicle options for drivers',
        (WidgetTester tester) async {
      final client = MockClient((request) async {
        if (request.url.path.contains('/pricing/tiers')) {
          return http.Response(
            jsonEncode([
              {
                'vehicleType': 'SEDAN',
                'categoryLabel': 'Prime Sedan',
                'seatingCapacity': '4 Seats',
                'perKmRate': 14,
                'baseFare': 300,
                'baseKm': 10,
                'isActive': true,
              },
            ]),
            200,
            headers: {'content-type': 'application/json'},
          );
        }
        return http.Response(
          jsonEncode({'data': {}}),
          200,
          headers: {'content-type': 'application/json'},
        );
      });
      await http.runWithClient(() async {
        await tester.pumpWidget(createTestApp(const OnboardingVehicleScreen(), role: 'DRIVER'));
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 500));
      }, () => client);

      expect(find.text('Add Vehicle Details'), findsOneWidget);
      expect(find.text('Prime Sedan'), findsWidgets);
      expect(find.text('Vehicle Category *'), findsOneWidget);
    });

    testWidgets('Screen 15: Welcome Celebration Screen renders driver celebration',
        (WidgetTester tester) async {
      await tester.pumpWidget(createTestApp(const WelcomeSuccessScreen(), role: 'DRIVER'));

      expect(find.text('Welcome to AdhocX!'), findsOneWidget);
      expect(find.text('Proceed to Verification Status'), findsOneWidget);
    });
  });
}
