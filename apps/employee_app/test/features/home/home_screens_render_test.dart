import 'dart:convert';
import 'package:adhocx_employee/features/home/home.dart';
import 'package:adhocx_employee/features/home/widgets/employee_home_header.dart';
import 'package:adhocx_employee/features/home/widgets/upcoming_trip_card.dart';
import 'package:adhocx_employee/features/schedule/shifts/shift_details_view.dart';
import 'package:adhocx_employee/models/employee_user.dart';
import 'package:adhocx_employee/repositories/employee_auth_repository.dart';
import 'package:adhocx_employee/repositories/http_employee_rider_repository.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/services/employee_api_client.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/shared/illustrations/trip_illustrations.dart';
import 'package:adhocx_employee/state/employee_auth_provider.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/state/employee_feature_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_theme.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _FakeAuthRepository implements EmployeeAuthRepository {
  @override
  Future<void> sendOtp(String mobileNumber) async {}
  @override
  Future<EmployeeUser?> getCurrentUser() async => null;
  @override
  Future<EmployeeUser> loginWithPassword({
    required String identifier,
    required String password,
  }) async =>
      throw UnimplementedError('loginWithPassword not stubbed');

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

final _screens = <String, Widget Function()>{
  'Home dashboard': () => const HomeScreenPlaceholder(),
  'Home upcoming pickup': () => const HomeUpcomingPickupScreen(),
  'Home upcoming drop': () => const HomeUpcomingDropScreen(),
  'Home no upcoming trip': () => const HomeNoUpcomingTripScreen(),
  'Upcoming trips': () => const UpcomingTripsScreen(),
};

