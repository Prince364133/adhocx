import 'dart:convert';

import 'package:adhocx_employee/repositories/employee_auth_repository.dart';
import 'package:adhocx_employee/repositories/http_employee_auth_repository.dart';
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

  test('loads and caches the first-login password change requirement',
      () async {
    final client = EmployeeApiClient(
      baseUrl: 'http://localhost:7001/api/v1',
      httpClient: MockClient((request) async {
        if (request.url.path.endsWith('/auth/otp/verify')) {
          return http.Response(
            '{"data":{"accessToken":"access","refreshToken":"refresh","user":{"id":"user-1","role":"EMPLOYEE","mustChangePassword":true}}}',
            200,
            headers: {'content-type': 'application/json'},
          );
        }
        if (request.url.path.endsWith('/corporate/me')) {
          return http.Response(
            '{"data":{"employeeId":"emp-1","employeeCode":"E1","fullName":"Commuter","tenant":{"name":"Acme"},"office":{"name":"HQ"},"email":"employee@acme.com","phoneNumber":"5550100"}}',
            200,
            headers: {'content-type': 'application/json'},
          );
        }
        if (request.url.path.endsWith('/auth/me')) {
          return http.Response(
            '{"data":{"mustChangePassword":true}}',
            200,
            headers: {'content-type': 'application/json'},
          );
        }
        if (request.url.path.endsWith('/auth/password')) {
          return http.Response(
            '{"data":{"accessToken":"updated-access","refreshToken":"updated-refresh"}}',
            200,
            headers: {'content-type': 'application/json'},
          );
        }
        return http.Response('Not found', 404);
      }),
    );
    final repository = HttpEmployeeAuthRepository(client: client);

    final user =
        await repository.verifyOtp(mobileNumber: '5550100', otp: '123456');
    expect(user.mustChangePassword, isTrue);
    expect((await client.getCachedUser())?['mustChangePassword'], isTrue);

    await repository.setPassword(password: 'a-new-password-123');
    expect((await client.getCachedUser())?['mustChangePassword'], isFalse);
  });

  test('sets the authenticated password and persists the renewed tokens',
      () async {
    late http.Request passwordRequest;
    final client = EmployeeApiClient(
      baseUrl: 'http://localhost:7001/api/v1',
      httpClient: MockClient((request) async {
        passwordRequest = request;
        return http.Response(
          '{"data":{"accessToken":"new-access","refreshToken":"new-refresh"}}',
          200,
          headers: {'content-type': 'application/json'},
        );
      }),
    );
    await client.saveTokens(
        accessToken: 'old-access', refreshToken: 'old-refresh');
    final repository = HttpEmployeeAuthRepository(client: client);

    await repository.setPassword(password: 'strong-password-123');

    expect(passwordRequest.url.path, endsWith('/auth/password'));
    expect(passwordRequest.headers['authorization'], 'Bearer old-access');
    expect(passwordRequest.body, contains('strong-password-123'));
    expect(await client.getAccessToken(), 'new-access');
    expect(await client.getRefreshToken(), 'new-refresh');
  });

  test(
      'password sign-in sends credentials to the API and saves only the session',
      () async {
    final requests = <http.Request>[];
    final client = EmployeeApiClient(
      baseUrl: 'http://localhost:7001/api/v1',
      httpClient: MockClient((request) async {
        requests.add(request);
        if (request.url.path.endsWith('/auth/login')) {
          return http.Response(
            '{"data":{"accessToken":"access","refreshToken":"refresh","user":{"id":"employee-1"}}}',
            200,
            headers: {'content-type': 'application/json'},
          );
        }
        return http.Response(
          '{"data":{"employeeId":"employee-1","employeeCode":"E-1001","fullName":"Test Employee","phoneNumber":"+919876543210","email":"employee@example.com","tenant":{"name":"AdhocX"},"office":{"name":"HQ"}}}',
          200,
          headers: {'content-type': 'application/json'},
        );
      }),
    );
    final repository = HttpEmployeeAuthRepository(client: client);
    final user = await repository.loginWithPassword(
      identifier: '+91 9876543210',
      password: 'valid-password',
    );

    expect(user.id, 'employee-1');
    final loginRequest =
        jsonDecode(requests.first.body) as Map<String, dynamic>;
    expect(loginRequest['identifier'], '+91 9876543210');
    expect(loginRequest['password'], 'valid-password');
    expect(loginRequest['role'], 'EMPLOYEE');
    expect(await client.getAccessToken(), 'access');
    expect(await client.getRefreshToken(), 'refresh');
    expect(
      (await client.getCachedUser()).toString(),
      isNot(contains('valid-password')),
    );
  });

  test('OTP verification is restricted to an existing account', () async {
    final requests = <http.Request>[];
    final client = EmployeeApiClient(
      baseUrl: 'http://localhost:7001/api/v1',
      httpClient: MockClient((request) async {
        requests.add(request);
        if (request.url.path.endsWith('/auth/otp/verify')) {
          return http.Response(
            '{"data":{"accessToken":"access","refreshToken":"refresh","user":{"id":"employee-1"}}}',
            200,
            headers: {'content-type': 'application/json'},
          );
        }
        return http.Response(
          '{"data":{"employeeId":"employee-1","fullName":"Test Employee"}}',
          200,
          headers: {'content-type': 'application/json'},
        );
      }),
    );
    final repository = HttpEmployeeAuthRepository(client: client);

    await repository.verifyOtp(
      mobileNumber: '+91 9876543210',
      otp: '123456',
    );

    final verifyRequest =
        jsonDecode(requests.first.body) as Map<String, dynamic>;
    expect(verifyRequest['isRegister'], isFalse);
    expect(verifyRequest['role'], 'EMPLOYEE');
  });

  test('wrong password exposes an OTP fallback only for an existing account',
      () async {
    final client = EmployeeApiClient(
      baseUrl: 'http://localhost:7001/api/v1',
      httpClient: MockClient(
        (_) async => http.Response(
          '{"error":{"message":"Incorrect password. Please try again or sign in with OTP."}}',
          401,
          headers: {'content-type': 'application/json'},
        ),
      ),
    );
    final repository = HttpEmployeeAuthRepository(client: client);

    await expectLater(
      repository.loginWithPassword(
        identifier: '+91 9876543210',
        password: 'wrong-password',
      ),
      throwsA(
        isA<InvalidCredentialsException>().having(
          (error) => error.allowOtpFallback,
          'allowOtpFallback',
          isTrue,
        ),
      ),
    );
  });

  test(
      'password change uses the authenticated endpoint and persists rotated tokens',
      () async {
    Map<String, dynamic>? submitted;
    final client = EmployeeApiClient(
      baseUrl: 'http://localhost:7001/api/v1',
      httpClient: MockClient((request) async {
        submitted = jsonDecode(request.body) as Map<String, dynamic>;
        return http.Response(
          '{"data":{"accessToken":"new-access","refreshToken":"new-refresh"}}',
          200,
          headers: {'content-type': 'application/json'},
        );
      }),
    );
    final repository = HttpEmployeeAuthRepository(client: client);

    await repository.changePassword(
      currentPassword: 'current-password',
      newPassword: 'new-password',
    );

    expect(submitted, {
      'currentPassword': 'current-password',
      'newPassword': 'new-password',
    });
    expect(await client.getAccessToken(), 'new-access');
    expect(await client.getRefreshToken(), 'new-refresh');
  });

  test('password reset verifies OTP without persisting an auth session',
      () async {
    final requests = <http.Request>[];
    final client = EmployeeApiClient(
      baseUrl: 'http://localhost:7001/api/v1',
      httpClient: MockClient((request) async {
        requests.add(request);
        if (request.url.path.endsWith('/auth/otp/verify')) {
          return http.Response(
            '{"data":{"accessToken":"temporary","refreshToken":"temporary-refresh"}}',
            200,
            headers: {'content-type': 'application/json'},
          );
        }
        return http.Response(
          '{"data":{"success":true,"message":"Password reset successfully"}}',
          200,
          headers: {'content-type': 'application/json'},
        );
      }),
    );
    await client.saveTokens(
      accessToken: 'stale-access',
      refreshToken: 'stale-refresh',
    );
    final repository = HttpEmployeeAuthRepository(client: client);

    await repository.verifyPasswordResetOtp(
      mobileNumber: '+91 9876543210',
      otp: '123456',
    );
    expect(await client.getAccessToken(), 'stale-access');

    await repository.resetPassword(
      identifier: '+91 9876543210',
      otp: '123456',
      newPassword: 'new-password',
    );

    expect(
      jsonDecode(requests.first.body),
      {
        'phone': '+919876543210',
        'otp': '123456',
        'countryCode': '+91',
        'role': 'EMPLOYEE',
        'isRegister': false,
        'purpose': 'PASSWORD_RESET',
      },
    );
    expect(
      jsonDecode(requests.last.body),
      {
        'identifier': '+919876543210',
        'otp': '123456',
        'password': 'new-password',
      },
    );
    expect(await client.getAccessToken(), isNull);
    expect(await client.getRefreshToken(), isNull);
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
