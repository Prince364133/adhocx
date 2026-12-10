import 'package:flutter/material.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_radius.dart';
import '../../theme/app_spacing.dart';

/// Centralized Surface Card for AdhocX Mobile according to docs/04_DESIGN_SYSTEM.md.
class AppCard extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;
  final bool showTapFeedback;
  final Color? backgroundColor;
  final Color? borderColor;
  final BorderRadius? borderRadius;
  final double? width;
  final double? height;

  const AppCard({
    super.key,
    required this.child,
    this.padding = AppSpacing.cardPadding,
    this.onTap,
    this.showTapFeedback = true,
    this.backgroundColor,
    this.borderColor,
    this.borderRadius,
    this.width,
    this.height,
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final radius = borderRadius ?? AppRadius.borderLg;

    final cardContent = Container(
      width: width,
      height: height,
      padding: padding,
      decoration: BoxDecoration(
        color: backgroundColor ??
            (isDark ? AppColors.surfaceDark : AppColors.surfaceLight),
        borderRadius: radius,
        border: Border.all(
          color: borderColor ??
              (isDark ? AppColors.borderDark : AppColors.borderLight),
          width: 1.2,
        ),
      ),
      child: child,
    );

    if (onTap != null) {
      return Material(
        color: Colors.transparent,
        child: InkWell(
          onTap: onTap,
          borderRadius: radius,
          splashFactory: showTapFeedback ? null : NoSplash.splashFactory,
          overlayColor: showTapFeedback
              ? null
              : const WidgetStatePropertyAll<Color?>(Colors.transparent),
          enableFeedback: showTapFeedback,
          child: cardContent,
        ),
      );
    }

    return cardContent;
  }
}
