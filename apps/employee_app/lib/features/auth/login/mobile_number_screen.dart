import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:adhocx_employee/features/auth/widgets/employee_auth_layout.dart';
import 'package:adhocx_employee/models/auth_state.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/buttons/employee_primary_button.dart';
import 'package:adhocx_employee/shared/components/inputs/employee_otp_input.dart';
import 'package:adhocx_employee/shared/components/navigation/employee_app_bar.dart';
import 'package:adhocx_employee/state/employee_auth_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';
import 'package:adhocx_employee/widgets/employee_brand_logo.dart';

class MobileNumberScreen extends StatefulWidget {
  const MobileNumberScreen({super.key});

  @override
  State<MobileNumberScreen> createState() => _MobileNumberScreenState();
}

class _MobileNumberScreenState extends State<MobileNumberScreen> {
  final TextEditingController _phoneController = TextEditingController();
  String _otp = '';
  String? _phoneError;
  String? _otpError;
  int _otpShakeTrigger = 0;
  bool _otpRequested = false;
  bool _isSendingOtp = false;
  bool _isVerifyingOtp = false;

  bool get _hasValidPhone =>
      RegExp(r'^[6-9]\d{9}$').hasMatch(_phoneController.text);

  @override
  void dispose() {
    _phoneController.dispose();
    super.dispose();
  }

  void _onPhoneChanged(String value) {
    final auth = context.read<EmployeeAuthProvider>();
    auth.clearError();
    setState(() {
      _phoneError = value.length == 10 && !_hasValidPhone
          ? 'Enter a valid 10-digit Indian mobile number.'
          : null;
      _otpError = null;
      if (_otpRequested) {
        _otpRequested = false;
        _otp = '';
      }
    });
  }

