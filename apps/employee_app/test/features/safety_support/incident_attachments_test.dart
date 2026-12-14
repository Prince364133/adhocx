import 'dart:convert';
import 'dart:typed_data';

import 'package:adhocx_employee/features/safety_support/widgets/incident_form.dart';
import 'package:adhocx_employee/features/safety_support/widgets/incident_attachments.dart';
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

// 1x1 transparent PNG.
final _pngBytes = Uint8List.fromList(const [
  0x89,
  0x50,
  0x4E,
  0x47,
  0x0D,
  0x0A,
  0x1A,
  0x0A,
  0x00,
  0x00,
  0x00,
  0x0D,
  0x49,
  0x48,
  0x44,
  0x52,
  0x00,
  0x00,
  0x00,
  0x01,
  0x00,
  0x00,
  0x00,
  0x01,
  0x08,
  0x06,
  0x00,
  0x00,
  0x00,
  0x1F,
  0x15,
  0xC4,
  0x89,
  0x00,
  0x00,
  0x00,
  0x0A,
  0x49,
  0x44,
  0x41,
  0x54,
  0x78,
  0x9C,
  0x63,
  0x00,
  0x01,
  0x00,
  0x00,
  0x05,
  0x00,
  0x01,
  0x0D,
  0x0A,
  0x2D,
  0xB4,
  0x00,
  0x00,
  0x00,
  0x00,
  0x49,
  0x45,
  0x4E,
  0x44,
  0xAE,
  0x42,
  0x60,
  0x82,
]);

TicketAttachment _attachment({String name = 'photo.png', int size = 100}) {
  return TicketAttachment(
    name: name,
    mimeType: 'image/png',
    bytes: Uint8List(size)
      ..setAll(
          0, _pngBytes.take(size < _pngBytes.length ? size : _pngBytes.length)),
  );
}

