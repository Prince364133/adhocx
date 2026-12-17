import 'dart:async';
import 'package:flutter/foundation.dart';
import '../models/employee_user.dart';
import '../services/employee_api_client.dart';
import 'employee_auth_repository.dart';

class HttpEmployeeAuthRepository
    implements EmployeeAuthRepository, EmployeePasswordResetRepository {
  final EmployeeApiClient _client;
  EmployeeUser? _cachedUser;

  HttpEmployeeAuthRepository({EmployeeApiClient? client})
      : _client = client ?? EmployeeApiClient();

  @override
  Future<void> sendOtp(String mobileNumber) async {
    final sanitized = mobileNumber.trim();
    final isEmail = sanitized.contains('@');
    final cleanPhone = sanitized.replaceAll(RegExp(r'\s+'), '');
    try {
      await _client.post('/auth/otp/request', body: {
        if (isEmail) 'email': sanitized.toLowerCase() else 'phone': cleanPhone,
        'channel': isEmail ? 'EMAIL' : 'SMS',
        if (!isEmail) 'countryCode': '+91',
        'role': 'EMPLOYEE',
        'isRegister': false,
      });
    } on ApiException catch (e) {
      debugPrint('[HttpEmployeeAuthRepository] sendOtp error: ${e.message}');
      final msg = e.message.toLowerCase();
      if (e.statusCode == 404 ||
          msg.contains('not found') ||
          msg.contains('no account found')) {
        throw UserNotFoundException(e.message);
      }
      throw Exception(e.message);
    } catch (e) {
      debugPrint('[HttpEmployeeAuthRepository] sendOtp error: $e');
      throw Exception(
          'Unable to reach authentication service. Please check connection.');
    }
  }

  @override
  Future<EmployeeUser> verifyOtp({
    required String mobileNumber,
    required String otp,
  }) async {
    final clean = mobileNumber.trim();
    final isEmail = clean.contains('@');
    final cleanPhone = clean.replaceAll(RegExp(r'\s+'), '');
    final cleanOtp = otp.trim();

    try {
      final res = await _client.post('/auth/otp/verify', body: {
        if (isEmail) 'email': clean.toLowerCase() else 'phone': cleanPhone,
        'otp': cleanOtp,
        if (!isEmail) 'countryCode': '+91',
        'role': 'EMPLOYEE',
        'isRegister': false,
      });

      final payload = res['data'] ?? res;
      final accessToken = payload['accessToken'] as String?;
      final refreshToken = payload['refreshToken'] as String?;

      if (accessToken == null) {
        throw const InvalidOtpException(
            'No session tokens received from authentication.');
      }

      await _client.saveTokens(
        accessToken: accessToken,
        refreshToken: refreshToken,
      );

      return await _fetchAndCacheProfile(fallbackUser: payload['user']);
    } on ApiException catch (e) {
      final msg = e.message.toLowerCase();
      if (msg.contains('expired')) {
        throw ExpiredOtpException(e.message);
      } else if (e.statusCode == 404 ||
          msg.contains('not found') ||
          msg.contains('no account found')) {
        throw UserNotFoundException(e.message);
      } else if (msg.contains('ineligible') || e.statusCode == 403) {
        throw TransportIneligibleException(e.message);
      }
      throw InvalidOtpException(e.message);
    }
  }

  /// Direct credentials authentication (supports phone or email + password)
  @override
  Future<EmployeeUser> loginWithPassword({
    required String identifier,
    required String password,
  }) async {
    try {
      final res = await _client.post('/auth/login', body: {
        'identifier': identifier.trim(),
        'password': password,
        'role': 'EMPLOYEE',
      });

      final payload = res['data'] ?? res;
      final accessToken = payload['accessToken'] as String?;
      final refreshToken = payload['refreshToken'] as String?;

      if (accessToken == null) {
        throw Exception('No session token returned.');
      }

      await _client.saveTokens(
        accessToken: accessToken,
        refreshToken: refreshToken,
      );

      return await _fetchAndCacheProfile(fallbackUser: payload['user']);
    } on ApiException catch (e) {
      final message = e.message;
      final lowerMessage = message.toLowerCase();
      final accountNotFound = lowerMessage.contains('no account found');
      if (e.statusCode == 401 || lowerMessage.contains('no password set')) {
        throw InvalidCredentialsException(
          message,
          allowOtpFallback: !accountNotFound,
        );
      }
      if (e.statusCode == 429) {
        throw InvalidCredentialsException(message, allowOtpFallback: true);
      }
      throw Exception(message);
    } catch (e) {
      if (e is InvalidCredentialsException) rethrow;
      throw Exception('Unable to sign in. Please verify your connection.');
    }
  }

  @override
  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  }) async {
    try {
      final res = await _client.post('/auth/password/change', body: {
        'currentPassword': currentPassword,
        'newPassword': newPassword,
      });
      final payload = res['data'] ?? res;
      final accessToken = payload['accessToken'] as String?;
      if (accessToken == null || accessToken.isEmpty) {
        throw Exception('Password changed without a refreshed session.');
      }
      await _client.saveTokens(
        accessToken: accessToken,
        refreshToken: payload['refreshToken'] as String?,
      );
    } on ApiException catch (e) {
      debugPrint(
          '[HttpEmployeeAuthRepository] changePassword error: ${e.message}');
      if (e.statusCode == 401) {
        throw Exception('Current password is incorrect.');
      }
      throw Exception(e.message);
    } catch (e) {
      debugPrint('[HttpEmployeeAuthRepository] changePassword error: $e');
      if (e is Exception) rethrow;
      throw Exception(
          'Unable to change password. Please check your connection.');
    }
  }

  @override
  Future<void> setPassword({required String password}) async {
    try {
      final response = await _client.post('/auth/password', body: {
        'password': password,
      });
      final payload = response['data'] ?? response;
      final accessToken = payload['accessToken'] as String?;
      final refreshToken = payload['refreshToken'] as String?;
      if (accessToken != null) {
        await _client.saveTokens(
          accessToken: accessToken,
          refreshToken: refreshToken,
        );
      }
      if (_cachedUser != null) {
        _cachedUser = _cachedUser!.copyWith(mustChangePassword: false);
        await _client.saveCachedUser(_cachedUser!.toJson());
      }
    } on ApiException catch (e) {
      throw Exception(e.message);
    }
  }

  @override
  Future<void> requestPasswordResetOtp(String mobileNumber) async {
    final cleanPhone = mobileNumber.trim().replaceAll(RegExp(r'\s+'), '');
    try {
      await _client.post('/auth/otp/request', body: {
        'phone': cleanPhone,
        'countryCode': '+91',
        'channel': 'SMS',
        'role': 'EMPLOYEE',
        'isRegister': false,
        'purpose': 'PASSWORD_RESET',
      });
    } on ApiException catch (e) {
      debugPrint(
          '[HttpEmployeeAuthRepository] requestPasswordResetOtp error: ${e.message}');
      throw Exception(e.message);
    } catch (e) {
      debugPrint(
          '[HttpEmployeeAuthRepository] requestPasswordResetOtp error: $e');
      throw Exception(
          'Unable to reach authentication service. Please check connection.');
    }
  }

  @override
  Future<void> verifyPasswordResetOtp({
    required String mobileNumber,
    required String otp,
  }) async {
    final cleanPhone = mobileNumber.trim().replaceAll(RegExp(r'\s+'), '');
    try {
      // Recovery verification is purpose-bound: the backend only accepts a
      // code requested with PASSWORD_RESET and returns a recovery-only
      // result — no session tokens are issued or stored.
      await _client.post('/auth/otp/verify', body: {
        'phone': cleanPhone,
        'countryCode': '+91',
        'otp': otp.trim(),
        'role': 'EMPLOYEE',
        'isRegister': false,
        'purpose': 'PASSWORD_RESET',
      });
    } on ApiException catch (e) {
      final msg = e.message.toLowerCase();
      if (msg.contains('expired')) {
        throw ExpiredOtpException(e.message);
      }
      throw InvalidOtpException(e.message);
    }
  }

  @override
  Future<void> resetPassword({
    required String identifier,
    required String otp,
    required String newPassword,
  }) async {
    // Strip formatting whitespace so recovery identifiers match the Redis OTP key.
    final normalizedIdentifier = identifier.contains('@')
        ? identifier.trim().toLowerCase()
        : identifier.trim().replaceAll(RegExp(r'\s+'), '');
    try {
      await _client.post('/auth/password/reset', body: {
        'identifier': normalizedIdentifier,
        'otp': otp.trim(),
        'password': newPassword,
      });
      _cachedUser = null;
      await _client.clearSession();
    } on ApiException catch (e) {
      debugPrint(
          '[HttpEmployeeAuthRepository] resetPassword error: ${e.message}');
      throw Exception(e.message);
    } catch (e) {
      debugPrint('[HttpEmployeeAuthRepository] resetPassword error: $e');
      if (e is Exception) rethrow;
      throw Exception(
          'Unable to reset password. Please check your connection.');
    }
  }

  @override
  Future<EmployeeUser> authenticateWithSso(String companyEmail) async {
    final email = companyEmail.trim().toLowerCase();
    if (!email.contains('@') || !email.contains('.')) {
      throw Exception('Please enter a valid company email address.');
    }

    // Dispatches verification OTP to company email
    await sendOtp(email);
    throw Exception(
        'A single-sign-on verification code has been dispatched to $email. Please enter the OTP to complete login.');
  }

  @override
  Future<EmployeeUser?> getCurrentUser() async {
    final token = await _client.getAccessToken();
    if (token == null || token.isEmpty) {
      _cachedUser = null;
      await _client.clearSession();
      return null;
    }

    final cachedJson =
        _cachedUser == null ? await _client.getCachedUser() : null;
    if (_cachedUser == null && cachedJson != null) {
      _cachedUser = EmployeeUser.fromJson(cachedJson);
    }

    try {
      _cachedUser = await _fetchAndCacheProfile();
    } catch (e) {
      if (_isAuthorizationFailure(e) || e is TransportIneligibleException) {
        _cachedUser = null;
        return null;
      }
      debugPrint(
          '[HttpEmployeeAuthRepository] Background profile sync failed: $e');
    }

    return _cachedUser;
  }

  @override
  Future<void> signOut() async {
    try {
      final refreshToken = await _client.getRefreshToken();
      await _client.post(
        '/auth/logout',
        body: refreshToken != null && refreshToken.isNotEmpty
            ? {'refreshToken': refreshToken}
            : null,
      );
    } catch (e) {
      debugPrint('[HttpEmployeeAuthRepository] Logout request failed: $e');
    } finally {
      _cachedUser = null;
      await _client.clearSession();
    }
  }

  @override
  Future<void> deleteAccount() async {
    await _client.delete('/auth/account');
    _cachedUser = null;
    await _client.clearSession();
  }

  Future<EmployeeUser> _fetchAndCacheProfile(
      {Map<String, dynamic>? fallbackUser}) async {
    try {
      final res = await _client.get('/corporate/me');
      final data = (res['data'] ?? res) as Map<String, dynamic>;
      Map<String, dynamic> authData = const {};
      try {
        final authRes = await _client.get('/auth/me');
        authData = (authRes['data'] ?? authRes) as Map<String, dynamic>;
      } catch (e) {
        if (_isAuthorizationFailure(e)) rethrow;
      }

      final user = EmployeeUser(
        id: data['employeeId']?.toString() ??
            fallbackUser?['id']?.toString() ??
            '',
        employeeId: data['employeeCode']?.toString() ??
            fallbackUser?['employeeCode']?.toString() ??
            '',
        fullName: data['fullName']?.toString() ??
            fallbackUser?['fullName']?.toString() ??
            '',
        organization: data['tenant']?['name']?.toString() ??
            fallbackUser?['tenantName']?.toString() ??
            '',
        office: data['office']?['name']?.toString() ??
            fallbackUser?['officeName']?.toString() ??
            '',
        email: data['email']?.toString() ??
            fallbackUser?['email']?.toString() ??
            '',
        phone: data['phoneNumber']?.toString() ??
            fallbackUser?['phone']?.toString() ??
            '',
        isTransportEligible: data['isTransportEligible'] as bool? ??
            fallbackUser?['isTransportEligible'] as bool?,
        mustChangePassword: authData['mustChangePassword'] as bool? ??
            fallbackUser?['mustChangePassword'] as bool? ??
            false,
        createdAt: DateTime.tryParse(
          data['createdAt']?.toString() ??
              fallbackUser?['createdAt']?.toString() ??
              '',
        ),
      );

      _cachedUser = user;
      await _client.saveCachedUser(user.toJson());
      return user;
    } catch (e) {
      debugPrint(
          '[HttpEmployeeAuthRepository] Error fetching /corporate/me: $e');
      if (e is ApiException && e.statusCode == 404) {
        _cachedUser = null;
        await _client.clearSession();
        throw const TransportIneligibleException(
          'Your phone number is not linked to an active company transport profile.',
        );
      }
      if (_isAuthorizationFailure(e)) {
        _cachedUser = null;
        await _client.clearSession();
        if (e is ApiException && e.statusCode == 403) {
          throw TransportIneligibleException(e.message);
        }
        rethrow;
      }
      if (fallbackUser != null) {
        final user = EmployeeUser(
          id: fallbackUser['id']?.toString() ?? '',
          employeeId: fallbackUser['employeeCode']?.toString() ?? '',
          fullName: fallbackUser['fullName']?.toString() ?? '',
          organization: fallbackUser['tenantName']?.toString() ?? '',
          office: fallbackUser['officeName']?.toString() ?? '',
          email: fallbackUser['email']?.toString() ?? '',
          phone: fallbackUser['phone']?.toString() ?? '',
          isTransportEligible: fallbackUser['isTransportEligible'] as bool?,
          mustChangePassword:
              fallbackUser['mustChangePassword'] as bool? ?? false,
          createdAt: DateTime.tryParse(
            fallbackUser['createdAt']?.toString() ?? '',
          ),
        );
        _cachedUser = user;
        await _client.saveCachedUser(user.toJson());
        return user;
      }
      rethrow;
    }
  }

  bool _isAuthorizationFailure(Object error) =>
      error is ApiException &&
      (error.statusCode == 401 || error.statusCode == 403);
}
