import 'dart:async';
import 'package:flutter/foundation.dart';
import '../models/auth_state.dart';
import '../models/employee_user.dart';
import '../repositories/employee_auth_repository.dart';

class EmployeeAuthProvider extends ChangeNotifier {
  final EmployeeAuthRepository _repository;
  AuthState _state = const AuthState();
  Timer? _countdownTimer;
  bool _sessionChecked = false;
  Future<void>? _sessionCheckFuture;

  /// Invoked whenever the session ends — manual sign-out, account deletion,
  /// or a definitively rejected token refresh. Wired in `main.dart` to clear
  /// employee-specific cached data. Device preferences (theme, language) are
  /// intentionally not touched.
  void Function()? onSessionCleared;

  EmployeeAuthProvider({required EmployeeAuthRepository repository})
      : _repository = repository {
    _sessionCheckFuture = checkExistingSession();
  }

  AuthState get state => _state;
  EmployeeUser? get currentUser => _state.user;
  bool get isLoading => _state.isLoading;
  bool get isAuthenticated => _state.isAuthenticated;
  bool get sessionChecked => _sessionChecked;
  String? get errorMessage => _state.errorMessage;
  int get resendCountdown => _state.resendCountdown;
  String? get currentPhone => _state.phoneNumber;

  Future<void> ensureSessionChecked() async {
    if (_sessionChecked) return;
    _sessionCheckFuture ??= checkExistingSession();
    await _sessionCheckFuture;
  }

  Future<void> checkExistingSession() async {
    try {
      final cached = await _repository.getCurrentUser();
      if (cached != null) {
        _state = _state.copyWith(
          status: AuthStatus.authenticated,
          user: cached,
        );
      }
    } catch (_) {
    } finally {
      _sessionChecked = true;
      notifyListeners();
    }
  }

  void updateCurrentUser(EmployeeUser user) {
    _state = _state.copyWith(
      status: AuthStatus.authenticated,
      user: user,
    );
    notifyListeners();
  }

  void setPhoneNumber(String phone) {
    _state = _state.copyWith(phoneNumber: phone);
    notifyListeners();
  }

  void setEmail(String email) {
    _state = _state.copyWith(email: email);
    notifyListeners();
  }

  void clearError() {
    if (_state.errorMessage != null || _state.status == AuthStatus.invalidOtp) {
      _state = _state.copyWith(
        errorMessage: null,
        status:
            _state.user != null ? AuthStatus.authenticated : AuthStatus.otpSent,
      );
      notifyListeners();
    }
  }

  Future<AuthStatus> loginWithPassword({
    required String identifier,
    required String password,
  }) async {
    _state = _state.copyWith(
      status: AuthStatus.authenticating,
      errorMessage: null,
      phoneNumber: identifier,
    );
    notifyListeners();

    try {
      final user = await _repository.loginWithPassword(
        identifier: identifier,
        password: password,
      );

      _countdownTimer?.cancel();
      _state = _state.copyWith(
        status: AuthStatus.authenticated,
        user: user,
        errorMessage: null,
      );
      notifyListeners();
      return AuthStatus.authenticated;
    } catch (e) {
      _state = _state.copyWith(
        status: AuthStatus.error,
        errorMessage: e.toString().replaceFirst('Exception: ', ''),
      );
      notifyListeners();
      return AuthStatus.error;
    }
  }

  Future<bool> sendOtp(String mobileNumber) async {
    _state = _state.copyWith(
      status: AuthStatus.authenticating,
      phoneNumber: mobileNumber,
      errorMessage: null,
      lastLoginMethod: LoginMethod.mobileOtp,
    );
    notifyListeners();

    try {
      await _repository.sendOtp(mobileNumber);
      _startResendCountdown();
      _state = _state.copyWith(
        status: AuthStatus.otpSent,
        errorMessage: null,
      );
      notifyListeners();
      return true;
    } catch (e) {
      _state = _state.copyWith(
        status: AuthStatus.error,
        errorMessage: e.toString().replaceFirst('Exception: ', ''),
      );
      notifyListeners();
      return false;
    }
  }

