import 'dart:async';

import 'package:flutter/material.dart';
import 'package:adhocx_employee/features/driver/profiles/contact_driver_actions.dart';
import 'package:provider/provider.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/shared/components/map/employee_map_canvas.dart';
import 'package:adhocx_employee/shared/maps/map_env.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

/// Safely resolves [EmployeeDataProvider] when available in the widget tree.
EmployeeDataProvider? maybeEmployeeData(BuildContext context) {
  try {
    return context.read<EmployeeDataProvider>();
  } catch (_) {
    return null;
  }
}

/// Loads live active/next trip plus live tracking (if an active trip exists).
Future<Map<String, dynamic>> loadLiveTripSnapshot(
  BuildContext context, {
  bool force = false,
}) async {
  final data = maybeEmployeeData(context);
  if (data == null) return const {};
  final nextTrip =
      await data.loadNextTrip(force: force) ?? const <String, dynamic>{};
  Map<String, dynamic>? tracking;
  if (nextTrip['hasActiveTrip'] == true) {
    final id =
        nextTrip['stopId']?.toString() ?? nextTrip['routeId']?.toString();
    if (id != null && id.isNotEmpty) {
      tracking = await data.loadTracking(tripOrStopId: id, force: force);
    }
  }
  return {
    'nextTrip': nextTrip,
    if (tracking != null) 'tracking': tracking,
  };
}

/// Loads the most recent completed trip from history, falling back to active trip.
Future<Map<String, dynamic>> loadLiveLatestTrip(BuildContext context) async {
  final data = maybeEmployeeData(context);
  if (data == null) return const {};
  final history = await data.loadTripsHistory(limit: 10);
  for (final trip in history) {
    final statuses = [trip['routeStatus'], trip['status'], trip['stopStatus']]
        .map((value) => value?.toString().toUpperCase())
        .toSet();
    if (statuses.contains('COMPLETED')) return trip;
  }
  final nextTrip = await data.loadNextTrip();
  if (nextTrip != null && nextTrip['hasActiveTrip'] == true) {
    return nextTrip;
  }
  return const {};
}

/// Builds real map markers from a [loadLiveTripSnapshot] result.
///
/// Uses only coordinates actually returned by the APIs:
/// - pickup: `nextTrip.pickupLocation {latitude, longitude}`
/// - driver: `tracking.driverLocation {latitude, longitude}`
///
/// The drop/office destination is not part of the next-trip or tracking
/// payloads, so no drop marker is invented. Points with missing or invalid
/// coordinates are skipped.
List<EmployeeMapMarkerSpec> liveTripMapMarkers(
  Map<String, dynamic> snapshot,
) {
  final next = (snapshot['nextTrip'] as Map<String, dynamic>?) ?? const {};
  final tracking = (snapshot['tracking'] as Map<String, dynamic>?) ?? const {};

  bool valid(num? lat, num? lng) =>
      lat != null &&
      lng != null &&
      lat.isFinite &&
      lng.isFinite &&
      lat.abs() <= 90 &&
      lng.abs() <= 180 &&
      !(lat == 0 && lng == 0);

  final markers = <EmployeeMapMarkerSpec>[];

  final pickup = next['pickupLocation'];
  if (pickup is Map) {
    final lat = pickup['latitude'];
    final lng = pickup['longitude'];
    if (valid(lat is num ? lat : null, lng is num ? lng : null)) {
      markers.add(
        EmployeeMapMarkerSpec(
          id: 'pickup',
          latitude: (lat as num).toDouble(),
          longitude: (lng as num).toDouble(),
          title: 'Pickup',
          snippet: pickup['addressText']?.toString(),
          kind: EmployeeMapMarkerKind.pickup,
        ),
      );
    }
  }

  final driverLocation = tracking['driverLocation'];
  if (driverLocation is Map) {
    final lat = driverLocation['latitude'];
    final lng = driverLocation['longitude'];
    if (valid(lat is num ? lat : null, lng is num ? lng : null)) {
      markers.add(
        EmployeeMapMarkerSpec(
          id: 'driver',
          latitude: (lat as num).toDouble(),
          longitude: (lng as num).toDouble(),
          title: 'Driver',
          kind: EmployeeMapMarkerKind.driver,
        ),
      );
    }
  }

  return markers;
}

