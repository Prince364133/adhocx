import 'package:flutter/material.dart';

import '../../../shared/theme/app_colors.dart';
import '../../../shared/theme/app_radius.dart';
import '../../../shared/theme/app_spacing.dart';
import '../../../shared/theme/app_typography.dart';

class VendorCancellationLedgerSection extends StatelessWidget {
  final List<Map<String, dynamic>> entries;
  final bool isLoading;
  final String? errorMessage;
  final VoidCallback onRetry;

  const VendorCancellationLedgerSection({
    super.key,
    required this.entries,
    required this.isLoading,
    required this.errorMessage,
    required this.onRetry,
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final titleColor =
        isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight;
    final mutedColor =
        isDark ? AppColors.textMutedDark : AppColors.textMutedLight;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Cancellation charges and refunds',
          style: AppTypography.h3(
            color: titleColor,
            fontWeight: FontWeight.bold,
          ),
        ),
        const SizedBox(height: AppSpacing.xs),
        Text(
          'Completed cancellation entries, linked to the trip that was charged or refunded.',
          style: AppTypography.caption(color: mutedColor),
        ),
        const SizedBox(height: AppSpacing.md),
        if (isLoading)
          const Center(
            child: Padding(
              padding: EdgeInsets.all(AppSpacing.xl),
              child: CircularProgressIndicator(),
            ),
          )
        else if (errorMessage != null)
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
              children: [
                Text(errorMessage!, textAlign: TextAlign.center),
                TextButton(onPressed: onRetry, child: const Text('Retry')),
              ],
            ),
          )
        else if (entries.isEmpty)
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(AppSpacing.xl),
            decoration: BoxDecoration(
              color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
              borderRadius: BorderRadius.circular(AppRadius.lg),
              border: Border.all(
                color: isDark ? AppColors.borderDark : AppColors.borderLight,
              ),
            ),
            child: Text(
              'No cancellation charges or refunds yet.',
              textAlign: TextAlign.center,
              style: TextStyle(color: mutedColor),
            ),
          )
        else
          ...entries.map((entry) {
            final isRefund =
                (entry['entryType']?.toString().toUpperCase() ?? '') == 'CREDIT';
            final amount = (entry['amount'] as num?)?.toDouble() ?? 0;
            final tripId = entry['tripId']?.toString() ?? '';
            final date = entry['createdAt']?.toString() ?? '';
            return Container(
              width: double.infinity,
              margin: const EdgeInsets.only(bottom: AppSpacing.sm),
              padding: const EdgeInsets.all(AppSpacing.md),
              decoration: BoxDecoration(
                color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                borderRadius: BorderRadius.circular(AppRadius.lg),
                border: Border.all(
                  color: isDark ? AppColors.borderDark : AppColors.borderLight,
                ),
              ),
              child: Row(
                children: [
                  Icon(
                    isRefund ? Icons.south_west_rounded : Icons.north_east_rounded,
                    color: isRefund ? AppColors.success : AppColors.error,
                  ),
                  const SizedBox(width: AppSpacing.md),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          isRefund ? 'Cancellation refund' : 'Cancellation charge',
                          style: AppTypography.h4(
                            color: titleColor,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          'Trip: $tripId',
                          style: AppTypography.caption(color: mutedColor),
                        ),
                        if (date.isNotEmpty)
                          Text(
                            date.length > 10 ? date.substring(0, 10) : date,
                            style: AppTypography.caption(color: mutedColor),
                          ),
                        Text(
                          'COMPLETED',
                          style: AppTypography.caption(
                            color: AppColors.success,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Text(
                    '${isRefund ? '+' : '-'} ₹${amount.toStringAsFixed(2)}',
                    style: AppTypography.h4(
                      color: isRefund ? AppColors.success : AppColors.error,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ],
              ),
            );
          }),
      ],
    );
  }
}
