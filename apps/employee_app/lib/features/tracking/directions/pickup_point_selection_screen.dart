import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../shared/components/components.dart';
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
  static const _fallbackCenter = LatLng(17.385, 78.4867);

  final _addressController = TextEditingController();
  final _landmarkController = TextEditingController();
  LatLng _selectedPoint = _fallbackCenter;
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
        if (pickupLatitude != null && pickupLongitude != null) {
          _selectedPoint = LatLng(pickupLatitude, pickupLongitude);
        } else if (officeLatitude != null && officeLongitude != null) {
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
    if (value is! num || !value.toDouble().isFinite) return null;
    return value.toDouble();
  }

  Future<void> _save() async {
    final address = _addressController.text.trim();
    if (address.isEmpty) {
      setState(() => _error = 'Enter a pickup address or area name.');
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
            latitude: _selectedPoint.latitude,
            longitude: _selectedPoint.longitude,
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
                      'Tap the map to place your pickup pin. Pan and zoom to choose the exact location.',
                      style: AppTypography.small(color: palette.textSecondary),
                    ),
                  ),
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: AppSpacing.pageHorizontal,
                      ),
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(16),
                        child: FlutterMap(
                          options: MapOptions(
                            initialCenter: _selectedPoint,
                            initialZoom: 15,
                            onTap: (_, point) =>
                                setState(() => _selectedPoint = point),
                          ),
                          children: [
                            TileLayer(
                              urlTemplate:
                                  'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                              userAgentPackageName: 'com.adhocx.employee',
                            ),
                            MarkerLayer(
                              markers: [
                                Marker(
                                  point: _selectedPoint,
                                  width: 48,
                                  height: 48,
                                  child: const Icon(
                                    Icons.location_pin,
                                    size: 44,
                                    color: AppColors.deepPurple,
                                  ),
                                ),
                              ],
                            ),
                            RichAttributionWidget(
                              attributions: [
                                TextSourceAttribution(
                                  'OpenStreetMap contributors',
                                  onTap: () {
                                    launchUrl(
                                      Uri.parse(
                                        'https://www.openstreetmap.org/copyright',
                                      ),
                                    );
                                  },
                                ),
                              ],
                            ),
                          ],
                        ),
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
                          'Pin: ${_selectedPoint.latitude.toStringAsFixed(6)}, ${_selectedPoint.longitude.toStringAsFixed(6)}',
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
