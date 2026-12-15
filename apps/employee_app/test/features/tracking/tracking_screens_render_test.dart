import 'package:adhocx_employee/features/tracking/tracking.dart';
import 'package:adhocx_employee/shared/components/map/employee_map_canvas.dart';
import 'package:adhocx_employee/shared/components/navigation/employee_app_bar.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_theme.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

final _screens = <String, Widget Function()>{
  'Live tracking overview': () => const LiveTrackingOverviewScreen(),
  'Live map full': () => const TripLiveMapFullScreen(),
  'Pickup point details': () => const PickupPointDetailsScreen(),
  'Walking directions': () => const WalkingDirectionsScreen(),
  'Cab approaching': () => const CabApproachingScreen(),
  'Cab arrived': () => const CabArrivedScreen(),
  'Trip progress on trip': () => const TripProgressOnTripScreen(),
  'Route and stops': () => const RouteAndStopsScreen(),
  'GPS unavailable': () => const GpsUnavailableScreen(),
  'Stale location': () => const StaleLocationScreen(),
  'Poor network': () => const PoorNetworkScreen(),
  'Reconnecting': () => const ReconnectingScreen(),
};

Future<void> _pump(WidgetTester tester, Widget screen,
    {bool dark = false}) async {
  tester.view.physicalSize = const Size(360, 640);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(MaterialApp(
    theme: AppTheme.lightTheme,
    darkTheme: AppTheme.darkTheme,
    themeMode: dark ? ThemeMode.dark : ThemeMode.light,
    home: screen,
  ));
  // Some screens animate forever (live map, reconnect spinner), so step time
  // forward instead of pumpAndSettle.
  for (var i = 0; i < 10; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
}

void main() {
  for (final dark in [false, true]) {
    final mode = dark ? 'dark' : 'light';
    _screens.forEach((name, build) {
      testWidgets('$name renders on a 360x640 phone in $mode mode',
          (tester) async {
        await _pump(tester, build(), dark: dark);

        expect(tester.takeException(), isNull);
        final scaffold = tester.widget<Scaffold>(find.byType(Scaffold).first);
        expect(scaffold.backgroundColor,
            dark ? AppColors.bgDark : AppColors.employeeBackground);

        await tester.pumpWidget(const SizedBox.shrink());
      });
    });
  }

  testWidgets('full live map fills the viewport', (tester) async {
    await _pump(tester, const TripLiveMapFullScreen());

    expect(
      tester.getSize(find.byType(EmployeeMapCanvas)),
      const Size(360, 640),
    );
    expect(find.text('Live Tracking'), findsNothing);
    expect(find.text('Tracking live location'), findsNothing);
    expect(find.textContaining('GPS status:'), findsNothing);
    expect(find.byIcon(Icons.layers_rounded), findsNothing);
    expect(find.byTooltip('Reset map orientation'), findsNothing);
    expect(
      tester.widget<EmployeeBackButton>(find.byType(EmployeeBackButton)).color,
      Colors.black,
    );
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('full live map back arrow is white in dark mode', (tester) async {
    await _pump(
      tester,
      const TripLiveMapFullScreen(),
      dark: true,
    );

    expect(
      tester.widget<EmployeeBackButton>(find.byType(EmployeeBackButton)).color,
      Colors.white,
    );
    expect(find.byTooltip('Reset map orientation'), findsNothing);
  });

  testWidgets('full live map back arrow returns to the previous screen',
      (tester) async {
    tester.view.physicalSize = const Size(360, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme,
        home: Builder(
          builder: (context) => Scaffold(
            body: Center(
              child: TextButton(
                onPressed: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => const TripLiveMapFullScreen(),
                  ),
                ),
                child: const Text('Open live map'),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('Open live map'));
    for (var i = 0; i < 10; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }

    await tester.tap(find.byIcon(Icons.arrow_back_rounded));
    await tester.pumpAndSettle();
    expect(find.text('Open live map'), findsOneWidget);
  });

  Future<String?> trackerLabel(WidgetTester tester) async {
    final handle = tester.ensureSemantics();
    final node = tester.getSemantics(find.bySemanticsLabel(
      RegExp(r'^Trip progress: '),
    ));
    handle.dispose();
    return node.label;
  }

  testWidgets('Cab approaching highlights the Approaching step',
      (tester) async {
    await _pump(tester, const CabApproachingScreen());
    expect(await trackerLabel(tester), contains('Approaching, step 3 of 5'));
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('Cab arrived highlights the Arrived step', (tester) async {
    await _pump(tester, const CabArrivedScreen());
    expect(await trackerLabel(tester), contains('Arrived, step 4 of 5'));
    await tester.pumpWidget(const SizedBox.shrink());
  });
}
