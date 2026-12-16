import 'package:adhocx_employee/models/employee_user.dart';
import 'package:adhocx_employee/repositories/employee_auth_repository.dart';
import 'package:adhocx_employee/repositories/http_employee_rider_repository.dart';
import 'package:adhocx_employee/services/employee_api_client.dart';
import 'package:adhocx_employee/services/notification_realtime_client.dart';
import 'package:adhocx_employee/state/employee_auth_provider.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/widgets/notification_realtime_listener.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

class _StubEmployeeAuthRepository implements EmployeeAuthRepository {
  @override
  Future<EmployeeUser?> getCurrentUser() async => null;

  @override
  Future<EmployeeUser> loginWithPassword({
    required String identifier,
    required String password,
  }) =>
      throw UnimplementedError();

  @override
  Future<void> sendOtp(String mobileNumber) async {}

  @override
  Future<EmployeeUser> verifyOtp({
    required String mobileNumber,
    required String otp,
  }) =>
      throw UnimplementedError();

  @override
  Future<EmployeeUser> authenticateWithSso(String companyEmail) =>
      throw UnimplementedError();

  @override
  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  }) async {}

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
  Future<void> signOut() async {}

  @override
  Future<void> deleteAccount() async {}
}

class _SpyEmployeeRiderRepository extends HttpEmployeeRiderRepository {
  int nextTripCalls = 0;
  int scheduleCalls = 0;
  int notificationsCalls = 0;
  int noShowsCalls = 0;
  int noShowStatusCalls = 0;
  int trackingCalls = 0;

  @override
  Future<Map<String, dynamic>> getNextTrip() async {
    nextTripCalls++;
    return {'hasActiveTrip': true, 'stopId': 'stop-1', 'boardingOtp': '4321'};
  }

  @override
  Future<Map<String, dynamic>> getSchedule({
    String? startDate,
    String? endDate,
  }) async {
    scheduleCalls++;
    return {'trips': []};
  }

  @override
  Future<List<dynamic>> getNotifications() async {
    notificationsCalls++;
    return const [];
  }

  @override
  Future<Map<String, dynamic>> getNoShows({int? limit, int? offset}) async {
    noShowsCalls++;
    return {'count': 1, 'monthlyCount': 1, 'history': []};
  }

  @override
  Future<Map<String, dynamic>> getNoShowStatus() async {
    noShowStatusCalls++;
    return {'count': 1, 'monthlyCount': 1, 'history': []};
  }

  @override
  Future<Map<String, dynamic>> getTripTracking(String tripId) async {
    trackingCalls++;
    return {'stopId': tripId};
  }
}

