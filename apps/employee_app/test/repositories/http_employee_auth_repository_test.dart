import 'dart:convert';

import 'package:adhocx_employee/repositories/employee_auth_repository.dart';
import 'package:adhocx_employee/repositories/http_employee_auth_repository.dart';
import 'package:adhocx_employee/services/employee_api_client.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  test('does not accept profile fallback after role denial during sign-in',
      () async {
    final client = EmployeeApiClient(
      baseUrl: 'http://localhost:7001/api/v1',
      httpClient: MockClient((request) async {
        if (request.url.path.endsWith('/auth/otp/verify')) {
          return http.Response(
            '{"data":{"accessToken":"access","refreshToken":"refresh","user":{"id":"user-1","role":"DRIVER"}}}',
            200,
            headers: {'content-type': 'application/json'},
          );
        }
        return http.Response(
          '{"error":{"message":"Access denied: required role (EMPLOYEE)"}}',
          403,
          headers: {'content-type': 'application/json'},
        );
      }),
    );
    final repository = HttpEmployeeAuthRepository(client: client);

    await expectLater(
      repository.verifyOtp(mobileNumber: '5550100', otp: '123456'),
      throwsA(isA<TransportIneligibleException>()),
    );
    expect(await client.getAccessToken(), isNull);
    expect(await client.getCachedUser(), isNull);
  });

  test('clears cached session after profile authorization failure', () async {
    final client = EmployeeApiClient(
      baseUrl: 'http://localhost:7001/api/v1',
      httpClient: MockClient(
        (_) async => http.Response(
          '{"error":{"message":"Access denied: required role (EMPLOYEE)"}}',
          403,
          headers: {'content-type': 'application/json'},
        ),
      ),
    );
    await client.saveTokens(accessToken: 'access');
    await client.saveCachedUser({'id': 'user-1', 'fullName': 'Commuter'});
    final repository = HttpEmployeeAuthRepository(client: client);

    expect(await repository.getCurrentUser(), isNull);
    expect(await client.getAccessToken(), isNull);
    expect(await client.getCachedUser(), isNull);
  });

  test('resetPassword strips whitespace from the identifier', () async {
    http.Request? captured;
    final client = EmployeeApiClient(
      baseUrl: 'http://localhost:7001/api/v1',
      httpClient: MockClient((request) async {
        captured = request;
        return http.Response(
          '{"success":true,"message":"Password has been reset successfully."}',
          200,
          headers: {'content-type': 'application/json'},
        );
      }),
    );
    final repository = HttpEmployeeAuthRepository(client: client);

    await repository.resetPassword(
      identifier: '+91 9876543210',
      otp: '123456',
      newPassword: 'new-secret-password',
    );

    expect(captured, isNotNull);
    expect(captured!.url.path, endsWith('/auth/password/reset'));
    final body = jsonDecode(captured!.body) as Map<String, dynamic>;
    expect(body['identifier'], '+919876543210');
    expect(body['otp'], '123456');
    expect(body['password'], 'new-secret-password');
    expect(body.keys.toSet(), {'identifier', 'otp', 'password'});
  });

  test('resetPassword preserves API error propagation', () async {
    final client = EmployeeApiClient(
      baseUrl: 'http://localhost:7001/api/v1',
      httpClient: MockClient(
        (_) async => http.Response(
          '{"error":{"message":"Invalid or expired OTP code"}}',
          401,
          headers: {'content-type': 'application/json'},
        ),
      ),
    );
    final repository = HttpEmployeeAuthRepository(client: client);

    await expectLater(
      repository.resetPassword(
        identifier: '+91 9876543210',
        otp: '123456',
        newPassword: 'new-secret-password',
      ),
      throwsA(isA<Exception>()),
    );
  });
}
