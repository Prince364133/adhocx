import 'dart:async';

import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'package:provider/provider.dart';

import '../../../repositories/http_employee_rider_repository.dart';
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
  GoogleMapController? _mapController;
  bool _loading = true;
  bool _saving = false;
  bool _locating = false;
  bool _mapMoving = false;
  bool _geocoding = false;
  bool _manuallyEditedAddress = false;
  bool _manuallyEditedLandmark = false;
  int _geocodeRequestId = 0;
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
            pickupLatitude >= -90 &&
            pickupLatitude <= 90 &&
            pickupLongitude >= -180 &&
            pickupLongitude <= 180 &&
            !(pickupLatitude == 0 && pickupLongitude == 0)) {
          _selectedPoint = LatLng(pickupLatitude, pickupLongitude);
        } else if (officeLatitude != null &&
            officeLongitude != null &&
            officeLatitude >= -90 &&
            officeLatitude <= 90 &&
            officeLongitude >= -180 &&
            officeLongitude <= 180 &&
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
    if (!coordinate.isFinite) return null;
    return coordinate;
  }

  void _onMapMoveStarted() {
    _geocodeRequestId++;
    if (!mounted) return;
    setState(() {
      _mapMoving = true;
      _selectedPoint = null;
      _geocoding = false;
    });
  }

  Future<void> _selectPoint(LatLng point, {bool moveCamera = false}) async {
    if (!mounted) return;
    final repository = context.read<HttpEmployeeRiderRepository>();
    final requestId = ++_geocodeRequestId;
    if (moveCamera && _mapController != null) {
      setState(() {
        _mapMoving = true;
        _selectedPoint = null;
        _geocoding = false;
        _error = null;
      });
      await _mapController!.animateCamera(
        CameraUpdate.newLatLngZoom(point, 16),
      );
      return;
    }
    setState(() {
      _selectedPoint = point;
      _mapMoving = false;
      _geocoding = true;
      _manuallyEditedAddress = false;
      _manuallyEditedLandmark = false;
      _error = null;
    });

    try {
      final result = await repository.reverseGeocodeAddress(
        latitude: point.latitude,
        longitude: point.longitude,
      );
      if (!mounted || requestId != _geocodeRequestId) return;
      final address = [
        result['houseNumber'],
        result['building'],
        result['locality'],
        result['city'],
        result['state'],
        result['pinCode'],
      ]
          .map((part) => part?.toString().trim() ?? '')
          .where((part) => part.isNotEmpty)
          .join(', ');
      if (address.isEmpty) {
        setState(() => _error = 'No address was found for this location.');
      } else {
        if (!_manuallyEditedAddress) _addressController.text = address;
        if (!_manuallyEditedLandmark) {
          _landmarkController.text =
              result['landmark']?.toString().trim() ?? '';
        }
      }
    } catch (error) {
      if (mounted && requestId == _geocodeRequestId) {
        setState(() => _error = 'Could not resolve this location: $error');
      }
    } finally {
      if (mounted && requestId == _geocodeRequestId) {
        setState(() => _geocoding = false);
      }
    }
  }

  Future<void> _useCurrentLocation() async {
    if (_locating) return;
    setState(() {
      _locating = true;
      _error = null;
    });
    try {
      if (!await Geolocator.isLocationServiceEnabled()) {
        throw Exception(
            'Turn on location services to use your current location.');
      }
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (permission == LocationPermission.denied) {
        throw Exception('Location permission was denied.');
      }
      if (permission == LocationPermission.deniedForever) {
        throw Exception(
          'Location permission is disabled. Enable it in device settings.',
        );
      }
      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 15),
        ),
      );
      if (mounted) {
        await _selectPoint(
          LatLng(position.latitude, position.longitude),
          moveCamera: true,
        );
      }
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  Future<void> _save() async {
    final address = _addressController.text.trim();
    final selectedPoint = _selectedPoint;
    if (_mapMoving || _geocoding) {
      setState(
          () => _error = 'Wait for the selected location to finish loading.');
      return;
    }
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
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            'Move the map beneath the fixed centre pin.',
                            style: AppTypography.small(
                              color: palette.textSecondary,
                            ),
                          ),
                        ),
                        TextButton.icon(
                          onPressed: _locating ? null : _useCurrentLocation,
                          icon: _locating
                              ? const SizedBox(
                                  width: 16,
                                  height: 16,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                  ),
                                )
                              : const Icon(Icons.my_location_rounded),
                          label: const Text('Current location'),
                        ),
                      ],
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
                                child: Text(
                                  'Use your current location to start map selection.',
                                  textAlign: TextAlign.center,
                                  style: AppTypography.small(
                                    color: palette.textSecondary,
                                  ),
                                ),
                              ),
                            )
                          : EmployeeMapCanvas(
                              height: double.infinity,
                              markers: const [],
                              initialPosition: _selectedPoint,
                              fixedCenterPointer: true,
                              onMapCreated: (controller) =>
                                  _mapController = controller,
                              onCameraMoveStarted: _onMapMoveStarted,
                              onCenterPositionChanged: (point) =>
                                  unawaited(_selectPoint(point)),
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
                          _mapMoving
                              ? 'Map is moving…'
                              : _selectedPoint == null
                                  ? 'Map coordinates unavailable'
                                  : 'Pin: ${_selectedPoint!.latitude.toStringAsFixed(6)}, ${_selectedPoint!.longitude.toStringAsFixed(6)}',
                          style: AppTypography.caption(
                            color: palette.textSecondary,
                          ),
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        TextField(
                          controller: _addressController,
                          onChanged: (_) => _manuallyEditedAddress = true,
                          textCapitalization: TextCapitalization.words,
                          decoration: const InputDecoration(
                            labelText: 'Pickup address or area',
                            border: OutlineInputBorder(),
                          ),
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        TextField(
                          controller: _landmarkController,
                          onChanged: (_) => _manuallyEditedLandmark = true,
                          textCapitalization: TextCapitalization.words,
                          decoration: const InputDecoration(
                            labelText: 'Landmark (optional)',
                            border: OutlineInputBorder(),
                          ),
                        ),
                        if (_geocoding) ...[
                          const SizedBox(height: AppSpacing.sm),
                          const LinearProgressIndicator(),
                        ],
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
                          onPressed: _saving || _mapMoving || _geocoding
                              ? null
                              : _save,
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
