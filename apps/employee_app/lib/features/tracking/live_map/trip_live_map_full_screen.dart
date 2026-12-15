import 'package:flutter/material.dart';
import 'package:adhocx_employee/shared/components/map/employee_map_canvas.dart';
import 'package:adhocx_employee/shared/components/navigation/employee_app_bar.dart';
import 'package:adhocx_employee/shared/components/trip/trip_widgets.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

/// Trip Live Map (Full) backed by live tracking API.
class TripLiveMapFullScreen extends StatelessWidget {
  const TripLiveMapFullScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return TripDataBuilder(
      load: () => loadLiveTripSnapshot(context),
      refreshInterval: const Duration(seconds: 15),
      builder: (context, snapshot) {
        final p = EmployeePalette.of(context);

        return Scaffold(
          backgroundColor: p.background,
          body: Stack(
            fit: StackFit.expand,
            children: [
              Positioned.fill(
                child: EmployeeMapCanvas(
                  height: double.infinity,
                  markers: liveTripMapMarkers(snapshot),
                  interactive: true,
                  borderRadius: 0,
                ),
              ),
              SafeArea(
                child: Align(
                  alignment: Alignment.topLeft,
                  child: Padding(
                    padding: const EdgeInsets.only(
                      left: AppSpacing.lg,
                      top: AppSpacing.sm,
                    ),
                    child: EmployeeBackButton(
                      color: p.isDark ? Colors.white : Colors.black,
                      onPressed: () => Navigator.of(context).maybePop(),
                    ),
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}
