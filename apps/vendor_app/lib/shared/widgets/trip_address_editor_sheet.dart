import 'package:flutter/material.dart';
import 'package:fluttertoast/fluttertoast.dart';
import 'package:go_router/go_router.dart';
import '../../core/utils/app_toast.dart';
import '../../routes/app_routes.dart';
import '../../services/user_service.dart';
import '../../user/requirements/models/cab_cart_item.dart';
import '../../user/requirements/widgets/select_route_sub_bottom_sheet.dart';
import '../theme/app_colors.dart';
import '../theme/app_radius.dart';
import '../theme/app_spacing.dart';
import '../theme/app_typography.dart';

class TripAddressEditorSheet extends StatefulWidget {
  final Map<String, dynamic> trip;
  final Map<String, dynamic>? requirement;

  const TripAddressEditorSheet({
    super.key,
    this.trip = const {},
    this.requirement,
  });

  /// Returns updated trip or requirement map on success, or null if dismissed.
  static Future<Map<String, dynamic>?> show(
    BuildContext context, {
    Map<String, dynamic> trip = const {},
    Map<String, dynamic>? requirement,
  }) {
    return showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      useRootNavigator: true,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => TripAddressEditorSheet(trip: trip, requirement: requirement),
    );
  }

  @override
  State<TripAddressEditorSheet> createState() => _TripAddressEditorSheetState();
}

class _TripAddressEditorSheetState extends State<TripAddressEditorSheet> {
  late String _pickupAddress;
  late double _pickupLat;
  late double _pickupLng;
  late String _dropAddress;
  late double _dropLat;
  late double _dropLng;
  List<StopLocation> _stops = const [];
  int? _selectedRouteDistanceMeters;
  String? _selectedRouteSummary;

  bool _isPreviewLoading = false;
  bool _isSubmitting = false;
  String? _previewError;
  Map<String, dynamic>? _quotePreview;

  bool get _isRequirementMode {
    final tripId = (widget.trip['id'] ?? widget.trip['tripId'])?.toString();
    return (tripId == null || tripId.isEmpty) && widget.requirement != null;
  }

  bool get _isPostOtp {
    if (_isRequirementMode) return false;
    final s = (widget.trip['status'] ?? '').toString().toUpperCase();
    return s == 'IN_PROGRESS' || s == 'STARTED';
  }

  @override
  void initState() {
    super.initState();
    final t = widget.trip;
    final req = widget.requirement ?? (t['requirement'] is Map ? Map<String, dynamic>.from(t['requirement'] as Map) : null);
    final rawPickup = t['pickupLocation'] ?? req?['pickupLocation'];
    final rawDrop = t['dropLocation'] ?? req?['dropLocation'];
    _pickupAddress = ((rawPickup is Map ? rawPickup['address'] : null) ?? t['pickupAddress'] ?? req?['pickupAddress'] ?? '').toString();
    _pickupLat = (((rawPickup is Map ? rawPickup['latitude'] : null) ?? t['pickupLat'] ?? req?['pickupLat']) as num?)?.toDouble() ?? 0.0;
    _pickupLng = (((rawPickup is Map ? rawPickup['longitude'] : null) ?? t['pickupLng'] ?? req?['pickupLng']) as num?)?.toDouble() ?? 0.0;

    _dropAddress = ((rawDrop is Map ? rawDrop['address'] : null) ?? t['dropAddress'] ?? req?['dropAddress'] ?? '').toString();
    _dropLat = (((rawDrop is Map ? rawDrop['latitude'] : null) ?? t['dropLat'] ?? req?['dropLat']) as num?)?.toDouble() ?? 0.0;
    _dropLng = (((rawDrop is Map ? rawDrop['longitude'] : null) ?? t['dropLng'] ?? req?['dropLng']) as num?)?.toDouble() ?? 0.0;

    final rawCustomStops = (t['customRouteStops'] is List ? t['customRouteStops'] as List : const []);
    final rawWaypoints = rawCustomStops.length > 1
        ? rawCustomStops.sublist(0, rawCustomStops.length - 1)
        : (t['waypoints'] is List
            ? t['waypoints'] as List
            : (req?['waypoints'] is List ? req!['waypoints'] as List : const []));
    _stops = rawWaypoints
        .whereType<Map>()
        .map((m) => StopLocation.fromJson(Map<String, dynamic>.from(m)))
        .where((s) => s.address.trim().isNotEmpty || (s.latitude != 0.0 && s.longitude != 0.0))
        .toList();
  }

