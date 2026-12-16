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
              : p.textMuted;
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
                color: p.textPrimary,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          Text(
            status,
            style: AppTypography.caption(
              color: done
                  ? p.isDark
                      ? AppColors.accentGreenLight
                      : AppColors.successText
                  : active
                      ? p.accent
                      : p.textMuted,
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
        foregroundColor: p.textPrimary,
        leading: IconButton(
          tooltip: 'Close',
          icon: Icon(Icons.close_rounded, color: p.textSecondary),
          onPressed: () => Navigator.of(context).maybePop(),
        ),
      ),
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: LayoutBuilder(
                builder: (context, constraints) => SingleChildScrollView(
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.pageHorizontal,
                    vertical: AppSpacing.lg,
                  ),
                  child: ConstrainedBox(
                    constraints: BoxConstraints(
                      minHeight: (constraints.maxHeight - AppSpacing.lg * 2)
                          .clamp(0.0, double.infinity),
                    ),
                    child: IntrinsicHeight(
                      child: Column(
                        children: [
                          Container(
                            width: 80,
                            height: 80,
                            decoration: const BoxDecoration(
                              color: AppColors.success,
                              shape: BoxShape.circle,
                            ),
                            child: const Icon(Icons.check_rounded,
                                color: Colors.white, size: 48),
                          ),
                          const SizedBox(height: AppSpacing.xl),
                          Text(
                            'SOS Alert Sent',
                            style: AppTypography.h2(
                              color: p.textPrimary,
                              fontSize: 22,
                            ),
                          ),
                          const SizedBox(height: AppSpacing.sm),
                          Text(
                            'Our safety team has been notified and is contacting you shortly.',
                            textAlign: TextAlign.center,
                            style: AppTypography.body(color: p.textSecondary),
                          ),
                          const SizedBox(height: AppSpacing.xxl),
                          Container(
                            width: double.infinity,
                            padding: AppSpacing.paddingLg,
                            decoration: BoxDecoration(
                              color: p.accentTint,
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
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        'Live Assistance',
                                        style: AppTypography.small(
                                          color: p.textPrimary,
                                          fontWeight: FontWeight.w700,
                                        ),
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        'You can also place a direct call to our 24/7 safety desk below.',
                                        style: AppTypography.caption(
                                          color: p.textSecondary,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(height: AppSpacing.lg),
                          Container(
                            width: double.infinity,
                            padding: const EdgeInsets.all(AppSpacing.lg + 2),
                            decoration: BoxDecoration(
                              color: p.surfaceElevated,
                              borderRadius: AppRadius.borderXxl,
                              border: Border.all(color: p.border),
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
                                  color: p.border,
                                  height: AppSpacing.xl,
                                ),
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
                                color: p.surface,
                                borderRadius: AppRadius.borderLg,
                                border: Border.all(color: p.border),
                              ),
                              child: Row(
                                children: [
                                  Icon(
                                    Icons.sms_outlined,
                                    color: p.isDark
                                        ? AppColors.accentGreenLight
                                        : AppColors.successText,
                                    size: 20,
                                  ),
                                  const SizedBox(width: AppSpacing.sm),
                                  Expanded(
                                    child: Text(
                                      smsSimulated > 0
                                          ? 'SMS alerts queued for $smsAttempted emergency contact${smsAttempted == 1 ? '' : 's'} (simulated in this environment).'
                                          : 'SOS SMS alerts sent to $smsSent of $smsAttempted emergency contact${smsAttempted == 1 ? '' : 's'}.',
                                      style: AppTypography.small(
                                        color: p.textSecondary,
                                      ),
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
                backgroundColor: p.isDark
                    ? AppColors.primaryLight
                    : AppColors.employeeHeader,
                onPressed: () => context.push(AppRoutes.safetyTeamCall),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
