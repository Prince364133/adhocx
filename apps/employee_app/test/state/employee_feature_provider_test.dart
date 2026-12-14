import 'dart:convert';

import 'package:adhocx_employee/models/employee_user.dart';
import 'package:adhocx_employee/repositories/employee_auth_repository.dart';
import 'package:adhocx_employee/repositories/http_employee_rider_repository.dart';
import 'package:adhocx_employee/services/employee_api_client.dart';
import 'package:adhocx_employee/state/employee_auth_provider.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/state/employee_feature_provider.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

Map<String, String> _jsonHeaders() => {'content-type': 'application/json'};

http.Response _ok(Object data, [int status = 200]) => http.Response(
      jsonEncode({'data': data}),
      status,
      headers: _jsonHeaders(),
    );

class _FakeAuthRepository implements EmployeeAuthRepository {
  EmployeeUser? sessionUser;

  static final user = EmployeeUser(
    id: 'emp-1',
    employeeId: 'E1001',
    fullName: 'Test Employee',
    organization: 'AdhocX',
    office: 'HYD-01',
    email: 'emp@example.com',
    phone: '9999999999',
    isTransportEligible: true,
    createdAt: DateTime.utc(2024),
  );

  @override
  Future<EmployeeUser?> getCurrentUser() async => sessionUser;

  @override
  Future<void> sendOtp(String mobileNumber) async {}

  @override
  Future<EmployeeUser> verifyOtp({
    required String mobileNumber,
    required String otp,
  }) async =>
      user;

  @override
  Future<EmployeeUser> loginWithPassword({
    required String identifier,
    required String password,
  }) async =>
      user;

  @override
  Future<EmployeeUser> authenticateWithSso(String companyEmail) async => user;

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
  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  }) async {}

  @override
  Future<void> setPassword({required String password}) async {}

  @override
  Future<void> signOut() async {}

  @override
  Future<void> deleteAccount() async {}
}

