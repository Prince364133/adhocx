import '../models/employee_user.dart';

abstract class EmployeeAuthRepository {
  /// Request a 6-digit OTP to be sent to the given 10-digit mobile number.
  Future<void> sendOtp(String mobileNumber);

  /// Verify 6-digit OTP and retrieve authenticated employee profile.
  /// Throws specific exceptions for invalid OTP, expired OTP, or ineligible transport access.
  Future<EmployeeUser> verifyOtp({
    required String mobileNumber,
    required String otp,
  });

  /// Authenticate with a registered mobile number (or email) and password.
  /// Returns the authenticated employee profile on success; throws on
  /// invalid credentials or transport ineligibility.
  Future<EmployeeUser> loginWithPassword({
    required String identifier,
    required String password,
  });

  /// Request a password-recovery OTP for a registered mobile number.
  /// The backend answers generically whether or not the number is registered.
  Future<void> requestPasswordResetOtp(String mobileNumber);

  /// Verify a password-recovery OTP WITHOUT creating a session. The verified
  /// code may then be submitted once to [resetPassword].
  /// Throws [InvalidOtpException]/[ExpiredOtpException] on failure.
  Future<void> verifyPasswordResetOtp({
    required String mobileNumber,
    required String otp,
  });

  /// Reset the account password after a successful recovery OTP verification.
  Future<void> resetPassword({
    required String identifier,
    required String otp,
    required String newPassword,
  });

  /// Change the password of the currently authenticated employee.
  /// Requires the current password; throws when it is incorrect.
  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  });

  /// Authenticate using Corporate Single Sign-On with company email.
  Future<EmployeeUser> authenticateWithSso(String companyEmail);

  /// Get the currently cached employee user if active session exists.
  Future<EmployeeUser?> getCurrentUser();

  /// Set or update the authenticated employee's password without current password.
  Future<void> setPassword({required String password}) async {
    throw UnsupportedError(
        'Password changes are not supported by this repository.');
  }

  /// Sign out current employee session.
  Future<void> signOut();

  /// Permanently delete the authenticated account and clear local session.
  Future<void> deleteAccount() async {
    await signOut();
  }
}

class InvalidCredentialsException implements Exception {
  final String message;
  final bool allowOtpFallback;

  const InvalidCredentialsException(
    this.message, {
    this.allowOtpFallback = false,
  });

  @override
  String toString() => message;
}

class InvalidOtpException implements Exception {
  final String message;
  const InvalidOtpException(
      [this.message = 'Invalid OTP. Please check and try again.']);
  @override
  String toString() => message;
}

class ExpiredOtpException implements Exception {
  final String message;
  const ExpiredOtpException(
      [this.message = 'OTP has expired. Please request a new code.']);
  @override
  String toString() => message;
}

class UserNotFoundException implements Exception {
  final String message;
  const UserNotFoundException([
    this.message =
        'Sorry, user not found. This mobile number is not registered as an employee.',
  ]);
  @override
  String toString() => message;
}

class TransportIneligibleException implements Exception {
  final String message;
  const TransportIneligibleException([
    this.message =
        'Your account is not mapped to an active employee transport program. Please contact your HR team for assistance.',
  ]);
  @override
  String toString() => message;
}
abstract class EmployeePasswordResetRepository {
  Future<void> verifyPasswordResetOtp({
    required String mobileNumber,
    required String otp,
  });

  Future<void> resetPassword({
    required String identifier,
    required String otp,
    required String newPassword,
  });
}
