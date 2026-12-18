import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../../theme/app_colors.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../../language_selection_widget.dart';
import './auth_language_switcher_widget.dart';

/// Centralized Auth Header with Brand Identity, Role Indicator, and Language Switcher.
class AuthHeaderWidget extends StatelessWidget {
  final String role; // 'DRIVER' or 'VENDOR'

  const AuthHeaderWidget({
    super.key,
    required this.role,
  });

  @override
  Widget build(BuildContext context) {
    final languageProvider = context.watch<LanguageProvider>();
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Column(
      children: [
        // Top Language Switcher Bar
        Align(
          alignment: Alignment.centerRight,
          child: AuthLanguageSwitcherWidget(
            selected: languageProvider.currentLocale.languageCode.toUpperCase(),
            onChanged: languageProvider.setLanguage,
          ),
        ),
        const SizedBox(height: AppSpacing.xl),

        // Brand Logo
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(
              color: isDark ? AppColors.borderDark : Colors.grey.shade200,
            ),
            boxShadow: [
              BoxShadow(
                color: AppColors.primary.withValues(alpha: 0.1),
                blurRadius: 12,
                offset: const Offset(0, 3),
              ),
            ],
          ),
          child: Image.asset(
            'assets/images/adhocx_logo.png',
            height: 58,
            fit: BoxFit.contain,
            errorBuilder: (_, __, ___) => RichText(
              text: TextSpan(
                children: [
                  TextSpan(
                    text: 'Adhoc',
                    style: AppTypography.display(
                      color: AppColors.primary,
                      fontWeight: FontWeight.w800,
                      fontSize: 38,
                    ),
                  ),
                  const TextSpan(
                    text: 'X',
                    style: TextStyle(
                      color: AppColors.brandOrange,
                      fontWeight: FontWeight.w900,
                      fontSize: 40,
                      fontFamily: 'Inter',
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
        const SizedBox(height: AppSpacing.md),

        // Portal Heading
        Text(
          'AdhocX Vendor',
          style: AppTypography.h2(
            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
          ),
          textAlign: TextAlign.center,
        ),
        const SizedBox(height: AppSpacing.xs),

        // Portal Subtitle
        Text(
          'Corporate Mobility, Ride Booking & Fleet Sourcing',
          style: AppTypography.small(
            color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
          ),
          textAlign: TextAlign.center,
        ),
      ],
    );
  }
}
