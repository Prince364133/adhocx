import 'package:flutter/material.dart';
import '../../../services/auth_service.dart';
import '../../../theme/app_colors.dart';
import '../../../theme/app_radius.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../../../widgets/common/app_primary_button.dart';

class WaitlistRejectedWidget extends StatelessWidget {
  final String reason;
  final List<VerificationRejectedItem> rejectedItems;
  final VoidCallback onReApply;
  final void Function(VerificationRejectedItem item)? onReUploadItem;
  final VoidCallback? onSignOut;
  final bool isSigningOut;
  final bool isBusiness;

  const WaitlistRejectedWidget({
    super.key,
    required this.reason,
    this.rejectedItems = const [],
    required this.onReApply,
    this.onReUploadItem,
    this.onSignOut,
    this.isSigningOut = false,
    this.isBusiness = false,
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return SingleChildScrollView(
      padding: const EdgeInsets.all(AppSpacing.xxl),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Container(
            width: 84,
            height: 84,
            decoration: BoxDecoration(
              color: AppColors.error.withValues(alpha: 0.15),
              shape: BoxShape.circle,
              border: Border.all(color: AppColors.error, width: 2),
            ),
            child: const Icon(
              Icons.cancel_rounded,
              color: AppColors.error,
              size: 48,
            ),
          ),
          const SizedBox(height: AppSpacing.xxl),
          Text(
            isBusiness ? 'Corporate Application Requires Updates' : 'Application Requires Updates',
            style: AppTypography.display(
              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
              fontWeight: FontWeight.w800,
            ),
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: AppSpacing.md),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(AppSpacing.lg),
            decoration: BoxDecoration(
              color: AppColors.error.withValues(alpha: 0.1),
              borderRadius: BorderRadius.circular(AppRadius.lg),
              border: Border.all(color: AppColors.error.withValues(alpha: 0.35)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Icon(Icons.info_outline_rounded, color: AppColors.error, size: 16),
                    const SizedBox(width: AppSpacing.xs),
                    Text(
                      'Verification Officer Feedback',
                      style: AppTypography.caption(
                        color: AppColors.error,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.sm),
                Text(
                  reason,
                  style: AppTypography.body(
                    color: isDark ? AppColors.errorContainer : AppColors.error,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ],
            ),
          ),
          if (rejectedItems.isNotEmpty) ...[
            const SizedBox(height: AppSpacing.lg),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(AppSpacing.lg),
              decoration: BoxDecoration(
                color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                borderRadius: BorderRadius.circular(AppRadius.lg),
                border: Border.all(
                  color: isDark ? AppColors.borderDark : AppColors.borderLight,
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Documents / Fields to Re-Upload (${rejectedItems.length})',
                    style: AppTypography.caption(
                      color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.xs),
                  Text(
                    'Only these flagged items need to be updated. Your other uploaded documents are preserved.',
                    style: AppTypography.caption(
                      color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                  ...rejectedItems.map((item) {
                    final isField = item.category == 'BASIC_DETAILS' ||
                        item.category == 'VEHICLE_DETAIL' ||
                        item.category == 'VENDOR_DETAILS';
                    return Container(
                      margin: const EdgeInsets.only(bottom: AppSpacing.sm),
                      padding: const EdgeInsets.all(AppSpacing.md),
                      decoration: BoxDecoration(
                        color: AppColors.error.withValues(alpha: 0.06),
                        borderRadius: BorderRadius.circular(AppRadius.md),
                        border: Border.all(color: AppColors.error.withValues(alpha: 0.3)),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            isField ? Icons.edit_note_rounded : Icons.upload_file_rounded,
                            color: AppColors.error,
                            size: 20,
                          ),
                          const SizedBox(width: AppSpacing.sm),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  item.label,
                                  style: AppTypography.body(
                                    color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                if (item.note != null && item.note!.isNotEmpty) ...[
                                  const SizedBox(height: 2),
                                  Text(
                                    item.note!,
                                    style: AppTypography.caption(
                                      color: isDark ? AppColors.errorContainer : AppColors.error,
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                          const SizedBox(width: AppSpacing.sm),
                          TextButton(
                            onPressed: isSigningOut
                                ? null
                                : () {
                                    if (onReUploadItem != null) {
                                      onReUploadItem!(item);
                                    } else {
                                      onReApply();
                                    }
                                  },
                            style: TextButton.styleFrom(
                              backgroundColor: AppColors.error.withValues(alpha: 0.12),
                              foregroundColor: AppColors.error,
                              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(AppRadius.sm),
                              ),
                            ),
                            child: Text(
                              isField ? 'Edit' : 'Re-Upload',
                              style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12),
                            ),
                          ),
                        ],
                      ),
                    );
                  }),
                ],
              ),
            ),
          ],
          const SizedBox(height: AppSpacing.xxxl),
          AppPrimaryButton(
            text: isBusiness
                ? 'Update Corporate Details & Re-Submit'
                : (rejectedItems.isNotEmpty
                    ? 'Re-Upload Flagged Items & Re-Apply'
                    : 'Re-Upload Documents & Re-Apply'),
            icon: isBusiness ? Icons.edit_note_rounded : Icons.upload_file_rounded,
            onPressed: isSigningOut ? null : onReApply,
          ),
          if (onSignOut != null) ...[
            const SizedBox(height: AppSpacing.md),
            SizedBox(
              width: double.infinity,
              child: OutlinedButton.icon(
                onPressed: isSigningOut ? null : onSignOut,
                icon: isSigningOut
                    ? const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.redAccent,
                        ),
                      )
                    : const Icon(Icons.logout_rounded, size: 18, color: Colors.redAccent),
                label: Text(
                  isSigningOut ? 'Signing Out...' : 'Sign Out',
                  style: const TextStyle(color: Colors.redAccent, fontWeight: FontWeight.w600),
                ),
                style: OutlinedButton.styleFrom(
                  side: BorderSide(color: Colors.redAccent.withValues(alpha: 0.4)),
                  padding: const EdgeInsets.symmetric(vertical: AppSpacing.md),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(AppRadius.md),
                  ),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
