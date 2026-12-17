import 'package:flutter/material.dart';
import 'package:adhocx_employee/shared/components/navigation/employee_app_bar.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';

class EmployeeHomeHeader extends StatelessWidget {
  final String? name;
  final String? title;
  final String greeting;
  final int unreadCount;
  final int noShowCount;
  final VoidCallback? onBack;
  final VoidCallback? onNoShows;
  final VoidCallback? onNotifications;
  final VoidCallback? onSos;

  const EmployeeHomeHeader({
    super.key,
    this.name,
    this.title,
    this.greeting = 'Good morning,',
    this.unreadCount = 0,
    this.noShowCount = 0,
    this.onBack,
    required this.onNoShows,
    required this.onNotifications,
    required this.onSos,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      color: AppColors.employeeHeader,
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.pageHorizontal,
        AppSpacing.sm,
        AppSpacing.pageHorizontal,
        AppSpacing.md,
      ),
      child: Row(
        children: [
          if (onBack != null) ...[
            EmployeeBackButton(
              color: Colors.white,
              onPressed: onBack!,
            ),
            const SizedBox(width: AppSpacing.sm),
          ],
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (title == null) ...[
                  Text(
                    greeting,
                    style: AppTypography.caption(
                      color: Colors.white.withAlpha(190),
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    '${name ?? 'Commuter'} 👋',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: AppTypography.h3(color: Colors.white),
                  ),
                ] else
                  Text(
                    title!,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: AppTypography.h3(color: Colors.white),
                  ),
              ],
            ),
          ),
          if (onNoShows != null) ...[
            _HeaderAction(
              background: AppColors.warningContainer,
              foreground: AppColors.warningText,
              icon: Icons.warning_amber_rounded,
              label: noShowCount > 0 ? '$noShowCount' : null,
              onTap: onNoShows!,
            ),
            const SizedBox(width: AppSpacing.xs),
          ],
          if (onNotifications != null) ...[
            _HeaderAction(
              background: AppColors.primary,
              foreground: Colors.white,
              icon: Icons.notifications_outlined,
              label: unreadCount > 0 ? '$unreadCount' : null,
              onTap: onNotifications!,
            ),
            const SizedBox(width: AppSpacing.xs),
          ],
          if (onSos != null)
            _HeaderAction(
              background: AppColors.error,
              foreground: Colors.white,
              label: 'SOS',
              onTap: onSos!,
            ),
        ],
      ),
    );
  }
}

class _HeaderAction extends StatelessWidget {
  final Color background;
  final Color foreground;
  final IconData? icon;
  final String? label;
  final VoidCallback onTap;

  const _HeaderAction({
    required this.background,
    required this.foreground,
    required this.onTap,
    this.icon,
    this.label,
  });

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: label == 'SOS' ? 'SOS emergency' : label,
      child: Material(
        color: background,
        shape: const CircleBorder(),
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: onTap,
          child: SizedBox(
            width: 42,
            height: 42,
            child: Stack(
              alignment: Alignment.center,
              clipBehavior: Clip.none,
              children: [
                if (icon != null)
                  Icon(icon, size: 20, color: foreground)
                else
                  Text(
                    label ?? '',
                    style: AppTypography.caption(
                      color: foreground,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                if (icon != null && label != null)
                  Positioned(
                    right: -2,
                    top: -2,
                    child: Container(
                      padding: const EdgeInsets.all(3),
                      decoration: const BoxDecoration(
                        color: AppColors.error,
                        shape: BoxShape.circle,
                      ),
                      constraints:
                          const BoxConstraints(minWidth: 16, minHeight: 16),
                      child: Text(
                        label!,
                        textAlign: TextAlign.center,
                        style: AppTypography.micro(
                          color: Colors.white,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
