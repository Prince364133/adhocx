import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:adhocx_employee/features/home/widgets/upcoming_trip_card.dart';
import 'package:adhocx_employee/features/schedule/widgets/schedule_widgets.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/shared/illustrations/trip_illustrations.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

class UpcomingTripsScreen extends StatefulWidget {
  const UpcomingTripsScreen({super.key});

  @override
  State<UpcomingTripsScreen> createState() => _UpcomingTripsScreenState();
}

class _UpcomingTripsScreenState extends State<UpcomingTripsScreen> {
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadTrips());
  }

  Future<void> _loadTrips({bool force = false}) async {
    EmployeeDataProvider? data;
    try {
      data = context.read<EmployeeDataProvider>();
    } catch (_) {
      data = null;
    }

    if (data == null) {
      if (mounted) setState(() => _loading = false);
      return;
    }

    setState(() => _loading = true);
    final today = DateTime.now();
    final start = DateTime(today.year, today.month, today.day);
    await Future.wait([
      data.loadProfile(force: force),
      data.loadNextTrip(force: force),
      data.loadNotifications(force: force),
      data.loadSchedule(
        startDate: start,
        endDate: start.add(const Duration(days: 30)),
        force: force,
      ),
    ]);
    if (mounted) setState(() => _loading = false);
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    EmployeeDataProvider? data;
    try {
      data = context.watch<EmployeeDataProvider>();
    } catch (_) {}

    final today = DateTime.now();
    final start = DateTime(today.year, today.month, today.day);
    final trips = (data?.scheduleItems ?? const <Map<String, dynamic>>[])
        .where((trip) {
      final date = DateTime.tryParse(trip['date']?.toString() ?? '');
      if (date == null || date.isBefore(start)) return false;
      final status = (trip['status'] ?? '').toString().toUpperCase();
      return status != 'CANCELLED' && status != 'COMPLETED';
    }).toList()
      ..sort((a, b) {
        final dateOrder = (a['date']?.toString() ?? '')
            .compareTo(b['date']?.toString() ?? '');
        if (dateOrder != 0) return dateOrder;
        return (a['pickupTime']?.toString() ?? a['shiftTime']?.toString() ?? '')
            .compareTo(
          b['pickupTime']?.toString() ?? b['shiftTime']?.toString() ?? '',
        );
      });

    final tripsByDay = <String, List<Map<String, dynamic>>>{};
    for (final trip in trips) {
      final date = trip['date']?.toString() ?? '';
      tripsByDay.putIfAbsent(date, () => []).add(trip);
    }

    return Scaffold(
      backgroundColor:
          p.isDark ? AppColors.bgDark : AppColors.employeeBackground,
      appBar: const EmployeeAppBar(title: 'Upcoming Trips'),
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: RefreshIndicator(
                onRefresh: () => _loadTrips(force: true),
                child: ListView(
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding: const EdgeInsets.fromLTRB(
                    AppSpacing.pageHorizontal,
                    AppSpacing.lg,
                    AppSpacing.pageHorizontal,
                    AppSpacing.xxl,
                  ),
                  children: [
                    if (data?.nextTrip?['hasActiveTrip'] == true) ...[
                      _LiveTripBanner(
                        trip: data!.nextTrip!,
                        onTap: () {
                          final trip = data!.nextTrip!;
                          final direction = (trip['direction'] ?? '')
                              .toString()
                              .toUpperCase();
                          context.push(
                            direction == 'LOGOUT' || direction == 'DROP'
                                ? AppRoutes.shiftDetailsOvernight
                                : AppRoutes.shiftDetailsLogin,
                            extra: trip,
                          );
                        },
                      ),
                      const SizedBox(height: AppSpacing.lg),
                    ],
                    if (_loading && trips.isEmpty)
                      const Column(
                        children: [
                          SkeletonListItem(height: 126),
                          SizedBox(height: AppSpacing.md),
                          SkeletonListItem(height: 126),
                          SizedBox(height: AppSpacing.md),
                          SkeletonListItem(height: 126),
                        ],
                      )
                    else if (tripsByDay.isEmpty)
                      AppCard(
                        padding: const EdgeInsets.symmetric(
                          horizontal: AppSpacing.lg,
                          vertical: AppSpacing.md,
                        ),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const EmptyScheduleIllustration(
                              width: 44,
                              height: 44,
                            ),
                            const SizedBox(height: AppSpacing.sm),
                            Text(
                              'No upcoming trips',
                              style: AppTypography.h4(
                                color: p.textPrimary,
                                fontWeight: FontWeight.w700,
                                fontSize: 14,
                              ),
                            ),
                            const SizedBox(height: AppSpacing.xs),
                            Text(
                              'Your scheduled trips will appear here.',
                              textAlign: TextAlign.center,
                              style: AppTypography.caption(
                                color: p.textSecondary,
                                fontSize: 11,
                              ),
                            ),
                          ],
                        ),
                      )
                    else
                      for (final entry in tripsByDay.entries) ...[
                        Padding(
                          padding: const EdgeInsets.only(
                            bottom: AppSpacing.sm + 2,
                          ),
                          child: Text(
                            formatScheduleDayLabel(
                              DateTime.parse(entry.key),
                            ),
                            style: AppTypography.caption(
                              color: p.textSecondary,
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                        ),
                        for (var i = 0; i < entry.value.length; i++) ...[
                          if (i > 0) const SizedBox(height: AppSpacing.sm),
                          UpcomingTripCard(
                            trip: entry.value[i],
                            onTap: () {
                              final isDrop = [
                                'LOGOUT',
                                'DROP',
                              ].contains(
                                (entry.value[i]['direction'] ?? '')
                                    .toString()
                                    .toUpperCase(),
                              );
                              context.push(
                                isDrop
                                    ? AppRoutes.shiftDetailsOvernight
                                    : AppRoutes.shiftDetailsLogin,
                                extra: entry.value[i],
                              );
                            },
                          ),
                        ],
                        const SizedBox(height: AppSpacing.lg),
                      ],
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _LiveTripBanner extends StatelessWidget {
  final Map<String, dynamic> trip;
  final VoidCallback onTap;

  const _LiveTripBanner({required this.trip, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final direction = (trip['direction'] ?? '').toString().toUpperCase();
    final title =
        direction == 'LOGOUT' || direction == 'DROP' ? 'Logout' : 'Login';
    final time = EmployeeDataProvider.formatDisplayTime(
      trip['plannedEta']?.toString() ?? trip['shiftTime']?.toString(),
    );

    return AppCard(
      onTap: onTap,
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: AppSpacing.sm + 2,
      ),
      backgroundColor: p.accentTint,
      borderColor: p.accentTint,
      child: Row(
        children: [
          SizedBox(
            width: 24,
            child: Align(
              alignment: Alignment.centerLeft,
              child: Icon(
                Icons.chevron_right_rounded,
                color: p.accent,
                size: 18,
              ),
            ),
          ),
          Expanded(
            child: Text(
              'Live trip: $title${time.isNotEmpty ? ' at $time' : ''}',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              textAlign: TextAlign.center,
              style: AppTypography.caption(
                color: p.textPrimary,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          const SizedBox(width: 24),
        ],
      ),
    );
  }
}
