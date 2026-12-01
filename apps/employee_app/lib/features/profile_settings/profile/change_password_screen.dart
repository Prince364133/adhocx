import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import '../../../shared/components/components.dart';
import '../../../routes/app_routes.dart';
import '../../../state/employee_auth_provider.dart';
import '../../../theme/app_colors.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../../../theme/employee_palette.dart';

class ChangePasswordScreen extends StatefulWidget {
  const ChangePasswordScreen({super.key});

  @override
  State<ChangePasswordScreen> createState() => _ChangePasswordScreenState();
}

class _ChangePasswordScreenState extends State<ChangePasswordScreen> {
  static const _minimumPasswordLength = 6;

  final _currentPassword = TextEditingController();
  final _newPassword = TextEditingController();
  final _confirmPassword = TextEditingController();
  bool _isUpdating = false;
  String? _submissionError;

  @override
  void dispose() {
    _currentPassword.dispose();
    _newPassword.dispose();
    _confirmPassword.dispose();
    super.dispose();
  }

  bool get _canSubmit =>
      !_isUpdating &&
      _currentPassword.text.isNotEmpty &&
      _newPassword.text.length >= _minimumPasswordLength &&
      _newPassword.text.length <= 100 &&
      _newPassword.text != _currentPassword.text &&
      _confirmPassword.text == _newPassword.text;

  String? get _newPasswordError {
    if (_newPassword.text.isEmpty) return null;
    if (_newPassword.text.length < _minimumPasswordLength) {
      return 'Use at least $_minimumPasswordLength characters.';
    }
    if (_newPassword.text.length > 100) {
      return 'Password must be 100 characters or fewer.';
    }
    if (_newPassword.text == _currentPassword.text) {
      return 'New password must differ from your current password.';
    }
    return null;
  }

  String? get _confirmPasswordError {
    if (_confirmPassword.text.isEmpty ||
        _confirmPassword.text == _newPassword.text) {
      return null;
    }
    return 'Passwords do not match.';
  }

  Future<void> _updatePassword() async {
    if (!_canSubmit) return;
    setState(() {
      _isUpdating = true;
      _submissionError = null;
    });

    try {
      await context.read<EmployeeAuthProvider>().changePassword(
            currentPassword: _currentPassword.text,
            newPassword: _newPassword.text,
          );
      if (!mounted) return;
      _currentPassword.clear();
      _newPassword.clear();
      _confirmPassword.clear();
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Your password has been changed successfully.'),
        ),
      );
      if (context.canPop()) context.pop();
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _submissionError =
            error.toString().replaceFirst('Exception: ', '').trim();
      });
    } finally {
      if (mounted) setState(() => _isUpdating = false);
    }
  }

  void _clearSubmissionError() {
    if (_submissionError != null) {
      setState(() => _submissionError = null);
    }
  }

  Future<void> _openForgotPassword() async {
    await context.read<EmployeeAuthProvider>().signOut();
    if (mounted) context.go(AppRoutes.mobileNumber);
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeAppBar(title: 'Change Password'),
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
                    'Update your password',
                    style: AppTypography.h3(
                      color: p.textPrimary,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  Text(
                    'Current Password means the password you use to sign in. If you have not set one or do not know it, use Forgot Password to verify your phone and set a new password.',
                    style: AppTypography.small(color: p.textSecondary),
                  ),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: TextButton(
                      onPressed: _isUpdating ? null : _openForgotPassword,
                      child: const Text('Forgot Password?'),
                    ),
                  ),
                  const SizedBox(height: AppSpacing.xl),
                  EmployeePasswordField(
                    controller: _currentPassword,
                    label: 'Current Password',
                    errorText: _currentPassword.text.isEmpty &&
                            _submissionError == 'Current password is required'
                        ? _submissionError
                        : null,
                    textInputAction: TextInputAction.next,
                    onChanged: (_) {
                      setState(() {});
                      _clearSubmissionError();
                    },
                  ),
                  const SizedBox(height: AppSpacing.lg),
                  EmployeePasswordField(
                    controller: _newPassword,
                    label: 'New Password',
                    errorText: _newPasswordError,
                    textInputAction: TextInputAction.next,
                    onChanged: (_) {
                      setState(() {});
                      _clearSubmissionError();
                    },
                  ),
                  const SizedBox(height: AppSpacing.lg),
                  EmployeePasswordField(
                    controller: _confirmPassword,
                    label: 'Confirm New Password',
                    errorText: _confirmPasswordError,
                    textInputAction: TextInputAction.done,
                    onChanged: (_) {
                      setState(() {});
                      _clearSubmissionError();
                    },
                  ),
                  if (_submissionError != null) ...[
                    const SizedBox(height: AppSpacing.md),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Icon(
                          Icons.error_outline_rounded,
                          size: 18,
                          color: AppColors.errorText,
                        ),
                        const SizedBox(width: AppSpacing.xs),
                        Expanded(
                          child: Text(
                            _submissionError!,
                            style: AppTypography.small(
                              color: AppColors.errorText,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                  const SizedBox(height: AppSpacing.xxl),
                  EmployeePrimaryButton(
                    label: 'Update Password',
                    isLoading: _isUpdating,
                    onPressed: _canSubmit ? _updatePassword : null,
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
