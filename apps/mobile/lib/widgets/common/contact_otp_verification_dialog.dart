import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../core/utils/app_toast.dart';
import '../../services/auth_service.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_radius.dart';
import '../../theme/app_spacing.dart';
import '../../theme/app_typography.dart';

/// Authenticated 2-step OTP dialog for verifying and updating Email (SMTP) or Phone (SMS).
Future<UserModel?> showContactOtpVerificationDialog({
  required BuildContext context,
  required String channel, // 'EMAIL' or 'PHONE'
  String? currentValue,
  Future<void> Function(String channel, String value)? onRequestOtp,
  Future<UserModel> Function(String channel, String value, String otp)? onVerifyOtp,
}) {
  return showDialog<UserModel?>(
    context: context,
    barrierDismissible: false,
    builder: (dialogCtx) => _ContactOtpVerificationDialog(
      channel: channel,
      currentValue: currentValue,
      onRequestOtp: onRequestOtp,
      onVerifyOtp: onVerifyOtp,
    ),
  );
}

class _ContactOtpVerificationDialog extends StatefulWidget {
  final String channel;
  final String? currentValue;
  final Future<void> Function(String channel, String value)? onRequestOtp;
  final Future<UserModel> Function(String channel, String value, String otp)?
      onVerifyOtp;

  const _ContactOtpVerificationDialog({
    required this.channel,
    this.currentValue,
    this.onRequestOtp,
    this.onVerifyOtp,
  });

  @override
  State<_ContactOtpVerificationDialog> createState() =>
      _ContactOtpVerificationDialogState();
}

