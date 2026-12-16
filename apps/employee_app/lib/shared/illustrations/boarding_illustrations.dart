import 'package:flutter/material.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

/// Vector illustrations and badges for Batch 06 (Boarding & Trip Completion)

/// 1. Boarding QR Frame & Reticle
class BoardingQrFrame extends StatelessWidget {
  const BoardingQrFrame({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      width: 220,
      height: 220,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: BorderRadius.circular(20),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.12),
            blurRadius: 18,
            offset: const Offset(0, 6),
          ),
        ],
      ),
      child: Stack(
        alignment: Alignment.center,
        children: [
          // QR Code Graphic Icon Simulation
          Icon(
            Icons.qr_code_2_rounded,
            size: 180,
            color: p.textPrimary,
          ),

          // Brand-purple scan line.
          Positioned(
            child: Container(
              width: 190,
              height: 3,
              decoration: BoxDecoration(
                color: p.accent,
                borderRadius: BorderRadius.circular(2),
                boxShadow: [
                  BoxShadow(
                    color: p.accent.withValues(alpha: 0.6),
                    blurRadius: 6,
                    spreadRadius: 1,
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// 2. Verifying Boarding Spinner (Screen 4)
class VerifyingBoardingSpinner extends StatelessWidget {
  const VerifyingBoardingSpinner({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return SizedBox(
      width: 120,
      height: 120,
      child: Stack(
        alignment: Alignment.center,
        children: [
          // Outer circular progress spinner
          SizedBox(
            width: 110,
            height: 110,
            child: CircularProgressIndicator(
              strokeWidth: 4,
              valueColor: AlwaysStoppedAnimation<Color>(p.accent),
              backgroundColor: p.neutralLow,
            ),
          ),
          // Center car icon
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: p.brandContainer,
              shape: BoxShape.circle,
            ),
            child: Icon(
              Icons.directions_car_filled_rounded,
              size: 38,
              color: p.accent,
            ),
          ),
        ],
      ),
    );
  }
}

/// 3. Boarding Success Confetti Badge (Screen 5)
class BoardingSuccessBadge extends StatelessWidget {
  const BoardingSuccessBadge({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      width: 90,
      height: 90,
      decoration: BoxDecoration(
        color: p.statusSuccessContainer,
        shape: BoxShape.circle,
        border: Border.all(color: p.statusSuccessText, width: 2),
      ),
      child: Center(
        child: Icon(Icons.check_rounded, size: 52, color: p.statusSuccessText),
      ),
    );
  }
}

/// 4. Invalid OTP Badge (Screen 6)
class InvalidOtpBadge extends StatelessWidget {
  const InvalidOtpBadge({super.key});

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
        child: Icon(Icons.close_rounded, size: 48, color: p.statusErrorText),
      ),
    );
  }
}

/// 5. Boarding Issue Warning Badge (Screen 7)
class BoardingIssueBadge extends StatelessWidget {
  const BoardingIssueBadge({super.key});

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
        child: Icon(Icons.warning_amber_rounded,
            size: 46, color: p.statusWarningText),
      ),
    );
  }
}

/// 6. Safe Reach Security Shield Badge (Screen 11)
class SafeReachShieldBadge extends StatelessWidget {
  const SafeReachShieldBadge({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      width: 88,
      height: 88,
      decoration: BoxDecoration(
        color: p.brandContainer,
        shape: BoxShape.circle,
        border: Border.all(color: p.brand),
      ),
      child: Center(
        child: Icon(Icons.shield_outlined, size: 48, color: p.accent),
      ),
    );
  }
}

/// 7. Post Trip Finish Graphic (Screen 12)
class PostTripFinishGraphic extends StatelessWidget {
  const PostTripFinishGraphic({super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      width: 140,
      height: 90,
      decoration: BoxDecoration(
        color: p.brandContainer,
        borderRadius: BorderRadius.circular(24),
      ),
      child: Stack(
        alignment: Alignment.center,
        children: [
          Icon(
            Icons.directions_car_filled_rounded,
            size: 58,
            color: p.accent,
          ),
          Positioned(
            right: 20,
            top: 8,
            child: Icon(
              Icons.sports_score_rounded,
              size: 28,
              color: p.textPrimary,
            ),
          ),
        ],
      ),
    );
  }
}
