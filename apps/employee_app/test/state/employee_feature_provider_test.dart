import 'package:adhocx_employee/state/employee_feature_provider.dart';
import 'package:adhocx_employee/repositories/http_employee_rider_repository.dart';
import 'package:adhocx_employee/services/employee_api_client.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

Future<EmployeeFeatureProvider> _createProvider() async {
  SharedPreferences.setMockInitialValues({});
  final preferences = await SharedPreferences.getInstance();
  final provider = EmployeeFeatureProvider(preferences: preferences);
  await Future<void>.delayed(const Duration(milliseconds: 20));
  return provider;
}

void main() {
  test('loads no-show count and history from the API', () async {
    SharedPreferences.setMockInitialValues({});
    final preferences = await SharedPreferences.getInstance();
    final client = EmployeeApiClient(
      baseUrl: 'http://localhost:7001/api/v1',
      httpClient: MockClient((request) async {
        expect(request.url.path, '/api/v1/corporate/me/no-shows');
        expect(request.url.queryParameters, {'limit': '100', 'offset': '0'});
        return http.Response(
          '{"data":{"employeeId":"emp-1","count":1,"limit":100,"offset":0,"history":[{"stopId":"stop-1","number":1,"date":"2026-11-24","plannedAt":"2026-11-24T13:18:00.000Z","tripType":"Evening Logout","tripReference":"CR-ROUTE123","status":"Confirmed","reason":"Not present"}]}}',
          200,
          headers: {'content-type': 'application/json'},
        );
      }),
    );
    final provider = EmployeeFeatureProvider(
      preferences: preferences,
      riderRepository: HttpEmployeeRiderRepository(client: client),
    );
    await Future<void>.delayed(const Duration(milliseconds: 20));

    expect(provider.noShowsError, isNull);
    expect(provider.noShowCount, 1);
    expect(provider.transportationBlocked, isFalse);
    expect(provider.noShowHistory.single['tripReference'], 'CR-ROUTE123');
    expect(provider.noShowHistory.single['reason'], 'Not present');
  });

  test('address request remains pending and rejected request preserves address',
      () async {
    final provider = await _createProvider();
    final original = provider.registeredAddress.fullAddress;
    final proposed = provider.registeredAddress.copyWith(
      houseNumber: '99',
      locality: 'Sarjapur',
      pinCode: '560035',
    );

    await provider.submitAddressRequest(
      proposedAddress: proposed,
      reason: 'Temporary office relocation.',
    );
    expect(provider.addressRequests.last['status'], 'Pending');
    expect(provider.registeredAddress.fullAddress, original);

    final pendingId = provider.addressRequests.last['id'].toString();
    await provider.simulateAddressDecision(pendingId, false);
    expect(provider.addressRequests.last['status'], 'Rejected');
    expect(provider.registeredAddress.fullAddress, original);

    await provider.submitAddressRequest(
      proposedAddress: proposed,
      reason: 'Corrected address request.',
    );
    final secondId = provider.addressRequests.last['id'].toString();
    await provider.simulateAddressDecision(secondId, true);
    expect(provider.addressRequests.last['status'], 'Approved');
    expect(provider.registeredAddress.fullAddress, proposed.fullAddress);
  });

  test('only one pickup point is selected and confirmation is persisted',
      () async {
    final provider = await _createProvider();
    provider.selectPickupPoint('gateway');
    expect(provider.selectedPickupPoint?.id, 'gateway');

    provider.selectPickupPoint('mall');
    expect(provider.selectedPickupPoint?.id, 'mall');
    await provider.confirmPickupPoint();
    expect(provider.confirmedPickupPoint?.id, 'mall');
  });
}
