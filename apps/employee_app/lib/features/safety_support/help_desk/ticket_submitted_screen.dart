import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../../routes/app_routes.dart';
import '../../../theme/app_colors.dart';
import '../../../theme/app_radius.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../../../theme/employee_palette.dart';
import '../widgets/help_support_widgets.dart';

class TicketSubmittedScreen extends StatelessWidget {
  const TicketSubmittedScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final extra = GoRouterState.of(context).extra;
    final ticket = extra is Map
        ? Map<String, dynamic>.from(extra)
        : const <String, dynamic>{};
    final id =
        ticket['ticketNumber']?.toString() ?? ticket['id']?.toString() ?? '';
    final ticketRef = id.isEmpty ? '' : '#$id';

    return Scaffold(
      backgroundColor: p.background,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(AppSpacing.pageHorizontal),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: HelpSupportPanel(
                padding: const EdgeInsets.fromLTRB(
                  AppSpacing.lg,
                  AppSpacing.xxl,
                  AppSpacing.lg,
                  AppSpacing.lg,
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      width: 64,
                      height: 64,
                      decoration: const BoxDecoration(
                        color: AppColors.successContainer,
                        shape: BoxShape.circle,
                      ),
                      child: const Icon(
                        Icons.check_circle_rounded,
                        color: AppColors.successText,
                        size: 25,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    Text(
                      'Ticket submitted',
                      textAlign: TextAlign.center,
                      style: AppTypography.h3(
                        color: p.textPrimary,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    if (ticketRef.isNotEmpty) ...[
                      const SizedBox(height: AppSpacing.sm),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: AppSpacing.md,
                          vertical: AppSpacing.xs + 2,
                        ),
                        decoration: BoxDecoration(
                          color: AppColors.employeeTint,
                          borderRadius: AppRadius.borderPill,
                        ),
                        child: Text(
                          ticketRef,
                          style: AppTypography.small(
                            color: AppColors.employeeHeader,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                    const SizedBox(height: AppSpacing.lg),
                    Text(
                      'You can follow updates and reply from your ticket.',
                      textAlign: TextAlign.center,
                      style: AppTypography.body(color: p.textSecondary),
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    HelpSupportPrimaryButton(
                      label: 'View ticket',
                      onPressed: () => context.push(
                        AppRoutes.requestDetailsTracking,
                        extra: ticket,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    TextButton(
                      onPressed: () => context.go(AppRoutes.myRequestsTickets),
                      child: Text(
                        'Back to Help & Support',
                        style: AppTypography.small(
                          color: AppColors.employeeHeader,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
