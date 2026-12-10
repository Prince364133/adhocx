import 'package:flutter/material.dart';
import 'package:adhocx_employee/features/schedule/widgets/schedule_widgets.dart';
import 'package:adhocx_employee/shared/components/trip/trip_widgets.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import '../widgets/incident_form.dart';

class RaiseComplaintScreen extends StatefulWidget {
  const RaiseComplaintScreen({super.key});

  @override
  State<RaiseComplaintScreen> createState() => _RaiseComplaintScreenState();
}

class _RaiseComplaintScreenState extends State<RaiseComplaintScreen> {
  static const _categories = [
    'Late cab arrival',
    'Driver behavior',
    'AC / vehicle cleanliness',
    'Billing / roster issue',
    'Safety escort missing',
    'Other concern',
  ];
  String _category = _categories.first;

  String get _apiCategory {
    switch (_category) {
      case 'Driver behavior':
        return 'DRIVER_BEHAVIOR';
      case 'AC / vehicle cleanliness':
        return 'VEHICLE_CONDITION';
      case 'Safety escort missing':
        return 'SAFETY_CONCERN';
      case 'Billing / roster issue':
        return 'BILLING';
      case 'Late cab arrival':
        return 'CAB_DELAY';
      default:
        return 'OTHER';
    }
  }

  @override
  Widget build(BuildContext context) {
    final data = maybeEmployeeData(context);
    final nextTrip = data?.hasActiveTrip == true ? data!.nextTrip : null;
    final tripTitle = nextTrip != null
        ? EmployeeDataProvider.formatDirectionLabel(
            nextTrip['direction']?.toString(),
          )
        : 'Current Commute Roster';
    final tripSubtitle = nextTrip != null
        ? [
            EmployeeDataProvider.formatDisplayDate(
                nextTrip['shiftDate']?.toString()),
            EmployeeDataProvider.formatDisplayTime(
                nextTrip['plannedEta']?.toString() ??
                    nextTrip['shiftTime']?.toString()),
          ].where((s) => s.isNotEmpty).join(' • ')
        : formatScheduleDayLabel(DateTime.now());

    return IncidentFormScreen(
      title: 'Raise a complaint',
      ticketCategory: _apiCategory,
      ticketSubject: 'Complaint: $_category',
      topFields: (context) => [
        const FormFieldLabel('Complaint category *'),
        FormSelectField(
          value: _category,
          options: _categories,
          onChanged: (v) => setState(() => _category = v),
        ),
        const SizedBox(height: AppSpacing.lg),
        const FormFieldLabel('Related trip (optional)'),
        FormValueBox(
          icon: null,
          title: tripTitle,
          subtitle: tripSubtitle,
        ),
        const SizedBox(height: AppSpacing.lg),
      ],
      descriptionLabel: 'Details *',
      descriptionHint: 'Share details of your concern...',
      submitLabel: 'Submit ticket',
    );
  }
}
