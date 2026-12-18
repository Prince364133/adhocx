import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/shared/components/map/employee_map_canvas.dart';
import 'package:adhocx_employee/shared/components/trip/trip_widgets.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

/// Trip Progress (On Trip) backed by live tracking + nextTrip APIs.
class TripProgressOnTripScreen extends StatelessWidget {
  const TripProgressOnTripScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return TripDataBuilder(
      load: () => loadLiveTripSnapshot(context),
      refreshInterval: const Duration(seconds: 15),
      builder: (context, snapshot) {
        final p = EmployeePalette.of(context);
        final next =
            (snapshot['nextTrip'] as Map<String, dynamic>?) ?? const {};
        final tracking =
            (snapshot['tracking'] as Map<String, dynamic>?) ?? const {};
        final etaMins = tracking['estimatedArrivalMinutes'];
        final distMeters = tracking['distanceToPickupMeters'];
        final officeDest = next['officeDestination'] as Map?;
        final destName = officeDest?['name']?.toString() ?? '';

        final eta = etaMins != null ? '$etaMins min' : 'Updating';
        final distance = distMeters is num
            ? '${(distMeters / 1000).toStringAsFixed(1)} km'
            : 'Tracking live';

        return Scaffold(
          backgroundColor: p.background,
          appBar: const EmployeeAppBar(title: 'Trip in Progress'),
          body: SafeArea(
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(
                horizontal: AppSpacing.pageHorizontal,
                vertical: AppSpacing.lg,
              ),
              child: Column(
                children: [
                  GestureDetector(
                    onTap: () => context.push(AppRoutes.tripLiveMapFull),
                    child: EmployeeMapCanvas(
                      height: 240,
                      markers: liveTripMapMarkers(snapshot),
                      etaLabel: 'ETA $eta',
                      interactive: false,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.xl),
                  AppCard(
                    width: double.infinity,
                    padding: AppSpacing.paddingXl,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          destName.isNotEmpty
                              ? 'En Route to $destName'
                              : 'Trip in progress',
                          style: AppTypography.h3(
                            color: p.textPrimary,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        const SizedBox(height: AppSpacing.xs),
                        Text(
                          'ETA $eta • $distance',
                          style: AppTypography.bodyMedium(
                            color: p.accent,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: AppSpacing.xxl),
                        const EmployeeStepTracker(
                          currentStep: 2,
                          labels: ['Pickup', 'Boarded', 'In Progress', 'Drop'],
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}
