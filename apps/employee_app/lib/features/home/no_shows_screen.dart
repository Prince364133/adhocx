import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../features/trips/summary/driver_rating_trip.dart';
import '../../repositories/http_employee_rider_repository.dart';
import '../../routes/app_routes.dart';
import '../../shared/components/components.dart';
import '../../state/employee_data_provider.dart';
import '../../state/employee_feature_provider.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_radius.dart';
import '../../theme/app_spacing.dart';
import '../../theme/app_typography.dart';
import '../../theme/employee_palette.dart';

PreferredSizeWidget _noShowAppBar(BuildContext context, String title) {
  final p = EmployeePalette.of(context);
  return EmployeeAppBar(
    titleWidget: Text(
      title,
      style: AppTypography.h2(
        color: p.textPrimary,
        fontSize: 22,
        fontWeight: FontWeight.w700,
      ),
    ),
    centerTitle: false,
    backgroundColor:
        p.isDark ? AppColors.bgDark : AppColors.employeeNoShowBackground,
    leading: EmployeeBackButton(
      color: p.accent,
      onPressed: () {
        if (context.canPop()) {
          context.pop();
        } else {
          Navigator.of(context).maybePop();
        }
      },
    ),
  );
}

class MyNoShowsScreen extends StatefulWidget {
  const MyNoShowsScreen({super.key});

  @override
  State<MyNoShowsScreen> createState() => _MyNoShowsScreenState();
}

