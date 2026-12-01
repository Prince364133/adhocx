import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../repositories/http_employee_rider_repository.dart';
import '../../../shared/components/components.dart';
import '../../../state/employee_feature_provider.dart';
import '../../../theme/app_colors.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../../../theme/employee_palette.dart';

class ManualTripRequestScreen extends StatefulWidget {
  const ManualTripRequestScreen({super.key});

  @override
  State<ManualTripRequestScreen> createState() =>
      _ManualTripRequestScreenState();
}

class _ManualTripRequestScreenState extends State<ManualTripRequestScreen> {
  final _formKey = GlobalKey<FormState>();
  final _pickup = TextEditingController();
  final _dropoff = TextEditingController();
  final _date = TextEditingController();
  final _time = TextEditingController();
  final _reason = TextEditingController();
  Map<String, dynamic> _summary = const {};
  Object? _loadError;
  bool _loading = true;
  bool _submitting = false;
  bool _didLoad = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_didLoad) {
      _didLoad = true;
      _refresh();
    }
  }

  @override
  void dispose() {
    _pickup.dispose();
    _dropoff.dispose();
    _date.dispose();
    _time.dispose();
    _reason.dispose();
    super.dispose();
  }

  Future<void> _refresh() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final summary = await context
          .read<HttpEmployeeRiderRepository>()
          .getManagerRequestSummary();
      if (!mounted) return;
      setState(() {
        _summary = summary;
        _loading = false;
      });
      context
          .read<EmployeeFeatureProvider>()
          .updateManagerRequestSummary(summary);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loadError = error;
        _loading = false;
      });
    }
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() => _submitting = true);
    try {
      await context.read<HttpEmployeeRiderRepository>().requestManualTrip(
            pickupAddress: _pickup.text.trim(),
            dropoffAddress: _dropoff.text.trim(),
            scheduledDate: _date.text.trim(),
            scheduledTime: _time.text.trim(),
            reason: _reason.text.trim(),
          );
      await _refresh();
      if (!mounted) return;
      _formKey.currentState!.reset();
      _pickup.clear();
      _dropoff.clear();
      _date.clear();
      _time.clear();
      _reason.clear();
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
            content: Text('Manual trip request submitted for manager review.')),
      );
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(error.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  String? _required(String? value, String label) =>
      value == null || value.trim().isEmpty ? '$label is required' : null;

  String? _validateDate(String? value) {
    final required = _required(value, 'Date');
    if (required != null) return required;
    final date = DateTime.tryParse(value!.trim());
    if (date == null ||
        !RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(value.trim()) ||
        date.toIso8601String().substring(0, 10) != value.trim()) {
      return 'Enter a valid date in YYYY-MM-DD format';
    }
    return null;
  }

  String? _validateTime(String? value) {
    final required = _required(value, 'Time');
    if (required != null) return required;
    return RegExp(r'^(?:[01]\d|2[0-3]):[0-5]\d$').hasMatch(value!.trim())
        ? null
        : 'Enter a valid 24-hour time in HH:mm format';
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final requests = (_summary['manualTripRequests'] as List?)
            ?.whereType<Map>()
            .map((item) => Map<String, dynamic>.from(item))
            .toList() ??
        const <Map<String, dynamic>>[];

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeAppBar(title: 'Manual Trip Request'),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: _refresh,
          child: SingleChildScrollView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.all(AppSpacing.pageHorizontal),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Request a Manual Trip',
                  style: AppTypography.h3(
                    color: p.textPrimary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                Text(
                  'Submit the pickup and drop locations, date, time and reason for your manager to review.',
                  style: AppTypography.small(color: p.textSecondary),
                ),
                const SizedBox(height: AppSpacing.lg),
                if (_loadError != null) ...[
                  Text(
                    'Could not load request history: $_loadError',
                    style: AppTypography.small(color: AppColors.error),
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  EmployeeSecondaryButton(label: 'Retry', onPressed: _refresh),
                  const SizedBox(height: AppSpacing.md),
                ],
                Form(
                  key: _formKey,
                  child: Column(
                    children: [
                      TextFormField(
                        controller: _pickup,
                        validator: (value) =>
                            _required(value, 'Pickup location'),
                        decoration:
                            const InputDecoration(labelText: 'Pickup location'),
                      ),
                      const SizedBox(height: AppSpacing.md),
                      TextFormField(
                        controller: _dropoff,
                        validator: (value) => _required(value, 'Drop location'),
                        decoration:
                            const InputDecoration(labelText: 'Drop location'),
                      ),
                      const SizedBox(height: AppSpacing.md),
                      Row(
                        children: [
                          Expanded(
                            child: TextFormField(
                              controller: _date,
                              keyboardType: TextInputType.datetime,
                              validator: _validateDate,
                              decoration: const InputDecoration(
                                labelText: 'Date',
                                hintText: 'YYYY-MM-DD',
                              ),
                            ),
                          ),
                          const SizedBox(width: AppSpacing.md),
                          Expanded(
                            child: TextFormField(
                              controller: _time,
                              keyboardType: TextInputType.datetime,
                              validator: _validateTime,
                              decoration: const InputDecoration(
                                labelText: 'Time',
                                hintText: 'HH:mm',
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: AppSpacing.md),
                      TextFormField(
                        controller: _reason,
                        minLines: 3,
                        maxLines: 5,
                        validator: (value) => _required(value, 'Reason'),
                        decoration: const InputDecoration(labelText: 'Reason'),
                      ),
                      const SizedBox(height: AppSpacing.lg),
                      EmployeePrimaryButton(
                        label: _submitting ? 'Submitting…' : 'Submit Request',
                        icon: Icons.send_rounded,
                        onPressed: _submitting ? null : _submit,
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.xxl),
                Text(
                  'Manual trip request history',
                  style: AppTypography.h4(
                    color: p.textPrimary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                if (_loading && requests.isEmpty)
                  const SizedBox(
                    height: 100,
                    child: Center(child: CircularProgressIndicator()),
                  )
                else if (requests.isEmpty)
                  const EmployeeEmptyState(
                    icon: Icons.directions_car_outlined,
                    title: 'No manual trip requests',
                    description:
                        'Submitted requests and their review status will appear here.',
                  )
                else
                  for (final request in requests) ...[
                    FeatureSectionCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Text(
                                  '${request['scheduledDate'] ?? ''} • ${request['scheduledTime'] ?? ''}',
                                  style: AppTypography.bodyMedium(
                                    color: p.textPrimary,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                              RequestStatusBadge(
                                  status: request['status']?.toString() ??
                                      'PENDING'),
                            ],
                          ),
                          const SizedBox(height: AppSpacing.sm),
                          Text('Pickup: ${request['pickupAddress'] ?? ''}',
                              style:
                                  AppTypography.small(color: p.textSecondary)),
                          Text('Drop: ${request['dropoffAddress'] ?? ''}',
                              style:
                                  AppTypography.small(color: p.textSecondary)),
                          Text('Reason: ${request['reason'] ?? ''}',
                              style:
                                  AppTypography.small(color: p.textSecondary)),
                          if (request['reviewNotes']?.toString().isNotEmpty ==
                              true)
                            Text('Manager notes: ${request['reviewNotes']}',
                                style: AppTypography.small(
                                    color: p.textSecondary)),
                        ],
                      ),
                    ),
                    const SizedBox(height: AppSpacing.sm),
                  ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
