import 'dart:convert';

import 'package:adhocx_employee/features/profile_settings/profile/manage_emergency_contacts_screen.dart';
import 'package:adhocx_employee/repositories/http_employee_rider_repository.dart';
import 'package:adhocx_employee/services/employee_api_client.dart';
import 'package:adhocx_employee/shared/components/buttons/employee_primary_button.dart';
import 'package:adhocx_employee/shared/services/device_contact_pick.dart';
import 'package:adhocx_employee/shared/services/device_contacts.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

Map<String, String> _jsonHeaders() => {'content-type': 'application/json'};

http.Response _ok(Object data, [int status = 200]) => http.Response(
      jsonEncode({'data': data}),
      status,
      headers: _jsonHeaders(),
    );

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  Finder contactFormSaveButton() => find.descendant(
        of: find.byType(EmergencyContactFormScreen),
        matching: find.byType(EmployeePrimaryButton),
      );

  double compactSheetHeightLimit(WidgetTester tester) =>
      tester.view.physicalSize.height / tester.view.devicePixelRatio * 0.8;

  late GoRouter router;
  late EmployeeDataProvider dataProvider;

  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    final preferences = await SharedPreferences.getInstance();

    // In-memory backend stand-in for the emergency-contacts endpoints.
    final stored = <Map<String, dynamic>>[];
    var nextId = 1;

    final mockHttp = MockClient((req) async {
      final path = req.url.path;
      if (path.endsWith('/corporate/me/emergency-contacts')) {
        if (req.method == 'POST') {
          final body = jsonDecode(req.body) as Map<String, dynamic>;
          final created = <String, dynamic>{
            'id': 'contact-${nextId++}',
            'tenantId': 'tenant-1',
            'employeeId': 'emp-1',
            'name': body['name'],
            'phone': body['phone'],
            'relationship': body['relationship'],
            'createdAt': '2026-11-30T10:00:00.000Z',
            'updatedAt': '2026-11-30T10:00:00.000Z',
          };
          stored.add(created);
          return _ok(created, 201);
        }
        return _ok(List<Map<String, dynamic>>.from(stored));
      }
      final contactMatch =
          RegExp(r'/corporate/me/emergency-contacts/([^/]+)$').firstMatch(path);
      if (contactMatch != null) {
        final id = contactMatch.group(1);
        final index = stored.indexWhere((c) => c['id'] == id);
        if (index == -1) return _ok({'message': 'Not found'}, 404);
        if (req.method == 'PATCH') {
          final body = jsonDecode(req.body) as Map<String, dynamic>;
          stored[index] = {
            ...stored[index],
            if (body['name'] != null) 'name': body['name'],
            if (body['phone'] != null) 'phone': body['phone'],
            if (body['relationship'] != null)
              'relationship': body['relationship'],
          };
          return _ok(stored[index]);
        }
        if (req.method == 'DELETE') {
          stored.removeAt(index);
          return _ok({'id': id, 'deleted': true});
        }
      }
      return _ok(<String, dynamic>{});
    });

    final client = EmployeeApiClient(
      baseUrl: 'https://api.test.adhocx.local/api/v1',
      httpClient: mockHttp,
    );
    dataProvider = EmployeeDataProvider(
      repository: HttpEmployeeRiderRepository(client: client),
      preferences: preferences,
    );

    router = GoRouter(
      initialLocation: '/profile/manage-contacts',
      routes: [
        GoRoute(
          path: '/profile/manage-contacts',
          builder: (_, __) => const ManageEmergencyContactsScreen(),
        ),
        GoRoute(
          path: '/profile/manage-contacts/access',
          builder: (_, __) => const EmergencyContactAccessScreen(),
        ),
        GoRoute(
          path: '/profile/manage-contacts/form',
          builder: (_, state) => EmergencyContactFormScreen(
            args: state.extra is EmergencyContactFormArgs
                ? state.extra as EmergencyContactFormArgs
                : const EmergencyContactFormArgs(),
          ),
        ),
        GoRoute(
          path: '/profile/manage-contacts/access',
          builder: (_, __) => const EmergencyContactAccessScreen(),
        ),
      ],
    );
  });

  tearDown(() {
    debugLoadDeviceContactsOverride = null;
    router.dispose();
    dataProvider.dispose();
  });

  Widget buildApp() {
    return ChangeNotifierProvider<EmployeeDataProvider>.value(
      value: dataProvider,
      child: MaterialApp.router(routerConfig: router),
    );
  }

  testWidgets('shows the 3D empty-state art and available add actions',
      (tester) async {
    await tester.pumpWidget(buildApp());
    await tester.pumpAndSettle();

    expect(
      find.bySemanticsLabel('Emergency contacts illustration'),
      findsOneWidget,
    );
    expect(find.text('Add manually'), findsOneWidget);
    expect(
      find.text('Add from phone contacts'),
      kDeviceContactsSupported ? findsOneWidget : findsNothing,
    );
  });

  testWidgets('adds, edits, and deletes an emergency contact via the backend',
      (tester) async {
    await tester.pumpWidget(buildApp());
    await tester.pumpAndSettle();

    expect(find.text('Add someone you trust'), findsOneWidget);

    await tester.tap(find.text('Add manually'));
    await tester.pumpAndSettle();
    expect(find.byType(BottomSheet), findsOneWidget);
    expect(find.text('Add emergency contact'), findsOneWidget);
    expect(
      tester.getSize(find.byType(BottomSheet)).height,
      lessThan(compactSheetHeightLimit(tester)),
    );
    await tester.enterText(find.byType(TextFormField).at(0), 'Casey Example');
    await tester.enterText(
      find.byType(TextFormField).at(1),
      '98765 43210',
    );
    await tester.tap(find.text('Partner'));
    await tester.tap(contactFormSaveButton());
    await tester.pumpAndSettle();

    expect(find.text('Casey Example'), findsOneWidget);
    expect(find.text('+91 98765 43210'), findsOneWidget);
    expect(find.text('Partner'), findsOneWidget);
    expect(dataProvider.emergencyContacts, hasLength(1));

    await tester.ensureVisible(find.text('Casey Example'));
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.edit_rounded));
    await tester.pumpAndSettle();
    expect(find.byType(BottomSheet), findsOneWidget);
    expect(find.text('Edit emergency contact'), findsOneWidget);
    expect(
      tester.getSize(find.byType(BottomSheet)).height,
      lessThan(compactSheetHeightLimit(tester)),
    );
    await tester.enterText(find.byType(TextFormField).at(0), 'Casey Updated');
    await tester.tap(contactFormSaveButton());
    await tester.pumpAndSettle();

    expect(find.text('Casey Updated'), findsOneWidget);
    expect(find.text('Casey Example'), findsNothing);

    await tester.ensureVisible(find.text('Casey Updated'));
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.edit_rounded));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Remove contact'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Remove'));
    await tester.pumpAndSettle();

    expect(find.text('Add someone you trust'), findsOneWidget);
    expect(dataProvider.emergencyContacts, isEmpty);
  });

  testWidgets('Add Contact opens the phone contact picker on native apps',
      (tester) async {
    if (!kDeviceContactsSupported) return;
    debugLoadDeviceContactsOverride = () async => const [
          DeviceContactPick(name: 'Alex Morgan', phone: '+91 98765 00001'),
        ];

    await tester.pumpWidget(buildApp());
    await tester.pumpAndSettle();
    await tester.tap(find.text('Add from phone contacts'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Continue'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));

    expect(find.text('Select contacts'), findsOneWidget);
    expect(find.text('Alex Morgan'), findsOneWidget);
  });
}
