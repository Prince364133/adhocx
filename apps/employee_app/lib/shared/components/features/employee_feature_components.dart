import 'package:flutter/material.dart';

import '../../../theme/app_colors.dart';
import '../../../theme/app_radius.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../../../theme/employee_palette.dart';
import '../feedback/employee_empty_state.dart';

class RequestStatusBadge extends StatelessWidget {
  final String status;
  final String? label;

  const RequestStatusBadge({
    super.key,
    required this.status,
    this.label,
  });

  @override
  Widget build(BuildContext context) {
    final palette = EmployeePalette.of(context);
    final normalized = status.toUpperCase();
    final isApproved = normalized == 'APPROVED';
    final isRejected = normalized == 'REJECTED';
    final isPending = normalized == 'PENDING';
    final color = isApproved
        ? AppColors.success
        : isRejected
            ? AppColors.error
            : isPending
                ? AppColors.warning
                : palette.info;
    final statusLabel = normalized.isEmpty ? 'Unknown' : _title(normalized);

    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.sm,
        vertical: AppSpacing.xs,
      ),
      decoration: BoxDecoration(
        color: color.withAlpha(38),
        borderRadius: AppRadius.borderPill,
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(
            isApproved
                ? Icons.check_circle_rounded
                : isRejected
                    ? Icons.cancel_rounded
                    : isPending
                        ? Icons.schedule_rounded
                        : Icons.info_outline_rounded,
            size: 14,
            color: color,
          ),
          const SizedBox(width: AppSpacing.xs),
          Text(
            label ?? statusLabel,
            style: AppTypography.caption(
              color: color,
              fontWeight: FontWeight.w700,
            ),
          ),
        ],
      ),
    );
  }

  static String _title(String value) =>
      value.toLowerCase().replaceAll('_', ' ').split(' ').map((word) {
        if (word.isEmpty) return word;
        return '${word[0].toUpperCase()}${word.substring(1)}';
      }).join(' ');
}

class FeatureSectionCard extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;
  final Color? borderColor;
  final BorderRadiusGeometry? borderRadius;
  final double? borderWidth;

  const FeatureSectionCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(AppSpacing.lg),
    this.borderColor,
    this.borderRadius,
    this.borderWidth,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      width: double.infinity,
      padding: padding,
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: borderRadius ?? AppRadius.borderLg,
        border: Border.all(
          color: borderColor ?? p.border,
          width: borderWidth ?? (borderColor == null ? 1 : 1.2),
        ),
      ),
      child: child,
    );
  }
}

class NoShowProgress extends StatelessWidget {
  final int count;
  final int? limit;

  const NoShowProgress({super.key, required this.count, this.limit});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final progress = limit == null
        ? null
        : limit! <= 0
            ? 1.0
            : (count / limit!).clamp(0.0, 1.0).toDouble();