/// Loads live trip data once and shows the shared loading screen meanwhile.
/// When [refreshInterval] is set (live tracking screens), the snapshot is
/// reloaded on that cadence so map markers and ETA reflect new telemetry.
/// Disabled under `flutter test` where periodic timers cannot settle.
class TripDataBuilder extends StatefulWidget {
  final Future<Map<String, dynamic>?> Function() load;
  final Widget Function(BuildContext context, Map<String, dynamic> data)
      builder;
  final Duration? refreshInterval;

  const TripDataBuilder({
    super.key,
    required this.load,
    required this.builder,
    this.refreshInterval,
  });

  @override
  State<TripDataBuilder> createState() => _TripDataBuilderState();
}

class _TripDataBuilderState extends State<TripDataBuilder> {
  late Future<Map<String, dynamic>?> _future;
  Timer? _refreshTimer;
  EmployeeDataProvider? _dataProvider;
  Map<String, dynamic>? _lastNextTrip;
  Map<String, dynamic>? _lastTracking;

  @override
  void initState() {
    super.initState();
    _future = widget.load();
    final interval = widget.refreshInterval;
    if (interval != null && !isFlutterTestEnv) {
      _refreshTimer = Timer.periodic(interval, (_) => _reload());
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final provider = maybeEmployeeData(context);
    if (!identical(provider, _dataProvider)) {
      _dataProvider?.removeListener(_onProviderChanged);
      _dataProvider = provider;
      _lastNextTrip = provider?.nextTrip;
      _lastTracking = provider?.activeTracking;
      _dataProvider?.addListener(_onProviderChanged);
    }
  }

  void _onProviderChanged() {
    final provider = _dataProvider;
    if (!mounted || provider == null) return;
    if (!identical(provider.nextTrip, _lastNextTrip) ||
        !identical(provider.activeTracking, _lastTracking)) {
      _lastNextTrip = provider.nextTrip;
      _lastTracking = provider.activeTracking;
      _reload();
    }
  }

  void _reload() {
    if (!mounted) return;
    setState(() => _future = widget.load());
  }

  @override
  void dispose() {
    _dataProvider?.removeListener(_onProviderChanged);
    _refreshTimer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<Map<String, dynamic>?>(
      future: _future,
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          final nextTrip = _dataProvider?.nextTrip;
          if (nextTrip != null) {
            return widget.builder(context, {
              'nextTrip': nextTrip,
              if (_dataProvider?.activeTracking != null)
                'tracking': _dataProvider!.activeTracking!,
            });
          }
          return const EmployeeLoadingScaffold(
            skeletonLayout: SkeletonLayout.trip,
          );
        }
        if (snapshot.hasError) {
          final p = EmployeePalette.of(context);
          return Scaffold(
            backgroundColor: p.background,
            appBar: const EmployeeAppBar(),
            body: Center(
              child: Padding(
                padding: const EdgeInsets.all(AppSpacing.xl),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.cloud_off_rounded, size: 40, color: p.textMuted),
                    const SizedBox(height: AppSpacing.md),
                    Text(
                      'Unable to load trip information',
                      textAlign: TextAlign.center,
                      style: AppTypography.h4(color: p.textPrimary),
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    EmployeePrimaryButton(
                      label: 'Retry',
                      icon: Icons.refresh_rounded,
                      onPressed: _reload,
                    ),
                  ],
                ),
              ),
            ),
          );
        }
        return widget.builder(context, snapshot.data ?? const {});
      },
    );
  }
}

/// Page shell for every trip stage screen (Planning → Completed):
/// app bar, centred h2 title, status badge, then [children] in a scrolling
/// column. Driver tokens; light/dark aware.
class TripStageScaffold extends StatelessWidget {
  final String title;
  final String statusLabel;
  final BadgeVariant statusVariant;
  final List<Widget> children;

  /// Align children to the start (lists, timelines) instead of the centre.
  final bool alignStart;

