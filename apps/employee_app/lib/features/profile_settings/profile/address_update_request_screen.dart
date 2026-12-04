import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:geolocator/geolocator.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'package:provider/provider.dart';

import '../../../repositories/http_employee_rider_repository.dart';
import '../../../shared/components/components.dart';
import '../../../shared/maps/map_env.dart';
import '../../../state/employee_feature_provider.dart';
import '../../../theme/app_colors.dart';
import '../../../theme/app_radius.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../../../theme/employee_palette.dart';
import 'address_location_picker_screen.dart';

class AddressUpdateRequestScreen extends StatefulWidget {
  const AddressUpdateRequestScreen({super.key});

  @override
  State<AddressUpdateRequestScreen> createState() =>
      _AddressUpdateRequestScreenState();
}

class _AddressUpdateRequestScreenState
    extends State<AddressUpdateRequestScreen> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _house;
  late final TextEditingController _building;
  late final TextEditingController _locality;
  late final TextEditingController _landmark;
  late final TextEditingController _city;
  late final TextEditingController _state;
  late final TextEditingController _pin;
  late final TextEditingController _details;
  late final TextEditingController _reason;
  Map<String, dynamic> _summary = const {};
  Object? _loadError;
  bool _loadingSummary = true;
  bool _requesting = false;
  bool _locating = false;
  bool _geocodingAddress = false;
  Timer? _addressLookupTimer;
  GoogleMapController? _mapController;
  LatLng _mapCenter = const LatLng(20.5937, 78.9629);
  LatLng? _selectedPoint;
  String? _mapError;
  int _geocodeRequestId = 0;
  final Set<String> _manuallyEditedFields = {};
  final Set<String> _autofilledFields = {};

  @override
  void initState() {
    super.initState();
    _house = TextEditingController();
    _building = TextEditingController();
    _locality = TextEditingController();
    _landmark = TextEditingController();
    _city = TextEditingController();
    _state = TextEditingController();
    _pin = TextEditingController();
    _details = TextEditingController();
    _reason = TextEditingController();
  }

  bool _initialized = false;
  bool _submitting = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_initialized) return;
    _initialized = true;
    _refreshSummary();
    _loadMapCenter();
  }

  @override
  void dispose() {
    _house.dispose();
    _building.dispose();
    _locality.dispose();
    _landmark.dispose();
    _city.dispose();
    _state.dispose();
    _pin.dispose();
    _details.dispose();
    _reason.dispose();
    _addressLookupTimer?.cancel();
    super.dispose();
  }

  EmployeeAddress get _proposedAddress => EmployeeAddress(
        houseNumber: _house.text.trim(),
        building: _building.text.trim(),
        locality: _locality.text.trim(),
        landmark: _landmark.text.trim(),
        city: _city.text.trim(),
        state: _state.text.trim(),
        pinCode: _pin.text.trim(),
        additionalDetails: _details.text.trim(),
      );

  Future<void> _refreshSummary() async {
    setState(() {
      _loadingSummary = true;
      _loadError = null;
    });
    try {
      final summary = await context
          .read<HttpEmployeeRiderRepository>()
          .getManagerRequestSummary();
      if (!mounted) return;
      setState(() {
        _summary = summary;
        _loadingSummary = false;
      });
      context
          .read<EmployeeFeatureProvider>()
          .updateManagerRequestSummary(summary);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loadError = error;
        _loadingSummary = false;
      });
    }
  }

  Future<void> _loadMapCenter() async {
    try {
      final profile =
          await context.read<HttpEmployeeRiderRepository>().getProfile();
      final pickup = profile['defaultPickupLocation'];
      final office = profile['office'];
      final location = pickup is Map ? pickup : office;
      if (location is! Map) return;
      final latitude = double.tryParse(location['latitude']?.toString() ?? '');
      final longitude =
          double.tryParse(location['longitude']?.toString() ?? '');
      if (latitude == null ||
          longitude == null ||
          latitude < -90 ||
          latitude > 90 ||
          longitude < -180 ||
          longitude > 180) {
        return;
      }
      final center = LatLng(latitude, longitude);
      if (!mounted) return;
      setState(() => _mapCenter = center);
      await _mapController?.animateCamera(
        CameraUpdate.newLatLngZoom(center, 16),
      );
    } catch (error) {
      if (mounted) {
        setState(() => _mapError = 'Could not load map location: $error');
      }
    }
  }

  Future<void> _useCurrentLocation() async {
    if (_locating) return;
    setState(() {
      _locating = true;
      _mapError = null;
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
          'Location permission is disabled. Enable it in your device settings.',
        );
      }
      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 15),
        ),
      );
      if (!mounted) return;
      await _selectPoint(LatLng(position.latitude, position.longitude));
    } catch (error) {
      if (mounted) setState(() => _mapError = error.toString());
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  void _onMapTap(LatLng point) {
    unawaited(_selectPoint(point));
  }

  Future<void> _openFullMap() async {
    final selectedPoint = await Navigator.of(context).push<LatLng>(
      MaterialPageRoute(
        fullscreenDialog: true,
        builder: (_) => AddressLocationPickerScreen(
          initialPosition: _mapCenter,
          selectedPosition: _selectedPoint,
        ),
      ),
    );
    if (selectedPoint != null && mounted) {
      await _selectPoint(selectedPoint);
    }
  }

  Future<void> _selectPoint(LatLng point) async {
    if (!mounted) return;
    _addressLookupTimer?.cancel();
    final requestId = ++_geocodeRequestId;
    for (final field in _autofilledFields) {
      if (!_manuallyEditedFields.contains(field)) {
        _controllerFor(field).clear();
      }
    }
    _autofilledFields.clear();
    setState(() {
      _selectedPoint = point;
      _geocodingAddress = true;
      _mapError = null;
    });
    unawaited(
      _mapController?.animateCamera(CameraUpdate.newLatLngZoom(point, 16)) ??
          Future<void>.value(),
    );

    try {
      final address = await context
          .read<HttpEmployeeRiderRepository>()
          .reverseGeocodeAddress(
            latitude: point.latitude,
            longitude: point.longitude,
          );
      if (!mounted || requestId != _geocodeRequestId) return;
      const fields = <String, String>{
        'house': 'houseNumber',
        'building': 'building',
        'locality': 'locality',
        'landmark': 'landmark',
        'city': 'city',
        'state': 'state',
        'pin': 'pinCode',
      };
      for (final entry in fields.entries) {
        if (_manuallyEditedFields.contains(entry.key)) continue;
        final value = address[entry.value]?.toString().trim() ?? '';
        if (value.isEmpty) continue;
        _controllerFor(entry.key).text = value;
        _autofilledFields.add(entry.key);
      }
    } catch (error) {
      if (mounted && requestId == _geocodeRequestId) {
        setState(() => _mapError = 'Could not find address details: $error');
      }
    } finally {
      if (mounted && requestId == _geocodeRequestId) {
        setState(() => _geocodingAddress = false);
      }
    }
  }

  void _scheduleAddressLookup() {
    _addressLookupTimer?.cancel();
    final requestId = ++_geocodeRequestId;
    final query = [
      _house.text,
      _building.text,
      _locality.text,
      _landmark.text,
      _city.text,
      _state.text,
      _pin.text,
    ].map((part) => part.trim()).where((part) => part.isNotEmpty).join(', ');
    final hasValidPin = RegExp(r'^[1-9][0-9]{5}$').hasMatch(_pin.text.trim());
    final hasAddressPart = [
      _building.text,
      _locality.text,
      _landmark.text,
      _city.text,
      _state.text,
    ].any((part) => part.trim().length >= 4);
    final hasHouseAddress = _house.text.trim().length >= 6;

    if (query.length < 3 ||
        (!hasValidPin && !hasAddressPart && !hasHouseAddress)) {
      if (_geocodingAddress) {
        setState(() => _geocodingAddress = false);
      }
      return;
    }

    setState(() => _geocodingAddress = true);
    _addressLookupTimer = Timer(const Duration(milliseconds: 700), () {
      unawaited(_geocodeEnteredAddress(query, requestId));
    });
  }

  Future<void> _geocodeEnteredAddress(String query, int requestId) async {
    if (!mounted || requestId != _geocodeRequestId) return;
    setState(() {
      _geocodingAddress = true;
      _mapError = null;
    });
    try {
      final result = await context
          .read<HttpEmployeeRiderRepository>()
          .geocodeAddress(address: query);
      if (!mounted || requestId != _geocodeRequestId) return;
      final latitude = double.tryParse(result['latitude']?.toString() ?? '');
      final longitude = double.tryParse(result['longitude']?.toString() ?? '');
      if (latitude == null ||
          longitude == null ||
          latitude < -90 ||
          latitude > 90 ||
          longitude < -180 ||
          longitude > 180) {
        throw const FormatException(
            'Address lookup returned invalid coordinates');
      }
      final point = LatLng(latitude, longitude);
      setState(() {
        _mapCenter = point;
        _selectedPoint = point;
      });
      await _mapController?.animateCamera(
        CameraUpdate.newLatLngZoom(point, 16),
      );
    } catch (error) {
      if (mounted && requestId == _geocodeRequestId) {
        setState(() => _mapError = 'Could not locate entered address: $error');
      }
    } finally {
      if (mounted && requestId == _geocodeRequestId) {
        setState(() => _geocodingAddress = false);
      }
    }
  }

  TextEditingController _controllerFor(String field) {
    switch (field) {
      case 'house':
        return _house;
      case 'building':
        return _building;
      case 'locality':
        return _locality;
      case 'landmark':
        return _landmark;
      case 'city':
        return _city;
      case 'state':
        return _state;
      case 'pin':
        return _pin;
      default:
        throw ArgumentError.value(field, 'field', 'Unknown address field');
    }
  }

  void _markFieldManuallyEdited(String field) {
    _manuallyEditedFields.add(field);
    _autofilledFields.remove(field);
    _scheduleAddressLookup();
  }

  Future<void> _submit() async {
    if (_submitting ||
        _requesting ||
        _geocodingAddress ||
        !_formKey.currentState!.validate()) {
      return;
    }
    setState(() {
      _requesting = true;
      _submitting = true;
    });
    try {
      await context.read<HttpEmployeeRiderRepository>().requestAddressChange(
            requestedAddress: _proposedAddress.fullAddress,
            reason: _reason.text.trim(),
          );
      await _refreshSummary();
      if (!mounted) return;
      Navigator.of(context).pop(true);
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(error.toString())),
        );
      }
    } finally {
      if (mounted) {
        setState(() {
          _requesting = false;
          _submitting = false;
        });
      }
    }
  }

  Widget _field(
    TextEditingController controller,
    String label, {
    bool required = false,
    TextInputType? keyboardType,
    String? field,
  }) =>
      TextFormField(
        controller: controller,
        keyboardType: keyboardType,
        onChanged:
            field == null ? null : (_) => _markFieldManuallyEdited(field),
        validator: required
            ? (value) {
                if (value == null || value.trim().isEmpty) {
                  return '$label is required';
                }
                return null;
              }
            : null,
        decoration: InputDecoration(labelText: label),
      );

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final requests =
        (_summary['addressRequests'] as List?)?.whereType<Map>().toList() ??
            const [];
    final hasPending = requests.any(
      (request) => request['status']?.toString().toUpperCase() == 'PENDING',
    );
    final registeredAddress = _summary['registeredAddress']?.toString().trim();

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeAppBar(title: 'Request Address Change'),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(AppSpacing.pageHorizontal),
          child: Form(
            key: _formKey,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Registered address',
                  style: AppTypography.h4(
                    color: p.textPrimary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                FeatureSectionCard(
                  borderColor: p.accent.withAlpha(80),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Icon(Icons.home_rounded, color: p.accent),
                      const SizedBox(width: AppSpacing.md),
                      Expanded(
                        child: Text(
                          registeredAddress?.isNotEmpty == true
                              ? registeredAddress!
                              : _loadingSummary
                                  ? 'Loading registered address...'
                                  : 'No registered address is on file.',
                          style: AppTypography.small(
                            color: p.textPrimary,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.xxl),
                if (_loadError != null) ...[
                  Text(
                    'Could not load request status: $_loadError',
                    style: AppTypography.small(color: AppColors.error),
                  ),
                  const SizedBox(height: AppSpacing.md),
                ],
                Text(
                  'Proposed address',
                  style: AppTypography.h4(
                    color: p.textPrimary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                FeatureSectionCard(
                  child: Column(
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              'Choose your location',
                              style: AppTypography.small(
                                color: p.textPrimary,
                                fontWeight: FontWeight.w700,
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
                            label: Text(
                              _locating ? 'Locating…' : 'Use current location',
                            ),
                          ),
                        ],
                      ),
                      ClipRRect(
                        borderRadius: AppRadius.borderLg,
                        child: SizedBox(
                          height: 220,
                          child: Stack(
                            children: [
                              Positioned.fill(
                                child: isFlutterTestEnv
                                    ? Container(
                                        color: p.surface,
                                        alignment: Alignment.center,
                                        child: const Text('Map preview'),
                                      )
                                    : GoogleMap(
                                        initialCameraPosition: CameraPosition(
                                          target: _mapCenter,
                                          zoom: 13,
                                        ),
                                        onMapCreated: (controller) {
                                          _mapController = controller;
                                        },
                                        onTap: _onMapTap,
                                        markers: _selectedPoint == null
                                            ? const <Marker>{}
                                            : {
                                                Marker(
                                                  markerId: const MarkerId(
                                                    'address-selection',
                                                  ),
                                                  position: _selectedPoint!,
                                                  draggable: true,
                                                  onDragEnd: _onMapTap,
                                                ),
                                              },
                                        mapToolbarEnabled: false,
                                        myLocationButtonEnabled: false,
                                        zoomControlsEnabled: false,
                                      ),
                              ),
                              Positioned(
                                top: AppSpacing.sm,
                                right: AppSpacing.sm,
                                child: Material(
                                  color: p.surface,
                                  shape: const CircleBorder(),
                                  elevation: 3,
                                  child: IconButton(
                                    tooltip: 'Open full map',
                                    onPressed: _openFullMap,
                                    icon:
                                        const Icon(Icons.open_in_full_rounded),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: AppSpacing.xs),
                      Text(
                        'Press and hold the pin, then drag it. You can also tap the map to move it.',
                        style: AppTypography.caption(color: p.textSecondary),
                      ),
                      if (_mapError != null) ...[
                        const SizedBox(height: AppSpacing.sm),
                        Align(
                          alignment: Alignment.centerLeft,
                          child: Text(
                            _mapError!,
                            style: AppTypography.small(color: AppColors.error),
                          ),
                        ),
                      ],
                      if (_geocodingAddress) ...[
                        const SizedBox(height: AppSpacing.sm),
                        const LinearProgressIndicator(),
                      ],
                      const SizedBox(height: AppSpacing.lg),
                      _field(
                        _house,
                        'House / Flat Number',
                        required: true,
                        field: 'house',
                      ),
                      const SizedBox(height: AppSpacing.md),
                      _field(_building, 'Building / Street Name',
                          required: true, field: 'building'),
                      const SizedBox(height: AppSpacing.md),
                      _field(_locality, 'Area / Locality',
                          required: true, field: 'locality'),
                      const SizedBox(height: AppSpacing.md),
                      _field(_landmark, 'Landmark', field: 'landmark'),
                      const SizedBox(height: AppSpacing.md),
                      Row(
                        children: [
                          Expanded(
                            child: _field(
                              _city,
                              'City',
                              required: true,
                              field: 'city',
                            ),
                          ),
                          const SizedBox(width: AppSpacing.md),
                          Expanded(
                            child: _field(
                              _state,
                              'State',
                              required: true,
                              field: 'state',
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: AppSpacing.md),
                      TextFormField(
                        controller: _pin,
                        keyboardType: TextInputType.number,
                        maxLength: 6,
                        onChanged: (_) => _markFieldManuallyEdited('pin'),
                        validator: (value) {
                          final pin = value?.trim() ?? '';
                          if (pin.isEmpty) return 'PIN Code is required';
                          if (!RegExp(r'^[1-9][0-9]{5}$').hasMatch(pin)) {
                            return 'Enter a valid 6-digit PIN Code';
                          }
                          return null;
                        },
                        decoration:
                            const InputDecoration(labelText: 'PIN Code'),
                      ),
                      const SizedBox(height: AppSpacing.sm),
                      TextFormField(
                        controller: _details,
                        maxLines: 3,
                        decoration: const InputDecoration(
                          labelText: 'Additional Address Details',
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.lg),
                TextFormField(
                  controller: _reason,
                  minLines: 3,
                  maxLines: 5,
                  maxLength: 100,
                  maxLengthEnforcement: MaxLengthEnforcement.enforced,
                  validator: (value) {
                    if (value == null || value.trim().length < 10) {
                      return 'Please explain the address change';
                    }
                    if (value.trim().length > 100) {
                      return 'Use 100 characters or fewer';
                    }
                    return null;
                  },
                  decoration: const InputDecoration(
                    labelText: 'Reason for Address Change',
                  ),
                ),
                const SizedBox(height: AppSpacing.xl),
                if (hasPending)
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(AppSpacing.md),
                    margin: const EdgeInsets.only(bottom: AppSpacing.md),
                    decoration: BoxDecoration(
                      color: AppColors.warningContainer,
                      borderRadius: AppRadius.borderLg,
                    ),
                    child: Text(
                      'A pending address request already exists. Its status must be resolved before another request can be submitted.',
                      style: AppTypography.small(
                        color: AppColors.warningText,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                EmployeePrimaryButton(
                  label: (_submitting || _requesting)
                      ? 'Submitting…'
                      : 'Submit Request',
                  icon: Icons.send_rounded,
                  onPressed: hasPending ||
                          _loadingSummary ||
                          _requesting ||
                          _submitting ||
                          _geocodingAddress
                      ? null
                      : _submit,
                ),
                const SizedBox(height: AppSpacing.sm),
                EmployeeSecondaryButton(
                  label: 'Cancel',
                  onPressed: () => Navigator.of(context).maybePop(),
                ),
                const SizedBox(height: AppSpacing.xxl),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
