import 'package:flutter/material.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

import '../../../theme/app_colors.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../../../theme/employee_palette.dart';
import '../../maps/map_env.dart';

/// Semantic role of a marker, used to pick the default pin colour.
enum EmployeeMapMarkerKind { pickup, drop, driver, location }

/// Declarative description of one map marker. Screens supply business data;
/// this widget owns all GoogleMap plumbing (markers, camera, gestures).
class EmployeeMapMarkerSpec {
  final String id;
  final double latitude;
  final double longitude;
  final String title;
  final String? snippet;
  final bool selected;
  final EmployeeMapMarkerKind kind;
  final bool draggable;

  const EmployeeMapMarkerSpec({
    required this.id,
    required this.latitude,
    required this.longitude,
    required this.title,
    this.snippet,
    this.selected = false,
    this.kind = EmployeeMapMarkerKind.location,
    this.draggable = false,
  });
}

/// Shared Google Map surface for the Employee App.
///
/// - Renders real `GoogleMap` tiles on Android/Web when valid coordinates are
///   supplied; an unavailable state is shown when they are not.
/// - Under `flutter test` (no platform-view host), renders a neutral placeholder.
/// - Camera frames all markers on first layout; when [selectedMarkerId]
///   changes, the camera animates to that marker. Marker-id set changes
///   (e.g. a leg change) re-fit the bounds; position-only updates (driver
///   fixes) just move the marker.
class EmployeeMapCanvas extends StatefulWidget {
  final double height;
  final List<EmployeeMapMarkerSpec> markers;
  final String? selectedMarkerId;
  final ValueChanged<String>? onMarkerTap;

  /// Enables pan/zoom/rotate gestures. Card-sized maps usually pass false so
  /// the surrounding scroll view keeps working.
  final bool interactive;

  /// Optional pill badge rendered top-centre (e.g. "ETA 4 min").
  final String? etaLabel;

  /// Called with the tapped coordinate for map-based location selection.
  final ValueChanged<LatLng>? onTap;

  /// Called with the final coordinate when a draggable marker is moved.
  final ValueChanged<LatLng>? onMarkerDragEnd;

  /// Starts a camera at this point when no marker-based initial position exists.
  final LatLng? initialPosition;

  /// Displays a screen-fixed pin and reports the geographic point beneath it
  /// after the camera settles.
  final bool fixedCenterPointer;
  final VoidCallback? onCameraMoveStarted;
  final ValueChanged<LatLng>? onCenterPositionChanged;
  final ValueChanged<GoogleMapController>? onMapCreated;

  /// Corner radius of the map container. Pass 0 for full-bleed maps.
  final double borderRadius;

  const EmployeeMapCanvas({
    super.key,
    required this.height,
    required this.markers,
    this.selectedMarkerId,
    this.onMarkerTap,
    this.interactive = true,
    this.etaLabel,
    this.onTap,
    this.onMarkerDragEnd,
    this.initialPosition,
    this.fixedCenterPointer = false,
    this.onCameraMoveStarted,
    this.onCenterPositionChanged,
    this.onMapCreated,
    this.borderRadius = 18,
  });

  @override
  State<EmployeeMapCanvas> createState() => _EmployeeMapCanvasState();
}

class _EmployeeMapCanvasState extends State<EmployeeMapCanvas> {
  GoogleMapController? _controller;
  String _fittedSignature = '';
  Size _mapSize = Size.zero;

  bool get _isDark => Theme.of(context).brightness == Brightness.dark;

  static bool _isValidPoint(double lat, double lng) =>
      lat.isFinite &&
      lng.isFinite &&
      lat.abs() <= 90 &&
      lng.abs() <= 180 &&
      !(lat == 0 && lng == 0);

  List<EmployeeMapMarkerSpec> get _validMarkers => widget.markers
      .where((m) => _isValidPoint(m.latitude, m.longitude))
      .toList();

  EmployeeMapMarkerSpec? _selectedSpec() {
    final id = widget.selectedMarkerId;
    if (id == null) return null;
    for (final m in _validMarkers) {
      if (m.id == id) return m;
    }
    return null;
  }