  Future<AuthStatus> verifyOtp(String otp) async {
    final phone = _state.phoneNumber ?? '';
    _state = _state.copyWith(
      status: AuthStatus.authenticating,
      errorMessage: null,
    );
    notifyListeners();

    try {
      final user = await _repository.verifyOtp(
        mobileNumber: phone,
        otp: otp,
      );
      _countdownTimer?.cancel();
      _state = _state.copyWith(
        status: AuthStatus.authenticated,
        user: user,
        errorMessage: null,
      );
      notifyListeners();
      return AuthStatus.authenticated;
    } on InvalidOtpException catch (e) {
      _state = _state.copyWith(
        status: AuthStatus.invalidOtp,
        errorMessage: e.message,
      );
      notifyListeners();
      return AuthStatus.invalidOtp;
    } on ExpiredOtpException catch (e) {
      _state = _state.copyWith(
        status: AuthStatus.invalidOtp,
        errorMessage: e.message,
      );
      notifyListeners();
      return AuthStatus.invalidOtp;
    } on TransportIneligibleException catch (e) {
      _state = _state.copyWith(
        status: AuthStatus.notEligible,
        errorMessage: e.message,
      );
      notifyListeners();
      return AuthStatus.notEligible;
    } catch (e) {
      _state = _state.copyWith(
        status: AuthStatus.error,
        errorMessage: e.toString().replaceFirst('Exception: ', ''),
      );
      notifyListeners();
      return AuthStatus.error;
    }
  }

  Future<AuthStatus> authenticateWithSso(String email) async {
    _state = _state.copyWith(
      status: AuthStatus.authenticating,
      email: email,
      errorMessage: null,
      lastLoginMethod: LoginMethod.companySso,
    );
    notifyListeners();

    try {
      final user = await _repository.authenticateWithSso(email);
      _state = _state.copyWith(
        status: AuthStatus.authenticated,
        user: user,
        errorMessage: null,
      );
      notifyListeners();
      return AuthStatus.authenticated;
    } on TransportIneligibleException catch (e) {
      _state = _state.copyWith(
        status: AuthStatus.notEligible,
        errorMessage: e.message,
      );
      notifyListeners();
      return AuthStatus.notEligible;
    } catch (e) {
      _state = _state.copyWith(
        status: AuthStatus.error,
        errorMessage: e.toString().replaceFirst('Exception: ', ''),
      );
      notifyListeners();
      return AuthStatus.error;
    }
  }

  /// Requests a password-recovery OTP for the given mobile number. The
  /// backend responds generically whether or not the number is registered.
  Future<bool> requestPasswordReset(String mobileNumber) async {
    _state = _state.copyWith(
      status: AuthStatus.authenticating,
      phoneNumber: mobileNumber,
      errorMessage: null,
    );
    notifyListeners();

    try {
      await _repository.requestPasswordResetOtp(mobileNumber);
      _startResendCountdown();
      _state = _state.copyWith(status: AuthStatus.otpSent);
      notifyListeners();
      return true;
    } catch (e) {
      _state = _state.copyWith(
        status: AuthStatus.error,
        errorMessage: e.toString().replaceFirst('Exception: ', ''),
      );
      notifyListeners();
      return false;
    }
  }

