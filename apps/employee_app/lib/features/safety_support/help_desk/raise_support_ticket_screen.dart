import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';
import '../widgets/help_support_widgets.dart';

/// Routes employees to the existing incident, complaint, and lost-item forms.
class RaiseSupportTicketScreen extends StatelessWidget {
  const RaiseSupportTicketScreen({super.key});

  static const _categories = <({
    String title,
    String description,
    IconData icon,
    String route,
  })>[
    (
      title: 'Report an incident',
      description: 'Report a safety, driver or vehicle issue.',
      icon: Icons.warning_rounded,
      route: AppRoutes.safetyReportIncident,
    ),
    (
      title: 'Raise a complaint',
      description: 'Tell us about a service or commute concern.',
      icon: Icons.chat_bubble_rounded,
      route: AppRoutes.safetyRaiseComplaint,
    ),
    (
      title: 'Lost property',
      description: 'Report an item left in your cab.',
      icon: Icons.work_rounded,
      route: AppRoutes.safetyLostProperty,
    ),
  ];

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);

    return Scaffold(
      backgroundColor: p.background,
      appBar: const HelpSupportAppBar(title: 'Raise a ticket'),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.pageHorizontal,
            AppSpacing.lg,
            AppSpacing.pageHorizontal,
            AppSpacing.xl,
          ),
          children: [
            Text(
              'What do you need help with?',
              style: AppTypography.bodyMedium(
                color: p.textPrimary,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: AppSpacing.lg),
            HelpSupportPanel(
              padding: EdgeInsets.zero,
              child: Column(
                children: [
                  for (var index = 0; index < _categories.length; index++) ...[
                    _SupportCategoryTile(
                      category: _categories[index],
                      enabled: true,
                      onTap: () => context.push(_categories[index].route),
                    ),
                    if (index != _categories.length - 1)
                      const Divider(
                        height: 1,
                        color: AppColors.employeeBorder,
                      ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _SupportCategoryTile extends StatelessWidget {
  final ({
    String title,
    String description,
    IconData icon,
    String route,
  }) category;
  final bool enabled;
  final VoidCallback onTap;

  const _SupportCategoryTile({
    required this.category,
    required this.enabled,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: enabled ? onTap : null,
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.md),
          child: Row(
            children: [
              Container(
                width: 44,
                height: 44,
                decoration: const BoxDecoration(
                  color: AppColors.employeeTint,
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  category.icon,
                  color: AppColors.employeeHeader,
                  size: 19,
                ),
              ),
              const SizedBox(width: AppSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      category.title,
                      style: AppTypography.small(
                        color: p.textPrimary,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      category.description,
                      style: AppTypography.caption(color: p.textSecondary),
                    ),
                  ],
                ),
              ),
              Icon(Icons.chevron_right_rounded, color: p.textMuted, size: 19),
            ],
          ),
        ),
      ),
    );
  }
}
