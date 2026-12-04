import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

/// Routes employees to the existing incident, complaint, and lost-item forms.
class RaiseSupportTicketScreen extends StatefulWidget {
  const RaiseSupportTicketScreen({super.key});

  @override
  State<RaiseSupportTicketScreen> createState() =>
      _RaiseSupportTicketScreenState();
}

class _RaiseSupportTicketScreenState extends State<RaiseSupportTicketScreen> {
  bool _initialized = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadTickets());
  }

  Future<void> _loadTickets() async {
    EmployeeDataProvider? data;
    try {
      data = context.read<EmployeeDataProvider>();
    } catch (_) {}
    if (data != null) await data.loadTickets();
    if (mounted) setState(() => _initialized = true);
  }

  static const _categories = <({
    String title,
    String description,
    IconData icon,
    String route,
  })>[
    (
      title: 'Report an Incident',
      description: 'Report a safety, route, driver, or vehicle issue.',
      icon: Icons.report_problem_outlined,
      route: AppRoutes.safetyReportIncident,
    ),
    (
      title: 'Raise a Complaint',
      description: 'Tell us about a service or commute concern.',
      icon: Icons.feedback_outlined,
      route: AppRoutes.safetyRaiseComplaint,
    ),
    (
      title: 'Lost Property',
      description: 'Let us know about an item left during your trip.',
      icon: Icons.backpack_outlined,
      route: AppRoutes.safetyLostProperty,
    ),
  ];

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    EmployeeDataProvider? data;
    try {
      data = context.watch<EmployeeDataProvider>();
    } catch (_) {}
    final hasActiveTicket = data?.hasActiveSupportTicket ?? false;
    final checkingTickets = !_initialized || (data?.loadingTickets ?? false);
    final cannotVerifyTickets = data?.ticketsError != null;
    final blockTicketCreation =
        hasActiveTicket || checkingTickets || cannotVerifyTickets;
    final blockMessage = hasActiveTicket
        ? 'You already have an open ticket. Close it before raising another.'
        : cannotVerifyTickets
            ? 'Could not verify your ticket history. Go back, refresh, and try again.'
            : checkingTickets
                ? 'Checking your existing tickets...'
                : null;

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeAppBar(title: 'Raise a Ticket'),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(AppSpacing.pageHorizontal),
          children: [
            Text(
              'What do you need help with?',
              style: AppTypography.h4(
                color: p.textPrimary,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: AppSpacing.sm),
            Text(
              'Choose a category to create a support ticket.',
              style: AppTypography.body(color: p.textSecondary),
            ),
            if (blockMessage != null) ...[
              const SizedBox(height: AppSpacing.lg),
              AppCard(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(
                      hasActiveTicket
                          ? Icons.lock_outline_rounded
                          : Icons.info_outline_rounded,
                      color: p.accent,
                    ),
                    const SizedBox(width: AppSpacing.sm),
                    Expanded(
                      child: Text(
                        blockMessage,
                        style: AppTypography.body(color: p.textPrimary),
                      ),
                    ),
                  ],
                ),
              ),
            ],
            const SizedBox(height: AppSpacing.xl),
            for (final category in _categories) ...[
              AppCard(
                onTap: blockTicketCreation
                    ? null
                    : () => context.push(category.route),
                child: Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(AppSpacing.md),
                      decoration: BoxDecoration(
                        color: p.accentTint,
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Icon(
                        category.icon,
                        color: p.accent,
                        size: 23,
                      ),
                    ),
                    const SizedBox(width: AppSpacing.md),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            category.title,
                            style: AppTypography.bodyMedium(
                              color: p.textPrimary,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: AppSpacing.xs),
                          Text(
                            category.description,
                            style: AppTypography.caption(color: p.textMuted),
                          ),
                        ],
                      ),
                    ),
                    Icon(Icons.chevron_right_rounded, color: p.textMuted),
                  ],
                ),
              ),
              const SizedBox(height: AppSpacing.md),
            ],
          ],
        ),
      ),
    );
  }
}
