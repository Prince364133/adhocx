import 'package:flutter/material.dart';
import 'package:adhocx_employee/shared/components/trip/trip_widgets.dart';
import 'package:adhocx_employee/shared/illustrations/safety_illustrations.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import '../widgets/safety_widgets.dart';

/// Direct phone call to the 24/7 Safety Team via url_launcher `tel:`.
/// The helpline number comes from the organization's configured safety
/// contacts (backend); falls back to the national emergency number 112.
class SafetyTeamCallScreen extends StatefulWidget {
  const SafetyTeamCallScreen({super.key});

  @override
  State<SafetyTeamCallScreen> createState() => _SafetyTeamCallScreenState();
}

class _SafetyTeamCallScreenState extends State<SafetyTeamCallScreen> {
  static const String _nationalEmergency = '112';

  bool _calling = false;
  bool _loading = true;
  String? _helplinePhone;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadHelpline());
  }

  Future<void> _loadHelpline() async {
    final data = maybeEmployeeData(context);
    if (data == null) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    try {
      await data.loadSafetyContacts();
    } catch (_) {
      // Cached contacts (if any) are still used below.
    }
    if (!mounted) return;
    setState(() {
      _helplinePhone = data.primarySafetyContact?['phone']?.toString();
      _loading = false;
    });
  }

  String get _dialNumber =>
      (_helplinePhone != null && _helplinePhone!.isNotEmpty)
          ? _helplinePhone!
          : _nationalEmergency;

  Future<void> _placeCall() async {
    setState(() => _calling = true);
    await dialNumber(_dialNumber);
    if (mounted) setState(() => _calling = false);
  }

  Widget _roundButton({
    required IconData icon,
    required Color color,
    required String label,
    required VoidCallback onTap,
  }) {
    return Semantics(
      button: true,
      label: label,
      excludeSemantics: true,
      child: Material(
        color: color,
        shape: const CircleBorder(),
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.xl),
            child: Icon(icon, size: 32, color: Colors.white),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    void hangUp() => Navigator.of(context).maybePop();

    final hasHelpline = _helplinePhone != null && _helplinePhone!.isNotEmpty;
    final subtitle = _loading
        ? 'Loading safety helpline…'
        : hasHelpline
            ? '24/7 Helpline • $_helplinePhone'
            : 'No organization helpline configured • National emergency $_nationalEmergency';

    return Scaffold(
      backgroundColor: AppColors.slate900,
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.pageHorizontal,
            vertical: AppSpacing.xxxl,
          ),
          child: Column(
            children: [
              const SizedBox(height: AppSpacing.xxxl),
              Text(
                'Safety Team',
                style: AppTypography.h1(color: Colors.white, fontSize: 26),
              ),
              const SizedBox(height: AppSpacing.sm),
              Text(
                _calling ? 'Dialing $_dialNumber…' : subtitle,
                textAlign: TextAlign.center,
                style: AppTypography.body(
                  color: _calling
                      ? AppColors.accentGreenLight
                      : Colors.white.withAlpha(179),
                  fontWeight: FontWeight.w500,
                ),
              ),
              const Spacer(),
              const SafetyCallPulseAvatar(),
              const Spacer(),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                children: [
                  _roundButton(
                    icon: Icons.call_rounded,
                    color: AppColors.success,
                    label: hasHelpline ? 'Call safety team' : 'Call 112',
                    onTap: _loading ? () {} : _placeCall,
                  ),
                  _roundButton(
                    icon: Icons.call_end_rounded,
                    color: AppColors.error,
                    label: 'Close',
                    onTap: hangUp,
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.xxl),
            ],
          ),
        ),
      ),
    );
  }
}