void main() {
  group('attachment validation', () {
    test('accepts JPG, PNG and WEBP within the size limit', () {
      expect(
        isAllowedTicketAttachment(
            name: 'a.jpg', mimeType: 'image/jpeg', sizeBytes: 100),
        isTrue,
      );
      expect(
        isAllowedTicketAttachment(
            name: 'b.png', mimeType: null, sizeBytes: 100),
        isTrue,
      );
      expect(
        isAllowedTicketAttachment(
            name: 'd.jpg',
            mimeType: 'application/octet-stream',
            sizeBytes: 100),
        isTrue,
      );
      expect(
        isAllowedTicketAttachment(
            name: 'c.webp',
            mimeType: 'image/webp',
            sizeBytes: kMaxTicketAttachmentBytes),
        isTrue,
      );
    });

    test('rejects unsupported types, oversize and empty files', () {
      expect(
        isAllowedTicketAttachment(
            name: 'doc.pdf', mimeType: 'application/pdf', sizeBytes: 100),
        isFalse,
      );
      expect(
        isAllowedTicketAttachment(
            name: 'anim.gif', mimeType: 'image/gif', sizeBytes: 100),
        isFalse,
      );
      expect(
        isAllowedTicketAttachment(
            name: 'big.png',
            mimeType: 'image/png',
            sizeBytes: kMaxTicketAttachmentBytes + 1),
        isFalse,
      );
      expect(
        isAllowedTicketAttachment(
            name: 'empty.png', mimeType: 'image/png', sizeBytes: 0),
        isFalse,
      );
    });
  });

  group('repository createTicket', () {
    test('without attachments posts JSON to /corporate/me/tickets', () async {
      SharedPreferences.setMockInitialValues({});
      http.BaseRequest? captured;
      final mock = MockClient((req) async {
        captured = req;
        return http.Response(
            jsonEncode({
              'data': {'id': 't-1'}
            }),
            201,
            headers: {'content-type': 'application/json'});
      });
      final repo = HttpEmployeeRiderRepository(
        client:
            EmployeeApiClient(httpClient: mock, baseUrl: 'http://test/api/v1'),
      );
      await repo.createTicket(
        category: 'OTHER',
        subject: 'Help',
        description: 'desc',
      );
      expect(captured!.url.path, endsWith('/corporate/me/tickets'));
      expect(captured!.headers['Content-Type'], 'application/json');
    });

    test('with attachments posts multipart to /corporate/support/tickets',
        () async {
      SharedPreferences.setMockInitialValues({});
      http.Request? captured;
      final mock = MockClient((req) async {
        captured = req;
        return http.Response(
            jsonEncode({
              'data': {'id': 't-2'}
            }),
            201,
            headers: {'content-type': 'application/json'});
      });
      final repo = HttpEmployeeRiderRepository(
        client:
            EmployeeApiClient(httpClient: mock, baseUrl: 'http://test/api/v1'),
      );
      await repo.createTicket(
        category: 'SAFETY_CONCERN',
        subject: 'Incident',
        description: 'desc',
        priority: 'HIGH',
        attachments: [_attachment().toMultipartFile()],
      );
      final contentType = captured!.headers['content-type'] ?? '';
      expect(contentType, startsWith('multipart/form-data'));
      expect(captured!.url.path, endsWith('/corporate/support/tickets'));
      expect(captured!.method, 'POST');
      final body = utf8.decode(captured!.bodyBytes, allowMalformed: true);
      expect(body, contains('name="category"'));
      expect(body, contains('SAFETY_CONCERN'));
      expect(body, contains('name="subject"'));
      expect(body, contains('Incident'));
      expect(body, contains('name="description"'));
      expect(body, contains('desc'));
      expect(body, contains('name="priority"'));
      expect(body, contains('HIGH'));
      expect(body, contains('name="attachments"; filename="photo.png"'));
      expect(body.toLowerCase(), contains('content-type: image/png'));
    });
  });

  group('IncidentFormScreen attachments', () {
    Future<({List<http.BaseRequest> requests, EmployeeDataProvider provider})>
        pumpForm(
      WidgetTester tester, {
      Future<AttachmentPickResult> Function()? picker,
      MockClient Function(List<http.BaseRequest>)? clientFactory,
      bool existingOpenTicket = false,
    }) async {
      SharedPreferences.setMockInitialValues({});
      final requests = <http.BaseRequest>[];
      final mock = MockClient((req) async {
        requests.add(req);
        final path = req.url.path;
        if (req.method == 'GET' && path.endsWith('/corporate/me/tickets')) {
          return http.Response(
            jsonEncode({
              'data': existingOpenTicket
                  ? [
                      {
                        'id': 'ticket-open',
                        'status': 'IN_PROGRESS',
                      },
                    ]
                  : [],
            }),
            200,
            headers: {'content-type': 'application/json'},
          );
        }
        if (req.method == 'POST' &&
            path.endsWith('/corporate/support/tickets')) {
          return http.Response(
            jsonEncode({
              'data': {'id': 'ticket-att-1', 'status': 'OPEN'}
            }),
            201,
            headers: {'content-type': 'application/json'},
          );
        }
        if (req.method == 'POST' && path.endsWith('/corporate/me/tickets')) {
          if (existingOpenTicket) {
            return http.Response(
              jsonEncode({
                'error': {
                  'message':
                      'You already have an open support ticket. Wait until it is closed before creating another.',
                }
              }),
              409,
              headers: {'content-type': 'application/json'},
            );
          }
          final body = jsonDecode(req.body) as Map<String, dynamic>;
          if ((body['description'] as String).trim().length < 15) {
            return http.Response(
              jsonEncode({
                'error': {
                  'message': 'Description must be at least 15 characters'
                }
              }),
              400,
              headers: {'content-type': 'application/json'},
            );
          }
          return http.Response(
            jsonEncode({
              'data': {'id': 'ticket-plain-1', 'status': 'OPEN'}
            }),
            201,
            headers: {'content-type': 'application/json'},
          );
        }
        return http.Response(jsonEncode({'data': []}), 200,
            headers: {'content-type': 'application/json'});
      });
      final provider = EmployeeDataProvider(
        repository: HttpEmployeeRiderRepository(
          client: EmployeeApiClient(httpClient: mock),
        ),
      );
      final screen = IncidentFormScreen(
        title: 'Report an Incident',
        topFields: (_) => const [],
        descriptionLabel: 'Description *',
        descriptionHint: 'Describe what happened...',
        submitLabel: 'Submit Report',
        ticketCategory: 'OTHER',
        ticketSubject: 'Incident',
        attachmentPicker: picker,
      );
      tester.view.physicalSize = const Size(360, 800);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final router = GoRouter(
        initialLocation: '/form',
        routes: [
          GoRoute(path: '/form', builder: (_, __) => screen),
          GoRoute(
            path: AppRoutes.ticketSubmitted,
            builder: (_, __) => const Scaffold(body: Text('LANDED submitted')),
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
      for (var i = 0; i < 8; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      return (requests: requests, provider: provider);
    }

    Future<void> enterDescription(
      WidgetTester tester, {
      String value = 'Something broke',
    }) async {
      await tester.enterText(find.byType(TextField).first, value);
      await tester.pump();
    }

    testWidgets('selecting photos shows thumbnails and count', (tester) async {
      var calls = 0;
      await pumpForm(
        tester,
        picker: () async {
          calls++;
          return AttachmentPickResult(attachments: [_attachment()]);
        },
      );
      await tester.tap(find.byTooltip('Add photos'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      expect(calls, 1);
      expect(find.text('1/5 · JPG, PNG or WEBP · up to 5 MB each'),
          findsOneWidget);
    });

    testWidgets('picker errors surface without losing the form',
        (tester) async {
      await pumpForm(
        tester,
        picker: () async => const AttachmentPickResult(
          error:
              '1 file was skipped (only JPG, PNG or WEBP images up to 5 MB).',
        ),
      );
      await tester.tap(find.byTooltip('Add photos'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      expect(find.textContaining('1 file was skipped'), findsOneWidget);
      expect(find.byType(TextField), findsWidgets);
    });

    testWidgets('attachments can be removed before submit', (tester) async {
      await pumpForm(
        tester,
        picker: () async => AttachmentPickResult(
          attachments: [_attachment(name: 'a.png'), _attachment(name: 'b.png')],
        ),
      );
      await tester.tap(find.byTooltip('Add photos'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      expect(find.text('2/5 · JPG, PNG or WEBP · up to 5 MB each'),
          findsOneWidget);
      await tester.tap(find.byIcon(Icons.close_rounded).first);
      await tester.pump();
      expect(find.text('1/5 · JPG, PNG or WEBP · up to 5 MB each'),
          findsOneWidget);
    });

    testWidgets('submit with attachments sends multipart ticket creation',
        (tester) async {
      final captured = await pumpForm(
        tester,
        picker: () async => AttachmentPickResult(attachments: [_attachment()]),
      );
      await enterDescription(tester);
      await tester.tap(find.byTooltip('Add photos'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      await tester.tap(find.text('Submit Report'));
      for (var i = 0; i < 10; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      final post = captured.requests.lastWhere(
        (r) => r.method == 'POST',
      ) as http.Request;
      expect(post.url.path, endsWith('/corporate/support/tickets'));
      expect(post.headers['content-type'], startsWith('multipart/form-data'));
      final body = utf8.decode(post.bodyBytes, allowMalformed: true);
      expect(body, contains('name="attachments"; filename="photo.png"'));
      expect(body, contains('Something broke'));
      expect(find.text('LANDED submitted'), findsOneWidget);
    });

    testWidgets('submit without attachments keeps legacy JSON endpoint',
        (tester) async {
      final captured = await pumpForm(tester);
      await enterDescription(tester);
      await tester.tap(find.text('Submit Report'));
      for (var i = 0; i < 10; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      final post = captured.requests.lastWhere((r) => r.method == 'POST');
      expect(post.url.path, endsWith('/corporate/me/tickets'));
      expect(post.headers['Content-Type'], 'application/json');
      expect(find.text('LANDED submitted'), findsOneWidget);
    });

    testWidgets('short descriptions are sent to the backend for validation',
        (tester) async {
      final captured = await pumpForm(tester);
      await enterDescription(tester, value: 'no comfort');
      await tester.tap(find.text('Submit Report'));
      for (var i = 0; i < 10; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }

      expect(
        captured.requests.where((request) => request.method == 'POST'),
        hasLength(1),
      );
      expect(
        find.textContaining('Description must be at least 15 characters'),
        findsOneWidget,
      );
    });

    testWidgets('backend rejects a second open ticket', (tester) async {
      final captured = await pumpForm(tester, existingOpenTicket: true);
      await enterDescription(tester);
      await tester.tap(find.text('Submit Report'));
      for (var i = 0; i < 10; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }

      expect(
        captured.requests.where((request) => request.method == 'POST'),
        hasLength(1),
      );
      expect(
        find.textContaining('You already have an open support ticket.'),
        findsOneWidget,
      );
    });
  });
}
