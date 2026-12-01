import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/state/employee_auth_provider.dart';
import 'package:adhocx_employee/models/auth_state.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

/// Screen: Employee sign-in with registered Indian mobile number (+91) and
/// password. Password recovery lives behind the "Forgot password?" link.
///
/// Number entry uses the platform phone keyboard and remains editable at the
/// cursor, including selection and paste.
class MobileNumberScreen extends StatefulWidget {
  const MobileNumberScreen({super.key});

  @override
  State<MobileNumberScreen> createState() => _MobileNumberScreenState();
}

class _MobileNumberScreenState extends State<MobileNumberScreen> {
  final TextEditingController _inputController = TextEditingController();
  final TextEditingController _passwordController = TextEditingController();
  final FocusNode _inputFocus = FocusNode();
  bool _obscurePassword = true;

  @override
  void initState() {
    super.initState();
    _inputController.addListener(_rebuild);
    _passwordController.addListener(_rebuild);
    _inputFocus.addListener(_rebuild);
  }

  void _rebuild() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    _inputController.dispose();
    _passwordController.dispose();
    _inputFocus.dispose();
    super.dispose();
  }

  bool _isValidIndianMobile(String digits) =>
      RegExp(r'^[6-9]\d{9}$').hasMatch(digits);

  Future<void> _handleSignIn() async {
    final authProvider = context.read<EmployeeAuthProvider>();
    if (authProvider.isLoading) return;
    final digits = _inputController.text;
    final password = _passwordController.text;

    if (!_isValidIndianMobile(digits)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
              'Please enter a valid 10-digit Indian mobile number (e.g. 9876543210).'),
          backgroundColor: AppColors.error,
        ),
      );
      _inputFocus.requestFocus();
      return;
    }
    if (password.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Please enter your password.'),
          backgroundColor: AppColors.error,
        ),
      );
      return;
    }

    final status = await authProvider.loginWithPassword(
      identifier: digits,
      password: password,
    );
    if (mounted && status == AuthStatus.authenticated) {
      context.go(AppRoutes.employeeVerified);
    }
  }

  void _handleBack() {
    if (context.canPop()) {
      context.pop();
    } else {
      context.go(AppRoutes.welcome);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final authProvider = context.watch<EmployeeAuthProvider>();
    final isReady = _inputController.text.length == 10 &&
        _passwordController.text.isNotEmpty;

    return Scaffold(
      backgroundColor: p.background,
      // Body shrinks when the keyboard opens, keeping the CTA above it.
      resizeToAvoidBottomInset: true,
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: Align(
                alignment: Alignment.topCenter,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 560),
                  child: SizedBox(
                    width: double.infinity,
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
                          IconButton(
                            tooltip: 'Back',
                            onPressed: _handleBack,
                            padding: EdgeInsets.zero,
                            constraints: const BoxConstraints(),
                            icon: Icon(Icons.arrow_back, color: p.textPrimary),
                          ),
                          const SizedBox(height: AppSpacing.md),
                          Text(
                            'Sign In',
                            style: AppTypography.h2(color: p.textPrimary),
                          ),
                          const SizedBox(height: AppSpacing.sm),
                          Text(
                            'Enter your registered mobile number and password to continue.',
                            style: AppTypography.body(color: p.textSecondary),
                          ),
                          const SizedBox(height: AppSpacing.xxl),
                          _buildPhoneField(p),
                          const SizedBox(height: AppSpacing.lg),
                          _buildPasswordField(p),
                          Align(
                            alignment: Alignment.centerRight,
                            child: TextButton(
                              onPressed: () =>
                                  context.push(AppRoutes.forgotPassword),
                              child: Text(
                                'Forgot password?',
                                style: AppTypography.small(
                                  color: p.accent,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                          ),
                          if (authProvider.errorMessage != null) ...[
                            const SizedBox(height: AppSpacing.md),
                            Row(
                              children: [
                                const Icon(Icons.error_outline,
                                    size: 16, color: AppColors.errorText),
                                const SizedBox(width: AppSpacing.xs + 2),
                                Expanded(
                                  child: Text(
                                    authProvider.errorMessage!,
                                    style: AppTypography.small(
                                        color: AppColors.errorText),
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),

            // Pinned CTA remains visible above the platform keyboard.
            Align(
              alignment: Alignment.center,
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 560),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(
                    AppSpacing.pageHorizontal,
                    AppSpacing.sm,
                    AppSpacing.pageHorizontal,
                    AppSpacing.lg,
                  ),
                  child: EmployeePrimaryButton(
                    label: 'Sign In',
                    isLoading: authProvider.isLoading,
                    onPressed: isReady ? _handleSignIn : null,
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Matches the Driver phone field styling and accepts native keyboard input.
  Widget _buildPhoneField(EmployeePalette p) {
    final hasText = _inputController.text.isNotEmpty;

    OutlineInputBorder border(Color color, double width) => OutlineInputBorder(
          borderRadius: AppRadius.borderMd,
          borderSide: BorderSide(color: color, width: width),
        );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          'Mobile Number (India) *',
          style: AppTypography.caption(
            color: p.textSecondary,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: AppSpacing.xs),
        TextField(
          controller: _inputController,
          focusNode: _inputFocus,
          autofocus: true,
          keyboardType: TextInputType.phone,
          enableInteractiveSelection: true,
          inputFormatters: [IndianMobileNumberFormatter()],
          enableSuggestions: false,
          autocorrect: false,
          cursorColor: p.accent,
          style: AppTypography.body(color: p.textPrimary)
              .copyWith(letterSpacing: 0.6),
          decoration: InputDecoration(
            hintText: '98765 43210',
            hintStyle: AppTypography.body(color: p.textMuted),
            prefixIcon: Container(
              padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
              margin: const EdgeInsets.only(right: AppSpacing.sm),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Text('🇮🇳', style: TextStyle(fontSize: 16)),
                  const SizedBox(width: AppSpacing.xs + 1),
                  Text(
                    '+91',
                    style: AppTypography.body(
                      color: p.textPrimary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Container(
                    key: const ValueKey('employee-phone-prefix-divider'),
                    width: 2,
                    height: 18,
                    color: p.textSecondary,
                  ),
                ],
              ),
            ),
            suffixIcon: hasText
                ? IconButton(
                    tooltip: 'Clear number',
                    onPressed: () {
                      _inputController.clear();
                      _inputFocus.requestFocus();
                    },
                    icon: Icon(Icons.cancel, size: 18, color: p.textMuted),
                  )
                : null,
            filled: true,
            fillColor: p.isDark ? AppColors.surfaceElevatedDark : p.surface,
            contentPadding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.lg,
              vertical: AppSpacing.md,
            ),
            enabledBorder: border(p.border, 1.2),
            focusedBorder: border(p.accent, 1.8),
            errorBorder: border(AppColors.error, 1.2),
            focusedErrorBorder: border(AppColors.error, 1.8),
          ),
        ),
      ],
    );
  }

  Widget _buildPasswordField(EmployeePalette p) {
    final hasText = _passwordController.text.isNotEmpty;

    OutlineInputBorder border(Color color, double width) => OutlineInputBorder(
          borderRadius: AppRadius.borderMd,
          borderSide: BorderSide(color: color, width: width),
        );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          'Password *',
          style: AppTypography.caption(
            color: p.textSecondary,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: AppSpacing.xs),
        TextField(
          controller: _passwordController,
          obscureText: _obscurePassword,
          enableSuggestions: false,
          autocorrect: false,
          cursorColor: p.accent,
          style: AppTypography.body(color: p.textPrimary),
          decoration: InputDecoration(
            hintText: 'Enter your password',
            hintStyle: AppTypography.body(color: p.textMuted),
            suffixIcon: IconButton(
              tooltip: _obscurePassword ? 'Show password' : 'Hide password',
              onPressed: () =>
                  setState(() => _obscurePassword = !_obscurePassword),
              icon: Icon(
                _obscurePassword
                    ? Icons.visibility_outlined
                    : Icons.visibility_off_outlined,
                size: 20,
                color: p.textMuted,
              ),
            ),
            filled: true,
            fillColor: p.isDark ? AppColors.surfaceElevatedDark : p.surface,
            contentPadding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.lg,
              vertical: AppSpacing.md,
            ),
            enabledBorder: border(p.border, 1.2),
            focusedBorder: border(p.accent, 1.8),
            errorBorder: border(AppColors.error, 1.2),
            focusedErrorBorder: border(AppColors.error, 1.8),
          ),
        ),
        if (hasText && _passwordController.text.length < 6)
          Padding(
            padding: const EdgeInsets.only(top: AppSpacing.xs),
            child: Text(
              'Password must be at least 6 characters.',
              style: AppTypography.small(color: AppColors.errorText),
            ),
          ),
      ],
    );
  }
}

/// Normalises pasted or formatted Indian mobile numbers to 10 national digits.
class IndianMobileNumberFormatter extends TextInputFormatter {
  static String normalize(String raw) {
    var digits = raw.replaceAll(RegExp(r'[^0-9]'), '');
    // Full international form (+91 / 0091 / 91 + 10 digits) from paste/autofill.
    if (digits.startsWith('0091') && digits.length == 14) {
      digits = digits.substring(4);
    } else if (digits.startsWith('91') && digits.length == 12) {
      digits = digits.substring(2);
    }
    // Indian mobiles never start with 0 (trunk prefix) — drop it.
    digits = digits.replaceFirst(RegExp(r'^0+'), '');
    return digits;
  }

  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    final digits = normalize(newValue.text);
    if (digits.length > 10) return oldValue;
    // Plain digit typing/deleting: keep the caret where the user put it.
    if (digits == newValue.text) return newValue;
    return TextEditingValue(
      text: digits,
      selection: TextSelection.collapsed(offset: digits.length),
    );
  }
}