class _ContactOtpVerificationDialogState
    extends State<_ContactOtpVerificationDialog> {
  final TextEditingController _valueCtrl = TextEditingController();
  final TextEditingController _otpCtrl = TextEditingController();
  Timer? _resendTimer;

  bool _otpSent = false;
  bool _isSubmitting = false;
  String? _errorText;
  String _submittedTarget = '';
  int _cooldown = 0;

  bool get _isEmail => widget.channel.toUpperCase() == 'EMAIL';

  @override
  void dispose() {
    _resendTimer?.cancel();
    _valueCtrl.dispose();
    _otpCtrl.dispose();
    super.dispose();
  }

  void _startCooldown() {
    _resendTimer?.cancel();
    setState(() => _cooldown = 30);
    _resendTimer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted) {
        t.cancel();
        return;
      }
      if (_cooldown <= 1) {
        t.cancel();
        setState(() => _cooldown = 0);
      } else {
        setState(() => _cooldown--);
      }
    });
  }

  String? _validateInput(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) {
      return _isEmail
          ? 'Please enter a valid email address'
          : 'Please enter a 10-digit mobile number';
    }
    if (_isEmail) {
      if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(trimmed)) {
        return 'Enter a valid email address (e.g. name@domain.com)';
      }
      if (widget.currentValue != null &&
          trimmed.toLowerCase() == widget.currentValue!.trim().toLowerCase()) {
        return 'New email must differ from your current email';
      }
      return null;
    }
    final digits = trimmed.replaceAll(RegExp(r'\D'), '');
    final local10 =
        digits.length > 10 ? digits.substring(digits.length - 10) : digits;
    if (!RegExp(r'^[6-9]\d{9}$').hasMatch(local10)) {
      return 'Enter a valid 10-digit Indian mobile number';
    }
    final curDigits =
        (widget.currentValue ?? '').replaceAll(RegExp(r'\D'), '');
    final cur10 = curDigits.length > 10
        ? curDigits.substring(curDigits.length - 10)
        : curDigits;
    if (cur10.isNotEmpty && cur10 == local10) {
      return 'New mobile number must differ from your current number';
    }
    return null;
  }

  String _normalizeTarget(String raw) {
    if (_isEmail) return raw.trim().toLowerCase();
    final digits = raw.replaceAll(RegExp(r'\D'), '');
    final local10 =
        digits.length > 10 ? digits.substring(digits.length - 10) : digits;
    return '+91$local10';
  }

  Future<void> _sendOtp({String? overrideTarget}) async {
    final target = overrideTarget ?? _normalizeTarget(_valueCtrl.text);
    setState(() {
      _isSubmitting = true;
      _errorText = null;
    });
    try {
      final reqFn = widget.onRequestOtp ??
          (ch, val) => AuthService.instance.requestProfileContactOtp(
                channel: ch,
                value: val,
              );
      await reqFn(widget.channel.toUpperCase(), target);
      if (mounted) {
        setState(() {
          _submittedTarget = target;
          _otpSent = true;
          _isSubmitting = false;
        });
        _startCooldown();
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _isSubmitting = false;
          _errorText = AppToast.cleanErrorMessage(e);
        });
      }
    }
  }

  Future<void> _verifyOtp() async {
    final otp = _otpCtrl.text.trim();
    if (!RegExp(r'^\d{6}$').hasMatch(otp)) {
      setState(() => _errorText = 'Enter a valid 6-digit OTP');
      return;
    }
    setState(() {
      _isSubmitting = true;
      _errorText = null;
    });
    try {
      final verifyFn = widget.onVerifyOtp ??
          (ch, val, code) => AuthService.instance.verifyProfileContactOtp(
                channel: ch,
                value: val,
                otp: code,
              );
      final updatedUser = await verifyFn(
        widget.channel.toUpperCase(),
        _submittedTarget,
        otp,
      );
      if (mounted) {
        Navigator.of(context).pop(updatedUser);
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _isSubmitting = false;
          _errorText = AppToast.cleanErrorMessage(e);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return AlertDialog(
      backgroundColor: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.lg),
      ),
      title: Row(
        children: [
          Container(
            width: 36,
            height: 36,
            decoration: BoxDecoration(
              color: AppColors.primary.withValues(alpha: 0.14),
              shape: BoxShape.circle,
            ),
            child: Icon(
              _isEmail ? Icons.email_outlined : Icons.phone_outlined,
              color: AppColors.primary,
              size: 19,
            ),
          ),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Text(
              _isEmail
                  ? 'Update Email via OTP'
                  : 'Update Mobile Number via OTP',
              style: AppTypography.h4(
                color: isDark
                    ? AppColors.textPrimaryDark
                    : AppColors.textPrimaryLight,
                fontWeight: FontWeight.bold,
              ),
            ),
          ),
        ],
      ),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              _otpSent
                  ? 'Enter the 6-digit verification code sent to $_submittedTarget.'
                  : (_isEmail
                      ? 'We will send a 6-digit OTP via email to verify your new address before updating your account.'
                      : 'We will send a 6-digit SMS OTP to verify your new mobile number before updating your account.'),
              style: AppTypography.caption(
                color: isDark
                    ? AppColors.textSecondaryDark
                    : AppColors.textSecondaryLight,
              ),
            ),
            const SizedBox(height: AppSpacing.md),
            TextField(
              controller: _valueCtrl,
              enabled: !_otpSent && !_isSubmitting,
              keyboardType:
                  _isEmail ? TextInputType.emailAddress : TextInputType.phone,
              inputFormatters: _isEmail
                  ? null
                  : [
                      FilteringTextInputFormatter.digitsOnly,
                      LengthLimitingTextInputFormatter(10),
                    ],
              decoration: InputDecoration(
                labelText: _isEmail ? 'New Email Address' : 'New Mobile Number',
                hintText: _isEmail ? 'name@example.com' : '9876543210',
                prefixText: _isEmail ? null : '+91 ',
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(AppRadius.md),
                ),
              ),
            ),
            if (_otpSent) ...[
              const SizedBox(height: AppSpacing.md),
              TextField(
                controller: _otpCtrl,
                enabled: !_isSubmitting,
                keyboardType: TextInputType.number,
                inputFormatters: [
                  FilteringTextInputFormatter.digitsOnly,
                  LengthLimitingTextInputFormatter(6),
                ],
                decoration: InputDecoration(
                  labelText: '6-Digit Verification OTP',
                  hintText: 'Enter 6-digit OTP',
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(AppRadius.md),
                  ),
                ),
              ),
              const SizedBox(height: AppSpacing.xs),
              Align(
                alignment: Alignment.centerRight,
                child: TextButton(
                  onPressed: (_cooldown > 0 || _isSubmitting)
                      ? null
                      : () => _sendOtp(overrideTarget: _submittedTarget),
                  child: Text(
                    _cooldown > 0
                        ? 'Resend OTP in ${_cooldown}s'
                        : 'Resend OTP',
                  ),
                ),
              ),
            ],
            if (_errorText != null) ...[
              const SizedBox(height: AppSpacing.xs),
              Text(
                _errorText!,
                style: AppTypography.caption(
                  color: AppColors.error,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _isSubmitting ? null : () => Navigator.of(context).pop(null),
          child: const Text('Cancel'),
        ),
        if (!_otpSent)
          ElevatedButton(
            onPressed: _isSubmitting
                ? null
                : () {
                    final validationErr = _validateInput(_valueCtrl.text);
                    if (validationErr != null) {
                      setState(() => _errorText = validationErr);
                      return;
                    }
                    _sendOtp();
                  },
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.primary,
              foregroundColor: Colors.white,
            ),
            child: Text(_isSubmitting ? 'Sending...' : 'Send OTP'),
          )
        else
          ElevatedButton(
            onPressed: _isSubmitting ? null : _verifyOtp,
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.primary,
              foregroundColor: Colors.white,
            ),
            child: Text(_isSubmitting ? 'Verifying...' : 'Verify & Update'),
          ),
      ],
    );
  }
}
