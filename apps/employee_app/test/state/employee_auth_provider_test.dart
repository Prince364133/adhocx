import 'package:adhocx_employee/models/auth_state.dart';
import 'package:adhocx_employee/models/employee_user.dart';
import 'package:adhocx_employee/repositories/employee_auth_repository.dart';
import 'package:adhocx_employee/state/employee_auth_provider.dart';
import 'package:flutter_test/flutter_test.dart';

class _FakeEmployeeAuthRepository implements EmployeeAuthRepository {
  static const phone = '+91 9876543210';
  static const initialPassword = 'valid-password';
  static const validOtp = '123456';

  String _password = initialPassword;
  bool otpRequested = false;
  bool otpExpired = false;
  int otpRequests = 0;

  final user = EmployeeUser(
    id: 'employee-1',
    employeeId: 'AX-1001',
    fullName: 'Test Employee',
    organization: 'AdhocX',
    office: 'Bengaluru',
    email: 'employee@example.com',
    phone: phone,
    isTransportEligible: true,
    createdAt: DateTime.utc(2026, 1, 1),
  );

  @override
  Future<EmployeeUser> loginWithPassword({
    required String identifier,
    required String password,
  }) async {
    if (identifier != phone) {
      throw const InvalidCredentialsException(
        'No account found.',
      );
    }
    if (password != _password) {
      throw const InvalidCredentialsException(
        'Incorrect password.',
        allowOtpFallback: true,
      );
    }
    return user;
  }

  @override
  Future<void> sendOtp(String mobileNumber) async {
    if (mobileNumber != phone) throw Exception('No account found.');
    otpRequested = true;
    otpExpired = false;
    otpRequests++;
  }

  @override
  Future<EmployeeUser> verifyOtp({
    required String mobileNumber,
    required String otp,
  }) async {
    if (!otpRequested || otpExpired) {
      throw const ExpiredOtpException();
    }
    if (otp != validOtp) throw const InvalidOtpException();
    otpRequested = false;
    return user;
  }

  @override
  Future<EmployeeUser> authenticateWithSso(String companyEmail) =>
      throw UnimplementedError();

  @override
  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  }) async {
    if (currentPassword != _password) {
      throw Exception('Current password is incorrect.');
    }
    _password = newPassword;
  }

  @override
  Future<void> setPassword({required String password}) async {
    _password = password;
  }

  @override
  Future<void> requestPasswordResetOtp(String mobileNumber) =>
      sendOtp(mobileNumber);

  @override
  Future<void> verifyPasswordResetOtp({
    required String mobileNumber,
    required String otp,
  }) async {}

  @override
  Future<void> resetPassword({
    required String identifier,
    required String otp,
    required String newPassword,
  }) async {
    _password = newPassword;
  }

  @override
  Future<EmployeeUser?> getCurrentUser() async => null;

  @override
  Future<void> signOut() async {}

  @override
  Future<void> deleteAccount() async {}
}

Future<EmployeeAuthProvider> _createProvider(
  _FakeEmployeeAuthRepository repository,
) async {
  final provider = EmployeeAuthProvider(repository: repository);
  await provider.ensureSessionChecked();
  return provider;
}

void main() {
  test('password sign-in authenticates only with the correct password',
      () async {
    final provider = await _createProvider(_FakeEmployeeAuthRepository());

    final failed = await provider.loginWithPassword(
      identifier: _FakeEmployeeAuthRepository.phone,
      password: 'wrong-password',
    );
    expect(failed, AuthStatus.error);
    expect(provider.isAuthenticated, isFalse);
    expect(provider.canUseOtpFallback, isTrue);
    expect(provider.errorMessage, contains('Incorrect password'));

    await provider.sendOtp(_FakeEmployeeAuthRepository.phone);
    expect(provider.errorMessage, isNull);

    final succeeded = await provider.loginWithPassword(
      identifier: _FakeEmployeeAuthRepository.phone,
      password: _FakeEmployeeAuthRepository.initialPassword,
    );
    expect(succeeded, AuthStatus.authenticated);
    expect(provider.currentUser?.id, 'employee-1');
    expect(provider.canUseOtpFallback, isFalse);
    provider.dispose();
  });

  test('OTP rejects incorrect and expired codes, then authenticates once',
      () async {
    final repository = _FakeEmployeeAuthRepository();
    final provider = await _createProvider(repository);
    await provider.sendOtp(_FakeEmployeeAuthRepository.phone);

    expect(await provider.verifyOtp('000000'), AuthStatus.invalidOtp);
    expect(provider.errorMessage, contains('Invalid OTP'));

    repository.otpExpired = true;
    expect(await provider.verifyOtp('123456'), AuthStatus.invalidOtp);
    expect(provider.errorMessage, contains('expired'));

    await provider.sendOtp(_FakeEmployeeAuthRepository.phone);
    expect(await provider.verifyOtp('123456'), AuthStatus.authenticated);
    expect(provider.currentUser?.id, 'employee-1');
    provider.dispose();
  });

  test('resend requests a fresh server OTP request', () async {
    final repository = _FakeEmployeeAuthRepository();
    final provider = await _createProvider(repository);

    expect(await provider.sendOtp(_FakeEmployeeAuthRepository.phone), isTrue);
    expect(repository.otpRequests, 1);
    expect(provider.resendCountdown, greaterThan(0));
    provider.dispose();
  });

  test('changed password is used by subsequent sign-in', () async {
    final provider = await _createProvider(_FakeEmployeeAuthRepository());
    await provider.changePassword(
      currentPassword: _FakeEmployeeAuthRepository.initialPassword,
      newPassword: 'new-valid-password',
    );
    await provider.signOut();

    expect(
      await provider.loginWithPassword(
        identifier: _FakeEmployeeAuthRepository.phone,
        password: _FakeEmployeeAuthRepository.initialPassword,
      ),
      AuthStatus.error,
    );
    expect(
      await provider.loginWithPassword(
        identifier: _FakeEmployeeAuthRepository.phone,
        password: 'new-valid-password',
      ),
      AuthStatus.authenticated,
    );
    provider.dispose();
  });
}
