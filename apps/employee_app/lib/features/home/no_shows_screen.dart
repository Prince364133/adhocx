import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../shared/components/components.dart';
import '../../repositories/http_employee_rider_repository.dart';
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
  Map<String, dynamic> _summary = const {};
  Object? _loadError;
  bool _loading = true;
  bool _submitting = false;
  bool _didLoad = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_didLoad) {
      _didLoad = true;
      _refresh();
    }
  }

  Future<void> _refresh() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final summary = await context
          .read<HttpEmployeeRiderRepository>()
          .getManagerRequestSummary();
      if (!mounted) return;
      setState(() {
        _summary = summary;
        _loading = false;
      });
      context
          .read<EmployeeFeatureProvider>()
          .updateManagerRequestSummary(summary);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loadError = error;
        _loading = false;
      });
    }
  }

  Future<void> _requestIdUnblock() async {
    setState(() => _submitting = true);
    try {
      await context.read<HttpEmployeeRiderRepository>().requestIdUnblock();
      await _refresh();
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(error.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    if (_loading) {
      return const EmployeeLoadingScaffold(
        appBar: EmployeeAppBar(title: 'My No-Shows'),
        skeletonLayout: SkeletonLayout.analytics,
      );
    }

    if (_loadError != null) {
      return Scaffold(
        backgroundColor: p.background,
        appBar: const EmployeeAppBar(title: 'My No-Shows'),
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.pageHorizontal),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  'Could not load no-show status: $_loadError',
                  textAlign: TextAlign.center,
                  style: AppTypography.small(color: AppColors.error),
                ),
                const SizedBox(height: AppSpacing.md),
                EmployeePrimaryButton(label: 'Retry', onPressed: _refresh),
              ],
            ),
          ),
        ),
      );
    }

    final count = (_summary['consecutiveNoShowCount'] as num?)?.toInt() ?? 0;
    final blocked = _summary['accessBlocked'] == true;
    final idRequest = _summary['idUnblockRequest'] is Map
        ? Map<String, dynamic>.from(_summary['idUnblockRequest'] as Map)
        : null;
    final status = idRequest?['status']?.toString().toUpperCase();
    final history = (_summary['noShowHistory'] as List?)
            ?.whereType<Map>()
            .map((item) => Map<String, dynamic>.from(item))
            .toList() ??
        const <Map<String, dynamic>>[];

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeAppBar(title: 'My No-Shows'),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: _refresh,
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
                          color: count == 0
                              ? AppColors.success.withAlpha(32)
                              : count == 1
                                  ? AppColors.starAmber.withAlpha(38)
                                  : count == 2
                                      ? AppColors.brandOrange.withAlpha(38)
                                      : AppColors.error.withAlpha(38),
                          shape: BoxShape.circle,
                        ),
                        child: Center(
                          child: Text(
                            '$count / 3',
                            style: AppTypography.h3(
                              color:
                                  count >= 3 ? AppColors.error : p.textPrimary,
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
                              '$count of 3',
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
                NoShowStatusCard(count: count),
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
                    'A No-Show is recorded only after the applicable five-minute waiting period at the scheduled pickup or logout location. Morning Pickup and Evening Logout both contribute to the same count. Opening this page or its icon never creates a No-Show.',
                    style: AppTypography.small(color: p.textSecondary),
                  ),
                ),
                if (blocked) ...[
                  const SizedBox(height: AppSpacing.xxl),
                  FeatureSectionCard(
                    borderColor: AppColors.error.withAlpha(130),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            const Icon(
                              Icons.block_rounded,
                              color: AppColors.error,
                            ),
                            const SizedBox(width: AppSpacing.sm),
                            Expanded(
                              child: Text(
                                'Transportation Access Blocked',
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
                          'Current count: $count. Future transportation trips are restricted. You can still use the rest of the app.',
                          style: AppTypography.small(
                            color: p.textSecondary,
                          ),
                        ),
                        const SizedBox(height: AppSpacing.md),
                        if (status == 'PENDING')
                          const RequestStatusBadge(status: 'Pending Approval')
                        else if (status == 'REJECTED')
                          const RequestStatusBadge(status: 'Rejected')
                        else if (status == 'APPROVED')
                          const RequestStatusBadge(status: 'Approved'),
                        if (status != 'PENDING') ...[
                          const SizedBox(height: AppSpacing.md),
                          EmployeePrimaryButton(
                            label: status == null
                                ? 'Request Reactivation'
                                : 'Submit Another Request',
                            icon: Icons.restart_alt_rounded,
                            onPressed: _submitting ? null : _requestIdUnblock,
                          ),
                        ],
                        if (status == 'APPROVED') ...[
                          const SizedBox(height: AppSpacing.sm),
                          Text(
                            'Your previous request was approved. If access is still blocked, submit another request for manager review.',
                            style: AppTypography.small(
                              color: AppColors.success,
                              fontWeight: FontWeight.w600,
                            ),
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
                if (history.isEmpty)
                  featureEmptyNoShows
                else
                  for (final record in history.reversed) ...[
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