  Future<void> _pickAddress({required bool isPickup}) async {
    if (isPickup && _isPostOtp) return;

    if (!_isPostOtp && _pickupLat != 0.0 && _dropLat != 0.0) {
      final result = await showModalBottomSheet<Map<String, dynamic>>(
        context: context,
        useRootNavigator: true,
        isScrollControlled: true,
        backgroundColor: Colors.transparent,
        builder: (_) => SelectRouteSubBottomSheet(
          initialPickupAddress: _pickupAddress,
          initialPickupLat: _pickupLat,
          initialPickupLng: _pickupLng,
          initialDropAddress: _dropAddress,
          initialDropLat: _dropLat,
          initialDropLng: _dropLng,
          initialStops: _stops,
          initialSelectedRouteDistanceMeters: _selectedRouteDistanceMeters,
          initialRouteSummary: _selectedRouteSummary,
        ),
      );
      if (result != null && mounted) {
        setState(() {
          _pickupAddress = result['pickupAddress']?.toString() ?? _pickupAddress;
          _pickupLat = (result['pickupLat'] as num?)?.toDouble() ?? _pickupLat;
          _pickupLng = (result['pickupLng'] as num?)?.toDouble() ?? _pickupLng;
          _dropAddress = result['dropAddress']?.toString() ?? _dropAddress;
          _dropLat = (result['dropLat'] as num?)?.toDouble() ?? _dropLat;
          _dropLng = (result['dropLng'] as num?)?.toDouble() ?? _dropLng;
          _selectedRouteDistanceMeters = (result['selectedRouteDistanceMeters'] as num?)?.toInt();
          _selectedRouteSummary = result['selectedRouteSummary']?.toString();
        });
        await _fetchPreview();
      }
      return;
    }

    final picked = await context.push<Map<String, dynamic>>(
      AppRoutes.universalLocationPickerScreen,
      extra: {
        'title': isPickup ? 'Select Pickup Address' : 'Select Destination Address',
        'initialLat': isPickup ? (_pickupLat != 0.0 ? _pickupLat : null) : (_dropLat != 0.0 ? _dropLat : null),
        'initialLng': isPickup ? (_pickupLng != 0.0 ? _pickupLng : null) : (_dropLng != 0.0 ? _dropLng : null),
        'initialAddress': isPickup ? _pickupAddress : _dropAddress,
      },
    );

    if (picked != null && mounted) {
      final lat = (picked['latitude'] as num?)?.toDouble();
      final lng = (picked['longitude'] as num?)?.toDouble();
      final addr = (picked['address'] ?? picked['fullAddress'] ?? '').toString();
      if (lat != null && lng != null && addr.isNotEmpty) {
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
          _selectedRouteDistanceMeters = null;
          _selectedRouteSummary = null;
        });
        await _fetchPreview();
      }
    }
  }

  Future<void> _fetchPreview() async {
    final bool isReq = _isRequirementMode;
    final String? targetId = isReq
        ? (widget.requirement != null ? widget.requirement!['id']?.toString() : null)
        : (widget.trip['id'] ?? widget.trip['tripId'])?.toString();
    if (targetId == null || targetId.isEmpty) return;
    if (_dropLat == 0.0 || _dropLng == 0.0) return;

    setState(() {
      _isPreviewLoading = true;
      _previewError = null;
    });

    try {
      final pickupLoc = !_isPostOtp && _pickupLat != 0.0
          ? {'latitude': _pickupLat, 'longitude': _pickupLng, 'address': _pickupAddress}
          : null;
      final dropLoc = {'latitude': _dropLat, 'longitude': _dropLng, 'address': _dropAddress};
      final res = isReq
          ? await UserService.instance.previewRequirementAddressUpdate(
              targetId,
              pickupLocation: pickupLoc,
              dropLocation: dropLoc,
              selectedRouteDistanceMeters: _selectedRouteDistanceMeters,
              selectedRouteSummary: _selectedRouteSummary,
            )
          : await UserService.instance.previewTripAddressUpdate(
              targetId,
              pickupLocation: pickupLoc,
              dropLocation: dropLoc,
              selectedRouteDistanceMeters: _selectedRouteDistanceMeters,
              selectedRouteSummary: _selectedRouteSummary,
            );
      if (mounted) {
        setState(() {
          _quotePreview = res is Map<String, dynamic> ? res : Map<String, dynamic>.from(res as Map);
          _isPreviewLoading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _previewError = AppToast.cleanErrorMessage(e);
          _isPreviewLoading = false;
        });
      }
    }
  }

  Future<void> _confirmUpdate() async {
    final bool isReq = _isRequirementMode;
    final String? targetId = isReq
        ? (widget.requirement != null ? widget.requirement!['id']?.toString() : null)
        : (widget.trip['id'] ?? widget.trip['tripId'])?.toString();
    if (targetId == null || targetId.isEmpty) return;

    setState(() => _isSubmitting = true);
    try {
      final pickupLoc = !_isPostOtp && _pickupLat != 0.0
          ? {'latitude': _pickupLat, 'longitude': _pickupLng, 'address': _pickupAddress}
          : null;
      final dropLoc = {'latitude': _dropLat, 'longitude': _dropLng, 'address': _dropAddress};
      final updated = isReq
          ? await UserService.instance.updateRequirementAddresses(
              targetId,
              pickupLocation: pickupLoc,
              dropLocation: dropLoc,
              selectedRouteDistanceMeters: _selectedRouteDistanceMeters,
              selectedRouteSummary: _selectedRouteSummary,
            )
          : await UserService.instance.updateTripAddresses(
              targetId,
              pickupLocation: pickupLoc,
              dropLocation: dropLoc,
              selectedRouteDistanceMeters: _selectedRouteDistanceMeters,
              selectedRouteSummary: _selectedRouteSummary,
            );
      if (mounted) {
        Fluttertoast.showToast(
          msg: 'Addresses & fare updated successfully!',
          backgroundColor: AppColors.primary,
        );
        Navigator.of(context).pop(
          updated is Map<String, dynamic> ? updated : Map<String, dynamic>.from(updated as Map),
        );
      }
    } catch (e) {
      if (mounted) {
        setState(() => _isSubmitting = false);
        AppToast.showError(e, context: context);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final quote = _quotePreview;
    final num prevPrice = quote?['previousVendorPriceRupees'] as num? ?? 0;
    final num newPrice = quote?['newVendorPriceRupees'] as num? ?? 0;
    final num delta = quote?['walletDeltaRupees'] as num? ?? 0;
    final num displayedKm = quote?['displayedKm'] as num? ?? 0;
    final bool hasBalance = quote?['hasSufficientBalance'] != false;
    final num shortfall = quote?['shortfallRupees'] as num? ?? 0;

    return Container(
      padding: EdgeInsets.fromLTRB(AppSpacing.lg, AppSpacing.md, AppSpacing.lg, AppSpacing.lg + MediaQuery.of(context).viewInsets.bottom),
      decoration: BoxDecoration(
        color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.xl)),
      ),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(color: AppColors.slate400, borderRadius: BorderRadius.circular(2)),
              ),
            ),
            const SizedBox(height: AppSpacing.md),
            Text(
              _isRequirementMode ? 'Update Booking Addresses & Route' : 'Update Trip Addresses & Route',
              style: AppTypography.h3(
                color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                fontWeight: FontWeight.bold,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              _isPostOtp
                  ? 'Pickup is locked after OTP verification. Update the destination below to recalculate distance & fare automatically.'
                  : (_isRequirementMode
                      ? 'Edit pickup or destination address before a cab is assigned. Your prepaid wallet adjusts and nearby dispatch refreshes automatically.'
                      : 'Edit pickup or destination address. Your prepaid wallet adjusts automatically based on rate cards.'),
              style: AppTypography.caption(color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight),
            ),
            const SizedBox(height: AppSpacing.md),

            // Pickup Field
            InkWell(
              onTap: _isPostOtp ? null : () => _pickAddress(isPickup: true),
              borderRadius: BorderRadius.circular(AppRadius.md),
              child: Container(
                padding: const EdgeInsets.all(AppSpacing.md),
                decoration: BoxDecoration(
                  color: isDark ? AppColors.bgDark : AppColors.slate100,
                  borderRadius: BorderRadius.circular(AppRadius.md),
                  border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
                ),
                child: Row(
                  children: [
                    Icon(_isPostOtp ? Icons.lock_outline : Icons.my_location_rounded,
                        size: 18, color: _isPostOtp ? AppColors.slate400 : AppColors.success),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            _isPostOtp ? 'Current / Pickup Address (Locked Post-OTP)' : 'Current / Pickup Address',
                            style: AppTypography.caption(color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight),
                          ),
                          Text(_pickupAddress, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                        ],
                      ),
                    ),
                    if (!_isPostOtp) const Icon(Icons.edit_outlined, size: 18, color: AppColors.primary),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 10),

            // Drop Field
            InkWell(
              onTap: () => _pickAddress(isPickup: false),
              borderRadius: BorderRadius.circular(AppRadius.md),
              child: Container(
                padding: const EdgeInsets.all(AppSpacing.md),
                decoration: BoxDecoration(
                  color: isDark ? AppColors.bgDark : AppColors.slate100,
                  borderRadius: BorderRadius.circular(AppRadius.md),
                  border: Border.all(color: AppColors.primary.withValues(alpha: 0.4)),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.pin_drop_rounded, size: 18, color: AppColors.error),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Destination Address (Tap to change)', style: AppTypography.caption(color: AppColors.primary, fontWeight: FontWeight.w600)),
                          Text(_dropAddress, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                        ],
                      ),
                    ),
                    const Icon(Icons.edit_location_alt_outlined, size: 20, color: AppColors.primary),
                  ],
                ),
              ),
            ),

            const SizedBox(height: AppSpacing.md),

            if (_isPreviewLoading)
              const Center(child: Padding(padding: EdgeInsets.all(12), child: CircularProgressIndicator(strokeWidth: 2)))
            else if (_previewError != null)
              Text(_previewError!, style: const TextStyle(color: AppColors.error, fontSize: 12))
            else if (quote != null) ...[
              Container(
                padding: const EdgeInsets.all(AppSpacing.md),
                decoration: BoxDecoration(
                  color: AppColors.primary.withValues(alpha: 0.08),
                  borderRadius: BorderRadius.circular(AppRadius.md),
                  border: Border.all(color: AppColors.primary.withValues(alpha: 0.25)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text('Updated Distance ($displayedKm km)', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                        Text('₹${prevPrice.toStringAsFixed(0)} → ₹${newPrice.toStringAsFixed(0)}',
                            style: const TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: AppColors.primary)),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      delta > 0
                          ? 'Additional ₹${delta.toStringAsFixed(0)} will be deducted from your AdhocX Wallet.'
                          : (delta < 0
                              ? '₹${delta.abs().toStringAsFixed(0)} difference will be refunded to your AdhocX Wallet immediately.'
                              : 'No change in prepaid fare.'),
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: delta > 0 ? AppColors.warning : (delta < 0 ? AppColors.success : AppColors.textMutedLight),
                      ),
                    ),
                    if (!hasBalance) ...[
                      const SizedBox(height: 8),
                      Text(
                        'Insufficient Wallet Balance: need ₹${shortfall.toStringAsFixed(0)} more to cover the fare increase.',
                        style: const TextStyle(color: AppColors.error, fontSize: 12, fontWeight: FontWeight.bold),
                      ),
                    ],
                  ],
                ),
              ),
            ],

            const SizedBox(height: AppSpacing.md),

            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: _isSubmitting ? null : () => Navigator.of(context).pop(null),
                    child: const Text('Cancel'),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: !hasBalance
                      ? ElevatedButton(
                          onPressed: () {
                            Navigator.of(context).pop(null);
                            context.push(AppRoutes.userPaymentsScreen);
                          },
                          style: ElevatedButton.styleFrom(backgroundColor: AppColors.warning, foregroundColor: Colors.white),
                          child: const Text('Top Up Wallet'),
                        )
                      : ElevatedButton(
                          onPressed: (_isSubmitting || _isPreviewLoading || quote == null) ? null : _confirmUpdate,
                          style: ElevatedButton.styleFrom(backgroundColor: AppColors.primary, foregroundColor: Colors.white),
                          child: _isSubmitting
                              ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                              : const Text('Update & Re-price', style: TextStyle(fontWeight: FontWeight.bold)),
                        ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
