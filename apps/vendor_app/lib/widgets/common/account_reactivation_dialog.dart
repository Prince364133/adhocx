import 'package:flutter/material.dart';
import '../../core/networking/api_client.dart';
import '../../core/utils/app_toast.dart';
import '../../services/auth_service.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_radius.dart';
import '../../theme/app_spacing.dart';
import '../../theme/app_typography.dart';

class DisabledAccountChallenge {
  final String reactivationToken;
  final String message;

  const DisabledAccountChallenge({
    required this.reactivationToken,
    required this.message,
  });
}

DisabledAccountChallenge? extractDisabledAccountChallenge(Object error) {
  if (error is! ApiException) return null;
  final data = error.data;
  if (data is! Map) return null;

  final errorNode = data['error'] is Map ? data['error'] as Map : null;
  final detailsNode = (errorNode?['details'] is Map
          ? errorNode!['details']
          : data['details'])
      as Map?;

  final code = (detailsNode?['code'] ??
          errorNode?['code'] ??
          data['code'] ??
          '')
      .toString()
      .toUpperCase();
  if (code != 'ACCOUNT_DISABLED') return null;

  final token = (detailsNode?['reactivationToken'] ??
          errorNode?['reactivationToken'] ??
          data['reactivationToken'] ??
          '')
      .toString()
      .trim();
  if (token.isEmpty) return null;

  return DisabledAccountChallenge(
    reactivationToken: token,
    message: error.message,
  );
}

Future<UserModel?> showAccountReactivationDialog({
  required BuildContext context,
  required Object error,
  Future<UserModel> Function(String reactivationToken)? onReactivate,
}) async {
  final challenge = extractDisabledAccountChallenge(error);
  if (challenge == null || !context.mounted) return null;

  final isDark = Theme.of(context).brightness == Brightness.dark;
  final reactivateFn = onReactivate ??
      (String tok) async {
        final res = await AuthService.instance.reactivateAccount(
          reactivationToken: tok,
        );
        return res.user;
      };

  return showDialog<UserModel?>(
    context: context,
    barrierDismissible: false,
    builder: (dialogCtx) {
      bool isReactivating = false;
      return StatefulBuilder(
        builder: (ctx, setDialogState) {
          return AlertDialog(
            backgroundColor:
                isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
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
                  child: const Icon(
                    Icons.person_outline_rounded,
                    color: AppColors.primary,
                    size: 20,
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: Text(
                    'Account Already Exists',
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
            content: Text(
              'Your account already exists and is currently disabled. Would you like to reactivate your account to continue?',
              style: AppTypography.body(
                color: isDark
                    ? AppColors.textSecondaryDark
                    : AppColors.textSecondaryLight,
              ),
            ),
            actions: [
              TextButton(
                onPressed: isReactivating
                    ? null
                    : () => Navigator.of(dialogCtx).pop(null),
                child: Text(
                  'Cancel',
                  style: AppTypography.body(
                    color: isDark
                        ? AppColors.textSecondaryDark
                        : AppColors.textSecondaryLight,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              ElevatedButton.icon(
                onPressed: isReactivating
                    ? null
                    : () async {
                        setDialogState(() => isReactivating = true);
                        try {
                          final user =
                              await reactivateFn(challenge.reactivationToken);
                          if (dialogCtx.mounted) {
                            Navigator.of(dialogCtx).pop(user);
                          }
                        } catch (e) {
                          if (dialogCtx.mounted) {
                            setDialogState(() => isReactivating = false);
                            AppToast.showError(e, context: dialogCtx);
                          }
                        }
                      },
                icon: isReactivating
                    ? const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      )
                    : const Icon(Icons.refresh_rounded, size: 18),
                label: Text(
                  isReactivating ? 'Reactivating...' : 'Reactivate Account',
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  foregroundColor: Colors.white,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(AppRadius.md),
                  ),
                ),
              ),
            ],
          );
        },
      );
    },
  );
}
