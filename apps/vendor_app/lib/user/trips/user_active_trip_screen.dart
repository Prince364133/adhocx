import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/networking/api_client.dart';
import '../../routes/app_routes.dart';
import '../../services/auth_service.dart';
import '../../services/global_dispatch_overlay_service.dart';
import '../../services/user_service.dart';
import '../../shared/animations/app_bouncing_wrapper.dart';
import '../../shared/theme/app_colors.dart';
import '../../shared/theme/app_radius.dart';
import '../../shared/theme/app_spacing.dart';
import '../../shared/theme/app_typography.dart';
import '../../shared/widgets/trip_rating_bottom_sheet.dart';
import '../../shared/widgets/trip_address_editor_sheet.dart';
import '../../shared/widgets/trip_cancellation_sheet.dart';
import '../../shared/widgets/app_profile_avatar.dart';
import '../widgets/live_approached_drivers_list.dart';
import '../../core/utils/app_toast.dart';
import '../../core/utils/location_address_utils.dart';
import '../../utils/geofence_utils.dart';
import '../../utils/vehicle_utils.dart';

/// Unified Active Trip Tracking Screen
/// Merges both Requirement Details and Live Active Trip Tracking into a single,
/// clean, minimalistic operational dashboard. Deep metadata (waves, approached drivers,
/// fare breakdown, escrow status) is accessible via the bottom sheet.
class UserActiveTripScreen extends StatefulWidget {
  final Map<String, dynamic>? trip;
  final String? tripId;
  final String? requirementId;
  final Map<String, dynamic>? initialData;

  const UserActiveTripScreen({
    super.key,
    this.trip,
    this.tripId,
    this.requirementId,
    this.initialData,
  });

  @override
  State<UserActiveTripScreen> createState() => _UserActiveTripScreenState();
}

