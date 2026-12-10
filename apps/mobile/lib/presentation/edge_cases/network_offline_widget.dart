import 'package:flutter/material.dart';
import '../../services/edge_case_manager.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_radius.dart';
import '../../theme/app_spacing.dart';
import '../../theme/app_typography.dart';

/// Network Offline global alert banner & fallback widget.
class NetworkOfflineWidget extends StatelessWidget {
  final bool isBannerOnly;
  const NetworkOfflineWidget({super.key, this.isBannerOnly = true});

  @override
  Widget build(BuildContext context) {
    if (isBannerOnly) {
      return Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.lg,
          vertical: AppSpacing.md,
        ),
        color: AppColors.error,
        child: Row(
          children: [
            const Icon(Icons.wifi_off_rounded, color: Colors.white, size: 18),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                'Network Offline • Check your internet connection',
                style: AppTypography.caption(
                  color: Colors.white,
                  fontWeight: FontWeight.bold,
                ).copyWith(fontSize: 11),
              ),
            ),
            GestureDetector(
              onTap: () => EdgeCaseManager.instance.retryNetworkConnection(),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(AppRadius.xs),
                ),
                child: Text(
                  'Try Again',
                  style: AppTypography.caption(
                    color: AppColors.error,
                    fontWeight: FontWeight.bold,
                  ).copyWith(fontSize: 10),
                ),
              ),
            ),
          ],
        ),
      );
    }

    return const _OfflineScreen();
  }
}

/// Full-screen offline gate. Theme-aware and shows a live checking spinner on
/// the retry button while [EdgeCaseManager.retryNetworkConnection] probes.
class _OfflineScreen extends StatelessWidget {
  const _OfflineScreen();

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final bgColor = isDark ? AppColors.bgDark : AppColors.bgLight;
    final iconBgColor = isDark
        ? AppColors.error.withValues(alpha: 0.15)
        : AppColors.error.withValues(alpha: 0.1);
    final titleColor = isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight;
    final bodyColor = isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight;

    return ListenableBuilder(
      listenable: EdgeCaseManager.instance,
      builder: (context, _) {
        final checking = EdgeCaseManager.instance.isCheckingNetwork;
        final title = checking ? 'Checking your connection' : 'You are offline';
        final message = checking
            ? 'Checking for an active internet connection. This should only take a moment.'
            : 'No active internet connection detected. Turn on your Wi-Fi or mobile data to continue using AdhocX.';
        return Container(
          width: double.infinity,
          height: double.infinity,
          color: bgColor,
          padding: const EdgeInsets.all(AppSpacing.xl),
          alignment: Alignment.center,
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Container(
                padding: const EdgeInsets.all(AppSpacing.lg),
                decoration: BoxDecoration(
                  color: iconBgColor,
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  Icons.wifi_off_rounded,
                  size: 48,
                  color: isDark ? AppColors.errorText : AppColors.error,
                ),
              ),
              const SizedBox(height: AppSpacing.lg),
              Text(
                title,
                style: AppTypography.h2(
                  color: titleColor,
                  fontWeight: FontWeight.bold,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                message,
                style: AppTypography.body(color: bodyColor),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: AppSpacing.xl),
              ElevatedButton.icon(
                onPressed: checking
                    ? null
                    : () => EdgeCaseManager.instance.retryNetworkConnection(),
                icon: checking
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
                  checking ? 'CHECKING…' : 'RETRY CONNECTION',
                  style: const TextStyle(color: Colors.white),
                ),
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  disabledBackgroundColor: AppColors.primary.withValues(alpha: 0.6),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(AppRadius.md),
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}