    return FeatureSectionCard(
      padding: const EdgeInsets.all(AppSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            limit == null
                ? '$count recorded · organization limit unavailable'
                : '$count of $limit no-shows',
            style: AppTypography.small(
              color: p.textPrimary,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: AppSpacing.md),
          if (progress != null)
            ClipRRect(
              borderRadius: AppRadius.borderPill,
              child: LinearProgressIndicator(
                value: progress,
                minHeight: 8,
                backgroundColor: p.surfaceElevated,
                valueColor: AlwaysStoppedAnimation<Color>(
                  progress >= 1 ? AppColors.error : AppColors.brightPurple,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class NoShowStatusCard extends StatelessWidget {
  final int count;

  /// Backend-authoritative block state.
  final bool? blocked;

  const NoShowStatusCard({super.key, required this.count, this.blocked});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final isBlocked = blocked == true;
    final data = switch ((count == 0, isBlocked, blocked == null)) {
      (_, true, _) => (
          'Transportation Access Blocked',
          'Your future transportation services are restricted. Please submit a reactivation request for manager approval.',
          'Transportation Blocked',
          AppColors.error,
        ),
      (_, _, true) => (
          'No-Show Status Unavailable',
          'Your no-show count is $count. Transportation access status has not been provided.',
          'Status Unavailable',
          p.textMuted,
        ),
      (true, _, _) => (
          'Excellent!',
          'No recorded No-Shows. Keep maintaining your schedule.',
          'Transportation Active',
          AppColors.success,
        ),
      _ => (
          'Transportation Active',
          'You have $count recorded No-Show${count == 1 ? '' : 's'}. Your transportation access is active.',
          'Transportation Active',
          AppColors.success,
        ),
    };

    return FeatureSectionCard(
      borderColor: data.$4.withAlpha(120),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.all(AppSpacing.sm),
            decoration: BoxDecoration(
              color: data.$4.withAlpha(p.isDark ? 55 : 32),
              borderRadius: AppRadius.borderLg,
            ),
            child: Icon(
              isBlocked ? Icons.block_rounded : Icons.warning_amber_rounded,
              color: data.$4,
            ),
          ),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  data.$1,
                  style: AppTypography.h4(
                    color: p.textPrimary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: AppSpacing.xs),
                Text(
                  data.$2,
                  style: AppTypography.small(color: p.textSecondary),
                ),
                const SizedBox(height: AppSpacing.sm),
                RequestStatusBadge(status: data.$3),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class NoShowHistoryCard extends StatelessWidget {
  final Map<String, dynamic> record;

  const NoShowHistoryCard({super.key, required this.record});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final number = record['number']?.toString() ?? '';
    final date = record['date']?.toString() ?? '';
    final time = record['time']?.toString() ?? '';
    final parsedTime = DateTime.tryParse(time)?.toLocal();
    final displayTime = parsedTime == null
        ? time
        : '${parsedTime.hour.toString().padLeft(2, '0')}:'
            '${parsedTime.minute.toString().padLeft(2, '0')}';
    final tripType = record['tripType']?.toString() ?? '';
    final reference = record['tripReference']?.toString() ?? '';

    return FeatureSectionCard(
      padding: const EdgeInsets.all(AppSpacing.md),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(
              color: AppColors.error.withAlpha(p.isDark ? 55 : 32),
              shape: BoxShape.circle,
            ),
            child: const Icon(
              Icons.event_busy_rounded,
              size: 20,
              color: AppColors.error,
            ),
          ),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'No-Show $number',
                  style: AppTypography.bodyMedium(
                    color: p.textPrimary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: AppSpacing.xs),
                Text(
                  '$tripType • $date'
                  '${displayTime.isEmpty ? '' : ' • $displayTime'}',
                  style: AppTypography.small(color: p.textSecondary),
                ),
                if (reference.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(
                    'Trip: $reference',
                    style: AppTypography.caption(color: p.textMuted),
                  ),
                ],
              ],
            ),
          ),
          RequestStatusBadge(
              status: record['status']?.toString() ?? 'Confirmed'),
        ],
      ),
    );
  }
}

class AddressRequestHistoryCard extends StatelessWidget {
  final Map<String, dynamic> request;
  final VoidCallback? onTap;

  const AddressRequestHistoryCard({
    super.key,
    required this.request,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final status = request['status']?.toString() ?? 'Pending';
    final decisionDate = request['decisionDate']?.toString() ?? '';
    final remarks = request['remarks']?.toString() ?? '';
    final isRejected = status.toUpperCase() == 'REJECTED';
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        borderRadius: AppRadius.borderLg,
        child: FeatureSectionCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      'Request: ${request['requestDate']?.toString() ?? ''}',
                      style: AppTypography.bodyMedium(
                        color: p.textPrimary,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  RequestStatusBadge(status: status),
                  if (onTap != null) ...[
                    const SizedBox(width: AppSpacing.xs),
                    Icon(
                      Icons.chevron_right_rounded,
                      color: p.textMuted,
                    ),
                  ],
                ],
              ),
              if (decisionDate.isNotEmpty) ...[
                const SizedBox(height: AppSpacing.xs),
                Text(
                  'Decision: $decisionDate',
                  style: AppTypography.caption(color: p.textMuted),
                ),
              ],
              if (request['previousAddress']?.toString().isNotEmpty ==
                  true) ...[
                const SizedBox(height: AppSpacing.md),
                Text('Previous address',
                    style: AppTypography.caption(color: p.textMuted)),
                Text(
                  request['previousAddress']?.toString() ?? '',
                  style: AppTypography.small(color: p.textPrimary),
                ),
              ],
              const SizedBox(height: AppSpacing.sm),
              Text('Proposed address',
                  style: AppTypography.caption(color: p.textMuted)),
              Text(
                request['proposedAddress']?.toString() ?? '',
                style: AppTypography.small(color: p.textPrimary),
              ),
              if (remarks.isNotEmpty) ...[
                const SizedBox(height: AppSpacing.sm),
                Text(
                  isRejected
                      ? 'Rejection reason: $remarks'
                      : 'Manager notes: $remarks',
                  style: AppTypography.caption(
                    color: p.textSecondary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ] else if (request['remarks']?.toString().isNotEmpty == true) ...[
                const SizedBox(height: AppSpacing.sm),
                Text(
                  'Manager notes: ${request['remarks']}',
                  style: AppTypography.caption(color: p.textSecondary),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

const featureEmptyNoShows = EmployeeEmptyState(
  icon: Icons.event_available_rounded,
  title: 'No No-Shows recorded. You’re all set!',
  description: 'You can continue using your transportation services.',
);
