import 'package:adhocx_employee/features/home/no_shows_screen.dart';
import 'package:adhocx_employee/repositories/http_employee_rider_repository.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/services/employee_api_client.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/state/employee_feature_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_theme.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  testWidgets(
    'shows reactivation flow at three no-shows and submits a non-empty request',
    (tester) async {
      SharedPreferences.setMockInitialValues({});
      final preferences = await SharedPreferences.getInstance();
      final features = EmployeeFeatureProvider(preferences: preferences);
      final apiClient = EmployeeApiClient(
        baseUrl: 'http://localhost:7001/api/v1',
        httpClient: MockClient((request) async {
          if (request.method == 'POST') {
            expect(
              request.url.path,
              endsWith('/corporate/me/no-shows/reactivation-request'),
            );
            expect(
              request.body,
              contains('I have arranged reliable transport.'),
            );
            return http.Response(
              '{"data":{"id":"request-1","status":"PENDING","explanation":"I have arranged reliable transport.","submittedAt":"2026-11-30T10:00:00.000Z","reviewedAt":null,"managerNotes":null}}',
              201,
              headers: {'content-type': 'application/json'},
            );
          }
          expect(request.url.path, endsWith('/corporate/me/no-shows'));
          return http.Response(
            '{"data":{"employeeId":"emp-1","count":3,"limit":3,"blocked":true,"history":[{"id":"stop-3","number":3,"date":"2026-11-24","time":"2026-11-24T12:48:00.000Z","tripType":"Evening Logout","tripReference":"route-3","status":"Confirmed"},{"id":"stop-2","number":2,"date":"2026-11-18","time":"2026-11-18T02:40:00.000Z","tripType":"Morning Pickup","tripReference":"route-2","status":"Confirmed"}],"reactivationRequest":null}}',
            200,
            headers: {'content-type': 'application/json'},
          );
        }),
      );
      final data = EmployeeDataProvider(
        repository: HttpEmployeeRiderRepository(client: apiClient),
      );
      await tester.runAsync(() async {
        while (features.isLoading) {
          await Future<void>.delayed(const Duration(milliseconds: 1));
        }
      });
      await tester.pumpWidget(
        MultiProvider(
          providers: [
            ChangeNotifierProvider.value(value: features),
            ChangeNotifierProvider.value(value: data),
          ],
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const MyNoShowsScreen(),
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));

      expect(
        tester.widget<Scaffold>(find.byType(Scaffold).first).backgroundColor,
        AppColors.employeeNoShowBackground,
      );
      expect(find.byIcon(Icons.arrow_back_rounded), findsOneWidget);
      expect(find.byTooltip('Back'), findsOneWidget);
      expect(find.text('3'), findsOneWidget);
      expect(find.text('of 3'), findsOneWidget);
      expect(find.text('Transport blocked'), findsOneWidget);
      expect(find.textContaining('Logout'), findsOneWidget);
      expect(find.text('Request reactivation'), findsOneWidget);
      await tester.tap(find.text('Request reactivation'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));

      expect(find.text('Reason for missed pickups (required)'), findsOneWidget);
      final sendButton = tester.widget<ElevatedButton>(
        find.widgetWithText(ElevatedButton, 'Send request'),
      );
      expect(sendButton.onPressed, isNull);
      await tester.tap(find.text('Send request'));
      await tester.pump();
      expect(find.text('Request sent'), findsNothing);

      await tester.enterText(
        find.byType(TextField),
        'I have arranged reliable transport.',
      );
      await tester.pump();
      await tester.ensureVisible(find.text('Send request'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Send request'));
      await tester.pumpAndSettle();

      expect(find.text('Request sent'), findsOneWidget);
      expect(find.text('View request status'), findsOneWidget);
      expect(find.text('Pending approval'), findsOneWidget);
      expect(find.text('Request reactivation'), findsNothing);
      expect(find.text('Approve'), findsNothing);
      expect(find.text('Reject'), findsNothing);

      await tester.tap(find.text('View request status'));
      await tester.pumpAndSettle();
      expect(find.text('Request status'), findsOneWidget);
      final pendingStatusFills = tester
          .widgetList<Container>(find.byType(Container))
          .where((container) =>
              container.decoration is BoxDecoration &&
              (container.decoration! as BoxDecoration).color ==
                  AppColors.employeePendingBackground)
          .length;
      expect(pendingStatusFills, 1);
    },
  );

  testWidgets('matches the reference warning colors with live no-show data',
      (tester) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    SharedPreferences.setMockInitialValues({});
    final preferences = await SharedPreferences.getInstance();
    final features = EmployeeFeatureProvider(preferences: preferences);
    final data = EmployeeDataProvider(
      repository: HttpEmployeeRiderRepository(
        client: EmployeeApiClient(
          baseUrl: 'http://localhost:7001/api/v1',
          httpClient: MockClient((_) async => http.Response(
                '{"data":{"employeeId":"emp-1","count":2,"limit":3,"blocked":false,"history":[{"id":"stop-2","number":2,"date":"2026-12-08","time":"2026-12-08T03:19:00.000Z","tripType":"Office pickup","status":"Confirmed"}],"reactivationRequest":null}}',
                200,
                headers: {'content-type': 'application/json'},
              )),
        ),
      ),
    );
    await tester.runAsync(() async {
      while (features.isLoading) {
        await Future<void>.delayed(const Duration(milliseconds: 1));
      }
    });

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider.value(value: features),
          ChangeNotifierProvider.value(value: data),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const MyNoShowsScreen(),
        ),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));

    expect(find.text('2'), findsOneWidget);
    expect(find.text('Final warning'), findsOneWidget);
    expect(
      tester.widget<Text>(find.text('Final warning')).style?.color,
      AppColors.employeePendingText,
    );
    expect(
      tester.widget<Text>(find.text('Transport active')).style?.color,
      AppColors.employeeApprovedText,
    );
    expect(
      tester.widget<Text>(find.text('5-minute waiting rule')).style?.fontSize,
      16,
    );
    expect(tester.takeException(), isNull);
  });

  testWidgets('View all opens the server-backed reactivation request history',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    final preferences = await SharedPreferences.getInstance();
    final features = EmployeeFeatureProvider(preferences: preferences);
    final requests = List.generate(
      4,
      (index) => {
        'id': 'request-$index',
        'status': index == 3 ? 'PENDING' : 'APPROVED',
        'explanation': 'Request explanation $index',
        'submittedAt': '2026-12-0${index + 1}T09:24:00.000Z',
      },
    );
    final data = EmployeeDataProvider(
      repository: HttpEmployeeRiderRepository(
        client: EmployeeApiClient(
          baseUrl: 'http://localhost:7001/api/v1',
          httpClient: MockClient((request) async => http.Response(
                '{"data":{"count":3,"limit":3,"blocked":false,"history":[],"reactivationRequest":${_encodeRequest(requests.first)},"reactivationRequests":${_encodeRequests(requests)}}}',
                200,
                headers: {'content-type': 'application/json'},
              )),
        ),
      ),
    );
    await tester.runAsync(() async {
      while (features.isLoading) {
        await Future<void>.delayed(const Duration(milliseconds: 1));
      }
    });

    final router = GoRouter(
      initialLocation: AppRoutes.myNoShows,
      routes: [
        GoRoute(
          path: AppRoutes.myNoShows,
          builder: (_, __) => const MyNoShowsScreen(),
        ),
        GoRoute(
          path: AppRoutes.noShowReactivationRequests,
          builder: (_, __) => const NoShowReactivationRequestsScreen(),
        ),
      ],
    );
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider.value(value: features),
          ChangeNotifierProvider.value(value: data),
        ],
        child: MaterialApp.router(
          theme: AppTheme.lightTheme,
          routerConfig: router,
        ),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));

    await tester.drag(find.byType(ListView).first, const Offset(0, -700));
    await tester.pumpAndSettle();
    expect(find.text('Request 04'), findsOneWidget);
    expect(find.text('Request 03'), findsOneWidget);
    await tester.tap(find.text('View all'));
    await tester.pumpAndSettle();

    expect(find.text('Reactivation requests'), findsOneWidget);
    expect(find.text('Request 04'), findsOneWidget);
    await tester.drag(find.byType(ListView).last, const Offset(0, -1200));
    await tester.pumpAndSettle();
    expect(find.text('Request 01'), findsOneWidget);
  });

  testWidgets('tapping a no-show record opens its matching trip details',
      (tester) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    SharedPreferences.setMockInitialValues({});
    final preferences = await SharedPreferences.getInstance();
    final features = EmployeeFeatureProvider(preferences: preferences);
    final repository = HttpEmployeeRiderRepository(
      client: EmployeeApiClient(
        baseUrl: 'http://localhost:7001/api/v1',
        httpClient: MockClient((request) async {
          if (request.url.path.endsWith('/corporate/me/trips')) {
            return http.Response(
              '{"data":[{"stopId":"stop-1","routeId":"route-1","routeStatus":"COMPLETED","status":"NO_SHOW","shiftDate":"2026-12-08","shiftTime":"08:45","direction":"LOGIN","pickupAddress":"Home","destinationAddress":"Office"}]}',
              200,
              headers: {'content-type': 'application/json'},
            );
          }
          expect(request.url.path, endsWith('/corporate/me/no-shows'));
          return http.Response(
            '{"data":{"count":1,"limit":3,"blocked":false,"history":[{"id":"stop-1","routeId":"route-1","date":"2026-12-08","time":"2026-12-08T03:19:00.000Z","tripType":"Morning Pickup","direction":"LOGIN","status":"NO_SHOW"}],"reactivationRequest":null}}',
            200,
            headers: {'content-type': 'application/json'},
          );
        }),
      ),
    );
    final data = EmployeeDataProvider(repository: repository);
    await tester.runAsync(() async {
      while (features.isLoading) {
        await Future<void>.delayed(const Duration(milliseconds: 1));
      }
    });

    final router = GoRouter(
      initialLocation: AppRoutes.myNoShows,
      routes: [
        GoRoute(
          path: AppRoutes.myNoShows,
          builder: (_, __) => const MyNoShowsScreen(),
        ),
        GoRoute(
          path: AppRoutes.tripHistoryDetails,
          builder: (_, state) => Scaffold(
            body: Text(
              'Trip details ${(state.extra as Map<String, dynamic>)['stopId']}',
            ),
          ),
        ),
      ],
    );

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider.value(value: features),
          ChangeNotifierProvider.value(value: data),
          Provider<HttpEmployeeRiderRepository>.value(value: repository),
        ],
        child: MaterialApp.router(
          theme: AppTheme.lightTheme,
          routerConfig: router,
        ),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));

    await tester.ensureVisible(find.text('Login'));
    await tester.tap(find.text('Login'));
    await tester.pumpAndSettle();

    expect(find.text('Trip details stop-1'), findsOneWidget);
  });
}

String _encodeRequest(Map<String, dynamic> request) =>
    '{"id":"${request['id']}","status":"${request['status']}","explanation":"${request['explanation']}","submittedAt":"${request['submittedAt']}"}';

String _encodeRequests(List<Map<String, dynamic>> requests) =>
    '[${requests.map(_encodeRequest).join(',')}]';