  const TripStageScaffold({
    super.key,
    required this.title,
    required this.statusLabel,
    required this.statusVariant,
    required this.children,
    this.alignStart = false,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeAppBar(),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.pageHorizontal,
            AppSpacing.sm,
            AppSpacing.pageHorizontal,
            AppSpacing.xxl,
          ),
          child: Column(
            crossAxisAlignment: alignStart
                ? CrossAxisAlignment.stretch
                : CrossAxisAlignment.center,
            children: [
              Text(
                title,
                textAlign: TextAlign.center,
                style: AppTypography.h2(color: p.textPrimary),
              ),
              const SizedBox(height: AppSpacing.md),
              Center(
                child: EmployeeStatusBadge(
                  label: statusLabel,
                  variant: statusVariant,
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.md + 2,
                    vertical: AppSpacing.xs + 2,
                  ),
                ),
              ),
              const SizedBox(height: AppSpacing.xl),
              ...children,
            ],
          ),
        ),
      ),
    );
  }
}

/// Centred headline + supporting line ("Your cab has arrived!").
class TripHeadline extends StatelessWidget {
  final String title;
  final String? subtitle;

  const TripHeadline({super.key, required this.title, this.subtitle});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Column(
      children: [
        Text(
          title,
          textAlign: TextAlign.center,
          style: AppTypography.h2(color: p.textPrimary, overflow: null),
        ),
        if (subtitle != null) ...[
          const SizedBox(height: AppSpacing.xs + 2),
          Text(
            subtitle!,
            textAlign: TextAlign.center,
            style: AppTypography.body(color: p.textSecondary),
          ),
        ],
      ],
    );
  }
}

String? firstDriverPhotoUrl(Iterable<Object?> driverSources) {
  for (final source in driverSources) {
    if (source is! Map) continue;
    final value =
        (source['photoUrl'] ?? source['profilePhotoUrl'])?.toString().trim();
    if (value != null && value.isNotEmpty) return value;
  }
  return null;
}

class DriverPhotoAvatar extends StatelessWidget {
  final String? photoUrl;
  final double radius;

