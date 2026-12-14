import 'dart:async';

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/features/driver/profiles/contact_driver_actions.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/shared/components/map/employee_map_canvas.dart';
import 'package:adhocx_employee/shared/components/trip/trip_widgets.dart';
import 'package:adhocx_employee/shared/maps/map_env.dart';
import 'package:adhocx_employee/shared/illustrations/trip_illustrations.dart';
import 'package:adhocx_employee/features/home/widgets/employee_home_header.dart';
import 'package:adhocx_employee/features/home/widgets/upcoming_trip_card.dart';
import 'package:adhocx_employee/state/employee_auth_provider.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';
import 'package:adhocx_employee/state/employee_feature_provider.dart';
import 'package:adhocx_employee/features/schedule/widgets/schedule_widgets.dart';

/// Home dashboard for an upcoming pickup (login) or drop (logout) trip:
/// greeting header, hero trip card, route/stops & OTP summary, assigned driver,
/// and track / change / cancel actions backed by live backend APIs.
class HomeUpcomingTripView extends StatefulWidget {
  final String greeting;

  const HomeUpcomingTripView({
    super.key,
    required this.greeting,
  });

  @override
  State<HomeUpcomingTripView> createState() => _HomeUpcomingTripViewState();
}

class _HomeUpcomingTripViewState extends State<HomeUpcomingTripView> {
  bool _initialized = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadLiveData());
  }

  Future<void> _loadLiveData({bool force = false}) async {
    EmployeeDataProvider? dataProvider;
    try {
      dataProvider = context.read<EmployeeDataProvider>();
    } catch (_) {
      dataProvider = null;
    }
    if (dataProvider == null) {
      if (mounted) setState(() => _initialized = true);
      return;
    }
    await Future.wait([
      dataProvider.loadProfile(force: force),
      dataProvider.loadNextTrip(force: force),
      dataProvider.loadNotifications(force: force),
      dataProvider.loadSchedule(
        startDate: DateTime(
            DateTime.now().year, DateTime.now().month, DateTime.now().day),
        endDate: DateTime(
                DateTime.now().year, DateTime.now().month, DateTime.now().day)
            .add(const Duration(days: 7)),
        force: force,
      ),
    ]);
    final nextTrip = dataProvider.nextTrip;
    final trackingId =
        nextTrip?['stopId']?.toString() ?? nextTrip?['routeId']?.toString();
    if (nextTrip?['hasActiveTrip'] == true &&
        trackingId != null &&
        trackingId.isNotEmpty) {
      await dataProvider.loadTracking(tripOrStopId: trackingId, force: force);
    }
    if (mounted) setState(() => _initialized = true);
  }

  EmployeeDataProvider? _watchDataProvider(BuildContext context) {
    try {
      return context.watch<EmployeeDataProvider>();
    } catch (_) {
      return null;
    }
  }

  EmployeeAuthProvider? _watchAuthProvider(BuildContext context) {
    try {
      return context.watch<EmployeeAuthProvider>();
    } catch (_) {
      return null;
    }
  }

  EmployeeFeatureProvider? _watchFeatureProvider(BuildContext context) {
    try {
      return context.watch<EmployeeFeatureProvider>();
    } catch (_) {
      return null;
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final dataProvider = _watchDataProvider(context);
    final authProvider = _watchAuthProvider(context);
    final features = _watchFeatureProvider(context);

    final isLoading = !_initialized && (dataProvider?.loadingNextTrip ?? false);
    if (isLoading) {
      return const EmployeeLoadingScaffold(
        skeletonLayout: SkeletonLayout.home,
      );
    }

    final profile = dataProvider?.profile;
    final authUser = authProvider?.currentUser;
    final name = _firstNonEmpty([
      profile?['fullName']?.toString(),
      authUser?.fullName,
      'Commuter',
    ]);
    final unreadCount = dataProvider?.unreadNotificationsCount ?? 0;
    final nextTrip = dataProvider?.nextTrip;
    final hasActiveTrip = nextTrip?['hasActiveTrip'] == true;

    final today = DateTime.now();
    final startOfToday = DateTime(today.year, today.month, today.day);
    final scheduleList =
        dataProvider?.scheduleItems ?? const <Map<String, dynamic>>[];
    final todayNoShowTrip = scheduleList.cast<Map<String, dynamic>?>().firstWhere(
      (trip) {
        if (trip == null) return false;
        final date = DateTime.tryParse(trip['date']?.toString() ?? '');
        if (date == null) return false;
        final isToday = date.year == today.year &&
            date.month == today.month &&
            date.day == today.day;
        final status = (trip['status'] ?? '').toString().toUpperCase();
        return isToday && status == 'NO_SHOW';
      },
      orElse: () => null,
    );
    final autoCancelledReturnTrip =
        scheduleList.cast<Map<String, dynamic>?>().firstWhere(
      (trip) {
        if (trip == null) return false;
        final date = DateTime.tryParse(trip['date']?.toString() ?? '');
        if (date == null || date.isBefore(startOfToday)) return false;
        final status = (trip['status'] ?? '').toString().toUpperCase();
        final reason =
            (trip['cancellationReason'] ?? '').toString().toUpperCase();
        return status == 'CANCELLED' &&
            reason == 'AUTO_CANCELLED_LOGIN_NO_SHOW';
      },
      orElse: () => null,
    );
    final upcomingTrips = scheduleList.where((trip) {
      final date = DateTime.tryParse(trip['date']?.toString() ?? '');
      final status = (trip['status'] ?? '').toString().toUpperCase();
      return date != null &&
          !date.isBefore(startOfToday) &&
          status != 'CANCELLED' &&
          status != 'COMPLETED';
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

    return Scaffold(
      backgroundColor:
          p.isDark ? AppColors.bgDark : AppColors.employeeBackground,
      body: Column(
        children: [
          Container(
            color: AppColors.employeeHeader,
            child: SafeArea(
              bottom: false,
              child: EmployeeHomeHeader(
                name: name,
                greeting: widget.greeting,
                unreadCount: unreadCount,
                noShowCount: features?.noShowCount ?? 0,
                noShowLimit: features?.noShowLimit,
                onNoShows: () => context.push(AppRoutes.myNoShows),
                onNotifications: () =>
                    context.push(AppRoutes.notificationsCenter),
                onSos: () => context.push(AppRoutes.safetySos),
              ),
            ),
          ),
          Expanded(
            child: SafeArea(
              top: false,
              child: RefreshIndicator(
                onRefresh: () => _loadLiveData(force: true),
                child: ListView(
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding: const EdgeInsets.fromLTRB(
                    AppSpacing.pageHorizontal,
                    AppSpacing.lg,
                    AppSpacing.pageHorizontal,
                    AppSpacing.xxl,
                  ),
                  children: [
                    if (dataProvider?.nextTripError != null && nextTrip == null)
                      _HomeErrorCard(
                        message: dataProvider!.nextTripError!,
                        onRetry: () => _loadLiveData(force: true),
                      )
                    else if (features?.transportationBlocked ?? false)
                      AppCard(
                        padding: AppSpacing.paddingXl,
                        child: Column(
                          children: [
                            const Icon(
                              Icons.block_rounded,
                              size: 40,
                              color: AppColors.error,
                            ),
                            const SizedBox(height: AppSpacing.md),
                            Text(
                              'Transportation Access Blocked',
                              textAlign: TextAlign.center,
                              style: AppTypography.h4(
                                color: AppColors.error,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(height: AppSpacing.sm),
                            Text(
                              'Future trips are restricted. General app access remains active.',
                              textAlign: TextAlign.center,
                              style: AppTypography.small(
                                color: p.textSecondary,
                              ),
                            ),
                            const SizedBox(height: AppSpacing.lg),
                            EmployeePrimaryButton(
                              label: 'View My No-Shows',
                              icon: Icons.event_busy_rounded,
                              onPressed: () =>
                                  context.push(AppRoutes.myNoShows),
                            ),
                          ],
                        ),
                      )
                    else ...[
                      if (todayNoShowTrip != null ||
                          autoCancelledReturnTrip != null) ...[
                        _TodayTripAlertCard(
                          noShowTrip: todayNoShowTrip,
                          autoCancelledReturnTrip: autoCancelledReturnTrip,
                          onViewNoShows: () =>
                              context.push(AppRoutes.myNoShows),
                        ),
                        const SizedBox(height: AppSpacing.md),
                      ],
                      if (hasActiveTrip)
                        _ActiveTripContent(
                          trip: nextTrip!,
                        )
                      else
                        _NoActiveTripCard(
                          message: nextTrip?['message']?.toString() ??
                              'No active trip right now.',
                        ),
                    ],
                    const SizedBox(height: AppSpacing.xl),
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            'Upcoming trips',
                            style: AppTypography.h4(
                              color: p.textPrimary,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        TextButton(
                          onPressed: () =>
                              context.push(AppRoutes.upcomingTrips),
                          child: Text(
                            'View all',
                            style: AppTypography.caption(
                              color: p.accent,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ],
                    ),
                    if (upcomingTrips.isEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: AppSpacing.sm),
                        child: Text(
                          'No scheduled trips found.',
                          style: AppTypography.caption(
                            color: p.textSecondary,
                          ),
                        ),
                      )
                    else
                      for (final trip in upcomingTrips.take(2)) ...[
                        Padding(
                          padding: const EdgeInsets.only(
                            top: AppSpacing.sm,
                            bottom: AppSpacing.sm,
                          ),
                          child: Text(
                            _tripDateLabel(trip['date']?.toString()),
                            style: AppTypography.caption(
                              color: p.textSecondary,
                            ),
                          ),
                        ),
                        UpcomingTripCard(
                          trip: trip,
                          onTap: () {
                            final isDrop = [
                              'LOGOUT',
                              'DROP',
                            ].contains(
                              (trip['direction'] ?? '')
                                  .toString()
                                  .toUpperCase(),
                            );
                            context.push(
                              isDrop
                                  ? AppRoutes.shiftDetailsOvernight
                                  : AppRoutes.shiftDetailsLogin,
                              extra: trip,
                            );
                          },
                        ),
                      ],
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
      bottomNavigationBar: const EmployeeBottomNavBar(currentIndex: 0),
    );
  }

  static String _tripDateLabel(String? value) {
    final date = DateTime.tryParse(value ?? '');
    if (date == null) return '';
    final today = DateTime.now();
    final startOfToday = DateTime(today.year, today.month, today.day);
    if (date.year == startOfToday.year &&
        date.month == startOfToday.month &&
        date.day == startOfToday.day) {
      return 'Today · ${formatScheduleDayLabel(date)}';
    }
    return formatScheduleDayLabel(date);
  }

  static String _firstNonEmpty(List<String?> candidates) {
    for (final c in candidates) {
      if (c != null && c.trim().isNotEmpty) return c.trim();
    }
    return '';
  }
}

class _ActiveTripContent extends StatelessWidget {
  final Map<String, dynamic> trip;

  const _ActiveTripContent({required this.trip});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    EmployeeDataProvider? dataProvider;
    try {
      dataProvider = context.watch<EmployeeDataProvider>();
    } catch (_) {}
    final mapMarkers = liveTripMapMarkers({
      'nextTrip': trip,
      'tracking': dataProvider?.activeTracking ?? const <String, dynamic>{},
    });
    final tracking = dataProvider?.activeTracking;
    final trackingEtaMinutes = tracking?['estimatedArrivalMinutes'];
    final distanceMeters = tracking?['distanceToPickupMeters'];
    final mapEta = trackingEtaMinutes is num
        ? 'ETA ${trackingEtaMinutes.round()} min${distanceMeters is num ? ' · ${(distanceMeters / 1000).toStringAsFixed(1)} km' : ''}'
        : null;
    final direction = (trip['direction'] ?? '').toString().toUpperCase();
    final isDrop = direction == 'LOGOUT' || direction == 'DROP';
    final tripType = isDrop ? 'Logout' : 'Login';
    final pickupLocation = trip['pickupLocation'] is Map
        ? Map<String, dynamic>.from(trip['pickupLocation'] as Map)
        : null;
    final officeDestination = trip['officeDestination'] is Map
        ? Map<String, dynamic>.from(trip['officeDestination'] as Map)
        : null;
    final pickupAddress = pickupLocation?['addressText']?.toString() ?? '';
    final officeAddress = officeDestination?['name']?.toString() ??
        officeDestination?['addressText']?.toString() ??
        '';
    final time = EmployeeDataProvider.formatDisplayTime(
      trip['shiftTime']?.toString(),
    );
    final eta = EmployeeDataProvider.formatDisplayTime(
      trip['plannedEta']?.toString(),
    );
    final etaMinutes = trip['etaMinutes'] ?? trackingEtaMinutes;
    final stopStatus = (trip['stopStatus'] ?? tracking?['stopStatus'] ?? '')
        .toString()
        .toUpperCase();
    final isArrived = stopStatus == 'ARRIVED';
    final isBoarded = stopStatus == 'BOARDED';
    final rawDwell = tracking?['dwellRemainingSeconds'] ??
        trip['dwellRemainingSeconds'] ??
        (isArrived ? 300 : null);
    final heading = isBoarded
        ? 'Boarded — En route'
        : isArrived
            ? 'Cab arrived at pickup'
            : etaMinutes is num
                ? 'Cab arriving in ${etaMinutes.round()} min'
                : (stopStatus == 'APPROACHING'
                    ? 'Cab is approaching'
                    : isDrop
                        ? 'Logout trip'
                        : 'Login trip');
    final otp = (trip['boardingOtp'] ?? tracking?['boardingOtp'])?.toString() ?? '';
    final driverSource = trip['driver'] ?? tracking?['driver'];
    final driver =
        driverSource is Map ? Map<String, dynamic>.from(driverSource) : null;
    final vehicleSource = trip['vehicle'] ?? tracking?['vehicle'];
    final vehicle = vehicleSource is Map
        ? Map<String, dynamic>.from(vehicleSource)
        : null;
    final driverPhone =
        driver?['phoneNumber']?.toString() ?? driver?['phone']?.toString();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        AppCard(
          padding: EdgeInsets.zero,
          borderColor: AppColors.employeeBorder,
          borderRadius: AppRadius.borderXxl,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: AppSpacing.paddingLg,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      tripType,
                      style: AppTypography.caption(
                        color: p.textPrimary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    Text(
                      heading,
                      style: AppTypography.h2(
                        color: AppColors.employeeHeader,
                        fontSize: 22,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    Text(
                      [
                        if (time.isNotEmpty) 'Pickup $time',
                        if (eta.isNotEmpty) 'At the office by $eta',
                      ].join(' · '),
                      style: AppTypography.caption(color: p.textSecondary),
                    ),
                  ],
                ),
              ),
              _RoutePreviewMap(
                pickupLabel: pickupAddress,
                officeLabel: officeAddress,
                markers: mapMarkers,
                etaLabel: mapEta,
                onExpand: () => context.push(AppRoutes.tripLiveMapFull),
              ),
              Padding(
                padding: AppSpacing.paddingLg,
                child: Column(
                  children: [
                    if (pickupAddress.isNotEmpty)
                      _RoutePointRow(
                        icon: Icons.trip_origin_rounded,
                        color: AppColors.employeeHeader,
                        label: isDrop ? 'Office' : 'Pickup',
                        address: pickupAddress,
                      ),
                    if (pickupAddress.isNotEmpty && officeAddress.isNotEmpty)
                      const SizedBox(height: AppSpacing.sm),
                    if (officeAddress.isNotEmpty)
                      _RoutePointRow(
                        icon: Icons.location_on_rounded,
                        color: AppColors.brandOrange,
                        label: isDrop ? 'Drop' : 'Office',
                        address: officeAddress,
                      ),
                    if (isArrived && rawDwell is num && rawDwell > 0) ...[
                      const SizedBox(height: AppSpacing.md),
                      _LiveWaitCountdownBanner(
                        initialSeconds: rawDwell.toInt(),
                      ),
                    ],
                    if (otp.isNotEmpty && !isBoarded) ...[
                      const SizedBox(height: AppSpacing.md),
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.symmetric(
                          horizontal: AppSpacing.md,
                          vertical: AppSpacing.sm + 2,
                        ),
                        decoration: BoxDecoration(
                          color: AppColors.employeeTint,
                          borderRadius: AppRadius.borderMd,
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: Text(
                                'Tell your driver before boarding',
                                style: AppTypography.caption(
                                  color: p.textPrimary,
                                ),
                              ),
                            ),
                            Text(
                              'PIN $otp',
                              style: AppTypography.h4(
                                color: AppColors.employeeHeader,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.md),
        _DriverContactCard(
          name: driver?['name']?.toString() ??
              driver?['fullName']?.toString() ??
              'Driver not assigned',
          rating: driver?['rating'],
          vehicleModel: vehicle?['model']?.toString() ??
              vehicle?['vehicleType']?.toString() ??
              '',
          vehicleNumber: vehicle?['registrationNumber']?.toString() ??
              vehicle?['plateNumber']?.toString() ??
              '',
          onCall: driver == null
              ? null
              : () => launchDriverCall(context, driverPhone),
          onMessage: driver == null
              ? null
              : () => launchDriverMessage(context, driverPhone),
        ),
      ],
    );
  }
}

class _LiveWaitCountdownBanner extends StatefulWidget {
  final int initialSeconds;

  const _LiveWaitCountdownBanner({required this.initialSeconds});

  @override
  State<_LiveWaitCountdownBanner> createState() =>
      _LiveWaitCountdownBannerState();
}

class _LiveWaitCountdownBannerState extends State<_LiveWaitCountdownBanner> {
  late int _remainingSeconds;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _remainingSeconds = widget.initialSeconds.clamp(0, 300);
    if (!isFlutterTestEnv && _remainingSeconds > 0) {
      _timer = Timer.periodic(const Duration(seconds: 1), (_) {
        if (!mounted || _remainingSeconds <= 0) {
          _timer?.cancel();
          return;
        }
        setState(() => _remainingSeconds--);
      });
    }
  }

  @override
  void didUpdateWidget(covariant _LiveWaitCountdownBanner oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.initialSeconds != widget.initialSeconds) {
      _remainingSeconds = widget.initialSeconds.clamp(0, 300);
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final mins = (_remainingSeconds ~/ 60).toString().padLeft(2, '0');
    final secs = (_remainingSeconds % 60).toString().padLeft(2, '0');
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: AppSpacing.sm,
      ),
      decoration: BoxDecoration(
        color: AppColors.warningContainer,
        borderRadius: AppRadius.borderMd,
      ),
      child: Row(
        children: [
          const Icon(Icons.timer_rounded, size: 16, color: AppColors.warningText),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Text(
              _remainingSeconds > 0
                  ? '5-min waiting timer: $mins:$secs remaining'
                  : '5-min waiting window elapsed',
              style: AppTypography.caption(
                color: AppColors.warningText,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _RoutePreviewMap extends StatelessWidget {
  final String pickupLabel;
  final String officeLabel;
  final List<EmployeeMapMarkerSpec> markers;
  final String? etaLabel;
  final VoidCallback onExpand;

  const _RoutePreviewMap({
    required this.pickupLabel,
    required this.officeLabel,
    required this.markers,
    required this.etaLabel,
    required this.onExpand,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return SizedBox(
      height: 170,
      child: Stack(
        fit: StackFit.expand,
        children: [
          EmployeeMapCanvas(
            height: 170,
            markers: markers,
            interactive: false,
            etaLabel: etaLabel,
            borderRadius: 0,
          ),
          Positioned(
            left: AppSpacing.md,
            top: AppSpacing.md,
            child: Container(
              padding: const EdgeInsets.symmetric(
                horizontal: AppSpacing.sm,
                vertical: AppSpacing.xs,
              ),
              decoration: BoxDecoration(
                color: p.surface,
                borderRadius: AppRadius.borderPill,
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Icon(Icons.circle, size: 8, color: AppColors.success),
                  const SizedBox(width: AppSpacing.xs),
                  Text(
                    'Route overview',
                    style: AppTypography.micro(
                      color: p.textPrimary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
            ),
          ),
          Positioned(
            right: AppSpacing.md,
            top: AppSpacing.md,
            child: Material(
              color: p.surface,
              shape: const CircleBorder(),
              child: IconButton(
                tooltip: 'Open live tracking',
                onPressed: onExpand,
                icon: Icon(Icons.open_in_full_rounded, color: p.textPrimary),
                visualDensity: VisualDensity.compact,
              ),
            ),
          ),
          Positioned(
            left: AppSpacing.md,
            bottom: AppSpacing.md,
            child: _MapLabel(
              icon: Icons.trip_origin_rounded,
              label: pickupLabel.isEmpty ? 'Pickup' : pickupLabel,
              color: p.accent,
            ),
          ),
          Positioned(
            right: AppSpacing.md,
            bottom: AppSpacing.md,
            child: _MapLabel(
              icon: Icons.location_on_rounded,
              label: officeLabel.isEmpty ? 'Office' : officeLabel,
              color: AppColors.brandOrange,
            ),
          ),
        ],
      ),
    );
  }
}

class _MapLabel extends StatelessWidget {
  final IconData icon;
  final String label;
  final Color color;

  const _MapLabel({
    required this.icon,
    required this.label,
    required this.color,
  });

  @override
  Widget build(BuildContext context) {
    return ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 150),
      child: Container(
        padding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.sm,
          vertical: AppSpacing.xs,
        ),
        decoration: BoxDecoration(
          color: EmployeePalette.of(context).surface,
          borderRadius: AppRadius.borderPill,
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 14, color: color),
            const SizedBox(width: AppSpacing.xs),
            Flexible(
              child: Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: AppTypography.micro(
                  color: EmployeePalette.of(context).textPrimary,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _DriverContactCard extends StatelessWidget {
  final String name;
  final Object? rating;
  final String vehicleModel;
  final String vehicleNumber;
  final VoidCallback? onCall;
  final VoidCallback? onMessage;

  const _DriverContactCard({
    required this.name,
    required this.rating,
    required this.vehicleModel,
    required this.vehicleNumber,
    required this.onCall,
    required this.onMessage,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return AppCard(
      borderColor: AppColors.employeeBorder,
      borderRadius: AppRadius.borderXxl,
      child: Column(
        children: [
          Row(
            children: [
              const CircleAvatar(
                radius: 24,
                backgroundColor: AppColors.employeeTint,
                child: Icon(
                  Icons.person_rounded,
                  color: AppColors.employeeHeader,
                ),
              ),
              const SizedBox(width: AppSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Flexible(
                          child: Text(
                            name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: AppTypography.bodyMedium(
                              color: p.textPrimary,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        if (rating is num) ...[
                          const SizedBox(width: AppSpacing.xs),
                          const Icon(Icons.star_rounded,
                              size: 16, color: AppColors.starAmber),
                          Text(
                            (rating as num).toStringAsFixed(1),
                            style: AppTypography.caption(color: p.textPrimary),
                          ),
                        ],
                      ],
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    FittedBox(
                      fit: BoxFit.scaleDown,
                      alignment: Alignment.centerLeft,
                      child: Text(
                        [vehicleModel, vehicleNumber]
                            .where((value) => value.isNotEmpty)
                            .join(' · '),
                        style: AppTypography.caption(color: p.textSecondary),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.md),
          Row(
            children: [
              Expanded(
                child: _DriverActionButton(
                  label: 'Call',
                  icon: Icons.call_rounded,
                  filled: true,
                  onPressed: onCall,
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: _DriverActionButton(
                  label: 'Message',
                  icon: Icons.chat_rounded,
                  onPressed: onMessage,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _DriverActionButton extends StatelessWidget {
  final String label;
  final IconData icon;
  final bool filled;
  final VoidCallback? onPressed;

  const _DriverActionButton({
    required this.label,
    required this.icon,
    required this.onPressed,
    this.filled = false,
  });

  @override
  Widget build(BuildContext context) {
    final shape = RoundedRectangleBorder(
      borderRadius: AppRadius.borderMd,
      side: const BorderSide(color: AppColors.employeeHeader),
    );
    return SizedBox(
      height: 42,
      child: filled
          ? ElevatedButton.icon(
              onPressed: onPressed,
              icon: Icon(icon, size: 16),
              label: Text(label),
              style: ElevatedButton.styleFrom(
                foregroundColor: Colors.white,
                backgroundColor: AppColors.employeeHeader,
                elevation: 0,
                shape: shape,
              ),
            )
          : OutlinedButton.icon(
              onPressed: onPressed,
              icon: Icon(icon, size: 16),
              label: Text(label),
              style: OutlinedButton.styleFrom(
                foregroundColor: AppColors.employeeHeader,
                side: const BorderSide(color: AppColors.employeeHeader),
                shape: shape,
              ),
            ),
    );
  }
}

class _RoutePointRow extends StatelessWidget {
  final IconData icon;
  final Color color;
  final String label;
  final String address;

  const _RoutePointRow({
    required this.icon,
    required this.color,
    required this.label,
    required this.address,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icon, size: 16, color: color),
        const SizedBox(width: AppSpacing.sm),
        Expanded(
          child: Text(
            '$label: $address',
            style: AppTypography.small(
              color: p.textPrimary,
              fontWeight: FontWeight.w500,
            ),
          ),
        ),
      ],
    );
  }
}

class _NoActiveTripCard extends StatelessWidget {
  final String message;

  const _NoActiveTripCard({required this.message});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return AppCard(
      padding: AppSpacing.paddingXl,
      child: Column(
        children: [
          const EmptyScheduleIllustration(),
          const SizedBox(height: AppSpacing.xl),
          Text(
            'No Upcoming Trips',
            textAlign: TextAlign.center,
            style: AppTypography.h2(color: p.textPrimary),
          ),
          const SizedBox(height: AppSpacing.sm),
          Text(
            message,
            textAlign: TextAlign.center,
            style: AppTypography.body(color: p.textSecondary),
          ),
          const SizedBox(height: AppSpacing.xl),
          EmployeeSecondaryButton(
            label: 'View Schedule',
            icon: Icons.calendar_month_outlined,
            onPressed: () => context.push(AppRoutes.upcomingTrips),
          ),
        ],
      ),
    );
  }
}

class _TodayTripAlertCard extends StatelessWidget {
  final Map<String, dynamic>? noShowTrip;
  final Map<String, dynamic>? autoCancelledReturnTrip;
  final VoidCallback onViewNoShows;

  const _TodayTripAlertCard({
    required this.noShowTrip,
    required this.autoCancelledReturnTrip,
    required this.onViewNoShows,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final isNoShow = noShowTrip != null;
    final hasAutoCancelledReturn = autoCancelledReturnTrip != null;
    final reason = noShowTrip?['noShowReason']?.toString() ??
        noShowTrip?['reason']?.toString() ??
        noShowTrip?['notes']?.toString() ??
        '';
    final returnShiftTime =
        autoCancelledReturnTrip?['shiftTime']?.toString() ?? '';

    final title = hasAutoCancelledReturn && !isNoShow
        ? 'Return Trip Automatically Cancelled'
        : isNoShow && hasAutoCancelledReturn
            ? 'No-Show Recorded & Return Trip Cancelled'
            : 'Marked as No-Show Today';

    final details = <String>[
      if (isNoShow)
        reason.isNotEmpty
            ? 'Reason: $reason'
            : 'Driver waited 5 minutes at your pickup stop before marking No-Show.',
      if (hasAutoCancelledReturn)
        returnShiftTime.isNotEmpty
            ? 'Your paired $returnShiftTime return trip was automatically cancelled.'
            : 'Your paired return logout trip was automatically cancelled.',
    ].join('\n');

    return AppCard(
      padding: AppSpacing.paddingLg,
      borderColor: AppColors.error.withValues(alpha: 0.45),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(
                Icons.event_busy_rounded,
                color: AppColors.error,
                size: 20,
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Text(
                  title,
                  style: AppTypography.h4(
                    color: AppColors.error,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ],
          ),
          if (details.isNotEmpty) ...[
            const SizedBox(height: AppSpacing.xs),
            Text(
              details,
              style: AppTypography.small(color: p.textSecondary),
            ),
          ],
          if (isNoShow) ...[
            const SizedBox(height: AppSpacing.sm),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                onPressed: onViewNoShows,
                icon: const Icon(Icons.history_rounded, size: 16),
                label: const Text('View No-Show History'),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _HomeErrorCard extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;

  const _HomeErrorCard({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return AppCard(
      padding: AppSpacing.paddingXl,
      child: Column(
        children: [
          Icon(Icons.cloud_off_rounded, size: 40, color: p.textMuted),
          const SizedBox(height: AppSpacing.md),
          Text(
            'Unable to load upcoming trip',
            style: AppTypography.h4(color: p.textPrimary),
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(
            message,
            textAlign: TextAlign.center,
            style: AppTypography.small(color: p.textSecondary),
          ),
          const SizedBox(height: AppSpacing.lg),
          EmployeePrimaryButton(
            label: 'Retry',
            icon: Icons.refresh_rounded,
            onPressed: onRetry,
          ),
        ],
      ),
    );
  }
}