void main() {
  testWidgets(
      'NotificationRealtimeListener refreshes active trip, schedule, OTP & no-shows on live events',
      (tester) async {
    final messengerKey = GlobalKey<ScaffoldMessengerState>();
    final repo = _SpyEmployeeRiderRepository();
    final dataProvider = EmployeeDataProvider(repository: repo);
    final authProvider =
        EmployeeAuthProvider(repository: _StubEmployeeAuthRepository());
    await authProvider.ensureSessionChecked();

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          Provider<EmployeeApiClient>(
            create: (_) =>
                EmployeeApiClient(baseUrl: 'https://api.example.com'),
          ),
          ChangeNotifierProvider<EmployeeAuthProvider>.value(
            value: authProvider,
          ),
          ChangeNotifierProvider<EmployeeDataProvider>.value(
            value: dataProvider,
          ),
        ],
        child: MaterialApp(
          scaffoldMessengerKey: messengerKey,
          home: NotificationRealtimeListener(
            scaffoldMessengerKey: messengerKey,
            child: const Scaffold(body: Text('Home')),
          ),
        ),
      ),
    );

    final state = tester.state<NotificationRealtimeListenerState>(
      find.byType(NotificationRealtimeListener),
    );

    // 1) CAB_ASSIGNED with boardingOtp refreshes nextTrip + schedule + notifications & pops PIN snackbar
    state.handleRealtimeEvent(
      const EmployeeRealtimeEvent(
        channel: 'user:u-emp-1',
        event: 'CAB_ASSIGNED',
        payload: {'routeId': 'r-1', 'boardingOtp': '4321'},
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));

    expect(repo.nextTripCalls, 1);
    expect(repo.scheduleCalls, 1);
    expect(repo.notificationsCalls, 1);
    expect(find.text('Cab Assigned'), findsOneWidget);
    expect(find.textContaining('4321'), findsOneWidget);

    messengerKey.currentState?.clearSnackBars();
    await tester.pumpAndSettle();

    // 2) RIDE_NO_SHOW also refreshes no-show status/history + shows reason
    state.handleRealtimeEvent(
      const EmployeeRealtimeEvent(
        channel: 'user:u-emp-1',
        event: 'RIDE_NO_SHOW',
        payload: {'reason': 'Employee did not answer gate call'},
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));

    expect(repo.nextTripCalls, 2);
    expect(repo.scheduleCalls, 2);
    expect(repo.noShowsCalls, 1);
    expect(repo.noShowStatusCalls, 1);
    expect(find.text('Marked as No-Show'), findsOneWidget);
    expect(find.textContaining('Employee did not answer gate call'),
        findsOneWidget);

    messengerKey.currentState?.clearSnackBars();
    await tester.pumpAndSettle();

    // 3) LOGOUT_AUTO_CANCELLED_ON_NO_SHOW refreshes schedule & surfaces return cancellation
    state.handleRealtimeEvent(
      const EmployeeRealtimeEvent(
        channel: 'employee:emp-1',
        event: 'LOGOUT_AUTO_CANCELLED_ON_NO_SHOW',
        payload: {'logoutRequestId': 'req-out-1'},
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));

    expect(repo.nextTripCalls, 3);
    expect(repo.scheduleCalls, 3);
    expect(find.text('Return Trip Automatically Cancelled'), findsOneWidget);
  });

  testWidgets(
      'arrival alert shows assigned details, dedupes and opens the trip',
      (tester) async {
    final messengerKey = GlobalKey<ScaffoldMessengerState>();
    final repo = _SpyEmployeeRiderRepository();
    final dataProvider = EmployeeDataProvider(repository: repo);
    final authProvider =
        EmployeeAuthProvider(repository: _StubEmployeeAuthRepository());
    await authProvider.ensureSessionChecked();
    var openedTrip = false;

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          Provider<EmployeeApiClient>(
            create: (_) =>
                EmployeeApiClient(baseUrl: 'https://api.example.com'),
          ),
          ChangeNotifierProvider<EmployeeAuthProvider>.value(
            value: authProvider,
          ),
          ChangeNotifierProvider<EmployeeDataProvider>.value(
            value: dataProvider,
          ),
        ],
        child: MaterialApp(
          scaffoldMessengerKey: messengerKey,
          home: NotificationRealtimeListener(
            scaffoldMessengerKey: messengerKey,
            onOpenTrip: (_) async {
              openedTrip = true;
            },
            child: const Scaffold(body: Text('Home')),
          ),
        ),
      ),
    );

    final state = tester.state<NotificationRealtimeListenerState>(
      find.byType(NotificationRealtimeListener),
    );
    const arrival = EmployeeRealtimeEvent(
      channel: 'user:u-emp-1',
      event: 'CAB_ARRIVED_AT_STOP',
      payload: {
        'routeId': 'route-1',
        'stopId': 'stop-1',
        'driverName': 'Ravi Kumar',
        'vehicleModel': 'Dzire',
        'vehicleNumber': 'TS09AB1234',
        'dwellSeconds': 180,
      },
    );
    state.handleRealtimeEvent(arrival);
    await tester.pump();
    await tester.pumpAndSettle();

    expect(
      find.text('Your driver has arrived at your pickup location!'),
      findsOneWidget,
    );
    expect(find.textContaining('Ravi Kumar'), findsOneWidget);
    expect(find.textContaining('TS09AB1234'), findsOneWidget);
    expect(find.text('Open trip'), findsOneWidget);
    expect(find.text('Dismiss'), findsOneWidget);

    state.handleRealtimeEvent(
      const EmployeeRealtimeEvent(
        channel: 'user:u-emp-1',
        event: 'NEW_NOTIFICATION',
        payload: {
          'title': 'Your driver has arrived at your pickup location!',
          'data': {
            'action': 'CORPORATE_RIDE_ARRIVED',
            'routeId': 'route-1',
            'stopId': 'stop-1',
          },
        },
      ),
    );
    await tester.pump();
    expect(
      find.text('Your driver has arrived at your pickup location!'),
      findsOneWidget,
    );

    await tester.ensureVisible(find.text('Open trip'));
    await tester.tap(find.text('Open trip'));
    await tester.pump();
    expect(openedTrip, isTrue);
  });
}
