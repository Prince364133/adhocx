import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'connectivity_service.dart';
import 'socket_exception_stub.dart'
    if (dart.library.io) 'socket_exception_io.dart';

class EmployeeApiClient {
  static const String _keyAccessToken = 'adhocx_employee_access_token';
  static const String _keyRefreshToken = 'adhocx_employee_refresh_token';
  static const String _keyCachedUser = 'adhocx_employee_cached_user';

  final String baseUrl;
  final http.Client _httpClient;

  Completer<_RefreshResult>? _refreshCompleter;

  /// Invoked when the persisted session is definitively rejected — the
  /// refresh token was refused, or a freshly refreshed token still receives
  /// 401. Not invoked for transient network failures or server errors, so a
  /// temporary outage never logs out a valid session.
  void Function()? onSessionInvalidated;

  EmployeeApiClient({
    String? baseUrl,
    http.Client? httpClient,
  })  : baseUrl = baseUrl ?? defaultBaseUrl,
        _httpClient = httpClient ?? http.Client();

  static const String _envApiBaseUrl = String.fromEnvironment('API_BASE_URL');
  static const String _envApiUrl = String.fromEnvironment('API_URL');

  static String get defaultBaseUrl {
    final configured = _envApiBaseUrl.isNotEmpty ? _envApiBaseUrl : _envApiUrl;
    return resolveBaseUrl(
      configuredUrl: configured,
      isReleaseMode: kReleaseMode,
      platform: defaultTargetPlatform,
      isWeb: kIsWeb,
      webHost: kIsWeb ? Uri.base.host : null,
    );
  }

  /// Resolves the API base URL across platforms and build modes.
  ///
  /// Priority:
  /// 1. Explicit compile-time override (`API_BASE_URL` / `API_URL`)
  /// 2. Web origin-based host detection
  /// 3. Production HTTPS endpoint for all non-web release builds (Android + iOS)
  /// 4. Local development defaults (`10.0.2.2` on Android emulator, `localhost` elsewhere)
  static String resolveBaseUrl({
    String configuredUrl = '',
    bool isReleaseMode = kReleaseMode,
    TargetPlatform? platform,
    bool isWeb = kIsWeb,
    String? webHost,
  }) {
    final trimmed = configuredUrl.trim();
    if (trimmed.isNotEmpty) return trimmed;
    if (isWeb) {
      final appHost = (webHost ?? Uri.base.host).trim();
      if (appHost.isEmpty || appHost == 'localhost' || appHost == '127.0.0.1') {
        return 'http://localhost:7001/api/v1';
      }
      if (appHost == 'adhocx.com' || appHost.endsWith('.adhocx.com')) {
        return 'https://api.adhocx.com/api/v1';
      }
      return Uri(
        scheme: 'http',
        host: appHost,
        port: 7001,
        path: '/api/v1',
      ).toString();
    }
    if (isReleaseMode) {
      return 'https://api.adhocx.com/api/v1';
    }
    final resolvedPlatform = platform ?? defaultTargetPlatform;
    if (resolvedPlatform == TargetPlatform.android) {
      return 'http://10.0.2.2:7001/api/v1';
    }
    return 'http://localhost:7001/api/v1';
  }

  // ─── Token Persistence ──────────────────────────────────────────────

