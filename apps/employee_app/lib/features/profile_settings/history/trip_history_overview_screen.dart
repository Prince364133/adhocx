import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:adhocx_employee/features/trips/summary/driver_rating_trip.dart';
import 'package:adhocx_employee/repositories/http_employee_rider_repository.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/services/employee_api_client.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/shared/illustrations/trip_illustrations.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

class TripHistoryOverviewScreen extends StatefulWidget {
  const TripHistoryOverviewScreen({super.key});

  @override
  State<TripHistoryOverviewScreen> createState() =>
      _TripHistoryOverviewScreenState();
}

class _TripHistoryOverviewScreenState extends State<TripHistoryOverviewScreen> {
  static const _tabs = ['All', 'Completed', 'Cancelled'];
  int _selectedTab = 0;
  bool _futureInitialized = false;
  late Future<List<DriverRatingTrip>> _tripsFuture;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_futureInitialized) {
      _futureInitialized = true;
      _tripsFuture = _loadTrips();
    }
  }

  Future<List<DriverRatingTrip>> _loadTrips() async {
    final rawTrips = await context
        .read<HttpEmployeeRiderRepository>()
        .getTripsHistory(limit: 100);
    return rawTrips
        .map(DriverRatingTrip.tryParse)
        .whereType<DriverRatingTrip>()
        .toList();
  }

  void _reloadTrips() {
    setState(() => _tripsFuture = _loadTrips());
  }

  bool _isCancelled(DriverRatingTrip trip) {
    final routeStatus = trip.routeStatus.trim().toUpperCase();
    return trip.isCancelledStop ||
        routeStatus == 'CANCELLED' ||
        routeStatus == 'CANCELED';
  }

  bool _matchesSelectedTab(DriverRatingTrip trip) {
    switch (_selectedTab) {
      case 1:
        return trip.isCompleted && !_isCancelled(trip) && !trip.isNoShowStop;
      case 2:
        return _isCancelled(trip) && !trip.isNoShowStop;
      default:
        return !trip.isNoShowStop && (trip.isCompleted || _isCancelled(trip));
    }
  }

  DateTime? _dateFor(DriverRatingTrip trip) =>
      DateTime.tryParse(trip.shiftDate);

  String _monthLabel(DriverRatingTrip trip) {
    final date = _dateFor(trip);
    if (date == null) return 'Other Trips';
    const months = [
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December',
    ];
    return '${months[date.month - 1]} ${date.year}';
  }

  String _displayDateTime(DriverRatingTrip trip) {
    final date = _dateFor(trip);
    final dateText = date == null
        ? trip.shiftDate
        : '${date.day} ${_shortMonth(date.month)}';
    final timeText = _displayTime(trip.shiftTime);
    if (dateText.isEmpty) return timeText;
    if (timeText.isEmpty) return dateText;
    return '$dateText, $timeText';
  }

  String _shortMonth(int month) => const [
        'Jan',
        'Feb',
        'Mar',
        'Apr',
        'May',
        'Jun',
        'Jul',
        'Aug',
        'Sep',
        'Oct',
        'Nov',
        'Dec',
      ][month - 1];

  String _displayTime(String value) {
    final time = value.trim();
    final twelveHour = RegExp(
      r'^(\d{1,2}):(\d{2})\s*([AaPp][Mm])$',
    ).firstMatch(time);
    if (twelveHour != null) {
      return '${int.parse(twelveHour.group(1)!)}:${twelveHour.group(2)} '
          '${twelveHour.group(3)!.toUpperCase()}';
    }

    final match = RegExp(r'^(\d{1,2}):(\d{2})(?::\d{2})?$').firstMatch(time);
    if (match == null) return time;
    final hour = int.parse(match.group(1)!);
    final minute = match.group(2)!;
    final suffix = hour >= 12 ? 'PM' : 'AM';
    final displayHour = hour % 12 == 0 ? 12 : hour % 12;
    return '$displayHour:$minute $suffix';
  }

  PreferredSizeWidget _appBar(BuildContext context) => EmployeeAppBar(
        titleWidget: Text(
          'Trip history',
          style: AppTypography.h3(
            color: Colors.white,
            fontSize: 18,
            fontWeight: FontWeight.w700,
          ),
        ),
        backgroundColor: AppColors.employeeHeader,
        foregroundColor: Colors.white,
        iconColor: Colors.white,
        leading: Padding(
          padding: const EdgeInsets.only(left: AppSpacing.lg),
          child: Center(
            child: Material(
              color: Colors.white.withValues(alpha: 0.12),
              shape: const CircleBorder(),
              child: IconButton(
                tooltip: 'Back',
                icon: const Icon(Icons.arrow_back, color: Colors.white),
                onPressed: () => context.canPop()
                    ? context.pop()
                    : context.go(AppRoutes.profileOverview),
              ),
            ),
          ),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);

    return FutureBuilder<List<DriverRatingTrip>>(
      future: _tripsFuture,
      builder: (context, snapshot) {
        Widget content;
        if (snapshot.connectionState != ConnectionState.done) {
          content = _loadingState();
        } else if (snapshot.hasError) {
          final error = snapshot.error;
          final requiresSignIn = error is ApiException &&
              (error.statusCode == 401 || error.statusCode == 403);
          content = _messageCard(
            icon: Icons.error,
            iconBackground: AppColors.errorContainer,
            iconColor: AppColors.errorText,
            title: requiresSignIn
                ? 'Sign in to view trip history'
                : "Couldn't load trip history",
            description: requiresSignIn
                ? 'Sign in with an employee account to see your rides.'
                : 'Check your connection and try again.',
            actionLabel: requiresSignIn ? 'Sign in' : 'Try again',
            onAction: requiresSignIn
                ? () => context.go(AppRoutes.mobileNumber)
                : _reloadTrips,
          );
        } else {
          final trips = (snapshot.data ?? const <DriverRatingTrip>[])
              .where(_matchesSelectedTab)
              .toList()
            ..sort((a, b) {
              final aDate = _dateFor(a);
              final bDate = _dateFor(b);
              if (aDate == null) return bDate == null ? 0 : 1;
              if (bDate == null) return -1;
              return bDate.compareTo(aDate);
            });
          content = trips.isEmpty ? _emptyState() : _tripList(trips);
        }

        return Scaffold(
          backgroundColor: p.background,
          appBar: _appBar(context),
          body: SafeArea(
            child: Column(
              children: [
                _TripHistoryTabs(
                  options: _tabs,
                  selectedIndex: _selectedTab,
                  onSelected: (index) => setState(() => _selectedTab = index),
                ),
                Expanded(child: content),
              ],
            ),
          ),
          bottomNavigationBar: const EmployeeBottomNavBar(currentIndex: 1),
        );
      },
    );
  }

  Widget _tripList(List<DriverRatingTrip> trips) {
    final grouped = <String, List<DriverRatingTrip>>{};
    for (final trip in trips) {
      grouped.putIfAbsent(_monthLabel(trip), () => []).add(trip);
    }

    return ListView(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.pageHorizontal,
        AppSpacing.lg,
        AppSpacing.pageHorizontal,
        AppSpacing.lg,
      ),
      children: [
        for (final entry in grouped.entries) ...[
          Padding(
            padding: const EdgeInsets.only(bottom: AppSpacing.sm),
            child: Text(
              entry.key,
              style: AppTypography.small(
                color: EmployeePalette.of(context).textSecondary,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
          for (final trip in entry.value)
            _TripHistoryCard(
              trip: trip,
              dateTime: _displayDateTime(trip),
              onTap: () async {
                await context.push(
                  AppRoutes.tripHistoryDetails,
                  extra: trip.toJson(),
                );
                if (mounted) _reloadTrips();
              },
            ),
          const SizedBox(height: AppSpacing.sm),
        ],
      ],
    );
  }

  Widget _loadingState() => ListView(
        padding: const EdgeInsets.fromLTRB(
          AppSpacing.pageHorizontal,
          AppSpacing.lg,
          AppSpacing.pageHorizontal,
          AppSpacing.lg,
        ),
        children: const [
          SkeletonText(width: 128, height: 14),
          SizedBox(height: AppSpacing.sm),
          SkeletonListItem(height: 80),
          SkeletonListItem(height: 80),
          SkeletonListItem(height: 80),
        ],
      );

  Widget _emptyState() => _messageCard(
        illustration: const CarArrivedIllustration(),
        title: 'Nothing in the rearview yet',
        description:
            'Once you take your first office ride, every pickup, drop, and route will line up right here.',
      );

  Widget _messageCard({
    IconData? icon,
    Color? iconBackground,
    Color? iconColor,
    Widget? illustration,
    required String title,
    required String description,
    String? actionLabel,
    VoidCallback? onAction,
  }) {
    final p = EmployeePalette.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.pageHorizontal),
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.all(AppSpacing.lg),
          decoration: BoxDecoration(
            color: p.surface,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: AppColors.employeeBorder),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (illustration != null)
                SizedBox(
                  width: 140,
                  height: 112,
                  child: FittedBox(child: illustration),
                )
              else if (icon != null)
                Container(
                  width: 48,
                  height: 48,
                  decoration: BoxDecoration(
                    color: iconBackground,
                    shape: BoxShape.circle,
                  ),
                  child: Icon(icon, color: iconColor, size: 24),
                ),
              const SizedBox(height: AppSpacing.md),
              Text(
                title,
                textAlign: TextAlign.center,
                style: AppTypography.h4(
                  color: p.textPrimary,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: AppSpacing.xs),
              Text(
                description,
                textAlign: TextAlign.center,
                style: AppTypography.body(color: p.textSecondary),
              ),
              if (actionLabel != null && onAction != null) ...[
                const SizedBox(height: AppSpacing.lg),
                EmployeePrimaryButton(
                  label: actionLabel,
                  onPressed: onAction,
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _TripHistoryTabs extends StatelessWidget {
  final List<String> options;
  final int selectedIndex;
  final ValueChanged<int> onSelected;

  const _TripHistoryTabs({
    required this.options,
    required this.selectedIndex,
    required this.onSelected,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      height: 45,
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border(bottom: BorderSide(color: AppColors.employeeBorder)),
      ),
      child: Padding(
        padding:
            const EdgeInsets.symmetric(horizontal: AppSpacing.pageHorizontal),
        child: Row(
          children: [
            for (var index = 0; index < options.length; index++)
              Expanded(
                child: Semantics(
                  button: true,
                  selected: selectedIndex == index,
                  child: InkWell(
                    onTap: () => onSelected(index),
                    child: Column(
                      children: [
                        Expanded(
                          child: Center(
                            child: Text(
                              options[index],
                              style: AppTypography.body(
                                color: selectedIndex == index
                                    ? AppColors.employeeHeader
                                    : AppColors.textSecondaryLight,
                                fontWeight: selectedIndex == index
                                    ? FontWeight.w600
                                    : FontWeight.w400,
                              ),
                            ),
                          ),
                        ),
                        Container(
                          height: 2,
                          color: selectedIndex == index
                              ? AppColors.employeeHeader
                              : Colors.transparent,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _TripHistoryCard extends StatelessWidget {
  final DriverRatingTrip trip;
  final String dateTime;
  final VoidCallback onTap;

  const _TripHistoryCard({
    required this.trip,
    required this.dateTime,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final isDrop = trip.isDrop;
    final isCompleted = trip.displayStatus == 'Completed';
    final isCancelled =
        trip.displayStatus == 'Cancelled' || trip.displayStatus == 'No-Show';
    final statusColor = isCompleted
        ? AppColors.employeeApprovedText
        : isCancelled
            ? AppColors.errorText
            : AppColors.infoText;
    final statusBackground = isCompleted
        ? AppColors.employeeApprovedBackground
        : isCancelled
            ? AppColors.errorContainer
            : AppColors.infoContainer;
    final accent = isDrop ? const Color(0xFF9A4315) : AppColors.employeeHeader;
    final tint = isDrop ? const Color(0xFFFFF0D7) : AppColors.employeeTint;
    final title = isDrop ? 'Logout' : 'Login';
    final route = '${trip.pickupAddress} → ${trip.destinationAddress}';

    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.sm),
      child: Material(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(16),
          child: Container(
            padding: const EdgeInsets.all(AppSpacing.md),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: AppColors.employeeBorder),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  width: 36,
                  height: 36,
                  decoration: BoxDecoration(
                    color: tint,
                    shape: BoxShape.circle,
                  ),
                  child: Icon(
                    Icons.directions_car_filled_rounded,
                    size: 18,
                    color: accent,
                  ),
                ),
                const SizedBox(width: AppSpacing.md),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(
                            child: Text.rich(
                              TextSpan(
                                children: [
                                  TextSpan(
                                    text: title,
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  if (dateTime.isNotEmpty)
                                    TextSpan(
                                      text: ' · $dateTime',
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w400,
                                      ),
                                    ),
                                ],
                              ),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: AppTypography.bodyMedium(
                                color: AppColors.textPrimaryLight,
                                fontSize: 14,
                              ),
                            ),
                          ),
                          const SizedBox(width: AppSpacing.xs),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: AppSpacing.sm,
                              vertical: AppSpacing.xs,
                            ),
                            decoration: BoxDecoration(
                              color: statusBackground,
                              borderRadius: BorderRadius.circular(20),
                            ),
                            child: Text(
                              trip.displayStatus,
                              style: AppTypography.micro(
                                color: statusColor,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: AppSpacing.xs),
                      Text(
                        route,
                        style: AppTypography.small(
                          color: AppColors.textPrimaryLight,
                        ),
                      ),
                    ],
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
