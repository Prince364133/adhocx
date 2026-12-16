import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import '../../../routes/app_routes.dart';
import 'package:adhocx_employee/features/schedule/widgets/schedule_widgets.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/shared/components/trip/live_wait_countdown.dart';
import 'package:adhocx_employee/shared/components/trip/trip_widgets.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

String _firstText(List<Object?> values) {
  for (final value in values) {
    if (value is Map) {
      for (final key in [
        'addressText',
        'name',
        'formattedAddress',
        'fullAddress',
      ]) {
        final text = value[key]?.toString().trim() ?? '';
        if (text.isNotEmpty) return text;
      }
    } else {
      final text = value?.toString().trim() ?? '';
      if (text.isNotEmpty) return text;
    }
  }
  return '';
}

/// Shared body of the Login / Overnight shift details screens backed by live schedule data.
class ShiftDetailsView extends StatefulWidget {
  final String sectionKey;
  final Widget badge;
  final Color accent;
  final bool preferLogout;

  const ShiftDetailsView({
    super.key,
    required this.sectionKey,
    required this.badge,
    required this.accent,
    this.preferLogout = false,
  });

  @override
  State<ShiftDetailsView> createState() => _ShiftDetailsViewState();
}

class _ShiftDetailsViewState extends State<ShiftDetailsView> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      try {
        final data = context.read<EmployeeDataProvider>();
        data.loadSchedule();
        data.loadProfile();
      } catch (_) {}
    });
  }

  Map<String, dynamic>? _resolveRouteExtra(BuildContext context) {
    try {
      final extra = GoRouterState.of(context).extra;
      if (extra is Map) return Map<String, dynamic>.from(extra);
    } catch (_) {}
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    EmployeeDataProvider? dataProvider;
    try {
      dataProvider = context.watch<EmployeeDataProvider>();
    } catch (_) {}

    final extraItem = _resolveRouteExtra(context);
    final scheduleItems = dataProvider?.scheduleItems ?? const [];
    Map<String, dynamic>? scheduleMatch;
    if (extraItem != null) {
      for (final item in scheduleItems) {
        final sameStop = extraItem['stopId'] != null &&
            item['stopId']?.toString() == extraItem['stopId'].toString();
        final sameRequest = extraItem['requestId'] != null &&
            item['requestId']?.toString() == extraItem['requestId'].toString();
        if (sameStop || sameRequest) {
          scheduleMatch = item;
          break;
        }
      }
    }
    final matchedItem = extraItem != null
        ? {...?scheduleMatch, ...extraItem}
        : scheduleItems.isNotEmpty
            ? scheduleItems.firstWhere(
                (item) {
                  final direction =
                      (item['direction'] ?? '').toString().toUpperCase();
                  return widget.preferLogout
                      ? direction == 'LOGOUT' || direction == 'DROP'
                      : direction == 'LOGIN' || direction == 'PICKUP';
                },
                orElse: () => scheduleItems.first,
              )
            : null;
    final stopId = matchedItem?['stopId']?.toString();
    final hasStopId = stopId != null && stopId.isNotEmpty;
    final canCancel = hasStopId && matchedItem?['canCancel'] != false;
    final cancelCutoffHours = matchedItem?['cutoffHours'] is num
        ? (matchedItem?['cutoffHours'] as num).round()
        : 12;

    final profile = dataProvider?.profile;
    final pickupLocation = matchedItem?['pickupLocation'] is Map
        ? matchedItem!['pickupLocation'] as Map
        : null;
    final officeDestination = matchedItem?['officeDestination'] is Map
        ? matchedItem!['officeDestination'] as Map
        : null;
    final defaultPickupLocation = profile?['defaultPickupLocation'] is Map
        ? profile!['defaultPickupLocation'] as Map
        : null;
    final profileOffice =
        profile?['office'] is Map ? profile!['office'] as Map : null;
    final dateValue = matchedItem?['date'] ?? matchedItem?['shiftDate'];
    final dateStr = dateValue != null
        ? EmployeeDataProvider.formatDisplayDate(dateValue.toString())
        : '';
    final shiftTimeStr = EmployeeDataProvider.formatDisplayTime(
      matchedItem?['shiftTime']?.toString() ??
          matchedItem?['pickupTime']?.toString() ??
          matchedItem?['plannedEta']?.toString(),
    );
    final pickupTimeStr = EmployeeDataProvider.formatDisplayTime(
      matchedItem?['pickupTime']?.toString() ??
          matchedItem?['plannedEta']?.toString() ??
          matchedItem?['shiftTime']?.toString(),
    );
    final officeArrivalStr = EmployeeDataProvider.formatDisplayTime(
      matchedItem?['officeArrivalTime']?.toString() ??
          matchedItem?['arrivalTime']?.toString() ??
          matchedItem?['dropTime']?.toString(),
    );
    final pickupLoc = _firstText([
      matchedItem?['pickupAddress'],
      pickupLocation?['addressText'],
      pickupLocation?['formattedAddress'],
      defaultPickupLocation?['addressText'],
    ]);
    final officeName = _firstText([
      matchedItem?['officeName'],
      matchedItem?['officeAddress'],
      officeDestination?['name'],
      officeDestination?['addressText'],
      profileOffice?['name'],
      profileOffice?['addressText'],
    ]);
    final dropLoc = _firstText([
      matchedItem?['officeAddress'],
      officeDestination?['name'],
      officeDestination?['addressText'],
      profileOffice?['name'],
      profileOffice?['addressText'],
    ]);
    final hasTransportDetails = pickupLoc.isNotEmpty ||
        pickupTimeStr.isNotEmpty ||
        dropLoc.isNotEmpty ||
        officeArrivalStr.isNotEmpty;
    final direction =
        (matchedItem?['direction'] ?? '').toString().toUpperCase();
    final isLogout = direction == 'LOGOUT' ||
        direction == 'DROP' ||
        (direction.isEmpty && widget.preferLogout);
    final shiftType = isLogout ? 'Logout shift' : 'Login shift';

    Widget infoRow(IconData icon, String text) => Row(
          children: [
            Icon(icon, size: 20, color: widget.accent),
            const SizedBox(width: AppSpacing.md + 2),
            Expanded(
              child: Text(
                text,
                style: AppTypography.bodyMedium(
                  color: p.textPrimary,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ],
        );

    Widget leg(Color color, String title, String place) => Row(
          children: [
            Icon(Icons.location_on, color: color, size: 22),
            const SizedBox(width: AppSpacing.md + 2),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: AppTypography.bodyMedium(
                      color: p.textPrimary,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  if (place.isNotEmpty)
                    Text(
                      place,
                      style: AppTypography.caption(color: p.textSecondary),
                    ),
                ],
              ),
            ),
          ],
        );

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeAppBar(title: 'Trip Details'),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.pageHorizontal,
            AppSpacing.sm,
            AppSpacing.pageHorizontal,
            AppSpacing.xxl,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: AppSpacing.md + 2),
              Center(child: widget.badge),
              if (ScheduleLegRow.resolveStatusBadge(
                (matchedItem?['status'] ?? matchedItem?['stopStatus'])
                    ?.toString(),
                matchedItem?['cancellationReason']?.toString(),
              )
                  case final statusBadge?) ...[
                const SizedBox(height: AppSpacing.sm),
                Center(
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: AppSpacing.md,
                      vertical: AppSpacing.xs,
                    ),
                    decoration: BoxDecoration(
                      color: statusBadge.background,
                      borderRadius: AppRadius.borderPill,
                    ),
                    child: Text(
                      statusBadge.label,
                      style: AppTypography.caption(
                        color: statusBadge.color,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ),
              ],
              const SizedBox(height: AppSpacing.xxl),
              if (matchedItem == null)
                AppCard(
                  child: dataProvider?.loadingSchedule == true
                      ? const Center(child: CircularProgressIndicator())
                      : Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              dataProvider?.scheduleError != null
                                  ? 'Unable to load trip details: ${dataProvider!.scheduleError}'
                                  : 'Trip details are unavailable for this shift.',
                              style: AppTypography.body(color: p.textSecondary),
                            ),
                            if (dataProvider?.scheduleError != null) ...[
                              const SizedBox(height: AppSpacing.md),
                              EmployeeSecondaryButton(
                                label: 'Retry',
                                onPressed: () =>
                                    dataProvider!.loadSchedule(force: true),
                              ),
                            ],
                          ],
                        ),
                )
              else ...[
                AppCard(
                  padding: AppSpacing.paddingXl,
                  child: Column(
                    children: [
                      if (dateStr.isNotEmpty)
                        infoRow(Icons.calendar_month_outlined, dateStr),
                      if (dateStr.isNotEmpty)
                        Divider(color: p.border, height: AppSpacing.xxl + 4),
                      infoRow(Icons.swap_horiz_rounded, shiftType),
                      Divider(color: p.border, height: AppSpacing.xxl + 4),
                      infoRow(
                        Icons.access_time_rounded,
                        shiftTimeStr.isNotEmpty
                            ? shiftTimeStr
                            : 'Shift time unavailable',
                      ),
                      if (officeName.isNotEmpty)
                        Divider(color: p.border, height: AppSpacing.xxl + 4),
                      if (officeName.isNotEmpty)
                        infoRow(Icons.apartment_rounded, officeName),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.xxl + 4),
                if (hasTransportDetails) ...[
                  const EmployeeSectionHeader(
                    title: 'Transport (Roster)',
                    padding: EdgeInsets.zero,
                  ),
                  const SizedBox(height: AppSpacing.md + 2),
                  AppCard(
                    padding: AppSpacing.paddingXl,
                    backgroundColor: p.surfaceElevated,
                    child: Column(
                      children: [
                        if (pickupLoc.isNotEmpty || pickupTimeStr.isNotEmpty)
                          leg(
                            AppColors.success,
                            pickupTimeStr.isNotEmpty
                                ? 'Pickup • $pickupTimeStr'
                                : 'Pickup',
                            pickupLoc,
                          ),
                        if ((pickupLoc.isNotEmpty ||
                                pickupTimeStr.isNotEmpty) &&
                            (dropLoc.isNotEmpty || officeArrivalStr.isNotEmpty))
                          Divider(color: p.border, height: AppSpacing.xxl + 4),
                        if (dropLoc.isNotEmpty || officeArrivalStr.isNotEmpty)
                          leg(
                            AppColors.warning,
                            officeArrivalStr.isNotEmpty
                                ? 'Drop • $officeArrivalStr'
                                : 'Drop',
                            dropLoc,
                          ),
                      ],
                    ),
                  ),
                ] else
                  Text(
                    'Pickup and drop-off details are not available.',
                    style: AppTypography.body(color: p.textSecondary),
                  ),
                if (dataProvider != null) ...[
                  const SizedBox(height: AppSpacing.xxl),
                  _TripOperationalDetails(
                    key: ValueKey(
                      '${matchedItem['routeId']}:${matchedItem['stopId']}',
                    ),
                    trip: matchedItem,
                    dataProvider: dataProvider,
                  ),
                ],
              ],
              if (hasStopId) ...[
                const SizedBox(height: AppSpacing.xxl),
                Center(
                  child: SizedBox(
                    width: 180,
                    child: EmployeeDangerButton(
                      label: 'Cancel trip',
                      onPressed: canCancel
                          ? () => context.push(
                                AppRoutes.cancelTrip,
                                extra: matchedItem,
                              )
                          : null,
                    ),
                  ),
                ),
                if (!canCancel)
                  Padding(
                    padding: const EdgeInsets.only(top: AppSpacing.sm),
                    child: Text(
                      'Cancellation is available only while the trip is pending and at least $cancelCutoffHours hours before pickup.',
                      textAlign: TextAlign.center,
                      style: AppTypography.caption(color: p.textSecondary),
                    ),
                  ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _TripOperationalData {
  const _TripOperationalData({
    this.route,
    this.tracking,
  });

  final Map<String, dynamic>? route;
  final Map<String, dynamic>? tracking;
}

class _TripOperationalDetails extends StatefulWidget {
  const _TripOperationalDetails({
    super.key,
    required this.trip,
    required this.dataProvider,
  });

  final Map<String, dynamic> trip;
  final EmployeeDataProvider dataProvider;

  @override
  State<_TripOperationalDetails> createState() =>
      _TripOperationalDetailsState();
}

class _TripOperationalDetailsState extends State<_TripOperationalDetails> {
  late Future<_TripOperationalData> _detailsFuture;

  String? get _routeId => widget.trip['routeId']?.toString();
  String? get _stopId => widget.trip['stopId']?.toString();

  bool get _isLiveTrip {
    final stopStatus =
        (widget.trip['stopStatus'] ?? widget.trip['status'] ?? '')
            .toString()
            .toUpperCase();
    final routeStatus =
        (widget.trip['routeStatus'] ?? '').toString().toUpperCase();
    return const {'ARRIVED', 'BOARDED', 'IN_PROGRESS'}.contains(stopStatus) ||
        routeStatus == 'IN_TRANSIT';
  }

  String get _statusKey =>
      '${widget.trip['status']}:${widget.trip['stopStatus']}:${widget.trip['routeStatus']}';

  @override
  void initState() {
    super.initState();
    _detailsFuture = _loadDetails();
  }

  @override
  void didUpdateWidget(covariant _TripOperationalDetails oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.trip['routeId']?.toString() != _routeId ||
        oldWidget.trip['stopId']?.toString() != _stopId ||
        '${oldWidget.trip['status']}:${oldWidget.trip['stopStatus']}:${oldWidget.trip['routeStatus']}' !=
            _statusKey) {
      _detailsFuture = _loadDetails();
    }
  }

  Future<_TripOperationalData> _loadDetails() async {
    final routeId = _routeId;
    final stopId = _stopId;
    final routeFuture = routeId == null || routeId.isEmpty
        ? Future<Map<String, dynamic>?>.value(null)
        : widget.dataProvider.loadRouteDetails(routeId);
    final trackingFuture = _isLiveTrip && stopId != null && stopId.isNotEmpty
        ? widget.dataProvider.loadTracking(
            tripOrStopId: stopId,
            force: true,
          )
        : Future<Map<String, dynamic>?>.value(null);
    final results = await Future.wait([routeFuture, trackingFuture]);
    return _TripOperationalData(
      route: results[0],
      tracking: results[1],
    );
  }

  void _retry() {
    setState(() => _detailsFuture = _loadDetails());
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return FutureBuilder<_TripOperationalData>(
      future: _detailsFuture,
      builder: (context, snapshot) {
        if (snapshot.connectionState == ConnectionState.waiting) {
          return const Padding(
            padding: EdgeInsets.symmetric(vertical: AppSpacing.lg),
            child: Center(child: CircularProgressIndicator()),
          );
        }
        if (snapshot.hasError) {
          return AppCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Unable to load driver and route details.',
                  style: AppTypography.body(color: p.textSecondary),
                ),
                const SizedBox(height: AppSpacing.sm),
                EmployeeSecondaryButton(
                  label: 'Retry',
                  onPressed: _retry,
                ),
              ],
            ),
          );
        }

        final details = snapshot.data ?? const _TripOperationalData();
        final route = details.route;
        final tracking = details.tracking;
        final rawStops = route?['stops'] ?? widget.trip['routeStops'];
        final stops = rawStops is List
            ? rawStops.whereType<Map>().map((stop) {
                return Map<String, dynamic>.from(stop);
              }).toList()
            : <Map<String, dynamic>>[];
        stops.sort((a, b) {
          final aSequence = int.tryParse(a['stopSequence']?.toString() ?? '');
          final bSequence = int.tryParse(b['stopSequence']?.toString() ?? '');
          return (aSequence ?? 0).compareTo(bSequence ?? 0);
        });

        final driverSource =
            tracking?['driver'] ?? route?['driver'] ?? widget.trip['driver'];
        final driver = driverSource is Map
            ? Map<String, dynamic>.from(driverSource)
            : null;
        final vehicleSource =
            tracking?['vehicle'] ?? route?['vehicle'] ?? widget.trip['vehicle'];
        final vehicle = vehicleSource is Map
            ? Map<String, dynamic>.from(vehicleSource)
            : null;
        final driverName =
            (driver?['fullName'] ?? driver?['name'])?.toString().trim() ?? '';
        final driverPhone =
            driver?['phoneNumber']?.toString() ?? driver?['phone']?.toString();
        final driverPhoto = firstDriverPhotoUrl([
          tracking?['driver'],
          route?['driver'],
          widget.trip['driver'],
        ]);
        final registration =
            (vehicle?['registrationNumber'] ?? vehicle?['plateNumber'])
                    ?.toString()
                    .trim() ??
                '';
        final model =
            (vehicle?['model'] ?? vehicle?['make'])?.toString().trim() ?? '';
        final vehicleType = (vehicle?['vehicleType'] ?? vehicle?['category'])
                ?.toString()
                .trim() ??
            '';
        final vehicleColor = vehicle?['color']?.toString().trim() ?? '';

        final stopStatus =
            (tracking?['stopStatus'] ?? widget.trip['stopStatus'] ?? '')
                .toString()
                .toUpperCase();
        final routeStatus =
            (tracking?['routeStatus'] ?? widget.trip['routeStatus'] ?? '')
                .toString()
                .toUpperCase();
        final driverArrived =
            tracking?['isDriverArrived'] == true || stopStatus == 'ARRIVED';
        final dwellSeconds = tracking?['dwellRemainingSeconds'] ??
            widget.trip['dwellRemainingSeconds'];
        final etaMinutes =
            tracking?['estimatedArrivalMinutes'] ?? widget.trip['etaMinutes'];
        final tripStatus = stopStatus.isNotEmpty ? stopStatus : routeStatus;

        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (_isLiveTrip) ...[
              const EmployeeSectionHeader(
                title: 'Live Trip',
                padding: EdgeInsets.zero,
              ),
              const SizedBox(height: AppSpacing.md),
              AppCard(
                padding: AppSpacing.paddingXl,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Trip status${tripStatus.isNotEmpty ? ': $tripStatus' : ''}',
                      style: AppTypography.bodyMedium(
                        color: p.textPrimary,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    Text(
                      driverArrived
                          ? 'Driver arrival confirmed'
                          : 'Driver has not arrived at your pickup',
                      style: AppTypography.body(color: p.textSecondary),
                    ),
                    if (etaMinutes is num && !driverArrived) ...[
                      const SizedBox(height: AppSpacing.sm),
                      Text(
                        'Estimated arrival: ${etaMinutes.round()} min',
                        style: AppTypography.body(color: p.textSecondary),
                      ),
                    ],
                    if (driverArrived && dwellSeconds is num) ...[
                      const SizedBox(height: AppSpacing.md),
                      LiveWaitCountdown(
                        initialSeconds: dwellSeconds.round(),
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(height: AppSpacing.xl),
            ],
            const EmployeeSectionHeader(
              title: 'Next Pickup Details',
              padding: EdgeInsets.zero,
            ),
            const SizedBox(height: AppSpacing.md),
            AppCard(
              padding: AppSpacing.paddingXl,
              child: stops.isEmpty
                  ? Text(
                      'Route stop sequence is not available yet.',
                      style: AppTypography.body(color: p.textSecondary),
                    )
                  : TripTimeline(
                      entries: [
                        for (var index = 0; index < stops.length; index++)
                          () {
                            final stop = stops[index];
                            final current = stop['isCurrentUser'] == true ||
                                stop['isCurrentUserStop'] == true ||
                                stop['stopId']?.toString() == _stopId ||
                                stop['id']?.toString() == _stopId;
                            final stopType = (stop['stopType'] ?? '')
                                .toString()
                                .toUpperCase();
                            final isDrop = stopType == 'DROP' ||
                                stopType == 'DROPOFF' ||
                                stopType == 'OFFICE';
                            final sequence = stop['stopSequence']?.toString() ??
                                '${index + 1}';
                            final eta = EmployeeDataProvider.formatDisplayTime(
                              stop['plannedEta']?.toString(),
                            );
                            final address =
                                stop['addressText']?.toString().trim() ?? '';
                            return TripTimelineEntry(
                              dotColor: current
                                  ? AppColors.primary
                                  : isDrop
                                      ? AppColors.brandOrange
                                      : AppColors.success,
                              dotChild: current
                                  ? const Icon(Icons.person,
                                      size: 12, color: Colors.white)
                                  : isDrop
                                      ? const Icon(Icons.business_rounded,
                                          size: 12, color: Colors.white)
                                      : Text(
                                          sequence,
                                          style: AppTypography.micro(
                                            color: Colors.white,
                                            fontSize: 10,
                                            fontWeight: FontWeight.w700,
                                          ),
                                        ),
                              title: current
                                  ? 'Your pickup · Stop $sequence'
                                  : isDrop
                                      ? 'Drop-off'
                                      : 'Pickup · Stop $sequence',
                              emphasise: current,
                              subtitle: [
                                if (eta.isNotEmpty) eta,
                                if (address.isNotEmpty) address,
                              ].join(' • '),
                            );
                          }(),
                      ],
                    ),
            ),
            const SizedBox(height: AppSpacing.xl),
            const EmployeeSectionHeader(
              title: 'Driver & Vehicle',
              padding: EdgeInsets.zero,
            ),
            const SizedBox(height: AppSpacing.md),
            if (driver == null || driverName.isEmpty)
              AppCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      route == null && _routeId?.isNotEmpty == true
                          ? 'Driver details are unavailable right now.'
                          : 'Driver not assigned yet',
                      style: AppTypography.body(color: p.textSecondary),
                    ),
                    if (route == null && _routeId?.isNotEmpty == true) ...[
                      const SizedBox(height: AppSpacing.sm),
                      EmployeeSecondaryButton(
                        label: 'Retry',
                        onPressed: _retry,
                      ),
                    ],
                  ],
                ),
              )
            else ...[
              TripDriverRow(
                name: driverName,
                rating: null,
                vehicleNumber: registration.isNotEmpty ? registration : null,
                phone: driverPhone,
                photoUrl: driverPhoto,
                onTap: () => showDriverDetailsDialog(
                  context,
                  name: driverName,
                  photoUrl: driverPhoto,
                  phone: driverPhone,
                  vehicleModel: model,
                  vehicleNumber: registration,
                  vehicleType: vehicleType,
                  vehicleColor: vehicleColor,
                ),
              ),
              if (driverPhoto?.trim().isNotEmpty != true)
                Padding(
                  padding: const EdgeInsets.only(top: AppSpacing.xs),
                  child: Text(
                    'Driver photo not available',
                    style: AppTypography.caption(color: p.textSecondary),
                  ),
                ),
              if (vehicle != null) ...[
                const SizedBox(height: AppSpacing.sm),
                TripVehicleCard(
                  model: model,
                  plate: registration,
                  details: [
                    if (vehicleColor.isNotEmpty) vehicleColor,
                    if (vehicleType.isNotEmpty) vehicleType,
                    if (vehicleColor.isEmpty) 'Colour not provided',
                  ].join(' • '),
                ),
              ],
            ],
          ],
        );
      },
    );
  }
}
