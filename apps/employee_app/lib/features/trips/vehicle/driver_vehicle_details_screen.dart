import 'package:flutter/material.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/shared/components/trip/trip_widgets.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

class DriverVehicleDetailsScreen extends StatelessWidget {
  const DriverVehicleDetailsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return TripDataBuilder(
      load: () => loadLiveTripSnapshot(context),
      builder: (context, snapshot) {
        final p = EmployeePalette.of(context);
        final next =
            (snapshot['nextTrip'] as Map<String, dynamic>?) ?? const {};
        final tracking =
            (snapshot['tracking'] as Map<String, dynamic>?) ?? const {};
        final driver = (tracking['driver'] ?? next['driver']) as Map?;
        final vehicle = (tracking['vehicle'] ?? next['vehicle']) as Map?;

        final driverName = driver?['fullName']?.toString() ??
            driver?['name']?.toString() ??
            'Not yet assigned';
        final driverPhone =
            driver?['phoneNumber']?.toString() ?? driver?['phone']?.toString();
        final rating = driver?['rating']?.toString();
        final model = vehicle?['model']?.toString() ??
            vehicle?['vehicleType']?.toString() ??
            '';
        final plate = vehicle?['registrationNumber']?.toString() ??
            vehicle?['plateNumber']?.toString() ??
            '';
        final subtitleParts = [
          if (vehicle?['color'] != null &&
              vehicle!['color'].toString().isNotEmpty)
            vehicle['color'].toString(),
          if (vehicle?['category'] != null &&
              vehicle!['category'].toString().isNotEmpty)
            vehicle['category'].toString(),
          if (vehicle?['vehicleType'] != null &&
              vehicle!['vehicleType'].toString().isNotEmpty)
            vehicle['vehicleType'].toString(),
        ];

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
                children: [
                  Text(
                    'Driver & Vehicle',
                    style: AppTypography.h2(color: p.textPrimary),
                  ),
                  const SizedBox(height: AppSpacing.xxl),
                  EmployeeEntrance(
                    child: TripDriverRow(
                      name: driverName,
                      rating: rating,
                      phone: driverPhone,
                      avatarRadius: 30,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.xl),
                  EmployeeEntrance(
                    delay: const Duration(milliseconds: 100),
                    child: AppCard(
                      width: double.infinity,
                      padding: AppSpacing.paddingXl,
                      backgroundColor: p.surfaceElevated,
                      child: Column(
                        children: [
                          Container(
                            width: 120,
                            height: 70,
                            decoration: BoxDecoration(
                              color: p.surface,
                              borderRadius: AppRadius.borderXxl,
                              border: Border.all(color: p.border),
                            ),
                            child: Icon(
                              Icons.directions_car_filled_rounded,
                              color: p.accent,
                              size: 48,
                            ),
                          ),
                          const SizedBox(height: AppSpacing.md + 2),
                          if (model.isNotEmpty)
                            Text(
                              model,
                              style: AppTypography.h4(
                                color: p.textPrimary,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          if (plate.isNotEmpty) ...[
                            const SizedBox(height: AppSpacing.xs),
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: AppSpacing.md,
                                vertical: AppSpacing.xs,
                              ),
                              decoration: BoxDecoration(
                                color: p.surface,
                                borderRadius: AppRadius.borderMd,
                                border: Border.all(color: p.border),
                              ),
                              child: Text(
                                plate,
                                style: AppTypography.bodyMedium(
                                  color: p.accent,
                                  fontWeight: FontWeight.w800,
                                ).copyWith(letterSpacing: 1.0),
                              ),
                            ),
                          ],
                          if (subtitleParts.isNotEmpty) ...[
                            const SizedBox(height: AppSpacing.sm),
                            Text(
                              subtitleParts.join(' • '),
                              style: AppTypography.small(
                                color: p.textSecondary,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                          ],
                        ],
                      ),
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