  Future<void> _sendOtp() async {
    final auth = context.read<EmployeeAuthProvider>();
    if (!_hasValidPhone ||
        _isSendingOtp ||
        (_otpRequested && auth.resendCountdown > 0)) {
      return;
    }

    setState(() {
      _otpError = null;
      _isSendingOtp = true;
    });
    final sent = await auth.sendOtp('+91${_phoneController.text}');
    if (!mounted) return;
    setState(() {
      _isSendingOtp = false;
      _otpRequested = sent;
      if (sent) _otp = '';
    });
    if (sent) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('OTP sent successfully')),
      );
    }
  }

  Future<void> _completeOtp(String value) async {
    setState(() {
      _otp = value;
      _otpError = null;
    });
    await Future<void>.delayed(Duration.zero);
    if (mounted) await _signIn();
  }

  Future<void> _signIn() async {
    if (_isVerifyingOtp) return;

    final auth = context.read<EmployeeAuthProvider>();
    if (!_hasValidPhone) {
      setState(() {
        _phoneError = _phoneController.text.isEmpty
            ? 'Enter your 10-digit mobile number.'
            : 'Enter a valid 10-digit Indian mobile number.';
      });
      return;
    }

    if (_otp.length != 6) {
      auth.clearError();
      setState(() {
        _otpError = 'Enter the OTP';
        _otpShakeTrigger++;
      });
      return;
    }

    auth.setPhoneNumber('+91${_phoneController.text}');
    setState(() {
      _otpError = null;
      _isVerifyingOtp = true;
    });
    final result = await auth.verifyOtp(_otp);
    if (!mounted) return;
    setState(() {
      _isVerifyingOtp = false;
      if (result == AuthStatus.invalidOtp) {
        _otpShakeTrigger++;
      }
    });

    if (result == AuthStatus.authenticated) {
      context.go(AppRoutes.homeUpcomingPickup);
    } else if (result == AuthStatus.notEligible) {
      context.go(AppRoutes.transportUnavailable);
    }
  }

  String _otpActionLabel(EmployeeAuthProvider auth) {
    if (_isSendingOtp) return 'Sending OTP...';
    if (!_otpRequested) return 'Send OTP';
    return 'Resend OTP';
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final auth = context.watch<EmployeeAuthProvider>();
    final errorMessage = auth.errorMessage;
    final isUserNotFoundError = errorMessage != null &&
        (errorMessage.toLowerCase().contains('not found') ||
            errorMessage.toLowerCase().contains('no account found'));
    final displayOtpError =
        isUserNotFoundError ? 'User not found' : (_otpError ?? errorMessage);
    final hasPhoneFieldError = _phoneError != null || isUserNotFoundError;
    final screenHeight = MediaQuery.sizeOf(context).height;
    final compactLayout = screenHeight <= 700;
    final heroHeight = (screenHeight * (compactLayout ? 0.26 : 0.27))
        .clamp(128.0, compactLayout ? 212.0 : 224.0)
        .toDouble();

    return Scaffold(
      backgroundColor: AppColors.deepPurple,
      resizeToAvoidBottomInset: true,
      body: Stack(
        fit: StackFit.expand,
        children: [
          const EmployeeAuthPhotoBackdrop(
            imageHeightFactor: 0.4,
            imageAlignment: Alignment(0, 0.5),
          ),
          SafeArea(
            bottom: false,
            child: Column(
              children: [
                SizedBox(
                  height: heroHeight,
                  child: const Align(
                    alignment: Alignment.topLeft,
                    child: Padding(
                      padding: EdgeInsets.only(
                        left: 24,
                        top: AppSpacing.xxxl,
                      ),
                      child: EmployeeBrandLogo(
                        fontSize: 24,
                        logoTheme: LogoTheme.dark,
                        subtitle: 'EMPLOYEE',
                      ),
                    ),
                  ),
                ),
                Expanded(
                  child: EmployeeAuthPanel(
                    padding: const EdgeInsets.fromLTRB(
                      24,
                      28,
                      24,
                      16,
                    ),
                    child: SingleChildScrollView(
                      keyboardDismissBehavior:
                          ScrollViewKeyboardDismissBehavior.onDrag,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              EmployeeBackButton(
                                color: p.textPrimary,
                                onPressed: () => context.go(AppRoutes.welcome),
                              ),
                              const SizedBox(width: AppSpacing.sm + 2),
                              Text(
                                'Sign in',
                                style: AppTypography.h1(
                                  color: p.textPrimary,
                                  fontSize: 28,
                                ),
                              ),
                            ],
                          ),
                          SizedBox(
                            height:
                                compactLayout ? AppSpacing.lg : AppSpacing.xxl,
                          ),
                          Text(
                            'Use your registered mobile number and the 6-digit OTP sent to your phone.',
                            style: AppTypography.body(
                              color: p.textSecondary,
                              fontSize: 14,
                            ),
                          ),
                          SizedBox(
                            height:
                                compactLayout ? AppSpacing.md : AppSpacing.xxl,
                          ),
                          Text(
                            'Mobile number',
                            style: AppTypography.label(
                              color: p.textPrimary,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          const SizedBox(height: AppSpacing.sm),
                          TextField(
                            controller: _phoneController,
                            keyboardType: TextInputType.phone,
                            textInputAction: TextInputAction.done,
                            autofillHints: const [
                              AutofillHints.telephoneNumber,
                            ],
                            inputFormatters: [
                              FilteringTextInputFormatter.digitsOnly,
                              LengthLimitingTextInputFormatter(10),
                            ],
                            onChanged: _onPhoneChanged,
                            decoration: InputDecoration(
                              prefixIcon: Padding(
                                padding: const EdgeInsets.only(
                                  left: 14,
                                  right: 10,
                                ),
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Text(
                                      '+91',
                                      style: AppTypography.bodyMedium(
                                        color: p.textPrimary,
                                        fontWeight: FontWeight.w500,
                                      ),
                                    ),
                                    const SizedBox(width: 12),
                                    Container(
                                      key: const ValueKey(
                                        'employee-phone-prefix-divider',
                                      ),
                                      width: 1,
                                      height: 22,
                                      color: p.border,
                                    ),
                                    const SizedBox(width: 12),
                                  ],
                                ),
                              ),
                              prefixIconConstraints: const BoxConstraints(
                                minWidth: 0,
                                minHeight: 0,
                              ),
                              hintText: 'Enter mobile number',
                              hintStyle: AppTypography.body(
                                color: p.textMuted,
                              ),
                              filled: true,
                              fillColor: p.surface,
                              contentPadding: const EdgeInsets.symmetric(
                                horizontal: 0,
                                vertical: 13,
                              ),
                              enabledBorder: OutlineInputBorder(
                                borderRadius: AppRadius.borderLg,
                                borderSide: BorderSide(
                                  color: hasPhoneFieldError
                                      ? AppColors.error
                                      : p.border,
                                  width: hasPhoneFieldError ? 1.5 : 1.0,
                                ),
                              ),
                              focusedBorder: OutlineInputBorder(
                                borderRadius: AppRadius.borderLg,
                                borderSide: BorderSide(
                                  color: hasPhoneFieldError
                                      ? AppColors.error
                                      : p.accent,
                                  width: 1.5,
                                ),
                              ),
                              errorBorder: OutlineInputBorder(
                                borderRadius: AppRadius.borderLg,
                                borderSide: const BorderSide(
                                  color: AppColors.error,
                                ),
                              ),
                              focusedErrorBorder: OutlineInputBorder(
                                borderRadius: AppRadius.borderLg,
                                borderSide: const BorderSide(
                                  color: AppColors.error,
                                  width: 1.5,
                                ),
                              ),
                            ),
                          ),
                          if (_phoneError != null) ...[
                            const SizedBox(height: AppSpacing.xs),
                            Text(
                              _phoneError!,
                              style: AppTypography.small(
                                color: AppColors.errorText,
                              ),
                            ),
                          ],
                          SizedBox(
                            height:
                                compactLayout ? AppSpacing.xs : AppSpacing.sm,
                          ),
                          Align(
                            alignment: Alignment.centerRight,
                            child: TextButton(
                              onPressed: _hasValidPhone &&
                                      !_isSendingOtp &&
                                      (!_otpRequested ||
                                          auth.resendCountdown == 0)
                                  ? _sendOtp
                                  : null,
                              style: TextButton.styleFrom(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 4,
                                  vertical: AppSpacing.xs,
                                ),
                                minimumSize: Size.zero,
                                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                              ),
                              child: Text(
                                _otpActionLabel(auth),
                                style: AppTypography.small(
                                  color: p.accent,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                          ),
                          SizedBox(
                            height:
                                compactLayout ? AppSpacing.md : AppSpacing.xl,
                          ),
                          Text(
                            'Enter OTP',
                            style: AppTypography.label(
                              color: p.textPrimary,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          SizedBox(
                            height:
                                compactLayout ? AppSpacing.sm : AppSpacing.lg,
                          ),
                          EmployeeOtpInput(
                            key: ValueKey(
                              '${_otpRequested}_${_phoneController.text}',
                            ),
                            autofocus: false,
                            boxSize: 50,
                            boxHeight: 48,
                            shakeTrigger: _otpShakeTrigger,
                            hasError: _otpError != null ||
                                auth.state.status == AuthStatus.invalidOtp ||
                                isUserNotFoundError,
                            onChanged: (value) {
                              if (_otpError != null) {
                                setState(() {
                                  _otp = value;
                                  _otpError = null;
                                });
                              } else {
                                setState(() => _otp = value);
                              }
                              context.read<EmployeeAuthProvider>().clearError();
                            },
                            onCompleted: _completeOtp,
                          ),
                          if (displayOtpError != null) ...[
                            const SizedBox(height: AppSpacing.sm),
                            Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const Icon(
                                  Icons.error_outline_rounded,
                                  size: 17,
                                  color: AppColors.errorText,
                                ),
                                const SizedBox(width: AppSpacing.xs),
                                Expanded(
                                  child: Text(
                                    displayOtpError,
                                    style: AppTypography.small(
                                      color: AppColors.errorText,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ],
                          SizedBox(
                            height: compactLayout
                                ? AppSpacing.lg
                                : AppSpacing.xxl +
                                    AppSpacing.xl +
                                    AppSpacing.sm,
                          ),
                          EmployeePrimaryButton(
                            label: 'Sign in',
                            height: 48,
                            borderRadius: 12,
                            backgroundColor: AppColors.employeeHeader,
                            disabledBackgroundColor: AppColors.employeeHeader,
                            disabledForegroundColor: Colors.white,
                            isLoading: _isVerifyingOtp,
                            onPressed: _isVerifyingOtp ? null : _signIn,
                          ),
                          const SizedBox(height: AppSpacing.xxl),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
