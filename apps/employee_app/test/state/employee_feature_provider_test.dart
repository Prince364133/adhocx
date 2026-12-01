import 'package:adhocx_employee/state/employee_feature_provider.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

Future<EmployeeFeatureProvider> _createProvider() async {
  SharedPreferences.setMockInitialValues({});
  final preferences = await SharedPreferences.getInstance();
  final provider = EmployeeFeatureProvider(preferences: preferences);
  await Future<void>.delayed(const Duration(milliseconds: 20));
  return provider;
}

void main() {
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

  test('manager request data is populated from the backend summary', () async {
    final provider = await _createProvider();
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
