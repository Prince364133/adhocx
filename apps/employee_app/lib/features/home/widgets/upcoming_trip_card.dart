import 'package:flutter/material.dart';
import 'package:adhocx_employee/features/schedule/widgets/schedule_widgets.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

class UpcomingTripCard extends StatelessWidget {
  final Map<String, dynamic> trip;
  final VoidCallback? onTap;

  const UpcomingTripCard({
    super.key,
    required this.trip,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final direction = (trip['direction'] ?? '').toString().toUpperCase();
    final isDrop = direction == 'LOGOUT' || direction == 'DROP';
    final time = EmployeeDataProvider.formatDisplayTime(
      trip['pickupTime']?.toString() ?? trip['shiftTime']?.toString(),
    );
    final pickup = trip['pickupAddress']?.toString() ?? '';
    final office = trip['officeAddress']?.toString() ?? '';
    final start = isDrop ? office : pickup;
    final end = isDrop ? pickup : office;
    final type = isDrop ? 'Logout' : 'Login';
    final badge = ScheduleLegRow.resolveStatusBadge(
      (trip['status'] ?? trip['stopStatus'])?.toString(),
      trip['cancellationReason']?.toString(),
    );

    return AppCard(
      onTap: onTap,
      padding: AppSpacing.paddingMd,
      borderColor: AppColors.employeeBorder,
      borderRadius: AppRadius.borderXxl,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Text(
                time,
                style: AppTypography.bodyMedium(
                  color: p.textPrimary,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Text(
                  type,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AppTypography.body(color: p.textPrimary),
                ),
              ),
              if (badge != null)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.sm,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: badge.background,
                    borderRadius: AppRadius.borderPill,
                  ),
                  child: Text(
                    badge.label,
                    style: AppTypography.micro(
                      color: badge.color,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
            ],
          ),
          if (start.isNotEmpty) ...[
            const SizedBox(height: AppSpacing.xs),
            _TripLocationRow(
              icon: Icons.trip_origin_rounded,
              color: AppColors.primary,
              label: start,
            ),
          ],
          if (end.isNotEmpty) ...[
            const SizedBox(height: AppSpacing.xs),
            _TripLocationRow(
              icon: Icons.location_on_rounded,
              color: AppColors.brandOrange,
              label: end,
            ),
          ],
        ],
      ),
    );
  }
}

class _TripLocationRow extends StatelessWidget {
  final IconData icon;
  final Color color;
  final String label;

  const _TripLocationRow({
    required this.icon,
    required this.color,
    required this.label,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Row(
      children: [
        Icon(icon, size: 16, color: color),
        const SizedBox(width: AppSpacing.sm),
        Expanded(
          child: Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: AppTypography.caption(color: p.textSecondary),
          ),
        ),
      ],
    );
  }
}
