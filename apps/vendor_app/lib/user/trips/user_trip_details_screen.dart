import 'dart:async';
import 'package:flutter/material.dart';
import 'package:fluttertoast/fluttertoast.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/utils/location_address_utils.dart';
import '../../routes/app_routes.dart';
import '../../services/global_dispatch_overlay_service.dart';
import '../../services/user_service.dart';
import '../../shared/theme/app_colors.dart';
import '../../shared/theme/app_radius.dart';
import '../../shared/theme/app_spacing.dart';
import '../../shared/theme/app_typography.dart';
import '../../shared/widgets/app_primary_button.dart';
import '../../shared/widgets/app_profile_avatar.dart';
import '../../shared/widgets/trip_address_editor_sheet.dart';
import '../../shared/widgets/trip_cancellation_sheet.dart';
import '../../utils/geofence_utils.dart';

enum TripStatusState {
  upcoming,
  assigned,
  enRoute,
  arrived,
  started,
  inProgress,
  completed,
  cancelled,
  noShow,
}

class UserTripDetailsScreen extends StatefulWidget {
  final TripStatusState initialStatus;
  final Map<String, dynamic>? trip;

  const UserTripDetailsScreen({
    super.key,
    this.initialStatus = TripStatusState.assigned,
    this.trip,
  });

  @override
  State<UserTripDetailsScreen> createState() => _UserTripDetailsScreenState();
}

class _UserTripDetailsScreenState extends State<UserTripDetailsScreen> {
  late TripStatusState _currentStatus;
  Map<String, dynamic>? _trip;
  bool _isLoading = true;
  StreamSubscription<Map<String, dynamic>>? _tripRealtimeSub;

  @override
  void initState() {
    super.initState();
    _currentStatus = widget.initialStatus;
    if (widget.trip != null) {
      _trip = widget.trip;
      _isLoading = false;
      _deriveStateFromTrip();
    } else {
      _loadTrip();
    }
    _tripRealtimeSub = GlobalDispatchOverlayService.instance.tripRealtimeStream.listen((evt) {
      if (!mounted) return;
      final activeId = (_trip?['id'] ?? _trip?['tripId'])?.toString();
      if (activeId != null && evt['tripId']?.toString() == activeId) {
        if ((evt['event'] == 'TRIP_GEOFENCE_UPDATE' || evt['event'] == 'POST_OTP_CANCEL_LOCKED' || evt['event'] == 'STOP_REACHED_100M') && _trip != null) {
          setState(() {
            _trip = {
              ..._trip!,
              if (evt['pickupDistanceMeters'] != null) 'pickupDistanceMeters': evt['pickupDistanceMeters'],
              if (evt['dropDistanceMeters'] != null) 'dropDistanceMeters': evt['dropDistanceMeters'],
              if (evt['canVendorCancelPostOtp'] != null) 'canVendorCancelPostOtp': evt['canVendorCancelPostOtp'],
              if (evt['stopStatuses'] != null) 'stopStatuses': evt['stopStatuses'],
              if (evt['customRouteStops'] != null) 'customRouteStops': evt['customRouteStops'],
            };
          });
        } else {
          _refreshCurrentTrip();
        }
      }
    });
  }

  @override
  void dispose() {
    _tripRealtimeSub?.cancel();
    super.dispose();
  }

  Future<void> _refreshCurrentTrip() async {
    final tripId = (_trip?['id'] ?? _trip?['tripId'])?.toString();
    if (tripId == null || tripId.isEmpty) {
      await _loadTrip();
      return;
    }
    try {
      final res = await UserService.instance.getTrip(tripId);
      if (res is Map && mounted) {
        setState(() {
          _trip = Map<String, dynamic>.from(res);
          _deriveStateFromTrip();
        });
      }
    } catch (_) {}
  }

  void _deriveStateFromTrip() {
    final status = _trip?['status'] as String?;
    if (status == 'COMPLETED') _currentStatus = TripStatusState.completed;
    if (status == 'CANCELLED') _currentStatus = TripStatusState.cancelled;
    if (status == 'IN_PROGRESS') _currentStatus = TripStatusState.inProgress;
    if (status == 'ARRIVED') _currentStatus = TripStatusState.arrived;
    if (status == 'ACCEPTED' || status == 'ASSIGNED') _currentStatus = TripStatusState.assigned;
  }

