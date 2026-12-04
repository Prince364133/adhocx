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
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _refreshNoShows();
    });
  }

  Future<void> _refreshNoShows({bool force = false}) async {
    final data = context.read<EmployeeDataProvider>();
    await data.loadNoShows(force: force);
    if (!mounted) return;
    final features = context.read<EmployeeFeatureProvider>();
    if (data.noShowCount != null) {
      final raw = data.noShows;
      final reactivation = data.noShowReactivationRequest ??
          (raw?['reactivation'] is Map
              ? Map<String, dynamic>.from(raw!['reactivation'] as Map)
              : null);
      features.syncNoShowSnapshotFromServer(
        count: data.noShowCount!,
        history: data.noShowHistory,
        blocked: raw?['blocked'] as bool?,
        limit: (raw?['limit'] as num?)?.toInt(),
        reactivation: reactivation,
      );
    }
  }

  @override
  void dispose() {
    _reasonController.dispose();
    super.dispose();
  }

  String _shortDate(Object? value) {
    final raw = value?.toString() ?? '';
    return raw.length >= 10 ? raw.substring(0, 10) : raw;
  }

  Future<void> _openReactivationSheet(
    EmployeeDataProvider riderData,
    EmployeeFeatureProvider features,
  ) async {
    _reasonController.clear();
    _validationError = null;
    final submitted = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: Colors.transparent,
      builder: (sheetContext) {
        final media = MediaQuery.of(sheetContext);
        final contentMaxHeight =
            (media.size.height - media.viewInsets.bottom - 160)
                .clamp(220.0, 560.0);
        return Align(
          alignment: Alignment.bottomCenter,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 640),
            child: StatefulBuilder(
              builder: (sheetContext, setSheetState) => AppBottomSheet(
                title: 'Request Transportation Reactivation',
                child: ConstrainedBox(
                  constraints: BoxConstraints(maxHeight: contentMaxHeight),
                  child: SingleChildScrollView(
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
                            'You have reached the No-Show threshold, and your future transportation access is currently restricted. Explain your situation below to request manager approval.',
                            style: AppTypography.small(
                              color: EmployeePalette.of(sheetContext)
                                  .textSecondary,
                            ),
                          ),
                          const SizedBox(height: AppSpacing.lg),
                          TextField(
                            controller: _reasonController,
                            minLines: 5,
                            maxLines: 8,
                            maxLength: 1000,
                            keyboardType: TextInputType.multiline,
                            textCapitalization: TextCapitalization.sentences,
                            decoration: const InputDecoration(
                              labelText: 'Explanation',
                              alignLabelWithHint: true,
                              hintText:
                                  'Explain why you missed your scheduled pickup or logout trips and why your transportation access should be restored.',
                            ),
                          ),
                          if (_validationError != null) ...[
                            const SizedBox(height: AppSpacing.xs),
                            Text(
                              _validationError!,
                              style: AppTypography.caption(
                                color: AppColors.error,
                              ),
                            ),
                            const SizedBox(height: AppSpacing.sm),
                          ],
                          const SizedBox(height: AppSpacing.md),
                          EmployeePrimaryButton(
                            label: 'Submit Request',
                            icon: Icons.send_rounded,
                            backgroundColor: AppColors.brightPurple,
                            onPressed: () async {
                              if (_reasonController.text.trim().isEmpty) {
                                setSheetState(() {
                                  _validationError =
                                      'Please enter an explanation before submitting.';
                                });
                                return;
                              }
                              try {
                                await riderData.submitNoShowReactivationRequest(
                                  _reasonController.text,
                                );
                                if (mounted && riderData.noShowCount != null) {
                                  features.syncNoShowSnapshotFromServer(
                                    count: riderData.noShowCount!,
                                    history: riderData.noShowHistory,
                                    blocked: true,
                                    reactivation:
                                        riderData.noShowReactivationRequest,
                                  );
                                }
                                if (sheetContext.mounted) {
                                  Navigator.of(sheetContext).pop(true);
                                }
                              } catch (error) {
                                if (!sheetContext.mounted) return;
                                setSheetState(() {
                                  _validationError = error
                                      .toString()
                                      .replaceFirst('Exception: ', '');
                                });
                              }
                            },
                          ),
                          const SizedBox(height: AppSpacing.sm),
                          EmployeeSecondaryButton(
                            label: 'Cancel',
                            onPressed: () =>
                                Navigator.of(sheetContext).pop(false),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
      },
    );

    if (!mounted || submitted != true) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text(
          'Your reactivation request has been submitted successfully and is awaiting manager approval.',
        ),
      ),
    );
  }

  String _formatRequestTime(DateTime? timestamp) {
    if (timestamp == null) return 'Submission time unavailable';
    final local = timestamp.toLocal();
    final hour = local.hour % 12 == 0 ? 12 : local.hour % 12;
    final period = local.hour < 12 ? 'AM' : 'PM';
    return 'Submitted ${local.day.toString().padLeft(2, '0')}/'
        '${local.month.toString().padLeft(2, '0')}/${local.year} at '
        '$hour:${local.minute.toString().padLeft(2, '0')} $period';
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final riderData = context.watch<EmployeeDataProvider>();
    final features = context.watch<EmployeeFeatureProvider>();

    if (riderData.loadingNoShows &&
        riderData.noShowCount == null &&
        features.noShowMonthKey == null) {
      return const EmployeeLoadingScaffold(
        appBar: EmployeeAppBar(title: 'My No-Shows'),
        skeletonLayout: SkeletonLayout.analytics,
      );
    }

    if (riderData.noShowCount == null && features.noShowMonthKey == null) {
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
                    riderData.noShowsError ??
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
                    onPressed: () => _refreshNoShows(force: true),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    }

    final raw = riderData.noShows;
    final request = riderData.noShowReactivationRequest ??
        (raw?['reactivation'] is Map
            ? Map<String, dynamic>.from(raw!['reactivation'] as Map)
            : null);
    final status = request?['status']?.toString().toUpperCase() ??
        features.reactivationStatus;
    final count = riderData.noShowCount ?? features.noShowCount;
    final limit = (raw?['limit'] as num?)?.toInt() ?? features.noShowLimit;
    final featureHasBlockState =
        features.noShowBlocked || features.noShowLimit != null;
    final blocked = raw?['blocked'] as bool? ??
        (featureHasBlockState
            ? features.noShowBlocked
            : limit == null
                ? null
                : count >= limit && status != 'APPROVED');
    final noShowHistory = riderData.noShowHistory.isNotEmpty
        ? riderData.noShowHistory
        : features.noShowHistory;
    final decisionDate =
        _shortDate(request?['reviewedAt'] ?? request?['decidedAt']);
    final remarks =
        (request?['managerNotes'] ?? request?['decisionRemarks'])?.toString() ??
            features.reactivationRemarks;
    final showRequestButton =
        (blocked == true || (limit != null && count >= limit)) &&
            status != 'PENDING' &&
            status != 'APPROVED';

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeAppBar(title: 'My No-Shows'),
      floatingActionButtonLocation: FloatingActionButtonLocation.endFloat,
      floatingActionButton: showRequestButton
          ? FloatingActionButton.extended(
              onPressed: () => _openReactivationSheet(riderData, features),
              backgroundColor: AppColors.brightPurple,
              foregroundColor: Colors.white,
              elevation: 6,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(18),
              ),
              icon: const Icon(Icons.support_agent_rounded),
              label: const Text('Request Manager'),
            )
          : null,
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: () => _refreshNoShows(force: true),
          child: SingleChildScrollView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: EdgeInsets.fromLTRB(
              AppSpacing.pageHorizontal,
              AppSpacing.lg,
              AppSpacing.pageHorizontal,
              showRequestButton ? 112 : AppSpacing.xxxl,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (riderData.noShowsError != null) ...[
                  FeatureSectionCard(
                    borderColor: AppColors.error.withAlpha(130),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Icon(
                          Icons.error_outline_rounded,
                          color: AppColors.error,
                        ),
                        const SizedBox(width: AppSpacing.sm),
                        Expanded(
                          child: Text(
                            'Could not refresh No-Show data. Showing the most recently loaded database records. ${riderData.noShowsError}',
                            style: AppTypography.small(
                              color: p.textSecondary,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                ],
                FeatureSectionCard(
                  padding: const EdgeInsets.all(AppSpacing.xl),
                  child: Row(
                    children: [
                      Container(
                        width: 58,
                        height: 58,
                        decoration: BoxDecoration(
                          color: blocked == true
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
                            '$count / ${limit ?? '—'}',
                            style: AppTypography.h3(
                              color: blocked == true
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
                              limit == null
                                  ? '$count recorded · limit not set'
                                  : '$count of $limit',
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
                NoShowProgress(count: count, limit: limit),
                const SizedBox(height: AppSpacing.lg),
                NoShowStatusCard(count: count, blocked: blocked),
                if (status == 'APPROVED') ...[
                  const SizedBox(height: AppSpacing.md),
                  FeatureSectionCard(
                    borderColor: AppColors.success.withAlpha(130),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Icon(
                          Icons.check_circle_rounded,
                          color: AppColors.success,
                        ),
                        const SizedBox(width: AppSpacing.sm),
                        Expanded(
                          child: Text(
                            'Your reactivation request was approved. Transportation access is active again. Your No-Show history is unchanged.',
                            style: AppTypography.small(
                              color: AppColors.success,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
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
                if (blocked == true || status != null) ...[
                  const SizedBox(height: AppSpacing.xxl),
                  FeatureSectionCard(
                    borderColor: blocked == true
                        ? AppColors.error.withAlpha(130)
                        : AppColors.success.withAlpha(120),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Icon(
                              blocked == true
                                  ? Icons.block_rounded
                                  : Icons.check_circle_rounded,
                              color: blocked == true
                                  ? AppColors.error
                                  : AppColors.success,
                            ),
                            const SizedBox(width: AppSpacing.sm),
                            Expanded(
                              child: Text(
                                blocked == true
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
                          blocked == true
                              ? 'Current count: $count${limit == null ? '' : ' of $limit'} this month. Future transportation trips are restricted until your manager approves a reactivation request. You can still use the rest of the app.'
                              : 'Your manager approved the reactivation request. Transportation access is restored — your monthly count remains $count${limit == null ? '' : ' of $limit'}.',
                          style: AppTypography.small(
                            color: p.textSecondary,
                          ),
                        ),
                        const SizedBox(height: AppSpacing.md),
                        if (status == 'PENDING') ...[
                          const RequestStatusBadge(
                            status: 'PENDING',
                            label: 'Pending Manager Approval',
                          ),
                          const SizedBox(height: AppSpacing.md),
                          Text(
                            _formatRequestTime(
                              DateTime.tryParse(
                                (request?['submittedAt'] ??
                                            request?['createdAt'])
                                        ?.toString() ??
                                    '',
                              ),
                            ),
                            style: AppTypography.caption(
                              color: p.textMuted,
                            ),
                          ),
                          const SizedBox(height: AppSpacing.sm),
                          if (((request?['explanation'] ?? request?['reason'])
                                  ?.toString()
                                  .isNotEmpty) ==
                              true)
                            Text(
                              'Explanation: ${request?['explanation'] ?? request?['reason']}',
                              style: AppTypography.small(
                                color: p.textSecondary,
                              ),
                            ),
                        ] else if (status == 'REJECTED' ||
                            status == 'EXPIRED') ...[
                          RequestStatusBadge(status: status!),
                          const SizedBox(height: AppSpacing.sm),
                          Text(
                            status == 'EXPIRED'
                                ? 'Your previous reactivation request expired at the end of the month. Submit a new request if transportation remains blocked.'
                                : 'Your request was rejected. Transportation remains blocked. You may submit another request.',
                            style: AppTypography.small(
                              color: p.textSecondary,
                            ),
                          ),
                        ] else if (status != null) ...[
                          RequestStatusBadge(status: status),
                        ],
                        if (decisionDate.isNotEmpty) ...[
                          const SizedBox(height: AppSpacing.xs),
                          Text(
                            'Decision date: $decisionDate',
                            style: AppTypography.caption(
                              color: p.textMuted,
                            ),
                          ),
                        ],
                        if ((remarks ?? '').isNotEmpty) ...[
                          const SizedBox(height: AppSpacing.xs),
                          Text(
                            'Manager remarks: $remarks',
                            style: AppTypography.caption(
                              color: p.textSecondary,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                        if (blocked == true &&
                            status != 'PENDING' &&
                            status != 'APPROVED') ...[
                          const SizedBox(height: AppSpacing.md),
                          EmployeePrimaryButton(
                            label: status == 'REJECTED' || status == 'EXPIRED'
                                ? 'Submit Another Request'
                                : 'Request Reactivation',
                            icon: Icons.restart_alt_rounded,
                            onPressed: () =>
                                _openReactivationSheet(riderData, features),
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
                if (noShowHistory.isEmpty)
                  featureEmptyNoShows
                else
                  for (final record in noShowHistory.reversed) ...[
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
