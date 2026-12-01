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

  Future<void> resetPassword({
    required String identifier,
    required String otp,
    required String newPassword,
  }) async {
    if (_repository is! EmployeePasswordResetRepository) {
      throw UnsupportedError('Password reset is unavailable.');
    }
    try {
      await (_repository as EmployeePasswordResetRepository).resetPassword(
        identifier: identifier,
        otp: otp,
        newPassword: newPassword,
      );
      _countdownTimer?.cancel();
      _state = AuthState(phoneNumber: identifier);
      notifyListeners();
    } catch (error) {
      _state = _state.copyWith(
        status: AuthStatus.error,
        errorMessage: error.toString().replaceFirst('Exception: ', ''),
      );
      notifyListeners();
      rethrow;
    }
  }

  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  }) {
    return _repository.changePassword(
      currentPassword: currentPassword,
      newPassword: newPassword,
    );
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

  Future<void> signOut() async {
    _countdownTimer?.cancel();
    _canUseOtpFallback = false;
    await _repository.signOut();
    _state = const AuthState();
    _notifyAuthRouteChange();
    notifyListeners();
  }

  Future<void> deleteAccount() async {
    _countdownTimer?.cancel();
    await _repository.deleteAccount();
    _state = const AuthState();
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
