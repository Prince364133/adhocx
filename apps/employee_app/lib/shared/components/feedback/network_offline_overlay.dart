import 'package:flutter/material.dart';
import '../../../services/connectivity_service.dart';
import '../../../theme/app_colors.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/employee_palette.dart';
import '../buttons/employee_primary_button.dart';
import '../layout/employee_centered_layout.dart';

/// Full-screen offline gate shown above the entire app when
/// [ConnectivityService] reports no live internet connection. Re-checks on
/// demand via the retry button and dismisses automatically on reconnect.
class NetworkOfflineOverlay extends StatelessWidget {
  const NetworkOfflineOverlay({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);

    return ListenableBuilder(
      listenable: ConnectivityService.instance,
      builder: (context, _) {
        final checking = ConnectivityService.instance.isChecking;
        return EmployeeCenteredLayout(
          illustration: Container(
            padding: const EdgeInsets.all(AppSpacing.xl),
            decoration: BoxDecoration(
              color: AppColors.error.withAlpha(p.isDark ? 38 : 26),
              shape: BoxShape.circle,
            ),
            child: Icon(
              checking ? Icons.wifi_rounded : Icons.wifi_off_rounded,
              size: 56,
              color: AppColors.error,
            ),
          ),
          illustrationGap: AppSpacing.xxl,
          title: checking ? 'Checking your connection' : 'You are offline',
          message: checking
              ? 'Checking for an active internet connection. This should only take a moment.'
              : 'No active internet connection detected. Turn on your Wi-Fi or mobile data to continue using AdhocX.',
          actions: [
            EmployeePrimaryButton(
              label: checking ? 'CHECKING…' : 'RETRY CONNECTION',
              isLoading: checking,
              icon: checking ? null : Icons.refresh_rounded,
              onPressed: checking
                  ? null
                  : () => ConnectivityService.instance.recheckNow(),
            ),
          ],
        );
      },
    );
  }
}
