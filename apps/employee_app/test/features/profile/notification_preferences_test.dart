import 'dart:convert';
import 'package:adhocx_employee/features/profile_settings/notifications/notification_preferences_screen.dart';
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

SwitchListTile tileFor(WidgetTester tester, String title) =>
    tester.widget<SwitchListTile>(
          find.ancestor(
            of: find.text(title),
            matching: find.byType(SwitchListTile),
          ),
        );

Widget buildScreen(EmployeeDataProvider provider) => ChangeNotifierProvider<
    EmployeeDataProvider>.value(
  value: provider,
  child: MaterialApp(
    theme: AppTheme.lightTheme,
    home: const NotificationPreferencesScreen(),
  ),
);

EmployeeDataProvider providerWithRemote(Map<String, dynamic> remoteData,
    {void Function(Map<String, dynamic>?)? onPatch}) {
  Map<String, dynamic>? patchBody;
  final mockHttp = MockClient((req) async {
    final path = req.url.path;
    if (req.method == 'PATCH' &&
        path.endsWith('/notifications/preferences')) {
      patchBody = jsonDecode(req.body) as Map<String, dynamic>;
      onPatch?.call(patchBody);
      return http.Response(
        jsonEncode({'data': {}}),
        200,
        headers: {'content-type': 'application/json'},
      );
    }
    if (req.method == 'GET' && path.endsWith('/notifications/preferences')) {
      return http.Response(
        jsonEncode({'data': remoteData}),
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
      client: EmployeeApiClient(httpClient: mockHttp),
    ),
  );
  addTearDown(provider.dispose);
  return provider;
}

void useSmallViewport(WidgetTester tester) {
  tester.view.physicalSize = const Size(360, 640);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}

void main() {
  testWidgets(
      'hydrates toggles from the backend and PATCHes the backend contract',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    Map<String, dynamic>? patchBody;
    final provider = providerWithRemote(
      {
        'pushEnabled': true,
        'emailEnabled': true,
        'smsEnabled': true,
        'tripAlerts': true,
        'marketingPromos': true,
        'tripUpdates': false,
        'scheduleChanges': true,
        'supportComplaints': false,
        'safetySos': true,
        'promotional': true,
      },
      onPatch: (body) => patchBody = body,
    );
    useSmallViewport(tester);

    await tester.pumpWidget(buildScreen(provider));
    await tester.pumpAndSettle();

    // Backend values hydrated, including the explicit promotional opt-in.
    expect(tileFor(tester, 'Trip Updates').value, isFalse);
    expect(tileFor(tester, 'Schedule Changes').value, isTrue);
    expect(tileFor(tester, 'Support & Complaints').value, isFalse);
    expect(tileFor(tester, 'Promotional Updates').value, isTrue);
    // Safety & SOS is always-on and not toggleable.
    expect(tileFor(tester, 'Safety & SOS').onChanged, isNull);

    await tester.tap(find.text('Promotional Updates'));
    await tester.pumpAndSettle();

    expect(patchBody, isNotNull);
    expect(patchBody!['promotional'], isFalse);
    expect(patchBody!.containsKey('marketingPromos'), isFalse);
    expect(patchBody!['tripUpdates'], isFalse);
    expect(patchBody!['scheduleChanges'], isTrue);
    expect(patchBody!['supportComplaints'], isFalse);
    expect(patchBody!['safetySos'], isTrue);
  });

  testWidgets(
      'keeps OFF default and local prefs when the backend omits new fields',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    // Older API shape: channel fields only, marketingPromos defaults true on
    // the backend, and none of the per-category fields are returned.
    final provider = providerWithRemote({
      'pushEnabled': true,
      'emailEnabled': true,
      'smsEnabled': true,
      'tripAlerts': true,
      'marketingPromos': true,
      'quietHoursStart': null,
      'quietHoursEnd': null,
    });
    useSmallViewport(tester);

    await tester.pumpWidget(buildScreen(provider));
    await tester.pumpAndSettle();

    // Local defaults preserved: categories ON, promotional OFF — the backend's
    // marketingPromos=true must not flip the promotional toggle on.
    expect(tileFor(tester, 'Trip Updates').value, isTrue);
    expect(tileFor(tester, 'Schedule Changes').value, isTrue);
    expect(tileFor(tester, 'Support & Complaints').value, isTrue);
    expect(tileFor(tester, 'Promotional Updates').value, isFalse);
  });

  testWidgets(
      'honours an explicit promotional opt-out even when marketingPromos is true',
      (tester) async {
    SharedPreferences.setMockInitialValues({
      NotificationPreferencesScreen.keyPromotional: true,
    });
    final provider = providerWithRemote({
      'pushEnabled': true,
      'emailEnabled': true,
      'smsEnabled': true,
      'tripAlerts': true,
      'marketingPromos': true,
      'tripUpdates': true,
      'scheduleChanges': true,
      'supportComplaints': true,
      'safetySos': true,
      'promotional': false,
    });
    useSmallViewport(tester);

    await tester.pumpWidget(buildScreen(provider));
    await tester.pumpAndSettle();

    // Explicit server value wins over the stale local cache.
    expect(tileFor(tester, 'Promotional Updates').value, isFalse);
  });

  testWidgets(
      'preserves local preferences for fields the backend does not return',
      (tester) async {
    SharedPreferences.setMockInitialValues({
      NotificationPreferencesScreen.keyTripUpdates: false,
      NotificationPreferencesScreen.keyPromotional: true,
    });
    final provider = providerWithRemote({
      'pushEnabled': true,
      'emailEnabled': true,
      'smsEnabled': true,
      'tripAlerts': true,
      'marketingPromos': true,
      // Partial response: promotional/tripUpdates absent or null.
      'scheduleChanges': false,
      'supportComplaints': true,
      'safetySos': true,
      'promotional': null,
    });
    useSmallViewport(tester);

    await tester.pumpWidget(buildScreen(provider));
    await tester.pumpAndSettle();

    // Present fields adopt server values; absent/null fields keep local state.
    expect(tileFor(tester, 'Schedule Changes').value, isFalse);
    expect(tileFor(tester, 'Support & Complaints').value, isTrue);
    expect(tileFor(tester, 'Trip Updates').value, isFalse);
    expect(tileFor(tester, 'Promotional Updates').value, isTrue);
  });
}
