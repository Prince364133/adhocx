import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../../../routes/app_routes.dart';
import '../../../services/location_service.dart';
import '../../../shared/theme/app_colors.dart';
import '../../../shared/theme/app_radius.dart';
import '../../../shared/theme/app_spacing.dart';
import '../../../shared/theme/app_typography.dart';
import '../../../shared/widgets/multi_route_selector_map.dart';
import '../models/cab_cart_item.dart';

/// Pickup and drop selection for one cab. Any two places can be chosen; at most one can
/// optionally be labelled "Office" (a display label only: the price comes from the road distance between them).
class SelectRouteSubBottomSheet extends StatefulWidget {
  final String initialPickupAddress;
  final double initialPickupLat;
  final double initialPickupLng;
  final bool initialPickupIsOffice;
  final String initialDropAddress;
  final double initialDropLat;
  final double initialDropLng;
  final bool initialDropIsOffice;
  final String initialPickupInstructions;
  final String initialDropInstructions;
  final int? initialSelectedRouteDistanceMeters;
  final String? initialRouteSummary;
  final List<StopLocation> initialStops;

  const SelectRouteSubBottomSheet({
    super.key,
    this.initialPickupAddress = '',
    this.initialPickupLat = 0.0,
    this.initialPickupLng = 0.0,
    this.initialPickupIsOffice = false,
    this.initialDropAddress = '',
    this.initialDropLat = 0.0,
    this.initialDropLng = 0.0,
    this.initialDropIsOffice = false,
    this.initialPickupInstructions = '',
    this.initialDropInstructions = '',
    this.initialSelectedRouteDistanceMeters,
    this.initialRouteSummary,
    this.initialStops = const [],
  });

  @override
  State<SelectRouteSubBottomSheet> createState() => _SelectRouteSubBottomSheetState();
}

class _SelectRouteSubBottomSheetState extends State<SelectRouteSubBottomSheet> {
  late String _pickupAddress;
  late double _pickupLat;
  late double _pickupLng;
  late bool _pickupIsOffice;
  late String _dropAddress;
  late double _dropLat;
  late double _dropLng;
  late bool _dropIsOffice;
  late List<StopLocation> _stops;

  static const int _maxIntermediateStops = 10;

  bool _isCalculatingRoute = false;
  String? _routeError;
  double _distanceKm = 0.0;
  int _durationMinutes = 0;
  String _formattedDistance = '';
  String _formattedEta = '';
  int _distanceMeters = 0;
  String? _routeSummary;
  int? _preferredDistanceMeters;
  String? _preferredRouteSummary;
  List<RouteOption> _routeOptions = const [];
  int _selectedRouteIndex = 0;

  bool get _hasPickup => _pickupAddress.isNotEmpty && _pickupLat != 0.0 && _pickupLng != 0.0;
  bool get _hasDrop => _dropAddress.isNotEmpty && _dropLat != 0.0 && _dropLng != 0.0;

