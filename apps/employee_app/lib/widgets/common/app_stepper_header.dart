import 'package:flutter/material.dart';
import 'package:adhocx_employee/shared/components/navigation/employee_app_bar.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_spacing.dart';

/// Reusable 4-step progress bar for onboarding wizards.
class AppStepperHeader extends StatelessWidget {
  final int currentStep; // 1, 2, 3, 4
  final int totalSteps;
  final VoidCallback? onBack;

  const AppStepperHeader({
    super.key,
    required this.currentStep,
    this.totalSteps = 4,
    this.onBack,
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Column(
      children: [
        Row(
          children: [
            if (onBack != null) ...[
              EmployeeBackButton(
                onPressed: onBack!,
                color: isDark
                    ? AppColors.textPrimaryDark
                    : AppColors.textPrimaryLight,
              ),
              const SizedBox(width: AppSpacing.md),
            ],
            Expanded(
              child: Row(
                children: List.generate(totalSteps, (index) {
                  final stepNum = index + 1;
                  final isCompleted = stepNum < currentStep;
                  final isActive = stepNum == currentStep;

                  return Expanded(
                    child: Row(
                      children: [
                        Container(
                          width: 28,
                          height: 28,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: isActive || isCompleted
                                ? (isDark
                                    ? AppColors.darkBrandAccent
                                    : AppColors.primary)
                                : (isDark
                                    ? AppColors.surfaceElevatedDark
                                    : AppColors.surfaceElevatedLight),
                            border: Border.all(
                              color: isActive || isCompleted
                                  ? (isDark
                                      ? AppColors.darkBrandAccent
                                      : AppColors.primary)
                                  : (isDark
                                      ? AppColors.borderDark
                                      : AppColors.borderLight),
                              width: 1.5,
                            ),
                          ),
                          child: isCompleted
                              ? const Icon(
                                  Icons.check,
                                  size: 16,
                                  color: Colors.white,
                                )
                              : Text(
                                  '$stepNum',
                                  style: TextStyle(
                                    color: isActive
                                        ? Colors.white
                                        : (isDark
                                            ? AppColors.textSecondaryDark
                                            : AppColors.textSecondaryLight),
                                    fontSize: 12,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                        ),
                        if (index < totalSteps - 1)
                          Expanded(
                            child: Container(
                              height: 3,
                              color: isCompleted
                                  ? (isDark
                                      ? AppColors.darkBrandAccent
                                      : AppColors.primary)
                                  : (isDark
                                      ? AppColors.borderDark
                                      : AppColors.borderLight),
                            ),
                          ),
                      ],
                    ),
                  );
                }),
              ),
            ),
          ],
        ),
      ],
    );
  }
}
