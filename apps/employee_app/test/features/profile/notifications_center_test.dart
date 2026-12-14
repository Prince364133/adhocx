import 'dart:convert';

import 'package:adhocx_employee/features/profile_settings/notifications/notifications_center_screen.dart';
import 'package:adhocx_employee/repositories/http_employee_rider_repository.dart';
import 'package:adhocx_employee/services/employee_api_client.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/theme/app_theme.dart';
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
}
