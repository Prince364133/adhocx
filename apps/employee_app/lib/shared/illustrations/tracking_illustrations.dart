import 'package:flutter/material.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

/// 2. Walking Path Graphic (Perspective walkway with directional arrows)
class WalkingPathGraphic extends StatelessWidget {
  const WalkingPathGraphic({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      width: double.infinity,
      height: 280,
      decoration: BoxDecoration(
        color: p.neutralLow,
        borderRadius: BorderRadius.circular(20),
      ),
      child: Stack(
        alignment: Alignment.center,
        children: [
          // Background landscape & road
          Container(
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(20),
              gradient: LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: [p.neutralMid, p.neutralSubtle],
              ),
            ),
          ),

          // Pathway overlay
          Positioned(
            bottom: 0,
            child: Container(
              width: 140,
              height: 220,
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [p.neutralStrong, p.neutralMid],
                ),
                borderRadius: const BorderRadius.only(
                  topLeft: Radius.circular(24),
                  topRight: Radius.circular(24),
                ),
              ),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                children: [
                  Icon(Icons.keyboard_arrow_up_rounded,
                      size: 36, color: p.textSecondary),
                  Icon(Icons.keyboard_arrow_up_rounded,
                      size: 42, color: p.accent),
                  const Icon(Icons.keyboard_arrow_up_rounded,
                      size: 48, color: Colors.white),
                ],
              ),
            ),
          ),

          // Street surroundings
          Positioned(
            left: 20,
            top: 40,
            child: Row(
              children: [
                const Icon(Icons.park_rounded,
                    size: 32, color: AppColors.success),
                const SizedBox(width: 8),
                Icon(Icons.apartment_rounded, size: 36, color: p.textMuted),
              ],
            ),
          ),
          Positioned(
            right: 20,
            top: 40,
            child: Row(
              children: [
                Icon(Icons.apartment_rounded, size: 36, color: p.textMuted),
                const SizedBox(width: 8),
                const Icon(Icons.park_rounded,
                    size: 32, color: AppColors.success),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// 3. Satellite GPS Badge (Screen 9)
class SatelliteGpsBadge extends StatelessWidget {
  const SatelliteGpsBadge({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      width: 84,
      height: 84,
      decoration: BoxDecoration(
        color: p.statusWarningContainer,
        shape: BoxShape.circle,
        border: Border.all(color: p.statusWarningText, width: 2),
      ),
      child: Center(
        child: Icon(Icons.satellite_alt_rounded,
            size: 44, color: p.statusWarningText),
      ),
    );
  }
}

/// 4. Stale Location Badge (Screen 10)
class StaleLocationBadge extends StatelessWidget {
  const StaleLocationBadge({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      width: 84,
      height: 84,
      decoration: BoxDecoration(
        color: p.brandContainer,
        shape: BoxShape.circle,
        border: Border.all(color: p.brand, width: 2),
      ),
      child: Stack(
        alignment: Alignment.center,
        children: [
          Icon(Icons.location_on_rounded, size: 44, color: p.accent),
          Positioned(
            right: 14,
            bottom: 14,
            child: Icon(Icons.access_time_filled_rounded,
                size: 20, color: p.statusWarningText),
          ),
        ],
      ),
    );
  }
}

/// 5. Poor Network Badge (Screen 11)
class PoorNetworkBadge extends StatelessWidget {
  const PoorNetworkBadge({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      width: 84,
      height: 84,
      decoration: BoxDecoration(
        color: p.statusErrorContainer,
        shape: BoxShape.circle,
        border: Border.all(color: p.statusErrorText, width: 2),
      ),
      child: Center(
        child: Icon(Icons.signal_cellular_connected_no_internet_4_bar_rounded,
            size: 44, color: p.statusErrorText),
      ),
    );
  }
}

/// 6. Reconnecting Spinner Graphic (Screen 12)
class ReconnectingSpinnerGraphic extends StatelessWidget {
  const ReconnectingSpinnerGraphic({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      width: 90,
      height: 90,
      decoration: BoxDecoration(
        color: p.brandContainer,
        shape: BoxShape.circle,
        border: Border.all(color: p.brand, width: 2),
      ),
      child: Center(
        child: Icon(Icons.sync_rounded, size: 48, color: p.accent),
      ),
    );
  }
}
