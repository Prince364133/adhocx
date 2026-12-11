import 'dart:async';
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

Switch switchFor(WidgetTester tester, String key) =>
    tester.widget<Switch>(find.byKey(Key('notification-switch-$key')));

Widget buildScreen(EmployeeDataProvider provider) =>
    ChangeNotifierProvider<EmployeeDataProvider>.value(
      value: provider,
      child: MaterialApp(
        theme: AppTheme.lightTheme,
        home: const NotificationPreferencesScreen(),
      ),
    );

EmployeeDataProvider providerWithRemote(
  Map<String, dynamic> remoteData, {
  void Function(Map<String, dynamic>?)? onPatch,
  bool Function(Map<String, dynamic>?)? shouldFailPatch,
  Future<http.Response> Function()? onGet,
}) {
  Map<String, dynamic>? patchBody;
  final mockHttp = MockClient((req) async {
    final path = req.url.path;
    if (req.method == 'PATCH' && path.endsWith('/notifications/preferences')) {
      patchBody = jsonDecode(req.body) as Map<String, dynamic>;
      onPatch?.call(patchBody);
      final status = shouldFailPatch?.call(patchBody) == true ? 500 : 200;
      return http.Response(
        jsonEncode({'data': {}}),
        status,
        headers: {'content-type': 'application/json'},
      );
    }
    if (req.method == 'GET' && path.endsWith('/notifications/preferences')) {
      if (onGet != null) return onGet();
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
    expect(
      switchFor(tester, NotificationPreferencesScreen.keyTripUpdates).value,
      isFalse,
    );
    expect(
      switchFor(tester, NotificationPreferencesScreen.keyScheduleChanges).value,
      isTrue,
    );
    expect(
      switchFor(tester, NotificationPreferencesScreen.keySupportComplaints)
          .value,
      isFalse,
    );
    expect(
      switchFor(tester, NotificationPreferencesScreen.keyPromotional).value,
      isTrue,
    );
    // Safety & SOS is always-on and not toggleable.
    expect(find.text('Always on'), findsOneWidget);
    expect(
        find.byKey(const Key('notification-switch-safetySos')), findsNothing);

    await tester.ensureVisible(
      find.byKey(
        const Key(
          'notification-switch-${NotificationPreferencesScreen.keyPromotional}',
        ),
      ),
    );
    await tester.tap(
      find.byKey(
        const Key(
          'notification-switch-${NotificationPreferencesScreen.keyPromotional}',
        ),
      ),
    );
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
    expect(
      switchFor(tester, NotificationPreferencesScreen.keyTripUpdates).value,
      isTrue,
    );
    expect(
      switchFor(tester, NotificationPreferencesScreen.keyScheduleChanges).value,
      isTrue,
    );
    expect(
      switchFor(tester, NotificationPreferencesScreen.keySupportComplaints)
          .value,
      isTrue,
    );
    expect(
      switchFor(tester, NotificationPreferencesScreen.keyPromotional).value,
      isFalse,
    );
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
    expect(
      switchFor(tester, NotificationPreferencesScreen.keyPromotional).value,
      isFalse,
    );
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
    expect(
      switchFor(tester, NotificationPreferencesScreen.keyScheduleChanges).value,
      isFalse,
    );
    expect(
      switchFor(tester, NotificationPreferencesScreen.keySupportComplaints)
          .value,
      isTrue,
    );
    expect(
      switchFor(tester, NotificationPreferencesScreen.keyTripUpdates).value,
      isFalse,
    );
    expect(
      switchFor(tester, NotificationPreferencesScreen.keyPromotional).value,
      isTrue,
    );
  });

  testWidgets('shows the preference skeleton while remote settings load',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    final remoteResponse = Completer<http.Response>();
    final provider = providerWithRemote(
      {},
      onGet: () => remoteResponse.future,
    );
    useSmallViewport(tester);

    await tester.pumpWidget(buildScreen(provider));
    await tester.pump();

    expect(
      find.byKey(const Key('notification-preferences-skeleton-row-0')),
      findsOneWidget,
    );
    expect(
      find.byKey(const Key('notification-preferences-skeleton-row-4')),
      findsOneWidget,
    );

    remoteResponse.complete(
      http.Response(
        jsonEncode({'data': {}}),
        200,
        headers: {'content-type': 'application/json'},
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Trip updates'), findsOneWidget);
  });

  testWidgets('reverts a failed update and retries the saved choice',
      (tester) async {
    SharedPreferences.setMockInitialValues({});
    var patchCount = 0;
    final provider = providerWithRemote(
      {'promotional': false},
      shouldFailPatch: (_) => patchCount++ == 0,
    );
    useSmallViewport(tester);

    await tester.pumpWidget(buildScreen(provider));
    await tester.pumpAndSettle();

    final productSwitch = find.byKey(
      const Key(
        'notification-switch-${NotificationPreferencesScreen.keyPromotional}',
      ),
    );
    await tester.ensureVisible(productSwitch);
    await tester.tap(productSwitch);
    await tester.pumpAndSettle();

    expect(
        switchFor(tester, NotificationPreferencesScreen.keyPromotional).value,
        isFalse);
    expect(find.text('Could not update this preference. Try again.'),
        findsOneWidget);

    await tester.tap(find.text('Retry'));
    await tester.pumpAndSettle();

    expect(
        switchFor(tester, NotificationPreferencesScreen.keyPromotional).value,
        isTrue);
    expect(find.text('Preference updated'), findsOneWidget);
  });
}
