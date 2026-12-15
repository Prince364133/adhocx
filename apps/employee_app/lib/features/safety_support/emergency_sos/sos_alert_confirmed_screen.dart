import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

/// SOS sent confirmation screen.
class SosAlertConfirmedScreen extends StatelessWidget {
  const SosAlertConfirmedScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final onDark = p.textSecondary;
    Map<String, dynamic>? alert;
    try {
      final extra = GoRouterState.of(context).extra;
      if (extra is Map) alert = Map<String, dynamic>.from(extra);
    } catch (_) {}

    final alertTime = EmployeeDataProvider.formatDisplayTime(
      alert?['createdAt']?.toString(),
    );
    final alertStatus = alert?['status']?.toString() ?? 'Status unavailable';

    final smsSummary = alert?['emergencySms'] is Map
        ? Map<String, dynamic>.from(alert!['emergencySms'] as Map)
        : null;
    final smsAttempted = (smsSummary?['attempted'] as num?)?.toInt() ?? 0;
    final smsSent = (smsSummary?['sent'] as num?)?.toInt() ?? 0;
    final smsSimulated = (smsSummary?['simulated'] as num?)?.toInt() ?? 0;

    Widget step(String title, String status,
        {bool done = false, bool active = false}) {
      final dot = done
          ? AppColors.success
          : active
              ? p.accent
              : Colors.white.withAlpha(61);
      return Row(
        children: [
          Container(
            width: 18,
            height: 18,
            decoration: BoxDecoration(color: dot, shape: BoxShape.circle),
            child: done
                ? const Icon(Icons.check, size: 12, color: Colors.white)
                : active
                    ? Center(
                        child: Container(
                          width: 6,
                          height: 6,
                          decoration: const BoxDecoration(
                            color: Colors.white,
                            shape: BoxShape.circle,
                          ),
                        ),
                      )
                    : null,
          ),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Text(
              title,
              style: AppTypography.small(
                color: Colors.white,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          Text(
            status,
            style: AppTypography.caption(
              color: done
                  ? AppColors.accentGreenLight
                  : active
                      ? p.accent
                      : Colors.white.withAlpha(97),
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      );
    }

    return Scaffold(
      backgroundColor: p.background,
      appBar: EmployeeAppBar(
        backgroundColor: Colors.transparent,
        foregroundColor: Colors.white,
        leading: IconButton(
          tooltip: 'Close',
          icon: Icon(Icons.close_rounded, color: onDark),
          onPressed: () => Navigator.of(context).maybePop(),
        ),
      ),
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.symmetric(
                  horizontal: AppSpacing.pageHorizontal,
                  vertical: AppSpacing.lg,
                ),
                child: Column(
                  children: [
                    Container(
                      width: 72,
                      height: 72,
                      decoration: const BoxDecoration(
                        color: AppColors.success,
                        shape: BoxShape.circle,
                      ),
                      child: const Icon(Icons.check_rounded,
                          color: Colors.white, size: 44),
                    ),
                    const SizedBox(height: AppSpacing.xl),
                    Text(
                      'SOS Alert Sent',
                      style: AppTypography.h2(color: Colors.white),
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    Text(
                      'Our safety team has been notified and is contacting you shortly.',
                      textAlign: TextAlign.center,
                      style: AppTypography.small(color: onDark),
                    ),
                    const SizedBox(height: AppSpacing.xxl),
                    Container(
                      width: double.infinity,
                      padding: AppSpacing.paddingLg,
                      decoration: BoxDecoration(
                        color: p.brandContainer,
                        borderRadius: AppRadius.borderXxl,
                        border: Border.all(color: p.accent),
                      ),
                      child: Row(
                        children: [
                          Icon(Icons.headset_mic_rounded,
                              color: p.accent, size: 24),
                          const SizedBox(width: AppSpacing.md),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Live Assistance',
                                  style: AppTypography.small(
                                    color: Colors.white,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  'You can also place a direct call to our 24/7 safety desk below.',
                                  style: AppTypography.caption(color: onDark),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: AppSpacing.xxl),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(AppSpacing.lg + 2),
                      decoration: BoxDecoration(
                        color: p.surfaceElevated,
                        borderRadius: AppRadius.borderXxl,
                        border: Border.all(color: Colors.white.withAlpha(26)),
                      ),
                      child: Column(
                        children: [
                          step(
                            'Alert Received',
                            alertTime.isNotEmpty
                                ? alertTime
                                : 'Time unavailable',
                            done: true,
                          ),
                          Divider(
                              color: Colors.white.withAlpha(31),
                              height: AppSpacing.xl),
                          step('Command Center Status', alertStatus,
                              active: true),
                        ],
                      ),
                    ),
                    if (smsAttempted > 0) ...[
                      const SizedBox(height: AppSpacing.lg),
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(AppSpacing.md),
                        decoration: BoxDecoration(
                          color: Colors.white.withAlpha(15),
                          borderRadius: AppRadius.borderLg,
                          border: Border.all(
                            color: Colors.white.withAlpha(51),
                          ),
                        ),
                        child: Row(
                          children: [
                            const Icon(
                              Icons.sms_outlined,
                              color: AppColors.accentGreenLight,
                              size: 20,
                            ),
                            const SizedBox(width: AppSpacing.sm),
                            Expanded(
                              child: Text(
                                smsSimulated > 0
                                    ? 'SMS alerts queued for $smsAttempted emergency contact${smsAttempted == 1 ? '' : 's'} (simulated in this environment).'
                                    : 'SOS SMS alerts sent to $smsSent of $smsAttempted emergency contact${smsAttempted == 1 ? '' : 's'}.',
                                style: AppTypography.small(color: onDark),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.pageHorizontal,
                AppSpacing.sm,
                AppSpacing.pageHorizontal,
                AppSpacing.lg,
              ),
              child: EmployeePrimaryButton(
                label: 'Call Safety Team Now',
                backgroundColor: p.accent,
                onPressed: () => context.push(AppRoutes.safetyTeamCall),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
