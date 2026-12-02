import 'package:flutter/material.dart';
import 'package:adhocx_employee/theme/app_colors.dart';

/// 2. Walking Path Graphic (Perspective walkway with directional arrows)
class WalkingPathGraphic extends StatelessWidget {
  const WalkingPathGraphic({super.key});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      height: 280,
      decoration: BoxDecoration(
        color: AppColors.slate200,
        borderRadius: BorderRadius.circular(20),
      ),
      child: Stack(
        alignment: Alignment.center,
        children: [
          // Background landscape & road
          Container(
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(20),
              gradient: const LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: [AppColors.slate300, AppColors.slate100],
              ),
            ),
          ),

          // Pathway overlay
          Positioned(
            bottom: 0,
            child: Container(
              width: 140,
              height: 220,
              decoration: const BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [AppColors.slate400, AppColors.slate500],
                ),
                borderRadius: BorderRadius.only(
                  topLeft: Radius.circular(24),
                  topRight: Radius.circular(24),
                ),
              ),
              child: const Column(
                mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                children: [
                  Icon(Icons.keyboard_arrow_up_rounded,
                      size: 36, color: AppColors.primarySubtle),
                  Icon(Icons.keyboard_arrow_up_rounded,
                      size: 42, color: AppColors.primary),
                  Icon(Icons.keyboard_arrow_up_rounded,
                      size: 48, color: Colors.white),
                ],
              ),
            ),
          ),

          // Street surroundings
          const Positioned(
            left: 20,
            top: 40,
            child: Row(
              children: [
                Icon(Icons.park_rounded, size: 32, color: AppColors.success),
                SizedBox(width: 8),
                Icon(Icons.apartment_rounded,
                    size: 36, color: AppColors.slate500),
              ],
            ),
          ),
          const Positioned(
            right: 20,
            top: 40,
            child: Row(
              children: [
                Icon(Icons.apartment_rounded,
                    size: 36, color: AppColors.slate500),
                SizedBox(width: 8),
                Icon(Icons.park_rounded, size: 32, color: AppColors.success),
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
    return Container(
      width: 84,
      height: 84,
      decoration: BoxDecoration(
        color: AppColors.warningContainer,
        shape: BoxShape.circle,
        border: Border.all(color: AppColors.warningContainer, width: 2),
      ),
      child: const Center(
        child: Icon(Icons.satellite_alt_rounded,
            size: 44, color: AppColors.warning),
      ),
    );
  }
}

/// 4. Stale Location Badge (Screen 10)
class StaleLocationBadge extends StatelessWidget {
  const StaleLocationBadge({super.key});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 84,
      height: 84,
      decoration: BoxDecoration(
        color: AppColors.primarySubtle,
        shape: BoxShape.circle,
        border: Border.all(
            color: AppColors.primary.withValues(alpha: 0.3), width: 2),
      ),
      child: const Stack(
        alignment: Alignment.center,
        children: [
          Icon(Icons.location_on_rounded, size: 44, color: AppColors.primary),
          Positioned(
            right: 14,
            bottom: 14,
            child: Icon(Icons.access_time_filled_rounded,
                size: 20, color: AppColors.warning),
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
    return Container(
      width: 84,
      height: 84,
      decoration: BoxDecoration(
        color: AppColors.errorContainer,
        shape: BoxShape.circle,
        border: Border.all(color: AppColors.errorContainer, width: 2),
      ),
      child: const Center(
        child: Icon(Icons.signal_cellular_connected_no_internet_4_bar_rounded,
            size: 44, color: AppColors.error),
      ),
    );
  }
}

/// 6. Reconnecting Spinner Graphic (Screen 12)
class ReconnectingSpinnerGraphic extends StatelessWidget {
  const ReconnectingSpinnerGraphic({super.key});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 90,
      height: 90,
      decoration: BoxDecoration(
        color: AppColors.primarySubtle,
        shape: BoxShape.circle,
        border: Border.all(color: AppColors.primarySubtle, width: 2),
      ),
      child: const Center(
        child: Icon(Icons.sync_rounded, size: 48, color: AppColors.primary),
      ),
    );
  }
}