  @override
  void initState() {
    super.initState();
    _pickupAddress = widget.initialPickupAddress;
    _pickupLat = widget.initialPickupLat;
    _pickupLng = widget.initialPickupLng;
    _pickupIsOffice = widget.initialPickupIsOffice;
    _dropAddress = widget.initialDropAddress;
    _dropLat = widget.initialDropLat;
    _dropLng = widget.initialDropLng;
    _dropIsOffice = widget.initialDropIsOffice && !_pickupIsOffice;
    _stops = List<StopLocation>.from(widget.initialStops);
    _preferredDistanceMeters = widget.initialSelectedRouteDistanceMeters;
    _preferredRouteSummary = widget.initialRouteSummary?.trim().isNotEmpty == true ? widget.initialRouteSummary!.trim() : null;
    if (_hasPickup && _hasDrop) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _calculateRoute());
    }
  }

  void _applySelectedRoute(RouteOption route, int index) {
    _selectedRouteIndex = index;
    _distanceKm = route.distanceKm;
    _durationMinutes = route.durationMinutes;
    _formattedDistance = route.formattedDistance;
    _formattedEta = route.formattedEta;
    _distanceMeters = route.distanceMeters.round();
    _routeSummary = route.summary.trim().isNotEmpty ? route.summary.trim() : null;
    _preferredDistanceMeters = _distanceMeters > 0 ? _distanceMeters : null;
    _preferredRouteSummary = _routeSummary;
  }

  void _selectRoute(int index) {
    if (index < 0 || index >= _routeOptions.length) return;
    setState(() {
      _applySelectedRoute(_routeOptions[index], index);
    });
  }

  Future<void> _calculateRoute() async {
    if (!_hasPickup || !_hasDrop) return;
    setState(() {
      _isCalculatingRoute = true;
      _routeError = null;
      _routeOptions = const [];
      _selectedRouteIndex = 0;
    });
    try {
      final waypoints = _stops
          .where((s) => s.latitude != 0.0 && s.longitude != 0.0)
          .map((s) => (latitude: s.latitude, longitude: s.longitude))
          .toList();

      // Fetch 2–3 toll-free alternative routes sorted by shortest distance ascending
      final alternatives = await LocationService.instance.fetchAlternativeRoutes(
        startLat: _pickupLat,
        startLng: _pickupLng,
        endLat: _dropLat,
        endLng: _dropLng,
        waypoints: waypoints,
        avoidTolls: true,
      );

      if (!mounted) return;
      if (alternatives.isNotEmpty) {
        final matchIndex = RouteOption.findMatchingAlternativeIndex(
          alternatives,
          targetDistanceMeters: _preferredDistanceMeters,
          targetSummary: _preferredRouteSummary,
        );
        setState(() {
          _routeOptions = alternatives;
          _applySelectedRoute(alternatives[matchIndex], matchIndex);
          _isCalculatingRoute = false;
        });
        return;
      }

      // Fallback when alternative route fetch returned empty
      final res = await LocationService.instance.calculateRoadRoute(
        startLat: _pickupLat,
        startLng: _pickupLng,
        endLat: _dropLat,
        endLng: _dropLng,
        waypoints: waypoints,
      );
      final distance = res.distanceKm;
      final minutes = res.durationMinutes > 0
          ? res.durationMinutes
          : (distance > 0 ? ((distance / 40.0) * 60.0).round().clamp(1, 1440) : 0);
      if (!mounted) return;
      setState(() {
        _distanceKm = distance;
        _durationMinutes = minutes;
        _formattedDistance = distance < 1 ? '${(distance * 1000).round()} m' : '${distance.toStringAsFixed(1)} km';
        _formattedEta = minutes < 60 ? '$minutes mins' : '${minutes ~/ 60}h ${minutes % 60}m';
        _distanceMeters = 0;
        _routeSummary = null;
        _isCalculatingRoute = false;
      });
    } catch (_) {
      // Distance shown here is informational; the price is computed on the server.
      if (!mounted) return;
      setState(() {
        _distanceKm = 0.0;
        _durationMinutes = 0;
        _formattedDistance = '';
        _formattedEta = '';
        _distanceMeters = 0;
        _routeSummary = null;
        _routeOptions = const [];
        _isCalculatingRoute = false;
        _routeError = 'Could not get the road route. The price will be checked when you add the cab.';
      });
    }
  }

  Future<void> _pick({required bool isPickup, bool startOnMap = false}) async {
    final result = await context.push<Map<String, dynamic>>(
      AppRoutes.universalLocationSearchScreen,
      extra: {
        'title': isPickup ? 'Pickup location' : 'Drop location',
        'initialAddress': isPickup ? _pickupAddress : _dropAddress,
        'initialLat': isPickup ? _pickupLat : _dropLat,
        'initialLng': isPickup ? _pickupLng : _dropLng,
        'startOnMap': startOnMap,
      },
    );
    if (result == null || !mounted) return;
    final addr = (result['fullAddress'] as String?) ?? (result['address'] as String?) ?? (result['title'] as String?) ?? '';
    final lat = (result['latitude'] as num?)?.toDouble() ?? 0.0;
    final lng = (result['longitude'] as num?)?.toDouble() ?? 0.0;
    setState(() {
      if (isPickup) {
        _pickupAddress = addr;
        _pickupLat = lat;
        _pickupLng = lng;
      } else {
        _dropAddress = addr;
        _dropLat = lat;
        _dropLng = lng;
      }
      _preferredDistanceMeters = null;
      _preferredRouteSummary = null;
    });
    _calculateRoute();
  }

  void _setOffice({required bool isPickup, required bool isOffice}) {
    setState(() {
      if (isPickup) {
        _pickupIsOffice = isOffice;
        if (isOffice) _dropIsOffice = false;
      } else {
        _dropIsOffice = isOffice;
        if (isOffice) _pickupIsOffice = false;
      }
    });
  }

  Future<void> _addOrEditStop({int? editIndex, bool startOnMap = false}) async {
    if (editIndex == null && _stops.length >= _maxIntermediateStops) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Maximum $_maxIntermediateStops intermediate stops allowed per cab.')),
      );
      return;
    }
    final existing = editIndex != null ? _stops[editIndex] : null;
    final stopNumber = editIndex != null ? editIndex + 1 : _stops.length + 1;
    final result = await context.push<Map<String, dynamic>>(
      AppRoutes.universalLocationSearchScreen,
      extra: {
        'title': 'Stop $stopNumber location',
        if (existing != null) 'initialAddress': existing.address,
        if (existing != null) 'initialLat': existing.latitude,
        if (existing != null) 'initialLng': existing.longitude,
        'startOnMap': startOnMap,
      },
    );
    if (result == null || !mounted) return;
    final addr = (result['fullAddress'] as String?) ??
        (result['address'] as String?) ??
        (result['title'] as String?) ??
        '';
    final lat = (result['latitude'] as num?)?.toDouble() ?? 0.0;
    final lng = (result['longitude'] as num?)?.toDouble() ?? 0.0;
    if (addr.trim().isEmpty || lat == 0.0 || lng == 0.0) return;

    final stop = StopLocation(address: addr.trim(), latitude: lat, longitude: lng);
    setState(() {
      if (editIndex != null) {
        _stops[editIndex] = stop;
      } else {
        _stops.add(stop);
      }
      _preferredDistanceMeters = null;
      _preferredRouteSummary = null;
    });
    _calculateRoute();
  }

  void _removeStop(int index) {
    if (index < 0 || index >= _stops.length) return;
    setState(() {
      _stops.removeAt(index);
      _preferredDistanceMeters = null;
      _preferredRouteSummary = null;
    });
    _calculateRoute();
  }

  void _moveStop(int fromIndex, int toIndex) {
    if (fromIndex < 0 || fromIndex >= _stops.length || toIndex < 0 || toIndex >= _stops.length) {
      return;
    }
    setState(() {
      final item = _stops.removeAt(fromIndex);
      _stops.insert(toIndex, item);
      _preferredDistanceMeters = null;
      _preferredRouteSummary = null;
    });
    _calculateRoute();
  }

  void _swap() {
    setState(() {
      final a = _pickupAddress, la = _pickupLat, lo = _pickupLng, o = _pickupIsOffice;
      _pickupAddress = _dropAddress;
      _pickupLat = _dropLat;
      _pickupLng = _dropLng;
      _pickupIsOffice = _dropIsOffice;
      _dropAddress = a;
      _dropLat = la;
      _dropLng = lo;
      _dropIsOffice = o;
      if (_stops.length > 1) {
        _stops = _stops.reversed.toList();
      }
      _preferredDistanceMeters = null;
      _preferredRouteSummary = null;
    });
    _calculateRoute();
  }

  void _confirm() {
    if (!_hasPickup || !_hasDrop) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please choose both the pickup and the drop location.')),
      );
      return;
    }
    Navigator.pop(context, {
      'pickupAddress': _pickupAddress,
      'pickupLat': _pickupLat,
      'pickupLng': _pickupLng,
      'pickupIsOffice': _pickupIsOffice,
      'dropAddress': _dropAddress,
      'dropLat': _dropLat,
      'dropLng': _dropLng,
      'dropIsOffice': _dropIsOffice,
      'distanceKm': _distanceKm,
      'durationMinutes': _durationMinutes,
      'formattedDistance': _formattedDistance,
      'formattedEta': _formattedEta,
      'distanceMeters': _distanceMeters > 0 ? _distanceMeters : null,
      'routeSummary': _routeSummary,
      'stops': List<StopLocation>.from(_stops),
      'pickupInstructions': widget.initialPickupInstructions,
      'dropInstructions': widget.initialDropInstructions,
    });
  }

  Widget _stopTile(bool isDark, int index, StopLocation stop) {
    final primaryText = isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight;
    final muted = isDark ? AppColors.textMutedDark : AppColors.textMutedLight;
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: isDark ? AppColors.surfaceElevatedDark : Colors.white,
        borderRadius: BorderRadius.circular(AppRadius.md),
        border: Border.all(color: AppColors.warning.withValues(alpha: 0.45)),
      ),
      child: Row(
        children: [
          Container(
            width: 22,
            height: 22,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: AppColors.warning.withValues(alpha: 0.16),
              shape: BoxShape.circle,
            ),
            child: Text(
              '${index + 1}',
              style: const TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.bold,
                color: AppColors.warning,
              ),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: InkWell(
              onTap: () => _addOrEditStop(editIndex: index, startOnMap: false),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'STOP ${index + 1}',
                    style: const TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.bold,
                      color: AppColors.warning,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    stop.address,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: primaryText,
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (_stops.length > 1) ...[
            IconButton(
              icon: Icon(
                Icons.arrow_upward_rounded,
                size: 18,
                color: index > 0 ? primaryText : muted.withValues(alpha: 0.35),
              ),
              tooltip: 'Move up',
              visualDensity: VisualDensity.compact,
              padding: EdgeInsets.zero,
              constraints: const BoxConstraints(minWidth: 28, minHeight: 28),
              onPressed: index > 0 ? () => _moveStop(index, index - 1) : null,
            ),
            IconButton(
              icon: Icon(
                Icons.arrow_downward_rounded,
                size: 18,
                color: index < _stops.length - 1 ? primaryText : muted.withValues(alpha: 0.35),
              ),
              tooltip: 'Move down',
              visualDensity: VisualDensity.compact,
              padding: EdgeInsets.zero,
              constraints: const BoxConstraints(minWidth: 28, minHeight: 28),
              onPressed: index < _stops.length - 1 ? () => _moveStop(index, index + 1) : null,
            ),
          ],
          IconButton(
            icon: const Icon(Icons.pin_drop_rounded, color: Color(0xFFEA4335), size: 19),
            tooltip: 'Pin stop on Map',
            visualDensity: VisualDensity.compact,
            padding: EdgeInsets.zero,
            constraints: const BoxConstraints(minWidth: 28, minHeight: 28),
            onPressed: () => _addOrEditStop(editIndex: index, startOnMap: true),
          ),
          IconButton(
            icon: const Icon(Icons.close_rounded, color: AppColors.error, size: 19),
            tooltip: 'Remove stop',
            visualDensity: VisualDensity.compact,
            padding: EdgeInsets.zero,
            constraints: const BoxConstraints(minWidth: 28, minHeight: 28),
            onPressed: () => _removeStop(index),
          ),
        ],
      ),
    );
  }

  Widget _locationTile({
    required bool isDark,
    required bool isPickup,
    required String address,
    required bool isOffice,
    required ValueChanged<bool> onOfficeChanged,
  }) {
    final primaryText = isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight;
    final muted = isDark ? AppColors.textMutedDark : AppColors.textMutedLight;
    final color = isPickup ? AppColors.success : AppColors.error;
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: isDark ? AppColors.surfaceElevatedDark : Colors.white,
        borderRadius: BorderRadius.circular(AppRadius.md),
        border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: InkWell(
                  onTap: () => _pick(isPickup: isPickup, startOnMap: false),
                  child: Row(
                    children: [
                      Icon(isPickup ? Icons.trip_origin_rounded : Icons.location_on_rounded, color: color, size: 20),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              isPickup
                                  ? 'PICKUP'
                                  : (_stops.isNotEmpty ? 'FINAL DROP' : 'DROP'),
                                style: TextStyle(fontSize: 10, fontWeight: FontWeight.bold, color: color)),
                            const SizedBox(height: 2),
                            Text(
                              address.isNotEmpty ? address : (isPickup ? 'Choose pickup location' : 'Choose drop location'),
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 13,
                                fontWeight: address.isNotEmpty ? FontWeight.w600 : FontWeight.normal,
                                color: address.isNotEmpty ? primaryText : muted,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              IconButton(
                icon: const Icon(Icons.pin_drop_rounded, color: Color(0xFFEA4335), size: 22),
                tooltip: 'Pinpoint on Map',
                onPressed: () => _pick(isPickup: isPickup, startOnMap: true),
              ),
            ],
          ),
          const SizedBox(height: 8),
          // Wrap, not Row: on narrow phones the chip + button would overflow.
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 8,
            runSpacing: 4,
            children: [
              FilterChip(
                label: Text(isOffice ? 'Office' : 'Mark as office', style: const TextStyle(fontSize: 11)),
                avatar: Icon(Icons.business_rounded, size: 14, color: isOffice ? AppColors.primary : muted),
                selected: isOffice,
                onSelected: onOfficeChanged,
                visualDensity: VisualDensity.compact,
              ),
              TextButton.icon(
                onPressed: () => _pick(isPickup: isPickup, startOnMap: true),
                icon: const Icon(Icons.map_outlined, size: 14, color: AppColors.primary),
                label: const Text(
                  'Pin on Map',
                  style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: AppColors.primary),
                ),
                style: TextButton.styleFrom(
                  visualDensity: VisualDensity.compact,
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final muted = isDark ? AppColors.textMutedDark : AppColors.textMutedLight;

    return Material(
      color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
      borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.xl)),
      clipBehavior: Clip.antiAlias,
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.of(context).size.height * 0.88),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Center(
              child: Container(
                width: 44,
                height: 4,
                margin: const EdgeInsets.only(top: 12, bottom: 8),
                decoration: BoxDecoration(
                  color: isDark ? AppColors.slate700 : AppColors.slate300,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md, vertical: 8),
              child: Row(
                children: [
                  Icon(Icons.alt_route_rounded, color: AppColors.primary, size: 22),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Pickup & Drop',
                      style: AppTypography.h4(
                        color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ),
                  IconButton(onPressed: () => Navigator.pop(context), icon: const Icon(Icons.close_rounded), tooltip: 'Close'),
                ],
              ),
            ),
            const Divider(height: 1),
            Flexible(
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(AppSpacing.md),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    _locationTile(
                      isDark: isDark,
                      isPickup: true,
                      address: _pickupAddress,
                      isOffice: _pickupIsOffice,
                      onOfficeChanged: (v) => _setOffice(isPickup: true, isOffice: v),
                    ),
                    const SizedBox(height: 8),
                    if (_stops.isNotEmpty) ...[
                      ...List.generate(_stops.length, (i) => _stopTile(isDark, i, _stops[i])),
                    ],
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        OutlinedButton.icon(
                          onPressed: _stops.length < _maxIntermediateStops
                              ? () => _addOrEditStop()
                              : null,
                          icon: const Icon(Icons.add_location_alt_outlined, size: 16),
                          label: Text(
                            _stops.isEmpty
                                ? 'Add Stop (Multi-Drop)'
                                : 'Add Another Stop (${_stops.length}/$_maxIntermediateStops)',
                            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                          ),
                          style: OutlinedButton.styleFrom(
                            foregroundColor: AppColors.primary,
                            side: BorderSide(color: AppColors.primary.withValues(alpha: 0.5)),
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                            visualDensity: VisualDensity.compact,
                          ),
                        ),
                        IconButton(
                          onPressed: (_hasPickup || _hasDrop) ? _swap : null,
                          icon: const Icon(Icons.swap_vert_rounded),
                          tooltip: 'Swap pickup and drop',
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    _locationTile(
                      isDark: isDark,
                      isPickup: false,
                      address: _dropAddress,
                      isOffice: _dropIsOffice,
                      onOfficeChanged: (v) => _setOffice(isPickup: false, isOffice: v),
                    ),
                    const SizedBox(height: 12),
                    if (_isCalculatingRoute)
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: 16),
                        child: Column(
                          children: [
                            SizedBox(
                              width: 22,
                              height: 22,
                              child: CircularProgressIndicator(strokeWidth: 2.2),
                            ),
                            SizedBox(height: 8),
                            Text(
                              'Finding shortest toll-free routes...',
                              style: TextStyle(fontSize: 12, fontWeight: FontWeight.w500),
                            ),
                          ],
                        ),
                      )
                    else if (_hasPickup && _hasDrop && _routeOptions.isNotEmpty)
                      MultiRouteSelectorMap(
                        pickupLat: _pickupLat,
                        pickupLng: _pickupLng,
                        dropLat: _dropLat,
                        dropLng: _dropLng,
                        pickupAddress: _pickupAddress,
                        dropAddress: _dropAddress,
                        waypoints: _stops,
                        routes: _routeOptions,
                        selectedIndex: _selectedRouteIndex,
                        onSelectRoute: _selectRoute,
                      )
                    else if (_formattedDistance.isNotEmpty)
                      Text('Road distance: $_formattedDistance • about $_formattedEta',
                          style: TextStyle(fontSize: 12, color: muted, fontWeight: FontWeight.w600))
                    else if (_routeError != null)
                      Text(_routeError!, style: const TextStyle(fontSize: 12, color: AppColors.warning)),
                  ],
                ),
              ),
            ),
            SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(AppSpacing.md, 8, AppSpacing.md, AppSpacing.md),
                child: SizedBox(
                  width: double.infinity,
                  child: ElevatedButton(
                    onPressed: (_hasPickup && _hasDrop) ? _confirm : null,
                    style: ElevatedButton.styleFrom(
                      padding: const EdgeInsets.symmetric(vertical: 14),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                    ),
                    child: const Text('Use this route', style: TextStyle(fontWeight: FontWeight.bold)),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
