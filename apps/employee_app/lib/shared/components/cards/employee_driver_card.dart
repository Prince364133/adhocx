import 'package:flutter/material.dart';
import '../../../theme/app_colors.dart';
import '../../../theme/app_radius.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../../../widgets/common/app_card.dart';
import '../buttons/employee_pill_filter.dart';
import '../feedback/employee_entrance.dart';

/// Driver & vehicle card with API-provided rating and verification status.
/// Built on the Driver app's AppCard and tokens; light/dark aware.
class EmployeeDriverCard extends StatelessWidget {
  final String name;
  final double? rating;
  final bool isVerified;
  final String? vehicleModel;
  final String? vehicleNumber;
  final String? phone;
  final String? experience;
  final VoidCallback? onCall;
  final VoidCallback? onChat;
  final VoidCallback? onViewDetails;

  const EmployeeDriverCard({
    super.key,
    required this.name,
    this.rating,
    this.isVerified = false,
    this.vehicleModel,
    this.vehicleNumber,
    this.phone,
    this.experience,
    this.onCall,
    this.onChat,
    this.onViewDetails,
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final textPrimary =
        isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight;
    final textSecondary =
        isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight;
    final textMuted =
        isDark ? AppColors.textMutedDark : AppColors.textMutedLight;
    final border = isDark ? AppColors.borderDark : AppColors.borderLight;

    final plate = (vehicleNumber?.isNotEmpty ?? false)
        ? Container(
            padding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.sm + 2,
              vertical: AppSpacing.xs,
            ),
            decoration: BoxDecoration(
              color: isDark
                  ? AppColors.surfaceElevatedDark
                  : AppColors.surfaceElevatedLight,
              borderRadius: AppRadius.borderMd,
              border: Border.all(color: border),
            ),
            child: Text(
              vehicleNumber!,
              maxLines: 1,
              style: AppTypography.micro(
                color: textPrimary,
                fontWeight: FontWeight.w800,
              ).copyWith(letterSpacing: 0.5),
            ),
          )
        : null;

    return EmployeeEntrance(
      delay: const Duration(milliseconds: 80),
      child: AppCard(
        width: double.infinity,
        child: LayoutBuilder(
          builder: (context, constraints) {
            final compact = constraints.maxWidth < 360;

            return Column(
              children: [
                Row(
                  children: [
                    Stack(
                      alignment: Alignment.bottomRight,
                      children: [
                        CircleAvatar(
                          radius: compact ? 22 : 26,
                          backgroundColor: AppColors.primary.withAlpha(26),
                          child: Icon(
                            Icons.person,
                            size: compact ? 26 : 30,
                            color: AppColors.primary,
                          ),
                        ),
                        if (isVerified)
                          Container(
                            padding: const EdgeInsets.all(3),
                            decoration: const BoxDecoration(
                              color: AppColors.success,
                              shape: BoxShape.circle,
                            ),
                            child: const Icon(
                              Icons.check,
                              size: 10,
                              color: Colors.white,
                            ),
                          ),
                      ],
                    ),
                    const SizedBox(width: AppSpacing.md),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: AppTypography.h4(
                              color: textPrimary,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          if (rating != null ||
                              (experience?.isNotEmpty ?? false)) ...[
                            const SizedBox(height: 2),
                            Row(
                              children: [
                                if (rating != null) ...[
                                  const Icon(
                                    Icons.star_rounded,
                                    size: 16,
                                    color: AppColors.starAmber,
                                  ),
                                  const SizedBox(width: 2),
                                  Text(
                                    rating!.toStringAsFixed(1),
                                    style: AppTypography.caption(
                                      color: textPrimary,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ],
                                if (rating != null &&
                                    (experience?.isNotEmpty ?? false))
                                  const SizedBox(width: AppSpacing.xs),
                                if (experience?.isNotEmpty ?? false)
                                  Flexible(
                                    child: Text(
                                      experience!,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: AppTypography.caption(
                                        color: textMuted,
                                      ),
                                    ),
                                  ),
                              ],
                            ),
                          ],
                          if (vehicleModel?.isNotEmpty ?? false) ...[
                            const SizedBox(height: 2),
                            Text(
                              vehicleModel!,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style:
                                  AppTypography.caption(color: textSecondary),
                            ),
                          ],
                        ],
                      ),
                    ),
                    if (!compact && plate != null) ...[
                      const SizedBox(width: AppSpacing.sm),
                      plate,
                    ],
                  ],
                ),
                if (compact && plate != null) ...[
                  const SizedBox(height: AppSpacing.sm),
                  Align(alignment: Alignment.centerRight, child: plate),
                ],
                if (onCall != null ||
                    onChat != null ||
                    onViewDetails != null) ...[
                  const SizedBox(height: AppSpacing.md),
                  Divider(height: 1, color: border),
                  const SizedBox(height: AppSpacing.xs),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      if (onViewDetails != null)
                        Flexible(
                          child: TextButton(
                            onPressed: onViewDetails,
                            child: Text(
                              'View Driver Profile',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: AppTypography.label(
                                color: AppColors.primary,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                        )
                      else
                        const Spacer(),
                      Row(
                        children: [
                          if (onChat != null)
                            EmployeeIconButton(
                              icon: Icons.chat_bubble_outline_rounded,
                              onPressed: onChat,
                              size: 36,
                              iconSize: 18,
                              backgroundColor: AppColors.primary.withAlpha(26),
                              iconColor: AppColors.primary,
                              tooltip: 'Message Driver',
                            ),
                          if (onCall != null)
                            EmployeeIconButton(
                              icon: Icons.phone_rounded,
                              onPressed: onCall,
                              size: 36,
                              iconSize: 18,
                              backgroundColor: AppColors.successContainer,
                              iconColor: AppColors.success,
                              tooltip: 'Call Driver',
                            ),
                        ],
                      ),
                    ],
                  ),
                ],
              ],
            );
          },
        ),
      ),
    );
  }
}
