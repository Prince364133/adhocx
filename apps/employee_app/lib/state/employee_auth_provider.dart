import 'dart:async';
import 'package:flutter/foundation.dart';
import '../models/auth_state.dart';
import '../models/employee_user.dart';
import '../repositories/employee_auth_repository.dart';
import 'auth_route_refresh_notifier.dart';

class EmployeeAuthProvider extends ChangeNotifier {
  final EmployeeAuthRepository _repository;
  AuthState _state = const AuthState();
  Timer? _countdownTimer;
  bool _sessionChecked = false;
  bool _canUseOtpFallback = false;
  Future<void>? _sessionCheckFuture;

  /// Invoked whenever the session ends — manual sign-out, account deletion,
  /// or a definitively rejected token refresh. Wired in `main.dart` to clear
  /// employee-specific cached data. Device preferences (theme, language) are
  /// intentionally not touched.
  void Function()? onSessionCleared;
  Future<void> Function()? onBeforeSessionCleared;

  EmployeeAuthProvider({required EmployeeAuthRepository repository})
      : _repository = repository {
    _sessionCheckFuture = checkExistingSession();
  }

  AuthState get state => _state;
  EmployeeUser? get currentUser => _state.user;
  bool get isLoading => _state.isLoading;
  bool get isAuthenticated => _state.isAuthenticated;
  bool get sessionChecked => _sessionChecked;
  bool get canUseOtpFallback => _canUseOtpFallback;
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
      _notifyAuthRouteChange();
      notifyListeners();
    }
  }

  void updateCurrentUser(EmployeeUser user) {
    _state = _state.copyWith(
      status: AuthStatus.authenticated,
      user: user,
    );
    _notifyAuthRouteChange();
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
    _canUseOtpFallback = false;
    if (_state.errorMessage != null || _state.status == AuthStatus.invalidOtp) {
      _state = _state.copyWith(
        errorMessage: null,
        clearErrorMessage: true,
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
      clearErrorMessage: true,
      phoneNumber: identifier,
      lastLoginMethod: LoginMethod.mobilePassword,
    );
    _canUseOtpFallback = false;
    notifyListeners();

    try {
      final user = await _repository.loginWithPassword(
        identifier: identifier,
        password: password,
      );

      _countdownTimer?.cancel();
      _canUseOtpFallback = false;
      _state = _state.copyWith(
        status: AuthStatus.authenticated,
        user: user,
        errorMessage: null,
        clearErrorMessage: true,
      );
      _notifyAuthRouteChange();
      notifyListeners();
      return AuthStatus.authenticated;
    } on InvalidCredentialsException catch (e) {
      _canUseOtpFallback = e.allowOtpFallback;
      _state = _state.copyWith(
        status: AuthStatus.error,
        errorMessage: e.message,
      );
      notifyListeners();
      return AuthStatus.error;
    } catch (e) {
      _canUseOtpFallback = false;
      _state = _state.copyWith(
        status: AuthStatus.error,
        errorMessage: e.toString().replaceFirst('Exception: ', ''),
      );
      notifyListeners();
      return AuthStatus.error;
    }
  }

  Future<void> setPassword({required String password}) async {
    await _repository.setPassword(password: password);
    final user = _state.user;
    if (user != null) {
      updateCurrentUser(user.copyWith(mustChangePassword: false));
    }
  }

  Future<bool> sendOtp(String mobileNumber) async {
    _canUseOtpFallback = false;
    _state = _state.copyWith(
      status: AuthStatus.authenticating,
      phoneNumber: mobileNumber,
      errorMessage: null,
      clearErrorMessage: true,
      lastLoginMethod: LoginMethod.mobileOtp,
    );
    notifyListeners();

    try {
      await _repository.sendOtp(mobileNumber);
      _startResendCountdown();
      _state = _state.copyWith(
        status: AuthStatus.otpSent,
        errorMessage: null,
        clearErrorMessage: true,
      );
      notifyListeners();
      return true;
    } on UserNotFoundException catch (_) {
      _state = _state.copyWith(
        status: AuthStatus.error,
        errorMessage: 'User not found',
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

  Future<AuthStatus> verifyOtp(String otp) async {
    final phone = _state.phoneNumber ?? '';
    _state = _state.copyWith(
      status: AuthStatus.authenticating,
      errorMessage: null,
      clearErrorMessage: true,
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
        clearErrorMessage: true,
      );
      _notifyAuthRouteChange();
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
    } on UserNotFoundException catch (_) {
      _state = _state.copyWith(
        status: AuthStatus.error,
        errorMessage: 'User not found',
      );
      notifyListeners();
      return AuthStatus.error;
    } catch (e) {
      _state = _state.copyWith(
        status: AuthStatus.error,
        errorMessage: e.toString().replaceFirst('Exception: ', ''),
      );
      notifyListeners();
      return AuthStatus.error;
    }
  }

  Future<bool> verifyPasswordResetOtp(String otp) async {
    final phone = _state.phoneNumber ?? '';
    if (_repository is! EmployeePasswordResetRepository) {
      _state = _state.copyWith(
        status: AuthStatus.error,
        errorMessage: 'Password reset is unavailable. Please try again later.',
      );
      notifyListeners();
      return false;
    }

    _state = _state.copyWith(
      status: AuthStatus.authenticating,
      errorMessage: null,
      clearErrorMessage: true,
    );
    notifyListeners();
    try {
      await (_repository as EmployeePasswordResetRepository)
          .verifyPasswordResetOtp(mobileNumber: phone, otp: otp);
      _state = _state.copyWith(
        status: AuthStatus.otpSent,
        errorMessage: null,
        clearErrorMessage: true,
      );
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
    String? identifier,
    required String otp,
    required String newPassword,
  }) async {
    final target = identifier ?? _state.phoneNumber ?? '';
    _state = _state.copyWith(
      status: AuthStatus.authenticating,
      errorMessage: null,
      clearErrorMessage: true,
    );
    notifyListeners();

    try {
      await _repository.resetPassword(
        identifier: target,
        otp: otp,
        newPassword: newPassword,
      );
      _countdownTimer?.cancel();
      _state = AuthState(phoneNumber: target);
      notifyListeners();
      return true;
    } catch (error) {
      _state = _state.copyWith(
        status: AuthStatus.error,
        errorMessage: error.toString().replaceFirst('Exception: ', ''),
      );
      notifyListeners();
      return false;
    }
  }

  /// Changes the password of the authenticated employee. Requires the
  /// current password; throws if the repository rejects the change.
  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  }) async {
    _state = _state.copyWith(
      status: AuthStatus.authenticating,
      errorMessage: null,
      clearErrorMessage: true,
    );
    notifyListeners();

    try {
      await _repository.changePassword(
        currentPassword: currentPassword,
        newPassword: newPassword,
      );
      _state = _state.copyWith(
        status: _state.user != null ? AuthStatus.authenticated : _state.status,
      );
      notifyListeners();
    } catch (e) {
      _state = _state.copyWith(
        status:
            _state.user != null ? AuthStatus.authenticated : AuthStatus.error,
        errorMessage: e.toString().replaceFirst('Exception: ', ''),
      );
      notifyListeners();
      rethrow;
    }
  }

  Future<AuthStatus> authenticateWithSso(String email) async {
    _state = _state.copyWith(
      status: AuthStatus.authenticating,
      email: email,
      errorMessage: null,
      clearErrorMessage: true,
      lastLoginMethod: LoginMethod.companySso,
    );
    notifyListeners();

    try {
      final user = await _repository.authenticateWithSso(email);
      _state = _state.copyWith(
        status: AuthStatus.authenticated,
        user: user,
        errorMessage: null,
        clearErrorMessage: true,
      );
      _notifyAuthRouteChange();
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
    _canUseOtpFallback = false;
    await onBeforeSessionCleared?.call();
    await _repository.signOut();
    _state = const AuthState();
    onSessionCleared?.call();
    _notifyAuthRouteChange();
    notifyListeners();
  }

  Future<void> deleteAccount() async {
    _countdownTimer?.cancel();
    await onBeforeSessionCleared?.call();
    await _repository.deleteAccount();
    _state = const AuthState();
    onSessionCleared?.call();
    _notifyAuthRouteChange();
    notifyListeners();
  }

  void _notifyAuthRouteChange() {
    AuthRouteRefreshNotifier.instance.refresh();
  }

  @override
  void dispose() {
    _countdownTimer?.cancel();
    super.dispose();
  }
}