  /// Verifies a recovery OTP without authenticating the employee. On success
  /// the code becomes a single-use reset credential for [resetPassword].
  Future<bool> verifyRecoveryOtp(String otp) async {
    final phone = _state.phoneNumber ?? '';
    _state = _state.copyWith(
      status: AuthStatus.authenticating,
      errorMessage: null,
    );
    notifyListeners();

    try {
      await _repository.verifyPasswordResetOtp(
        mobileNumber: phone,
        otp: otp,
      );
      _state = _state.copyWith(status: AuthStatus.otpSent);
      notifyListeners();
      return true;
    } on InvalidOtpException catch (e) {
      _state = _state.copyWith(
        status: AuthStatus.invalidOtp,
        errorMessage: e.message,
      );
      notifyListeners();
      return false;
    } on ExpiredOtpException catch (e) {
      _state = _state.copyWith(
        status: AuthStatus.invalidOtp,
        errorMessage: e.message,
      );
      notifyListeners();
      return false;
    } catch (e) {
      _state = _state.copyWith(
        status: AuthStatus.error,
        errorMessage: e.toString().replaceFirst('Exception: ', ''),
      );
      notifyListeners();
      return false;
    }
  }

  /// Submits the verified recovery OTP together with the new password.
  /// Does not authenticate the employee; they must log in afterwards.
  Future<bool> resetPassword({
    required String otp,
    required String newPassword,
  }) async {
    final identifier = _state.phoneNumber ?? '';
    _state = _state.copyWith(
      status: AuthStatus.authenticating,
      errorMessage: null,
    );
    notifyListeners();

    try {
      await _repository.resetPassword(
        identifier: identifier,
        otp: otp,
        newPassword: newPassword,
      );
      _state = const AuthState();
      notifyListeners();
      return true;
    } catch (e) {
      _state = _state.copyWith(
        status: AuthStatus.error,
        errorMessage: e.toString().replaceFirst('Exception: ', ''),
      );
      notifyListeners();
      return false;
    }
  }

  /// Changes the password of the authenticated employee. Requires the
  /// current password; session policy follows the backend.
  Future<bool> changePassword({
    required String currentPassword,
    required String newPassword,
  }) async {
    _state = _state.copyWith(
      status: AuthStatus.authenticating,
      errorMessage: null,
    );
    notifyListeners();

    try {
      await _repository.changePassword(
        currentPassword: currentPassword,
        newPassword: newPassword,
      );
      _state = _state.copyWith(status: AuthStatus.authenticated);
      notifyListeners();
      return true;
    } catch (e) {
      _state = _state.copyWith(
        status: _state.user != null
            ? AuthStatus.authenticated
            : AuthStatus.error,
        errorMessage: e.toString().replaceFirst('Exception: ', ''),
      );
      notifyListeners();
      return false;
    }
  }

  void resendOtp() {
    if (_state.resendCountdown > 0) return;
    if (_state.phoneNumber != null) {
      sendOtp(_state.phoneNumber!);
    }
  }

  void _startResendCountdown() {
    _countdownTimer?.cancel();
    _state = _state.copyWith(resendCountdown: 24);
    _countdownTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (_state.resendCountdown > 0) {
        _state = _state.copyWith(resendCountdown: _state.resendCountdown - 1);
        notifyListeners();
      } else {
        timer.cancel();
      }
    });
  }

  /// Called by `EmployeeApiClient` when the persisted session is definitively
  /// rejected (refresh refused, or a fresh token still 401s). Idempotent so
  /// simultaneous 401 responses do not trigger duplicate teardown.
  void handleSessionExpired() {
    final alreadyCleared = _state.user == null &&
        _state.phoneNumber == null &&
        _state.email == null &&
        _state.status == AuthStatus.initial;
    if (alreadyCleared) return;

    _countdownTimer?.cancel();
    _state = const AuthState();
    _sessionChecked = true;
    onSessionCleared?.call();
    notifyListeners();
  }

  Future<void> signOut() async {
    _countdownTimer?.cancel();
    await _repository.signOut();
    _state = const AuthState();
    onSessionCleared?.call();
    notifyListeners();
  }

  Future<void> deleteAccount() async {
    _countdownTimer?.cancel();
    await _repository.deleteAccount();
    _state = const AuthState();
    onSessionCleared?.call();
    notifyListeners();
  }

  @override
  void dispose() {
    _countdownTimer?.cancel();
    super.dispose();
  }
}