EmployeeDataProvider _seededDataProvider({
  bool hasActiveTrip = true,
  List<Map<String, dynamic>> scheduledTrips = const [],
  Map<String, dynamic> trackingData = const {},
}) {
  SharedPreferences.setMockInitialValues({});
  final mockHttp = MockClient((req) async {
    final path = req.url.path;
    if (path.endsWith('/corporate/me')) {
      return http.Response(
        jsonEncode({
          'data': {
            'employeeId': 'emp-1',
            'employeeCode': 'EMP001',
            'fullName': 'Ananya Sharma',
            'tenant': {'name': 'Acme Corp'},
            'office': {'name': 'HITEC City Campus'},
          },
        }),
        200,
        headers: {'content-type': 'application/json'},
      );
    }
    if (path.endsWith('/corporate/me/trips/next')) {
      return http.Response(
        jsonEncode({
          'data': {
            'hasActiveTrip': hasActiveTrip,
            'stopId': 'stop-1',
            'routeId': 'route-1',
            'routeNumber': 'RT-101',
            'direction': 'LOGIN',
            'shiftDate': '2026-11-18',
            'shiftTime': '09:00',
            'plannedEta': '08:15',
            'stopStatus': 'ASSIGNED',
            'boardingOtp': '4829',
            'pickupLocation': {'addressText': 'Madhapur Main Rd'},
            'officeDestination': {'name': 'HITEC City Campus'},
            'driver': {'name': 'Arjun Reddy', 'rating': 4.9},
            'vehicle': {
              'registrationNumber': 'TS09UB7845',
              'model': 'Toyota Innova',
            },
          },
        }),
        200,
        headers: {'content-type': 'application/json'},
      );
    }
    if (path.endsWith('/tracking')) {
      return http.Response(
        jsonEncode({'data': trackingData}),
        200,
        headers: {'content-type': 'application/json'},
      );
    }
    if (path.endsWith('/corporate/me/schedule')) {
      return http.Response(
        jsonEncode({
          'data': {'schedule': scheduledTrips},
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

Widget _app(
  Widget home, {
  bool dark = false,
  EmployeeDataProvider? dataProvider,
}) =>
    MultiProvider(
      providers: [
        ChangeNotifierProvider(
          create: (_) =>
              EmployeeAuthProvider(repository: _FakeAuthRepository()),
        ),
        ChangeNotifierProvider(
          create: (_) => EmployeeFeatureProvider(),
        ),
        if (dataProvider != null)
          ChangeNotifierProvider<EmployeeDataProvider>.value(
            value: dataProvider,
          ),
      ],
      child: MaterialApp(
        theme: AppTheme.lightTheme,
        darkTheme: AppTheme.darkTheme,
        themeMode: dark ? ThemeMode.dark : ThemeMode.light,
        home: home,
      ),
    );

void _expectClipboardIllustration(WidgetTester tester) {
  final image = tester.widget<Image>(
    find.descendant(
      of: find.byType(EmptyScheduleIllustration),
      matching: find.byType(Image),
    ),
  );
  expect(image.image, isA<AssetImage>());
  expect(
    (image.image as AssetImage).assetName,
    'assets/images/empty_schedule_3d_clipboard.png',
  );
}

void _expectNoTripsTodayIllustration(WidgetTester tester) {
  final image = tester.widget<Image>(
    find.descendant(
      of: find.byType(NoTripsTodayIllustration),
      matching: find.byType(Image),
    ),
  );
  expect(image.image, isA<AssetImage>());
  expect(
    (image.image as AssetImage).assetName,
    'assets/images/no_trips_today_3d.png',
  );
}

Widget _tripDetailsScreen() => const ShiftDetailsView(
      sectionKey: 'login',
      badge: Text('Login shift'),
      accent: AppColors.primary,
    );

void main() {
  for (final dark in [false, true]) {
    final mode = dark ? 'dark' : 'light';
    _screens.forEach((name, build) {
      testWidgets('$name renders on a 360x640 phone in $mode mode',
          (tester) async {
        tester.view.physicalSize = const Size(360, 640);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.reset);

        await tester.pumpWidget(_app(build(), dark: dark));
        await tester.pumpAndSettle();

        expect(tester.takeException(), isNull);
        final scaffold = tester.widget<Scaffold>(find.byType(Scaffold).first);
        expect(
          scaffold.backgroundColor,
          dark ? AppColors.bgDark : AppColors.employeeBackground,
        );
        // The schedule list is intentionally outside the home/profile tabs.
        expect(
          find.byType(EmployeeSosButton).evaluate().isNotEmpty ||
              find.text('SOS').evaluate().isNotEmpty,
          name != 'Upcoming trips',
        );
        expect(
          find.byType(EmployeeBottomNavBar),
          name == 'Upcoming trips' ? findsNothing : findsOneWidget,
        );
      });
    });
  }

  testWidgets('home trip labels fit at a narrow mobile width', (tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    final dataProvider = _seededDataProvider();
    await tester.pumpWidget(
      _app(const HomeUpcomingPickupScreen(), dataProvider: dataProvider),
    );
    await tester.pumpAndSettle();

    expect(tester.takeException(), isNull);
    for (final label in ['Login', 'TS09UB7845']) {
      final text =
          label == 'TS09UB7845' ? find.textContaining(label) : find.text(label);
      expect(text, findsOneWidget);
      expect(
        tester.renderObject<RenderParagraph>(text).didExceedMaxLines,
        isFalse,
        reason: '$label should remain readable on a narrow phone',
      );
    }
    expect(find.text('Message'), findsNothing);
    expect(find.byIcon(Icons.call_rounded), findsOneWidget);
    expect(find.byTooltip('More trip actions'), findsNothing);
  });

  testWidgets('active trip title keeps contrast in dark mode', (tester) async {
    tester.view.physicalSize = const Size(360, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      _app(
        const HomeUpcomingPickupScreen(),
        dark: true,
        dataProvider: _seededDataProvider(),
      ),
    );
    await tester.pumpAndSettle();

    final title = tester.widget<Text>(find.text('Login trip'));
    expect(title.style?.color, AppColors.darkBrandAccent);
  });

  testWidgets('active trip card opens the existing shift details route',
      (tester) async {
    tester.view.physicalSize = const Size(360, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    final router = GoRouter(
      initialLocation: AppRoutes.homeUpcomingPickup,
      routes: [
        GoRoute(
          path: AppRoutes.homeUpcomingPickup,
          builder: (_, __) => const HomeUpcomingPickupScreen(),
        ),
        GoRoute(
          path: AppRoutes.shiftDetailsLogin,
          builder: (_, __) => _tripDetailsScreen(),
        ),
      ],
    );
    addTearDown(router.dispose);

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider(
            create: (_) =>
                EmployeeAuthProvider(repository: _FakeAuthRepository()),
          ),
          ChangeNotifierProvider(create: (_) => EmployeeFeatureProvider()),
          ChangeNotifierProvider<EmployeeDataProvider>.value(
            value: _seededDataProvider(),
          ),
        ],
        child: MaterialApp.router(
          theme: AppTheme.lightTheme,
          routerConfig: router,
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Login trip'));
    await tester.pumpAndSettle();

    expect(find.text('Trip Details'), findsOneWidget);
    expect(find.byTooltip('Back'), findsOneWidget);
    await tester.tap(find.byTooltip('Back'));
    await tester.pumpAndSettle();
    expect(find.byType(HomeUpcomingPickupScreen), findsOneWidget);
  });

  testWidgets('live wait countdown uses only confirmed backend arrival data',
      (tester) async {
    tester.view.physicalSize = const Size(360, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      _app(
        HomeUpcomingPickupScreen(key: UniqueKey()),
        dataProvider: _seededDataProvider(
          trackingData: {
            'stopId': 'stop-1',
            'stopStatus': 'ARRIVED',
            'dwellRemainingSeconds': 180,
          },
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Waiting Time: 03:00'), findsOneWidget);

    await tester.pumpWidget(
      _app(
        HomeUpcomingPickupScreen(key: UniqueKey()),
        dataProvider: _seededDataProvider(
          trackingData: {
            'stopId': 'stop-1',
            'stopStatus': 'PENDING',
            'dwellRemainingSeconds': 180,
          },
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.textContaining('Waiting Time:'), findsNothing);

    await tester.pumpWidget(
      _app(
        HomeUpcomingPickupScreen(key: UniqueKey()),
        dataProvider: _seededDataProvider(
          trackingData: {
            'stopId': 'stop-1',
            'stopStatus': 'ARRIVED',
            'dwellRemainingSeconds': 0,
          },
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Wait expired: 00:00'), findsOneWidget);
  });

  testWidgets('tapping the assigned driver opens real driver details',
      (tester) async {
    tester.view.physicalSize = const Size(360, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      _app(
        const HomeUpcomingPickupScreen(),
        dataProvider: _seededDataProvider(),
      ),
    );
    await tester.pumpAndSettle();

    final driverName = find.text('Arjun Reddy').first;
    await tester.ensureVisible(driverName);
    await tester.pumpAndSettle();
    await tester.tap(driverName);
    await tester.pumpAndSettle();

    expect(find.byType(AlertDialog), findsOneWidget);
    expect(find.text('Driver details'), findsOneWidget);
    expect(find.text('Profile photo not available'), findsOneWidget);
    expect(find.text('Toyota Innova'), findsOneWidget);
    expect(find.text('TS09UB7845'), findsOneWidget);
  });

  testWidgets('active trip title keeps contrast in dark mode', (tester) async {
    tester.view.physicalSize = const Size(360, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      _app(
        const HomeUpcomingPickupScreen(),
        dark: true,
        dataProvider: _seededDataProvider(),
      ),
    );
    await tester.pumpAndSettle();

    final title = tester.widget<Text>(find.text('Login trip'));
    expect(title.style?.color, AppColors.darkBrandAccent);
  });

  testWidgets('View all opens the upcoming trips screen', (tester) async {
    tester.view.physicalSize = const Size(360, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    final router = GoRouter(
      initialLocation: AppRoutes.homeUpcomingPickup,
      routes: [
        GoRoute(
          path: AppRoutes.homeUpcomingPickup,
          builder: (_, __) => const HomeUpcomingPickupScreen(),
        ),
        GoRoute(
          path: AppRoutes.upcomingTrips,
          builder: (_, __) => const UpcomingTripsScreen(),
        ),
        GoRoute(
          path: AppRoutes.shiftDetailsLogin,
          builder: (_, __) => _tripDetailsScreen(),
        ),
      ],
    );
    addTearDown(router.dispose);

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider(
            create: (_) =>
                EmployeeAuthProvider(repository: _FakeAuthRepository()),
          ),
          ChangeNotifierProvider(
            create: (_) => EmployeeFeatureProvider(),
          ),
          ChangeNotifierProvider<EmployeeDataProvider>.value(
            value: _seededDataProvider(),
          ),
        ],
        child: MaterialApp.router(
          theme: AppTheme.lightTheme,
          routerConfig: router,
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.drag(find.byType(ListView).first, const Offset(0, -600));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('View all'));
    await tester.tap(find.text('View all'));
    await tester.pumpAndSettle();

    expect(find.text('Upcoming trips'), findsNothing);
    expect(find.text('Upcoming Trips'), findsOneWidget);
    expect(find.text('No upcoming trips'), findsOneWidget);
    expect(find.byType(EmptyScheduleIllustration), findsOneWidget);
    final illustration = tester.widget<EmptyScheduleIllustration>(
      find.byType(EmptyScheduleIllustration),
    );
    expect(illustration.width, 44);
    expect(illustration.height, 44);
    _expectClipboardIllustration(tester);
    expect(find.byType(EmployeeBottomNavBar), findsNothing);
    expect(find.byType(EmployeeBackButton), findsOneWidget);
    expect(find.byIcon(Icons.chevron_right_rounded), findsOneWidget);

    await tester.tap(find.textContaining('Live trip: Login'));
    await tester.pumpAndSettle();
    expect(find.text('Trip Details'), findsOneWidget);
    await tester.tap(find.byTooltip('Back'));
    await tester.pumpAndSettle();
    expect(find.text('Upcoming Trips'), findsOneWidget);
    await tester.tap(find.byTooltip('Back'));
    await tester.pumpAndSettle();
    expect(find.byType(HomeUpcomingPickupScreen), findsOneWidget);
  });

  testWidgets('no-show badge shows only positive counts', (tester) async {
    Future<void> pumpHeader(int count) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          home: Scaffold(
            body: EmployeeHomeHeader(
              title: 'Home',
              noShowCount: count,
              onNoShows: () {},
              onNotifications: null,
              onSos: null,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
    }

    await pumpHeader(0);
    expect(find.byIcon(Icons.warning_amber_rounded), findsOneWidget);
    expect(find.text('0'), findsNothing);

    await pumpHeader(2);
    expect(find.text('2'), findsOneWidget);
    expect(find.textContaining('/'), findsNothing);
  });

  for (final dark in [false, true]) {
    testWidgets(
      'driver contact card uses a theme-aware call icon in '
      '${dark ? 'dark' : 'light'} mode',
      (tester) async {
        tester.view.physicalSize = const Size(390, 844);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.reset);

        await tester.pumpWidget(
          _app(
            const HomeUpcomingPickupScreen(),
            dataProvider: _seededDataProvider(),
            dark: dark,
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('Message'), findsNothing);
        expect(find.text('Call'), findsNothing);
        expect(find.byTooltip('Call driver'), findsOneWidget);
        final callButton = tester.widget<IconButton>(
          find.ancestor(
            of: find.byIcon(Icons.call_rounded),
            matching: find.byType(IconButton),
          ),
        );
        expect((callButton.icon as Icon).icon, Icons.call_rounded);
        expect(
          callButton.style?.backgroundColor?.resolve({}),
          dark ? AppColors.darkSuccessContainer : AppColors.successContainer,
        );
      },
    );
  }

  testWidgets('home shows the 3D empty state when no trips are scheduled today',
      (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    final tomorrow = DateTime.now().add(const Duration(days: 1));
    final tomorrowDate =
        DateTime(tomorrow.year, tomorrow.month, tomorrow.day).toIso8601String();

    await tester.pumpWidget(
      _app(
        const HomeUpcomingPickupScreen(),
        dataProvider: _seededDataProvider(
          hasActiveTrip: false,
          scheduledTrips: [
            {
              'date': tomorrowDate,
              'status': 'SCHEDULED',
              'pickupTime': '07:00',
              'direction': 'LOGIN',
              'pickupAddress': 'Indiranagar Metro Gate B',
              'officeAddress': 'AdhocX Tech Park, Tower A',
            },
          ],
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('No trips scheduled today'), findsOneWidget);
    expect(
      find.textContaining(
        'You have no company-assigned pickups or drops for ',
      ),
      findsOneWidget,
    );
    expect(find.byType(NoTripsTodayIllustration), findsOneWidget);
    final illustration = tester.widget<NoTripsTodayIllustration>(
      find.byType(NoTripsTodayIllustration),
    );
    expect(illustration.width, 180);
    expect(illustration.height, 170);
    _expectNoTripsTodayIllustration(tester);
    expect(find.text('Upcoming trips'), findsOneWidget);
    expect(find.byType(UpcomingTripCard), findsOneWidget);
  });

  testWidgets('live trip banner opens shift details', (tester) async {
    tester.view.physicalSize = const Size(360, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    final router = GoRouter(
      initialLocation: AppRoutes.upcomingTrips,
      routes: [
        GoRoute(
          path: AppRoutes.homeUpcomingPickup,
          builder: (_, __) => const HomeUpcomingPickupScreen(),
        ),
        GoRoute(
          path: AppRoutes.upcomingTrips,
          builder: (_, __) => const UpcomingTripsScreen(),
        ),
        GoRoute(
          path: AppRoutes.shiftDetailsLogin,
          builder: (_, __) => _tripDetailsScreen(),
        ),
      ],
    );
    addTearDown(router.dispose);

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider(
            create: (_) =>
                EmployeeAuthProvider(repository: _FakeAuthRepository()),
          ),
          ChangeNotifierProvider(create: (_) => EmployeeFeatureProvider()),
          ChangeNotifierProvider<EmployeeDataProvider>.value(
            value: _seededDataProvider(),
          ),
        ],
        child: MaterialApp.router(
          theme: AppTheme.lightTheme,
          routerConfig: router,
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byIcon(Icons.warning_amber_rounded), findsNothing);
    expect(find.byIcon(Icons.notifications_outlined), findsNothing);
    expect(find.text('SOS'), findsNothing);
    expect(find.byIcon(Icons.chevron_right_rounded), findsOneWidget);
    expect(find.text('Upcoming trips'), findsNothing);
    await tester.tap(find.textContaining('Live trip: Login'));
    await tester.pumpAndSettle();

    expect(find.text('Trip Details'), findsOneWidget);
    expect(find.byTooltip('Back'), findsOneWidget);
  });

  testWidgets('home map expand opens the full-screen live map route',
      (tester) async {
    tester.view.physicalSize = const Size(360, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    final router = GoRouter(
      initialLocation: AppRoutes.homeUpcomingPickup,
      routes: [
        GoRoute(
          path: AppRoutes.homeUpcomingPickup,
          builder: (_, __) => const HomeUpcomingPickupScreen(),
        ),
        GoRoute(
          path: AppRoutes.tripLiveMapFull,
          builder: (_, __) => const Scaffold(body: Text('FULL LIVE MAP')),
        ),
      ],
    );
    addTearDown(router.dispose);

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider(
            create: (_) =>
                EmployeeAuthProvider(repository: _FakeAuthRepository()),
          ),
          ChangeNotifierProvider(create: (_) => EmployeeFeatureProvider()),
          ChangeNotifierProvider<EmployeeDataProvider>.value(
            value: _seededDataProvider(),
          ),
        ],
        child: MaterialApp.router(
          theme: AppTheme.lightTheme,
          routerConfig: router,
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Open live tracking'));
    await tester.pumpAndSettle();

    expect(find.text('FULL LIVE MAP'), findsOneWidget);
  });

  testWidgets('bottom nav home and profile tabs navigate', (tester) async {
    Widget page(String label) => Scaffold(body: Text(label));
    final router = GoRouter(
      initialLocation: '/start',
      routes: [
        GoRoute(
          path: '/start',
          builder: (_, __) => const Scaffold(
            bottomNavigationBar: EmployeeBottomNavBar(currentIndex: 0),
          ),
        ),
        GoRoute(
            path: AppRoutes.homeUpcomingPickup,
            builder: (_, __) => page('HOME')),
        GoRoute(
            path: AppRoutes.profileOverview,
            builder: (_, __) => page('PROFILE')),
      ],
    );
    await tester.pumpWidget(MaterialApp.router(routerConfig: router));

    await tester.tap(find.byIcon(Icons.person_outline));
    await tester.pumpAndSettle();
    expect(find.text('PROFILE'), findsOneWidget);
  });

  testWidgets('upcoming trip cards have no trailing arrows', (tester) async {
    tester.view.physicalSize = const Size(360, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      _app(
        const UpcomingTripCard(
          trip: {
            'direction': 'LOGIN',
            'shiftTime': '06:30 PM',
            'pickupAddress': 'Indiranagar Metro Gate B',
            'officeAddress': 'AdhocX Tech Park',
          },
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Login'), findsOneWidget);
    expect(find.byIcon(Icons.chevron_right_rounded), findsNothing);
  });
}
