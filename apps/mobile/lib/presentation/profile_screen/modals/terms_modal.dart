import '../../../shared/theme/app_colors.dart';
import 'package:flutter/material.dart';
import '../../../services/auth_service.dart';
import 'about_modal.dart' show kAdhocxOperatorStatement;

class _ModalShell extends StatelessWidget {
  final String title;
  final IconData icon;
  final Color iconColor;
  final Widget child;

  const _ModalShell({
    required this.title,
    required this.icon,
    required this.iconColor,
    required this.child,
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
        border: Border(
          top: BorderSide(
            color: isDark ? AppColors.borderDark : AppColors.borderLight,
            width: 1.2,
          ),
        ),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: isDark ? 0.35 : 0.08),
            blurRadius: 16,
            offset: const Offset(0, -4),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Center(
            child: Container(
              width: 38,
              height: 4,
              margin: const EdgeInsets.only(bottom: 16),
              decoration: BoxDecoration(
                color: isDark ? AppColors.borderDark : AppColors.borderLight,
                borderRadius: BorderRadius.circular(2),
              ),
            ),
          ),
          Row(
            children: [
              Icon(icon, color: iconColor, size: 22),
              const SizedBox(width: 10),
              Text(
                title,
                style: TextStyle(
                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                  fontSize: 17,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
          const SizedBox(height: 18),
          child,
        ],
      ),
    );
  }
}

class TermsModal extends StatelessWidget {
  /// Vendor (business booker) terms instead of driver-partner terms.
  final bool forVendor;
  const TermsModal({super.key, this.forVendor = false});

  @override
  Widget build(BuildContext context) {
    final isFleetDriver = AuthService.instance.currentUser?.isFleetDriver ?? false;
    final driverSections = isFleetDriver
        ? _driverSections
            .where((w) => w is! _TermsSection || w.title != 'Settlement Policy')
            .toList(growable: false)
        : _driverSections;
    return _ModalShell(
      title: 'Terms & Conditions',
      icon: Icons.gavel_rounded,
      iconColor: AppColors.warning,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: forVendor ? _vendorSections : driverSections,
      ),
    );
  }

  static const List<Widget> _vendorSections = [
    _TermsSection(
      title: 'Bookings & Fares',
      body:
          'The fare shown before you confirm is calculated from the road distance between your pickup and drop points and the pickup time (standard or peak hours). The confirmed fare is the amount charged for that booking.',
    ),
    SizedBox(height: 16),
    _TermsSection(
      title: 'Exact Pickup & Drop Points',
      body:
          'You are responsible for placing the pickup and drop pins at the correct gate or entrance. Drivers navigate to the pinned points, and the fare is based on them.',
    ),
    SizedBox(height: 16),
    _TermsSection(
      title: 'Security Escort',
      body:
          'A security escort is optional. When you add one, the escort fee is shown separately and added to the fare before you confirm.',
    ),
    SizedBox(height: 16),
    _TermsSection(
      title: 'Trip OTP',
      body:
          'Share the trip OTP with the assigned driver only at boarding. A trip cannot start or end without the correct OTP.',
    ),
    SizedBox(height: 16),
    _TermsSection(
      title: 'Your Account',
      body:
          'Keep your organisation and contact details accurate. AdhocX may suspend accounts used for fraudulent bookings or misuse of the platform.',
    ),
    SizedBox(height: 16),
    _TermsSection(
      title: 'Operator',
      body: kAdhocxOperatorStatement,
    ),
  ];

  static const List<Widget> _driverSections = [
    _TermsSection(
      title: 'OTP Requirement',
      body:
          'Every trip must be started and ended with a valid OTP provided by the passenger. Trips started or ended without OTP validation are invalid and will not be compensated.',
    ),
    SizedBox(height: 16),
    _TermsSection(
      title: 'Driver Conduct',
      body:
          'Drivers must maintain professional conduct at all times. Use of mobile phone while driving, smoking in the vehicle, or inappropriate behavior towards passengers will result in immediate account suspension.',
    ),
    SizedBox(height: 16),
    _TermsSection(
      title: 'Settlement Policy',
      body:
          'Earnings are credited to your wallet upon trip completion. Withdrawal requests are processed to your linked bank account or UPI ID. The current minimum withdrawal amount is shown in your wallet.',
    ),
    SizedBox(height: 16),
    _TermsSection(
      title: 'Vehicle Compliance',
      body:
          'Your vehicle must have valid commercial insurance, RC, and fitness certificate at all times. AdhocX reserves the right to suspend accounts with expired documents.',
    ),
    SizedBox(height: 16),
    _TermsSection(
      title: 'Trip Acceptance',
      body:
          'Consistent trip decline rates above 30% may result in reduced broadcast priority. Accepting a trip and then cancelling without valid reason may attract penalties.',
    ),
    SizedBox(height: 16),
    _TermsSection(
      title: 'Operator',
      body: kAdhocxOperatorStatement,
    ),
  ];
}

class _TermsSection extends StatelessWidget {
  final String title;
  final String body;
  const _TermsSection({required this.title, required this.body});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: TextStyle(
            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
            fontSize: 14,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 6),
        Text(
          body,
          style: TextStyle(
            color: isDark ? AppColors.textMutedDark : AppColors.textSecondaryLight,
            fontSize: 13,
            height: 1.5,
          ),
        ),
      ],
    );
  }
}
