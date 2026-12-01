import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../shared/components/components.dart';
import '../../../shared/components/map/employee_map_canvas.dart';
import '../../../state/employee_feature_provider.dart';
import '../../../theme/app_colors.dart';
import '../../../theme/app_radius.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../../../theme/employee_palette.dart';

class PickupPointSelectionScreen extends StatelessWidget {
  const PickupPointSelectionScreen({super.key});

  Future<void> _confirm(
    BuildContext context,
    EmployeeFeatureProvider features,
  ) async {
    await features.confirmPickupPoint();
    if (!context.mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          features.confirmedPickupPointId == features.selectedPickupPointId
              ? 'Pickup point selection saved successfully.'
              : 'Pickup point saved.',
        ),
        backgroundColor: AppColors.success,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final features = context.watch<EmployeeFeatureProvider>();

    if (features.isLoading) {
      return const EmployeeLoadingScaffold(
        appBar: EmployeeAppBar(title: 'Select Pickup Point'),
        skeletonLayout: SkeletonLayout.map,
      );
    }

    final selected = features.selectedPickupPoint;
    final confirmed = features.confirmedPickupPoint;
    final points = features.nearbyPickupPoints;

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeAppBar(title: 'Select Pickup Point'),
      body: SafeArea(
        child: points.isEmpty
            ? Center(
                child: Padding(
                  padding: const EdgeInsets.all(AppSpacing.xl),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(
                        Icons.location_off_rounded,
                        size: 42,
                        color: p.textMuted,
                      ),
                      const SizedBox(height: AppSpacing.md),
                      Text(
                        features.pickupSyncFailed
                            ? 'Could not load pickup points'
                            : 'No nearby pickup points available',
                        textAlign: TextAlign.center,
                        style: AppTypography.h4(
                          color: p.textPrimary,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: AppSpacing.sm),
                      Text(
                        features.pickupSyncFailed
                            ? 'Check your connection and try again.'
                            : 'Try again later or use your registered pickup location.',
                        textAlign: TextAlign.center,
                        style: AppTypography.small(
                          color: p.textSecondary,
                        ),
                      ),
                      const SizedBox(height: AppSpacing.lg),
                      if (features.pickupSyncFailed)
                        EmployeePrimaryButton(
                          label: 'Retry',
                          onPressed: () => context
                              .read<EmployeeFeatureProvider>()
                              .refreshBackendState(),
                        )
                      else
                        EmployeeSecondaryButton(
                          label: 'Go Back',
                          onPressed: () => Navigator.of(context).maybePop(),
                        ),
                    ],
                  ),
                ),
              )
            : LayoutBuilder(
                builder: (context, constraints) {
                  final wide = constraints.maxWidth >= 760;
                  final map = EmployeeMapCanvas(
                    height: 220,
                    borderRadius: 16,
                    markers: [
                      for (final point in points)
                        if (point.latitude != null && point.longitude != null)
                          EmployeeMapMarkerSpec(
                            id: point.id,
                            latitude: point.latitude!,
                            longitude: point.longitude!,
                            title: point.name,
                            snippet:
                                '${point.landmark} • ${point.distance}',
                            selected: features.selectedPickupPointId ==
                                point.id,
                            kind: EmployeeMapMarkerKind.location,
                          ),
                    ],
                    selectedMarkerId: features.selectedPickupPointId,
                    onMarkerTap: features.selectPickupPoint,
                  );
                  final list = ListView.separated(
                    padding: const EdgeInsets.fromLTRB(
                      AppSpacing.pageHorizontal,
                      AppSpacing.md,
                      AppSpacing.pageHorizontal,
                      AppSpacing.xl,
                    ),
                    itemCount: points.length,
                    separatorBuilder: (_, __) =>
                        const SizedBox(height: AppSpacing.sm),
                    itemBuilder: (context, index) {
                      final point = points[index];
                      final isSelected =
                          features.selectedPickupPointId == point.id;
                      return FeatureSectionCard(
                        padding: EdgeInsets.zero,
                        borderColor: isSelected
                            ? AppColors.deepPurple
                            : p.border,
                        child: InkWell(
                          onTap: () => features.selectPickupPoint(point.id),
                          borderRadius: AppRadius.borderLg,
                          child: Padding(
                            padding: const EdgeInsets.all(AppSpacing.md),
                            child: Row(
                              crossAxisAlignment:
                                  CrossAxisAlignment.start,
                              children: [
                                Container(
                                  width: 42,
                                  height: 42,
                                  decoration: BoxDecoration(
                                    color: isSelected
                                        ? AppColors.lightLavender
                                        : p.surfaceElevated,
                                    shape: BoxShape.circle,
                                  ),
                                  child: Icon(
                                    Icons.location_on_rounded,
                                    color: isSelected
                                        ? AppColors.deepPurple
                                        : p.textSecondary,
                                  ),
                                ),
                                const SizedBox(width: AppSpacing.md),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        point.name,
                                        style:
                                            AppTypography.bodyMedium(
                                          color: p.textPrimary,
                                          fontWeight: FontWeight.w700,
                                        ),
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        point.description,
                                        style: AppTypography.caption(
                                          color: p.textSecondary,
                                        ),
                                      ),
                                      const SizedBox(height: AppSpacing.xs),
                                      Text(
                                        '${point.landmark} • ${point.distance}',
                                        style: AppTypography.caption(
                                          color: p.textMuted,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                const SizedBox(width: AppSpacing.sm),
                                Icon(
                                  isSelected
                                      ? Icons.check_circle_rounded
                                      : Icons.radio_button_unchecked,
                                  color: isSelected
                                      ? AppColors.brightPurple
                                      : p.textMuted,
                                ),
                              ],
                            ),
                          ),
                        ),
                      );
                    },
                  );

                  final content = wide
                      ? Row(
                          children: [
                            Expanded(
                              flex: 3,
                              child: Padding(
                                padding: const EdgeInsets.all(
                                  AppSpacing.pageHorizontal,
                                ),
                                child: map,
                              ),
                            ),
                            SizedBox(
                              width: 390,
                              child: list,
                            ),
                          ],
                        )
                      : Column(
                          children: [
                            Padding(
                              padding: const EdgeInsets.fromLTRB(
                                AppSpacing.pageHorizontal,
                                AppSpacing.md,
                                AppSpacing.pageHorizontal,
                                0,
                              ),
                              child: map,
                            ),
                            Expanded(child: list),
                          ],
                        );

                  return Column(
                    children: [
                      Expanded(child: content),
                      if (selected != null)
                        Container(
                          width: double.infinity,
                          padding: EdgeInsets.fromLTRB(
                            AppSpacing.pageHorizontal,
                            AppSpacing.md,
                            AppSpacing.pageHorizontal,
                            AppSpacing.md +
                                MediaQuery.of(context).padding.bottom,
                          ),
                          decoration: BoxDecoration(
                            color: p.surface,
                            border: Border(
                              top: BorderSide(color: p.border),
                            ),
                          ),
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment:
                                      CrossAxisAlignment.start,
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Text(
                                      selected.name,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style:
                                          AppTypography.bodyMedium(
                                        color: p.textPrimary,
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                    Text(
                                      '${selected.landmark} • ${selected.distance}',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: AppTypography.caption(
                                        color: p.textSecondary,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(width: AppSpacing.md),
                              SizedBox(
                                width: 150,
                                child: EmployeePrimaryButton(
                                  label: confirmed == selected
                                      ? 'Update Selection'
                                      : 'Confirm Selection',
                                  icon: Icons.check_rounded,
                                  onPressed: () =>
                                      _confirm(context, features),
                                ),
                              ),
                            ],
                          ),
                        ),
                    ],
                  );
                },
              ),
      ),
    );
  }
}

