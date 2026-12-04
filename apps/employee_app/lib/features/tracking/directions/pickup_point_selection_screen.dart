import 'package:flutter/material.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'package:provider/provider.dart';

import '../../../shared/components/components.dart';
import '../../../shared/components/map/employee_map_canvas.dart';
import '../../../state/employee_data_provider.dart';
import '../../../theme/app_colors.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../../../theme/employee_palette.dart';

class PickupPointSelectionScreen extends StatefulWidget {
  const PickupPointSelectionScreen({super.key});

  @override
  State<PickupPointSelectionScreen> createState() =>
      _PickupPointSelectionScreenState();
}

class _PickupPointSelectionScreenState
    extends State<PickupPointSelectionScreen> {
  final _addressController = TextEditingController();
  final _landmarkController = TextEditingController();
  LatLng? _selectedPoint;
  bool _loading = true;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadPickupLocation();
  }

  @override
  void dispose() {
    _addressController.dispose();
    _landmarkController.dispose();
    super.dispose();
  }

  Future<void> _loadPickupLocation() async {
    try {
      final data = context.read<EmployeeDataProvider>();
      final profile = data.profile ?? await data.loadProfile();
      final pickup = profile?['defaultPickupLocation'] as Map?;
      final office = profile?['office'] as Map?;
      final pickupLatitude = _coordinate(pickup?['latitude']);
      final pickupLongitude = _coordinate(pickup?['longitude']);
      final officeLatitude = _coordinate(office?['latitude']);
      final officeLongitude = _coordinate(office?['longitude']);
      if (!mounted) return;
      setState(() {
        if (pickupLatitude != null &&
            pickupLongitude != null &&
            pickupLatitude.abs() <= 90 &&
            !(pickupLatitude == 0 && pickupLongitude == 0)) {
          _selectedPoint = LatLng(pickupLatitude, pickupLongitude);
        } else if (officeLatitude != null &&
            officeLongitude != null &&
            officeLatitude.abs() <= 90 &&
            !(officeLatitude == 0 && officeLongitude == 0)) {
          _selectedPoint = LatLng(officeLatitude, officeLongitude);
        }
        _addressController.text = pickup?['addressText']?.toString() ?? '';
        _landmarkController.text = pickup?['landmark']?.toString() ?? '';
        _loading = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error.toString().replaceFirst('Exception: ', '');
        _loading = false;
      });
    }
  }

  double? _coordinate(dynamic value) {
    if (value is! num) return null;
    final coordinate = value.toDouble();
    if (!coordinate.isFinite || coordinate.abs() > 180) return null;
    return coordinate;
  }

  Future<void> _save() async {
    final address = _addressController.text.trim();
    final selectedPoint = _selectedPoint;
    if (address.isEmpty) {
      setState(() => _error = 'Enter a pickup address or area name.');
      return;
    }
    if (selectedPoint == null) {
      setState(() =>
          _error = 'A map location is required to save this pickup point.');
      return;
    }

    setState(() {
      _saving = true;
      _error = null;
    });

    try {
      await context.read<EmployeeDataProvider>().updateProfile(
            homeAddress: address,
            landmark: _landmarkController.text.trim(),
            latitude: selectedPoint.latitude,
            longitude: selectedPoint.longitude,
          );
      if (!mounted) return;
      Navigator.of(context).pop(true);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error.toString().replaceFirst('Exception: ', '');
        _saving = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final palette = EmployeePalette.of(context);

    return Scaffold(
      backgroundColor: palette.background,
      appBar: const EmployeeAppBar(title: 'Select Pickup Point'),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : SafeArea(
              child: Column(
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(
                      AppSpacing.pageHorizontal,
                      AppSpacing.md,
                      AppSpacing.pageHorizontal,
                      AppSpacing.sm,
                    ),
                    child: Text(
                      'Press and hold the pin, then drag it. Or tap the map to move it.',
                      style: AppTypography.small(color: palette.textSecondary),
                    ),
                  ),
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: AppSpacing.pageHorizontal,
                      ),
                      child: _selectedPoint == null
                          ? Container(
                              width: double.infinity,
                              decoration: BoxDecoration(
                                color: palette.surfaceElevated,
                                borderRadius: BorderRadius.circular(16),
                              ),
                              child: Center(
                                child: Padding(
                                  padding: const EdgeInsets.all(AppSpacing.xl),
                                  child: Text(
                                    'Map coordinates are unavailable. Add a location to your profile or office to enable map selection.',
                                    textAlign: TextAlign.center,
                                    style: AppTypography.small(
                                      color: palette.textSecondary,
                                    ),
                                  ),
                                ),
                              ),
                            )
                          : EmployeeMapCanvas(
                              height: double.infinity,
                              markers: [
                                EmployeeMapMarkerSpec(
                                  id: 'selected-pickup',
                                  latitude: _selectedPoint!.latitude,
                                  longitude: _selectedPoint!.longitude,
                                  title: 'Pickup point',
                                  selected: true,
                                  kind: EmployeeMapMarkerKind.pickup,
                                  draggable: true,
                                ),
                              ],
                              onTap: (point) =>
                                  setState(() => _selectedPoint = point),
                              onMarkerDragEnd: (point) =>
                                  setState(() => _selectedPoint = point),
                              borderRadius: 16,
                            ),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(
                      AppSpacing.pageHorizontal,
                      AppSpacing.md,
                      AppSpacing.pageHorizontal,
                      AppSpacing.sm,
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(
                          _selectedPoint == null
                              ? 'Map coordinates unavailable'
                              : 'Pin: ${_selectedPoint!.latitude.toStringAsFixed(6)}, ${_selectedPoint!.longitude.toStringAsFixed(6)}',
                          style: AppTypography.caption(
                            color: palette.textSecondary,
                          ),
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        TextField(
                          controller: _addressController,
                          textCapitalization: TextCapitalization.words,
                          decoration: const InputDecoration(
                            labelText: 'Pickup address or area',
                            border: OutlineInputBorder(),
                          ),
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        TextField(
                          controller: _landmarkController,
                          textCapitalization: TextCapitalization.words,
                          decoration: const InputDecoration(
                            labelText: 'Landmark (optional)',
                            border: OutlineInputBorder(),
                          ),
                        ),
                        if (_error != null) ...[
                          const SizedBox(height: AppSpacing.sm),
                          Text(
                            _error!,
                            style: AppTypography.small(color: AppColors.error),
                          ),
                        ],
                        const SizedBox(height: AppSpacing.md),
                        EmployeePrimaryButton(
                          label: 'Save Pickup Location',
                          icon: Icons.check_rounded,
                          isLoading: _saving,
                          onPressed: _saving ? null : _save,
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
    );
  }
}
