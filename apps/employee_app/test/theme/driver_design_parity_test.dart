// Guards the decision that the Employee app shares the Driver app's design
// system tokens + shared widgets, while explicitly documenting the 4 files
// that carry intentional Employee-app extensions (compact typography scale,
// pageHorizontal/cardPadding spacing tokens, scrollable AppBottomSheet handle,
// and AppCard.showTapFeedback).
import 'dart:io';

import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/widgets/common/app_badge.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

const _driverRoot = '../mobile/lib';
const _employeeRoot = 'lib';

String _read(String path) =>
    File(path).readAsStringSync().replaceAll('\r\n', '\n').trimRight();

void main() {
  final driverAvailable = Directory(_driverRoot).existsSync();

  void expectIdentical(String employee, String driver, {String? reason}) {
    expect(employee, driver,
        reason: reason ??
            'Employee copy differs from the Driver app. Re-copy it from '
                'apps/mobile.');
  }

  group('Employee design system == Driver design system', () {
    test('theme/app_radius.dart is identical', () {
      expectIdentical(
        _read('$_employeeRoot/theme/app_radius.dart'),
        _read('$_driverRoot/shared/theme/app_radius.dart'),
      );
    });

    test('theme/app_typography.dart preserves Driver Inter typography API', () {
      final employee = _read('$_employeeRoot/theme/app_typography.dart');
      for (final token in [
        'GoogleFonts.inter(',
        'static TextStyle display(',
        'static TextStyle h1(',
        'static TextStyle h2(',
        'static TextStyle h3(',
        'static TextStyle h4(',
        'static TextStyle body(',
        'static TextStyle small(',
        'static TextStyle caption(',
        'static TextStyle micro(',
        'static TextStyle label(',
        'static TextStyle button(',
      ]) {
        expect(employee, contains(token));
      }
    });

    test('theme/app_spacing.dart preserves Driver spacing scale + Employee tokens',
        () {
      final employee = _read('$_employeeRoot/theme/app_spacing.dart');
      for (final token in [
        'static const double xs = 4.0;',
        'static const double sm = 8.0;',
        'static const double md = 12.0;',
        'static const double lg = 16.0;',
        'static const double xl = 20.0;',
        'static const double xxl = 24.0;',
        'static const double xxxl = 32.0;',
        'static const double huge = 48.0;',
        'static const double pageHorizontal = lg;',
        'static const EdgeInsets cardPadding = EdgeInsets.all(md);',
      ]) {
        expect(employee, contains(token));
      }
    });

    test('theme/app_colors.dart keeps shared tokens and employee dark palette',
        () {
      final employee = _read('$_employeeRoot/theme/app_colors.dart');
      final driver = _read('$_driverRoot/shared/theme/app_colors.dart');
      for (final token in [
        'static const Color primary = Color(0xFF5728B2);',
        'static const Color accentGreen = Color(0xFF22C55E);',
        'static const Color surfaceDark =',
        'static const Color borderDark = Color(0xFF262626);',
      ]) {
        expect(employee, contains(token));
        expect(driver, contains(token));
      }
      for (final token in [
        'static const Color darkBrandAccent = Color(0xFFB794F4);',
        'static const Color darkBrandContainer = Color(0xFF2D145E);',
        'static const Color darkWarningContainer = Color(0xFF38270D);',
      ]) {
        expect(employee, contains(token));
      }
    });

    test('theme/app_theme.dart preserves Driver theme & employee light background', () {
      final employee = _read('$_employeeRoot/theme/app_theme.dart');
      for (final token in [
        "import 'app_colors.dart';",
        'static const Color primary = AppColors.primary;',
        'static ThemeData get darkTheme',
        'static ThemeData get lightTheme',
        'AppColors.surfaceLight',
        'AppColors.surfaceDark',
      ]) {
        expect(employee, contains(token));
      }
    });

    testWidgets('AppBadge uses brightness-aware neutral colors', (tester) async {
      for (final brightness in [Brightness.light, Brightness.dark]) {
        await tester.pumpWidget(
          MaterialApp(
            home: Theme(
              data: ThemeData(brightness: brightness),
              child: const Scaffold(body: AppBadge(label: 'Neutral')),
            ),
          ),
        );
        final badge = tester.widget<Container>(
          find
              .ancestor(
                of: find.text('Neutral'),
                matching: find.byType(Container),
              )
              .first,
        );
        final decoration = badge.decoration! as BoxDecoration;
        final label = tester.widget<Text>(find.text('Neutral'));
        final isDark = brightness == Brightness.dark;
        expect(
          decoration.color,
          isDark
              ? AppColors.surfaceElevatedDark
              : AppColors.surfaceElevatedLight,
        );
        expect(
          label.style?.color,
          isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
        );
      }
    });

    test('widgets/common/app_stepper_header.dart uses employee dark accent',
        () {
      final stepper =
          _read('$_employeeRoot/widgets/common/app_stepper_header.dart');
      expect(stepper, contains('AppColors.darkBrandAccent'));
      expect(stepper, contains('AppColors.primary'));
    });

    for (final name in ['app_segmented_control']) {
      test('widgets/common/$name.dart is identical', () {
        expectIdentical(
          _read('$_employeeRoot/widgets/common/$name.dart'),
          _read('$_driverRoot/widgets/common/$name.dart'),
        );
      });
    }

    test('widgets/common/app_primary_button.dart preserves Driver primary button API', () {
      final employee =
          _read('$_employeeRoot/widgets/common/app_primary_button.dart');
      for (final token in [
        'enum AppButtonVariant { primary, accentGreen, danger }',
        'class AppPrimaryButton extends StatelessWidget',
        'AppColors.accentGreen',
        'AppColors.error',
      ]) {
        expect(employee, contains(token));
      }
    });

    test('widgets/common/app_phone_field.dart preserves Driver phone field + dark theme support', () {
      final employee =
          _read('$_employeeRoot/widgets/common/app_phone_field.dart');
      for (final token in [
        'class AppPhoneField extends StatelessWidget',
        'TextEditingController controller',
        'AppColors.error',
        'AppTypography.caption',
      ]) {
        expect(employee, contains(token));
      }
    });

    test('widgets/common/app_text_field.dart preserves Driver text field + readOnly/onTap support', () {
      final employee =
          _read('$_employeeRoot/widgets/common/app_text_field.dart');
      for (final token in [
        'class AppTextField extends StatelessWidget',
        'final bool readOnly;',
        'final VoidCallback? onTap;',
        'AppColors.error',
      ]) {
        expect(employee, contains(token));
      }
    });

    test('widgets/common/app_bottom_sheet.dart preserves Driver sheet + scrollController',
        () {
      final employee =
          _read('$_employeeRoot/widgets/common/app_bottom_sheet.dart');
      for (final token in [
        'class AppBottomSheet extends StatelessWidget',
        'static Future<T?> show<T>(',
        'final ScrollController? scrollController;',
        "ValueKey('app-bottom-sheet-handle')",
      ]) {
        expect(employee, contains(token));
      }
    });

    test('widgets/common/app_card.dart preserves Driver card + showTapFeedback',
        () {
      final employee = _read('$_employeeRoot/widgets/common/app_card.dart');
      for (final token in [
        'class AppCard extends StatelessWidget',
        'final bool showTapFeedback;',
        'AppRadius.borderLg',
      ]) {
        expect(employee, contains(token));
      }
    });
  }, skip: driverAvailable ? false : 'Driver app sources not checked out');
}
