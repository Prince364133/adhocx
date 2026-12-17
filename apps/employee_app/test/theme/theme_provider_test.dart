import 'dart:async';

import 'package:adhocx_employee/theme/theme_provider.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

Future<void> _waitForLoad(ThemeProvider provider) {
  final loaded = Completer<void>();
  provider.addListener(() {
    if (!loaded.isCompleted) loaded.complete();
  });
  return loaded.future;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('preserves saved dark and system theme preferences', () async {
    for (final entry in {
      'dark': ThemeMode.dark,
      'system': ThemeMode.system,
    }.entries) {
      SharedPreferences.setMockInitialValues({'app_theme_mode': entry.key});
      final provider = ThemeProvider();
      await _waitForLoad(provider);

      expect(provider.themeMode, entry.value);
      final preferences = await SharedPreferences.getInstance();
      expect(preferences.getString('app_theme_mode'), entry.key);
      provider.dispose();
    }
  });

  testWidgets('System mode follows platform brightness', (tester) async {
    SharedPreferences.setMockInitialValues({'app_theme_mode': 'system'});
    final provider = ThemeProvider();
    await _waitForLoad(provider);

    var isDark = false;
    await tester.pumpWidget(
      MediaQuery(
        data: const MediaQueryData(platformBrightness: Brightness.dark),
        child: Builder(
          builder: (context) {
            isDark = provider.isDark(context);
            return const SizedBox.shrink();
          },
        ),
      ),
    );

    expect(provider.themeMode, ThemeMode.system);
    expect(isDark, isTrue);
    provider.dispose();
  });
}