  Future<String?> getAccessToken() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString(_keyAccessToken);
  }

  Future<String?> getRefreshToken() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString(_keyRefreshToken);
  }

  Future<void> saveTokens({
    required String accessToken,
    String? refreshToken,
  }) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_keyAccessToken, accessToken);
    if (refreshToken != null && refreshToken.isNotEmpty) {
      await prefs.setString(_keyRefreshToken, refreshToken);
    }
  }

  Future<void> saveCachedUser(Map<String, dynamic> userMap) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_keyCachedUser, jsonEncode(userMap));
  }

  Future<Map<String, dynamic>?> getCachedUser() async {
    final prefs = await SharedPreferences.getInstance();
    final jsonStr = prefs.getString(_keyCachedUser);
    if (jsonStr == null || jsonStr.isEmpty) return null;
    try {
      return jsonDecode(jsonStr) as Map<String, dynamic>;
    } catch (_) {
      return null;
    }
  }

  Future<void> clearSession() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_keyAccessToken);
    await prefs.remove(_keyRefreshToken);
    await prefs.remove(_keyCachedUser);
  }

  // ─── Silent Refresh Interceptor ────────────────────────────────────

  Future<void> _invalidateSession() async {
    await clearSession();
    onSessionInvalidated?.call();
  }

  Future<_RefreshResult> _refreshAccessToken() async {
    if (_refreshCompleter != null) {
      return _refreshCompleter!.future;
    }

    final completer = Completer<_RefreshResult>();
    _refreshCompleter = completer;

    _RefreshResult result;
    try {
      result = await _performRefresh();
    } catch (e) {
      debugPrint('[EmployeeApiClient] Token refresh failed: $e');
      result = const _RefreshResult(_RefreshStatus.unavailable);
    }
    // Complete before clearing so concurrent 401s always share this result.
    completer.complete(result);
    _refreshCompleter = null;
    return result;
  }

  Future<_RefreshResult> _performRefresh() async {
    final currentRefresh = await getRefreshToken();
    if (currentRefresh == null || currentRefresh.isEmpty) {
      // An authenticated request 401'd but there is no refresh token — the
      // stored session cannot be renewed, so it is definitively dead.
      await _invalidateSession();
      return const _RefreshResult(_RefreshStatus.rejected);
    }

    final http.Response res;
    try {
      final uri = Uri.parse('$baseUrl/auth/refresh');
      res = await _sendTracked(() => _httpClient.post(
        uri,
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({'refreshToken': currentRefresh}),
      ));
    } catch (e) {
      debugPrint('[EmployeeApiClient] Token refresh request failed: $e');
      return const _RefreshResult(_RefreshStatus.unavailable);
    }

    if (res.statusCode >= 200 && res.statusCode < 300) {
      final body = jsonDecode(res.body);
      final payload = body['data'] ?? body;
      final newAccess = payload['accessToken'] as String?;
      final newRefresh = payload['refreshToken'] as String?;

      if (newAccess != null) {
        await saveTokens(
          accessToken: newAccess,
          refreshToken: newRefresh ?? currentRefresh,
        );
        return _RefreshResult(_RefreshStatus.success, newAccess);
      }
      // Malformed success payload — do not destroy the session over it.
      return const _RefreshResult(_RefreshStatus.unavailable);
    }

    if (res.statusCode == 400 ||
        res.statusCode == 401 ||
        res.statusCode == 403) {
      // Refresh token rejected or expired — the session is definitively dead.
      await _invalidateSession();
      return const _RefreshResult(_RefreshStatus.rejected);
    }

    // 5xx and other server-side failures are transient — keep the session.
    return const _RefreshResult(_RefreshStatus.unavailable);
  }

  /// Reports transport outcomes to [ConnectivityService]: any HTTP response
  /// proves reachability; socket/client/timeout failures trigger an offline
  /// re-probe so the gate flips without waiting for the next poll.
  Future<http.Response> _sendTracked(
    Future<http.Response> Function() send,
  ) async {
    try {
      final res = await send();
      ConnectivityService.instance.reportHttpResponse();
      return res;
    } on SocketException {
      ConnectivityService.instance.reportTransportFailure();
      rethrow;
    } on http.ClientException {
      ConnectivityService.instance.reportTransportFailure();
      rethrow;
    } on TimeoutException {
      ConnectivityService.instance.reportTransportFailure();
      rethrow;
    }
  }

  // ─── Core Request Engine with Auto 401 Replay ───────────────────────

  Future<Map<String, dynamic>> get(
    String endpoint, {
    Map<String, String>? queryParams,
  }) async {
    return _sendWithAuth((token) async {
      var uri = Uri.parse('$baseUrl$endpoint');
      if (queryParams != null && queryParams.isNotEmpty) {
        uri = uri.replace(queryParameters: queryParams);
      }
      final headers = _buildHeaders(token);
      return _httpClient.get(uri, headers: headers);
    });
  }

  Future<Map<String, dynamic>> post(
    String endpoint, {
    dynamic body,
  }) async {
    return _sendWithAuth((token) async {
      final uri = Uri.parse('$baseUrl$endpoint');
      final headers = _buildHeaders(token);
      final encodedBody = body != null ? jsonEncode(body) : null;
      return _httpClient.post(uri, headers: headers, body: encodedBody);
    });
  }

  /// Sends a multipart/form-data POST (e.g. ticket creation with file
  /// attachments). [fields] become text form fields; [files] are uploaded as
  /// multipart file parts. Reuses the same auth + silent-refresh flow as [post].
  Future<Map<String, dynamic>> postMultipart(
    String endpoint, {
    Map<String, String> fields = const {},
    List<http.MultipartFile> files = const [],
  }) async {
    return _sendWithAuth((token) async {
      final request = http.MultipartRequest(
        'POST',
        Uri.parse('$baseUrl$endpoint'),
      );
      final headers = _buildHeaders(token)..remove('Content-Type');
      request.headers.addAll(headers);
      request.fields.addAll(fields);
      request.files.addAll(files);
      final streamed = await _httpClient.send(request);
      return http.Response.fromStream(streamed);
    });
  }

  Future<Map<String, dynamic>> patch(
    String endpoint, {
    dynamic body,
  }) async {
    return _sendWithAuth((token) async {
      final uri = Uri.parse('$baseUrl$endpoint');
      final headers = _buildHeaders(token);
      final encodedBody = body != null ? jsonEncode(body) : null;
      return _httpClient.patch(uri, headers: headers, body: encodedBody);
    });
  }

  Future<Map<String, dynamic>> delete(String endpoint) async {
    return _sendWithAuth((token) async {
      final uri = Uri.parse('$baseUrl$endpoint');
      final headers = _buildHeaders(token);
      return _httpClient.delete(uri, headers: headers);
    });
  }

  /// Marks all in-app notifications as read in a single request.
  Future<Map<String, dynamic>> markAllNotificationsRead() {
    return patch('/notifications/in-app/read-all');
  }

  Map<String, String> _buildHeaders(String? token) {
    final headers = <String, String>{
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };
    if (token != null && token.isNotEmpty) {
      headers['Authorization'] = 'Bearer $token';
    }
    return headers;
  }

  Future<Map<String, dynamic>> _sendWithAuth(
    Future<http.Response> Function(String? token) sendFn,
  ) async {
    String? token = await getAccessToken();
    http.Response res = await _sendTracked(() => sendFn(token));

    // Silent Token Rotation on 401 Unauthorized
    if (res.statusCode == 401 && token != null) {
      debugPrint(
          '[EmployeeApiClient] 401 received. Attempting silent token rotation...');
      final refresh = await _refreshAccessToken();
      if (refresh.status == _RefreshStatus.success) {
        res = await _sendTracked(() => sendFn(refresh.token!));
        if (res.statusCode == 401) {
          // A freshly refreshed token still receives 401 — the session is
          // definitively invalid, so invalidate it and notify listeners.
          await _invalidateSession();
        }
      } else if (refresh.status == _RefreshStatus.unavailable) {
        // Transient refresh failure — keep the stored session and surface a
        // connectivity error instead of the misleading original 401.
        throw const SessionRefreshUnavailableException();
      }
      // Rejected: the session was already cleared and listeners notified;
      // the original 401 propagates as an ApiException below.
    }

    final parsed = _parseResponse(res);
    return parsed;
  }

  Map<String, dynamic> _parseResponse(http.Response res) {
    Map<String, dynamic> json;
    try {
      json = jsonDecode(res.body) as Map<String, dynamic>;
    } catch (_) {
      json = {'rawBody': res.body};
    }

    if (res.statusCode >= 200 && res.statusCode < 300) {
      return json;
    }

    final errorObj = json['error'];
    final errorMsg = errorObj is Map
        ? errorObj['message'] ?? 'Request failed (${res.statusCode})'
        : json['message'] ?? 'Request failed (${res.statusCode})';

    throw ApiException(
      statusCode: res.statusCode,
      message: errorMsg.toString(),
      data: json,
    );
  }
}

enum _RefreshStatus { success, rejected, unavailable }

class _RefreshResult {
  final _RefreshStatus status;
  final String? token;

  const _RefreshResult(this.status, [this.token]);
}

class ApiException implements Exception {
  final int statusCode;
  final String message;
  final dynamic data;

  const ApiException({
    required this.statusCode,
    required this.message,
    this.data,
  });

  @override
  String toString() => message;
}

/// Thrown when a request 401'd but the token refresh itself failed
/// transiently (network error, timeout, or 5xx). The persisted session is
/// intentionally left intact so the user is not logged out for a temporary
/// connectivity problem.
class SessionRefreshUnavailableException extends ApiException {
  const SessionRefreshUnavailableException()
      : super(
          statusCode: 0,
          message:
              'Unable to refresh your session. Please check your connection and try again.',
        );
}
