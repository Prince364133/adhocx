import 'dart:async';

import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

import '../../../repositories/http_employee_rider_repository.dart';
import '../../../shared/components/map/employee_map_canvas.dart';
import '../../../theme/app_radius.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../../../theme/employee_palette.dart';

class AddressLocationPickerScreen extends StatefulWidget {
  const AddressLocationPickerScreen({
    super.key,
    required this.initialPosition,
    required this.repository,
    this.selectedPosition,
  });

  final LatLng initialPosition;
  final LatLng? selectedPosition;
  final HttpEmployeeRiderRepository repository;

  @override
  State<AddressLocationPickerScreen> createState() =>
      _AddressLocationPickerScreenState();
}

class _AddressLocationPickerScreenState
    extends State<AddressLocationPickerScreen> {
  late LatLng? _selectedPosition;
  late final TextEditingController _searchController;
  final FocusNode _searchFocus = FocusNode();
  GoogleMapController? _mapController;
  Timer? _searchTimer;
  bool _locating = false;
  bool _searching = false;
  bool _cameraMoving = false;
  String? _error;
  String? _searchAddress;
  List<Map<String, dynamic>> _suggestions = const [];

  @override
  void initState() {
    super.initState();
    _selectedPosition = widget.selectedPosition;
    _searchController = TextEditingController();
    _searchController.addListener(_onSearchChanged);
    _searchFocus.addListener(_onFocusChanged);
  }

  @override
  void dispose() {
    _searchTimer?.cancel();
    _searchController.removeListener(_onSearchChanged);
    _searchController.dispose();
    _searchFocus.removeListener(_onFocusChanged);
    _searchFocus.dispose();
    super.dispose();
  }

  void _onFocusChanged() {
    if (mounted) setState(() {});
  }

  void _onSearchChanged() {
    _searchTimer?.cancel();
    setState(() {
      _error = null;
      _searchAddress = null;
      _suggestions = const [];
    });
    final query = _searchController.text.trim();
    if (query.length < 3) return;
    _searchTimer =
        Timer(const Duration(milliseconds: 350), _loadSuggestions);
  }

  Future<void> _loadSuggestions() async {
    final query = _searchController.text.trim();
    if (query.length < 3 || _searching) return;
    setState(() => _searching = true);
    try {
      final suggestions =
          await widget.repository.autocompleteAddress(input: query);
      if (mounted) setState(() => _suggestions = suggestions);
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
    } finally {
      if (mounted) setState(() => _searching = false);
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
        throw Exception('Turn on location services.');
      }
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (permission == LocationPermission.denied ||
          permission == LocationPermission.deniedForever) {
        throw Exception('Location permission is required.');
      }
      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 15),
        ),
      );
      await _moveTo(LatLng(position.latitude, position.longitude));
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  Future<void> _moveTo(LatLng point) async {
    setState(() {
      _selectedPosition = point;
      _cameraMoving = false;
    });
    await _mapController?.animateCamera(
      CameraUpdate.newLatLngZoom(point, 16),
    );
  }

  Future<void> _selectSuggestion(Map<String, dynamic> suggestion) async {
    final result = await widget.repository.addressPlaceDetails(
      placeId: suggestion['placeId']?.toString() ?? '',
    );
    final latitude =
        double.tryParse(result['latitude']?.toString() ?? '');
    final longitude =
        double.tryParse(result['longitude']?.toString() ?? '');
    if (latitude == null || longitude == null) return;
    if (!mounted) return;
    setState(() {
      _searchAddress =
          result['formattedAddress']?.toString() ??
          suggestion['description']?.toString();
    });
    await _moveTo(LatLng(latitude, longitude));
  }

  @override
  Widget build(BuildContext context) {
    final palette = EmployeePalette.of(context);
    final topInset = MediaQuery.paddingOf(context).top;
    final query = _searchController.text.trim();
    return Scaffold(
      backgroundColor: palette.background,
      resizeToAvoidBottomInset: false,
      body: Stack(
        fit: StackFit.expand,
        children: [
          EmployeeMapCanvas(
            height: double.infinity,
            markers: const [],
            initialPosition: _selectedPosition ?? widget.initialPosition,
            fixedCenterPointer: true,
            onCameraMoveStarted: () {
              if (mounted) setState(() => _cameraMoving = true);
            },
            onMapCreated: (controller) => _mapController = controller,
            onCenterPositionChanged: (position) {
              if (mounted) {
                setState(() {
                  _selectedPosition = position;
                  _cameraMoving = false;
                });
              }
            },
            borderRadius: 0,
            interactive: true,
          ),
          Positioned(
            top: topInset + 8,
            left: 12,
            right: 12,
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _circleButton(
                  Icons.arrow_back_rounded,
                  () => Navigator.of(context).maybePop(),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Material(
                        color: palette.surface,
                        elevation: 3,
                        borderRadius: AppRadius.borderLg,
                        child: TextField(
                          controller: _searchController,
                          focusNode: _searchFocus,
                          textInputAction: TextInputAction.search,
                          style: AppTypography.body(
                            color: palette.textPrimary,
                          ),
                          decoration: InputDecoration(
                            hintText: 'Search location',
                            prefixIcon:
                                const Icon(Icons.search_rounded),
                            suffixIcon: query.isNotEmpty
                                ? IconButton(
                                    onPressed: _searchController.clear,
                                    icon: const Icon(Icons.close_rounded),
                                  )
                                : null,
                            filled: true,
                            fillColor: palette.surface,
                            border: OutlineInputBorder(
                              borderRadius: AppRadius.borderLg,
                              borderSide: BorderSide.none,
                            ),
                          ),
                        ),
                      ),
                      if (_searchFocus.hasFocus && query.length >= 3)
                        Container(
                          constraints: const BoxConstraints(maxHeight: 260),
                          margin: const EdgeInsets.only(top: 4),
                          decoration: BoxDecoration(
                            color: palette.surface,
                            borderRadius: AppRadius.borderLg,
                            boxShadow: const [
                              BoxShadow(
                                color: Colors.black26,
                                blurRadius: 10,
                                offset: Offset(0, 4),
                              ),
                            ],
                          ),
                          child: _searching
                              ? const Padding(
                                  padding: EdgeInsets.all(AppSpacing.md),
                                  child:
                                      LinearProgressIndicator(),
                                )
                              : _suggestions.isEmpty
                                  ? Padding(
                                      padding:
                                          const EdgeInsets.all(AppSpacing.md),
                                      child: Text(
                                        _error ?? 'No locations found',
                                        style: AppTypography.small(
                                          color: palette.textSecondary,
                                        ),
                                      ),
                                    )
                                  : ListView(
                                      shrinkWrap: true,
                                      padding: EdgeInsets.zero,
                                      children: _suggestions
                                          .map((item) =>
                                              _resultTile(palette, item))
                                          .toList(),
                                    ),
                        ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          Positioned(
            right: 12,
            bottom: 150,
            child: Column(
              children: [
                _circleButton(
                  Icons.add_rounded,
                  () => _mapController?.animateCamera(CameraUpdate.zoomIn()),
                ),
                const SizedBox(height: 8),
                _circleButton(
                  Icons.remove_rounded,
                  () => _mapController?.animateCamera(CameraUpdate.zoomOut()),
                ),
                const SizedBox(height: 12),
                FloatingActionButton(
                  heroTag: 'address-picker-location',
                  mini: true,
                  backgroundColor: palette.surface,
                  foregroundColor: palette.accent,
                  onPressed: _locating ? null : _useCurrentLocation,
                  tooltip: 'Use live location',
                  child: const Icon(Icons.my_location_rounded),
                ),
              ],
            ),
          ),
          _buildConfirmSheet(palette),
        ],
      ),
    );
  }

  Widget _resultTile(EmployeePalette palette, Map<String, dynamic> suggestion) {
    final main = suggestion['mainText']?.toString() ??
        suggestion['description']?.toString() ??
        '';
    final secondary = suggestion['secondaryText']?.toString() ?? '';
    return ListTile(
      leading: const Icon(Icons.location_on_outlined),
      title: Text(
        main,
        style: AppTypography.body(
          color: palette.textPrimary,
          fontWeight: FontWeight.w600,
        ),
      ),
      subtitle: Text(
        secondary,
        maxLines: 2,
        overflow: TextOverflow.ellipsis,
        style: AppTypography.small(color: palette.textSecondary),
      ),
      trailing: const Icon(Icons.north_west_rounded),
      onTap: () async {
        try {
          await _selectSuggestion(suggestion);
        } catch (error) {
          if (mounted) setState(() => _error = error.toString());
        }
      },
    );
  }

  Widget _buildConfirmSheet(EmployeePalette palette) {
    return Align(
      alignment: Alignment.bottomCenter,
      child: Material(
        color: palette.surface,
        elevation: 8,
        child: SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.md),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'Selected location',
                  style: AppTypography.caption(
                    color: palette.accent,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  _searchAddress ??
                      (_selectedPosition == null
                          ? 'Move the map to choose a location'
                          : '${_selectedPosition!.latitude.toStringAsFixed(5)}, ${_selectedPosition!.longitude.toStringAsFixed(5)}'),
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: AppTypography.body(
                    color: palette.textPrimary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: AppSpacing.md),
                FilledButton(
                  onPressed: _selectedPosition == null || _cameraMoving
                      ? null
                      : () => Navigator.of(context).pop(_selectedPosition),
                  child: const Text('Confirm Location'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _circleButton(IconData icon, VoidCallback onPressed) {
    final palette = EmployeePalette.of(context);
    return Material(
      color: palette.surface,
      shape: const CircleBorder(),
      elevation: 3,
      child: IconButton(onPressed: onPressed, icon: Icon(icon)),
    );
  }
}
