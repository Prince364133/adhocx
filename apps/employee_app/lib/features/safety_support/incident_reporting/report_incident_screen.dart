import 'package:flutter/material.dart';
import 'package:adhocx_employee/features/schedule/widgets/schedule_widgets.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/shared/components/trip/trip_widgets.dart';
import '../widgets/incident_form.dart';

class ReportIncidentScreen extends StatefulWidget {
  const ReportIncidentScreen({super.key});

  @override
  State<ReportIncidentScreen> createState() => _ReportIncidentScreenState();
}

class _ReportIncidentScreenState extends State<ReportIncidentScreen> {
  static const _types = [
    'Unsafe or rash driving',
    'Route deviation',
    'Driver misconduct',
    'Vehicle breakdown',
    'Late cab arrival',
    'Other',
  ];
  String _type = _types.first;

  String get _apiCategory {
    switch (_type) {
      case 'Route deviation':
        return 'ROUTE_ISSUE';
      case 'Driver misconduct':
        return 'DRIVER_BEHAVIOR';
      case 'Vehicle breakdown':
        return 'VEHICLE_CONDITION';
      case 'Late cab arrival':
        return 'CAB_DELAY';
      case 'Unsafe or rash driving':
        return 'SAFETY_CONCERN';
      default:
        return 'OTHER';
    }
  }

  @override
  Widget build(BuildContext context) {
    final todayLabel = formatScheduleDayLabel(DateTime.now());
    final data = maybeEmployeeData(context);
    final trip = data?.tripsHistory.isNotEmpty == true
        ? data!.tripsHistory.first
        : (data?.hasActiveTrip == true ? data!.nextTrip : null);
    final tripTitle = trip != null
        ? EmployeeDataProvider.formatDirectionLabel(
            trip['direction']?.toString(),
          )
        : 'Recent Commute Trip';
    final tripSubtitle = trip != null
        ? [
            EmployeeDataProvider.formatDisplayDate(
                trip['shiftDate']?.toString()),
            EmployeeDataProvider.formatDisplayTime(
                trip['plannedEta']?.toString() ??
                    trip['shiftTime']?.toString()),
            trip['vehicleNumber']?.toString() ?? '',
          ].where((part) => part.isNotEmpty).join(' · ')
        : formatScheduleDayLabel(DateTime.now());

    return IncidentFormScreen(
      title: 'Report an incident',
      intro: 'Tell us what happened during your trip.',
      ticketCategory: _apiCategory,
      ticketSubject: 'Incident: $_type',
      ticketPriority: _type == 'Unsafe or rash driving' ? 'HIGH' : 'MEDIUM',
      topFields: (context) => [
        const FormFieldLabel('Incident type *'),
        FormSelectField(
          value: _type,
          options: _types,
          onChanged: (v) => setState(() => _type = v),
        ),
        const SizedBox(height: AppSpacing.lg),
        const FormFieldLabel('Incident date *'),
        FormValueBox(
          icon: null,
          title: todayLabel,
          showChevron: false,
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
      descriptionLabel: 'Description *',
      descriptionHint: 'Describe what happened during your trip...',
      mediaLabel: 'Photos (optional)',
      submitLabel: 'Submit report',
    );
  }
}
