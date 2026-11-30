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

    await repository.changePassword(password: 'a-new-password-123');
    expect((await client.getCachedUser())?['mustChangePassword'], isFalse);
  });

  test('changes the authenticated password and persists the renewed tokens',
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

    await repository.changePassword(password: 'strong-password-123');

    expect(passwordRequest.url.path, endsWith('/auth/password'));
    expect(passwordRequest.headers['authorization'], 'Bearer old-access');
    expect(passwordRequest.body, contains('strong-password-123'));
    expect(await client.getAccessToken(), 'new-access');
    expect(await client.getRefreshToken(), 'new-refresh');
  });
}