/// Builds the provider trio wired the same way as `main.dart`, with a
/// controllable auth provider and an in-memory backend stub.
Future<
    ({
      EmployeeFeatureProvider features,
      EmployeeDataProvider data,
      EmployeeAuthProvider auth
    })> _createAuthenticatedHarness({
  required MockClient mockHttp,
  EmployeeUser? sessionUser,
}) async {
  SharedPreferences.setMockInitialValues({});
  final preferences = await SharedPreferences.getInstance();
  final client = EmployeeApiClient(
    baseUrl: 'https://api.test.adhocx.local/api/v1',
    httpClient: mockHttp,
  );
  final data = EmployeeDataProvider(
    repository: HttpEmployeeRiderRepository(client: client),
  );
  final authRepository = _FakeAuthRepository()..sessionUser = sessionUser;
  final auth = EmployeeAuthProvider(repository: authRepository);
  final features = EmployeeFeatureProvider(
    preferences: preferences,
    dataProvider: data,
    authProvider: auth,
  );
  return (features: features, data: data, auth: auth);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('no-show count comes from the server and is not seeded from preferences',
      () async {
    SharedPreferences.setMockInitialValues({
      'employee_feature_no_show_v1':
          '{"count":2,"history":[{"number":1}],"reactivationStatus":"APPROVED"}',
    });
    final preferences = await SharedPreferences.getInstance();
    final provider = EmployeeFeatureProvider(preferences: preferences);
    await Future<void>.delayed(const Duration(milliseconds: 20));
    expect(provider.noShowCount, 0);
    expect(provider.noShowHistory, isEmpty);

    provider.syncNoShowSnapshotFromServer(
      count: 3,
      limit: 3,
      history: [
        {
          'number': 3,
          'tripType': 'Evening Logout',
          'tripReference': 'AX-LG-TEST',
        },
      ],
    );
    expect(provider.noShowCount, 3);
    expect(provider.transportationBlocked, isTrue);
    expect(provider.noShowHistory.single['tripType'], 'Evening Logout');
  });

  test('missing no-show limit stays unconfigured instead of defaulting',
      () async {
    SharedPreferences.setMockInitialValues({});
    final preferences = await SharedPreferences.getInstance();
    final provider = EmployeeFeatureProvider(preferences: preferences);
    await Future<void>.delayed(const Duration(milliseconds: 20));

    provider.syncNoShowSnapshotFromServer(count: 3, history: [], limit: 3);
    expect(provider.noShowLimit, 3);

    provider.syncNoShowSnapshotFromServer(count: 3, history: []);

    expect(provider.noShowLimit, isNull);
    expect(provider.transportationBlocked, isFalse);
  });

  test('manager request data is populated from the backend summary', () async {
    SharedPreferences.setMockInitialValues({});
    final preferences = await SharedPreferences.getInstance();
    final provider = EmployeeFeatureProvider(preferences: preferences);
    await Future<void>.delayed(const Duration(milliseconds: 20));
    expect(provider.noShowCount, 0);
    expect(provider.transportationBlocked, isFalse);
    expect(provider.noShowHistory, isEmpty);
    expect(provider.addressRequests, isEmpty);
    expect(provider.registeredAddress.fullAddress, isEmpty);

    provider.updateManagerRequestSummary({
      'consecutiveNoShowCount': 3,
      'noShowHistory': [
        {'number': 3, 'status': 'Confirmed'},
      ],
      'accessBlocked': true,
      'idUnblockRequest': {'status': 'PENDING'},
      'registeredAddress': '12 Main Street',
      'addressRequests': [
        {'status': 'PENDING', 'proposedAddress': '13 Main Street'},
      ],
    });
    expect(provider.noShowCount, 3);
    expect(provider.transportationBlocked, isTrue);
    expect(provider.reactivationStatus, 'PENDING');
    expect(provider.addressRequests.single['status'], 'PENDING');
    expect(provider.registeredAddress.fullAddress, '12 Main Street');
  });

  test(
      'no-show status syncs from backend; approval restores access without resetting the count',
      () async {
    SharedPreferences.setMockInitialValues({});
    final preferences = await SharedPreferences.getInstance();

    // In-memory backend stand-in for the no-show endpoints.
    var monthlyCount = 3;
    var blocked = true;
    String reactivationStatus = 'NONE';
    String? decisionRemarks;
    final submittedReasons = <String>[];

    Map<String, dynamic> noShowPayload() => {
          'monthKey': '2026-11',
          'monthlyCount': monthlyCount,
          'limit': 3,
          'blocked': blocked,
          'history': List.generate(
              monthlyCount,
              (i) => {
                    'id': 'stop-$i',
                    'date': '2026-11-2${i + 0}',
                    'time': '08:1$i',
                    'tripType': 'PICKUP',
                    'direction': 'LOGIN',
                    'routeId': 'route-$i',
                    'shiftDate': '2026-11-2${i + 0}',
                    'reason': null,
                    'status': 'NO_SHOW',
                  }),
          'reactivation': reactivationStatus == 'NONE'
              ? null
              : {
                  'id': 'react-1',
                  'monthKey': '2026-11',
                  'reason': 'Travel was disrupted by floods',
                  'status': reactivationStatus,
                  'decisionRemarks': decisionRemarks,
                  'decidedAt': reactivationStatus == 'PENDING'
                      ? null
                      : '2026-11-30T12:00:00.000Z',
                  'createdAt': '2026-11-30T10:00:00.000Z',
                },
        };

    final mockHttp = MockClient((req) async {
      final path = req.url.path;
      if (path.endsWith('/corporate/me/no-shows')) {
        return _ok(noShowPayload());
      }
      if (path.endsWith('/corporate/me/no-show-reactivation')) {
        if (req.method == 'POST') {
          final body = jsonDecode(req.body) as Map<String, dynamic>;
          submittedReasons.add(body['reason']?.toString() ?? '');
          reactivationStatus = 'PENDING';
          return _ok(noShowPayload()['reactivation'], 201);
        }
      }
      return _ok(<String, dynamic>{});
    });

    final client = EmployeeApiClient(
      baseUrl: 'https://api.test.adhocx.local/api/v1',
      httpClient: mockHttp,
    );
    final dataProvider = EmployeeDataProvider(
      repository: HttpEmployeeRiderRepository(client: client),
    );
    final provider = EmployeeFeatureProvider(
      preferences: preferences,
      dataProvider: dataProvider,
    );
    await Future<void>.delayed(const Duration(milliseconds: 80));

    // Backend state is mirrored: real count, block flag and history.
    expect(provider.noShowCount, 3);
    expect(provider.noShowLimit, 3);
    expect(provider.transportationBlocked, isTrue);
    expect(provider.noShowHistory, hasLength(3));
    expect(provider.noShowHistory.first['tripType'], 'Morning Pickup');
    expect(provider.reactivationStatus, isNull);

    // Submitting a reactivation hits the backend, not local simulation.
    await provider.submitReactivation('Travel was disrupted by floods');
    expect(submittedReasons, ['Travel was disrupted by floods']);
    await Future<void>.delayed(const Duration(milliseconds: 20));
    expect(provider.reactivationStatus, 'PENDING');

    // Manager approves at count 3: eligibility restored but the displayed
    // monthly count is preserved (and can grow past the limit).
    blocked = false;
    monthlyCount = 4;
    reactivationStatus = 'APPROVED';
    decisionRemarks = 'Verified with ops';
    await dataProvider.loadNoShowStatus(force: true);
    await Future<void>.delayed(const Duration(milliseconds: 20));

    expect(provider.noShowCount, 4);
    expect(provider.transportationBlocked, isFalse);
    expect(provider.reactivationStatus, 'APPROVED');
    expect(provider.reactivationRemarks, 'Verified with ops');
    expect(provider.noShowHistory, hasLength(4));

    provider.dispose();
    dataProvider.dispose();
  });

  test(
      'address request submits to backend, stays pending, and reflects manager decisions',
      () async {
    SharedPreferences.setMockInitialValues({});
    final preferences = await SharedPreferences.getInstance();

    // In-memory backend stand-in for the address-request + profile endpoints.
    final storedRequests = <Map<String, dynamic>>[];
    var registeredAddressText = 'Kukatpally, Hyderabad';
    final submittedBodies = <Map<String, dynamic>>[];

    final mockHttp = MockClient((req) async {
      final path = req.url.path;
      if (path.endsWith('/corporate/me/address-requests')) {
        if (req.method == 'POST') {
          final body = jsonDecode(req.body) as Map<String, dynamic>;
          submittedBodies.add(body);
          final created = <String, dynamic>{
            'id': 'req-${storedRequests.length + 1}',
            'tenantId': 'tenant-1',
            'employeeId': 'emp-1',
            'status': 'PENDING',
            'previousAddress': registeredAddressText,
            'proposedAddress': body['addressText'],
            'reason': body['reason'],
            'createdAt': '2026-11-30T10:00:00.000Z',
            'decidedAt': null,
            'rejectionReason': null,
          };
          storedRequests.add(created);
          return _ok(created, 201);
        }
        return _ok(List<Map<String, dynamic>>.from(storedRequests));
      }
      if (path.endsWith('/corporate/me/locations')) {
        return _ok({
          'locations': [
            {
              'id': 'loc-1',
              'addressText': registeredAddressText,
              'isDefault': true,
            },
          ],
          'defaultPickupLocation': {
            'addressText': registeredAddressText,
            'latitude': 17.49,
            'longitude': 78.39,
          },
        });
      }
      if (path.endsWith('/corporate/me')) {
        return _ok({
          'defaultPickupLocation': {
            'addressText': registeredAddressText,
            'latitude': 17.49,
            'longitude': 78.39,
          },
        });
      }
      return _ok(<String, dynamic>{});
    });

    final client = EmployeeApiClient(
      baseUrl: 'https://api.test.adhocx.local/api/v1',
      httpClient: mockHttp,
    );
    final dataProvider = EmployeeDataProvider(
      repository: HttpEmployeeRiderRepository(client: client),
    );
    final provider = EmployeeFeatureProvider(
      preferences: preferences,
      dataProvider: dataProvider,
    );
    await Future<void>.delayed(const Duration(milliseconds: 50));

    // Registered address comes from the backend profile.
    await dataProvider.loadProfile(force: true);
    await Future<void>.delayed(const Duration(milliseconds: 20));
    final original = provider.registeredAddress.fullAddress;
    expect(original, 'Kukatpally, Hyderabad');

    // 1) Submit a request: stored as PENDING, registered address untouched.
    const proposed = EmployeeAddress(
      houseNumber: '99',
      locality: 'Miyapur',
      city: 'Hyderabad',
      state: 'Telangana',
      pinCode: '500049',
    );
    await provider.submitAddressRequest(
      proposedAddress: proposed,
      reason: 'Moved closer to the office.',
    );

    expect(submittedBodies, hasLength(1));
    expect(provider.addressRequests, hasLength(1));
    expect(provider.addressRequests.last['status'], 'PENDING');
    expect(
        provider.addressRequests.last['proposedAddress'], proposed.fullAddress);
    expect(provider.registeredAddress.fullAddress, original);

    // A second submission is blocked while one is pending.
    await provider.submitAddressRequest(
      proposedAddress: proposed,
      reason: 'Duplicate attempt.',
    );
    expect(submittedBodies, hasLength(1));

    // 2) Manager rejects: status + reason surface, address unchanged.
    storedRequests[0]['status'] = 'REJECTED';
    storedRequests[0]['decidedAt'] = '2026-11-30T11:00:00.000Z';
    storedRequests[0]['rejectionReason'] = 'Address could not be verified';
    await dataProvider.loadAddressRequests(force: true);
    await Future<void>.delayed(const Duration(milliseconds: 20));

    expect(provider.addressRequests.last['status'], 'REJECTED');
    expect(provider.addressRequests.last['remarks'],
        'Address could not be verified');
    expect(provider.addressRequests.last['decisionDate'], '2026-11-30');
    expect(provider.registeredAddress.fullAddress, original);

    // 3) Manager approves a new request: address updates only after the
    //    employee profile is refreshed from the backend.
    const second = EmployeeAddress(
      houseNumber: '12',
      building: 'Lakeview Residency',
      locality: 'Miyapur',
      city: 'Hyderabad',
      state: 'Telangana',
      pinCode: '500049',
    );
    await provider.submitAddressRequest(
      proposedAddress: second,
      reason: 'Verified relocation near office.',
    );
    expect(provider.addressRequests.last['status'], 'PENDING');

    storedRequests[1]['status'] = 'APPROVED';
    storedRequests[1]['decidedAt'] = '2026-11-30T12:00:00.000Z';
    registeredAddressText = 'Miyapur, Hyderabad';
    await dataProvider.loadAddressRequests(force: true);
    await dataProvider.loadProfile(force: true);
    await dataProvider.loadLocations(force: true);
    await Future<void>.delayed(const Duration(milliseconds: 20));

    expect(provider.addressRequests.last['status'], 'APPROVED');
    expect(provider.registeredAddress.fullAddress, 'Miyapur, Hyderabad');

    provider.dispose();
    dataProvider.dispose();
  });

  test('only one pickup point is selected and confirmation is persisted',
      () async {
    SharedPreferences.setMockInitialValues({});
    final preferences = await SharedPreferences.getInstance();
    final mockHttp = MockClient((req) async {
      if (req.url.path.endsWith('/corporate/me/locations')) {
        return _ok({
          'locations': [
            {
              'id': 'gateway',
              'addressText': 'Gateway',
              'latitude': 17.4,
              'longitude': 78.4
            },
            {
              'id': 'mall',
              'addressText': 'Mall',
              'latitude': 17.41,
              'longitude': 78.41
            },
          ],
          'defaultPickupLocation': {
            'addressText': 'Gateway',
            'latitude': 17.4,
            'longitude': 78.4,
          },
        });
      }
      return _ok(<String, dynamic>{});
    });
    final client = EmployeeApiClient(
      baseUrl: 'https://api.test.adhocx.local/api/v1',
      httpClient: mockHttp,
    );
    final dataProvider = EmployeeDataProvider(
      repository: HttpEmployeeRiderRepository(client: client),
    );
    final provider = EmployeeFeatureProvider(
      preferences: preferences,
      dataProvider: dataProvider,
    );
    await Future<void>.delayed(const Duration(milliseconds: 80));

    expect(provider.nearbyPickupPoints.map((p) => p.id),
        containsAll(['gateway', 'mall']));

    provider.selectPickupPoint('gateway');
    expect(provider.selectedPickupPoint?.id, 'gateway');

    provider.selectPickupPoint('mall');
    expect(provider.selectedPickupPoint?.id, 'mall');
    await provider.confirmPickupPoint();
    expect(provider.confirmedPickupPoint?.id, 'mall');

    // The confirmed selection survives provider re-creation via prefs.
    final restored = EmployeeFeatureProvider(
      preferences: preferences,
      dataProvider: dataProvider,
    );
    await Future<void>.delayed(const Duration(milliseconds: 80));
    expect(restored.confirmedPickupPointId, 'mall');

    provider.dispose();
    restored.dispose();
    dataProvider.dispose();
  });

  test('backend sync is deferred until authentication, then populates state',
      () async {
    var locationsCalls = 0;
    var noShowCalls = 0;
    final mockHttp = MockClient((req) async {
      final path = req.url.path;
      if (path.endsWith('/corporate/me/locations')) {
        locationsCalls++;
        return _ok({
          'locations': [
            {'id': 'loc-1', 'addressText': 'Pickup A'},
          ],
          'defaultPickupLocation': {'addressText': 'Pickup A'},
        });
      }
      if (path.endsWith('/corporate/me/no-shows')) {
        noShowCalls++;
        return _ok({
          'monthKey': '2026-11',
          'monthlyCount': 2,
          'limit': 3,
          'blocked': false,
          'history': [],
          'reactivation': null,
        });
      }
      if (path.endsWith('/corporate/me')) {
        return _ok({
          'defaultPickupLocation': {'addressText': 'Backend Address'},
        });
      }
      return _ok(<String, dynamic>{});
    });

    final harness = await _createAuthenticatedHarness(
      mockHttp: mockHttp,
      sessionUser: null,
    );
    final features = harness.features;
    await Future<void>.delayed(const Duration(milliseconds: 80));

    // Signed out: no backend calls were made for feature domains.
    expect(locationsCalls, 0);
    expect(noShowCalls, 0);
    expect(features.isLoading, isTrue);

    // Login edge triggers the sync.
    harness.auth.updateCurrentUser(_FakeAuthRepository.user);
    await Future<void>.delayed(const Duration(milliseconds: 120));

    expect(locationsCalls, greaterThan(0));
    expect(noShowCalls, greaterThan(0));
    expect(features.isLoading, isFalse);
    expect(features.noShowCount, 2);
    expect(features.nearbyPickupPoints.map((p) => p.id), ['loc-1']);

    // Registered address mirrors the backend profile once it loads.
    await harness.data.loadProfile(force: true);
    await Future<void>.delayed(const Duration(milliseconds: 30));
    expect(features.registeredAddress.fullAddress, 'Backend Address');

    features.dispose();
    harness.data.dispose();
    harness.auth.dispose();
  });

  test('logout clears employee state and a new login resyncs fresh data',
      () async {
    var monthlyCount = 3;
    final mockHttp = MockClient((req) async {
      final path = req.url.path;
      if (path.endsWith('/corporate/me/no-shows')) {
        return _ok({
          'monthKey': '2026-11',
          'monthlyCount': monthlyCount,
          'limit': 3,
          'blocked': monthlyCount >= 3,
          'history': [],
          'reactivation': null,
        });
      }
      if (path.endsWith('/corporate/me/locations')) {
        return _ok({
          'locations': [
            {'id': 'loc-1', 'addressText': 'Pickup A'},
          ],
        });
      }
      return _ok(<String, dynamic>{});
    });

    final harness = await _createAuthenticatedHarness(
      mockHttp: mockHttp,
      sessionUser: _FakeAuthRepository.user,
    );
    final features = harness.features;
    await Future<void>.delayed(const Duration(milliseconds: 120));

    expect(features.noShowCount, 3);
    expect(features.transportationBlocked, isTrue);
    expect(features.nearbyPickupPoints, isNotEmpty);

    // Logout: employee-scoped state is cleared and marked unsynced.
    await harness.auth.signOut();
    await Future<void>.delayed(const Duration(milliseconds: 50));

    expect(features.noShowCount, 0);
    expect(features.transportationBlocked, isFalse);
    expect(features.nearbyPickupPoints, isEmpty);
    expect(features.registeredAddress.fullAddress, isEmpty);
    expect(features.isLoading, isTrue);

    // A different employee logs in: fresh sync replaces cleared state.
    monthlyCount = 0;
    harness.auth.updateCurrentUser(_FakeAuthRepository.user);
    await Future<void>.delayed(const Duration(milliseconds: 120));

    expect(features.isLoading, isFalse);
    expect(features.noShowCount, 0);
    expect(features.transportationBlocked, isFalse);
    expect(features.nearbyPickupPoints.map((p) => p.id), ['loc-1']);

    features.dispose();
    harness.data.dispose();
    harness.auth.dispose();
  });

  test('partial sync failure exposes per-domain flags and retry recovers',
      () async {
    var failNoShows = true;
    var failLocations = true;
    final mockHttp = MockClient((req) async {
      final path = req.url.path;
      if (path.endsWith('/corporate/me/no-shows')) {
        if (failNoShows) return http.Response('boom', 500);
        return _ok({
          'monthKey': '2026-11',
          'monthlyCount': 1,
          'limit': 3,
          'blocked': false,
          'history': [],
          'reactivation': null,
        });
      }
      if (path.endsWith('/corporate/me/locations')) {
        if (failLocations) return http.Response('boom', 500);
        return _ok({
          'locations': [
            {'id': 'loc-1', 'addressText': 'Pickup A'},
          ],
        });
      }
      return _ok(<String, dynamic>{});
    });

    final harness = await _createAuthenticatedHarness(
      mockHttp: mockHttp,
      sessionUser: _FakeAuthRepository.user,
    );
    final features = harness.features;
    await Future<void>.delayed(const Duration(milliseconds: 120));

    expect(features.isLoading, isFalse);
    expect(features.noShowSyncFailed, isTrue);
    expect(features.pickupSyncFailed, isTrue);
    expect(features.addressRequestsSyncFailed, isFalse);

    // Backend recovers; a manual refresh clears both failure flags.
    failNoShows = false;
    failLocations = false;
    await features.refreshBackendState();
    await Future<void>.delayed(const Duration(milliseconds: 50));

    expect(features.noShowSyncFailed, isFalse);
    expect(features.pickupSyncFailed, isFalse);
    expect(features.noShowCount, 1);
    expect(features.nearbyPickupPoints.map((p) => p.id), ['loc-1']);

    features.dispose();
    harness.data.dispose();
    harness.auth.dispose();
  });

  test(
      'manager address requests merge cleanly and do not clobber monthly no-show status',
      () async {
    final recordedNoShowQueries = <Map<String, String>>[];
    final mockHttp = MockClient((req) async {
      final path = req.url.path;
      if (path.endsWith('/corporate/me/no-shows')) {
        recordedNoShowQueries
            .add(Map<String, String>.from(req.url.queryParameters));
        return _ok({
          'monthKey': '2026-12',
          'monthlyCount': 1,
          'limit': 3,
          'blocked': false,
          'history': [],
          'reactivation': null,
        });
      }
      if (path.endsWith('/corporate/me/address-requests')) {
        return _ok([
          {
            'id': 'self-1',
            'status': 'APPROVED',
            'previousAddress': 'Old St',
            'proposedAddress': 'New St',
            'createdAt': '2026-12-01T00:00:00.000Z',
          },
        ]);
      }
      if (path.endsWith('/corporate/me/locations')) {
        return _ok({'locations': []});
      }
      return _ok(<String, dynamic>{});
    });

    final harness = await _createAuthenticatedHarness(
      mockHttp: mockHttp,
      sessionUser: _FakeAuthRepository.user,
    );
    final features = harness.features;
    await Future<void>.delayed(const Duration(milliseconds: 120));
    recordedNoShowQueries.clear();
    await harness.data.loadNoShows(force: true);

    // Default getNoShows() call omits limit/offset so API uses CorporateNoShowService.
    expect(recordedNoShowQueries, isNotEmpty);
    expect(recordedNoShowQueries.first, isEmpty);

    features.updateManagerRequestSummary({
      'consecutiveNoShowCount': 9,
      'accessBlocked': true,
      'addressRequests': [
        {
          'id': 'mgr-1',
          'status': 'PENDING',
          'requestedAddress': '77 Bannerghatta Rd',
        },
      ],
    });

    expect(features.noShowCount, 1);
    expect(features.transportationBlocked, isFalse);
    expect(
      features.addressRequests.map((r) => r['id']),
      containsAll(['mgr-1', 'self-1']),
    );

    // Refreshing backend state keeps the manager-submitted request visible.
    await features.refreshBackendState();
    await Future<void>.delayed(const Duration(milliseconds: 50));
    expect(
      features.addressRequests.map((r) => r['id']),
      containsAll(['mgr-1', 'self-1']),
    );

    features.dispose();
    harness.data.dispose();
    harness.auth.dispose();
  });
}
