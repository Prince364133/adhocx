import 'dart:convert';
import 'package:adhocx_employee/features/boarding/boarding.dart';
import 'package:adhocx_employee/repositories/http_employee_rider_repository.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/services/employee_api_client.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_theme.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

final _screens = <String, Widget Function()>{
  'Verify options': () => const BoardingVerifyOptionsScreen(),
  'OTP input': () => const BoardingOtpInputScreen(),
  'Scan QR': () => const ScanBoardingQrScreen(),
  'Verifying': () => const VerifyingBoardingScreen(),
  'Boarding successful': () => const BoardingSuccessfulScreen(),
  'Wrong OTP': () => const WrongOtpScreen(),
  'Boarding issue': () => const BoardingIssueScreen(),
  'Trip in progress en route': () => const TripInProgressEnRouteScreen(),
  'Drop reached': () => const DropReachedScreen(),
  'Trip completed summary': () => const TripCompletedSummaryScreen(),
  'Safe reach': () => const SafeReachConfirmationScreen(),
  'Post-trip feedback': () => const PostTripFeedbackScreen(),
};

EmployeeDataProvider _seededBoardingProvider({
  String? boardingOtp = '4829',
  String stopStatus = 'ARRIVED',
}) {
  SharedPreferences.setMockInitialValues({});
  final mockHttp = MockClient((req) async {
    final path = req.url.path;
    if (path.endsWith('/corporate/me/trips/next')) {
      return http.Response(
        jsonEncode({
          'data': {
            'hasActiveTrip': true,
            'stopId': 'stop-1',
            'routeId': 'route-1',
            'stopStatus': stopStatus,
            if (boardingOtp != null) 'boardingOtp': boardingOtp,
          },
        }),
        200,
        headers: {'content-type': 'application/json'},
      );
    }
    if (path.contains('/tracking')) {
      return http.Response(
        jsonEncode({
          'data': {
            'stopId': 'stop-1',
            'routeId': 'route-1',
            'stopStatus': stopStatus,
            if (boardingOtp != null) 'boardingOtp': boardingOtp,
            'dwellRemainingSeconds': 180,
          },
        }),
        200,
        headers: {'content-type': 'application/json'},
      );
    }
    return http.Response(
      jsonEncode({'data': []}),
      200,
      headers: {'content-type': 'application/json'},
    );
  });
  return EmployeeDataProvider(
    repository: HttpEmployeeRiderRepository(
      client: EmployeeApiClient(httpClient: mockHttp),
    ),
  );
}

GoRouter _router(Widget screen) {
  Widget landed(String route) => Scaffold(body: Text('LANDED $route'));
  return GoRouter(
    initialLocation: '/screen',
    routes: [
      GoRoute(path: '/screen', builder: (_, __) => screen),
      for (final route in [
        AppRoutes.verifyingBoarding,
        AppRoutes.wrongOtp,
        AppRoutes.boardingSuccessful,
      ])
        GoRoute(path: route, builder: (_, __) => landed(route)),
    ],
  );
}

Future<void> _pump(
  WidgetTester tester,
  Widget screen, {
  bool dark = false,
  EmployeeDataProvider? dataProvider,
}) async {
  tester.view.physicalSize = const Size(360, 640);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final app = MaterialApp.router(
    theme: AppTheme.lightTheme,
    darkTheme: AppTheme.darkTheme,
    themeMode: dark ? ThemeMode.dark : ThemeMode.light,
    routerConfig: _router(screen),
  );
  await tester.pumpWidget(
    dataProvider != null
        ? ChangeNotifierProvider<EmployeeDataProvider>.value(
            value: dataProvider,
            child: app,
          )
        : app,
  );
  // Spinners animate forever, so step time instead of pumpAndSettle.
  for (var i = 0; i < 8; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
}

void main() {
  for (final dark in [false, true]) {
    final mode = dark ? 'dark' : 'light';
    _screens.forEach((name, build) {
      testWidgets('$name renders on a 360x640 phone in $mode mode',
          (tester) async {
        await _pump(tester, build(), dark: dark);

        expect(tester.takeException(), isNull);
        final scaffold = tester.widget<Scaffold>(find.byType(Scaffold).first);
        // QR scanner is a camera surface: black in both modes.
        final expected = name == 'Scan QR'
            ? AppColors.bgDark
            : (dark ? AppColors.bgDark : AppColors.employeeBackground);
        expect(scaffold.backgroundColor, expected);

        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump(const Duration(seconds: 2)); // drain timers
      });
    });
  }

  testWidgets(
      'boarding OTP screen displays the backend-issued OTP for the driver',
      (tester) async {
    final provider = _seededBoardingProvider(boardingOtp: '4829');
    await _pump(tester, const BoardingOtpInputScreen(), dataProvider: provider);
    for (var i = 0; i < 5; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    expect(find.text('4829'), findsOneWidget);
    expect(find.text('Your Boarding OTP'), findsOneWidget);
  });

  testWidgets('boarding OTP screen performs no local OTP comparison',
      (tester) async {
    final provider = _seededBoardingProvider(boardingOtp: '4829');
    await _pump(tester, const BoardingOtpInputScreen(), dataProvider: provider);
    for (var i = 0; i < 5; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    // No OTP input field exists: the employee cannot submit a code at all.
    expect(find.byType(TextField), findsNothing);
    // The only action navigates to the backend-status polling screen.
    await tester.tap(find.text('Check Boarding Status'));
    for (var i = 0; i < 5; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    expect(find.text('LANDED ${AppRoutes.verifyingBoarding}'), findsOneWidget);
    expect(find.text('LANDED ${AppRoutes.wrongOtp}'), findsNothing);
    expect(find.text('LANDED ${AppRoutes.boardingSuccessful}'), findsNothing);
  });

  testWidgets(
      'missing boarding OTP shows unavailable state but still allows status check',
      (tester) async {
    final provider = _seededBoardingProvider(boardingOtp: null);
    await _pump(tester, const BoardingOtpInputScreen(), dataProvider: provider);
    for (var i = 0; i < 5; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    expect(find.textContaining('No active boarding OTP'), findsOneWidget);
    await tester.tap(find.text('Check Boarding Status'));
    for (var i = 0; i < 5; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    expect(find.text('LANDED ${AppRoutes.verifyingBoarding}'), findsOneWidget);
  });

  testWidgets('VerifyingBoardingScreen navigates on BOARDED tracking status',
      (tester) async {
    final provider = _seededBoardingProvider(stopStatus: 'BOARDED');
    await _pump(tester, const VerifyingBoardingScreen(),
        dataProvider: provider);
    expect(find.text('LANDED ${AppRoutes.boardingSuccessful}'), findsOneWidget);
  });

  testWidgets('feedback character counter updates while typing',
      (tester) async {
    await _pump(tester, const PostTripFeedbackScreen());
    expect(find.text('0/200'), findsOneWidget);
    await tester.enterText(find.byType(TextField), 'Great ride');
    await tester.pump();
    expect(find.text('10/200'), findsOneWidget);
  });
}
