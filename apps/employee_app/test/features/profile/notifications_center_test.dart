import 'dart:convert';

import 'package:adhocx_employee/features/profile_settings/notifications/notifications_center_screen.dart';
import 'package:adhocx_employee/features/profile_settings/profile/address_request_status_screen.dart';
import 'package:adhocx_employee/features/profile_settings/profile/address_request_detail_screen.dart';
import 'package:adhocx_employee/repositories/http_employee_rider_repository.dart';
import 'package:adhocx_employee/services/employee_api_client.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/state/employee_feature_provider.dart';
import 'package:adhocx_employee/theme/app_theme.dart';
import 'package:go_router/go_router.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  testWidgets('mark all read and clear all call their notification endpoints',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    var markAllRequests = 0;
    var clearAllRequests = 0;
    final client = MockClient((request) async {
      if (request.method == 'GET' &&
          request.url.path.endsWith('/corporate/me/notifications')) {
        return http.Response(
          jsonEncode({
            'data': [
              {
                'id': 'support-notification-1',
                'type': 'SYSTEM',
                'title': 'New support reply',
                'message': 'Support team replied.',
                'timestamp': '2026-12-03T08:00:00.000Z',
                'isRead': false,
                'metadata': {'category': 'SUPPORT'},
              },
            ],
          }),
          200,
          headers: {'content-type': 'application/json'},
        );
      }
      if (request.method == 'PATCH' &&
          request.url.path.endsWith('/notifications/in-app/read-all')) {
        markAllRequests++;
        return http.Response(
          jsonEncode({
            'data': {'success': true}
          }),
          200,
          headers: {'content-type': 'application/json'},
        );
      }
      if (request.method == 'DELETE' &&
          request.url.path.endsWith('/notifications/in-app')) {
        clearAllRequests++;
        return http.Response(
          jsonEncode({
            'data': {'success': true, 'deletedCount': 1}
          }),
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
    final provider = EmployeeDataProvider(
      repository: HttpEmployeeRiderRepository(
        client: EmployeeApiClient(httpClient: client),
      ),
    );
    addTearDown(provider.dispose);

    await tester.pumpWidget(
      ChangeNotifierProvider<EmployeeDataProvider>.value(
        value: provider,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const NotificationsCenterScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(provider.unreadNotificationsCount, 1);
    expect(find.text('1 notification'), findsOneWidget);
    await tester.tap(find.text('Mark All Read'));
    await tester.pumpAndSettle();
    expect(markAllRequests, 1);
    expect(provider.unreadNotificationsCount, 0);

    await tester.tap(find.text('Clear All'));
    await tester.pumpAndSettle();
    expect(find.text('Clear all notifications?'), findsOneWidget);
    await tester.tap(find.widgetWithText(TextButton, 'Clear all'));
    await tester.pumpAndSettle();

    expect(clearAllRequests, 1);
    expect(provider.notifications, isEmpty);
    expect(find.text('No Notifications'), findsOneWidget);
  });

  testWidgets('support metadata notifications appear in the Support filter',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    final client = MockClient((request) async {
      if (request.method == 'GET' &&
          request.url.path.endsWith('/corporate/me/notifications')) {
        return http.Response(
          jsonEncode({
            'data': [
              {
                'id': 'support-notification-1',
                'type': 'SYSTEM',
                'title': 'New reply on your support ticket',
                'message': 'Support team: We have resolved your issue.',
                'timestamp': '2026-12-03T08:00:00.000Z',
                'metadata': {
                  'category': 'SUPPORT',
                  'ticketId': 'ticket-1',
                },
              },
              {
                'id': 'trip-notification-1',
                'type': 'SYSTEM',
                'title': 'Cab assigned',
                'message': 'Your driver has been assigned.',
                'timestamp': '2026-12-03T08:01:00.000Z',
                'metadata': {
                  'category': 'TRIP',
                  'event': 'CORPORATE_RIDE_ASSIGNED',
                },
              },
            ],
          }),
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
    final provider = EmployeeDataProvider(
      repository: HttpEmployeeRiderRepository(
        client: EmployeeApiClient(httpClient: client),
      ),
    );
    addTearDown(provider.dispose);

    await tester.pumpWidget(
      ChangeNotifierProvider<EmployeeDataProvider>.value(
        value: provider,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const NotificationsCenterScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.text('Support'));
    await tester.pumpAndSettle();

    expect(find.text('New reply on your support ticket'), findsOneWidget);
    expect(
      find.text('Support team: We have resolved your issue.'),
      findsOneWidget,
    );

    await tester.tap(find.text('Trips'));
    await tester.pumpAndSettle();
    expect(find.text('Cab assigned'), findsOneWidget);
    expect(find.text('Your driver has been assigned.'), findsOneWidget);
    expect(find.text('New reply on your support ticket'), findsNothing);
  });

  testWidgets('refreshes notifications on entry and while the screen is open',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    var notificationRequests = 0;
    var hasNotification = false;
    final client = MockClient((request) async {
      if (request.method == 'GET' &&
          request.url.path.endsWith('/corporate/me/notifications')) {
        notificationRequests++;
        return http.Response(
          jsonEncode({
            'data': hasNotification
                ? [
                    {
                      'id': 'support-notification-live',
                      'type': 'SYSTEM',
                      'title': 'New support reply',
                      'message': 'Support team replied.',
                      'timestamp': '2026-12-03T08:00:00.000Z',
                      'metadata': {'category': 'SUPPORT'},
                    },
                  ]
                : [],
          }),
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
    final provider = EmployeeDataProvider(
      repository: HttpEmployeeRiderRepository(
        client: EmployeeApiClient(httpClient: client),
      ),
    );
    addTearDown(provider.dispose);

    await provider.loadNotifications();
    expect(notificationRequests, 1);

    await tester.pumpWidget(
      ChangeNotifierProvider<EmployeeDataProvider>.value(
        value: provider,
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const NotificationsCenterScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(notificationRequests, 2);
    expect(find.text('New support reply'), findsNothing);

    hasNotification = true;
    await tester.pump(const Duration(seconds: 15));
    await tester.pumpAndSettle();

    expect(notificationRequests, 3);
    expect(find.text('New support reply'), findsOneWidget);
  });

  testWidgets('tapping a notification marks it read and opens its screen',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    var markReadRequests = 0;
    final client = MockClient((request) async {
      if (request.method == 'GET' &&
          request.url.path.endsWith('/corporate/me/notifications')) {
        return http.Response(
          jsonEncode({
            'data': [
              {
                'id': 'trip-notification-1',
                'type': 'TRIP_STATUS',
                'title': 'Cab assigned',
                'message': 'Your driver has been assigned.',
                'timestamp': '2026-12-03T08:01:00.000Z',
                'isRead': false,
                'metadata': {
                  'category': 'TRIP',
                  'event': 'CORPORATE_RIDE_ASSIGNED',
                  'route': '/dashboard',
                },
              },
            ],
          }),
          200,
          headers: {'content-type': 'application/json'},
        );
      }
      if (request.method == 'PATCH' &&
          request.url.path
              .endsWith('/notifications/in-app/trip-notification-1/read')) {
        markReadRequests++;
        return http.Response(
          jsonEncode({
            'data': {'success': true}
          }),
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
    final provider = EmployeeDataProvider(
      repository: HttpEmployeeRiderRepository(
        client: EmployeeApiClient(httpClient: client),
      ),
    );
    addTearDown(provider.dispose);
    final router = GoRouter(
      initialLocation: '/notifications',
      routes: [
        GoRoute(
          path: '/notifications',
          builder: (_, __) => const NotificationsCenterScreen(),
        ),
        GoRoute(
          path: '/home/upcoming-pickup',
          builder: (_, __) => const Scaffold(body: Text('HOME DESTINATION')),
        ),
        GoRoute(
          path: '/trips/details',
          builder: (_, __) => const Scaffold(body: Text('TRIP DESTINATION')),
        ),
      ],
    );

    await tester.pumpWidget(
      ChangeNotifierProvider<EmployeeDataProvider>.value(
        value: provider,
        child: MaterialApp.router(
          theme: AppTheme.lightTheme,
          routerConfig: router,
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.text('Cab assigned'));
    await tester.pumpAndSettle();

    expect(markReadRequests, 1);
    expect(provider.unreadNotificationsCount, 0);
    expect(find.text('TRIP DESTINATION'), findsOneWidget);
    expect(find.text('HOME DESTINATION'), findsNothing);
  });

  testWidgets('support notification opens ticket details with its ticket id',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    final client = MockClient((request) async {
      if (request.method == 'GET' &&
          request.url.path.endsWith('/corporate/me/notifications')) {
        return http.Response(
          jsonEncode({
            'data': [
              {
                'id': 'support-notification-2',
                'type': 'SUPPORT',
                'title': 'Ticket updated',
                'message': 'Support replied.',
                'timestamp': '2026-12-03T08:00:00.000Z',
                'isRead': false,
                'metadata': {
                  'category': 'SUPPORT',
                  'ticketId': 'ticket-42',
                  'actionUrl': '/employee-support?ticket=ticket-42',
                },
              },
            ],
          }),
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
    final provider = EmployeeDataProvider(
      repository: HttpEmployeeRiderRepository(
        client: EmployeeApiClient(httpClient: client),
      ),
    );
    addTearDown(provider.dispose);
    final router = GoRouter(
      initialLocation: '/notifications',
      routes: [
        GoRoute(
          path: '/notifications',
          builder: (_, __) => const NotificationsCenterScreen(),
        ),
        GoRoute(
          path: '/safety/request-details',
          builder: (_, state) => Scaffold(body: Text('TICKET ${state.extra}')),
        ),
      ],
    );

    await tester.pumpWidget(
      ChangeNotifierProvider<EmployeeDataProvider>.value(
        value: provider,
        child: MaterialApp.router(
          theme: AppTheme.lightTheme,
          routerConfig: router,
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Ticket updated'));
    await tester.pumpAndSettle();

    expect(find.text('TICKET ticket-42'), findsOneWidget);
  });

  testWidgets('safety notification opens the safety overview, not Home',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    final client = MockClient((request) async {
      if (request.method == 'GET' &&
          request.url.path.endsWith('/corporate/me/notifications')) {
        return http.Response(
          jsonEncode({
            'data': [
              {
                'id': 'safety-notification-1',
                'type': 'SYSTEM',
                'title': 'Safety alert',
                'message': 'A safety alert was recorded.',
                'timestamp': '2026-12-03T08:00:00.000Z',
                'metadata': {
                  'category': 'SAFETY',
                  'event': 'CORPORATE_SOS_ALERT',
                  'actionUrl': '/dashboard',
                },
              },
            ],
          }),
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
    final provider = EmployeeDataProvider(
      repository: HttpEmployeeRiderRepository(
        client: EmployeeApiClient(httpClient: client),
      ),
    );
    addTearDown(provider.dispose);
    final router = GoRouter(
      initialLocation: '/notifications',
      routes: [
        GoRoute(
          path: '/notifications',
          builder: (_, __) => const NotificationsCenterScreen(),
        ),
        GoRoute(
          path: '/safety/overview',
          builder: (_, __) => const Scaffold(body: Text('SAFETY DESTINATION')),
        ),
        GoRoute(
          path: '/home/upcoming-pickup',
          builder: (_, __) => const Scaffold(body: Text('HOME DESTINATION')),
        ),
      ],
    );

    await tester.pumpWidget(
      ChangeNotifierProvider<EmployeeDataProvider>.value(
        value: provider,
        child: MaterialApp.router(
          theme: AppTheme.lightTheme,
          routerConfig: router,
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Safety alert'));
    await tester.pumpAndSettle();

    expect(find.text('SAFETY DESTINATION'), findsOneWidget);
    expect(find.text('HOME DESTINATION'), findsNothing);
  });

  testWidgets('no-show decision opens its reactivation request',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    final client = MockClient((request) async {
      if (request.method == 'GET' &&
          request.url.path.endsWith('/corporate/me/notifications')) {
        return http.Response(
          jsonEncode({
            'data': [
              {
                'id': 'no-show-notification-1',
                'type': 'SYSTEM',
                'title': 'Reactivation approved',
                'message': 'Your no-show reactivation request was approved.',
                'timestamp': '2026-12-03T08:00:00.000Z',
                'metadata': {
                  'kind': 'no-show-reactivation',
                  'requestId': 'reactivation-8',
                  'actionUrl':
                      '/no-shows/reactivation-requests?requestId=reactivation-8',
                },
              },
            ],
          }),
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
    final provider = EmployeeDataProvider(
      repository: HttpEmployeeRiderRepository(
        client: EmployeeApiClient(httpClient: client),
      ),
    );
    addTearDown(provider.dispose);
    final router = GoRouter(
      initialLocation: '/notifications',
      routes: [
        GoRoute(
          path: '/notifications',
          builder: (_, __) => const NotificationsCenterScreen(),
        ),
        GoRoute(
          path: '/no-shows/reactivation-requests',
          builder: (_, state) => Scaffold(
            body: Text('REACTIVATION ${state.extra}'),
          ),
        ),
      ],
    );

    await tester.pumpWidget(
      ChangeNotifierProvider<EmployeeDataProvider>.value(
        value: provider,
        child: MaterialApp.router(
          theme: AppTheme.lightTheme,
          routerConfig: router,
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Reactivation approved'));
    await tester.pumpAndSettle();

    expect(find.text('REACTIVATION reactivation-8'), findsOneWidget);
  });

  testWidgets('address decision opens the matching address request detail',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    final client = MockClient((request) async {
      if (request.method == 'GET' &&
          request.url.path.endsWith('/corporate/me/notifications')) {
        return http.Response(
          jsonEncode({
            'data': [
              {
                'id': 'address-notification-1',
                'type': 'SYSTEM',
                'title': 'Address change approved',
                'message': 'Your address change request was approved.',
                'timestamp': '2026-12-03T08:00:00.000Z',
                'isRead': false,
                'metadata': {
                  'kind': 'address-request',
                  'status': 'APPROVED',
                  'requestId': 'request-42',
                  'actionUrl': '/dashboard',
                },
              },
            ],
          }),
          200,
          headers: {'content-type': 'application/json'},
        );
      }
      if (request.method == 'GET' &&
          request.url.path.endsWith('/corporate/me/requests')) {
        return http.Response(
          jsonEncode({
            'data': {'registeredAddress': 'Current address'},
          }),
          200,
          headers: {'content-type': 'application/json'},
        );
      }
      if (request.method == 'GET' &&
          request.url.path.endsWith('/corporate/me/address-requests')) {
        return http.Response(
          jsonEncode({
            'data': [
              {
                'id': 'request-42',
                'status': 'APPROVED',
                'previousAddress': 'Old address',
                'proposedAddress': 'New approved address',
                'latitude': 17.4,
                'longitude': 78.4,
                'createdAt': '2026-12-01T08:00:00.000Z',
                'decidedAt': '2026-12-03T08:00:00.000Z',
              },
            ],
          }),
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
    final repository = HttpEmployeeRiderRepository(
      client: EmployeeApiClient(httpClient: client),
    );
    final provider = EmployeeDataProvider(
      repository: repository,
    );
    addTearDown(provider.dispose);
    final featureProvider = EmployeeFeatureProvider();
    addTearDown(featureProvider.dispose);
    final router = GoRouter(
      initialLocation: '/notifications',
      routes: [
        GoRoute(
          path: '/notifications',
          builder: (_, __) => const NotificationsCenterScreen(),
        ),
        GoRoute(
          path: '/profile/address-request',
          builder: (_, state) => AddressRequestStatusScreen(
            initialRequestId: state.extra?.toString(),
          ),
        ),
        GoRoute(
          path: '/profile/address-request/detail',
          builder: (_, state) => AddressRequestDetailScreen(
            request: Map<String, dynamic>.from(state.extra as Map),
          ),
        ),
      ],
    );

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider<EmployeeDataProvider>.value(value: provider),
          ChangeNotifierProvider<EmployeeFeatureProvider>.value(
            value: featureProvider,
          ),
          Provider<HttpEmployeeRiderRepository>.value(value: repository),
        ],
        child: MaterialApp.router(
          theme: AppTheme.lightTheme,
          routerConfig: router,
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Address change approved'));
    await tester.pumpAndSettle();

    expect(find.text('New approved address'), findsOneWidget);
    expect(
      find.text('Your address change has been approved.'),
      findsOneWidget,
    );
  });
}
