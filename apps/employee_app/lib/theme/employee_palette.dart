import 'package:flutter/material.dart';
import 'app_colors.dart';

/// Resolves the Driver app's light/dark colour tokens for the current theme.
///
/// The Driver app writes `isDark ? AppColors.xDark : AppColors.xLight` inline
/// on every widget. This helper is the same choice made once per build, e.g.
///
/// ```dart
/// final p = EmployeePalette.of(context);
/// Text('Hi', style: AppTypography.h2(color: p.textPrimary));
/// ```
///
/// It only ever returns Driver tokens from [AppColors] — never new colours.
@immutable
class EmployeePalette {
  final bool isDark;

  const EmployeePalette._(this.isDark);

  factory EmployeePalette.of(BuildContext context) =>
      EmployeePalette._(Theme.of(context).brightness == Brightness.dark);

  /// Page background (Scaffold / AppBar).
  Color get background =>
      isDark ? AppColors.bgDark : AppColors.employeeBackground;

  /// Cards, sheets, inputs.
  Color get surface => isDark ? AppColors.surfaceDark : AppColors.surfaceLight;

  /// Muted panels, chips, plates.
  Color get surfaceElevated =>
      isDark ? AppColors.surfaceElevatedDark : AppColors.surfaceElevatedLight;

  Color get neutralSubtle => isDark ? AppColors.gray900 : AppColors.slate100;

  Color get neutralLow => isDark ? AppColors.gray800 : AppColors.slate200;

  Color get neutralMid => isDark ? AppColors.gray700 : AppColors.slate300;

  Color get neutralStrong => isDark ? AppColors.gray600 : AppColors.slate400;

  Color get border => isDark ? AppColors.borderDark : AppColors.borderLight;
  Color get borderSubtle =>
      isDark ? AppColors.borderSubtleDark : AppColors.borderSubtleLight;

  Color get textPrimary =>
      isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight;
  Color get textSecondary =>
      isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight;
  Color get textMuted =>
      isDark ? AppColors.textMutedDark : AppColors.textMutedLight;

  /// Brand color with enough contrast for dark-mode controls and small labels.
  Color get brand =>
      isDark ? AppColors.darkBrandAccent : AppColors.employeeHeader;

  Color get brandContainer =>
      isDark ? AppColors.darkBrandContainer : AppColors.employeeTint;

  Color get info => isDark ? AppColors.darkInfoText : AppColors.info;

  Color get infoContainer =>
      isDark ? AppColors.darkInfoContainer : AppColors.infoContainer;

  Color get infoText => isDark ? AppColors.darkInfoText : AppColors.infoText;

  Color get statusSuccessContainer =>
      isDark ? AppColors.darkSuccessContainer : AppColors.successContainer;

  Color get statusSuccessText =>
      isDark ? AppColors.darkSuccessText : AppColors.successText;

  Color get statusWarningContainer =>
      isDark ? AppColors.darkWarningContainer : AppColors.warningContainer;

  Color get statusWarningText =>
      isDark ? AppColors.darkWarningText : AppColors.warningText;

  Color get statusErrorContainer =>
      isDark ? AppColors.darkErrorContainer : AppColors.errorContainer;

  Color get statusErrorText =>
      isDark ? AppColors.darkErrorText : AppColors.errorText;

  /// Brand colour for text/icons/links (lighter purple on dark, as in Driver).
  Color get accent => isDark ? AppColors.darkBrandAccent : AppColors.primary;

  /// Soft brand tint behind icons and highlights.
  Color get accentTint =>
      isDark ? AppColors.darkBrandContainer : AppColors.primary.withAlpha(26);

  static const String darkGoogleMapStyle = '''
[
  {"elementType":"geometry","stylers":[{"color":"#121212"}]},
  {"elementType":"labels.text.fill","stylers":[{"color":"#BDBDBD"}]},
  {"elementType":"labels.text.stroke","stylers":[{"color":"#121212"}]},
  {"featureType":"administrative","elementType":"geometry.stroke","stylers":[{"color":"#333333"}]},
  {"featureType":"landscape","elementType":"geometry","stylers":[{"color":"#121212"}]},
  {"featureType":"poi","stylers":[{"visibility":"off"}]},
  {"featureType":"road","elementType":"geometry","stylers":[{"color":"#292929"}]},
  {"featureType":"road","elementType":"labels.text.fill","stylers":[{"color":"#A1A1AA"}]},
  {"featureType":"transit","elementType":"geometry","stylers":[{"color":"#222222"}]},
  {"featureType":"water","elementType":"geometry","stylers":[{"color":"#09090B"}]}
]
''';
}
