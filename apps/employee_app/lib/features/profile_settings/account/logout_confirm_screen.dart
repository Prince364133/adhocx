import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:adhocx_employee/shared/illustrations/profile_illustrations.dart';
import 'package:adhocx_employee/state/employee_auth_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

Future<void> showEmployeeLogoutConfirmation(BuildContext context) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.transparent,
    builder: (_) => const LogoutConfirmSheet(),
  );
}

class LogoutConfirmSheet extends StatefulWidget {
  const LogoutConfirmSheet({super.key});

  @override
  State<LogoutConfirmSheet> createState() => _LogoutConfirmSheetState();
}

class _LogoutConfirmSheetState extends State<LogoutConfirmSheet> {
  bool _isSigningOut = false;
  String? _errorMessage;

  Future<void> _signOut() async {
    if (_isSigningOut) return;
    setState(() {
      _isSigningOut = true;
      _errorMessage = null;
    });

    try {
      await context.read<EmployeeAuthProvider>().signOut();
      if (mounted) Navigator.of(context).maybePop();
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _isSigningOut = false;
        _errorMessage = error.toString().replaceFirst('Exception: ', '');
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Align(
      alignment: Alignment.bottomCenter,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 480),
        child: Container(
          width: double.infinity,
          decoration: BoxDecoration(
            color: p.surface,
            borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
          ),
          child: SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(26, 24, 26, 24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const SignOutConfirmBadge(),
                  const SizedBox(height: AppSpacing.xl),
                  Text(
                    'Sign out?',
                    style: AppTypography.h2(
                      color: p.textPrimary,
                      fontSize: 18,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  Text(
                    "You'll need to sign in again to access your trips.",
                    textAlign: TextAlign.center,
                    style: AppTypography.body(
                      color: AppColors.textSecondaryLight,
                      fontSize: 14,
                    ),
                  ),
                  if (_errorMessage != null) ...[
                    const SizedBox(height: AppSpacing.md),
                    Text(
                      _errorMessage!,
                      textAlign: TextAlign.center,
                      style: AppTypography.small(color: AppColors.errorText),
                    ),
                  ],
                  const SizedBox(height: AppSpacing.xl),
                  SizedBox(
                    width: double.infinity,
                    height: 48,
                    child: ElevatedButton(
                      onPressed: _isSigningOut ? null : _signOut,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: AppColors.error,
                        foregroundColor: Colors.white,
                        disabledBackgroundColor: AppColors.errorDisabled,
                        shape: RoundedRectangleBorder(
                          borderRadius: AppRadius.borderMd,
                        ),
                        elevation: 0,
                      ),
                      child: _isSigningOut
                          ? Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const SizedBox(
                                  width: 18,
                                  height: 18,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    valueColor: AlwaysStoppedAnimation<Color>(
                                      Colors.white,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: AppSpacing.sm),
                                Text(
                                  'Signing out...',
                                  style: AppTypography.button(
                                    color: Colors.white,
                                  ),
                                ),
                              ],
                            )
                          : Text(
                              'Sign out',
                              style: AppTypography.button(color: Colors.white),
                            ),
                    ),
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  SizedBox(
                    width: double.infinity,
                    height: 48,
                    child: OutlinedButton(
                      onPressed: _isSigningOut
                          ? null
                          : () => Navigator.of(context).maybePop(),
                      style: OutlinedButton.styleFrom(
                        backgroundColor: AppColors.employeeStaySignedInSurface,
                        foregroundColor: p.accent,
                        side: const BorderSide(
                          color: AppColors.employeeBorder,
                        ),
                        shape: RoundedRectangleBorder(
                          borderRadius: AppRadius.borderMd,
                        ),
                      ),
                      child: Text(
                        'Stay signed in',
                        style: AppTypography.button(
                          color: p.accent,
                        ),
                      ),
                    ),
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
