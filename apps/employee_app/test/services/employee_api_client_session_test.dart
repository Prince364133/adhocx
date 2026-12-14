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

  group('session invalidation', () {
    test('rejected refresh token clears the session and notifies once',
        () async {
      var refreshCalls = 0;
      var invalidated = 0;
      final client = EmployeeApiClient(
        baseUrl: 'http://localhost:7001/api/v1',
        httpClient: MockClient((request) async {
          if (request.url.path.endsWith('/auth/refresh')) {
            refreshCalls++;
            return http.Response('{"error":{"message":"Unauthorized"}}', 401,
                headers: {'content-type': 'application/json'});
          }
          return http.Response('{"error":{"message":"Unauthorized"}}', 401,
              headers: {'content-type': 'application/json'});
        }),
      );
      client.onSessionInvalidated = () => invalidated++;
      await client.saveTokens(accessToken: 'stale', refreshToken: 'old');

      await expectLater(
          client.get('/corporate/me'), throwsA(isA<ApiException>()));

      expect(invalidated, 1);
      expect(refreshCalls, 1);
      expect(await client.getAccessToken(), isNull);
      expect(await client.getRefreshToken(), isNull);
    });

    test('simultaneous 401s share one refresh and notify once', () async {
      var refreshCalls = 0;
      var invalidated = 0;
      final client = EmployeeApiClient(
        baseUrl: 'http://localhost:7001/api/v1',
        httpClient: MockClient((request) async {
          if (request.url.path.endsWith('/auth/refresh')) {
            refreshCalls++;
            await Future<void>.delayed(const Duration(milliseconds: 10));
            return http.Response('{"error":{"message":"Unauthorized"}}', 401,
                headers: {'content-type': 'application/json'});
          }
          return http.Response('{"error":{"message":"Unauthorized"}}', 401,
              headers: {'content-type': 'application/json'});
        }),
      );
      client.onSessionInvalidated = () => invalidated++;
      await client.saveTokens(accessToken: 'stale', refreshToken: 'old');

      await Future.wait([
        client.get('/corporate/me').then((_) {}, onError: (_) {}),
        client.get('/corporate/me/schedule').then((_) {}, onError: (_) {}),
        client.get('/notifications').then((_) {}, onError: (_) {}),
      ]);

      expect(invalidated, 1);
      expect(refreshCalls, 1);
    });

    test(
        'network failure during refresh keeps the session and does not '
        'notify', () async {
      var invalidated = 0;
      final client = EmployeeApiClient(
        baseUrl: 'http://localhost:7001/api/v1',
        httpClient: MockClient((request) async {
          if (request.url.path.endsWith('/auth/refresh')) {
            throw http.ClientException('connection refused');
          }
          return http.Response('{"error":{"message":"Unauthorized"}}', 401,
              headers: {'content-type': 'application/json'});
        }),
      );
      client.onSessionInvalidated = () => invalidated++;
      await client.saveTokens(accessToken: 'stale', refreshToken: 'old');

      await expectLater(
        client.get('/corporate/me'),
        throwsA(isA<SessionRefreshUnavailableException>()),
      );

      expect(invalidated, 0);
      // Session tokens survive the transient failure.
      expect(await client.getAccessToken(), 'stale');
      expect(await client.getRefreshToken(), 'old');
    });

    test('refresh server error (5xx) keeps the session', () async {
      var invalidated = 0;
      final client = EmployeeApiClient(
        baseUrl: 'http://localhost:7001/api/v1',
        httpClient: MockClient((request) async {
          if (request.url.path.endsWith('/auth/refresh')) {
            return http.Response('{"error":{"message":"boom"}}', 500,
                headers: {'content-type': 'application/json'});
          }
          return http.Response('{"error":{"message":"Unauthorized"}}', 401,
              headers: {'content-type': 'application/json'});
        }),
      );
      client.onSessionInvalidated = () => invalidated++;
      await client.saveTokens(accessToken: 'stale', refreshToken: 'old');

      await expectLater(
        client.get('/corporate/me'),
        throwsA(isA<SessionRefreshUnavailableException>()),
      );

      expect(invalidated, 0);
      expect(await client.getAccessToken(), 'stale');
    });

    test('successful refresh replays the request with the new token', () async {
      var sawNewToken = false;
      final client = EmployeeApiClient(
        baseUrl: 'http://localhost:7001/api/v1',
        httpClient: MockClient((request) async {
          if (request.url.path.endsWith('/auth/refresh')) {
            return http.Response(
              '{"data":{"accessToken":"fresh","refreshToken":"newer"}}',
              200,
              headers: {'content-type': 'application/json'},
            );
          }
          final auth = request.headers['Authorization'];
          if (auth == 'Bearer stale') {
            return http.Response('{"error":{"message":"Unauthorized"}}', 401,
                headers: {'content-type': 'application/json'});
          }
          if (auth == 'Bearer fresh') {
            sawNewToken = true;
            return http.Response('{"data":{"ok":true}}', 200,
                headers: {'content-type': 'application/json'});
          }
          return http.Response('{}', 200,
              headers: {'content-type': 'application/json'});
        }),
      );
      await client.saveTokens(accessToken: 'stale', refreshToken: 'old');

      final res = await client.get('/corporate/me');

      expect(sawNewToken, isTrue);
      expect(res['data']['ok'], isTrue);
      expect(await client.getAccessToken(), 'fresh');
      expect(await client.getRefreshToken(), 'newer');
    });

    test('401 with no stored refresh token invalidates the session', () async {
      var invalidated = 0;
      final client = EmployeeApiClient(
        baseUrl: 'http://localhost:7001/api/v1',
        httpClient: MockClient((_) async => http.Response(
            '{"error":{"message":"Unauthorized"}}', 401,
            headers: {'content-type': 'application/json'})),
      );
      client.onSessionInvalidated = () => invalidated++;
      await client.saveTokens(accessToken: 'stale');

      await expectLater(
          client.get('/corporate/me'), throwsA(isA<ApiException>()));

      expect(invalidated, 1);
      expect(await client.getAccessToken(), isNull);
    });
  });
}
