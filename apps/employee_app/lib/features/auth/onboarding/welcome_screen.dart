import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:adhocx_employee/features/auth/widgets/employee_auth_layout.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/buttons/employee_primary_button.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/widgets/employee_brand_logo.dart';

class WelcomeScreen extends StatelessWidget {
  const WelcomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.deepPurple,
      body: Stack(
        fit: StackFit.expand,
        children: [
          const EmployeeAuthPhotoBackdrop(),
          SafeArea(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.pageHorizontal,
                AppSpacing.lg,
                AppSpacing.pageHorizontal,
                AppSpacing.xl,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const EmployeeBrandLogo(
                    fontSize: 28,
                    logoTheme: LogoTheme.dark,
                  ),
                  const Spacer(),
                  Text(
                    'Your office ride,\nmade simple.',
                    style: AppTypography.display(
                      color: Colors.white,
                      fontSize: 34,
                      overflow: null,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  Text(
                    'Safe, reliable transportation for your workday.',
                    style: AppTypography.body(
                      color: Colors.white.withAlpha(225),
                      fontSize: 15,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.xxl),
                  EmployeePrimaryButton(
                    label: 'Get started',
                    icon: Icons.arrow_forward_rounded,
                    height: 54,
                    borderRadius: 16,
                    backgroundColor: Colors.white,
                    foregroundColor: AppColors.employeeHeader,
                    onPressed: () => context.go(AppRoutes.mobileNumber),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
