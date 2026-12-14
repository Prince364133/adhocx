import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:adhocx_employee/features/auth/widgets/employee_auth_layout.dart';
import 'package:adhocx_employee/models/auth_state.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/buttons/employee_primary_button.dart';
import 'package:adhocx_employee/shared/components/inputs/employee_otp_input.dart';
import 'package:adhocx_employee/state/employee_auth_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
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

    setState(() => _isSendingOtp = true);
    final sent = await auth.sendOtp('+91${_phoneController.text}');
    if (!mounted) return;
    setState(() {
      _isSendingOtp = false;
      _otpRequested = sent;
      if (sent) _otp = '';
    });
  }

  Future<void> _signIn() async {
    if (!_hasValidPhone || !_otpRequested || _otp.length != 6) return;

    setState(() => _isVerifyingOtp = true);
    final auth = context.read<EmployeeAuthProvider>();
    final result = await auth.verifyOtp(_otp);
    if (!mounted) return;
    setState(() => _isVerifyingOtp = false);

    if (result == AuthStatus.authenticated) {
      context.go(AppRoutes.homeUpcomingPickup);
    } else if (result == AuthStatus.notEligible) {
      context.go(AppRoutes.transportUnavailable);
    }
  }

  String _otpActionLabel(EmployeeAuthProvider auth) {
    if (_isSendingOtp) return 'Sending OTP...';
    if (!_otpRequested) return 'Send OTP';
    if (auth.resendCountdown > 0) {
      return 'Resend OTP in 00:${auth.resendCountdown.toString().padLeft(2, '0')}';
    }
    return 'Resend OTP';
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<EmployeeAuthProvider>();
    final canSignIn = _hasValidPhone && _otpRequested && _otp.length == 6;
    final errorMessage = auth.errorMessage;
    final heroHeight = (MediaQuery.sizeOf(context).height * 0.22)
        .clamp(128.0, 190.0)
        .toDouble();

    return Scaffold(
      backgroundColor: AppColors.deepPurple,
      resizeToAvoidBottomInset: true,
      body: Stack(
        fit: StackFit.expand,
        children: [
          const EmployeeAuthPhotoBackdrop(),
          SafeArea(
            bottom: false,
            child: Column(
              children: [
                SizedBox(
                  height: heroHeight,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: AppSpacing.pageHorizontal,
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        IconButton(
                          tooltip: 'Back',
                          onPressed: () => context.go(AppRoutes.welcome),
                          style: IconButton.styleFrom(
                            foregroundColor: Colors.white,
                            backgroundColor: Colors.white.withAlpha(24),
                          ),
                          icon: const Icon(Icons.arrow_back_rounded),
                        ),
                        const Spacer(),
                        const Padding(
                          padding: EdgeInsets.only(top: 10),
                          child: EmployeeBrandLogo(
                            fontSize: 24,
                            logoTheme: LogoTheme.dark,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                Expanded(
                  child: EmployeeAuthPanel(
                    padding: const EdgeInsets.fromLTRB(24, 26, 24, 16),
                    child: Column(
                      children: [
                        Expanded(
                          child: SingleChildScrollView(
                            keyboardDismissBehavior:
                                ScrollViewKeyboardDismissBehavior.onDrag,
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Sign in',
                                  style: AppTypography.h1(
                                    color: AppColors.employeeHeader,
                                    fontSize: 26,
                                  ),
                                ),
                                const SizedBox(height: AppSpacing.xs),
                                Text(
                                  'Enter your registered phone number to continue.',
                                  style: AppTypography.body(
                                    color: AppColors.textSecondaryLight,
                                  ),
                                ),
                                const SizedBox(height: AppSpacing.lg),
                                Text(
                                  'Phone number',
                                  style: AppTypography.label(
                                    color: AppColors.textPrimaryLight,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                const SizedBox(height: AppSpacing.xs),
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
                                    prefixText: '+91  ',
                                    prefixStyle: AppTypography.bodyMedium(
                                      color: AppColors.employeeHeader,
                                      fontWeight: FontWeight.w600,
                                    ),
                                    hintText: 'Enter mobile number',
                                    hintStyle: AppTypography.body(
                                      color: AppColors.textMutedLight,
                                    ),
                                    filled: true,
                                    fillColor: AppColors.surfaceLight,
                                    contentPadding: const EdgeInsets.symmetric(
                                      horizontal: 16,
                                      vertical: 15,
                                    ),
                                    enabledBorder: OutlineInputBorder(
                                      borderRadius: AppRadius.borderMd,
                                      borderSide: const BorderSide(
                                        color: AppColors.employeeBorder,
                                      ),
                                    ),
                                    focusedBorder: OutlineInputBorder(
                                      borderRadius: AppRadius.borderMd,
                                      borderSide: const BorderSide(
                                        color: AppColors.employeeHeader,
                                        width: 1.5,
                                      ),
                                    ),
                                    errorBorder: OutlineInputBorder(
                                      borderRadius: AppRadius.borderMd,
                                      borderSide: const BorderSide(
                                        color: AppColors.error,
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
                                const SizedBox(height: AppSpacing.lg),
                                Row(
                                  children: [
                                    Expanded(
                                      child: Text(
                                        'One-time password',
                                        style: AppTypography.label(
                                          color: AppColors.textPrimaryLight,
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                    ),
                                    TextButton(
                                      onPressed: _hasValidPhone &&
                                              !_isSendingOtp &&
                                              (!_otpRequested ||
                                                  auth.resendCountdown == 0)
                                          ? _sendOtp
                                          : null,
                                      style: TextButton.styleFrom(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 4,
                                          vertical: 2,
                                        ),
                                        minimumSize: Size.zero,
                                        tapTargetSize:
                                            MaterialTapTargetSize.shrinkWrap,
                                      ),
                                      child: Text(
                                        _otpActionLabel(auth),
                                        style: AppTypography.small(
                                          color: AppColors.employeeHeader,
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: AppSpacing.sm),
                                EmployeeOtpInput(
                                  key: ValueKey(
                                    '${_otpRequested}_${_phoneController.text}',
                                  ),
                                  autofocus: false,
                                  hasError: auth.state.status ==
                                      AuthStatus.invalidOtp,
                                  onChanged: (value) => setState(() {
                                    _otp = value;
                                  }),
                                  onCompleted: (value) => setState(() {
                                    _otp = value;
                                  }),
                                ),
                                const SizedBox(height: AppSpacing.sm),
                                Text(
                                  _otpRequested
                                      ? 'Enter the 6-digit code sent to +91 ${_phoneController.text}.'
                                      : 'Request a code to verify your phone number.',
                                  style: AppTypography.small(
                                    color: AppColors.textSecondaryLight,
                                  ),
                                ),
                                if (errorMessage != null) ...[
                                  const SizedBox(height: AppSpacing.sm),
                                  Row(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      const Icon(
                                        Icons.error_outline_rounded,
                                        size: 17,
                                        color: AppColors.errorText,
                                      ),
                                      const SizedBox(width: AppSpacing.xs),
                                      Expanded(
                                        child: Text(
                                          errorMessage,
                                          style: AppTypography.small(
                                            color: AppColors.errorText,
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ),
                        const SizedBox(height: AppSpacing.md),
                        EmployeePrimaryButton(
                          label: 'Sign in',
                          icon: Icons.arrow_forward_rounded,
                          height: 52,
                          borderRadius: 14,
                          isLoading: _isVerifyingOtp,
                          onPressed:
                              canSignIn && !_isVerifyingOtp ? _signIn : null,
                        ),
                      ],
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
