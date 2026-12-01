import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../../routes/app_routes.dart';
import '../../../shared/components/components.dart';
import '../../../state/employee_auth_provider.dart';
import '../../../theme/app_colors.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../../../theme/employee_palette.dart';

class ResetPasswordScreen extends StatefulWidget {
  final String phoneNumber;
  final String otp;

  const ResetPasswordScreen({
    super.key,
    required this.phoneNumber,
    required this.otp,
  });

  @override
  State<ResetPasswordScreen> createState() => _ResetPasswordScreenState();
}

class _ResetPasswordScreenState extends State<ResetPasswordScreen> {
  static const _minimumPasswordLength = 6;

  final _passwordController = TextEditingController();
  final _confirmController = TextEditingController();
  bool _isSubmitting = false;
  String? _errorMessage;

  @override
  void dispose() {
    _passwordController.dispose();
    _confirmController.dispose();
    super.dispose();
  }

  bool get _canSubmit =>
      !_isSubmitting &&
      _passwordController.text.length >= _minimumPasswordLength &&
      _passwordController.text.length <= 100 &&
      _confirmController.text == _passwordController.text;

  Future<void> _submit() async {
    if (!_canSubmit) return;
    setState(() {
      _isSubmitting = true;
      _errorMessage = null;
    });
    try {
      final authProvider = context.read<EmployeeAuthProvider>();
      final ok = await authProvider.resetPassword(
        identifier: widget.phoneNumber,
        otp: widget.otp,
        newPassword: _passwordController.text,
      );
      if (!ok) {
        throw Exception(
            authProvider.errorMessage ?? 'Unable to reset password.');
      }
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
            content: Text(
                'Your password has been reset. Sign in with your new password.')),
      );
      context.go(AppRoutes.mobileNumber);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _errorMessage = error.toString().replaceFirst('Exception: ', '').trim();
      });
    } finally {
      if (mounted) setState(() => _isSubmitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final password = _passwordController.text;
    final confirm = _confirmController.text;
    final passwordError = password.isEmpty
        ? null
        : password.length < _minimumPasswordLength
            ? 'Use at least $_minimumPasswordLength characters.'
            : password.length > 100
                ? 'Password must be 100 characters or fewer.'
                : null;

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeAppBar(title: 'Reset Password'),
      body: SafeArea(
        child: Align(
          alignment: Alignment.topCenter,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 560),
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(AppSpacing.pageHorizontal),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    'Choose a new password',
                    style: AppTypography.h3(
                      color: p.textPrimary,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  Text(
                    'Set a password for ${widget.phoneNumber}. It must contain at least $_minimumPasswordLength characters.',
                    style: AppTypography.small(color: p.textSecondary),
                  ),
                  const SizedBox(height: AppSpacing.xl),
                  EmployeePasswordField(
                    controller: _passwordController,
                    label: 'New Password',
                    errorText: passwordError,
                    textInputAction: TextInputAction.next,
                    onChanged: (_) => setState(() => _errorMessage = null),
                  ),
                  const SizedBox(height: AppSpacing.lg),
                  EmployeePasswordField(
                    controller: _confirmController,
                    label: 'Confirm New Password',
                    errorText: confirm.isNotEmpty && confirm != password
                        ? 'Passwords do not match.'
                        : null,
                    textInputAction: TextInputAction.done,
                    onChanged: (_) => setState(() => _errorMessage = null),
                  ),
                  if (_errorMessage != null) ...[
                    const SizedBox(height: AppSpacing.md),
                    Text(
                      _errorMessage!,
                      style: AppTypography.small(color: AppColors.errorText),
                    ),
                  ],
                  const SizedBox(height: AppSpacing.xxl),
                  EmployeePrimaryButton(
                    label: 'Reset Password',
                    isLoading: _isSubmitting,
                    onPressed: _canSubmit ? _submit : null,
                    backgroundColor: AppColors.brightPurple,
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