class _MyNoShowsScreenState extends State<MyNoShowsScreen> {
  static const _fallbackLimit = 3;
  final _reasonController = TextEditingController();
  bool _initialLoadComplete = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _refreshNoShows());
  }

  @override
  void dispose() {
    _reasonController.dispose();
    super.dispose();
  }

  Future<void> _refreshNoShows({bool force = false}) async {
    try {
      final data = context.read<EmployeeDataProvider>();
      await data.loadNoShows(force: force);
      if (!mounted) return;
      final count = data.noShowCount;
      if (count == null) return;
      final raw = data.noShows;
      context.read<EmployeeFeatureProvider>().syncNoShowSnapshotFromServer(
            count: count,
            history: data.noShowHistory,
            blocked: raw?['blocked'] as bool? ??
                raw?['accessBlockedByNoShows'] as bool?,
            limit: (raw?['limit'] as num?)?.toInt(),
            reactivation: data.noShowReactivationRequest,
          );
    } finally {
      if (mounted) setState(() => _initialLoadComplete = true);
    }
  }

  Future<void> _openNoShowTripDetails(Map<String, dynamic> record) async {
    final stopId = (record['stopId'] ?? record['id'])?.toString().trim() ?? '';
    final routeId =
        (record['routeId'] ?? record['tripReference'])?.toString().trim() ?? '';
    if (stopId.isEmpty && routeId.isEmpty) {
      _showTripDetailsError('Trip details are unavailable for this no-show.');
      return;
    }

    try {
      final rawTrips = await context
          .read<HttpEmployeeRiderRepository>()
          .getTripsHistory(limit: 100);
      final trips =
          rawTrips.map(DriverRatingTrip.tryParse).whereType<DriverRatingTrip>();
      DriverRatingTrip? trip;

      for (final candidate in trips) {
        if (candidate.stopId == stopId) {
          trip = candidate;
          break;
        }
      }

      if (trip == null && routeId.isNotEmpty) {
        for (final candidate in trips) {
          if (candidate.routeId == routeId && candidate.isNoShowStop) {
            trip = candidate;
            break;
          }
        }
      }

      if (!mounted) return;
      if (trip == null) {
        _showTripDetailsError('Could not find details for this no-show.');
        return;
      }
      await context.push(AppRoutes.tripHistoryDetails, extra: trip.toJson());
    } catch (error, stackTrace) {
      debugPrint(
        '[MyNoShowsScreen] Failed to load no-show trip details: '
        '$error\n$stackTrace',
      );
      if (mounted) {
        _showTripDetailsError('Could not load this trip. Please try again.');
      }
    }
  }

  void _showTripDetailsError(String message) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message)),
    );
  }

  Future<void> _openReactivationSheet(
    EmployeeDataProvider data,
    EmployeeFeatureProvider features,
  ) async {
    _reasonController.clear();
    String? errorMessage;
    bool submitting = false;
    final p = EmployeePalette.of(context);

    final submitted = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: Colors.transparent,
      builder: (sheetContext) => StatefulBuilder(
        builder: (sheetContext, setSheetState) {
          final keyboardInset = MediaQuery.viewInsetsOf(sheetContext).bottom;
          return Padding(
            padding: EdgeInsets.only(bottom: keyboardInset),
            child: Container(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.xl,
                AppSpacing.md,
                AppSpacing.xl,
                AppSpacing.xl,
              ),
              decoration: BoxDecoration(
                color: p.surface,
                borderRadius: const BorderRadius.vertical(
                  top: Radius.circular(24),
                ),
              ),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Center(
                      child: Container(
                        width: 40,
                        height: 4,
                        decoration: BoxDecoration(
                          color: p.borderSubtle,
                          borderRadius: AppRadius.borderPill,
                        ),
                      ),
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            'Request reactivation',
                            style: AppTypography.h3(
                              color: p.textPrimary,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        IconButton(
                          tooltip: 'Close',
                          onPressed: () =>
                              Navigator.of(sheetContext).pop(false),
                          icon: Icon(Icons.close_rounded, color: p.accent),
                          style: IconButton.styleFrom(
                            backgroundColor: p.accentTint,
                          ),
                        ),
                      ],
                    ),
                    Text(
                      'Tell your manager why you missed your pickups and ask to restore cab scheduling.',
                      style: AppTypography.body(color: p.textSecondary),
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    Text(
                      'Reason for missed pickups (required)',
                      style: AppTypography.bodyMedium(
                        color: p.textPrimary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    TextField(
                      controller: _reasonController,
                      minLines: 5,
                      maxLines: 7,
                      maxLength: 1000,
                      keyboardType: TextInputType.multiline,
                      textCapitalization: TextCapitalization.sentences,
                      onChanged: (_) {
                        if (errorMessage != null) {
                          setSheetState(() => errorMessage = null);
                        } else {
                          setSheetState(() {});
                        }
                      },
                      style: AppTypography.body(color: p.textPrimary),
                      decoration: InputDecoration(
                        hintText: 'Explain what happened',
                        hintStyle: AppTypography.body(color: p.textMuted),
                        filled: true,
                        fillColor: p.surface,
                        alignLabelWithHint: true,
                        contentPadding: const EdgeInsets.all(AppSpacing.md),
                        border: OutlineInputBorder(
                          borderRadius: AppRadius.borderLg,
                          borderSide: BorderSide(color: p.borderSubtle),
                        ),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: AppRadius.borderLg,
                          borderSide: BorderSide(color: p.borderSubtle),
                        ),
                        focusedBorder: OutlineInputBorder(
                          borderRadius: AppRadius.borderLg,
                          borderSide: BorderSide(color: p.accent, width: 1.5),
                        ),
                      ),
                    ),
                    if (errorMessage != null) ...[
                      const SizedBox(height: AppSpacing.xs),
                      Text(
                        errorMessage!,
                        style: AppTypography.caption(color: AppColors.error),
                      ),
                    ],
                    const SizedBox(height: AppSpacing.md),
                    EmployeePrimaryButton(
                      label: 'Send request',
                      isLoading: submitting,
                      onPressed:
                          _reasonController.text.trim().isEmpty || submitting
                              ? null
                              : () async {
                                  setSheetState(() => submitting = true);
                                  try {
                                    await data.submitNoShowReactivationRequest(
                                      _reasonController.text,
                                    );
                                    if (mounted && data.noShowCount != null) {
                                      features.syncNoShowSnapshotFromServer(
                                        count: data.noShowCount!,
                                        history: data.noShowHistory,
                                        blocked: true,
                                        reactivation:
                                            data.noShowReactivationRequest,
                                      );
                                    }
                                    if (sheetContext.mounted) {
                                      Navigator.of(sheetContext).pop(true);
                                    }
                                  } catch (error) {
                                    if (!sheetContext.mounted) return;
                                    setSheetState(() {
                                      errorMessage = error
                                          .toString()
                                          .replaceFirst('Exception: ', '');
                                    });
                                  } finally {
                                    if (sheetContext.mounted) {
                                      setSheetState(() => submitting = false);
                                    }
                                  }
                                },
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );

    if (!mounted || submitted != true) return;
    await showDialog<void>(
      context: context,
      builder: (dialogContext) => Dialog(
        backgroundColor: p.surface,
        shape: RoundedRectangleBorder(borderRadius: AppRadius.borderXl),
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.xl),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 56,
                height: 56,
                decoration: BoxDecoration(
                  color: AppColors.success.withAlpha(28),
                  shape: BoxShape.circle,
                ),
                child: const Icon(
                  Icons.check_rounded,
                  color: AppColors.successText,
                  size: 32,
                ),
              ),
              const SizedBox(height: AppSpacing.md),
              Text(
                'Request sent',
                style: AppTypography.h3(
                  color: p.textPrimary,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              Text(
                'Your manager will review your reason. Cab scheduling stays paused until your manager approves.',
                textAlign: TextAlign.center,
                style: AppTypography.body(color: p.textSecondary),
              ),
              const SizedBox(height: AppSpacing.lg),
              EmployeePrimaryButton(
                label: 'View request status',
                onPressed: () => Navigator.of(dialogContext).pop(),
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final background =
        p.isDark ? AppColors.bgDark : AppColors.employeeNoShowBackground;
    final data = context.watch<EmployeeDataProvider>();
    final features = context.watch<EmployeeFeatureProvider>();
    final raw = data.noShows;
    final serverCount = data.noShowCount;
    final hasCachedStatus = features.noShowMonthKey != null;

    if (serverCount == null &&
        !hasCachedStatus &&
        (data.loadingNoShows || !_initialLoadComplete)) {
      return Scaffold(
        backgroundColor: background,
        appBar: _noShowAppBar(context, 'My No-Shows'),
        body: const Center(child: CircularProgressIndicator()),
      );
    }

    if (serverCount == null && !hasCachedStatus) {
      return Scaffold(
        backgroundColor: background,
        appBar: _noShowAppBar(context, 'My No-Shows'),
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.pageHorizontal),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(Icons.cloud_off_rounded, size: 42, color: p.textMuted),
                const SizedBox(height: AppSpacing.md),
                Text(
                  data.noShowsError ?? 'Could not load your no-show status.',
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
      );
    }

    final count = serverCount ?? features.noShowCount;
    final request = data.noShowReactivationRequest;
    final status =
        (request?['status']?.toString() ?? features.reactivationStatus ?? '')
            .toUpperCase();
    final limit = (raw?['limit'] as num?)?.toInt() ??
        features.noShowLimit ??
        _fallbackLimit;
    final backendBlocked = raw?['blocked'] ?? raw?['accessBlockedByNoShows'];
    final blocked = backendBlocked is bool
        ? backendBlocked
        : features.noShowLimit != null
            ? features.noShowBlocked
            : count >= limit && status != 'APPROVED';
    final approvedAndActive = status == 'APPROVED' && !blocked;
    final canRequest = blocked && status != 'PENDING';
    final requests = data.noShowReactivationRequests;
    final history = data.noShowHistory.isNotEmpty
        ? data.noShowHistory
        : features.noShowHistory;

    return Scaffold(
      backgroundColor: background,
      appBar: _noShowAppBar(context, 'My No-Shows'),
      body: SafeArea(
        bottom: !canRequest,
        child: RefreshIndicator(
          onRefresh: () => _refreshNoShows(force: true),
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(
              AppSpacing.xl,
              AppSpacing.lg,
              AppSpacing.xl,
              AppSpacing.xl,
            ),
            children: [
              if (request != null)
                _ReactivationStatusCard(
                  request: request,
                  status: status,
                  blocked: blocked,
                ),
              if (data.noShowsError != null) ...[
                const SizedBox(height: AppSpacing.md),
                FeatureSectionCard(
                  borderColor: AppColors.error.withAlpha(130),
                  child: Text(
                    'Could not refresh No-Show data. Showing the most recently loaded records.',
                    style: AppTypography.small(color: p.textSecondary),
                  ),
                ),
              ],
              if (request != null) const SizedBox(height: AppSpacing.md),
              _NoShowSummaryCard(
                count: count,
                limit: limit,
                blocked: blocked,
                approvedAndActive: approvedAndActive,
              ),
              const SizedBox(height: AppSpacing.lg),
              const _WaitingRuleCard(),
              const SizedBox(height: AppSpacing.lg),
              Text(
                'No-show history',
                style: AppTypography.h4(
                  color: p.textPrimary,
                  fontWeight: FontWeight.w700,
                  fontSize: 16,
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              if (history.isEmpty)
                const _EmptyNoShowHistoryCard()
              else
                for (final record in history)
                  Padding(
                    padding: const EdgeInsets.only(bottom: AppSpacing.sm),
                    child: _NoShowHistoryCard(
                      record: record,
                      onTap: () => _openNoShowTripDetails(record),
                    ),
                  ),
              if (requests.isNotEmpty &&
                  (approvedAndActive ||
                      status == 'REJECTED' ||
                      status == 'EXPIRED')) ...[
                const SizedBox(height: AppSpacing.md),
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        'Reactivation requests',
                        style: AppTypography.h4(
                          color: p.textPrimary,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                    if (requests.length > 2)
                      TextButton(
                        onPressed: () =>
                            context.push(AppRoutes.noShowReactivationRequests),
                        child: Text(
                          'View all',
                          style: AppTypography.bodyMedium(
                            color: p.accent,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                  ],
                ),
                for (var index = 0;
                    index < requests.length && index < 2;
                    index++)
                  Padding(
                    padding: const EdgeInsets.only(bottom: AppSpacing.sm),
                    child: _ReactivationRequestCard(
                      request: requests[index],
                      title: _requestTitle(requests, index),
                    ),
                  ),
              ],
            ],
          ),
        ),
      ),
      bottomNavigationBar: canRequest
          ? SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(
                  AppSpacing.pageHorizontal,
                  AppSpacing.sm,
                  AppSpacing.pageHorizontal,
                  AppSpacing.md,
                ),
                child: EmployeePrimaryButton(
                  label: 'Request reactivation',
                  onPressed: () => _openReactivationSheet(
                    data,
                    features,
                  ),
                ),
              ),
            )
          : null,
    );
  }
}

class NoShowReactivationRequestsScreen extends StatefulWidget {
  const NoShowReactivationRequestsScreen({super.key, this.initialRequestId});

  final String? initialRequestId;

  @override
  State<NoShowReactivationRequestsScreen> createState() =>
      _NoShowReactivationRequestsScreenState();
}

class _NoShowReactivationRequestsScreenState
    extends State<NoShowReactivationRequestsScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) context.read<EmployeeDataProvider>().loadNoShows();
    });
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final background =
        p.isDark ? AppColors.bgDark : AppColors.employeeNoShowBackground;
    final data = context.watch<EmployeeDataProvider>();
    final allRequests = data.noShowReactivationRequests;
    final matchingRequests = allRequests
        .where(
            (request) => request['id']?.toString() == widget.initialRequestId)
        .toList();
    final requests =
        matchingRequests.isEmpty ? allRequests : [matchingRequests.first];

    return Scaffold(
      backgroundColor: background,
      appBar: _noShowAppBar(context, 'Reactivation requests'),
      body: data.loadingNoShows && data.noShows == null
          ? const Center(child: CircularProgressIndicator())
          : data.noShowsError != null && data.noShows == null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(AppSpacing.pageHorizontal),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          data.noShowsError!,
                          textAlign: TextAlign.center,
                          style: AppTypography.body(color: p.textSecondary),
                        ),
                        const SizedBox(height: AppSpacing.md),
                        EmployeePrimaryButton(
                          label: 'Retry',
                          onPressed: () => data.loadNoShows(force: true),
                        ),
                      ],
                    ),
                  ),
                )
              : requests.isEmpty
                  ? Center(
                      child: Padding(
                        padding:
                            const EdgeInsets.all(AppSpacing.pageHorizontal),
                        child: Text(
                          'No reactivation requests yet.',
                          textAlign: TextAlign.center,
                          style: AppTypography.body(color: p.textSecondary),
                        ),
                      ),
                    )
                  : RefreshIndicator(
                      onRefresh: () => data.loadNoShows(force: true),
                      child: ListView.separated(
                        physics: const AlwaysScrollableScrollPhysics(),
                        padding: const EdgeInsets.all(
                          AppSpacing.pageHorizontal,
                        ),
                        itemCount: requests.length,
                        separatorBuilder: (_, __) =>
                            const SizedBox(height: AppSpacing.sm),
                        itemBuilder: (context, index) =>
                            _ReactivationRequestCard(
                          request: requests[index],
                          title: _requestTitle(requests, index),
                        ),
                      ),
                    ),
    );
  }
}

