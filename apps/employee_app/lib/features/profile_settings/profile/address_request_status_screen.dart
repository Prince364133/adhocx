import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../../routes/app_routes.dart';
import '../../../shared/components/components.dart';
import '../../../state/employee_feature_provider.dart';
import '../../../theme/app_colors.dart';
import '../../../theme/app_radius.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../../../theme/employee_palette.dart';

class AddressRequestStatusScreen extends StatelessWidget {
  const AddressRequestStatusScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final features = context.watch<EmployeeFeatureProvider>();
    final pending = features.addressRequests
        .where((request) =>
            request['status']?.toString().toUpperCase() == 'PENDING')
        .toList();

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeAppBar(title: 'Address Update'),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(AppSpacing.pageHorizontal),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Registered address',
                style: AppTypography.h4(
                  color: p.textPrimary,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              FeatureSectionCard(
                borderColor: p.accent.withAlpha(80),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(Icons.home_rounded, color: p.accent),
                    const SizedBox(width: AppSpacing.md),
                    Expanded(
                      child: Text(
                        features.registeredAddress.fullAddress,
                        style: AppTypography.small(
                          color: p.textPrimary,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: AppSpacing.lg),
              EmployeePrimaryButton(
                label: 'Request Address Change',
                icon: Icons.edit_location_alt_rounded,
                onPressed: () => context.push(AppRoutes.addressUpdateForm),
              ),
              if (pending.isNotEmpty) ...[
                const SizedBox(height: AppSpacing.xxl),
                Text(
                  'Pending Approval',
                  style: AppTypography.h4(
                    color: p.textPrimary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(AppSpacing.md),
                  margin: const EdgeInsets.only(bottom: AppSpacing.md),
                  decoration: BoxDecoration(
                    color: AppColors.infoContainer,
                    borderRadius: AppRadius.borderLg,
                  ),
                  child: Text(
                    'Your request is awaiting a manager decision. Your registered address will only change if the request is approved.',
                    style: AppTypography.small(
                      color: AppColors.infoText,
                    ),
                  ),
                ),
                for (final request in pending) ...[
                  AddressRequestHistoryCard(request: request),
                  const SizedBox(height: AppSpacing.md),
                ],
              ],
              const SizedBox(height: AppSpacing.xxl),
              Text(
                'Address request history',
                style: AppTypography.h4(
                  color: p.textPrimary,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              if (features.addressRequestsSyncFailed)
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(AppSpacing.md),
                  margin: const EdgeInsets.only(bottom: AppSpacing.sm),
                  decoration: BoxDecoration(
                    color: AppColors.error.withAlpha(20),
                    borderRadius: AppRadius.borderLg,
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          'Could not refresh address requests. The list below may be out of date.',
                          style: AppTypography.small(color: AppColors.error),
                        ),
                      ),
                      TextButton(
                        onPressed: () => context
                            .read<EmployeeFeatureProvider>()
                            .refreshBackendState(),
                        child: const Text('Retry'),
                      ),
                    ],
                  ),
                ),
              if (features.addressRequests.isEmpty)
                const EmployeeEmptyState(
                  icon: Icons.location_on_outlined,
                  title: 'No address requests',
                  description:
                      'Your registered address has no submitted change requests.',
                )
              else
                for (final request
                    in features.addressRequests.reversed) ...[
                  AddressRequestHistoryCard(request: request),
                  const SizedBox(height: AppSpacing.sm),
                ],
            ],
          ),
        ),
      ),
    );
  }
}
