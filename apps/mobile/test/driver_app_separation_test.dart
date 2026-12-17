import 'dart:convert';

import 'package:adhocx/core/networking/api_client.dart';
import 'package:adhocx/presentation/01_splash_screen/splash_screen.dart';
import 'package:adhocx/presentation/11_onboarding_personal_screen/onboarding_personal_screen.dart';
import 'package:adhocx/routes/app_routes.dart';
import 'package:adhocx/services/auth_provider.dart';
import 'package:adhocx/services/auth_service.dart';
import 'package:adhocx/services/driver_service.dart';
import 'package:adhocx/services/onboarding_provider.dart';
import 'package:adhocx/shared/theme/theme_provider.dart';
import 'package:adhocx/theme/app_theme.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUpAll(() {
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

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    ApiClient.instance.resetMemoryTokensForTesting();
    AuthService.instance.resetForTesting();
  });

  group('Driver App Separation Route & Session Guards', () {
    test('rejects VENDOR and USER accounts back to sign-in', () {
      final vendorUser = UserModel(
        id: 'vnd-1',
        role: 'VENDOR',
        hasPassword: true,
        isOnboarded: true,
        vendorProfile: {'verificationStatus': 'VERIFIED'},
      );
      final bookerUser = UserModel(
        id: 'usr-1',
        role: 'USER',
        hasPassword: true,
        isOnboarded: true,
        vendorProfile: {'verificationStatus': 'VERIFIED'},
      );

      expect(
        AppRoutes.resolveRedirect(vendorUser, AppRoutes.homeScreen),
        AppRoutes.signInScreen,
      );
      expect(
        AppRoutes.resolveRedirect(bookerUser, AppRoutes.splashScreen),
        AppRoutes.signInScreen,
      );
    });

    test('blocks /user/* and /vendor/* paths even for verified drivers', () {
      final driver = UserModel(
        id: 'drv-1',
        role: 'DRIVER',
        hasPassword: true,
        isOnboarded: true,
        driverProfile: {'verificationStatus': 'VERIFIED'},
      );

      expect(
        AppRoutes.resolveRedirect(driver, '/user/home'),
        AppRoutes.homeScreen,
      );
      expect(
        AppRoutes.resolveRedirect(driver, '/vendor/requirements'),
        AppRoutes.homeScreen,
      );
      expect(
        AppRoutes.resolveRedirect(driver, AppRoutes.splashScreen),
        AppRoutes.homeScreen,
      );
      expect(
        AppRoutes.resolveRedirect(driver, AppRoutes.homeScreen),
        isNull,
      );
    });

    test('loginWithPassword rejects VENDOR accounts with 403 and clears session',
        () async {
      final client = MockClient((request) async {
        if (request.url.path.endsWith('/auth/login')) {
          return http.Response(
            jsonEncode({
              'accessToken': 'vnd-tok',
              'refreshToken': 'vnd-ref',
              'user': {
                'id': 'vnd-99',
                'role': 'VENDOR',
                'phone': '+919876543210',
                'isOnboarded': true,
              },
            }),
            200,
            headers: {'content-type': 'application/json'},
          );
        }
        if (request.url.path.endsWith('/auth/me')) {
          return http.Response(
            jsonEncode({
              'id': 'vnd-99',
              'role': 'VENDOR',
              'phone': '+919876543210',
              'isOnboarded': true,
            }),
            200,
            headers: {'content-type': 'application/json'},
          );
        }
        return http.Response('{}', 200);
      });

      await http.runWithClient(() async {
        await expectLater(
          () => AuthService.instance.loginWithPassword(
            identifier: '+919876543210',
            password: 'secret',
          ),
          throwsA(
            isA<ApiException>().having((e) => e.statusCode, 'statusCode', 403),
          ),
        );
        expect(AuthService.instance.currentUser, isNull);
        expect(await ApiClient.instance.getToken(), isNull);
      }, () => client);
    });

    test('checkAuthSession rejects restored VENDOR session and clears tokens',
        () async {
      await ApiClient.instance.setTokens(
        accessToken: 'stale-vnd-tok',
        refreshToken: 'stale-vnd-ref',
      );
      final client = MockClient((request) async {
        if (request.url.path.endsWith('/auth/me')) {
          return http.Response(
            jsonEncode({
              'id': 'vnd-100',
              'role': 'USER',
              'phone': '+919876543211',
              'isOnboarded': true,
            }),
            200,
            headers: {'content-type': 'application/json'},
          );
        }
        return http.Response('{}', 200);
      });

      await http.runWithClient(() async {
        final ok = await AuthService.instance.checkAuthSession();
        expect(ok, isFalse);
        expect(AuthService.instance.currentUser, isNull);
        expect(await ApiClient.instance.getToken(), isNull);
      }, () => client);
    });
  });

  group('Driver App Separation UI Checks', () {
    testWidgets('SplashScreen identifies Driver Partner platform without Vendor copy',
        (tester) async {
      await tester.pumpWidget(
        MaterialApp(theme: AppTheme.lightTheme, home: const SplashScreen()),
      );
      expect(find.text('Driver Partner & Fleet Dispatch Platform'), findsOneWidget);
      expect(find.text('Instant Duty Dispatch'), findsOneWidget);
      expect(find.text('Corporate Bulk Booking'), findsNothing);
    });

    testWidgets('OnboardingPersonalScreen renders only Driver Basic Details form',
        (tester) async {
      final onboarding = OnboardingProvider()..setRole('DRIVER');
      await tester.pumpWidget(
        MultiProvider(
          providers: [
            ChangeNotifierProvider(create: (_) => AuthProvider()),
            ChangeNotifierProvider<OnboardingProvider>.value(value: onboarding),
            ChangeNotifierProvider(create: (_) => ThemeProvider()),
            Provider<AuthService>(create: (_) => AuthService.instance),
            Provider<DriverService>(create: (_) => DriverService.instance),
          ],
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const OnboardingPersonalScreen(),
          ),
        ),
      );
      expect(find.text('Basic Details'), findsOneWidget);
      expect(find.text('Emergency Contact'), findsOneWidget);
      expect(find.text('Organization Information'), findsNothing);
    });
  });
}