  Future<void> _loadTrip() async {
    setState(() => _isLoading = true);
    try {
      final list = await UserService.instance.getTrips();
      if (list.isNotEmpty && mounted) {
        setState(() {
          _trip = list.first as Map<String, dynamic>;
          _deriveStateFromTrip();
        });
      }
    } catch (_) {
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  void _callDriver(String phone) async {
    final clean = phone.replaceAll(RegExp(r'[^\d+]'), '');
    if (clean.isEmpty) {
      Fluttertoast.showToast(msg: 'Driver contact phone not available');
      return;
    }
    final uri = Uri.parse('tel:$clean');
    try {
      if (await canLaunchUrl(uri)) {
        await launchUrl(uri, mode: LaunchMode.externalApplication);
      } else {
        await launchUrl(uri);
      }
    } catch (_) {
      Fluttertoast.showToast(msg: 'Unable to open phone dialer');
    }
  }

  void _openChatWithDriver(Map<String, dynamic> trip, String driverName, String driverPhone) {
    context.push(AppRoutes.tripChatScreen, extra: {
      'tripId': trip['id'] ?? trip['tripId'],
      'otherPartyName': driverName,
      'otherPartyPhone': driverPhone,
      'otherPartyRole': 'DRIVER',
      'status': trip['status'] ?? 'IN_PROGRESS',
      'trip': trip,
    });
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;

    final trip = _trip ?? {};
    final driver = trip['driver'] as Map<String, dynamic>?;
    final driverUser = driver?['user'] as Map<String, dynamic>?;
    final driverName = driverUser?['fullName'] ?? driver?['fullName'] ?? 'Assigned Driver';
    final driverPhone = driver?['phone'] ?? driverUser?['phone'] ?? trip['driverPhone'] ?? '';
    final vehiclePlate = driver?['vehiclePlate'] ?? trip['vehiclePlate'] ?? '—';
    final vehicleModel = driver?['vehicleModel'] ?? trip['vehicleModel'] ?? trip['vehicleType'] ?? 'Commercial Fleet';
    final tripCode = trip['tripCode'] ?? trip['id'] ?? '—';
    final driverPhoto = (trip['driverPhoto'] ?? driver?['photoUrl'] ?? driver?['profilePhotoUrl'] ?? driverUser?['photoUrl'])?.toString();

    final pickupAddr = LocationAddressUtils.extractAddress(trip, isPickup: true, fallback: '—');
    final dropAddr = LocationAddressUtils.extractAddress(trip, isPickup: false, fallback: '—');
    final fare = trip['agreedRate'] ?? trip['fare'] ?? trip['ratePerVehicle'] ?? 0;

    return Scaffold(
      backgroundColor: isDark ? AppColors.bgDark : AppColors.bgLight,
      appBar: AppBar(
        backgroundColor: isDark ? AppColors.bgDark : AppColors.bgLight,
        elevation: 0,
        leading: IconButton(
          onPressed: () => context.pop(),
          icon: Icon(Icons.arrow_back, color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight),
        ),
        title: Text('Trip Details', style: AppTypography.h3(color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight, fontWeight: FontWeight.bold)),
        actions: [
          IconButton(
            onPressed: () {},
            icon: Icon(Icons.phone, color: AppColors.primary),
          ),
        ],
      ),
      body: SafeArea(
        child: _isLoading
            ? const Center(child: CircularProgressIndicator())
            : Column(
                children: [
                  // Main Body Content
                  Expanded(
                    child: SingleChildScrollView(
                      padding: const EdgeInsets.all(AppSpacing.md),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          if (_currentStatus == TripStatusState.cancelled) ...[
                            Builder(
                              builder: (context) {
                                final rawRole = (trip['cancelledByRole'] ?? '').toString().trim().toUpperCase();
                                final byLabel = rawRole == 'DRIVER'
                                    ? 'Driver'
                                    : rawRole == 'VENDOR'
                                        ? 'Vendor'
                                        : rawRole == 'ADMIN'
                                            ? 'Admin'
                                            : 'System';
                                final reasonText = (trip['cancellationReason'] ?? '').toString().trim();
                                return Container(
                                  margin: const EdgeInsets.only(bottom: AppSpacing.md),
                                  padding: const EdgeInsets.all(AppSpacing.md),
                                  decoration: BoxDecoration(
                                    color: AppColors.error.withValues(alpha: isDark ? 0.18 : 0.1),
                                    borderRadius: BorderRadius.circular(AppRadius.lg),
                                    border: Border.all(color: AppColors.error.withValues(alpha: 0.6), width: 1.5),
                                  ),
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Row(
                                        children: [
                                          const Icon(Icons.error_rounded, color: AppColors.error, size: 24),
                                          const SizedBox(width: 10),
                                          Expanded(
                                            child: Text(
                                              'Ride Cancelled by $byLabel',
                                              style: const TextStyle(color: AppColors.error, fontWeight: FontWeight.bold, fontSize: 14),
                                            ),
                                          ),
                                        ],
                                      ),
                                      if (reasonText.isNotEmpty) ...[
                                        const SizedBox(height: 6),
                                        Text('Reason: $reasonText', style: AppTypography.caption(color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight)),
                                      ],
                                      const SizedBox(height: 10),
                                      SizedBox(
                                        width: double.infinity,
                                        child: ElevatedButton.icon(
                                          onPressed: () => context.push(AppRoutes.userCreateRequirementScreen),
                                          icon: const Icon(Icons.replay_rounded, size: 18, color: Colors.white),
                                          label: const Text('Rebook Trip', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
                                          style: ElevatedButton.styleFrom(backgroundColor: AppColors.primary),
                                        ),
                                      ),
                                    ],
                                  ),
                                );
                              },
                            ),
                          ],
                          // Header Title & Status Badge
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text('$vehicleModel Trip', style: AppTypography.h2(color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight, fontWeight: FontWeight.bold)),
                                  Text(tripCode.toString(), style: AppTypography.caption(color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight)),
                                ],
                              ),
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                                decoration: BoxDecoration(
                                  color: _getStatusColor(_currentStatus).withValues(alpha: 0.15),
                                  borderRadius: BorderRadius.circular(AppRadius.sm),
                                ),
                                child: Text(
                                  _getStatusLabel(_currentStatus),
                                  style: TextStyle(color: _getStatusColor(_currentStatus), fontWeight: FontWeight.bold, fontSize: 12),
                                ),
                              ),
                            ],
                          ),

                          const SizedBox(height: AppSpacing.md),

                          // Route Card
                          Container(
                            padding: const EdgeInsets.all(AppSpacing.md),
                            decoration: BoxDecoration(
                              color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                              borderRadius: BorderRadius.circular(AppRadius.lg),
                              border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
                            ),
                            child: Column(
                              children: [
                                Row(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    const Padding(
                                      padding: EdgeInsets.only(top: 5),
                                      child: Icon(Icons.circle, size: 8, color: AppColors.success),
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        'Pickup: $pickupAddr',
                                        style: AppTypography.body(
                                          color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                for (int i = 0; i < LocationAddressUtils.extractIntermediateStops(trip).length; i++) ...[
                                  const Padding(
                                    padding: EdgeInsets.symmetric(vertical: 6.0),
                                    child: Divider(),
                                  ),
                                  Builder(builder: (context) {
                                    final liveStops = TripGeofenceHelper.stopStatuses(trip);
                                    final liveStop = i < liveStops.length ? liveStops[i] : null;
                                    final reachedAt = liveStop?['reachedAt']?.toString();
                                    final withinRadius = liveStop?['withinRadius'] == true;
                                    final distM = liveStop?['distanceMeters'] as int?;
                                    final String statusText = reachedAt != null
                                        ? 'Reached (100m)'
                                        : (withinRadius
                                            ? 'Within 100m'
                                            : (distM != null
                                                ? (distM >= 1000 ? '${(distM / 1000).toStringAsFixed(1)} km' : '${distM}m away')
                                                : 'Pending'));
                                    final Color statusColor = (reachedAt != null || withinRadius)
                                        ? AppColors.success
                                        : AppColors.warning;
                                    return Row(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Padding(
                                          padding: const EdgeInsets.only(top: 5),
                                          child: Icon(
                                            reachedAt != null ? Icons.check_circle_rounded : Icons.circle,
                                            size: reachedAt != null ? 13 : 8,
                                            color: reachedAt != null ? AppColors.success : AppColors.warning,
                                          ),
                                        ),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: Text(
                                            'Stop ${i + 1}: ${LocationAddressUtils.extractIntermediateStops(trip)[i]}',
                                            style: AppTypography.body(
                                              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                              fontWeight: FontWeight.w600,
                                            ),
                                          ),
                                        ),
                                        const SizedBox(width: 6),
                                        Container(
                                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                          decoration: BoxDecoration(
                                            color: statusColor.withValues(alpha: 0.12),
                                            borderRadius: BorderRadius.circular(AppRadius.xs),
                                          ),
                                          child: Text(
                                            statusText,
                                            style: TextStyle(
                                              fontSize: 10,
                                              fontWeight: FontWeight.bold,
                                              color: statusColor,
                                            ),
                                          ),
                                        ),
                                      ],
                                    );
                                  }),
                                ],
                                const Padding(
                                  padding: EdgeInsets.symmetric(vertical: 8.0),
                                  child: Divider(),
                                ),
                                Row(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    const Padding(
                                      padding: EdgeInsets.only(top: 5),
                                      child: Icon(Icons.circle, size: 8, color: AppColors.error),
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        '${LocationAddressUtils.extractIntermediateStops(trip).isNotEmpty ? 'Final Drop' : 'Drop'}: $dropAddr',
                                        style: AppTypography.body(
                                          color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                if (_trip != null &&
                                    _currentStatus != TripStatusState.completed &&
                                    _currentStatus != TripStatusState.cancelled &&
                                    _currentStatus != TripStatusState.noShow) ...[
                                  const SizedBox(height: 8),
                                  Align(
                                    alignment: Alignment.centerRight,
                                    child: TextButton.icon(
                                      onPressed: () async {
                                        final updated = await TripAddressEditorSheet.show(context, trip: _trip!);
                                        if (updated != null && mounted) {
                                          await _refreshCurrentTrip();
                                        }
                                      },
                                      icon: const Icon(Icons.edit_location_alt_outlined, size: 16),
                                      label: Text(
                                        _currentStatus == TripStatusState.inProgress || _currentStatus == TripStatusState.started
                                            ? 'Update Drop'
                                            : 'Update Pickup / Drop',
                                        style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold),
                                      ),
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),

                          const SizedBox(height: AppSpacing.lg),

                          // Driver Card
                          Container(
                            padding: const EdgeInsets.all(AppSpacing.md),
                            decoration: BoxDecoration(
                              color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                              borderRadius: BorderRadius.circular(AppRadius.lg),
                              border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
                            ),
                            child: Row(
                              children: [
                                AppProfileAvatar(
                                  radius: 20,
                                  imageUrl: driverPhoto,
                                  name: driverName.toString(),
                                  isDark: isDark,
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(driverName, style: AppTypography.caption(color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight, fontWeight: FontWeight.bold)),
                                      Text('$vehiclePlate • $vehicleModel', style: AppTypography.caption(color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight, fontSize: 10)),
                                    ],
                                  ),
                                ),
                                IconButton(
                                  icon: Icon(Icons.phone_outlined, size: 20, color: isDark ? AppColors.primaryLight : AppColors.primary),
                                  tooltip: 'Call Driver',
                                  onPressed: () => _callDriver(driverPhone),
                                ),
                                IconButton(
                                  icon: Icon(Icons.chat_bubble_outline_rounded, size: 20, color: isDark ? AppColors.primaryLight : AppColors.primary),
                                  tooltip: 'Chat with Driver',
                                  onPressed: () => _openChatWithDriver(trip, driverName, driverPhone),
                                ),
                                Column(
                                  crossAxisAlignment: CrossAxisAlignment.end,
                                  children: [
                                    Text('₹ $fare', style: AppTypography.h4(color: AppColors.primary, fontWeight: FontWeight.bold)),
                                    Text('Fare Amount', style: AppTypography.caption(color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight, fontSize: 10)),
                                  ],
                                ),
                              ],
                            ),
                          ),

                          const SizedBox(height: AppSpacing.xl),

                          AppPrimaryButton(
                            text: 'Live Map Tracking',
                            onPressed: () => context.push(AppRoutes.userActiveTripScreen, extra: trip),
                          ),
                          if (_trip != null &&
                              _currentStatus != TripStatusState.completed &&
                              _currentStatus != TripStatusState.cancelled &&
                              _currentStatus != TripStatusState.noShow) ...[
                            const SizedBox(height: AppSpacing.sm),
                            if (TripGeofenceHelper.canVendorCancelTrip(_trip!))
                              SizedBox(
                                width: double.infinity,
                                child: OutlinedButton.icon(
                                  onPressed: () async {
                                    final didCancel = await TripCancellationSheet.show(context, trip: _trip!);
                                    if (didCancel == true && mounted) {
                                      await _refreshCurrentTrip();
                                    }
                                  },
                                  icon: const Icon(Icons.cancel_outlined, size: 18, color: AppColors.error),
                                  label: Text(
                                    (_currentStatus == TripStatusState.inProgress || _currentStatus == TripStatusState.started)
                                        ? 'Cancel Ride (₹100 Fine • Within 100m)'
                                        : 'Cancel Ride / Change Driver',
                                    style: const TextStyle(color: AppColors.error, fontWeight: FontWeight.bold),
                                  ),
                                  style: OutlinedButton.styleFrom(
                                    minimumSize: const Size.fromHeight(48),
                                    side: BorderSide(color: AppColors.error.withValues(alpha: 0.6)),
                                  ),
                                ),
                              )
                            else if (_currentStatus == TripStatusState.inProgress || _currentStatus == TripStatusState.started)
                              Container(
                                width: double.infinity,
                                padding: const EdgeInsets.all(12),
                                decoration: BoxDecoration(
                                  color: AppColors.error.withValues(alpha: 0.08),
                                  borderRadius: BorderRadius.circular(AppRadius.md),
                                  border: Border.all(color: AppColors.error.withValues(alpha: 0.3)),
                                ),
                                child: const Row(
                                  children: [
                                    Icon(Icons.lock_outline_rounded, size: 16, color: AppColors.error),
                                    SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        'Ride cannot be cancelled after moving >100m from pickup after OTP. Full fare applies.',
                                        style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.error),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ],
              ),
      ),
    );
  }

  String _getStatusLabel(TripStatusState state) {
    switch (state) {
      case TripStatusState.upcoming:
        return 'Upcoming';
      case TripStatusState.assigned:
        return 'Assigned';
      case TripStatusState.enRoute:
        return 'En Route';
      case TripStatusState.arrived:
        return 'Arrived';
      case TripStatusState.started:
        return 'Started';
      case TripStatusState.inProgress:
        return 'In Progress';
      case TripStatusState.completed:
        return 'Completed';
      case TripStatusState.cancelled:
        return 'Cancelled';
      case TripStatusState.noShow:
        return 'No Show';
    }
  }

  Color _getStatusColor(TripStatusState state) {
    switch (state) {
      case TripStatusState.upcoming:
      case TripStatusState.assigned:
      case TripStatusState.enRoute:
      case TripStatusState.inProgress:
        return AppColors.primary;
      case TripStatusState.arrived:
      case TripStatusState.started:
        return AppColors.warning;
      case TripStatusState.completed:
        return AppColors.success;
      case TripStatusState.cancelled:
      case TripStatusState.noShow:
        return AppColors.error;
    }
  }
}