  const DriverPhotoAvatar({
    super.key,
    required this.photoUrl,
    this.radius = 24,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final url = photoUrl?.trim();
    final fallback = Icon(
      Icons.person_rounded,
      color: p.accent,
      size: radius * 1.15,
    );

    return CircleAvatar(
      radius: radius,
      backgroundColor: p.accentTint,
      child: url == null || url.isEmpty
          ? fallback
          : ClipOval(
              child: Image.network(
                url,
                width: radius * 2,
                height: radius * 2,
                fit: BoxFit.cover,
                errorBuilder: (_, __, ___) => fallback,
              ),
            ),
    );
  }
}

Future<void> showDriverDetailsDialog(
  BuildContext context, {
  required String name,
  String? photoUrl,
  String? phone,
  String? vehicleModel,
  String? vehicleNumber,
  String? vehicleType,
  String? vehicleColor,
}) {
  final vehicleDetails = <(String, String)>[
    if (vehicleModel?.trim().isNotEmpty == true)
      ('Vehicle', vehicleModel!.trim()),
    if (vehicleNumber?.trim().isNotEmpty == true)
      ('Registration', vehicleNumber!.trim()),
    if (vehicleType?.trim().isNotEmpty == true) ('Type', vehicleType!.trim()),
    if (vehicleColor?.trim().isNotEmpty == true)
      ('Colour', vehicleColor!.trim()),
  ];

  return showDialog<void>(
    context: context,
    builder: (dialogContext) {
      final p = EmployeePalette.of(dialogContext);
      return AlertDialog(
        title: const Text('Driver details'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              DriverPhotoAvatar(photoUrl: photoUrl, radius: 40),
              const SizedBox(height: AppSpacing.sm),
              Text(
                name,
                textAlign: TextAlign.center,
                style: AppTypography.h4(
                  color: p.textPrimary,
                  fontWeight: FontWeight.w700,
                ),
              ),
              if (photoUrl?.trim().isNotEmpty != true) ...[
                const SizedBox(height: AppSpacing.xs),
                Text(
                  'Profile photo not available',
                  style: AppTypography.caption(color: p.textSecondary),
                ),
              ],
              for (final detail in vehicleDetails) ...[
                const SizedBox(height: AppSpacing.sm),
                Row(
                  children: [
                    Text(
                      '${detail.$1}: ',
                      style: AppTypography.caption(
                        color: p.textSecondary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    Expanded(
                      child: Text(
                        detail.$2,
                        style: AppTypography.caption(color: p.textPrimary),
                      ),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
        actions: [
          if (phone?.trim().isNotEmpty == true)
            TextButton.icon(
              onPressed: () {
                Navigator.of(dialogContext).pop();
                unawaited(launchDriverCall(context, phone));
              },
              icon: const Icon(Icons.call_rounded),
              label: const Text('Call driver'),
            ),
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: const Text('Close'),
          ),
        ],
      );
    },
  );
}

/// Compact driver row: avatar, name, rating, optional plate, and a call action.
class TripDriverRow extends StatelessWidget {
  final String name;
  final String? rating;
  final String? vehicleNumber;
  final String? phone;
  final String? photoUrl;
  final double avatarRadius;
  final VoidCallback? onTap;

  const TripDriverRow({
    super.key,
    required this.name,
    required this.rating,
    this.vehicleNumber,
    this.phone,
    this.photoUrl,
    this.avatarRadius = 24,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);

    return AppCard(
      width: double.infinity,
      onTap: onTap,
      child: Row(
        children: [
          DriverPhotoAvatar(
            photoUrl: photoUrl,
            radius: avatarRadius,
          ),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  name,
                  maxLines: 1,
                  style: AppTypography.h4(
                    color: p.textPrimary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                if ((rating?.isNotEmpty ?? false) ||
                    (vehicleNumber?.isNotEmpty ?? false)) ...[
                  const SizedBox(height: 2),
                  Row(
                    children: [
                      if (rating?.isNotEmpty ?? false) ...[
                        const Icon(
                          Icons.star_rounded,
                          color: AppColors.starAmber,
                          size: 16,
                        ),
                        const SizedBox(width: AppSpacing.xs),
                        Flexible(
                          child: Text(
                            rating!,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: AppTypography.caption(
                              color: p.textSecondary,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ],
                      if ((rating?.isNotEmpty ?? false) &&
                          (vehicleNumber?.isNotEmpty ?? false))
                        const SizedBox(width: AppSpacing.md),
                      if (vehicleNumber?.isNotEmpty ?? false)
                        Flexible(
                          child: Text(
                            vehicleNumber!,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: AppTypography.caption(
                              color: p.accent,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                    ],
                  ),
                ],
              ],
            ),
          ),
          if (phone?.trim().isNotEmpty == true)
            EmployeeIconButton(
              icon: Icons.phone,
              tooltip: 'Call driver',
              backgroundColor: p.accentTint,
              iconColor: p.accent,
              onPressed: () => launchDriverCall(context, phone),
            ),
          if (onTap != null)
            Icon(Icons.chevron_right_rounded, color: p.textSecondary),
        ],
      ),
    );
  }
}

/// Vehicle summary card: car icon tile, model, plate, colour • capacity.
class TripVehicleCard extends StatelessWidget {
  final String model;
  final String plate;
  final String details;

  const TripVehicleCard({
    super.key,
    required this.model,
    required this.plate,
    required this.details,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);

    return AppCard(
      width: double.infinity,
      backgroundColor: p.surfaceElevated,
      child: Row(
        children: [
          Container(
            width: 56,
            height: 48,
            decoration: BoxDecoration(
              color: p.surface,
              borderRadius: AppRadius.borderLg,
              border: Border.all(color: p.border),
            ),
            child: Icon(
              Icons.directions_car_filled_rounded,
              color: p.accent,
              size: 30,
            ),
          ),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (model.isNotEmpty)
                  Text(
                    model,
                    style: AppTypography.h4(
                      color: p.textPrimary,
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                if (plate.isNotEmpty) ...[
                  if (model.isNotEmpty) const SizedBox(height: 2),
                  Text(
                    plate,
                    style: AppTypography.small(
                      color: p.accent,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ],
                if (details.isNotEmpty) ...[
                  if (model.isNotEmpty || plate.isNotEmpty)
                    const SizedBox(height: 2),
                  Text(
                    details,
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

/// One labelled value in a [TripInfoCard].
class TripInfoItem {
  final IconData icon;
  final String label;
  final String value;
  final Color? valueColor;

  const TripInfoItem({
    required this.icon,
    required this.label,
    required this.value,
    this.valueColor,
  });
}

/// Card of icon / label / value rows separated by dividers.
class TripInfoCard extends StatelessWidget {
  final List<TripInfoItem> items;

  const TripInfoCard({super.key, required this.items});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);

    return AppCard(
      width: double.infinity,
      padding: AppSpacing.paddingXl,
      child: Column(
        children: [
          for (var i = 0; i < items.length; i++) ...[
            if (i > 0) Divider(color: p.border, height: AppSpacing.xxl + 4),
            Row(
              children: [
                Icon(items[i].icon, size: 20, color: p.textMuted),
                const SizedBox(width: AppSpacing.md + 2),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        items[i].label,
                        style: AppTypography.micro(color: p.textMuted),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        items[i].value,
                        style: AppTypography.bodyMedium(
                          color: items[i].valueColor ?? p.textPrimary,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

/// Destination tile ("Drop at / To Office") with a tinted icon bubble.
class TripDestinationTile extends StatelessWidget {
  final String label;
  final String value;
  final IconData icon;

  const TripDestinationTile({
    super.key,
    required this.label,
    required this.value,
    this.icon = Icons.apartment_rounded,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);

    return Row(
      children: [
        Container(
          padding: const EdgeInsets.all(AppSpacing.sm + 2),
          decoration:
              BoxDecoration(color: p.accentTint, shape: BoxShape.circle),
          child: Icon(icon, color: p.accent, size: 22),
        ),
        const SizedBox(width: AppSpacing.md + 2),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                label,
                style: AppTypography.caption(
                  color: p.textMuted,
                  fontWeight: FontWeight.w500,
                ),
              ),
              Text(
                value,
                style: AppTypography.h4(
                  color: p.textPrimary,
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// One entry of a [TripTimeline].
class TripTimelineEntry {
  final Color dotColor;
  final Widget? dotChild;
  final String title;
  final bool emphasise;
  final Widget? titleTrailing;
  final String subtitle;

  const TripTimelineEntry({
    required this.dotColor,
    this.dotChild,
    required this.title,
    this.emphasise = false,
    this.titleTrailing,
    required this.subtitle,
  });
}

/// Vertical timeline (dots joined by a line) used for stop lists and logs.
/// Grows with its content — no fixed connector heights.
class TripTimeline extends StatelessWidget {
  final List<TripTimelineEntry> entries;
  final double dotSize;

  const TripTimeline({super.key, required this.entries, this.dotSize = 22});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);

    return Column(
      children: [
        for (var i = 0; i < entries.length; i++)
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Column(
                  children: [
                    Container(
                      width: dotSize,
                      height: dotSize,
                      decoration: BoxDecoration(
                        color: entries[i].dotColor,
                        shape: BoxShape.circle,
                      ),
                      alignment: Alignment.center,
                      child: entries[i].dotChild,
                    ),
                    if (i < entries.length - 1)
                      Expanded(
                          child: Container(width: 2, color: p.borderSubtle)),
                  ],
                ),
                const SizedBox(width: AppSpacing.md + 2),
                Expanded(
                  child: Padding(
                    padding: EdgeInsets.only(
                      bottom: i < entries.length - 1 ? AppSpacing.xl : 0,
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Wrap(
                          spacing: AppSpacing.sm,
                          runSpacing: AppSpacing.xs,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            Text(
                              entries[i].title,
                              style: AppTypography.bodyMedium(
                                color: entries[i].emphasise
                                    ? p.accent
                                    : p.textPrimary,
                                fontWeight: entries[i].emphasise
                                    ? FontWeight.w800
                                    : FontWeight.w700,
                              ),
                            ),
                            if (entries[i].titleTrailing != null)
                              entries[i].titleTrailing!,
                          ],
                        ),
                        const SizedBox(height: 2),
                        Text(
                          entries[i].subtitle,
                          style: AppTypography.caption(
                            color: p.textSecondary,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

/// Card with a title + muted description header ("Assignment Logs").
class TripSectionCard extends StatelessWidget {
  final String title;
  final String? description;
  final Widget child;

  const TripSectionCard({
    super.key,
    required this.title,
    this.description,
    required this.child,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return AppCard(
      width: double.infinity,
      padding: AppSpacing.paddingXl,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title,
            style: AppTypography.h4(
              color: p.textPrimary,
              fontSize: 15,
              fontWeight: FontWeight.w700,
            ),
          ),
          if (description != null) ...[
            const SizedBox(height: AppSpacing.xs + 2),
            Text(description!,
                style: AppTypography.caption(color: p.textMuted)),
          ],
          const SizedBox(height: AppSpacing.xxl),
          child,
        ],
      ),
    );
  }
}

/// Car icon tile + title + subtitle summary card (trip type / route).
class TripSummaryCard extends StatelessWidget {
  final String title;
  final String subtitle;
  final IconData icon;

  const TripSummaryCard({
    super.key,
    required this.title,
    required this.subtitle,
    this.icon = Icons.directions_car_rounded,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);

    return AppCard(
      width: double.infinity,
      child: Row(
        children: [
          Container(
            padding: const EdgeInsets.all(AppSpacing.sm + 2),
            decoration: BoxDecoration(
              color: p.accentTint,
              borderRadius: AppRadius.borderLg,
            ),
            child: Icon(icon, color: p.accent, size: 22),
          ),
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
                const SizedBox(height: 2),
                Text(subtitle,
                    style: AppTypography.caption(color: p.textSecondary)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Read-only boarding OTP shown as one box per digit.
class TripOtpDigits extends StatelessWidget {
  final String otp;

  const TripOtpDigits({super.key, required this.otp});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);

    return Semantics(
      label: 'Boarding code ${otp.split('').join(' ')}',
      excludeSemantics: true,
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          for (final digit in otp.split(''))
            Flexible(
              child: Container(
                margin: const EdgeInsets.symmetric(horizontal: AppSpacing.xs),
                constraints: const BoxConstraints(maxWidth: 40),
                height: 48,
                decoration: BoxDecoration(
                  color: p.surfaceElevated,
                  borderRadius: AppRadius.borderMd,
                  border: Border.all(color: p.accent.withAlpha(77), width: 1.2),
                ),
                alignment: Alignment.center,
                child: Text(
                  digit,
                  style: AppTypography.h2(
                    color: p.accent,
                    fontWeight: FontWeight.w800,
                    overflow: null,
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Icon + label on the left, bold value on the right.
class TripMetricRow extends StatelessWidget {
  final IconData icon;
  final String label;
  final String value;

  const TripMetricRow({
    super.key,
    required this.icon,
    required this.label,
    required this.value,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);

    return Row(
      children: [
        Icon(icon, size: 20, color: p.textSecondary),
        const SizedBox(width: AppSpacing.md),
        Expanded(
          child: Text(
            label,
            style: AppTypography.small(
              color: p.textSecondary,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
        const SizedBox(width: AppSpacing.sm),
        Flexible(
          child: Text(
            value,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            textAlign: TextAlign.end,
            style: AppTypography.bodyMedium(
              color: p.textPrimary,
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
      ],
    );
  }
}

/// Muted information note with a leading info icon.
class TripInfoNote extends StatelessWidget {
  final String text;

  const TripInfoNote({super.key, required this.text});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(AppSpacing.md + 2),
      decoration: BoxDecoration(
        color: p.surfaceElevated,
        borderRadius: AppRadius.borderLg,
        border: Border.all(color: p.border),
      ),
      child: Row(
        children: [
          Icon(Icons.info_outline_rounded, color: p.accent, size: 20),
          const SizedBox(width: AppSpacing.sm + 2),
          Expanded(
            child: Text(
              text,
              style: AppTypography.small(
                color: p.textSecondary,
                fontWeight: FontWeight.w500,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