  String get _signature =>
      (_validMarkers.map((m) => m.id).toList()..sort()).join('|');

  @override
  void didUpdateWidget(covariant EmployeeMapCanvas oldWidget) {
    super.didUpdateWidget(oldWidget);
    final selectedChanged =
        oldWidget.selectedMarkerId != widget.selectedMarkerId;
    final markersChanged = _signature != _fittedSignature;
    if (selectedChanged) {
      final spec = _selectedSpec();
      if (spec != null) _focusMarker(spec, animate: true);
    } else if (markersChanged) {
      _framePoints(animate: true);
    }
  }

  Future<void> _moveCamera(CameraUpdate update, {bool animate = true}) async {
    final controller = _controller;
    if (controller == null) return;
    try {
      if (animate) {
        await controller.animateCamera(update);
      } else {
        await controller.moveCamera(update);
      }
    } catch (_) {
      // Controller not ready or disposed — the next update retries.
    }
  }

  Future<void> _focusMarker(EmployeeMapMarkerSpec spec, {bool animate = true}) {
    return _moveCamera(
      CameraUpdate.newLatLngZoom(
        LatLng(spec.latitude, spec.longitude),
        16,
      ),
      animate: animate,
    );
  }

  Future<void> _framePoints({bool animate = true}) async {
    final markers = _validMarkers;
    if (widget.fixedCenterPointer) return;
    if (markers.isEmpty) return;
    _fittedSignature = _signature;
    final selected = _selectedSpec();
    if (selected != null) {
      await _focusMarker(selected, animate: animate);
      return;
    }
    if (markers.length == 1) {
      final m = markers.first;
      await _moveCamera(
        CameraUpdate.newLatLngZoom(LatLng(m.latitude, m.longitude), 15),
        animate: animate,
      );
      return;
    }
    var south = 90.0, west = 180.0, north = -90.0, east = -180.0;
    for (final m in markers) {
      south = south < m.latitude ? south : m.latitude;
      north = north > m.latitude ? north : m.latitude;
      west = west < m.longitude ? west : m.longitude;
      east = east > m.longitude ? east : m.longitude;
    }
    await _moveCamera(
      CameraUpdate.newLatLngBounds(
        LatLngBounds(
          southwest: LatLng(south, west),
          northeast: LatLng(north, east),
        ),
        widget.interactive ? 72 : 48,
      ),
      animate: animate,
    );
  }

  Set<Marker> _buildMarkers() {
    final set = <Marker>{};
    final isDark = _isDark;
    for (final spec in _validMarkers) {
      final hue = switch (spec.kind) {
        EmployeeMapMarkerKind.pickup => BitmapDescriptor.hueGreen,
        EmployeeMapMarkerKind.drop => BitmapDescriptor.hueRed,
        EmployeeMapMarkerKind.driver =>
          isDark ? BitmapDescriptor.hueViolet : BitmapDescriptor.hueAzure,
        EmployeeMapMarkerKind.location => spec.selected
            ? (isDark ? BitmapDescriptor.hueViolet : BitmapDescriptor.hueAzure)
            : BitmapDescriptor.hueViolet,
      };
      set.add(
        Marker(
          markerId: MarkerId(spec.id),
          position: LatLng(spec.latitude, spec.longitude),
          icon: BitmapDescriptor.defaultMarkerWithHue(hue),
          infoWindow: InfoWindow(
            title: spec.title,
            snippet: spec.snippet,
          ),
          draggable: spec.draggable,
          onDragEnd: widget.onMarkerDragEnd?.call,
          zIndexInt: spec.selected ? 2 : 1,
          onTap: widget.onMarkerTap == null
              ? null
              : () => widget.onMarkerTap!(spec.id),
        ),
      );
    }
    return set;
  }

  CameraPosition _initialCamera() {
    final markers = _validMarkers;
    if (markers.isEmpty && widget.initialPosition != null) {
      return CameraPosition(target: widget.initialPosition!, zoom: 15);
    }
    if (markers.isEmpty) {
      return const CameraPosition(target: LatLng(0, 0), zoom: 2);
    }
    final lat =
        markers.map((m) => m.latitude).reduce((a, b) => a + b) / markers.length;
    final lng = markers.map((m) => m.longitude).reduce((a, b) => a + b) /
        markers.length;
    return CameraPosition(
      target: LatLng(lat, lng),
      zoom: markers.length == 1 ? 15 : 12,
    );
  }

