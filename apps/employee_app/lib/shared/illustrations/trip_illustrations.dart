import 'package:flutter/material.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

/// Illustrations for home and trip overview states.

/// Empty-state illustration shown when the employee has no upcoming trips.
class EmptyScheduleIllustration extends StatelessWidget {
  const EmptyScheduleIllustration({
    super.key,
    this.width = 240,
    this.height = 220,
  });

  final double width;
  final double height;

  @override
  Widget build(BuildContext context) {
    return Image.asset(
      'assets/images/empty_schedule_3d_clipboard.png',
      width: width,
      height: height,
      fit: BoxFit.contain,
      semanticLabel: '3D clipboard with a checked schedule',
    );
  }
}

/// 3D calendar illustration used when the employee has no trips scheduled today.
class NoTripsTodayIllustration extends StatelessWidget {
  const NoTripsTodayIllustration({
    super.key,
    this.width = 180,
    this.height = 170,
  });

  final double width;
  final double height;

  @override
  Widget build(BuildContext context) {
    return Image.asset(
      'assets/images/no_trips_today_3d.png',
      width: width,
      height: height,
      fit: BoxFit.contain,
      semanticLabel: '3D calendar and coffee illustration',
    );
  }
}

/// 2. Car Arrived Illustration: White sedan with orange location pin (Screen 7)
class CarArrivedIllustration extends StatelessWidget {
  const CarArrivedIllustration({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      width: 140,
      height: 110,
      decoration: BoxDecoration(
        color: p.brandContainer,
        borderRadius: BorderRadius.circular(24),
      ),
      child: Stack(
        alignment: Alignment.center,
        children: [
          Positioned(
            top: 14,
            child: Container(
              padding: const EdgeInsets.all(6),
              decoration: const BoxDecoration(
                color: AppColors.brandOrange,
                shape: BoxShape.circle,
              ),
              child: const Icon(
                Icons.location_on_rounded,
                size: 20,
                color: Colors.white,
              ),
            ),
          ),
          const Positioned(
            bottom: 16,
            child: Icon(
              Icons.directions_car_filled_rounded,
              size: 54,
              color: AppColors.primaryHover,
            ),
          ),
        ],
      ),
    );
  }
}

/// 3. Boarded Seat Illustration: Passenger seat with checkmark (Screen 8)
class BoardedSeatIllustration extends StatelessWidget {
  const BoardedSeatIllustration({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      width: 120,
      height: 110,
      decoration: BoxDecoration(
        color: p.neutralSubtle,
        borderRadius: BorderRadius.circular(20),
      ),
      child: Stack(
        alignment: Alignment.center,
        children: [
          const Icon(
            Icons.airline_seat_recline_extra_rounded,
            size: 56,
            color: AppColors.primary,
          ),
          Positioned(
            bottom: 12,
            right: 18,
            child: Container(
              padding: const EdgeInsets.all(4),
              decoration: const BoxDecoration(
                color: AppColors.success,
                shape: BoxShape.circle,
              ),
              child: const Icon(
                Icons.check,
                size: 14,
                color: Colors.white,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// 4. In Progress Map Graphic: Mini road map en route to office (Screen 9)
class InProgressMapIllustration extends StatelessWidget {
  const InProgressMapIllustration({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      height: 200,
      width: double.infinity,
      decoration: BoxDecoration(
        color: p.neutralLow,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: p.border),
      ),
      child: Stack(
        children: [
          // Road canvas
          Positioned.fill(
            child: CustomPaint(
              painter: _InProgressRoadPainter(
                roadColor: p.neutralStrong,
                routeColor: p.accent,
              ),
            ),
          ),
          // Start point
          Positioned(
            bottom: 30,
            left: 30,
            child: Container(
              padding: const EdgeInsets.all(6),
              decoration: const BoxDecoration(
                color: AppColors.success,
                shape: BoxShape.circle,
              ),
              child:
                  const Icon(Icons.my_location, size: 16, color: Colors.white),
            ),
          ),
          // Moving cab
          Positioned(
            top: 70,
            left: 120,
            child: Container(
              padding: const EdgeInsets.all(6),
              decoration: BoxDecoration(
                color: p.surface,
                shape: BoxShape.circle,
                boxShadow: [
                  BoxShadow(
                    color: Colors.black.withValues(alpha: 0.18),
                    blurRadius: 8,
                  ),
                ],
              ),
              child: Icon(
                Icons.directions_car_filled_rounded,
                size: 20,
                color: p.accent,
              ),
            ),
          ),
          // Destination Office Building Pin
          Positioned(
            top: 24,
            right: 32,
            child: Container(
              padding: const EdgeInsets.all(8),
              decoration: const BoxDecoration(
                color: AppColors.primary,
                shape: BoxShape.circle,
              ),
              child: const Icon(Icons.apartment_rounded,
                  size: 20, color: Colors.white),
            ),
          ),
        ],
      ),
    );
  }
}

class _InProgressRoadPainter extends CustomPainter {
  const _InProgressRoadPainter({
    required this.roadColor,
    required this.routeColor,
  });

  final Color roadColor;
  final Color routeColor;

  @override
  void paint(Canvas canvas, Size size) {
    final roadPaint = Paint()
      ..color = roadColor
      ..strokeWidth = 14
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round;

    final routePaint = Paint()
      ..color = routeColor
      ..strokeWidth = 4
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round;

    final path = Path()
      ..moveTo(40, size.height - 40)
      ..cubicTo(70, size.height - 40, 90, 100, 130, 80)
      ..cubicTo(160, 65, 200, 40, size.width - 45, 35);

    canvas.drawPath(path, roadPaint);
    canvas.drawPath(path, routePaint);
  }

  @override
  bool shouldRepaint(covariant _InProgressRoadPainter oldDelegate) =>
      roadColor != oldDelegate.roadColor ||
      routeColor != oldDelegate.routeColor;
}

/// 5. Completed Checkmark Badge (Screen 10)
class TripCompletedBadge extends StatelessWidget {
  const TripCompletedBadge({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      width: 80,
      height: 80,
      decoration: BoxDecoration(
        color: p.statusSuccessContainer,
        shape: BoxShape.circle,
        border: Border.all(color: p.statusSuccessText, width: 2),
      ),
      child: Center(
        child: Icon(
          Icons.check_rounded,
          size: 44,
          color: p.statusSuccessText,
        ),
      ),
    );
  }
}

/// 6. Cancelled Cross Badge (Screen 11)
class TripCancelledBadge extends StatelessWidget {
  const TripCancelledBadge({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      width: 80,
      height: 80,
      decoration: BoxDecoration(
        color: p.statusErrorContainer,
        shape: BoxShape.circle,
        border: Border.all(color: p.statusErrorText, width: 2),
      ),
      child: Center(
        child: Icon(
          Icons.close_rounded,
          size: 44,
          color: p.statusErrorText,
        ),
      ),
    );
  }
}

/// 7. Unserved Warning Badge (Screen 12)
class TripUnservedBadge extends StatelessWidget {
  const TripUnservedBadge({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      width: 80,
      height: 80,
      decoration: BoxDecoration(
        color: p.statusWarningContainer,
        shape: BoxShape.circle,
        border: Border.all(color: p.statusWarningText, width: 2),
      ),
      child: Center(
        child: Icon(Icons.warning_amber_rounded,
            size: 44, color: p.statusWarningText),
      ),
    );
  }
}
