import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:geolocator/geolocator.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../../repositories/http_employee_rider_repository.dart';
import '../../../routes/app_routes.dart';
import '../../../shared/components/components.dart';
import '../../../shared/components/map/employee_map_canvas.dart';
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
  late final TextEditingController _locationSearch;
  String _selectedReason = 'Moved to a new residence';

  static const _reasonOptions = [
    'Moved to a new residence',
    'Temporary relocation',
    'Correction to registered address',
    'Other',
  ];

  Map<String, dynamic> _summary = const {};
  Object? _loadError;
  bool _loadingSummary = true;
  bool _requesting = false;
  bool _locating = false;
  bool _geocodingAddress = false;
  bool _mapMoving = false;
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
    _locationSearch = TextEditingController();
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
    _locationSearch.dispose();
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
      await _selectPoint(
        LatLng(position.latitude, position.longitude),
        moveCamera: true,
      );
    } catch (error) {
      if (mounted) setState(() => _mapError = error.toString());
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  void _onMapMoveStarted() {
    _addressLookupTimer?.cancel();
    _geocodeRequestId++;
    if (!mounted) return;
    setState(() {
      _mapMoving = true;
      _selectedPoint = null;
      _geocodingAddress = false;
    });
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
      await _selectPoint(selectedPoint, moveCamera: true);
    }
  }

  Future<void> _selectPoint(LatLng point, {bool moveCamera = false}) async {
    if (!mounted) return;
    _addressLookupTimer?.cancel();
    final requestId = ++_geocodeRequestId;
    if (moveCamera && _mapController != null) {
      setState(() {
        _mapCenter = point;
        _selectedPoint = null;
        _mapMoving = true;
        _geocodingAddress = false;
        _mapError = null;
      });
      await _mapController!.animateCamera(
        CameraUpdate.newLatLngZoom(point, 16),
      );
      return;
    }
    for (final field in _autofilledFields) {
      if (!_manuallyEditedFields.contains(field)) {
        _controllerFor(field).clear();
      }
    }
    _autofilledFields.clear();
    setState(() {
      _mapCenter = point;
      _selectedPoint = point;
      _mapMoving = false;
      _geocodingAddress = true;
      _mapError = null;
    });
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
      final locationLabel = [
        address['locality']?.toString(),
        address['city']?.toString(),
        address['state']?.toString(),
      ]
          .whereType<String>()
          .map((part) => part.trim())
          .where((part) => part.isNotEmpty)
          .join(', ');
      if (locationLabel.isNotEmpty) _locationSearch.text = locationLabel;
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

  Future<void> _searchLocation() async {
    final query = _locationSearch.text.trim();
    if (query.length < 3) {
      setState(
          () => _mapError = 'Enter a location with at least 3 characters.');
      return;
    }
    await _geocodeEnteredAddress(query, ++_geocodeRequestId);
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
        _mapMoving ||
        _geocodingAddress ||
        !(_formKey.currentState?.validate() ?? false)) {
      return;
    }
    final details = _details.text.trim();
    final reason =
        details.isEmpty ? _selectedReason : '$_selectedReason: $details';
    setState(() {
      _requesting = true;
      _submitting = true;
    });
    try {
      await context.read<HttpEmployeeRiderRepository>().requestAddressChange(
            requestedAddress: _proposedAddress.fullAddress,
            reason: reason,
          );
      await _refreshSummary();
      if (!mounted) return;
      context.go(AppRoutes.addressRequestSuccess);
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
    String? hintText,
  }) =>
      Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _fieldLabel(label, required: required),
          const SizedBox(height: AppSpacing.xs),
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
            decoration: _inputDecoration(hintText: hintText),
          ),
        ],
      );

  Widget _fieldLabel(String label, {bool required = false}) => RichText(
        text: TextSpan(
          style: AppTypography.caption(
            color: AppColors.textPrimaryLight,
            fontWeight: FontWeight.w600,
          ),
          children: [
            TextSpan(text: label),
            if (required)
              const TextSpan(
                text: ' *',
                style: TextStyle(color: AppColors.error),
              ),
          ],
        ),
      );

  InputDecoration _inputDecoration({String? hintText}) => InputDecoration(
        hintText: hintText,
        filled: true,
        fillColor: Colors.white,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.md,
          vertical: AppSpacing.sm + 2,
        ),
        counterText: '',
        enabledBorder: OutlineInputBorder(
          borderRadius: AppRadius.borderMd,
          borderSide: const BorderSide(color: AppColors.employeeBorder),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: AppRadius.borderMd,
          borderSide: const BorderSide(
            color: AppColors.employeeHeader,
            width: 1.5,
          ),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: AppRadius.borderMd,
          borderSide: const BorderSide(color: AppColors.error),
        ),
        focusedErrorBorder: OutlineInputBorder(
          borderRadius: AppRadius.borderMd,
          borderSide: const BorderSide(color: AppColors.error, width: 1.5),
        ),
      );

  Widget _sectionTitle(IconData icon, String title) => Row(
        children: [
          Icon(icon, size: 20, color: AppColors.employeeHeader),
          const SizedBox(width: AppSpacing.sm),
          Text(
            title,
            style: AppTypography.bodyMedium(
              color: AppColors.textPrimaryLight,
              fontWeight: FontWeight.w700,
            ),
          ),
        ],
      );

  Widget _reasonOption(String reason) {
    final selected = _selectedReason == reason;
    return Padding(
      padding: const EdgeInsets.only(top: AppSpacing.sm),
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          borderRadius: AppRadius.borderMd,
          onTap: () => setState(() => _selectedReason = reason),
          child: Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.md,
              vertical: AppSpacing.sm + 2,
            ),
            decoration: BoxDecoration(
              color: selected ? AppColors.employeeTint : Colors.white,
              borderRadius: AppRadius.borderMd,
              border: Border.all(
                color: selected
                    ? AppColors.employeeHeader
                    : AppColors.employeeBorder,
              ),
            ),
            child: Row(
              children: [
                Icon(
                  selected
                      ? Icons.radio_button_checked_rounded
                      : Icons.radio_button_unchecked_rounded,
                  size: 20,
                  color: selected
                      ? AppColors.employeeHeader
                      : AppColors.textSecondaryLight,
                ),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: Text(
                    reason,
                    style: AppTypography.small(
                      color: AppColors.textPrimaryLight,
                      fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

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
      backgroundColor: AppColors.employeeBackground,
      appBar: const EmployeeBrandedAppBar(title: 'Address change request'),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
          child: Form(
            key: _formKey,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                FeatureSectionCard(
                  padding: const EdgeInsets.all(AppSpacing.md),
                  borderColor: AppColors.employeeBorder,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _sectionTitle(Icons.home_rounded, 'Current address'),
                      const SizedBox(height: AppSpacing.sm),
                      Text(
                        registeredAddress?.isNotEmpty == true
                            ? registeredAddress!
                            : _loadingSummary
                                ? 'Loading registered address...'
                                : 'No registered address is on file.',
                        style: AppTypography.small(
                          color: p.textPrimary,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.md),
                if (_loadError != null) ...[
                  Text(
                    'Could not load request status: $_loadError',
                    style: AppTypography.small(color: AppColors.error),
                  ),
                  const SizedBox(height: AppSpacing.md),
                ],
                FeatureSectionCard(
                  padding: const EdgeInsets.all(AppSpacing.md),
                  borderColor: AppColors.employeeBorder,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _sectionTitle(
                        Icons.location_on_outlined,
                        'New address details',
                      ),
                      const SizedBox(height: AppSpacing.md),
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              'Choose your location',
                              style: AppTypography.caption(
                                color: p.textSecondary,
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
                              _locating ? 'Locating…' : 'Use my location',
                              style: AppTypography.caption(
                                color: AppColors.employeeHeader,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: AppSpacing.xs),
                      TextField(
                        controller: _locationSearch,
                        textInputAction: TextInputAction.search,
                        onSubmitted: (_) => _searchLocation(),
                        decoration: _inputDecoration(
                          hintText: 'Search for a street, area, or city',
                        ).copyWith(
                          prefixIcon: const Icon(
                            Icons.search_rounded,
                            color: AppColors.employeeHeader,
                          ),
                          suffixIcon: IconButton(
                            tooltip: 'Search location',
                            onPressed:
                                _geocodingAddress ? null : _searchLocation,
                            icon: const Icon(Icons.arrow_forward_rounded),
                          ),
                        ),
                      ),
                      const SizedBox(height: AppSpacing.md),
                      ClipRRect(
                        borderRadius: AppRadius.borderMd,
                        child: SizedBox(
                          height: 184,
                          child: Stack(
                            children: [
                              Positioned.fill(
                                child: EmployeeMapCanvas(
                                  height: 184,
                                  markers: const [],
                                  initialPosition: _mapCenter,
                                  fixedCenterPointer: true,
                                  etaLabel: _selectedPoint == null
                                      ? null
                                      : 'Selected location',
                                  onMapCreated: (controller) =>
                                      _mapController = controller,
                                  onCameraMoveStarted: _onMapMoveStarted,
                                  onCenterPositionChanged: (point) =>
                                      unawaited(_selectPoint(point)),
                                  borderRadius: 0,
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
                        'Move the map beneath the pin to select your new location.',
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
                      if (_mapMoving || _geocodingAddress) ...[
                        const SizedBox(height: AppSpacing.sm),
                        const LinearProgressIndicator(),
                      ],
                      const SizedBox(height: AppSpacing.lg),
                      _field(
                        _house,
                        'Flat / house / building details',
                        required: true,
                        hintText: 'e.g. Flat 202, Green Apartments',
                        field: 'house',
                      ),
                      const SizedBox(height: AppSpacing.md),
                      _field(
                        _building,
                        'Street or road',
                        required: true,
                        hintText: 'Street or road name',
                        field: 'building',
                      ),
                      const SizedBox(height: AppSpacing.md),
                      _field(
                        _locality,
                        'Area or locality',
                        required: true,
                        hintText: 'Area or locality',
                        field: 'locality',
                      ),
                      const SizedBox(height: AppSpacing.md),
                      _field(
                        _landmark,
                        'Landmark',
                        hintText: 'Nearby landmark (optional)',
                        field: 'landmark',
                      ),
                      const SizedBox(height: AppSpacing.md),
                      Row(
                        children: [
                          Expanded(
                            child: _field(
                              _city,
                              'City',
                              required: true,
                              hintText: 'City',
                              field: 'city',
                            ),
                          ),
                          const SizedBox(width: AppSpacing.md),
                          Expanded(
                            child: _field(
                              _state,
                              'State',
                              required: true,
                              hintText: 'State',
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
                        inputFormatters: [
                          FilteringTextInputFormatter.digitsOnly,
                        ],
                        onChanged: (_) => _markFieldManuallyEdited('pin'),
                        validator: (value) {
                          final pin = value?.trim() ?? '';
                          if (pin.isEmpty) return 'PIN Code is required';
                          if (!RegExp(r'^[1-9][0-9]{5}$').hasMatch(pin)) {
                            return 'Enter a valid 6-digit PIN Code';
                          }
                          return null;
                        },
                        decoration: _inputDecoration(hintText: '6-digit PIN'),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.lg),
                FeatureSectionCard(
                  padding: const EdgeInsets.all(AppSpacing.md),
                  borderColor: AppColors.employeeBorder,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _sectionTitle(Icons.edit_note_rounded, 'Reason'),
                      const SizedBox(height: AppSpacing.xs),
                      Text(
                        'Select why you are changing your address.',
                        style: AppTypography.caption(color: p.textSecondary),
                      ),
                      for (final reason in _reasonOptions)
                        _reasonOption(reason),
                      const SizedBox(height: AppSpacing.md),
                      _fieldLabel('Additional details', required: false),
                      const SizedBox(height: AppSpacing.xs),
                      TextFormField(
                        controller: _details,
                        minLines: 2,
                        maxLines: 4,
                        maxLength: 100 - _selectedReason.length - 2,
                        maxLengthEnforcement: MaxLengthEnforcement.enforced,
                        validator: (value) {
                          final maxDetailsLength =
                              100 - _selectedReason.length - 2;
                          if ((value?.trim().length ?? 0) > maxDetailsLength) {
                            return 'Use $maxDetailsLength characters or fewer.';
                          }
                          return null;
                        },
                        decoration: _inputDecoration(
                          hintText: 'Add any helpful context (optional)',
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.md),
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
                      : 'Submit address request',
                  onPressed: hasPending ||
                          _loadingSummary ||
                          _requesting ||
                          _submitting ||
                          _mapMoving ||
                          _geocodingAddress
                      ? null
                      : _submit,
                ),
                const SizedBox(height: AppSpacing.sm),
                Text(
                  'Your current address will remain active until your request is approved.',
                  textAlign: TextAlign.center,
                  style: AppTypography.caption(color: p.textSecondary),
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
