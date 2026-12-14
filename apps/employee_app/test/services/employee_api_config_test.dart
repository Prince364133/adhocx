import 'package:adhocx_employee/services/employee_api_config.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('health probe URL is derived from the app API base URL', () {
    expect(
      EmployeeApiConfig.healthUrlForBaseUrl(
        'http://localhost:7001/api/v1/',
      ),
      'http://localhost:7001/api/v1/health/live',
    );
  });

  test('health probe rejects an empty API base URL', () {
    expect(
      () => EmployeeApiConfig.healthUrlForBaseUrl('  '),
      throwsArgumentError,
    );
  });
}
