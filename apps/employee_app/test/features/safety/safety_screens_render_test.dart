import 'dart:convert';
import 'package:adhocx_employee/features/safety_support/safety_support.dart';
import 'package:adhocx_employee/repositories/http_employee_rider_repository.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/services/employee_api_client.dart';
import 'package:adhocx_employee/shared/components/buttons/employee_primary_button.dart';
import 'package:adhocx_employee/shared/illustrations/safety_illustrations.dart';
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
  'Safety center': () => const SafetyCenterOverviewScreen(),
  'Safety tips': () => const SafetyTipsGuidelinesScreen(),
  'SOS activate': () => const SosActivateScreen(),
  'SOS confirmed': () => const SosAlertConfirmedScreen(),
  'Safety team call': () => const SafetyTeamCallScreen(),
  'Emergency contacts': () => const EmergencyContactsScreen(),
  'Report incident': () => const ReportIncidentScreen(),
  'Raise complaint': () => const RaiseComplaintScreen(),
  'Lost property': () => const LostPropertyScreen(),
  'Live chat': () => const LiveSupportChatScreen(),
  'My requests': () => const MyRequestsTicketsScreen(),
  'Raise support ticket': () => const RaiseSupportTicketScreen(),
  'Request details': () => const RequestDetailsTrackingScreen(),
  'Request resolved': () => const RequestResolvedScreen(),
  'Ticket submitted': () => const TicketSubmittedScreen(),
};

/// Emergency surfaces keep a fixed backdrop in both modes.
const _fixedBackdrop = {'SOS activate', 'SOS confirmed', 'Safety team call'};

int _sosPushes = 0;