class _NoShowSummaryCard extends StatelessWidget {
  final int count;
  final int limit;
  final bool blocked;
  final bool approvedAndActive;

  const _NoShowSummaryCard({
    required this.count,
    required this.limit,
    required this.blocked,
    required this.approvedAndActive,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final progressCount = count.clamp(0, limit);
    final statusColor = approvedAndActive
        ? AppColors.employeeApprovedText
        : blocked
            ? AppColors.errorText
            : count == 0
                ? AppColors.employeeApprovedText
                : AppColors.employeePendingText;
    final transportColor =
        blocked ? statusColor : AppColors.employeeApprovedText;
    final title = approvedAndActive
        ? 'No-show record'
        : blocked
            ? 'Transport blocked'
            : count == 0
                ? 'All clear'
                : count == 1
                    ? 'First warning'
                    : 'Final warning';
    final transportLabel =
        blocked ? 'Cab scheduling paused' : 'Transport active';
    final description = approvedAndActive
        ? 'Your past no-shows remain in history.'
        : blocked
            ? 'No cabs will be scheduled until your manager approves your request.'
            : count == 0
                ? 'Cab scheduling is available.'
                : count == 1
                    ? 'One missed pickup is on record. Transport is blocked at $limit no-shows.'
                    : 'One more no-show will block transport. You still have access to scheduled cabs.';

    return FeatureSectionCard(
      padding: const EdgeInsets.all(AppSpacing.lg),
      borderColor: p.isDark ? p.border : AppColors.employeeNoShowBorder,
      borderRadius: AppRadius.borderXxl,
      borderWidth: 1,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  approvedAndActive ? 'No-shows on record' : 'No-show count',
                  style: AppTypography.bodyMedium(
                    color: p.textSecondary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              _StatusIcon(color: statusColor, blocked: blocked),
            ],
          ),
          const SizedBox(height: AppSpacing.xs),
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(
                '$count',
                style: AppTypography.h1(
                  color: p.textPrimary,
                  fontSize: 38,
                  fontWeight: FontWeight.w700,
                ),
              ),
              if (!approvedAndActive) ...[
                const SizedBox(width: AppSpacing.xs),
                Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: Text(
                    'of $limit',
                    style: AppTypography.bodyMedium(
                      color: p.textSecondary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          Row(
            children: [
              for (var index = 0; index < limit; index++) ...[
                Expanded(
                  child: Container(
                    height: 6,
                    decoration: BoxDecoration(
                      color: index < progressCount
                          ? statusColor
                          : p.isDark
                              ? p.surfaceElevated
                              : AppColors.employeeNoShowProgressTrack,
                      borderRadius: AppRadius.borderPill,
                    ),
                  ),
                ),
                if (index < limit - 1) const SizedBox(width: AppSpacing.xs),
              ],
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          Row(
            children: [
              Expanded(
                child: Text(
                  title,
                  style: AppTypography.bodyMedium(
                    color: statusColor,
                    fontWeight: FontWeight.w700,
                    fontSize: 16,
                  ),
                ),
              ),
              Flexible(
                child: Text(
                  transportLabel,
                  textAlign: TextAlign.right,
                  style: AppTypography.caption(
                    color: transportColor,
                    fontWeight: FontWeight.w700,
                    fontSize: 12,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(
            description,
            style: AppTypography.body(color: p.textSecondary),
          ),
        ],
      ),
    );
  }
}

class _StatusIcon extends StatelessWidget {
  final Color color;
  final bool blocked;

  const _StatusIcon({required this.color, required this.blocked});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final iconBackground = p.isDark
        ? color.withAlpha(55)
        : color == AppColors.employeePendingText
            ? AppColors.employeePendingBackground
            : blocked
                ? AppColors.errorContainer
                : AppColors.employeeApprovedBackground;
    return Container(
      width: 36,
      height: 36,
      decoration: BoxDecoration(
        color: iconBackground,
        shape: BoxShape.circle,
      ),
      child: Icon(
        blocked
            ? Icons.lock_rounded
            : color == AppColors.employeeApprovedText
                ? Icons.check_rounded
                : Icons.warning_rounded,
        color: color,
        size: 20,
      ),
    );
  }
}

class _WaitingRuleCard extends StatelessWidget {
  const _WaitingRuleCard();

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return FeatureSectionCard(
      padding: const EdgeInsets.all(AppSpacing.lg),
      borderColor: p.isDark ? p.border : AppColors.employeeNoShowBorder,
      borderRadius: AppRadius.borderXxl,
      borderWidth: 1,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 32,
            height: 32,
            decoration: BoxDecoration(
              color:
                  p.isDark ? p.accentTint : AppColors.employeeNoShowClockTint,
              shape: BoxShape.circle,
            ),
            child: Icon(Icons.access_time_rounded, color: p.accent, size: 19),
          ),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '5-minute waiting rule',
                  style: AppTypography.bodyMedium(
                    color: p.textPrimary,
                    fontWeight: FontWeight.w700,
                    fontSize: 16,
                  ),
                ),
                const SizedBox(height: AppSpacing.xs),
                Text(
                  'The driver waits 5 minutes after arrival. If you miss the window, it counts as a no-show.',
                  style: AppTypography.body(color: p.textSecondary),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _EmptyNoShowHistoryCard extends StatelessWidget {
  const _EmptyNoShowHistoryCard();

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return FeatureSectionCard(
      padding: const EdgeInsets.all(AppSpacing.md),
      borderColor: p.isDark ? p.border : AppColors.employeeNoShowBorder,
      borderRadius: AppRadius.borderXxl,
      borderWidth: 1,
      child: Row(
        children: [
          Container(
            width: 32,
            height: 32,
            decoration: BoxDecoration(
              color: AppColors.success.withAlpha(28),
              shape: BoxShape.circle,
            ),
            child: const Icon(
              Icons.check_rounded,
              color: AppColors.successText,
              size: 20,
            ),
          ),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Text(
              'No no-shows recorded',
              style: AppTypography.bodyMedium(
                color: p.textSecondary,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _NoShowHistoryCard extends StatelessWidget {
  final Map<String, dynamic> record;
  final VoidCallback onTap;

  const _NoShowHistoryCard({
    required this.record,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final rawType =
        (record['tripType'] ?? record['stopType'] ?? record['direction'] ?? '')
            .toString()
            .toLowerCase();
    final type = rawType.contains('evening') ||
            rawType.contains('logout') ||
            rawType == 'drop'
        ? 'Logout'
        : 'Login';
    final dateValue =
        record['date'] ?? record['shiftDate'] ?? record['plannedAt'];
    final timeValue =
        record['time'] ?? record['plannedAt'] ?? record['actualDepartureTime'];
    final date = EmployeeDataProvider.formatDisplayDate(dateValue?.toString());
    final time = EmployeeDataProvider.formatDisplayTime(timeValue?.toString());
    final reason =
        (record['reason'] ?? record['noShowReason'] ?? record['remarks'] ?? '')
            .toString()
            .trim();

    return Semantics(
      button: true,
      label: 'Open $type no-show trip details',
      child: InkWell(
        onTap: onTap,
        borderRadius: AppRadius.borderXxl,
        child: FeatureSectionCard(
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.lg,
            vertical: AppSpacing.md,
          ),
          borderColor: p.isDark ? p.border : AppColors.employeeNoShowBorder,
          borderRadius: AppRadius.borderXxl,
          borderWidth: 1,
          child: Row(
            children: [
              Container(
                width: 32,
                height: 32,
                decoration: BoxDecoration(
                  color: AppColors.error.withAlpha(24),
                  shape: BoxShape.circle,
                ),
                child: const Icon(
                  Icons.event_busy_rounded,
                  size: 18,
                  color: AppColors.errorText,
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      type,
                      style: AppTypography.bodyMedium(
                        color: p.textPrimary,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      [date, time]
                          .where((value) => value.isNotEmpty)
                          .join(' · '),
                      style: AppTypography.caption(
                        color: p.textSecondary,
                        fontSize: 12,
                      ),
                    ),
                    if (reason.isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text(
                        reason,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: AppTypography.caption(
                          color: AppColors.errorText,
                          fontSize: 12,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              Text(
                'Recorded',
                style: AppTypography.caption(
                  color: p.textSecondary,
                  fontWeight: FontWeight.w600,
                  fontSize: 12,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ReactivationStatusCard extends StatelessWidget {
  final Map<String, dynamic> request;
  final String status;
  final bool blocked;

  const _ReactivationStatusCard({
    required this.request,
    required this.status,
    required this.blocked,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final approved = status == 'APPROVED' && !blocked;
    final rejected = status == 'REJECTED' || status == 'EXPIRED';
    final color = approved
        ? AppColors.employeeApprovedText
        : rejected
            ? AppColors.errorText
            : AppColors.employeePendingText;
    final backgroundColor = p.isDark
        ? color.withAlpha(45)
        : approved
            ? AppColors.employeeApprovedBackground
            : rejected
                ? AppColors.errorContainer
                : AppColors.employeePendingBackground;
    final label = status == 'APPROVED'
        ? 'Approved'
        : status == 'REJECTED'
            ? 'Rejected'
            : status == 'EXPIRED'
                ? 'Expired'
                : 'Pending approval';
    final description = approved
        ? 'Your manager restored cab scheduling.'
        : status == 'REJECTED'
            ? 'Your manager did not approve this request. You can submit another request.'
            : status == 'EXPIRED'
                ? 'This request expired. Submit a new request if transportation remains blocked.'
                : 'Your manager is reviewing your request.';
    final timestamp = approved
        ? request['reviewedAt'] ?? request['decidedAt']
        : request['submittedAt'] ?? request['createdAt'];
    final date = EmployeeDataProvider.formatDisplayDate(timestamp?.toString());
    final time = EmployeeDataProvider.formatDisplayTime(timestamp?.toString());

    return Container(
      margin: const EdgeInsets.only(bottom: AppSpacing.md),
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: backgroundColor,
        borderRadius: AppRadius.borderLg,
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(
            approved
                ? Icons.check_circle_rounded
                : status == 'REJECTED' || status == 'EXPIRED'
                    ? Icons.error_rounded
                    : Icons.schedule_rounded,
            color: color,
            size: 20,
          ),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Request status',
                  style: AppTypography.caption(
                    color: color,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: AppSpacing.xs),
                Text(
                  label,
                  style: AppTypography.h4(
                    color: color,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: AppSpacing.xs),
                Text(
                  description,
                  style: AppTypography.body(color: p.textPrimary),
                ),
                if (date.isNotEmpty) ...[
                  const SizedBox(height: AppSpacing.xs),
                  Text(
                    [date, time].where((value) => value.isNotEmpty).join(' · '),
                    style: AppTypography.caption(color: p.textSecondary),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _ReactivationRequestCard extends StatelessWidget {
  final Map<String, dynamic> request;
  final String title;

  const _ReactivationRequestCard({
    required this.request,
    required this.title,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final status = request['status']?.toString() ?? 'PENDING';
    final normalizedStatus = status.toUpperCase();
    final statusColor = _requestStatusColor(status);
    final statusBackground = p.isDark
        ? statusColor.withAlpha(45)
        : normalizedStatus == 'APPROVED'
            ? AppColors.employeeApprovedBackground
            : normalizedStatus == 'REJECTED' || normalizedStatus == 'EXPIRED'
                ? AppColors.errorContainer
                : AppColors.employeePendingBackground;
    final explanation =
        (request['explanation'] ?? request['reason'])?.toString() ?? '';
    final submittedAt =
        request['submittedAt'] ?? request['createdAt'] ?? request['updatedAt'];
    final submittedDate =
        EmployeeDataProvider.formatDisplayDate(submittedAt?.toString());
    final submittedTime =
        EmployeeDataProvider.formatDisplayTime(submittedAt?.toString());
    final statusLabel = status.toUpperCase() == 'PENDING'
        ? 'Pending approval'
        : status.toLowerCase().replaceAll('_', ' ');
    final decisionAt = request['reviewedAt'] ?? request['decidedAt'];
    final decisionDate =
        EmployeeDataProvider.formatDisplayDate(decisionAt?.toString());
    final managerNotes =
        (request['managerNotes'] ?? request['decisionRemarks'])?.toString();

    return Material(
      color: p.surface,
      borderRadius: AppRadius.borderLg,
      child: InkWell(
        borderRadius: AppRadius.borderLg,
        onTap: () => _showReactivationRequestDetails(
          context,
          request: request,
          title: title,
        ),
        child: Container(
          padding: const EdgeInsets.all(AppSpacing.md),
          decoration: BoxDecoration(
            borderRadius: AppRadius.borderLg,
            border: Border.all(color: p.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Container(
                    width: 30,
                    height: 30,
                    decoration: BoxDecoration(
                      color: p.accentTint,
                      shape: BoxShape.circle,
                    ),
                    child: Icon(
                      Icons.description_rounded,
                      color: p.accent,
                      size: 17,
                    ),
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Expanded(
                    child: Text(
                      title,
                      style: AppTypography.bodyMedium(
                        color: p.textPrimary,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Align(
                    alignment: Alignment.topRight,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: AppSpacing.sm,
                        vertical: AppSpacing.xs,
                      ),
                      decoration: BoxDecoration(
                        color: statusBackground,
                        borderRadius: AppRadius.borderSm,
                      ),
                      child: Text(
                        statusLabel,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: AppTypography.caption(
                          color: statusColor,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.xs),
              Text(
                [
                  if (submittedDate.isNotEmpty) 'Submitted $submittedDate',
                  if (submittedTime.isNotEmpty) submittedTime,
                ].join(' · '),
                style: AppTypography.caption(color: p.textSecondary),
              ),
              if (explanation.isNotEmpty) ...[
                const SizedBox(height: AppSpacing.xs),
                Text(
                  explanation,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: AppTypography.body(color: p.textPrimary),
                ),
              ],
              const SizedBox(height: AppSpacing.sm),
              Divider(height: 1, color: p.border),
              const SizedBox(height: AppSpacing.xs),
              Row(
                children: [
                  Expanded(
                    child: Text(
                      status.toUpperCase() == 'PENDING'
                          ? 'Awaiting manager approval'
                          : [
                              statusLabel,
                              if (decisionDate.isNotEmpty) decisionDate,
                            ].join(' · '),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: AppTypography.caption(color: p.textSecondary),
                    ),
                  ),
                  Icon(Icons.chevron_right_rounded, color: p.textMuted),
                ],
              ),
              if ((managerNotes ?? '').isNotEmpty) ...[
                const SizedBox(height: AppSpacing.xs),
                Text(
                  'Manager: $managerNotes',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AppTypography.caption(color: p.textMuted),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

String _requestTitle(List<Map<String, dynamic>> requests, int index) {
  final request = requests[index];
  final number = request['requestNumber'] ?? request['number'];
  if (number != null) {
    return 'Request ${number.toString().padLeft(2, '0')}';
  }
  return 'Request ${(requests.length - index).toString().padLeft(2, '0')}';
}

Color _requestStatusColor(String status) {
  switch (status.toUpperCase()) {
    case 'APPROVED':
      return AppColors.employeeApprovedText;
    case 'REJECTED':
    case 'EXPIRED':
      return AppColors.errorText;
    default:
      return AppColors.employeePendingText;
  }
}

Future<void> _showReactivationRequestDetails(
  BuildContext context, {
  required Map<String, dynamic> request,
  required String title,
}) {
  final p = EmployeePalette.of(context);
  final explanation =
      (request['explanation'] ?? request['reason'])?.toString() ?? '';
  final notes =
      (request['managerNotes'] ?? request['decisionRemarks'])?.toString() ?? '';
  final status = request['status']?.toString() ?? 'PENDING';
  final submitted = request['submittedAt'] ?? request['createdAt'];
  final decided = request['reviewedAt'] ?? request['decidedAt'];

  return showModalBottomSheet<void>(
    context: context,
    useSafeArea: true,
    backgroundColor: Colors.transparent,
    builder: (sheetContext) => Container(
      padding: const EdgeInsets.all(AppSpacing.xl),
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
      ),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: p.borderSubtle,
                  borderRadius: AppRadius.borderPill,
                ),
              ),
            ),
            const SizedBox(height: AppSpacing.lg),
            Row(
              children: [
                Expanded(
                  child: Text(
                    title,
                    style: AppTypography.h3(
                      color: p.textPrimary,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                RequestStatusBadge(status: status),
              ],
            ),
            const SizedBox(height: AppSpacing.md),
            _RequestDetailLine(
              label: 'Submitted',
              value: [
                EmployeeDataProvider.formatDisplayDate(submitted?.toString()),
                EmployeeDataProvider.formatDisplayTime(submitted?.toString()),
              ].where((value) => value.isNotEmpty).join(' · '),
            ),
            if (decided != null)
              _RequestDetailLine(
                label: 'Decision',
                value: [
                  EmployeeDataProvider.formatDisplayDate(decided.toString()),
                  EmployeeDataProvider.formatDisplayTime(decided.toString()),
                ].where((value) => value.isNotEmpty).join(' · '),
              ),
            if (explanation.isNotEmpty)
              _RequestDetailLine(label: 'Reason', value: explanation),
            if (notes.isNotEmpty)
              _RequestDetailLine(label: 'Manager remarks', value: notes),
            const SizedBox(height: AppSpacing.md),
            EmployeePrimaryButton(
              label: 'Close',
              onPressed: () => Navigator.of(sheetContext).pop(),
            ),
          ],
        ),
      ),
    ),
  );
}

class _RequestDetailLine extends StatelessWidget {
  final String label;
  final String value;

  const _RequestDetailLine({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: AppTypography.caption(
              color: p.textMuted,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(value, style: AppTypography.body(color: p.textPrimary)),
        ],
      ),
    );
  }
}
