import 'package:flutter/material.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_radius.dart';
import '../../theme/app_spacing.dart';
import '../../theme/app_typography.dart';

/// Document Upload Tile for KYC screens (Driving License, RC, Insurance, Photo)
class AppDocumentUploadTile extends StatelessWidget {
  final String title;
  final String subtitle;
  final IconData icon;
  final bool isUploaded;
  final bool isUploading;
  final String? uploadedFileName;
  final bool isVerifiedDigitally;
  final String? verifiedBadgeLabel;
  final String? verifiedSubtitle;
  final bool isRejected;
  final bool isReuploaded;
  final bool isPreserved;
  final String? rejectionNote;
  final VoidCallback onUploadTap;

  const AppDocumentUploadTile({
    super.key,
    required this.title,
    required this.subtitle,
    required this.icon,
    required this.isUploaded,
    required this.onUploadTap,
    this.isUploading = false,
    this.uploadedFileName,
    this.isVerifiedDigitally = false,
    this.verifiedBadgeLabel,
    this.verifiedSubtitle,
    this.isRejected = false,
    this.isReuploaded = false,
    this.isPreserved = false,
    this.rejectionNote,
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final bool effectiveDigitalVerified = isVerifiedDigitally && !isRejected;
    final bool isSatisfied = isUploaded || effectiveDigitalVerified;
    final greenColor =
        isDark ? AppColors.accentGreenLight : AppColors.accentGreenDark;
    const amberColor = AppColors.warningText;
    final bool needsReupload = isRejected && !isReuploaded;
    final Color statusBorderColor = needsReupload
        ? AppColors.error
        : ((effectiveDigitalVerified || isPreserved || isReuploaded)
            ? greenColor
            : (isUploaded
                ? AppColors.warning
                : (isDark ? AppColors.borderDark : AppColors.borderLight)));
    final Color statusIconBgColor = needsReupload
        ? AppColors.error.withValues(alpha: 0.14)
        : ((effectiveDigitalVerified || isPreserved || isReuploaded)
            ? (isDark
                ? AppColors.accentGreenLight.withValues(alpha: 0.15)
                : AppColors.successContainer)
            : (isUploaded
                ? AppColors.warning.withValues(alpha: 0.14)
                : (isDark
                    ? AppColors.surfaceElevatedDark
                    : AppColors.surfaceElevatedLight)));
    final Color statusIconColor = needsReupload
        ? AppColors.error
        : ((effectiveDigitalVerified || isPreserved || isReuploaded)
            ? greenColor
            : (isUploaded
                ? amberColor
                : (isDark ? AppColors.primaryLight : AppColors.primary)));

    final bool disableTap = isUploading || effectiveDigitalVerified || isPreserved;

    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: disableTap ? null : onUploadTap,
        borderRadius: BorderRadius.circular(AppRadius.md),
        child: Container(
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.lg,
            vertical: AppSpacing.md,
          ),
          decoration: BoxDecoration(
            color: needsReupload
                ? AppColors.error.withValues(alpha: isDark ? 0.10 : 0.05)
                : ((effectiveDigitalVerified || isPreserved || isReuploaded)
                    ? (isDark
                        ? greenColor.withValues(alpha: 0.08)
                        : AppColors.successContainer.withValues(alpha: 0.45))
                    : (isDark ? AppColors.surfaceDark : AppColors.surfaceLight)),
            borderRadius: BorderRadius.circular(AppRadius.md),
            border: Border.all(
              color: statusBorderColor,
              width: (isSatisfied || needsReupload) ? 1.5 : 1,
            ),
          ),
          child: Row(
            children: [
              // Icon Box
              Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(
                  color: statusIconBgColor,
                  borderRadius: BorderRadius.circular(AppRadius.sm),
                ),
                alignment: Alignment.center,
                child: Icon(
                  icon,
                  size: 22,
                  color: statusIconColor,
                ),
              ),
              const SizedBox(width: AppSpacing.md),

              // Title & Subtitle
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: AppTypography.body(
                        color: isDark
                            ? AppColors.textPrimaryDark
                            : AppColors.textPrimaryLight,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      needsReupload
                          ? (rejectionNote?.isNotEmpty == true
                              ? rejectionNote!
                              : 'Flagged by reviewer — please re-upload')
                          : isReuploaded
                              ? 'Re-uploaded — ready to submit'
                              : isPreserved
                                  ? 'Preserved — no re-upload needed'
                                  : effectiveDigitalVerified
                                      ? (verifiedSubtitle ??
                                          'Verified via DigiLocker — already uploaded')
                                      : isSatisfied
                                          ? (uploadedFileName ?? 'Uploaded — pending review')
                                          : subtitle,
                      style: AppTypography.caption(
                        color: needsReupload
                            ? AppColors.error
                            : ((effectiveDigitalVerified || isPreserved || isReuploaded)
                                ? greenColor
                                : isSatisfied
                                    ? AppColors.warningText
                                    : (isDark
                                        ? AppColors.textSecondaryDark
                                        : AppColors.textSecondaryLight)),
                        fontWeight: (isSatisfied || needsReupload)
                            ? FontWeight.w600
                            : FontWeight.normal,
                      ),
                      maxLines: needsReupload ? 2 : 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ),
              ),

              // Status indicator / Upload action
              if (isUploading)
                SizedBox(
                  width: 24,
                  height: 24,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: isDark ? AppColors.primaryLight : AppColors.primary,
                  ),
                )
              else if (needsReupload)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: AppColors.error.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(AppRadius.pill),
                    border: Border.all(color: AppColors.error.withValues(alpha: 0.45)),
                  ),
                  child: Text(
                    'Re-Upload',
                    style: AppTypography.caption(
                      color: AppColors.error,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                )
              else if (isReuploaded || isPreserved)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                  decoration: BoxDecoration(
                    color: greenColor.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(AppRadius.pill),
                    border: Border.all(color: greenColor.withValues(alpha: 0.4)),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.check_circle_rounded, size: 13, color: greenColor),
                      const SizedBox(width: 4),
                      Text(
                        isReuploaded ? 'Updated' : 'Preserved',
                        style: AppTypography.caption(
                          color: greenColor,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                )
              else if (effectiveDigitalVerified)
                Container(
                  padding: const EdgeInsets.symmetric(
                      horizontal: 9, vertical: 5),
                  decoration: BoxDecoration(
                    color: greenColor.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(AppRadius.pill),
                    border: Border.all(
                        color: greenColor.withValues(alpha: 0.4)),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.verified_rounded,
                          size: 13, color: greenColor),
                      const SizedBox(width: 4),
                      Text(
                        verifiedBadgeLabel ?? 'DigiLocker',
                        style: AppTypography.caption(
                          color: greenColor,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                )
              else if (isSatisfied)
                Container(
                  padding: const EdgeInsets.symmetric(
                      horizontal: 9, vertical: 5),
                  decoration: BoxDecoration(
                    color: AppColors.warning.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(AppRadius.pill),
                    border: Border.all(
                        color: AppColors.warning.withValues(alpha: 0.45)),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.schedule_rounded,
                          size: 13, color: AppColors.warningText),
                      const SizedBox(width: 4),
                      Text(
                        'Pending Review',
                        style: AppTypography.caption(
                          color: AppColors.warningText,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                )
              else
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: isDark
                        ? AppColors.primary.withValues(alpha: 0.25)
                        : AppColors.primarySubtle,
                    borderRadius: BorderRadius.circular(AppRadius.pill),
                  ),
                  child: Text(
                    'Upload',
                    style: AppTypography.caption(
                      color: isDark ? AppColors.primaryLight : AppColors.primary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