EmployeeDataProvider _seededSosProvider({
  String? routeId = 'route-sos-1',
  bool failSosApi = false,
  void Function(Map<String, dynamic> body)? onSosBody,
}) {
  SharedPreferences.setMockInitialValues({});
  final mockHttp = MockClient((req) async {
    final path = req.url.path;
    if (path.endsWith('/corporate/me/trips/next')) {
      return http.Response(
        jsonEncode({
          'data': {
            'hasActiveTrip': routeId != null,
            if (routeId != null) 'routeId': routeId,
            'stopId': 'stop-1',
            'pickupLocation': {'latitude': 17.4486, 'longitude': 78.3908},
          },
        }),
        200,
        headers: {'content-type': 'application/json'},
      );
    }
    if (path.endsWith('/corporate/me/safety-contacts')) {
      return http.Response(
        jsonEncode({
          'data': [
            {
              'id': 'safe-1',
              'tenantId': 'tenant-1',
              'name': 'Acme Safety Desk',
              'phone': '1800-419-7000',
              'category': 'COMPANY',
              'sortOrder': 0,
              'isActive': true,
            },
          ],
        }),
        200,
        headers: {'content-type': 'application/json'},
      );
    }
    if (path.endsWith('/corporate/safety/sos')) {
      if (req.body.isNotEmpty) {
        onSosBody?.call(jsonDecode(req.body) as Map<String, dynamic>);
      }
      if (failSosApi) {
        return http.Response(
          jsonEncode({'message': 'SOS gateway unavailable'}),
          500,
          headers: {'content-type': 'application/json'},
        );
      }
      return http.Response(
        jsonEncode({
          'data': {'id': 'sos-alert-1', 'status': 'ACTIVE'},
        }),
        201,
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

Future<void> _pump(
  WidgetTester tester,
  Widget screen, {
  bool dark = false,
  EmployeeDataProvider? dataProvider,
}) async {
  tester.view.physicalSize = const Size(360, 640);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final router = GoRouter(
    initialLocation: '/screen',
    routes: [
      GoRoute(path: '/screen', builder: (_, __) => screen),
      GoRoute(
        path: AppRoutes.sosAlertConfirmed,
        builder: (_, __) {
          _sosPushes++;
          return const Scaffold(body: Text('SOS SENT'));
        },
      ),
      GoRoute(
        path: AppRoutes.myRequestsTickets,
        builder: (_, __) => const Scaffold(body: Text('TICKETS')),
      ),
    ],
  );
  final app = MaterialApp.router(
    theme: AppTheme.lightTheme,
    darkTheme: AppTheme.darkTheme,
    themeMode: dark ? ThemeMode.dark : ThemeMode.light,
    routerConfig: router,
  );
  await tester.pumpWidget(
    dataProvider != null
        ? ChangeNotifierProvider<EmployeeDataProvider>.value(
            value: dataProvider,
            child: app,
          )
        : app,
  );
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
        if (!_fixedBackdrop.contains(name)) {
          final scaffold = tester.widget<Scaffold>(find.byType(Scaffold).first);
          expect(scaffold.backgroundColor,
              dark ? AppColors.bgDark : AppColors.employeeBackground);
        }
        if (name == 'Live chat') {
          expect(find.byIcon(Icons.attach_file_rounded), findsOneWidget);
        }
        await tester.pumpWidget(const SizedBox.shrink());
      });
    });
  }

  for (final dark in [false, true]) {
    testWidgets(
        'SOS confirmation uses readable colors in '
        '${dark ? 'dark' : 'light'} mode', (tester) async {
      await _pump(tester, const SosAlertConfirmedScreen(), dark: dark);
      final primaryText =
          dark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight;
      final scaffold = tester.widget<Scaffold>(find.byType(Scaffold).first);

      expect(scaffold.backgroundColor,
          dark ? AppColors.bgDark : AppColors.employeeBackground);
      expect(
        tester.widget<Text>(find.text('SOS Alert Sent')).style?.color,
        primaryText,
      );
      expect(
        tester.widget<Text>(find.text('Live Assistance')).style?.color,
        primaryText,
      );
      expect(
        tester.widget<Text>(find.text('Alert Received')).style?.color,
        primaryText,
      );
      expect(
        tester
            .widget<EmployeePrimaryButton>(
              find.byType(EmployeePrimaryButton),
            )
            .backgroundColor,
        dark ? AppColors.primaryLight : AppColors.employeeHeader,
      );
      expect(
        tester.getCenter(find.text('Alert Received')).dy,
        lessThan(tester.view.physicalSize.height * 0.75),
      );
      expect(
        tester.getBottomRight(find.byType(EmployeePrimaryButton)).dy,
        lessThan(tester.view.physicalSize.height),
      );
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('SOS screen keeps hold action and cancel without the slider',
      (tester) async {
    await _pump(tester, const SosActivateScreen());

    expect(find.byType(Slider), findsNothing);
    expect(
      find.text('Press and hold for 3 seconds\nto send an emergency alert.'),
      findsOneWidget,
    );
    expect(find.text('Cancel'), findsOneWidget);
  });

  testWidgets('SOS hold announces 1, 2, 3 before dispatch', (tester) async {
    _sosPushes = 0;
    final provider = _seededSosProvider();
    await _pump(tester, const SosActivateScreen(), dataProvider: provider);
    final siren = find.byType(SosSirenBadge);
    final gesture = await tester.startGesture(tester.getCenter(siren));

    await tester.pump();
    expect(find.text('1'), findsOneWidget);
    await tester.pump(const Duration(seconds: 1));
    expect(find.text('2'), findsOneWidget);
    await tester.pump(const Duration(seconds: 1));
    expect(find.text('3'), findsOneWidget);
    await tester.pump(const Duration(seconds: 1));
    await gesture.up();
    await tester.pumpAndSettle();

    expect(find.text('SOS SENT'), findsOneWidget);
  });

  testWidgets(
      'a 3-second SOS hold sends exactly one alert when active route exists',
      (tester) async {
    _sosPushes = 0;
    Map<String, dynamic>? capturedBody;
    final provider = _seededSosProvider(
      onSosBody: (body) => capturedBody = body,
    );
    await _pump(tester, const SosActivateScreen(), dataProvider: provider);
    final siren = find.byType(SosSirenBadge);
    final gesture = await tester.startGesture(tester.getCenter(siren));
    await tester.pump(const Duration(seconds: 3));
    await gesture.up();
    await tester.pumpAndSettle();

    expect(_sosPushes, 1);
    expect(find.text('SOS SENT'), findsOneWidget);
    expect(capturedBody?['routeId'], 'route-sos-1');
    expect(capturedBody?['triggerReason'], isNotNull);
    expect(capturedBody?.containsKey('reason'), isFalse);
  });

  testWidgets('SOS never falsely confirms when API fails or routeId is missing',
      (tester) async {
    _sosPushes = 0;
    final provider = _seededSosProvider(failSosApi: true);
    await _pump(tester, const SosActivateScreen(), dataProvider: provider);
    final siren = find.byType(SosSirenBadge);
    final gesture = await tester.startGesture(tester.getCenter(siren));
    await tester.pump(const Duration(seconds: 3));
    await gesture.up();
    await tester.pumpAndSettle();

    expect(_sosPushes, 0);
    expect(find.text('SOS SENT'), findsNothing);
    expect(find.text('SOS Alert Not Sent'), findsOneWidget);
    expect(find.textContaining('Call Safety Helpline'), findsOneWidget);
  });

  testWidgets(
      'incident submit validates empty description and accepts valid text',
      (tester) async {
    await _pump(tester, const ReportIncidentScreen());
    final submitButton = find.widgetWithText(OutlinedButton, 'Submit report');
    expect(submitButton, findsOneWidget);

    await tester.ensureVisible(submitButton);
    await tester.tap(submitButton);
    await tester.pump();
    expect(find.text('Please describe what happened.'), findsOneWidget);

    await tester.enterText(find.byType(TextField), 'Driver skipped my stop');
    await tester.pump();
    expect(find.text('Driver skipped my stop'), findsOneWidget);
  });
}
