import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:adhocx_employee/features/auth/widgets/employee_auth_layout.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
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
          const EmployeeAuthPhotoBackdrop(
            imageHeightFactor: 0.64,
            imageAlignment: Alignment.topCenter,
          ),
          SafeArea(
            bottom: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(
                24,
                AppSpacing.xxxl + AppSpacing.md,
                24,
                AppSpacing.xxxl + AppSpacing.sm,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const EmployeeBrandLogo(
                    fontSize: 26,
                    logoTheme: LogoTheme.dark,
                    subtitle: 'EMPLOYEE',
                  ),
                  const Spacer(),
                  Row(
                    children: [
                      Container(
                        width: 24,
                        height: 2,
                        color: AppColors.brandOrange,
                      ),
                      const SizedBox(width: AppSpacing.sm + 2),
                      Text(
                        'CORPORATE COMMUTE',
                        style: AppTypography.caption(
                          color: AppColors.employeeWelcomeLabel,
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                        ).copyWith(letterSpacing: 0.35),
                      ),
                    ],
                  ),
                  const SizedBox(height: AppSpacing.md),
                  Text(
                    'Your office ride,\nmade simple.',
                    style: AppTypography.display(
                      color: Colors.white,
                      fontSize: 40,
                      overflow: null,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.xxl),
                  Text(
                    'Check your pickup time and track your company cab in one place.',
                    style: AppTypography.body(
                      color: Colors.white.withAlpha(225),
                      fontSize: 15,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.huge + AppSpacing.xl),
                  SizedBox(
                    width: double.infinity,
                    height: 54,
                    child: ElevatedButton(
                      onPressed: () => context.go(AppRoutes.mobileNumber),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: AppColors.employeeWelcomeCta,
                        foregroundColor: Colors.white,
                        elevation: 0,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                        ),
                        padding: const EdgeInsets.symmetric(horizontal: 20),
                      ),
                      child: Row(
                        children: [
                          Expanded(
                            child: Center(
                              child: Text(
                                'Get started',
                                style: AppTypography.button(
                                  color: Colors.white,
                                ),
                              ),
                            ),
                          ),
                          const Icon(
                            Icons.arrow_forward_rounded,
                            size: 20,
                            color: Colors.white,
                          ),
                        ],
                      ),
                    ),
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
