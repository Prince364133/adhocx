import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';
import '../widgets/safety_widgets.dart';

/// Emergency contacts hub: the employee's personal contacts, the
/// organization's configured safety contacts (backend), and the national
/// emergency fallbacks.
class EmergencyContactsScreen extends StatefulWidget {
  const EmergencyContactsScreen({super.key});

  @override
  State<EmergencyContactsScreen> createState() =>
      _EmergencyContactsScreenState();
}

class _EmergencyContactsScreenState extends State<EmergencyContactsScreen> {
  EmployeeDataProvider? _data;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _data = _readData();
      _data
        ?..loadEmergencyContacts()
         ..loadSafetyContacts();
    });
  }

  EmployeeDataProvider? _readData() {
    try {
      return context.read<EmployeeDataProvider>();
    } catch (_) {
      return null;
    }
  }

  static (IconData, Color) _style(String type) {
    switch (type) {
      case 'security':
        return (Icons.shield_rounded, AppColors.success);
      case 'police':
        return (Icons.local_police_rounded, AppColors.brandOrange);
      case 'medical':
        return (Icons.medical_services_rounded, AppColors.error);
      case 'fire':
        return (Icons.local_fire_department_rounded, AppColors.warning);
      case 'company':
        return (Icons.headset_mic_rounded, AppColors.primary);
      default:
        return (Icons.phone_in_talk_rounded, AppColors.primary);
    }
  }

  /// Maps backend safety-contact categories to the local icon style keys.
  static String _categoryToType(dynamic category) {
    switch ((category ?? '').toString().toUpperCase()) {
      case 'COMPANY':
        return 'company';
      case 'SECURITY':
        return 'security';
      case 'POLICE':
        return 'police';
      case 'MEDICAL':
        return 'medical';
      case 'FIRE':
        return 'fire';
      default:
        return 'other';
    }
  }

  Widget _sectionTitle(EmployeePalette p, String title) {
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.sm),
      child: Text(
        title,
        style: AppTypography.label(
          color: p.textSecondary,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }

  Widget _contactCard(
    BuildContext context, {
    required String name,
    required String phone,
    required String type,
  }) {
    final p = EmployeePalette.of(context);
    final (icon, color) = _style(type);

    return AppCard(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.lg,
        vertical: AppSpacing.md,
      ),
      child: Row(
        children: [
          Container(
            padding: const EdgeInsets.all(AppSpacing.sm + 2),
            decoration: BoxDecoration(
              color: color.withAlpha(p.isDark ? 46 : 31),
              shape: BoxShape.circle,
            ),
            child: Icon(icon, color: color, size: 22),
          ),
          const SizedBox(width: AppSpacing.md + 2),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  name,
                  style: AppTypography.bodyMedium(
                    color: p.textPrimary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  phone,
                  style: AppTypography.small(
                    color: p.textSecondary,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ],
            ),
          ),
          IconButton(
            tooltip: 'Call $name',
            icon: Icon(Icons.call_rounded, color: p.accent),
            onPressed: () => dialNumber(phone),
          ),
        ],
      ),
    );
  }

  Widget _emptyNote(EmployeePalette p, String message) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: AppSpacing.sm),
      child: Text(
        message,
        style: AppTypography.small(color: p.textSecondary),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final data = _data;

    final personal = data?.emergencyContacts ?? const <Map<String, dynamic>>[];
    final org = data?.safetyContacts ?? const <Map<String, dynamic>>[];
    final loading =
        (data?.loadingEmergencyContacts ?? false) ||
        (data?.loadingSafetyContacts ?? false);

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeAppBar(title: 'Emergency Contacts'),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(AppSpacing.xl),
          children: [
            _sectionTitle(p, 'Your Emergency Contacts'),
            if (loading && personal.isEmpty)
              _emptyNote(p, 'Loading your contacts…')
            else if (data?.emergencyContactsError != null && personal.isEmpty)
              _emptyNote(
                p,
                'Could not load your contacts. Pull to refresh or try again later.',
              )
            else if (personal.isEmpty)
              _emptyNote(
                p,
                'No personal emergency contacts yet. Add them from Profile → Manage Contacts.',
              )
            else
              for (final c in personal)
                Padding(
                  padding: const EdgeInsets.only(bottom: AppSpacing.md),
                  child: _contactCard(
                    context,
                    name: c['name']?.toString() ?? '',
                    phone: c['phone']?.toString() ?? '',
                    type: 'other',
                  ),
                ),
            const SizedBox(height: AppSpacing.lg),
            _sectionTitle(p, 'Organization Safety Contacts'),
            if (loading && org.isEmpty)
              _emptyNote(p, 'Loading organization contacts…')
            else if (org.isEmpty)
              _emptyNote(p, 'No organization safety contacts configured.')
            else
              for (final c in org)
                Padding(
                  padding: const EdgeInsets.only(bottom: AppSpacing.md),
                  child: _contactCard(
                    context,
                    name: c['name']?.toString() ?? '',
                    phone: c['phone']?.toString() ?? '',
                    type: _categoryToType(c['category']),
                  ),
                ),
            const SizedBox(height: AppSpacing.lg),
            _sectionTitle(p, 'National Emergency Numbers'),
            for (final contact in kNationalEmergencyContacts)
              Padding(
                padding: const EdgeInsets.only(bottom: AppSpacing.md),
                child: _contactCard(
                  context,
                  name: contact['name'] ?? '',
                  phone: contact['phone'] ?? '',
                  type: contact['type'] ?? '',
                ),
              ),
          ],
        ),
      ),
    );
  }
}
