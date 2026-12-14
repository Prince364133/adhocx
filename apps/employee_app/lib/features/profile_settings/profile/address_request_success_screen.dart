import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../../routes/app_routes.dart';
import '../../../shared/components/components.dart';
import '../../../theme/app_colors.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';

class AddressRequestSuccessScreen extends StatelessWidget {
  const AddressRequestSuccessScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.employeeBackground,
      appBar: const EmployeeBrandedAppBar(title: 'Address change request'),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(AppSpacing.pageHorizontal),
            child: FeatureSectionCard(
              padding: const EdgeInsets.all(AppSpacing.xl),
              borderColor: AppColors.employeeBorder,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 76,
                    height: 76,
                    decoration: const BoxDecoration(
                      color: AppColors.successContainer,
                      shape: BoxShape.circle,
                    ),
                    child: const Icon(
                      Icons.check_rounded,
                      color: AppColors.success,
                      size: 44,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.lg),
                  Text(
                    'Request submitted',
                    textAlign: TextAlign.center,
                    style: AppTypography.h3(
                      color: AppColors.textPrimaryLight,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  Text(
                    'Your address change request has been sent to your manager for review. Your current address will remain active until it is approved.',
                    textAlign: TextAlign.center,
                    style: AppTypography.bodyMedium(
                      color: AppColors.textSecondaryLight,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.xl),
                  EmployeePrimaryButton(
                    label: 'View request',
                    icon: Icons.visibility_outlined,
                    onPressed: () => context.go(AppRoutes.addressRequestStatus),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
