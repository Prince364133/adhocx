import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import '../../../routes/app_routes.dart';
import 'package:adhocx_employee/features/schedule/widgets/schedule_widgets.dart';
import 'package:adhocx_employee/shared/components/components.dart';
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
          matchedItem?['shiftTime']?.toString() ??
          matchedItem?['plannedEta']?.toString(),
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
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Shift Details',
                textAlign: TextAlign.center,
                style: AppTypography.h2(color: p.textPrimary),
              ),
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
              ],
            ],
          ),
        ),
      ),
    );
  }
}
