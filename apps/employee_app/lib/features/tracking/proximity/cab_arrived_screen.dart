import 'dart:async';

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/shared/components/trip/trip_widgets.dart';
import 'package:adhocx_employee/shared/maps/map_env.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

/// Cab Arrived screen backed by live tracking / nextTrip boardingOtp.
class CabArrivedScreen extends StatelessWidget {
  const CabArrivedScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return TripDataBuilder(
      load: () => loadLiveTripSnapshot(context),
      builder: (context, snapshot) {
        final p = EmployeePalette.of(context);
        final next = (snapshot['nextTrip'] as Map<String, dynamic>?) ?? const {};
        final tracking =
            (snapshot['tracking'] as Map<String, dynamic>?) ?? const {};
        final stopStatus =
            (tracking['stopStatus'] ?? next['stopStatus'] ?? '')
                .toString()
                .toUpperCase();
        final isBoarded = stopStatus == 'BOARDED';
        final otp = tracking['boardingOtp']?.toString() ??
            next['boardingOtp']?.toString() ??
            '';
        final rawDwell = tracking['dwellRemainingSeconds'] ??
            next['dwellRemainingSeconds'] ??
            (stopStatus == 'ARRIVED' ? 300 : null);

        return TripStageScaffold(
          title: "Today's Pickup",
          statusLabel: isBoarded ? 'Boarded' : 'Arrived',
          statusVariant: BadgeVariant.completed,
          children: [
            Container(
              width: 140,
              height: 90,
              decoration: BoxDecoration(
                color: p.accentTint,
                borderRadius: AppRadius.borderXxl,
              ),
              child: Stack(
                alignment: Alignment.center,
                children: [
                  Icon(Icons.directions_car_filled_rounded,
                      size: 60, color: p.accent),
                  const Positioned(
                    top: 8,
                    right: 28,
                    child: Icon(Icons.location_on_rounded,
                        size: 26, color: AppColors.brandOrange),
                  ),
                ],
              ),
            ),
            const SizedBox(height: AppSpacing.xl),
            TripHeadline(
              title: isBoarded
                  ? 'You are boarded! Enjoy your ride.'
                  : 'Your cab has arrived! Please board now.',
            ),
            if (!isBoarded && rawDwell is num && rawDwell > 0) ...[
              const SizedBox(height: AppSpacing.sm),
              _CabWaitCountdownText(initialSeconds: rawDwell.toInt()),
            ],
            if (!isBoarded) ...[
              const SizedBox(height: AppSpacing.xxl),
              AppCard(
                width: double.infinity,
                padding: AppSpacing.paddingXl,
                child: Column(
                  children: [
                    Text(
                      'OTP for Boarding',
                      style: AppTypography.small(
                        color: p.textSecondary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.md + 2),
                    otp.isNotEmpty
                        ? TripOtpDigits(otp: otp)
                        : Text(
                            'OTP will appear when your trip is active',
                            style: AppTypography.small(color: p.textMuted),
                          ),
                  ],
                ),
              ),
            ],
            const SizedBox(height: AppSpacing.xxl + 4),
            EmployeeStepTracker(
              currentStep: isBoarded ? TripStep.boarded : TripStep.arrived,
            ),
            const SizedBox(height: AppSpacing.xxxl),
            EmployeePrimaryButton(
              label: isBoarded ? 'Track Live Trip' : 'Verify Boarding',
              icon: isBoarded
                  ? Icons.my_location_rounded
                  : Icons.qr_code_scanner_rounded,
              onPressed: () => context.push(
                isBoarded
                    ? AppRoutes.liveTrackingOverview
                    : AppRoutes.boardingVerifyOptions,
              ),
            ),
          ],
        );
      },
    );
  }
}

class _CabWaitCountdownText extends StatefulWidget {
  final int initialSeconds;

  const _CabWaitCountdownText({required this.initialSeconds});

  @override
  State<_CabWaitCountdownText> createState() => _CabWaitCountdownTextState();
}

class _CabWaitCountdownTextState extends State<_CabWaitCountdownText> {
  late int _seconds;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _seconds = widget.initialSeconds.clamp(0, 300);
    if (!isFlutterTestEnv && _seconds > 0) {
      _timer = Timer.periodic(const Duration(seconds: 1), (_) {
        if (!mounted || _seconds <= 0) {
          _timer?.cancel();
          return;
        }
        setState(() => _seconds--);
      });
    }
  }

  @override
  void didUpdateWidget(covariant _CabWaitCountdownText oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.initialSeconds != widget.initialSeconds) {
      _seconds = widget.initialSeconds.clamp(0, 300);
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final mins = (_seconds ~/ 60).toString().padLeft(2, '0');
    final rem = (_seconds % 60).toString().padLeft(2, '0');
    return Text(
      _seconds > 0
          ? 'Waiting timer: $mins:$rem remaining'
          : 'Waiting window elapsed',
      textAlign: TextAlign.center,
      style: AppTypography.small(
        color: AppColors.warningText,
        fontWeight: FontWeight.w700,
      ).copyWith(backgroundColor: p.surface.withAlpha(0)),
    );
  }
}
