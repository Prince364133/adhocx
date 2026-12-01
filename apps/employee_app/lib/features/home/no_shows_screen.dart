import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../shared/components/components.dart';
import '../../state/employee_data_provider.dart';
import '../../state/employee_feature_provider.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_spacing.dart';
import '../../theme/app_typography.dart';
import '../../theme/employee_palette.dart';

class MyNoShowsScreen extends StatefulWidget {
  const MyNoShowsScreen({super.key});

  @override
  State<MyNoShowsScreen> createState() => _MyNoShowsScreenState();
}

class _MyNoShowsScreenState extends State<MyNoShowsScreen> {
  final _reasonController = TextEditingController();
  String? _validationError;

  @override
  void dispose() {
    _reasonController.dispose();
    super.dispose();
  }

  Future<void> _openReactivationSheet(
    EmployeeFeatureProvider features,
  ) async {
    _reasonController.clear();
    _validationError = null;
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (sheetContext) => StatefulBuilder(
        builder: (sheetContext, setSheetState) => AppBottomSheet(
          title: 'Request Reactivation',
          subtitle: 'No-Show transportation access',
          child: Padding(
            padding: const EdgeInsets.only(
              bottom: AppSpacing.xl,
              top: AppSpacing.sm,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  'Explain why transportation access should be reactivated. Your request will be reviewed and approved or rejected by your manager.',
                  style: AppTypography.small(
                    color: EmployeePalette.of(sheetContext).textSecondary,
                  ),
                ),
                const SizedBox(height: AppSpacing.lg),
                TextField(
                  controller: _reasonController,
                  minLines: 4,
                  maxLines: 6,
                  maxLength: 300,
                  decoration: const InputDecoration(
                    labelText: 'Reason',
                    hintText: 'Describe the situation and your plan to avoid future No-Shows.',
                  ),
                ),
                if (_validationError != null) ...[
                  Text(
                    _validationError!,
                    style: AppTypography.caption(color: AppColors.error),
                  ),
                  const SizedBox(height: AppSpacing.sm),
                ],
                EmployeePrimaryButton(
                  label: 'Submit Request',
                  icon: Icons.send_rounded,
                  onPressed: () async {
                    if (_reasonController.text.trim().length < 10) {
                      setSheetState(() {
                        _validationError =
                            'Please enter at least 10 characters.';
                      });
                      return;
                    }
                    try {
                      await features.submitReactivation(
                        _reasonController.text.trim(),
                      );
                    } catch (e) {
                      if (!sheetContext.mounted) return;
                      ScaffoldMessenger.of(sheetContext).showSnackBar(
                        SnackBar(
                          content: Text(
                            'Could not submit the request: $e',
                          ),
                        ),
                      );
                      return;
                    }
                    if (!sheetContext.mounted) return;
                    Navigator.of(sheetContext).pop();
                  },
                ),
                const SizedBox(height: AppSpacing.sm),
                EmployeeSecondaryButton(
                  label: 'Cancel',
                  onPressed: () => Navigator.of(sheetContext).pop(),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final features = context.watch<EmployeeFeatureProvider>();

    if (features.isLoading) {
      return const EmployeeLoadingScaffold(
        appBar: EmployeeAppBar(title: 'My No-Shows'),
        skeletonLayout: SkeletonLayout.analytics,
      );
    }

    if (features.noShowSyncFailed) {
      return Scaffold(
        backgroundColor: p.background,
        appBar: const EmployeeAppBar(title: 'My No-Shows'),
        body: SafeArea(
          child: Center(
            child: Padding(
              padding: const EdgeInsets.all(AppSpacing.pageHorizontal),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.cloud_off_rounded, size: 42, color: p.textMuted),
                  const SizedBox(height: AppSpacing.md),
                  Text(
                    'Could not load your no-show status.',
                    textAlign: TextAlign.center,
                    style: AppTypography.h4(
                      color: p.textPrimary,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  Text(
                    'Check your connection and try again.',
                    textAlign: TextAlign.center,
                    style: AppTypography.small(color: p.textSecondary),
                  ),
                  const SizedBox(height: AppSpacing.lg),
                  EmployeePrimaryButton(
                    label: 'Retry',
                    onPressed: () => context
                        .read<EmployeeFeatureProvider>()
                        .refreshBackendState(),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    }

    final count = features.noShowCount;
    final limit = features.noShowLimit;
    final blocked = features.noShowBlocked;
    final status = features.reactivationStatus;

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeAppBar(title: 'My No-Shows'),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: () => context
              .read<EmployeeDataProvider>()
              .loadNoShowStatus(force: true),
          child: SingleChildScrollView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(
              AppSpacing.pageHorizontal,
              AppSpacing.lg,
              AppSpacing.pageHorizontal,
              AppSpacing.xxxl,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                FeatureSectionCard(
                  padding: const EdgeInsets.all(AppSpacing.xl),
                  child: Row(
                    children: [
                      Container(
                        width: 58,
                        height: 58,
                        decoration: BoxDecoration(
                          color: blocked
                              ? AppColors.error.withAlpha(38)
                              : count == 0
                                  ? AppColors.success.withAlpha(32)
                                  : count == 1
                                      ? AppColors.starAmber.withAlpha(38)
                                      : AppColors.brandOrange.withAlpha(38),
                          shape: BoxShape.circle,
                        ),
                        child: Center(
                          child: Text(
                            '$count / $limit',
                            style: AppTypography.h3(
                              color: blocked
                                  ? AppColors.error
                                  : p.textPrimary,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: AppSpacing.md),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Current No-Show count',
                              style: AppTypography.small(
                                color: p.textSecondary,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              '$count of $limit',
                              style: AppTypography.h2(
                                color: p.textPrimary,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.lg),
                NoShowProgress(count: count),
                const SizedBox(height: AppSpacing.lg),
                NoShowStatusCard(count: count, blocked: blocked),
                const SizedBox(height: AppSpacing.xxl),
                Text(
                  'Five-minute waiting policy',
                  style: AppTypography.h4(
                    color: p.textPrimary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                FeatureSectionCard(
                  child: Text(
                    'A No-Show is recorded only after the applicable five-minute waiting period at the scheduled pickup or logout location. Morning Pickup and Evening Logout both contribute to the same count. Opening this page or its icon never creates a No-Show. The count resets automatically at the start of each calendar month; your history is always retained.',
                    style: AppTypography.small(color: p.textSecondary),
                  ),
                ),
                if (blocked || status != null) ...[
                  const SizedBox(height: AppSpacing.xxl),
                  FeatureSectionCard(
                    borderColor: blocked
                        ? AppColors.error.withAlpha(130)
                        : AppColors.success.withAlpha(120),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Icon(
                              blocked
                                  ? Icons.block_rounded
                                  : Icons.check_circle_rounded,
                              color: blocked
                                  ? AppColors.error
                                  : AppColors.success,
                            ),
                            const SizedBox(width: AppSpacing.sm),
                            Expanded(
                              child: Text(
                                blocked
                                    ? 'Transportation Access Blocked'
                                    : 'Reactivation Request',
                                style: AppTypography.h4(
                                  color: p.textPrimary,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        Text(
                          blocked
                              ? 'Current count: $count of $limit this month. Future transportation trips are restricted until your manager approves a reactivation request. You can still use the rest of the app.'
                              : 'Your manager approved the reactivation request. Transportation access is restored — your monthly count remains $count of $limit.',
                          style: AppTypography.small(
                            color: p.textSecondary,
                          ),
                        ),
                        if (status != null) ...[
                          const SizedBox(height: AppSpacing.md),
                          RequestStatusBadge(status: status),
                          if (features.reactivationDecisionDate
                              ?.isNotEmpty ==
                              true) ...[
                            const SizedBox(height: AppSpacing.xs),
                            Text(
                              'Decision date: ${features.reactivationDecisionDate}',
                              style: AppTypography.caption(
                                color: p.textMuted,
                              ),
                            ),
                          ],
                          if ((features.reactivationRemarks ?? '')
                              .isNotEmpty) ...[
                            const SizedBox(height: AppSpacing.xs),
                            Text(
                              'Manager remarks: ${features.reactivationRemarks}',
                              style: AppTypography.caption(
                                color: p.textSecondary,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ],
                        if (blocked &&
                            status != 'PENDING' &&
                            status != 'APPROVED') ...[
                          const SizedBox(height: AppSpacing.md),
                          EmployeePrimaryButton(
                            label: status == 'REJECTED' || status == 'EXPIRED'
                                ? 'Submit Another Request'
                                : 'Request Reactivation',
                            icon: Icons.restart_alt_rounded,
                            onPressed: () => _openReactivationSheet(features),
                          ),
                        ],
                      ],
                    ),
                  ),
                ],
                const SizedBox(height: AppSpacing.xxl),
                Text(
                  'No-Show history',
                  style: AppTypography.h4(
                    color: p.textPrimary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                if (features.noShowHistory.isEmpty)
                  featureEmptyNoShows
                else
                  for (final record in features.noShowHistory.reversed) ...[
                    NoShowHistoryCard(record: record),
                    const SizedBox(height: AppSpacing.sm),
                  ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