class _UserActiveTripScreenState extends State<UserActiveTripScreen>
    with SingleTickerProviderStateMixin, WidgetsBindingObserver {
  Map<String, dynamic>? _trip;
  Map<String, dynamic>? _requirement;
  int _selectedVehicleIndex = 0;

  bool _isLoading = true;
  bool _retrySearchingOverride = false;
  DateTime? _retryInitiatedAt;
  int? _retryBaselineAttempt;
  String? _errorMessage;
  late AnimationController _pulseController;
  Timer? _refreshTimer;
  StreamSubscription<Map<String, dynamic>>? _tripRealtimeSub;
  bool _hasPromptedRating = false;

  String? _seedTripId;
  String? _seedRequirementId;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _pulseController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1800),
    )..repeat(reverse: true);

    // Extract target IDs only — NEVER display stale passed snapshot before fetching real-time data!
    final initial = widget.initialData;
    final passedTrip = widget.trip;

    _seedTripId = widget.tripId ??
        passedTrip?['id']?.toString() ??
        passedTrip?['tripId']?.toString() ??
        initial?['tripId']?.toString();

    _seedRequirementId = widget.requirementId ??
        passedTrip?['requirementId']?.toString() ??
        initial?['requirementId']?.toString() ??
        (initial != null && initial['id'] != null && initial['id']?.toString() != _seedTripId
            ? initial['id']?.toString()
            : null);

    // Always block display on initial load until live backend state arrives
    _isLoading = true;
    unawaited(_ensureVendorRealtimeConnected());
    _loadData();
    _startPeriodicRefresh();
    _tripRealtimeSub = GlobalDispatchOverlayService.instance.tripRealtimeStream.listen((evt) {
      if (!mounted) return;
      final activeId = (_trip?['id'] ?? _seedTripId)?.toString();
      final activeReqId = (_requirement?['id'] ?? _trip?['requirementId'] ?? _seedRequirementId)?.toString();
      final evtTripId = evt['tripId']?.toString();
      final evtReqId = evt['requirementId']?.toString();
      final matchesTrip = activeId != null && activeId.isNotEmpty && evtTripId == activeId;
      final matchesReq = activeReqId != null && activeReqId.isNotEmpty && evtReqId == activeReqId;
      if (matchesTrip || matchesReq) {
        if ((evt['event'] == 'TRIP_GEOFENCE_UPDATE' || evt['event'] == 'STOP_REACHED_100M') && _trip != null) {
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
        } else if (evt['event'] == 'POST_OTP_CANCEL_LOCKED' && _trip != null) {
          setState(() {
            _trip = {
              ..._trip!,
              'canVendorCancelPostOtp': false,
              if (evt['pickupDistanceMeters'] != null) 'pickupDistanceMeters': evt['pickupDistanceMeters'],
            };
          });
        } else {
          _loadData(silent: true);
        }
      }
    });
  }

  Future<void> _ensureVendorRealtimeConnected() async {
    try {
      final token = await ApiClient.instance.getToken();
      final user = AuthService.instance.currentUser;
      if (token != null && user != null) {
        GlobalDispatchOverlayService.instance.startRealtimeListener(
          apiBaseUrl: ApiClient.instance.baseUrl,
          authToken: token,
          channel: 'user:${user.id}',
        );
      }
    } catch (_) {}
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted) {
      unawaited(_ensureVendorRealtimeConnected());
      _loadData(silent: true);
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _tripRealtimeSub?.cancel();
    _refreshTimer?.cancel();
    _pulseController.dispose();
    super.dispose();
  }

  void _startPeriodicRefresh() {
    _refreshTimer?.cancel();
    // Fast 3-second polling while searching so driver acceptance transitions immediately
    final isSearchingMode = _trip == null &&
        (_requirement?['status'] == 'DISPATCHING' ||
            _requirement?['status'] == 'POSTED' ||
            _requirement?['status'] == 'OPEN');

    final interval = isSearchingMode ? const Duration(seconds: 3) : const Duration(seconds: 6);

    _refreshTimer = Timer.periodic(interval, (_) {
      final status = _trip?['status']?.toString() ?? _requirement?['status']?.toString();
      if (status != 'COMPLETED' && status != 'CANCELLED' && status != 'EXPIRED') {
        _loadData(silent: true);
      }
    });
  }

  num _parseNum(dynamic val, [num defaultVal = 0.0]) {
    if (val == null) return defaultVal;
    if (val is num) return val;
    return num.tryParse(val.toString()) ?? defaultVal;
  }

  String _formatDateTime(String? dateStr) {
    if (dateStr == null || dateStr.isEmpty) return '—';
    try {
      final dt = DateTime.parse(dateStr).toLocal();
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      final month = months[dt.month - 1];
      final day = dt.day;
      final year = dt.year;
      final hour = dt.hour % 12 == 0 ? 12 : dt.hour % 12;
      final minute = dt.minute.toString().padLeft(2, '0');
      final period = dt.hour >= 12 ? 'PM' : 'AM';
      return '$month $day, $year • $hour:$minute $period';
    } catch (_) {
      return dateStr;
    }
  }

  Future<void> _loadData({bool silent = false}) async {
    if (!silent) {
      setState(() {
        _isLoading = true;
        _errorMessage = null;
      });
    }

    try {
      final effectiveTripId = _trip?['id']?.toString() ??
          _trip?['tripId']?.toString() ??
          _seedTripId;

      final effectiveReqId = _requirement?['id']?.toString() ??
          _trip?['requirementId']?.toString() ??
          _seedRequirementId;

      bool tripLoaded = false;
      bool reqLoaded = false;

      // 1 & 2. Fetch Trip and Requirement in parallel with force: true (real-time, zero cache!)
      final Future<dynamic> tripFuture = (effectiveTripId != null && effectiveTripId.isNotEmpty)
          ? UserService.instance.getTrip(effectiveTripId, force: true).catchError((_) => null)
          : Future.value(null);
      final Future<dynamic> reqFuture = (effectiveReqId != null && effectiveReqId.isNotEmpty)
          ? UserService.instance.getRequirement(effectiveReqId, force: true).catchError((_) => null)
          : Future.value(null);

      final results = await Future.wait([tripFuture, reqFuture]);
      final tripData = results[0];
      dynamic reqData = results[1];

      Map<String, dynamic>? freshTrip;
      Map<String, dynamic>? freshReq;

      if (tripData is Map) {
        freshTrip = Map<String, dynamic>.from(tripData);
        tripLoaded = true;
      }

      // If we got a requirementId back from the live trip and didn't fetch req yet, fetch it now
      final discoveredReqId = freshTrip?['requirementId']?.toString();
      if (reqData == null &&
          discoveredReqId != null &&
          discoveredReqId.isNotEmpty &&
          discoveredReqId != effectiveReqId) {
        try {
          reqData = await UserService.instance.getRequirement(discoveredReqId, force: true);
        } catch (_) {}
      }

      if (reqData is Map) {
        freshReq = Map<String, dynamic>.from(reqData);
        reqLoaded = true;

        // If trip wasn't loaded directly, resolve from live requirement's trips or assignedDrivers
        if (!tripLoaded) {
          final assignedDrivers = freshReq['assignedDrivers'] is List
              ? (freshReq['assignedDrivers'] as List)
              : [];
          final trips = freshReq['trips'] is List ? (freshReq['trips'] as List) : [];

          if (trips.isNotEmpty) {
            final safeIndex = _selectedVehicleIndex.clamp(0, trips.length - 1);
            final t = trips[safeIndex];
            if (t is Map) {
              freshTrip = Map<String, dynamic>.from(t);
              tripLoaded = true;
            }
          } else if (assignedDrivers.isNotEmpty) {
            final safeIndex = _selectedVehicleIndex.clamp(0, assignedDrivers.length - 1);
            final d = assignedDrivers[safeIndex];
            if (d is Map) {
              final selTripId = (d['tripId'] ?? d['id'])?.toString();
              if (selTripId != null && selTripId.isNotEmpty) {
                try {
                  final fullTrip = await UserService.instance.getTrip(selTripId, force: true);
                  if (fullTrip is Map) {
                    freshTrip = Map<String, dynamic>.from(fullTrip);
                    tripLoaded = true;
                  }
                } catch (_) {}
              }
              if (!tripLoaded) {
                freshTrip = {
                  'id': selTripId,
                  'status': d['status'] ?? 'ASSIGNED',
                  'startOtp': d['startOtp'] ?? d['otp'],
                  'driver': d['driver'] ?? d,
                  'driverName': d['driverName'] ?? d['fullName'],
                  'driverPhone': d['driverPhone'] ?? d['phone'],
                  'vehiclePlate': d['vehiclePlate'] ?? d['plate'],
                  'vehicleModel': d['vehicleModel'] ?? d['vehicleType'],
                  'pickupLocation': freshReq['pickupLocation'] ?? freshReq['pickupAddress'],
                  'dropLocation': freshReq['dropLocation'] ?? freshReq['dropAddress'],
                  'agreedRate': freshReq['ratePerVehicle'],
                };
                tripLoaded = true;
              }
            }
          }
        }
      }

      // If requirement is assigned/fulfilled but trip wasn't embedded, match from live user trips
      final reqTargetId = freshReq?['id']?.toString() ?? effectiveReqId;
      if (!tripLoaded && reqLoaded && reqTargetId != null && reqTargetId.isNotEmpty) {
        final reqStatus = freshReq?['status']?.toString();
        if (reqStatus == 'ASSIGNED' || reqStatus == 'FULFILLED' || reqStatus == 'PARTIALLY_FULFILLED') {
          try {
            final allTrips = await UserService.instance.getTrips(force: true);
            final matching = allTrips.where((t) {
              if (t is Map) {
                return t['requirementId']?.toString() == reqTargetId;
              }
              return false;
            }).toList();
            if (matching.isNotEmpty) {
              freshTrip = Map<String, dynamic>.from(matching.first as Map);
              tripLoaded = true;
            }
          } catch (_) {}
        }
      }

      // 3. Fallback: query active user trips if nothing was loaded yet
      if (!tripLoaded && !reqLoaded) {
        final list = await UserService.instance.getTrips(force: true);
        if (list.isNotEmpty) {
          final active = list.firstWhere(
            (t) =>
                t['status'] == 'IN_PROGRESS' ||
                t['status'] == 'ARRIVED' ||
                t['status'] == 'ASSIGNED' ||
                t['status'] == 'ACCEPTED',
            orElse: () => list.first,
          );
          freshTrip = active is Map<String, dynamic> ? active : Map<String, dynamic>.from(active as Map);
          tripLoaded = true;
        }
      }

      if (mounted) {
        setState(() {
          if (freshTrip != null) {
            _trip = freshTrip;
            _errorMessage = null;
          }
          if (freshReq != null) {
            _requirement = freshReq;
            _errorMessage = null;
            if (_shouldClearRetrySearchingOverride(freshReq)) {
              _retrySearchingOverride = false;
              _retryInitiatedAt = null;
              _retryBaselineAttempt = null;
            }
          }
          // Network-offline fallback only if live load returned nothing at all
          if (_trip == null && _requirement == null) {
            if (widget.trip != null && widget.trip!.isNotEmpty) {
              _trip = widget.trip;
            } else if (widget.initialData != null && widget.initialData!.isNotEmpty) {
              _requirement = widget.initialData;
            }
          }
          _isLoading = false;
        });
        _startPeriodicRefresh();
        if (tripLoaded) {
          _checkTripCompletionPrompt();
        }
      }
    } catch (e) {
      if (!silent && mounted) {
        setState(() {
          if (_trip == null && _requirement == null) {
            _errorMessage = AppToast.cleanErrorMessage(e);
          }
          _isLoading = false;
        });
      }
    } finally {
      if (!silent && mounted && _isLoading) {
        setState(() => _isLoading = false);
      }
    }
  }

  void _checkTripCompletionPrompt() async {
    final status = _trip?['status']?.toString().toUpperCase();
    final tripId = _trip?['id']?.toString() ?? widget.tripId ?? '';
    if (status != 'COMPLETED' || tripId.isEmpty) return;
    if (_hasPromptedRating) return;
    if (await TripRatingBottomSheet.isTripRated(tripId)) return;

    _hasPromptedRating = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        final driver = _trip?['driver'] as Map<String, dynamic>?;
        final driverUser = driver?['user'] as Map<String, dynamic>?;
        final driverName = _trip?['driverName']?.toString() ??
            driverUser?['fullName'] ??
            driver?['fullName'] ??
            'Your Driver';
        final vehiclePlate = _trip?['vehiclePlate'] ?? driver?['vehiclePlate'];

        TripRatingBottomSheet.show(
          context: context,
          tripId: tripId,
          targetName: driverName,
          vehicleInfo: vehiclePlate?.toString(),
          isReviewingDriver: true,
          onReviewSubmitted: () {
            if (mounted) setState(() {});
          },
        );
      }
    });
  }

  Future<void> _callDriver(String phone) async {
    final cleanPhone = phone.replaceAll(RegExp(r'[^0-9+]'), '');
    if (cleanPhone.isNotEmpty && phone != '—') {
      final phoneUri = Uri.parse('tel:$cleanPhone');
      try {
        if (await canLaunchUrl(phoneUri)) {
          await launchUrl(phoneUri);
        } else {
          await launchUrl(phoneUri, mode: LaunchMode.externalApplication);
        }
      } catch (_) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text('Could not open dialer for: $phone'),
              duration: const Duration(seconds: 2),
            ),
          );
        }
      }
    } else {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Driver phone number is not available. Contact 24/7 Safety Desk.'),
            duration: Duration(seconds: 3),
          ),
        );
      }
    }
  }

  void _openChatWithDriver(Map<String, dynamic> trip, String driverName, String driverPhone) {
    final tripId = trip['id'] ?? trip['tripId'] ?? widget.tripId;
    if (tripId == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Chat is available once driver is assigned.')),
      );
      return;
    }
    context.push(AppRoutes.tripChatScreen, extra: {
      'tripId': tripId,
      'otherPartyName': driverName,
      'otherPartyPhone': driverPhone,
      'otherPartyRole': 'DRIVER',
      'status': trip['status'] ?? 'IN_PROGRESS',
      'trip': trip,
    });
  }

  void _showDisputeDialog() {
    final reasonController = TextEditingController();
    final descController = TextEditingController();
    bool isSubmitting = false;
    final isDark = Theme.of(context).brightness == Brightness.dark;

    showModalBottomSheet(
      context: context,
      useRootNavigator: true,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) {
          final bottomInset = MediaQuery.of(ctx).viewInsets.bottom;
          return Container(
            decoration: BoxDecoration(
              color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
              borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.xl)),
            ),
            padding: EdgeInsets.only(
              left: AppSpacing.lg,
              right: AppSpacing.lg,
              top: AppSpacing.md,
              bottom: AppSpacing.xl + bottomInset,
            ),
            child: SafeArea(
              top: false,
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Center(
                      child: Container(
                        width: 38,
                        height: 4,
                        margin: const EdgeInsets.only(bottom: AppSpacing.md),
                        decoration: BoxDecoration(
                          color: isDark ? AppColors.borderSubtleDark : AppColors.borderSubtleLight,
                          borderRadius: AppRadius.borderPill,
                        ),
                      ),
                    ),
                    const Row(
                      children: [
                        Icon(Icons.report_problem_outlined, color: AppColors.error),
                        SizedBox(width: 8),
                        Text('Report Issue / Dispute', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                      ],
                    ),
                    const SizedBox(height: 8),
                    const Text(
                      'Our 24/7 support team will review your report and take immediate action.',
                      style: TextStyle(fontSize: 12, color: AppColors.slate600),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: reasonController,
                      decoration: const InputDecoration(
                        labelText: 'Issue Category',
                        hintText: 'e.g. Fare dispute, Route issue, Safety',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: descController,
                      maxLines: 3,
                      decoration: const InputDecoration(
                        labelText: 'Description',
                        hintText: 'Provide details about what occurred...',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 16),
                    SizedBox(
                      height: 46,
                      child: ElevatedButton(
                        onPressed: isSubmitting
                            ? null
                            : () async {
                                if (reasonController.text.trim().isEmpty) return;
                                setDialogState(() => isSubmitting = true);
                                try {
                                  final tripId = _trip?['id']?.toString() ?? widget.tripId ?? '';
                                  await UserService.instance.createDispute(
                                    tripId: tripId,
                                    reason: reasonController.text.trim(),
                                    description: descController.text.trim(),
                                  );
                                  if (ctx.mounted) Navigator.of(ctx).pop();
                                  if (mounted) {
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      const SnackBar(
                                        content: Text('Dispute ticket raised. Support will contact you shortly.'),
                                        backgroundColor: AppColors.info,
                                      ),
                                    );
                                  }
                                } catch (e) {
                                  setDialogState(() => isSubmitting = false);
                                }
                              },
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.error,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                        ),
                        child: isSubmitting
                            ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                            : const Text('Submit Dispute', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
                      ),
                    ),
                    const SizedBox(height: 6),
                    TextButton(
                      onPressed: () => Navigator.of(ctx).pop(),
                      child: const Text('Cancel'),
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }

  void _showEmergencyDialog() {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    showModalBottomSheet(
      context: context,
      useRootNavigator: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => Container(
        decoration: BoxDecoration(
          color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
          borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.xl)),
        ),
        padding: const EdgeInsets.all(AppSpacing.xl),
        child: SafeArea(
          top: false,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: Container(
                  width: 38,
                  height: 4,
                  margin: const EdgeInsets.only(bottom: AppSpacing.md),
                  decoration: BoxDecoration(
                    color: isDark ? AppColors.borderSubtleDark : AppColors.borderSubtleLight,
                    borderRadius: AppRadius.borderPill,
                  ),
                ),
              ),
              const Row(
                children: [
                  Icon(Icons.emergency_rounded, color: AppColors.error, size: 28),
                  SizedBox(width: 8),
                  Text('Emergency Assistance', style: TextStyle(fontWeight: FontWeight.bold, color: AppColors.error, fontSize: 16)),
                ],
              ),
              const SizedBox(height: 8),
              const Text(
                'If you are in immediate danger, please contact local authorities immediately.',
                style: TextStyle(fontSize: 13),
              ),
              const SizedBox(height: 16),
              ListTile(
                leading: const CircleAvatar(backgroundColor: AppColors.error, child: Icon(Icons.call, color: Colors.white)),
                title: const Text('National Emergency Helpline', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                subtitle: const Text('Dial 112 for Police / Ambulance'),
                contentPadding: EdgeInsets.zero,
                onTap: () => launchUrl(Uri.parse('tel:112')),
              ),
              ListTile(
                leading: const CircleAvatar(backgroundColor: AppColors.primary, child: Icon(Icons.shield, color: Colors.white)),
                title: const Text('AdhocX 24/7 Safety Desk', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                subtitle: const Text('+91 7893545818'),
                trailing: const Icon(Icons.call, color: AppColors.primary, size: 20),
                onTap: () => launchUrl(Uri.parse('tel:+917893545818')),
                contentPadding: EdgeInsets.zero,
              ),
              const SizedBox(height: 12),
              OutlinedButton(
                onPressed: () => Navigator.of(ctx).pop(),
                child: const Text('Close'),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _confirmCancelRequirement(BuildContext context, String reqId) async {
    final messenger = ScaffoldMessenger.of(context);
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final confirm = await showModalBottomSheet<bool>(
      context: context,
      useRootNavigator: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => Container(
        decoration: BoxDecoration(
          color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
          borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.xl)),
        ),
        padding: const EdgeInsets.all(AppSpacing.xl),
        child: SafeArea(
          top: false,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: Container(
                  width: 38,
                  height: 4,
                  margin: const EdgeInsets.only(bottom: AppSpacing.md),
                  decoration: BoxDecoration(
                    color: isDark ? AppColors.borderSubtleDark : AppColors.borderSubtleLight,
                    borderRadius: AppRadius.borderPill,
                  ),
                ),
              ),
              Text(
                'Cancel Searching?',
                style: AppTypography.h3(
                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                  fontWeight: FontWeight.bold,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                'Are you sure you want to stop searching for drivers? This will immediately cancel dispatch waves and return any escrow funds to your wallet.',
                style: AppTypography.body(
                  color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                ),
              ),
              const SizedBox(height: 20),
              SizedBox(
                height: 46,
                child: ElevatedButton(
                  onPressed: () => Navigator.pop(ctx, true),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AppColors.error,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                  ),
                  child: const Text('Stop & Cancel', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
                ),
              ),
              const SizedBox(height: 8),
              TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('Keep Searching'),
              ),
            ],
          ),
        ),
      ),
    );

    if (confirm == true && mounted) {
      setState(() => _isLoading = true);
      try {
        await UserService.instance.cancelRequirement(reqId, reason: 'Cancelled by user');
        if (mounted) {
          messenger.showSnackBar(
            const SnackBar(
              content: Text('Search stopped and requirement cancelled.'),
              backgroundColor: AppColors.primary,
            ),
          );
          _refreshTimer?.cancel();
          await _loadData(silent: false);
        }
      } catch (e) {
        if (mounted) {
          setState(() => _isLoading = false);
          AppToast.showError(e);
        }
      }
    }
  }

  bool _shouldClearRetrySearchingOverride(Map<String, dynamic> req) {
    if (!_retrySearchingOverride) return false;
    final st = req['status']?.toString().toUpperCase() ?? '';
    if (st != 'NO_DRIVER_AVAILABLE') return false;
    final offers = req['offers'] is List ? (req['offers'] as List) : const [];
    final hasLiveSent = offers.any((o) => o is Map && o['status']?.toString().toUpperCase() == 'SENT');
    if (hasLiveSent) return false;
    final waves = _parseNum(req['dispatchWaves'], 0).toInt();
    final maxWaves = _parseNum(req['maxWaves'], 3).toInt();
    final attempt = _parseNum(req['dispatchAttempt'], 0).toInt();
    final attemptProgressed = _retryBaselineAttempt != null && attempt > _retryBaselineAttempt!;
    final timedOut = _retryInitiatedAt != null &&
        DateTime.now().difference(_retryInitiatedAt!) > const Duration(seconds: 12);
    return (attemptProgressed && waves >= maxWaves) || timedOut;
  }

  Future<void> _handleRetryDispatch(BuildContext context, String reqId) async {
    final messenger = ScaffoldMessenger.of(context);
    setState(() {
      _retrySearchingOverride = true;
      _retryInitiatedAt = DateTime.now();
      _retryBaselineAttempt = _parseNum(_requirement?['dispatchAttempt'], 0).toInt();
      if (_requirement != null) {
        _requirement = {..._requirement!, 'status': 'DISPATCHING'};
      }
    });
    try {
      final retried = await UserService.instance.retryRequirement(reqId);
      if (mounted) {
        if (retried is Map) {
          final retriedMap = Map<String, dynamic>.from(retried);
          setState(() {
            _requirement = retriedMap;
            if (_shouldClearRetrySearchingOverride(retriedMap)) {
              _retrySearchingOverride = false;
              _retryInitiatedAt = null;
              _retryBaselineAttempt = null;
            }
          });
        }
        messenger.showSnackBar(
          const SnackBar(
            content: Text('Re-dispatch waves initiated. Searching for nearby verified drivers...'),
            backgroundColor: AppColors.success,
          ),
        );
        _startPeriodicRefresh();
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _retrySearchingOverride = false;
          _retryInitiatedAt = null;
          _retryBaselineAttempt = null;
        });
        AppToast.showError(e);
      }
    }
  }

  /// Minimalist Bottom Sheet containing all deep booking, requirement, wave, and approached driver details
  void _showRequirementDetailsBottomSheet(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final req = _requirement ?? _trip ?? {};
    final status = (req['status'] ?? _trip?['status'] ?? 'POSTED').toString();
    final vehicle = req['vehicleType']?.toString() ?? _trip?['vehicleModel'] ?? 'Vehicle category unavailable';
    final requiredQty = _parseNum(req['quantity'] ?? req['requiredQuantity'], 1).toInt();
    final assignedQty = _parseNum(req['assignedQuantity'], _trip != null ? 1 : 0).toInt();
    final budget = _parseNum(req['ratePerVehicle'] ?? req['suggestedBudget'] ?? _trip?['agreedRate'], 800.0);
    final wave = req['dispatchWaves']?.toString() ?? '1';
    final createdAt = req['createdAt']?.toString() ?? _trip?['createdAt']?.toString();
    final formattedDate = _formatDateTime(createdAt);
    final offers = req['offers'] is List ? (req['offers'] as List) : [];
    final rawId = req['id']?.toString() ?? _trip?['id']?.toString() ?? '';
    final isSearching = status == 'POSTED' || status == 'DISPATCHING' || status == 'OPEN';

    // Extract approached drivers
    final approachedDrivers = <Map<String, dynamic>>[];
    for (final o in offers) {
      if (o is Map) {
        final driverObj = o['driver'] is Map ? o['driver'] as Map : null;
        final name = (o['driverName'] ?? driverObj?['fullName'] ?? 'Verified Driver').toString();
        approachedDrivers.add({
          'name': name,
          'plate': driverObj?['vehiclePlate']?.toString() ?? 'Verified Fleet',
          'vehicle': driverObj?['vehicleModel']?.toString() ?? vehicle,
          'status': o['status']?.toString() ?? 'Contacted',
        });
      }
    }

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => Container(
        constraints: BoxConstraints(
          maxHeight: MediaQuery.of(context).size.height * 0.85,
        ),
        decoration: BoxDecoration(
          color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
          borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.xl)),
          boxShadow: [
            BoxShadow(
              color: Colors.black.withValues(alpha: 0.35),
              blurRadius: 20,
              offset: const Offset(0, -4),
            ),
          ],
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            // Handle bar
            Container(
              margin: const EdgeInsets.only(top: 12, bottom: 8),
              width: 44,
              height: 4,
              decoration: BoxDecoration(
                color: isDark ? AppColors.slate700 : AppColors.slate300,
                borderRadius: BorderRadius.circular(2),
              ),
            ),

            // Header Row
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: AppSpacing.lg, vertical: AppSpacing.xs),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Requirement Details',
                        style: AppTypography.h3(
                          color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      Text(
                        '$formattedDate • Wave $wave',
                        style: TextStyle(
                          fontSize: 11,
                          color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                        ),
                      ),
                    ],
                  ),
                  IconButton(
                    onPressed: () => Navigator.pop(ctx),
                    icon: Icon(Icons.close_rounded, color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight),
                  ),
                ],
              ),
            ),
            const Divider(height: 1),

            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(AppSpacing.lg),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    // Financial & Escrow Summary
                    Container(
                      padding: const EdgeInsets.all(AppSpacing.md),
                      decoration: BoxDecoration(
                        color: AppColors.primary.withValues(alpha: isDark ? 0.12 : 0.06),
                        borderRadius: BorderRadius.circular(AppRadius.lg),
                        border: Border.all(color: AppColors.primary.withValues(alpha: 0.3)),
                      ),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Rate per Vehicle',
                                style: TextStyle(
                                  fontSize: 11,
                                  color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                '₹${budget.toStringAsFixed(0)}',
                                style: const TextStyle(
                                  fontSize: 20,
                                  fontWeight: FontWeight.w800,
                                  color: AppColors.primary,
                                ),
                              ),
                            ],
                          ),
                          Column(
                            crossAxisAlignment: CrossAxisAlignment.end,
                            children: [
                              Row(
                                children: [
                                  const Icon(Icons.shield_outlined, size: 14, color: AppColors.success),
                                  const SizedBox(width: 4),
                                  Text(
                                    'Escrow Secured',
                                    style: TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.bold,
                                      color: isDark ? AppColors.success : AppColors.success,
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 2),
                              Text(
                                '$assignedQty of $requiredQty Assigned',
                                style: TextStyle(
                                  fontSize: 11,
                                  color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),

                    const SizedBox(height: AppSpacing.md),

                    // Booking Specifications Grid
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
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text('Vehicle Category', style: TextStyle(fontSize: 11, color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight)),
                                    const SizedBox(height: 2),
                                    Text(vehicle, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.bold)),
                                  ],
                                ),
                              ),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text('Booking Type', style: TextStyle(fontSize: 11, color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight)),
                                    const SizedBox(height: 2),
                                    Text('Corporate Direct', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.bold)),
                                  ],
                                ),
                              ),
                            ],
                          ),
                          const Padding(
                            padding: EdgeInsets.symmetric(vertical: 8),
                            child: Divider(),
                          ),
                          Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text('Escort Required', style: TextStyle(fontSize: 11, color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight)),
                                    const SizedBox(height: 2),
                                    Text((req['hasEscort'] == true || req['escortRequired'] == true) ? 'Yes • Guard Assigned' : 'No', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.bold)),
                                  ],
                                ),
                              ),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text('Wave Dispatch', style: TextStyle(fontSize: 11, color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight)),
                                    const SizedBox(height: 2),
                                    Text('$wave In Waves', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: AppColors.primary)),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),

                    const SizedBox(height: AppSpacing.lg),

                    // Approached Drivers Section (from Screen 1)
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Row(
                          children: [
                            const Icon(Icons.people_alt_outlined, size: 18, color: AppColors.primary),
                            const SizedBox(width: 6),
                            Text(
                              'Approached Drivers (${approachedDrivers.length})',
                              style: AppTypography.h4(
                                color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ],
                        ),
                        Text(
                          '${approachedDrivers.length} Contacted',
                          style: TextStyle(
                            fontSize: 11,
                            color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: AppSpacing.sm),

                    if (approachedDrivers.isEmpty)
                      Container(
                        padding: const EdgeInsets.all(AppSpacing.md),
                        decoration: BoxDecoration(
                          color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                          borderRadius: BorderRadius.circular(AppRadius.md),
                          border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
                        ),
                        child: Row(
                          children: [
                            Icon(isSearching ? Icons.radar_rounded : Icons.check_circle_outline, color: AppColors.primary, size: 24),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Text(
                                isSearching
                                    ? 'Broadcasting to nearby verified drivers matching criteria...'
                                    : 'Drivers accepted this requirement directly.',
                                style: TextStyle(fontSize: 12, color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight),
                              ),
                            ),
                          ],
                        ),
                      )
                    else
                      ...approachedDrivers.map((d) => Container(
                            margin: const EdgeInsets.only(bottom: 8),
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                            decoration: BoxDecoration(
                              color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                              borderRadius: BorderRadius.circular(AppRadius.md),
                              border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
                            ),
                            child: Row(
                              children: [
                                CircleAvatar(
                                  radius: 16,
                                  backgroundColor: AppColors.primary.withValues(alpha: 0.2),
                                  child: Text(
                                    d['name'].toString().isNotEmpty ? d['name'][0].toUpperCase() : 'D',
                                    style: const TextStyle(fontWeight: FontWeight.bold, color: AppColors.primary),
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Row(
                                        children: [
                                          Text(d['name'].toString(), style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                                          const SizedBox(width: 4),
                                          const Icon(Icons.verified_rounded, size: 14, color: AppColors.primary),
                                        ],
                                      ),
                                      Text('${d['plate']} • ${d['vehicle']}', style: TextStyle(fontSize: 11, color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight)),
                                    ],
                                  ),
                                ),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                  decoration: BoxDecoration(
                                    color: AppColors.primary.withValues(alpha: 0.12),
                                    borderRadius: BorderRadius.circular(AppRadius.xs),
                                  ),
                                  child: Text(
                                    d['status'].toString(),
                                    style: const TextStyle(color: AppColors.primary, fontSize: 10, fontWeight: FontWeight.bold),
                                  ),
                                ),
                              ],
                            ),
                          )),

                    if (isSearching && rawId.isNotEmpty) ...[
                      const SizedBox(height: AppSpacing.lg),
                      OutlinedButton.icon(
                        onPressed: () {
                          Navigator.pop(ctx);
                          _confirmCancelRequirement(context, rawId);
                        },
                        icon: const Icon(Icons.cancel_outlined, size: 16, color: AppColors.error),
                        label: const Text('Cancel Requirement & Refund Escrow', style: TextStyle(color: AppColors.error)),
                        style: OutlinedButton.styleFrom(
                          side: const BorderSide(color: AppColors.error),
                          minimumSize: const Size.fromHeight(44),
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

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;

    final trip = _trip ?? {};
    final req = _requirement ?? {};

    // Determine the true operational status
    final String status = (_trip != null
            ? _trip!['status']
            : (_requirement != null ? _requirement!['status'] : 'POSTED'))
        ?.toString() ?? 'POSTED';

    final driver = trip['driver'] as Map<String, dynamic>?;
    final driverUser = driver?['user'] as Map<String, dynamic>?;

    // Resolve real driver name without mock fallbacks
    final rawDriverName = (trip['driverName'] ??
            driverUser?['fullName'] ??
            driver?['fullName'] ??
            driver?['name'] ??
            trip['assignedDriver']?['name'])
        ?.toString()
        .trim();

    final bool hasValidDriverName = rawDriverName != null &&
        rawDriverName.isNotEmpty &&
        rawDriverName != 'Simplicion' &&
        rawDriverName != 'Assigned Driver' &&
        rawDriverName != '—' &&
        rawDriverName != 'null';

    final bool isAssignedLifecycleStatus = status == 'ASSIGNED' ||
        status == 'ACCEPTED' ||
        status == 'ARRIVED' ||
        status == 'IN_PROGRESS' ||
        status == 'COMPLETED';

    final bool hasAssignedDriver = isAssignedLifecycleStatus &&
        (hasValidDriverName || trip['driverId'] != null || trip['driver'] != null);

    final bool isCancelled = status == 'CANCELLED';
    final bool isExpired = status == 'EXPIRED';
    final bool isNoDriver = status == 'NO_DRIVER_AVAILABLE' && !_retrySearchingOverride;
    final bool isSearching = !hasAssignedDriver &&
        !isCancelled &&
        !isExpired &&
        !isNoDriver &&
        (_retrySearchingOverride ||
            status == 'POSTED' ||
            status == 'DISPATCHING' ||
            status == 'OPEN' ||
            status == 'PENDING');

    final bool isCompleted = status.toUpperCase() == 'COMPLETED' ||
        (_trip?['completedAt'] != null && _trip!['completedAt'].toString().isNotEmpty) ||
        (req['status']?.toString().toUpperCase() == 'COMPLETED');
    final bool isArrived = status == 'ARRIVED' || status == 'IN_PROGRESS' || status == 'STARTED' || isCompleted;
    final bool isStarted = status == 'IN_PROGRESS' ||
        status == 'STARTED' ||
        (_trip?['startedAt'] != null && _trip!['startedAt'].toString().isNotEmpty) ||
        isCompleted;
    final bool isBeforeTripStart = (status == 'ASSIGNED' || status == 'ACCEPTED' || status == 'ARRIVED') && !isStarted && !isCompleted;

    final String driverName = hasAssignedDriver ? (rawDriverName ?? 'Assigned Driver') : '';
    final String rawDriverPhone = (trip['driverPhone'] ?? driver?['phone'] ?? driverUser?['phone'])?.toString() ?? '';
    final String driverPhone = (rawDriverPhone.isNotEmpty && rawDriverPhone != '—' && rawDriverPhone != 'null') ? rawDriverPhone : '';
    final String rawVehiclePlate = (trip['vehiclePlate'] ?? driver?['vehiclePlate'])?.toString() ?? '';
    final String vehiclePlate = (rawVehiclePlate.isNotEmpty && rawVehiclePlate != 'SDFDSDF31' && rawVehiclePlate != '—')
        ? rawVehiclePlate
        : 'Verified Fleet';
    final String vehicleModel = (trip['vehicleModel'] ??
            driver?['vehicleModel'] ??
            req['vehicleType'] ??
            trip['vehicleType'] ??
            'Fleet Vehicle')
        .toString();
    final String rating = (driver?['averageRating'] ?? driver?['rating'] ?? trip['rating'] ?? 5.0).toString();
    final String otp = (trip['startOtp'] ?? trip['otp'] ?? req['startOtp'] ?? '').toString();

    String extractAddress(dynamic loc) {
      if (loc == null) return '—';
      if (loc is String && loc.trim().isNotEmpty) return loc.trim();
      if (loc is Map) {
        return (loc['address'] ??
                loc['formattedAddress'] ??
                loc['name'] ??
                loc['title'] ??
                '—')
            .toString();
      }
      return loc.toString();
    }

    final pickupAddr = extractAddress(trip['pickupLocation'] ??
        req['pickupLocation'] ??
        trip['pickupAddress'] ??
        req['pickupAddress'] ??
        trip['pickup'] ??
        req['pickup']);

    final dropAddr = extractAddress(trip['dropLocation'] ??
        req['dropLocation'] ??
        trip['dropAddress'] ??
        req['dropAddress'] ??
        trip['drop'] ??
        req['drop']);

    final rateNum = _parseNum(req['ratePerVehicle'] ?? trip['agreedRate'] ?? req['suggestedBudget'] ?? req['totalAmount'], 800.0);
    final rateStr = '₹${rateNum.toStringAsFixed(0)}';
    final vehicleCategory = (req['vehicleType'] ?? trip['vehicleType'] ?? '').toString();
    final vehicleLabel = VehicleUtils.getDisplayLabel(vehicleCategory);
    final int maxSeats = VehicleUtils.getMaxSeats(
      vehicleCategory,
      _parseNum(req['maxCapacity'] ?? trip['maxCapacity'], 0).toInt(),
    );
    final String seatSpecText = maxSeats > 0 ? '$maxSeats Passenger Seats' : 'Capacity from selected category';
    final requiredQty = _parseNum(req['quantity'] ?? req['requiredQuantity'], 1).toInt();
    final assignedDrivers = req['assignedDrivers'] is List ? (req['assignedDrivers'] as List) : [];
    final wave = req['dispatchWaves']?.toString() ?? '1';

    final dispatchedAt = req['createdAt'] ?? trip['createdAt'];
    final dispatchedTimeStr = _formatDateTime(dispatchedAt?.toString());
    final reportingAt = req['reportingTime'] ?? trip['reportingTime'];
    final reportingTimeStr = (reportingAt != null && reportingAt.toString().isNotEmpty)
        ? _formatDateTime(reportingAt.toString())
        : 'Immediate Pickup';

    final rawTripId = trip['id']?.toString() ?? widget.tripId;
    final rawReqId = req['id']?.toString() ?? widget.requirementId;
    final displayCode = (hasAssignedDriver && rawTripId != null && rawTripId.length > 8)
        ? 'TRIP-${rawTripId.substring(0, 8).toUpperCase()}'
        : (rawReqId != null && rawReqId.length > 8
            ? 'REQ-${rawReqId.substring(0, 8).toUpperCase()}'
            : (rawTripId != null && rawTripId.length > 8
                ? 'TRIP-${rawTripId.substring(0, 8).toUpperCase()}'
                : 'REQ-ACTIVE'));

    final String headerTitle;
    if (hasAssignedDriver) {
      headerTitle = isCompleted ? 'Trip Completed' : 'Active Fleet Trip';
    } else if (isSearching) {
      headerTitle = 'Finding Your Driver';
    } else if (isCancelled) {
      headerTitle = 'Requirement Cancelled';
    } else if (isExpired) {
      headerTitle = 'Requirement Expired';
    } else if (isNoDriver) {
      headerTitle = 'No Driver Available';
    } else {
      headerTitle = 'Requirement Details';
    }

    final String appBarTitle = isSearching
        ? 'Finding Your Driver'
        : (isCancelled
            ? 'Requirement Cancelled'
            : (hasAssignedDriver ? 'Active Trip Tracking' : 'Booking Details'));

    Color statusColor = AppColors.primary;
    if (status == 'ARRIVED') statusColor = AppColors.warning;
    if (status == 'IN_PROGRESS') statusColor = AppColors.info;
    if (status == 'COMPLETED') statusColor = AppColors.success;
    if (status == 'CANCELLED' || status == 'EXPIRED') statusColor = AppColors.error;
    if (status == 'NO_DRIVER_AVAILABLE') statusColor = AppColors.warning;
    if (isSearching) statusColor = AppColors.primary;

    final String statusLabel = isSearching
        ? 'SEARCHING'
        : (isNoDriver ? 'NO DRIVER FOUND' : status.replaceAll('_', ' '));

    final timelineSteps = [
      {'time': 'Assigned', 'title': 'Driver Assigned & Accepted', 'isDone': isAssignedLifecycleStatus, 'isCurrent': status == 'ACCEPTED' || status == 'ASSIGNED'},
      {'time': 'Arrived', 'title': 'Driver Arrived at Pickup Location', 'isDone': isArrived, 'isCurrent': status == 'ARRIVED'},
      {'time': 'In-Transit', 'title': 'Trip In Progress with Live Telemetry', 'isDone': isStarted, 'isCurrent': status == 'IN_PROGRESS'},
      {'time': 'Completed', 'title': 'Dropoff & Trip Settlement', 'isDone': isCompleted, 'isCurrent': status == 'COMPLETED'},
    ];

    final driverPhoto = (trip['driverPhoto'] ?? driver?['photoUrl'] ?? driver?['profilePhotoUrl'] ?? driverUser?['photoUrl'])?.toString();

    return Scaffold(
      backgroundColor: isDark ? AppColors.bgDark : AppColors.bgLight,
      appBar: AppBar(
        backgroundColor: isDark ? AppColors.bgDark : AppColors.bgLight,
        elevation: 0,
        leading: IconButton(
          onPressed: () => context.pop(),
          icon: Icon(Icons.arrow_back, color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight),
        ),
        title: Text(
          appBarTitle,
          style: AppTypography.h3(
            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
            fontWeight: FontWeight.bold,
          ),
        ),
        actions: [
          IconButton(
            onPressed: () => _showRequirementDetailsBottomSheet(context),
            icon: const Icon(Icons.info_outline_rounded, color: AppColors.primary),
            tooltip: 'Booking Details',
          ),
          IconButton(
            onPressed: () => _loadData(silent: false),
            icon: const Icon(Icons.refresh, color: AppColors.primary),
            tooltip: 'Refresh Status',
          ),
          IconButton(
            onPressed: _showEmergencyDialog,
            icon: const Icon(Icons.emergency_rounded, color: AppColors.error),
            tooltip: 'Emergency SOS',
          ),
        ],
      ),
      body: SafeArea(
        child: _isLoading
            ? const Center(child: CircularProgressIndicator())
            : _errorMessage != null && _trip == null && _requirement == null
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(AppSpacing.lg),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          const Icon(Icons.error_outline, size: 48, color: AppColors.error),
                          const SizedBox(height: 12),
                          Text(_errorMessage!, textAlign: TextAlign.center),
                          const SizedBox(height: 16),
                          ElevatedButton(onPressed: () => _loadData(silent: false), child: const Text('Retry')),
                        ],
                      ),
                    ),
                  )
                : SingleChildScrollView(
                    padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md, vertical: AppSpacing.sm),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        // ── Header Row: Code + Status Badge ─────────────────────
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          crossAxisAlignment: CrossAxisAlignment.center,
                          children: [
                            Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  headerTitle,
                                  style: AppTypography.h3(
                                    color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                Text(
                                  displayCode,
                                  style: AppTypography.caption(
                                    color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                  ),
                                ),
                              ],
                            ),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                              decoration: BoxDecoration(
                                color: statusColor.withValues(alpha: 0.15),
                                borderRadius: BorderRadius.circular(AppRadius.sm),
                                border: Border.all(color: statusColor.withValues(alpha: 0.4)),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  if (status == 'IN_PROGRESS' || status == 'ARRIVED' || isSearching)
                                    AnimatedBuilder(
                                      animation: _pulseController,
                                      builder: (context, _) => Container(
                                        width: 8,
                                        height: 8,
                                        margin: const EdgeInsets.only(right: 6),
                                        decoration: BoxDecoration(
                                          shape: BoxShape.circle,
                                          color: statusColor,
                                          boxShadow: [
                                            BoxShadow(
                                              color: statusColor.withValues(alpha: _pulseController.value * 0.8),
                                              blurRadius: 6,
                                            ),
                                          ],
                                        ),
                                      ),
                                    ),
                                  Text(
                                    statusLabel,
                                    style: TextStyle(color: statusColor, fontWeight: FontWeight.bold, fontSize: 12),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),

                        const SizedBox(height: 10),

                        // ── Minimalist Metadata Pills ────
                        Wrap(
                          spacing: 8,
                          runSpacing: 6,
                          children: [
                            // Rate per Vehicle Pill
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                              decoration: BoxDecoration(
                                color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                                borderRadius: BorderRadius.circular(AppRadius.full),
                                border: Border.all(color: AppColors.primary.withValues(alpha: 0.3)),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  const Text('Rate: ', style: TextStyle(fontSize: 11, color: AppColors.slate500)),
                                  Text(
                                    '$rateStr / veh',
                                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: AppColors.primary),
                                  ),
                                ],
                              ),
                            ),

                            // Vehicle Category & Seat Capacity Pill
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                              decoration: BoxDecoration(
                                color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                                borderRadius: BorderRadius.circular(AppRadius.full),
                                border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
                              ),
                              child: Text(
                                '$vehicleLabel • $seatSpecText • $requiredQty Veh',
                                style: TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.w600,
                                  color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                                ),
                              ),
                            ),

                            // Escort badge if applicable
                            if (req['hasEscort'] == true || req['escortRequired'] == true)
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                decoration: BoxDecoration(
                                  color: AppColors.accentPurple.withValues(alpha: 0.15),
                                  borderRadius: BorderRadius.circular(AppRadius.full),
                                ),
                                child: const Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Icon(Icons.security_rounded, size: 12, color: AppColors.accentPurple),
                                    SizedBox(width: 4),
                                    Text('Escort', style: TextStyle(fontSize: 11, color: AppColors.accentPurple, fontWeight: FontWeight.bold)),
                                  ],
                                ),
                              ),
                          ],
                        ),

                        const SizedBox(height: AppSpacing.md),

                        // ── Searching / Dispatching Radar Card ─────────────────
                        if (isSearching) ...[
                          Container(
                            padding: const EdgeInsets.all(AppSpacing.md),
                            decoration: BoxDecoration(
                              gradient: LinearGradient(
                                colors: [
                                  AppColors.primary.withValues(alpha: isDark ? 0.2 : 0.08),
                                  AppColors.accentPurple.withValues(alpha: isDark ? 0.15 : 0.04),
                                ],
                                begin: Alignment.topLeft,
                                end: Alignment.bottomRight,
                              ),
                              borderRadius: BorderRadius.circular(AppRadius.lg),
                              border: Border.all(color: AppColors.primary.withValues(alpha: 0.35)),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    AnimatedBuilder(
                                      animation: _pulseController,
                                      builder: (context, _) => Container(
                                        width: 36,
                                        height: 36,
                                        decoration: BoxDecoration(
                                          shape: BoxShape.circle,
                                          color: AppColors.primary.withValues(alpha: 0.2 + (_pulseController.value * 0.2)),
                                          border: Border.all(
                                            color: AppColors.primary.withValues(alpha: 0.4 + (_pulseController.value * 0.4)),
                                            width: 2,
                                          ),
                                        ),
                                        child: const Icon(Icons.radar_rounded, color: AppColors.primary, size: 20),
                                      ),
                                    ),
                                    const SizedBox(width: 12),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Row(
                                            children: [
                                              Flexible(
                                                child: Text(
                                                  'Broadcasting Dispatch Waves',
                                                  style: AppTypography.body(
                                                    color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                                    fontWeight: FontWeight.bold,
                                                  ),
                                                  overflow: TextOverflow.ellipsis,
                                                ),
                                              ),
                                              const SizedBox(width: 6),
                                              Container(
                                                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                                decoration: BoxDecoration(
                                                  color: AppColors.primary.withValues(alpha: 0.2),
                                                  borderRadius: BorderRadius.circular(AppRadius.xs),
                                                ),
                                                child: Text(
                                                  'Wave $wave of ${_parseNum(req['maxWaves'], 3).toInt()}',
                                                  style: const TextStyle(
                                                    fontSize: 10,
                                                    fontWeight: FontWeight.bold,
                                                    color: AppColors.primary,
                                                  ),
                                                ),
                                              ),
                                            ],
                                          ),
                                          const SizedBox(height: 3),
                                          Text(
                                            'Pinging verified drivers sequentially. Once any driver accepts, dispatch cuts off instantly and OTP is generated.',
                                            style: TextStyle(
                                              fontSize: 11,
                                              color: isDark ? AppColors.textSecondaryDark : AppColors.slate700,
                                              height: 1.3,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 12),
                                const Divider(height: 1),
                                const SizedBox(height: 10),
                                // Vehicle Sizing & Timing Grid
                                Row(
                                  children: [
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Text('VEHICLE & CAPACITY', style: AppTypography.caption(color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight, fontSize: 10, fontWeight: FontWeight.bold)),
                                          const SizedBox(height: 2),
                                          Text(
                                            '$vehicleLabel • $seatSpecText',
                                            style: TextStyle(
                                              fontSize: 12,
                                              fontWeight: FontWeight.w600,
                                              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Text('DISPATCHED AT', style: AppTypography.caption(color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight, fontSize: 10, fontWeight: FontWeight.bold)),
                                          const SizedBox(height: 2),
                                          Text(
                                            dispatchedTimeStr,
                                            style: TextStyle(
                                              fontSize: 12,
                                              fontWeight: FontWeight.w600,
                                              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 10),
                                Row(
                                  children: [
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Text('REPORTING SCHEDULE', style: AppTypography.caption(color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight, fontSize: 10, fontWeight: FontWeight.bold)),
                                          const SizedBox(height: 2),
                                          Text(
                                            reportingTimeStr,
                                            style: TextStyle(
                                              fontSize: 12,
                                              fontWeight: FontWeight.w600,
                                              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Text('ESCROW SECURED', style: AppTypography.caption(color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight, fontSize: 10, fontWeight: FontWeight.bold)),
                                          const SizedBox(height: 2),
                                          const Text(
                                            '100% Guaranteed Fare',
                                            style: TextStyle(
                                              fontSize: 12,
                                              fontWeight: FontWeight.w600,
                                              color: AppColors.success,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 12),
                                LiveApproachedDriversList(
                                  offers: req['offers'] is List ? (req['offers'] as List) : const [],
                                  isDark: isDark,
                                ),
                                const SizedBox(height: 12),
                                SizedBox(
                                  width: double.infinity,
                                  child: OutlinedButton.icon(
                                    onPressed: () => _confirmCancelRequirement(context, rawReqId ?? ''),
                                    icon: const Icon(Icons.close_rounded, size: 16, color: AppColors.error),
                                    label: const Text('Cancel Requirement & Refund Escrow', style: TextStyle(color: AppColors.error, fontWeight: FontWeight.bold, fontSize: 12)),
                                    style: OutlinedButton.styleFrom(
                                      side: BorderSide(color: AppColors.error.withValues(alpha: 0.5)),
                                      padding: const EdgeInsets.symmetric(vertical: 8),
                                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(height: AppSpacing.md),
                        ],

                        // ── Multi-Cab Batch Overview Banner (from Run Today) ─────
                        if (widget.initialData?['isBatch'] == true &&
                            widget.initialData?['batchItems'] is List &&
                            (widget.initialData!['batchItems'] as List).length > 1) ...[
                          Builder(
                            builder: (context) {
                              final batchItems = (widget.initialData!['batchItems'] as List)
                                  .whereType<Map>()
                                  .map((m) => Map<String, dynamic>.from(m))
                                  .toList();
                              final groupName =
                                  widget.initialData?['groupName']?.toString() ?? 'Fleet Batch';
                              return Container(
                                margin: const EdgeInsets.only(bottom: AppSpacing.md),
                                padding: const EdgeInsets.all(AppSpacing.md),
                                decoration: BoxDecoration(
                                  color: AppColors.primary.withValues(alpha: 0.08),
                                  borderRadius: BorderRadius.circular(AppRadius.lg),
                                  border: Border.all(
                                    color: AppColors.primary.withValues(alpha: 0.25),
                                  ),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      children: [
                                        const Icon(Icons.layers_rounded,
                                            size: 18, color: AppColors.primary),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: Text(
                                            '$groupName · ${batchItems.length} Cabs Dispatched',
                                            style: const TextStyle(
                                              fontWeight: FontWeight.bold,
                                              fontSize: 13,
                                              color: AppColors.primary,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 8),
                                    Wrap(
                                      spacing: 8,
                                      runSpacing: 6,
                                      children: batchItems.asMap().entries.map((entry) {
                                        final idx = entry.key;
                                        final item = entry.value;
                                        final id = (item['id'] ?? item['requirementId'])?.toString();
                                        final isSelected = id != null && id == rawReqId;
                                        final vehType =
                                            (item['vehicleType'] ?? 'CAB').toString().toUpperCase();
                                        return InkWell(
                                          onTap: (id == null || isSelected)
                                              ? null
                                              : () {
                                                  context.pushReplacement(
                                                    AppRoutes.userRequirementDetailsScreen,
                                                    extra: {
                                                      ...item,
                                                      'requirementId': id,
                                                      'isBatch': true,
                                                      'batchId': widget.initialData?['batchId'],
                                                      'groupName': groupName,
                                                      'totalCabs': batchItems.length,
                                                      'batchItems': batchItems,
                                                    },
                                                  );
                                                },
                                          borderRadius: BorderRadius.circular(AppRadius.pill),
                                          child: Container(
                                            padding: const EdgeInsets.symmetric(
                                              horizontal: 10,
                                              vertical: 5,
                                            ),
                                            decoration: BoxDecoration(
                                              color: isSelected
                                                  ? AppColors.primary
                                                  : (isDark
                                                      ? AppColors.surfaceDark
                                                      : AppColors.surfaceLight),
                                              borderRadius: BorderRadius.circular(AppRadius.pill),
                                              border: Border.all(
                                                color: isSelected
                                                    ? AppColors.primary
                                                    : AppColors.borderLight,
                                              ),
                                            ),
                                            child: Text(
                                              'Cab #${idx + 1} · $vehType',
                                              style: TextStyle(
                                                fontSize: 11,
                                                fontWeight: FontWeight.w600,
                                                color: isSelected
                                                    ? Colors.white
                                                    : (isDark
                                                        ? AppColors.textPrimaryDark
                                                        : AppColors.textPrimaryLight),
                                              ),
                                            ),
                                          ),
                                        );
                                      }).toList(),
                                    ),
                                  ],
                                ),
                              );
                            },
                          ),
                        ],

                        // ── Cancelled Red Alert Summary Card ────────────────────
                        if (isCancelled) ...[
                          Builder(
                            builder: (context) {
                              final rawRole = (_trip?['cancelledByRole'] ?? req['cancelledByRole'] ?? '').toString().trim().toUpperCase();
                              final cancellerLabel = rawRole == 'DRIVER'
                                  ? 'Driver'
                                  : rawRole == 'VENDOR'
                                      ? 'You (Vendor)'
                                      : rawRole == 'ADMIN'
                                          ? 'Admin'
                                          : 'System';
                              final reasonText = (_trip?['cancellationReason'] ?? req['cancellationReason'] ?? '').toString().trim();
                              final refundNum = _parseNum(_trip?['cancellationRefundAmount'], 0);
                              final fineNum = _parseNum(_trip?['cancellationFineAmount'], 0);
                              final refundLabel = refundNum > 0
                                  ? '₹${refundNum.toStringAsFixed(0)} refunded to your wallet${fineNum > 0 ? ' (₹${fineNum.toStringAsFixed(0)} fine deducted)' : ''}.'
                                  : 'Escrow hold released / refunded to your wallet ($rateStr).';

                              return Container(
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
                                        const Icon(Icons.error_rounded, color: AppColors.error, size: 28),
                                        const SizedBox(width: 10),
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            children: [
                                              Text(
                                                'Ride Cancelled by $cancellerLabel',
                                                style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15, color: AppColors.error),
                                              ),
                                              const SizedBox(height: 3),
                                              Text(
                                                reasonText.isNotEmpty
                                                    ? 'Reason: $reasonText'
                                                    : 'This ride has been cancelled and will not be dispatched further.',
                                                style: TextStyle(fontSize: 12, color: isDark ? AppColors.textPrimaryDark : AppColors.slate700),
                                              ),
                                            ],
                                          ),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 10),
                                    Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                      decoration: BoxDecoration(
                                        color: isDark ? AppColors.surfaceDark : Colors.white,
                                        borderRadius: BorderRadius.circular(AppRadius.sm),
                                        border: Border.all(color: AppColors.error.withValues(alpha: 0.3)),
                                      ),
                                      child: Row(
                                        children: [
                                          const Icon(Icons.account_balance_wallet_outlined, size: 16, color: AppColors.success),
                                          const SizedBox(width: 8),
                                          Expanded(
                                            child: Text(
                                              refundLabel,
                                              style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: AppColors.success),
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                    const SizedBox(height: 12),
                                    SizedBox(
                                      width: double.infinity,
                                      child: ElevatedButton.icon(
                                        onPressed: () => context.push(AppRoutes.userCreateRequirementScreen),
                                        icon: const Icon(Icons.replay_rounded, size: 18, color: Colors.white),
                                        label: const Text(
                                          'Rebook Trip',
                                          style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
                                        ),
                                        style: ElevatedButton.styleFrom(
                                          backgroundColor: AppColors.primary,
                                          padding: const EdgeInsets.symmetric(vertical: 12),
                                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              );
                            },
                          ),
                          const SizedBox(height: AppSpacing.md),
                        ],

                        // ── Expired Summary Card ──────────────────────────────
                        if (isExpired) ...[
                          Container(
                            padding: const EdgeInsets.all(AppSpacing.md),
                            decoration: BoxDecoration(
                              color: AppColors.slate500.withValues(alpha: 0.12),
                              borderRadius: BorderRadius.circular(AppRadius.lg),
                              border: Border.all(color: AppColors.slate500.withValues(alpha: 0.35)),
                            ),
                            child: Row(
                              children: [
                                const Icon(Icons.timer_off_outlined, color: AppColors.slate500, size: 28),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      const Text(
                                        'Requirement Expired',
                                        style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: AppColors.slate500),
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        'Reporting time elapsed without assignment. Escrow funds returned to wallet.',
                                        style: TextStyle(fontSize: 11, color: isDark ? AppColors.textSecondaryDark : AppColors.slate700),
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(height: AppSpacing.md),
                        ],

                        // ── No Driver Available Warning Banner ─────────────────
                        if (isNoDriver) ...[
                          Container(
                            padding: const EdgeInsets.all(AppSpacing.md),
                            decoration: BoxDecoration(
                              color: AppColors.warning.withValues(alpha: 0.12),
                              borderRadius: BorderRadius.circular(AppRadius.lg),
                              border: Border.all(color: AppColors.warning.withValues(alpha: 0.4)),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    const Icon(Icons.info_outline_rounded, color: AppColors.warning, size: 26),
                                    const SizedBox(width: 10),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            (_parseNum(req['dispatchWaves'], 0) >= _parseNum(req['maxWaves'], 3).toInt()) ? 'No Drivers Accepted' : 'No Driver Available Nearby',
                                            style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: AppColors.warning),
                                          ),
                                          const SizedBox(height: 2),
                                          Text(
                                            (_parseNum(req['dispatchWaves'], 0) >= _parseNum(req['maxWaves'], 3).toInt())
                                              ? 'All ${_parseNum(req['maxWaves'], 3).toInt()} dispatch waves completed without driver acceptance. You can retry dispatch or cancel for escrow refund.'
                                              : 'No verified drivers with matching vehicle currently found nearby. Tap retry to search again or cancel for refund.',
                                            style: TextStyle(fontSize: 11, color: isDark ? AppColors.textSecondaryDark : AppColors.slate700),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 10),
                                Row(
                                  children: [
                                    Expanded(
                                      child: ElevatedButton(
                                        onPressed: () => _handleRetryDispatch(context, rawReqId ?? ''),
                                        style: ElevatedButton.styleFrom(
                                          backgroundColor: AppColors.warning,
                                          padding: const EdgeInsets.symmetric(vertical: 8),
                                        ),
                                        child: const Text('Retry Dispatch Waves', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 12)),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: OutlinedButton(
                                        onPressed: () => _confirmCancelRequirement(context, rawReqId ?? ''),
                                        style: OutlinedButton.styleFrom(
                                          padding: const EdgeInsets.symmetric(vertical: 8),
                                        ),
                                        child: const Text('Cancel & Refund', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12)),
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(height: AppSpacing.md),
                        ],

                        // ── Trip Completed Celebration Card ────────────────────
                        if (isCompleted) ...[
                          Container(
                            padding: const EdgeInsets.all(AppSpacing.md),
                            decoration: BoxDecoration(
                              color: AppColors.success.withValues(alpha: 0.12),
                              borderRadius: BorderRadius.circular(AppRadius.lg),
                              border: Border.all(color: AppColors.success.withValues(alpha: 0.4)),
                            ),
                            child: Row(
                              children: [
                                const Icon(Icons.check_circle_rounded, color: AppColors.success, size: 36),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      const Text(
                                        'Trip Completed Successfully',
                                        style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: AppColors.success),
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        'Dropoff confirmed. Please rate your driver experience.',
                                        style: TextStyle(fontSize: 11, color: isDark ? AppColors.textSecondaryDark : AppColors.slate700),
                                      ),
                                    ],
                                  ),
                                ),
                                TripRatingBottomSheet.isTripRatedSync(_trip?['id']?.toString() ?? widget.tripId ?? '')
                                    ? Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                        decoration: BoxDecoration(
                                          color: AppColors.success.withValues(alpha: 0.15),
                                          borderRadius: BorderRadius.circular(AppRadius.sm),
                                          border: Border.all(color: AppColors.success.withValues(alpha: 0.3)),
                                        ),
                                        child: const Row(
                                          mainAxisSize: MainAxisSize.min,
                                          children: [
                                            Icon(Icons.star_rounded, color: AppColors.starAmber, size: 16),
                                            SizedBox(width: 4),
                                            Text('Rated', style: TextStyle(color: AppColors.success, fontWeight: FontWeight.bold, fontSize: 12)),
                                          ],
                                        ),
                                      )
                                    : ElevatedButton(
                                        onPressed: () {
                                          final tripId = _trip?['id']?.toString() ?? widget.tripId ?? '';
                                          TripRatingBottomSheet.show(
                                            context: context,
                                            tripId: tripId,
                                            targetName: driverName,
                                            vehicleInfo: vehiclePlate,
                                            isReviewingDriver: true,
                                            onReviewSubmitted: () {
                                              if (mounted) setState(() {});
                                              _loadData(silent: true);
                                            },
                                          );
                                        },
                                        style: ElevatedButton.styleFrom(
                                          backgroundColor: AppColors.starAmber,
                                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                        ),
                                        child: const Text('Rate Driver', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 12)),
                                      ),
                              ],
                            ),
                          ),
                          const SizedBox(height: AppSpacing.md),
                        ],

                        // ── Driver Arrival Notification Banner ─────────────────
                        if (status == 'ARRIVED') ...[
                          Container(
                            padding: const EdgeInsets.all(AppSpacing.md),
                            decoration: BoxDecoration(
                              color: AppColors.warning.withValues(alpha: 0.15),
                              borderRadius: BorderRadius.circular(AppRadius.lg),
                              border: Border.all(color: AppColors.warning.withValues(alpha: 0.4)),
                            ),
                            child: Row(
                              children: [
                                const Icon(Icons.location_on, color: AppColors.warning, size: 28),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        'Driver has arrived at pickup location',
                                        style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: isDark ? AppColors.textPrimaryDark : AppColors.slate900),
                                      ),
                                      const SizedBox(height: 2),
                                      const Text(
                                        'Please share your 4-digit Ride Start OTP below to start the ride.',
                                        style: TextStyle(fontSize: 11, color: AppColors.slate600),
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(height: AppSpacing.md),
                        ],

                        // ── Multi-Vehicle Tabs (For Bulk Bookings) ───────────────
                        if (assignedDrivers.length > 1) ...[
                          SingleChildScrollView(
                            scrollDirection: Axis.horizontal,
                            child: Row(
                              children: List.generate(assignedDrivers.length, (idx) {
                                final isSelected = idx == _selectedVehicleIndex;
                                final d = assignedDrivers[idx] as Map<String, dynamic>;
                                final dName = (d['driverName'] ?? d['fullName'] ?? 'Driver ${idx + 1}').toString();
                                return Padding(
                                  padding: const EdgeInsets.only(right: 8.0, bottom: 8.0),
                                  child: ChoiceChip(
                                    label: Text('Vehicle ${idx + 1}: $dName'),
                                    selected: isSelected,
                                    onSelected: (selected) {
                                      if (selected) {
                                        final selTripId = (d['tripId'] ?? d['id'])?.toString();
                                        setState(() {
                                          _selectedVehicleIndex = idx;
                                          _trip = {
                                            'id': selTripId,
                                            'status': d['status'] ?? 'ASSIGNED',
                                            'startOtp': d['startOtp'] ?? d['otp'],
                                            'driver': d['driver'] ?? d,
                                            'driverName': dName,
                                            'driverPhone': d['driverPhone'] ?? d['phone'],
                                            'vehiclePlate': d['vehiclePlate'] ?? d['plate'],
                                            'vehicleModel': d['vehicleModel'] ?? d['vehicleType'],
                                            'pickupLocation': req['pickupLocation'] ?? req['pickupAddress'],
                                            'dropLocation': req['dropLocation'] ?? req['dropAddress'],
                                            'agreedRate': req['ratePerVehicle'],
                                          };
                                        });
                                        if (selTripId != null && selTripId.isNotEmpty) {
                                          unawaited(_loadData(silent: true));
                                        }
                                      }
                                    },
                                    selectedColor: AppColors.primary,
                                    labelStyle: TextStyle(
                                      color: isSelected ? Colors.white : (isDark ? Colors.white70 : Colors.black87),
                                      fontWeight: isSelected ? FontWeight.bold : FontWeight.normal,
                                      fontSize: 12,
                                    ),
                                  ),
                                );
                              }),
                            ),
                          ),
                          const SizedBox(height: AppSpacing.xs),
                        ],

                        // ── Driver Profile Card (Only shown when a driver is actually assigned & accepted) ──
                        if (hasAssignedDriver) ...[
                          Container(
                            padding: const EdgeInsets.all(AppSpacing.md),
                            decoration: BoxDecoration(
                              color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                              borderRadius: BorderRadius.circular(AppRadius.lg),
                              border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
                              boxShadow: [
                                BoxShadow(
                                  color: Colors.black.withValues(alpha: isDark ? 0.3 : 0.05),
                                  blurRadius: 10,
                                  offset: const Offset(0, 3),
                                ),
                              ],
                            ),
                            child: Row(
                              children: [
                                AppProfileAvatar(
                                  radius: 24,
                                  imageUrl: driverPhoto,
                                  name: driverName,
                                  isDark: isDark,
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Row(
                                        children: [
                                          Flexible(
                                            child: Text(
                                              driverName,
                                              style: AppTypography.h4(
                                                color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                                fontWeight: FontWeight.bold,
                                              ),
                                              overflow: TextOverflow.ellipsis,
                                            ),
                                          ),
                                          const SizedBox(width: 4),
                                          const Icon(Icons.verified_rounded, size: 16, color: AppColors.primary),
                                          const SizedBox(width: 6),
                                          Row(
                                            children: [
                                              const Icon(Icons.star_rounded, size: 14, color: AppColors.starAmber),
                                              const SizedBox(width: 2),
                                              Text(rating, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
                                            ],
                                          ),
                                        ],
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        '$vehiclePlate • $vehicleModel ($seatSpecText)',
                                        style: AppTypography.caption(
                                          color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                        ),
                                      ),
                                      if (driverPhone != '—')
                                        Padding(
                                          padding: const EdgeInsets.only(top: 2.0),
                                          child: InkWell(
                                            onTap: () => _callDriver(driverPhone),
                                            child: Text(
                                              'Phone: $driverPhone',
                                              style: TextStyle(
                                                fontSize: 11,
                                                color: isDark ? AppColors.primary : AppColors.primaryDark,
                                                fontWeight: FontWeight.w600,
                                                decoration: TextDecoration.underline,
                                              ),
                                            ),
                                          ),
                                        ),
                                    ],
                                  ),
                                ),
                                // Communication Actions: Chat & Call Buttons
                                Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    AppBouncingWrapper(
                                      onTap: () => _openChatWithDriver(trip, driverName, driverPhone),
                                      child: Container(
                                        padding: const EdgeInsets.all(10),
                                        decoration: BoxDecoration(
                                          color: AppColors.accentBlue.withValues(alpha: 0.15),
                                          shape: BoxShape.circle,
                                        ),
                                        child: const Icon(Icons.chat_bubble_outline_rounded, color: AppColors.accentBlue, size: 18),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    AppBouncingWrapper(
                                      onTap: () => _callDriver(driverPhone),
                                      child: Container(
                                        padding: const EdgeInsets.all(10),
                                        decoration: BoxDecoration(
                                          color: AppColors.primary.withValues(alpha: 0.15),
                                          shape: BoxShape.circle,
                                        ),
                                        child: const Icon(Icons.phone, color: AppColors.primary, size: 18),
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(height: AppSpacing.md),
                        ],

                        // ── Start OTP Verification Card (Only visible before trip start; hidden after completing the ride) ──
                        if (hasAssignedDriver && isBeforeTripStart && !isStarted && !isCompleted && !isCancelled && otp.isNotEmpty && otp != '—') ...[
                          Container(
                            padding: const EdgeInsets.all(AppSpacing.md),
                            decoration: BoxDecoration(
                              gradient: LinearGradient(
                                colors: [
                                  AppColors.primary.withValues(alpha: 0.12),
                                  AppColors.accentPurple.withValues(alpha: 0.08),
                                ],
                              ),
                              borderRadius: BorderRadius.circular(AppRadius.lg),
                              border: Border.all(color: AppColors.primary.withValues(alpha: 0.35)),
                            ),
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      children: [
                                        const Icon(Icons.lock_outline_rounded, size: 16, color: AppColors.primary),
                                        const SizedBox(width: 4),
                                        Text(
                                          'START TRIP OTP',
                                          style: AppTypography.caption(
                                            color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                            fontWeight: FontWeight.bold,
                                          ),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 2),
                                    Text(
                                      'Share with driver at pickup to begin',
                                      style: TextStyle(
                                        fontSize: 11,
                                        color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                                      ),
                                    ),
                                  ],
                                ),
                                AppBouncingWrapper(
                                  onTap: () {
                                    Clipboard.setData(ClipboardData(text: otp.toString()));
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      const SnackBar(
                                        content: Text('Trip OTP copied to clipboard!'),
                                        duration: Duration(seconds: 2),
                                      ),
                                    );
                                  },
                                  child: Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                                    decoration: BoxDecoration(
                                      color: AppColors.primary,
                                      borderRadius: BorderRadius.circular(AppRadius.md),
                                      boxShadow: [
                                        BoxShadow(
                                          color: AppColors.primary.withValues(alpha: 0.35),
                                          blurRadius: 8,
                                        ),
                                      ],
                                    ),
                                    child: Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        Text(
                                          otp.toString(),
                                          style: const TextStyle(
                                            fontSize: 18,
                                            fontWeight: FontWeight.w800,
                                            letterSpacing: 3,
                                            color: Colors.white,
                                          ),
                                        ),
                                        const SizedBox(width: 6),
                                        const Icon(Icons.copy_rounded, size: 14, color: Colors.white70),
                                      ],
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(height: AppSpacing.md),
                        ],

                        // ── Locations Card (Pickup & Drop) ──────────────────────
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
                                  const Icon(Icons.my_location_rounded, size: 16, color: AppColors.success),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text('Pickup Location', style: AppTypography.caption(color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight)),
                                        Text(pickupAddr, style: AppTypography.body(color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight, fontWeight: FontWeight.bold)),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                              for (int i = 0; i < (LocationAddressUtils.extractIntermediateStops(_trip).isNotEmpty ? LocationAddressUtils.extractIntermediateStops(_trip) : LocationAddressUtils.extractIntermediateStops(_requirement)).length; i++) ...[
                                const Padding(
                                  padding: EdgeInsets.symmetric(vertical: 6.0),
                                  child: Divider(),
                                ),
                                Builder(builder: (context) {
                                  final stopAddresses = LocationAddressUtils.extractIntermediateStops(_trip).isNotEmpty
                                      ? LocationAddressUtils.extractIntermediateStops(_trip)
                                      : LocationAddressUtils.extractIntermediateStops(_requirement);
                                  final liveStops = _trip != null ? TripGeofenceHelper.stopStatuses(_trip!) : const <Map<String, dynamic>>[];
                                  final liveStop = i < liveStops.length ? liveStops[i] : null;
                                  final reachedAt = liveStop?['reachedAt']?.toString();
                                  final withinRadius = liveStop?['withinRadius'] == true;
                                  final distM = liveStop?['distanceMeters'] as int?;
                                  final String? badgeLabel = reachedAt != null
                                      ? 'Reached (100m)'
                                      : (withinRadius
                                          ? 'Within 100m'
                                          : (distM != null
                                              ? (distM >= 1000 ? '${(distM / 1000).toStringAsFixed(1)} km' : '${distM}m away')
                                              : (hasAssignedDriver ? 'Pending' : null)));
                                  final Color badgeColor = (reachedAt != null || withinRadius)
                                      ? AppColors.success
                                      : AppColors.warning;
                                  return Row(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Icon(
                                        reachedAt != null ? Icons.check_circle_rounded : Icons.alt_route_rounded,
                                        size: 16,
                                        color: reachedAt != null ? AppColors.success : AppColors.warning,
                                      ),
                                      const SizedBox(width: 10),
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment: CrossAxisAlignment.start,
                                          children: [
                                            Row(
                                              children: [
                                                Text('Stop ${i + 1}', style: AppTypography.caption(color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight)),
                                                if (badgeLabel != null) ...[
                                                  const SizedBox(width: 8),
                                                  Container(
                                                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                                    decoration: BoxDecoration(
                                                      color: badgeColor.withValues(alpha: 0.14),
                                                      borderRadius: BorderRadius.circular(AppRadius.xs),
                                                    ),
                                                    child: Text(
                                                      badgeLabel,
                                                      style: TextStyle(
                                                        fontSize: 10,
                                                        fontWeight: FontWeight.bold,
                                                        color: badgeColor,
                                                      ),
                                                    ),
                                                  ),
                                                ],
                                              ],
                                            ),
                                            const SizedBox(height: 2),
                                            Text(
                                              stopAddresses[i],
                                              style: AppTypography.body(color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight, fontWeight: FontWeight.w600),
                                            ),
                                          ],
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
                                  const Icon(Icons.pin_drop_rounded, size: 16, color: AppColors.error),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text('Drop Location', style: AppTypography.caption(color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight)),
                                        Text(dropAddr, style: AppTypography.body(color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight, fontWeight: FontWeight.bold)),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                              if ((_trip != null && !isCompleted && !isCancelled) ||
                                  (_trip == null &&
                                      _requirement != null &&
                                      ((_requirement!['assignedQuantity'] as num?)?.toInt() ?? 0) == 0 &&
                                      const {'POSTED', 'DISPATCHING', 'OPEN', 'NO_DRIVER_AVAILABLE', 'SCHEDULED'}
                                          .contains((_requirement!['status'] ?? '').toString().toUpperCase()))) ...[
                                const SizedBox(height: 10),
                                Align(
                                  alignment: Alignment.centerRight,
                                  child: TextButton.icon(
                                    onPressed: () async {
                                      final updated = _trip != null
                                          ? await TripAddressEditorSheet.show(context, trip: _trip!)
                                          : await TripAddressEditorSheet.show(context, requirement: _requirement);
                                      if (updated != null && mounted) {
                                        await _loadData(silent: false);
                                      }
                                    },
                                    icon: const Icon(Icons.edit_location_alt_outlined, size: 16),
                                    label: Text(
                                      isStarted ? 'Update Drop Address' : 'Update Pickup / Drop',
                                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold),
                                    ),
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),

                        // ── Timeline Stepper Section (Only shown when driver is assigned & accepted) ──
                        if (hasAssignedDriver) ...[
                          const SizedBox(height: AppSpacing.lg),
                          Text(
                            'Trip Lifecycle',
                            style: AppTypography.h3(
                              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          const SizedBox(height: AppSpacing.sm),

                          Container(
                            padding: const EdgeInsets.all(AppSpacing.md),
                            decoration: BoxDecoration(
                              color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                              borderRadius: BorderRadius.circular(AppRadius.lg),
                              border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
                            ),
                            child: Column(
                              children: List.generate(timelineSteps.length, (index) {
                                final step = timelineSteps[index];
                                final isDone = step['isDone'] == true;
                                final isCurrent = step['isCurrent'] == true;
                                final isLast = index == timelineSteps.length - 1;

                                return Row(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    SizedBox(
                                      width: 80,
                                      child: Text(
                                        step['time'] as String,
                                        style: TextStyle(
                                          fontSize: 11,
                                          fontWeight: FontWeight.bold,
                                          color: isDone ? (isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight) : AppColors.slate400,
                                        ),
                                      ),
                                    ),
                                    Column(
                                      children: [
                                        if (isCurrent)
                                          AnimatedBuilder(
                                            animation: _pulseController,
                                            builder: (context, _) {
                                              return Container(
                                                width: 14,
                                                height: 14,
                                                decoration: BoxDecoration(
                                                  color: AppColors.primary,
                                                  shape: BoxShape.circle,
                                                  boxShadow: [
                                                    BoxShadow(
                                                      color: AppColors.primary.withValues(alpha: _pulseController.value * 0.7),
                                                      blurRadius: 10,
                                                      spreadRadius: 2,
                                                    ),
                                                  ],
                                                ),
                                              );
                                            },
                                          )
                                        else
                                          Container(
                                            width: 12,
                                            height: 12,
                                            decoration: BoxDecoration(
                                              color: isDone ? AppColors.primary : (isDark ? AppColors.slate700 : AppColors.slate400),
                                              shape: BoxShape.circle,
                                            ),
                                          ),
                                        if (!isLast) Container(width: 2, height: 32, color: isDone ? AppColors.primary : (isDark ? AppColors.slate800 : AppColors.slate300)),
                                      ],
                                    ),
                                    const SizedBox(width: 12),
                                    Expanded(
                                      child: Padding(
                                        padding: const EdgeInsets.only(bottom: 16.0),
                                        child: Text(
                                          step['title'] as String,
                                          style: TextStyle(
                                            fontSize: 12,
                                            fontWeight: isDone ? FontWeight.bold : FontWeight.normal,
                                            color: isDone ? (isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight) : AppColors.slate400,
                                          ),
                                        ),
                                      ),
                                    ),
                                  ],
                                );
                              }),
                            ),
                          ),
                        ],

                        const SizedBox(height: AppSpacing.lg),

                        if (hasAssignedDriver && !isCompleted && !isCancelled && _trip != null) ...[
                          Builder(builder: (context) {
                            final tripMap = _trip!;
                            final canCancelNow = TripGeofenceHelper.canVendorCancelTrip(tripMap);
                            final pickupDistM = TripGeofenceHelper.pickupDistanceMeters(tripMap);
                            if (canCancelNow) {
                              return Padding(
                                padding: const EdgeInsets.only(bottom: AppSpacing.sm),
                                child: SizedBox(
                                  width: double.infinity,
                                  child: OutlinedButton.icon(
                                    onPressed: () async {
                                      final didCancel = await TripCancellationSheet.show(context, trip: tripMap);
                                      if (didCancel == true && mounted) {
                                        await _loadData(silent: false);
                                      }
                                    },
                                    icon: const Icon(Icons.cancel_outlined, size: 16, color: AppColors.error),
                                    label: Text(
                                      isStarted
                                          ? 'Cancel Ride (₹100 Fine • Within 100m)'
                                          : 'Cancel Ride / Change Driver',
                                      style: const TextStyle(color: AppColors.error, fontWeight: FontWeight.bold, fontSize: 12),
                                    ),
                                    style: OutlinedButton.styleFrom(
                                      side: BorderSide(color: AppColors.error.withValues(alpha: 0.6)),
                                      padding: const EdgeInsets.symmetric(vertical: 12),
                                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                                    ),
                                  ),
                                ),
                              );
                            }
                            if (isStarted) {
                              return Padding(
                                padding: const EdgeInsets.only(bottom: AppSpacing.sm),
                                child: Container(
                                  width: double.infinity,
                                  padding: const EdgeInsets.all(10),
                                  decoration: BoxDecoration(
                                    color: AppColors.error.withValues(alpha: 0.08),
                                    borderRadius: BorderRadius.circular(AppRadius.md),
                                    border: Border.all(color: AppColors.error.withValues(alpha: 0.3)),
                                  ),
                                  child: Row(
                                    children: [
                                      const Icon(Icons.lock_outline_rounded, size: 16, color: AppColors.error),
                                      const SizedBox(width: 8),
                                      Expanded(
                                        child: Text(
                                          pickupDistM != null
                                              ? 'Cab is $pickupDistM m past pickup (>100m). Post-OTP cancellation is locked; full fare applies.'
                                              : 'Cab has left the 100m pickup radius after OTP. Cancellation is locked; full fare applies.',
                                          style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: AppColors.error),
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              );
                            }
                            return const SizedBox.shrink();
                          }),
                        ],

                        // ── Minimalist Bottom Actions (Details BottomSheet & Support) ──
                        Row(
                          children: [
                            Expanded(
                              child: ElevatedButton.icon(
                                onPressed: () => _showRequirementDetailsBottomSheet(context),
                                icon: const Icon(Icons.receipt_long_rounded, size: 16),
                                label: const Text('Booking Details', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold)),
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: AppColors.primary,
                                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                                  padding: const EdgeInsets.symmetric(vertical: 11),
                                ),
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: OutlinedButton.icon(
                                onPressed: _showDisputeDialog,
                                icon: const Icon(Icons.support_agent_rounded, size: 16),
                                label: const Text('Support / Issue', style: TextStyle(fontSize: 12)),
                                style: OutlinedButton.styleFrom(
                                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                                  padding: const EdgeInsets.symmetric(vertical: 11),
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: AppSpacing.lg),
                      ],
                    ),
                  ),
      ),
    );
  }
}
