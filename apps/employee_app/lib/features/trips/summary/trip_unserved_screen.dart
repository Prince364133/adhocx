import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/shared/components/trip/trip_widgets.dart';
import 'package:adhocx_employee/shared/illustrations/trip_illustrations.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';
import '../../safety_support/widgets/safety_widgets.dart';

class TripUnservedScreen extends StatefulWidget {
  const TripUnservedScreen({super.key});

  @override
  State<TripUnservedScreen> createState() => _TripUnservedScreenState();
}

class _TripUnservedScreenState extends State<TripUnservedScreen> {
  static const _nationalEmergency = '112';

  String? _helplinePhone;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadHelpline());
  }

  Future<void> _loadHelpline() async {
    final data = maybeEmployeeData(context);
    if (data == null) return;
    try {
      await data.loadSafetyContacts();
    } catch (_) {
      // Cached contacts (if any) are still used below.
    }
    if (!mounted) return;
    setState(() {
      _helplinePhone = data.primarySafetyContact?['phone']?.toString();
    });
  }

  void _callHelpline() {
    final phone = (_helplinePhone != null && _helplinePhone!.isNotEmpty)
        ? _helplinePhone!
        : _nationalEmergency;
    dialNumber(phone);
  }

  void _showSupportSheet(BuildContext context) {
    AppBottomSheet.show<void>(
      context: context,
      title: '24/7 Corporate Transport Desk',
      child: Builder(
        builder: (sheetContext) {
          final p = EmployeePalette.of(sheetContext);
          final hasHelpline =
              _helplinePhone != null && _helplinePhone!.isNotEmpty;
          return Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Our operations desk has been notified and is coordinating with standby fleets.',
                style: AppTypography.small(color: p.textSecondary),
              ),
              const SizedBox(height: AppSpacing.lg),
              AppCard(
                padding: EdgeInsets.zero,
                child: Material(
                  color: Colors.transparent,
                  child: ListTile(
                    onTap: _callHelpline,
                    leading:
                        Icon(Icons.phone_in_talk_rounded, color: p.accent),
                    title: Text(
                      hasHelpline
                          ? 'Emergency Transport Helpline'
                          : 'National Emergency ($_nationalEmergency)',
                      style: AppTypography.bodyMedium(
                        color: p.textPrimary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    subtitle: Text(
                      hasHelpline ? _helplinePhone! : _nationalEmergency,
                      style: AppTypography.small(color: p.accent),
                    ),
                    trailing: Icon(Icons.call_rounded, color: p.accent),
                  ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return TripStageScaffold(
      title: "Today's Pickup",
      statusLabel: 'Unserved',
      statusVariant: BadgeVariant.delayed,
      children: [
        const SizedBox(height: AppSpacing.xxl),
        const TripUnservedBadge(),
        const SizedBox(height: AppSpacing.xxl),
        const TripHeadline(
          title: 'Trip Not Served',
          subtitle:
              "We couldn't allocate a cab for this trip. Please contact support if you need assistance.",
        ),
        const SizedBox(height: AppSpacing.xxxl + AppSpacing.lg),
        EmployeeSecondaryButton(
          label: 'Contact Support',
          icon: Icons.headset_mic_outlined,
          textColor: p.accent,
          borderColor: p.accent,
          onPressed: () => _showSupportSheet(context),
        ),
        const SizedBox(height: AppSpacing.md),
        EmployeeSecondaryButton(
          label: 'View Schedule',
          icon: Icons.calendar_month_outlined,
          onPressed: () => context.go(AppRoutes.scheduleToday),
        ),
      ],
    );
  }
}
