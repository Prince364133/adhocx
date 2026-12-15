import 'package:flutter/material.dart';

import '../../../shared/components/navigation/employee_app_bar.dart';
import '../../../theme/app_colors.dart';
import '../../../theme/app_radius.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../../../theme/employee_palette.dart';

class HelpSupportAppBar extends EmployeeBrandedAppBar {
  const HelpSupportAppBar({
    super.key,
    super.title,
    super.titleWidget,
    super.actions,
  });
}

class HelpSupportPanel extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;

  const HelpSupportPanel({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(AppSpacing.lg),
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      padding: padding,
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: AppRadius.borderXl,
        border: Border.all(color: p.border),
      ),
      child: child,
    );
  }
}

class HelpSupportStatusChip extends StatelessWidget {
  final String status;

  const HelpSupportStatusChip({super.key, required this.status});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final label = status.toLowerCase().contains('progress')
        ? 'In progress'
        : status.toLowerCase() == 'open' ||
                status.toLowerCase() == 'new' ||
                status.toLowerCase() == 'assigned'
            ? 'Open'
            : 'Closed';
    final isOpen = label == 'Open';
    final background = isOpen
        ? p.brandContainer
        : label == 'In progress'
            ? p.statusWarningContainer
            : p.neutralSubtle;
    final foreground = isOpen
        ? p.accent
        : label == 'In progress'
            ? p.statusWarningText
            : p.textSecondary;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
      decoration: BoxDecoration(
        color: background,
        borderRadius: AppRadius.borderPill,
      ),
      child: Text(
        label,
        style: AppTypography.micro(
          color: foreground,
          fontWeight: FontWeight.w500,
        ),
      ),
    );
  }
}

class HelpSupportPrimaryButton extends StatelessWidget {
  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;
  final bool outlined;

  const HelpSupportPrimaryButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.icon,
    this.outlined = false,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final disabled = onPressed == null;
    final foreground = outlined || disabled ? p.accent : Colors.white;
    final background = outlined
        ? Colors.transparent
        : disabled
            ? p.brandContainer
            : AppColors.employeeHeader;
    return SizedBox(
      height: 48,
      child: OutlinedButton(
        onPressed: onPressed,
        style: OutlinedButton.styleFrom(
          foregroundColor: foreground,
          backgroundColor: background,
          side: BorderSide(
            color: p.accent,
            width: outlined ? 1.2 : 0,
          ),
          shape: RoundedRectangleBorder(borderRadius: AppRadius.borderLg),
          textStyle: AppTypography.small(
            color: foreground,
            fontSize: 15,
            fontWeight: FontWeight.w600,
          ),
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            if (icon != null) ...[
              Icon(icon, size: 17),
              const SizedBox(width: AppSpacing.sm),
            ],
            Text(label),
          ],
        ),
      ),
    );
  }
}
