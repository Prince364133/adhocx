import 'dart:convert';

import 'package:adhocx_vendor/core/networking/api_client.dart';
import 'package:adhocx_vendor/presentation/01_splash_screen/splash_screen.dart';
import 'package:adhocx_vendor/presentation/11_onboarding_personal_screen/onboarding_personal_screen.dart';
import 'package:adhocx_vendor/routes/app_routes.dart';
import 'package:adhocx_vendor/services/auth_provider.dart';
import 'package:adhocx_vendor/services/auth_service.dart';
import 'package:adhocx_vendor/services/onboarding_provider.dart';
import 'package:adhocx_vendor/services/user_service.dart';
import 'package:adhocx_vendor/shared/theme/theme_provider.dart';
import 'package:adhocx_vendor/theme/app_theme.dart';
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

  group('Vendor App Separation Route & Session Guards', () {
    test('rejects DRIVER and FLEET_DRIVER accounts back to sign-in', () {
      final driver = UserModel(
        id: 'drv-1',
        role: 'DRIVER',
        hasPassword: true,
        isOnboarded: true,
        driverProfile: {'verificationStatus': 'VERIFIED'},
      );
      final fleetDriver = UserModel(
        id: 'drv-2',
        role: 'FLEET_DRIVER',
        hasPassword: true,
        isOnboarded: true,
        driverProfile: {'verificationStatus': 'VERIFIED'},
      );

      expect(
        AppRoutes.resolveRedirect(driver, AppRoutes.userHomeScreen),
        AppRoutes.signInScreen,
      );
      expect(
        AppRoutes.resolveRedirect(fleetDriver, AppRoutes.splashScreen),
        AppRoutes.signInScreen,
      );
    });

    test('routes verified VENDOR and USER accounts to userHomeScreen', () {
      final vendor = UserModel(
        id: 'vnd-1',
        role: 'VENDOR',
        hasPassword: true,
        isOnboarded: true,
        vendorProfile: {'verificationStatus': 'VERIFIED'},
      );

      expect(
        AppRoutes.resolveRedirect(vendor, AppRoutes.splashScreen),
        AppRoutes.userHomeScreen,
      );
      expect(
        AppRoutes.resolveRedirect(vendor, AppRoutes.userHomeScreen),
        isNull,
      );
      expect(
        AppRoutes.resolveRedirect(vendor, '/vendor/requirements'),
        '/user/requirements',
      );
    });

    test('loginWithPassword rejects DRIVER accounts with 403 and clears session',
        () async {
      final client = MockClient((request) async {
        if (request.url.path.endsWith('/auth/login')) {
          return http.Response(
            jsonEncode({
              'accessToken': 'drv-tok',
              'refreshToken': 'drv-ref',
              'user': {
                'id': 'drv-99',
                'role': 'DRIVER',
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
              'id': 'drv-99',
              'role': 'DRIVER',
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

    test('checkAuthSession rejects restored DRIVER session and clears tokens',
        () async {
      await ApiClient.instance.setTokens(
        accessToken: 'stale-drv-tok',
        refreshToken: 'stale-drv-ref',
      );
      final client = MockClient((request) async {
        if (request.url.path.endsWith('/auth/me')) {
          return http.Response(
            jsonEncode({
              'id': 'drv-100',
              'role': 'FLEET_DRIVER',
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

    test('UserService.getVehicleCategories fetches categories without DriverService',
        () async {
      final client = MockClient((request) async {
        if (request.url.path.endsWith('/pricing/tiers')) {
          return http.Response(
            jsonEncode([
              {
                'vehicleType': 'SEDAN',
                'categoryLabel': 'Prime Sedan',
                'seatingCapacity': '4 Seats',
              },
            ]),
            200,
            headers: {'content-type': 'application/json'},
          );
        }
        return http.Response('[]', 200);
      });

      await http.runWithClient(() async {
        final categories =
            await UserService.instance.getVehicleCategories(forceRefresh: true);
        expect(categories, hasLength(1));
        expect(categories.first['vehicleType'], 'SEDAN');
      }, () => client);
    });
  });

  group('Vendor App Separation UI Checks', () {
    testWidgets('SplashScreen identifies AdhocX Vendor', (tester) async {
      await tester.pumpWidget(
        MaterialApp(theme: AppTheme.lightTheme, home: const SplashScreen()),
      );
      expect(find.textContaining('AdhocX Vendor'), findsOneWidget);
      expect(find.text('Corporate Bulk Booking'), findsOneWidget);
    });

    testWidgets(
        'OnboardingPersonalScreen renders only Vendor organization form',
        (tester) async {
      final onboarding = OnboardingProvider()..setRole('VENDOR');
      await tester.pumpWidget(
        MultiProvider(
          providers: [
            ChangeNotifierProvider(create: (_) => AuthProvider()),
            ChangeNotifierProvider<OnboardingProvider>.value(value: onboarding),
            ChangeNotifierProvider(create: (_) => ThemeProvider()),
            Provider<AuthService>(create: (_) => AuthService.instance),
          ],
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const OnboardingPersonalScreen(),
          ),
        ),
      );
      expect(find.text('Organization Information'), findsOneWidget);
      expect(find.text('Company & Organization Details'), findsOneWidget);
      expect(find.text('Basic Details'), findsNothing);
    });
  });
}
