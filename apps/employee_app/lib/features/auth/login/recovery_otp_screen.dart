import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';
import 'package:adhocx_employee/state/employee_auth_provider.dart';
import 'package:adhocx_employee/routes/app_routes.dart';

/// Screen: Recovery OTP verification for the forgot-password flow.
/// Verifies the code WITHOUT authenticating, then hands off to the
/// set-new-password screen together with the verified OTP.
class RecoveryOtpScreen extends StatefulWidget {
  const RecoveryOtpScreen({super.key});

  @override
  State<RecoveryOtpScreen> createState() => _RecoveryOtpScreenState();
}

class _RecoveryOtpScreenState extends State<RecoveryOtpScreen> {
  String _otpCode = '';
  bool _hasError = false;
  bool _isVerifying = false;
  bool _isResending = false;
  String? _errorMessage;

  Future<void> _handleVerify() async {
    final authProvider = context.read<EmployeeAuthProvider>();
    if (_isVerifying || authProvider.isLoading) return;

    if (_otpCode.length < 6) {
      setState(() {
        _hasError = true;
        _errorMessage = 'Please enter all 6 digits of the OTP code.';
      });
      return;
    }

    setState(() => _isVerifying = true);
    final ok = await authProvider.verifyRecoveryOtp(_otpCode);
    if (!mounted) return;

    if (ok) {
      final phone = authProvider.currentPhone ?? '';
      context.push(
        AppRoutes.resetPassword,
        extra: {'identifier': phone, 'otp': _otpCode},
      );
    } else {
      setState(() {
        _isVerifying = false;
        _hasError = true;
        _errorMessage =
            authProvider.errorMessage ?? 'Invalid OTP. Please try again.';
      });
    }
  }

  Future<void> _handleResend() async {
    final authProvider = context.read<EmployeeAuthProvider>();
    if (_isResending ||
        authProvider.resendCountdown > 0 ||
        authProvider.isLoading) {
      return;
    }
    final phone = authProvider.currentPhone;
    if (phone == null || phone.isEmpty) return;

    setState(() => _isResending = true);
    final sent = await authProvider.requestPasswordReset(phone);
    if (!mounted) return;
    setState(() => _isResending = false);

    if (sent) {
      setState(() {
        _hasError = false;
        _errorMessage = null;
        _otpCode = '';
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('A new 6-digit OTP code has been sent.'),
          backgroundColor: AppColors.primary,
          duration: Duration(seconds: 2),
        ),
      );
    } else {
      setState(() {
        _hasError = true;
        _errorMessage =
            authProvider.errorMessage ?? 'Unable to send a new OTP. Try again.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final authProvider = context.watch<EmployeeAuthProvider>();
    final reduceMotion = MediaQuery.disableAnimationsOf(context);
    final phone = (authProvider.currentPhone != null &&
            authProvider.currentPhone!.isNotEmpty)
        ? authProvider.currentPhone!
        : 'your registered number';
    final countdown = authProvider.resendCountdown;
    final countdownFormatted = '00:${countdown.toString().padLeft(2, '0')}';
    final p = EmployeePalette.of(context);

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeAppBar(),
      resizeToAvoidBottomInset: true,
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: SingleChildScrollView(
                keyboardDismissBehavior:
                    ScrollViewKeyboardDismissBehavior.onDrag,
                padding: const EdgeInsets.symmetric(
                  horizontal: AppSpacing.pageHorizontal,
                  vertical: AppSpacing.sm,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Verify OTP',
                      style: AppTypography.h2(color: p.textPrimary),
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    Text(
                      'Enter the 6-digit code sent to\n$phone',
                      style: AppTypography.body(color: p.textSecondary),
                    ),
                    const SizedBox(height: AppSpacing.xxxl + 4),
                    EmployeeOtpInput(
                      length: 6,
                      hasError: _hasError,
                      onChanged: (val) {
                        setState(() {
                          _otpCode = val;
                          if (_hasError) {
                            _hasError = false;
                            _errorMessage = null;
                          }
                        });
                      },
                      onCompleted: (val) {
                        _otpCode = val;
                        _handleVerify();
                      },
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    AnimatedSize(
                      duration: reduceMotion
                          ? Duration.zero
                          : const Duration(milliseconds: 200),
                      curve: Curves.easeOutCubic,
                      child: AnimatedSwitcher(
                        duration: reduceMotion
                            ? Duration.zero
                            : const Duration(milliseconds: 180),
                        switchInCurve: Curves.easeOutCubic,
                        switchOutCurve: Curves.easeInCubic,
                        transitionBuilder: (child, animation) => FadeTransition(
                          opacity: animation,
                          child: SlideTransition(
                            position: Tween<Offset>(
                              begin: const Offset(0, -0.08),
                              end: Offset.zero,
                            ).animate(animation),
                            child: child,
                          ),
                        ),
                        child: _hasError && _errorMessage != null
                            ? Padding(
                                key: ValueKey(_errorMessage),
                                padding: const EdgeInsets.only(
                                    bottom: AppSpacing.lg),
                                child: Row(
                                  children: [
                                    const Icon(
                                      Icons.error_outline_rounded,
                                      color: AppColors.errorText,
                                      size: 16,
                                    ),
                                    const SizedBox(width: AppSpacing.xs + 2),
                                    Expanded(
                                      child: Text(
                                        _errorMessage!,
                                        style: AppTypography.small(
                                          color: AppColors.errorText,
                                          fontWeight: FontWeight.w500,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              )
                            : const SizedBox.shrink(
                                key: ValueKey('recovery-otp-error-hidden'),
                              ),
                      ),
                    ),
                    Center(
                      child: AnimatedSwitcher(
                        duration: reduceMotion
                            ? Duration.zero
                            : const Duration(milliseconds: 180),
                        switchInCurve: Curves.easeOutCubic,
                        switchOutCurve: Curves.easeInCubic,
                        child: countdown > 0
                            ? Text(
                                'Resend OTP in $countdownFormatted',
                                key: const ValueKey('recovery-otp-countdown'),
                                style: AppTypography.small(
                                  color: p.textSecondary,
                                  fontWeight: FontWeight.w500,
                                ),
                              )
                            : TextButton(
                                key: const ValueKey('recovery-otp-resend'),
                                onPressed:
                                    authProvider.isLoading || _isResending
                                        ? null
                                        : _handleResend,
                                child: Text(
                                  'Resend OTP',
                                  style: AppTypography.label(
                                    color: p.accent,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.pageHorizontal,
                AppSpacing.sm,
                AppSpacing.pageHorizontal,
                AppSpacing.lg,
              ),
              child: EmployeePrimaryButton(
                label: 'Verify & Continue',
                isLoading: authProvider.isLoading || _isVerifying,
                onPressed: _otpCode.length == 6 ? _handleVerify : null,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
