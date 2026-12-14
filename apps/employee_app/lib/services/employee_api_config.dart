import 'package:flutter/foundation.dart';

class EmployeeApiConfig {
  EmployeeApiConfig._();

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

  static String healthUrlForBaseUrl(String baseUrl) {
    final normalizedBase = baseUrl.trim().replaceFirst(RegExp(r'/+$'), '');
    if (normalizedBase.isEmpty) {
      throw ArgumentError.value(baseUrl, 'baseUrl', 'Must not be empty');
    }
    return '$normalizedBase/health/live';
  }
}