  Widget _placeholder(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      color: p.surfaceElevated,
      child: Center(
        child: Icon(Icons.map_outlined, size: 36, color: p.textMuted),
      ),
    );
  }

  Widget _buildMap(BuildContext context) {
    if (_validMarkers.isEmpty &&
        widget.initialPosition == null &&
        !widget.fixedCenterPointer) {
      final p = EmployeePalette.of(context);
      return Container(
        color: p.surfaceElevated,
        child: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.location_off_outlined, size: 36, color: p.textMuted),
              const SizedBox(height: AppSpacing.sm),
              Text(
                'Location unavailable',
                style: AppTypography.caption(color: p.textMuted),
              ),
            ],
          ),
        ),
      );
    }
    if (isFlutterTestEnv) {
      return _placeholder(context);
    }
    final interactive = widget.interactive;
    return IgnorePointer(
      ignoring: !interactive,
      child: GoogleMap(
        initialCameraPosition: _initialCamera(),
        markers: _buildMarkers(),
        style: _isDark ? EmployeePalette.darkGoogleMapStyle : null,
        onMapCreated: (controller) {
          _controller = controller;
          widget.onMapCreated?.call(controller);
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (mounted && !widget.fixedCenterPointer) {
              _framePoints(animate: false);
            }
          });
        },
        onTap: widget.onTap,
        onCameraMoveStarted: widget.onCameraMoveStarted,
        onCameraIdle: _onCameraIdle,
        scrollGesturesEnabled: interactive,
        zoomGesturesEnabled: interactive,
        rotateGesturesEnabled: interactive,
        tiltGesturesEnabled: false,
        zoomControlsEnabled: false,
        myLocationEnabled: true,
        myLocationButtonEnabled: false,
        mapToolbarEnabled: false,
        compassEnabled: false,
        buildingsEnabled: true,
      ),
    );
  }

  Future<void> _onCameraIdle() async {
    if (!widget.fixedCenterPointer || _mapSize.isEmpty) return;
    final controller = _controller;
    if (controller == null) return;
    final position = await controller.getLatLng(
      ScreenCoordinate(
        x: (_mapSize.width / 2).round(),
        y: (_mapSize.height / 2).round(),
      ),
    );
    if (mounted) widget.onCenterPositionChanged?.call(position);
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final radius = BorderRadius.circular(widget.borderRadius);
    final showBorder = widget.borderRadius > 0;

    return Container(
      height: widget.height.isFinite ? widget.height : null,
      width: double.infinity,
      decoration: BoxDecoration(
        color: p.neutralSubtle,
        borderRadius: radius,
        border: showBorder ? Border.all(color: p.border) : null,
      ),
      child: ClipRRect(
        borderRadius: radius,
        child: LayoutBuilder(
          builder: (context, constraints) {
            _mapSize = Size(constraints.maxWidth, constraints.maxHeight);
            return Stack(
              fit: StackFit.expand,
              children: [
                _buildMap(context),
                if (widget.fixedCenterPointer)
                  IgnorePointer(
                    child: Center(
                      child: Transform.translate(
                        offset: const Offset(0, -18),
                        child: const Icon(
                          Icons.location_on,
                          size: 40,
                          color: AppColors.employeeHeader,
                        ),
                      ),
                    ),
                  ),
                if (widget.etaLabel != null)
                  Positioned(
                    top: AppSpacing.sm,
                    left: 0,
                    right: 0,
                    child: Center(
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: AppColors.employeeHeader,
                          borderRadius: BorderRadius.circular(14),
                          boxShadow: [
                            BoxShadow(
                              color: AppColors.employeeHeader
                                  .withValues(alpha: 0.35),
                              blurRadius: 8,
                              offset: const Offset(0, 3),
                            ),
                          ],
                        ),
                        child: Text(
                          widget.etaLabel!,
                          style: AppTypography.caption(
                            color: Colors.white,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            );
          },
        ),
      ),
    );
  }
}
