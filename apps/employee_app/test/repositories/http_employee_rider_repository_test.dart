import 'dart:convert';

import 'package:adhocx_employee/repositories/http_employee_rider_repository.dart';
import 'package:adhocx_employee/services/employee_api_client.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  test('getTripsHistory keeps only completed, cancelled and no-show trips',
      () async {
    final client = EmployeeApiClient(
      baseUrl: 'http://localhost:7001/api/v1',
      httpClient: MockClient((request) async {
        expect(request.url.path, endsWith('/corporate/me/trips'));
        return http.Response(
          jsonEncode({
            'data': [
              {
                'stopId': 'completed',
                'routeStatus': 'COMPLETED',
                'status': 'BOARDED',
              },
              {
                'stopId': 'cancelled-route',
                'routeStatus': 'CANCELLED',
                'status': 'PENDING',
              },
              {
                'stopId': 'cancelled-stop',
                'routeStatus': 'IN_TRANSIT',
                'status': 'CANCELLED',
              },
              {
                'stopId': 'no-show',
                'routeStatus': 'ASSIGNED',
                'stopStatus': 'NO_SHOW',
              },
              {
                'stopId': 'scheduled',
                'routeStatus': 'PLANNED',
                'status': 'PENDING',
              },
              {
                'stopId': 'dispatched',
                'routeStatus': 'ASSIGNED',
                'status': 'ARRIVED',
              },
              {
                'stopId': 'in-progress',
                'routeStatus': 'IN_TRANSIT',
                'status': 'BOARDED',
              },
            ],
          }),
          200,
          headers: {'content-type': 'application/json'},
        );
      }),
    );
    final repository = HttpEmployeeRiderRepository(client: client);

    final trips = await repository.getTripsHistory();

    expect(
      trips.map((trip) => trip['stopId']).toList(),
      ['completed', 'cancelled-route', 'cancelled-stop', 'no-show'],
    );
  });
}
