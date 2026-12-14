import 'dart:convert';

import 'package:adhocx_employee/features/safety_support/safety_support.dart';
import 'package:adhocx_employee/repositories/http_employee_rider_repository.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/services/employee_api_client.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/theme/app_theme.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  EmployeeDataProvider providerWithTicketStatus(String status) {
    SharedPreferences.setMockInitialValues({});
    final client = MockClient((request) async {
      if (request.method == 'GET' &&
          request.url.path.endsWith('/corporate/me/tickets')) {
        return http.Response(
          jsonEncode({
            'data': [
              {'id': 'ticket-status', 'status': status},
            ],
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
        client: EmployeeApiClient(httpClient: client),
      ),
    );
  }

  testWidgets('ticket history opens details with conversation and replies',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    final requests = <http.BaseRequest>[];
    final messages = <Map<String, dynamic>>[
      {
        'senderRole': 'SUPPORT',
        'message': 'We are checking your report.',
        'createdAt': '2026-12-01T10:00:00.000Z',
      },
    ];
    final client = MockClient((request) async {
      requests.add(request);
      final path = request.url.path;
      if (request.method == 'GET' && path.endsWith('/corporate/me/tickets')) {
        return http.Response(
          jsonEncode({
            'data': [
              {
                'id': 'ticket-1',
                'ticketNumber': 'AX-1001',
                'subject': 'Incident: Late Arrival',
                'category': 'CAB_DELAY',
                'status': 'IN_PROGRESS',
                'createdAt': '2026-12-01T09:30:00.000Z',
              },
            ],
          }),
          200,
          headers: {'content-type': 'application/json'},
        );
      }
      if (request.method == 'GET' &&
          path.endsWith('/corporate/support/tickets/ticket-1')) {
        return http.Response(
          jsonEncode({
            'data': {
              'id': 'ticket-1',
              'ticketNumber': 'AX-1001',
              'subject': 'Incident: Late Arrival',
              'category': 'CAB_DELAY',
              'status': 'IN_PROGRESS',
              'createdAt': '2026-12-01T09:30:00.000Z',
              'description': 'The cab arrived 20 minutes late.',
            },
          }),
          200,
          headers: {'content-type': 'application/json'},
        );
      }
      if (request.method == 'GET' &&
          path.endsWith('/corporate/support/tickets/ticket-1/messages')) {
        return http.Response(
          jsonEncode({'data': messages}),
          200,
          headers: {'content-type': 'application/json'},
        );
      }
      if (request.method == 'POST' &&
          path.endsWith('/corporate/support/tickets/ticket-1/messages')) {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        messages.add({
          'senderRole': 'EMPLOYEE',
          'message': body['message'],
          'createdAt': '2026-12-01T10:05:00.000Z',
        });
        return http.Response(
          jsonEncode({
            'data': {'id': 'message-2'}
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
    final provider = EmployeeDataProvider(
      repository: HttpEmployeeRiderRepository(
        client: EmployeeApiClient(httpClient: client),
      ),
    );
    final router = GoRouter(
      initialLocation: AppRoutes.myRequestsTickets,
      routes: [
        GoRoute(
          path: AppRoutes.myRequestsTickets,
          builder: (_, __) => const MyRequestsTicketsScreen(),
        ),
        GoRoute(
          path: AppRoutes.raiseSupportTicket,
          builder: (_, __) => const RaiseSupportTicketScreen(),
        ),
        GoRoute(
          path: AppRoutes.requestDetailsTracking,
          builder: (_, __) => const RequestDetailsTrackingScreen(),
        ),
        GoRoute(
          path: AppRoutes.liveSupportChat,
          builder: (_, __) => const LiveSupportChatScreen(),
        ),
        GoRoute(
          path: AppRoutes.safetyReportIncident,
          builder: (_, __) => const Scaffold(body: Text('Incident form')),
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

    expect(find.text('You already have an active ticket.'), findsOneWidget);
    expect(find.text('View active ticket'), findsOneWidget);
    expect(find.text('My tickets'), findsOneWidget);
    expect(find.text('Incident: Late Arrival'), findsOneWidget);

    await tester.tap(find.text('Incident: Late Arrival'));
    await tester.pumpAndSettle();
    expect(find.text('The cab arrived 20 minutes late.'), findsOneWidget);
    expect(find.text('Open conversation'), findsOneWidget);

    await tester.tap(find.text('Open conversation'));
    await tester.pumpAndSettle();
    expect(find.text('We are checking your report.'), findsOneWidget);

    await tester.enterText(find.byType(TextField), 'Any update?');
    await tester.ensureVisible(find.byTooltip('Send message'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Send message'));
    await tester.pumpAndSettle();
    expect(find.text('Any update?'), findsOneWidget);
    expect(
      requests.any(
        (request) =>
            request.method == 'POST' &&
            request.url.path.endsWith(
              '/corporate/support/tickets/ticket-1/messages',
            ),
      ),
      isTrue,
    );

    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('new ticket picker uses existing support categories',
      (tester) async {
    final provider = providerWithTicketStatus('CLOSED');
    final router = GoRouter(
      initialLocation: AppRoutes.raiseSupportTicket,
      routes: [
        GoRoute(
          path: AppRoutes.raiseSupportTicket,
          builder: (_, __) => const RaiseSupportTicketScreen(),
        ),
        GoRoute(
          path: AppRoutes.safetyLostProperty,
          builder: (_, __) => const Scaffold(body: Text('Lost property form')),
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

    expect(find.text('Report an incident'), findsOneWidget);
    expect(find.text('Raise a complaint'), findsOneWidget);
    expect(find.text('Lost property'), findsOneWidget);

    await tester.tap(find.text('Lost property'));
    await tester.pumpAndSettle();
    expect(find.text('Lost property form'), findsOneWidget);
  });

  testWidgets('category choices remain enabled for backend validation',
      (tester) async {
    final provider = providerWithTicketStatus('IN_PROGRESS');
    final router = GoRouter(
      initialLocation: AppRoutes.raiseSupportTicket,
      routes: [
        GoRoute(
          path: AppRoutes.raiseSupportTicket,
          builder: (_, __) => const RaiseSupportTicketScreen(),
        ),
        GoRoute(
          path: AppRoutes.safetyReportIncident,
          builder: (_, __) => const Scaffold(body: Text('Incident form')),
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

    expect(find.text('You already have an open ticket.'), findsNothing);
    await tester.tap(find.text('Report an incident'));
    await tester.pumpAndSettle();
    expect(find.text('Incident form'), findsOneWidget);
  });

  testWidgets('closed ticket details omit the conversation', (tester) async {
    SharedPreferences.setMockInitialValues({});
    var messagesRequested = false;
    final client = MockClient((request) async {
      final path = request.url.path;
      if (request.method == 'GET' && path.endsWith('/corporate/me/tickets')) {
        return http.Response(
          jsonEncode({
            'data': [
              {
                'id': 'ticket-closed',
                'subject': 'Resolved ticket',
                'category': 'OTHER',
                'status': 'CLOSED',
                'createdAt': '2026-12-01T09:30:00.000Z',
                'description': 'This request is finished.',
              },
            ],
          }),
          200,
          headers: {'content-type': 'application/json'},
        );
      }
      if (request.method == 'GET' &&
          path.endsWith('/corporate/support/tickets/ticket-closed')) {
        return http.Response(
          jsonEncode({
            'data': {
              'id': 'ticket-closed',
              'subject': 'Resolved ticket',
              'category': 'OTHER',
              'status': 'CLOSED',
              'createdAt': '2026-12-01T09:30:00.000Z',
              'description': 'This request is finished.',
            },
          }),
          200,
          headers: {'content-type': 'application/json'},
        );
      }
      if (path.endsWith('/corporate/support/tickets/ticket-closed/messages')) {
        messagesRequested = true;
      }
      return http.Response(
        jsonEncode({'data': []}),
        200,
        headers: {'content-type': 'application/json'},
      );
    });
    final provider = EmployeeDataProvider(
      repository: HttpEmployeeRiderRepository(
        client: EmployeeApiClient(httpClient: client),
      ),
    );
    final router = GoRouter(
      initialLocation: AppRoutes.myRequestsTickets,
      routes: [
        GoRoute(
          path: AppRoutes.myRequestsTickets,
          builder: (_, __) => const MyRequestsTicketsScreen(),
        ),
        GoRoute(
          path: AppRoutes.requestDetailsTracking,
          builder: (_, __) => const RequestDetailsTrackingScreen(),
        ),
        GoRoute(
          path: AppRoutes.liveSupportChat,
          builder: (_, __) => const LiveSupportChatScreen(),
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

    await tester.tap(find.text('Resolved ticket'));
    await tester.pumpAndSettle();
    expect(find.text('This request is finished.'), findsOneWidget);
    expect(find.text('Conversation'), findsNothing);
    expect(messagesRequested, isFalse);
  });
}
