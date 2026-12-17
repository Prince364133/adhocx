import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:fluttertoast/fluttertoast.dart';
import 'package:go_router/go_router.dart';
import '../../routes/app_routes.dart';
import '../../services/auth_service.dart';
import '../../services/driver_service.dart';
import '../../services/global_dispatch_overlay_service.dart';
import '../../services/offer_dedup_store.dart';
import '../../core/utils/name_utils.dart';
import '../../core/utils/app_toast.dart';
import '../../core/utils/trust_score_utils.dart';
import '../../core/networking/api_client.dart';
import '../../shared/widgets/app_cancellation_dialog.dart';
import '../../utils/geofence_utils.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_radius.dart';
import '../../theme/app_spacing.dart';
import '../../theme/app_typography.dart';
import '../../shared/widgets/trip_rating_bottom_sheet.dart';
import '../../shared/widgets/trip_start_otp_bottom_sheet.dart';
import '../../shared/widgets/app_adaptive_skeleton.dart';
import '../../shared/widgets/app_profile_avatar.dart';
import 'package:geolocator/geolocator.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../services/edge_case_manager.dart';
import '../../services/permission_service.dart';
import '../../services/location_monitor_service.dart';
import '../../services/dispatch_location.dart';
import '../../services/driver_location_heartbeat_service.dart';
import '../../utils/vehicle_utils.dart';
import '../../services/language_service.dart';
import '../common/app_update_banner.dart';
import '../../services/app_update_service.dart';
import '../../shared/widgets/balance_summary_card.dart';
import '../corporate_ets/logic/corporate_ets_coordinator.dart';
import '../corporate_ets/widgets/corporate_offer_sheet.dart';
import './widgets/driver_trip_logs_section.dart';

enum DriverHomeState { offline, available, offerAttention, assignedTrip, activeTrip, completedTrip }

/// Main Driver Home Screen supporting live driver operational states & real-time backend sync.
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> with WidgetsBindingObserver {
  static const String _pendingGoOnlineTsKey = 'pending_go_online_ts';
  static const int _pendingGoOnlineMaxAgeMs = 120000;

  DriverHomeState _currentState = DriverHomeState.offline;
  bool _isLoading = true;
  bool _isWalletLoading = true;
  bool _isTogglingOnline = false;
  bool _isAcceptingOffer = false;
  String? _togglingOnlineStep;
  String _driverName = 'Driver';
  double _availablePayoutBalance = 0.0;
  double _pendingPayoutBalance = 0.0;
  double _todayEarnings = 0.0;
  int _todayTripsCount = 0;
  DriverTrustScoreDisplay _trustDisplay = DriverTrustScoreDisplay.fromResolved(
    score: 100.0,
    tier: 'PLATINUM',
    isRookieProtected: false,
  );
  Map<String, dynamic>? _driverProfile;
  int _serverClockOffsetMs = 0;
  Map<String, dynamic>? _liveOffer;
  Map<String, dynamic>? _liveTrip;
  List<Map<String, dynamic>> _allTrips = [];
  Timer? _autoRefreshTimer;
  Timer? _shiftTicker;
  StreamSubscription<Map<String, dynamic>>? _tripEventsSubscription;
  StreamSubscription<Map<String, dynamic>>? _tripRealtimeSub;
  StreamSubscription<DispatchFix>? _liveLocSub;
  double? _liveDriverLat;
  double? _liveDriverLng;
  final TextEditingController _otpController = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _loadLiveDriverData();
    unawaited(_ensureRealtimeConnected());
    _startAutoRefresh();
    _listenToTripLifecycleEvents();
    final initialFix = latestTripLocationFix;
    if (initialFix != null &&
        initialFix.position.accuracy.isFinite &&
        initialFix.position.accuracy <= 100) {
      _liveDriverLat = initialFix.position.latitude;
      _liveDriverLng = initialFix.position.longitude;
    }
    _liveLocSub = tripLocationFixes.listen((fix) {
      if (!mounted) return;
      if (!fix.position.accuracy.isFinite || fix.position.accuracy > 100) return;
      setState(() {
        _liveDriverLat = fix.position.latitude;
        _liveDriverLng = fix.position.longitude;
      });
    });
    _tripRealtimeSub = GlobalDispatchOverlayService.instance.tripRealtimeStream.listen((evt) {
      if (!mounted) return;
      final eventName = evt['event']?.toString() ?? '';
      final tripId = _liveTrip?['id']?.toString();
      if (tripId != null && evt['tripId']?.toString() == tripId && eventName == 'TRIP_GEOFENCE_UPDATE' && _liveTrip != null) {
        setState(() {
          _liveTrip = {
            ..._liveTrip!,
            if (evt['pickupDistanceMeters'] != null) 'pickupDistanceMeters': evt['pickupDistanceMeters'],
            if (evt['dropDistanceMeters'] != null) 'dropDistanceMeters': evt['dropDistanceMeters'],
            if (evt['canMarkArrived'] != null) 'canMarkArrived': evt['canMarkArrived'],
            if (evt['canCompleteTrip'] != null) 'canCompleteTrip': evt['canCompleteTrip'],
          };
        });
        return;
      }
      const autoRefreshEvents = {
        'OFFER_RECEIVED',
        'OFFER_EXPIRED',
        'OFFER_CANCELLED',
        'OFFER_ACCEPTED',
        'OFFER_DECLINED',
        'OFFER_WITHDRAWN',
        'ASSIGNMENT_CONFIRMED',
        'TRIP_ASSIGNED',
        'TRIP_STARTED',
        'TRIP_ARRIVED',
        'TRIP_DRIVER_ARRIVED',
        'TRIP_COMPLETED',
        'TRIP_CANCELLED',
        'TRIP_ROUTE_UPDATED',
        'TRIP_STATUS',
        'WALLET_UPDATE',
        'WITHDRAWAL_REQUESTED',
        'SETTLEMENT_SETTLED',
        'SETTLEMENT_FAILED',
        'SETTLEMENT_CANCELLED',
        'SUBSCRIPTION_RENEWED',
        'SUBSCRIPTION_ACTIVATED',
        'DRIVER_COOLDOWN',
        'DRIVER_COOLDOWN_CLEARED',
        'EMERGENCY_SOS_ACTIVE',
        'SHIFT_UPDATED',
        'SHIFT_ENDED',
      };
      if (eventName == 'SHIFT_ENDED' && _currentState == DriverHomeState.available) {
        setState(() {
          _currentState = DriverHomeState.offline;
        });
        unawaited(OfferDedupStore.setDriverOnlineCached(false));
        GlobalDispatchOverlayService.instance.stopAssistiveBubble();
        LocationMonitorService.instance.stopMonitoring();
      }
      if (autoRefreshEvents.contains(eventName) || (tripId != null && evt['tripId']?.toString() == tripId)) {
        _loadLiveDriverData(silent: true, force: true);
      }
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _checkStartupPermissionStatus();
      AppRoutes.checkAndHandlePendingNotification(context);
      unawaited(AppUpdateService.instance.checkForUpdateAndPrompt(context));
    });
  }

  void _listenToTripLifecycleEvents() {
    _tripEventsSubscription?.cancel();
    _tripEventsSubscription = DriverService.instance.tripEventsStream.listen((event) {
      debugPrint('🚗 [HomeScreen] Realtime trip event received: $event -> force syncing live state');
      if (mounted) {
        _loadLiveDriverData(silent: true, force: true);
      }
    });
  }

  Future<void> _checkStartupPermissionStatus() async {
    try {
      // Strictly READ-ONLY check: Never trigger an OS runtime permission prompt at startup!
      // This strictly follows Google Play User Data & Prominent Disclosure policy.
      final hasLocation = await PermissionService.instance.isLocationPermissionGranted();
      if (!hasLocation) {
        EdgeCaseManager.instance.showLocationDisclosureModal();
      } else {
        EdgeCaseManager.instance.grantLocationPermission();
      }
    } catch (e) {
      debugPrint('Error checking startup permissions: $e');
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _autoRefreshTimer?.cancel();
    _shiftTicker?.cancel();
    _tripEventsSubscription?.cancel();
    _tripRealtimeSub?.cancel();
    _liveLocSub?.cancel();
    _otpController.dispose();
    LocationMonitorService.instance.stopMonitoring();
    stopDriverLocationLoops();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted) {
      unawaited(_ensureRealtimeConnected());
      unawaited(GlobalDispatchOverlayService.instance.promotePendingOverlayOfferToForegroundIfAny());
      // Immediately refresh live trips/offers (e.g. after accepting a trip from the floating overlay)
      unawaited(_loadLiveDriverData(silent: true, force: true));
      unawaited(AppUpdateService.instance.checkForUpdateAndPrompt(context));
      if (_currentState == DriverHomeState.offline && !_isTogglingOnline) {
        unawaited(_resumePendingGoOnlineIfGranted());
      }
    }
  }

  Future<void> _setPendingGoOnlineFlag(bool active) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      if (active) {
        await prefs.setInt(_pendingGoOnlineTsKey, DateTime.now().millisecondsSinceEpoch);
      } else {
        await prefs.remove(_pendingGoOnlineTsKey);
      }
    } catch (_) {}
  }

  Future<void> _resumePendingGoOnlineIfGranted() async {
    if (!mounted || kIsWeb || defaultTargetPlatform != TargetPlatform.android) return;
    if (_currentState != DriverHomeState.offline || _isTogglingOnline) return;
    try {
      final prefs = await SharedPreferences.getInstance();
      final ts = prefs.getInt(_pendingGoOnlineTsKey);
      if (ts == null) return;
      await prefs.remove(_pendingGoOnlineTsKey);

      final ageMs = DateTime.now().millisecondsSinceEpoch - ts;
      if (ageMs < 0 || ageMs > _pendingGoOnlineMaxAgeMs) return;

      final hasOverlay = await GlobalDispatchOverlayService.isOverlayPermissionGranted();
      if (hasOverlay && mounted && _currentState == DriverHomeState.offline && !_isTogglingOnline) {
        unawaited(_toggleOnline(true));
      }
    } catch (_) {}
  }

  bool _isSyncing = false;

  void _startAutoRefresh() {
    _autoRefreshTimer?.cancel();
    _autoRefreshTimer = Timer.periodic(const Duration(seconds: 6), (_) {
      if (GlobalDispatchOverlayService.instance.isPaymentFlowActive) return;
      if (mounted && _currentState != DriverHomeState.offline) {
        final isOnTrip = _currentState == DriverHomeState.assignedTrip || _currentState == DriverHomeState.activeTrip;
        _loadLiveDriverData(silent: true, force: isOnTrip);
      }
      _syncLocationHeartbeat();
    });
    _shiftTicker?.cancel();
    _shiftTicker = Timer.periodic(const Duration(seconds: 30), (_) {
      if (!mounted || !_isFleetDriver || GlobalDispatchOverlayService.instance.isPaymentFlowActive) return;
      _loadLiveDriverData(silent: true, force: true);
    });
  }

  bool get _isFleetDriver =>
      AuthService.instance.currentUser?.isFleetDriver == true ||
      _driverProfile?['isFleetDriver'] == true;

  DateTime get _serverNowApprox =>
      DateTime.now().add(Duration(milliseconds: _serverClockOffsetMs));

  Map<String, dynamic>? get _activeFleetShift {
    final raw = _driverProfile?['activeShift'];
    return raw is Map ? Map<String, dynamic>.from(raw) : null;
  }

  Map<String, dynamic>? get _nextFleetShift {
    final list = _driverProfile?['upcomingShifts'];
    if (list is List && list.isNotEmpty && list.first is Map) {
      return Map<String, dynamic>.from(list.first as Map);
    }
    return null;
  }

  bool get _canGoOnlineForFleetShift {
    if (!_isFleetDriver) return true;
    final profile = _driverProfile;
    if (profile == null) return false;
    if (profile['fleetStatus']?.toString().toUpperCase() != 'ACTIVE' &&
        profile['onlineBlockReason']?.toString() == 'FLEET_SUSPENDED') {
      return false;
    }
    final active = _activeFleetShift;
    if (active != null && active['vehicle'] != null) {
      final effStart = DateTime.tryParse(
          (active['effectiveGoOnlineAt'] ?? active['shiftStart'] ?? '').toString());
      final end = DateTime.tryParse((active['shiftEnd'] ?? '').toString());
      if (effStart != null && end != null) {
        final now = _serverNowApprox;
        if (!now.isBefore(effStart) && now.isBefore(end)) {
          return true;
        }
      }
    }
    return profile['canGoOnlineNow'] == true &&
        active != null &&
        DateTime.tryParse((active['shiftEnd'] ?? '').toString())?.isAfter(_serverNowApprox) == true;
  }

  String _formatTimeOfDay(DateTime dt) {
    final local = dt.toLocal();
    final hour12 = local.hour % 12 == 0 ? 12 : local.hour % 12;
    final min = local.minute.toString().padLeft(2, '0');
    final ampm = local.hour >= 12 ? 'PM' : 'AM';
    return '$hour12:$min $ampm';
  }

  String _formatShiftWindow(Map<String, dynamic> shift) {
    final start = DateTime.tryParse((shift['shiftStart'] ?? '').toString());
    final end = DateTime.tryParse((shift['shiftEnd'] ?? '').toString());
    if (start == null || end == null) return shift['title']?.toString() ?? 'Scheduled Shift';
    return '${_formatTimeOfDay(start)} – ${_formatTimeOfDay(end)}';
  }

  String _formatDurationShort(Duration d) {
    if (d.isNegative) return '0m';
    final hrs = d.inHours;
    final mins = d.inMinutes.remainder(60);
    if (hrs > 0) return '${hrs}h ${mins}m';
    return '${mins}m';
  }

  Future<void> _loadLiveDriverData({bool silent = false, bool? force}) async {
    if (_isSyncing || GlobalDispatchOverlayService.instance.isPaymentFlowActive) return;
    _isSyncing = true;
    final forceFetch = force ?? !silent;

    if (!silent) setState(() => _isLoading = true);
    try {
      final results = await Future.wait([
        (silent && !_isFleetDriver)
            ? Future.value(null)
            : DriverService.instance.getProfile(forceRefresh: forceFetch).catchError((_) => null),
        (!silent || forceFetch) && !_isFleetDriver
            ? DriverService.instance.getWalletSummary(forceRefresh: forceFetch).catchError((_) => null)
            : Future.value(null),
        DriverService.instance.getOffers(forceRefresh: forceFetch).catchError((_) => []),
        Future.value([]),
        DriverService.instance.getTrips(limit: 50, forceRefresh: forceFetch).catchError((_) => []),
        DriverService.instance.getTrustScore(forceRefresh: forceFetch).catchError((_) => null),
      ]);

      final pRaw = results[0];
      final profile = pRaw is Map<String, dynamic> ? (pRaw['data'] is Map<String, dynamic> ? pRaw['data'] as Map<String, dynamic> : pRaw) : null;

      final wRaw = results[1];
      final wallet = wRaw is Map<String, dynamic> ? (wRaw['data'] is Map<String, dynamic> ? wRaw['data'] as Map<String, dynamic> : wRaw) : null;

      final trustRaw = results[5];

      final oRaw = results[2];
      final rawOffers = oRaw is List ? oRaw : (oRaw is Map && oRaw['data'] is List ? oRaw['data'] as List<dynamic> : []);
      final offers = <dynamic>[];
      for (final o in rawOffers) {
        if (o is Map) {
          final oid = (o['id'] ?? o['offerId'])?.toString() ?? '';
          if (oid.isNotEmpty &&
              (GlobalDispatchOverlayService.instance.isOfferClosedSync(oid) ||
                  await OfferDedupStore.isClosed(oid))) {
            continue;
          }
        }
        offers.add(o);
      }

      final tRaw = results[4];
      final trips = tRaw is List ? tRaw : (tRaw is Map && tRaw['data'] is List ? tRaw['data'] as List<dynamic> : []);

      if (mounted) {
        setState(() {
          if (trustRaw != null || profile != null) {
            _trustDisplay = DriverTrustScoreDisplay.fromResponses(
              trustScoreResponse: trustRaw,
              profile: profile,
            );
          }

          if (profile != null) {
            _driverProfile = profile;
            final serverNowRaw = profile['serverNow']?.toString();
            final parsedServerNow = serverNowRaw != null ? DateTime.tryParse(serverNowRaw) : null;
            if (parsedServerNow != null) {
              _serverClockOffsetMs = parsedServerNow.difference(DateTime.now()).inMilliseconds;
            }
            final user = profile['user'] as Map<String, dynamic>?;
            final rawName = profile['fullName'] as String? ?? user?['name'] as String? ?? user?['fullName'] as String? ?? AuthService.instance.currentUser?.fullName;
            _driverName = !isPlaceholderName(rawName) ? rawName! : 'Partner';

            final avail = profile['availabilityStatus'] as String? ?? 'OFFLINE';
            unawaited(OfferDedupStore.setDriverOnlineCached(avail == 'AVAILABLE'));
            unawaited(_ensureRealtimeConnected());
            if (avail == 'AVAILABLE') {
              if (_currentState == DriverHomeState.offline) {
                _currentState = DriverHomeState.available;
              }
              GlobalDispatchOverlayService.instance.startAssistiveBubble();
              if (!LocationMonitorService.instance.isMonitoring) {
                LocationMonitorService.instance.startMonitoring(
                  onAutoOffline: () {
                    if (mounted) {
                      setState(() {
                        _currentState = DriverHomeState.offline;
                      });
                      unawaited(OfferDedupStore.setDriverOnlineCached(false));
                      GlobalDispatchOverlayService.instance.stopAssistiveBubble();
                      Fluttertoast.showToast(
                        msg: 'GPS was turned off. You have been automatically set to OFFLINE.',
                        backgroundColor: AppColors.error,
                        toastLength: Toast.LENGTH_LONG,
                      );
                    }
                  },
                );
              }
            } else if (avail == 'OFFLINE') {
              if (_currentState == DriverHomeState.available) {
                _currentState = DriverHomeState.offline;
              }
              GlobalDispatchOverlayService.instance.stopAssistiveBubble();
              LocationMonitorService.instance.stopMonitoring();
            }
          }

          // Persist all trip logs (all statuses) sorted newest first for Home trip logs section
          final parsedAllTrips = trips
              .whereType<Map>()
              .map((t) => Map<String, dynamic>.from(t))
              .toList()
            ..sort((a, b) {
              final aTs = DateTime.tryParse((a['updatedAt'] ?? a['createdAt'] ?? '').toString()) ?? DateTime(1970);
              final bTs = DateTime.tryParse((b['updatedAt'] ?? b['createdAt'] ?? '').toString()) ?? DateTime(1970);
              return bTs.compareTo(aTs);
            });
          _allTrips = parsedAllTrips;

          // Compute today's completed trips directly from live trips list (works immediately even offline/cached)
          final nowLocal = DateTime.now();
          int localTodayTrips = 0;
          int localTotalCompletedTrips = 0;
          double localTodayEarnings = 0.0;
          for (final rawTrip in trips) {
            if (rawTrip is! Map) continue;
            final tStatus = (rawTrip['status'] ?? '').toString().toUpperCase();
            if (tStatus != 'COMPLETED') continue;
            localTotalCompletedTrips++;
            final tsStr = (rawTrip['completedAt'] ?? rawTrip['updatedAt'] ?? rawTrip['createdAt'])?.toString();
            final ts = tsStr != null ? DateTime.tryParse(tsStr)?.toLocal() : null;
            if (ts != null &&
                ts.year == nowLocal.year &&
                ts.month == nowLocal.month &&
                ts.day == nowLocal.day) {
              localTodayTrips++;
              localTodayEarnings += DriverService.resolveDriverPayout(Map<String, dynamic>.from(rawTrip)).toDouble();
            }
          }

          if (wallet != null) {
            final num avail = wallet['availableBalance'] as num? ??
                wallet['walletBalance'] as num? ??
                wallet['balance'] as num? ??
                0.0;
            final num pending = wallet['pendingSettlements'] as num? ?? 0.0;
            final num? backendTodayTrips = wallet['todayTripsCount'] as num?;
            final num? backendTotalCompleted = wallet['completedTripsCount'] as num? ?? wallet['totalTrips'] as num?;
            final num? backendTodayEarn = wallet['todayEarnings'] as num?;

            _availablePayoutBalance = avail.toDouble();
            _pendingPayoutBalance = pending.toDouble();

            final resolvedTodayTrips = (backendTodayTrips != null && backendTodayTrips > localTodayTrips)
                ? backendTodayTrips.toInt()
                : localTodayTrips;
            final resolvedTotalCompleted = (backendTotalCompleted != null && backendTotalCompleted > localTotalCompletedTrips)
                ? backendTotalCompleted.toInt()
                : localTotalCompletedTrips;

            // If driver completed trips today, show today's count; if wallet shows earnings with
            // completed trips when timestamp parsing missed today's boundary, never show 0 trips.
            if (resolvedTodayTrips > 0) {
              _todayTripsCount = resolvedTodayTrips;
            } else if (backendTodayTrips != null) {
              _todayTripsCount = backendTodayTrips.toInt();
            } else if (resolvedTotalCompleted > 0 && avail > 0) {
              _todayTripsCount = resolvedTotalCompleted;
            } else {
              _todayTripsCount = 0;
            }

            if (backendTodayEarn != null) {
              _todayEarnings = backendTodayEarn.toDouble();
            } else if (localTodayEarnings > 0) {
              _todayEarnings = localTodayEarnings;
            } else if (_todayTripsCount > 0) {
              _todayEarnings = avail.toDouble();
            } else {
              _todayEarnings = 0.0;
            }
            _isWalletLoading = false;
          } else {
            if (localTodayTrips > 0) {
              _todayTripsCount = localTodayTrips;
              if (localTodayEarnings > 0) _todayEarnings = localTodayEarnings;
            } else if (_todayTripsCount == 0 && localTotalCompletedTrips > 0 && _availablePayoutBalance > 0) {
              _todayTripsCount = localTotalCompletedTrips;
            }
            if (!silent) {
              _isWalletLoading = false;
            }
          }

          // 1. Check if an active / in-progress / arrived trip exists
          final inProgressTrip = trips.firstWhere(
            (t) {
              final status = (t['status'] ?? '').toString().toUpperCase();
              return status == 'IN_PROGRESS' || status == 'STARTED' || status == 'ARRIVED';
            },
            orElse: () => null,
          );
          if (inProgressTrip != null) {
            _liveTrip = inProgressTrip as Map<String, dynamic>;
            _currentState = DriverHomeState.activeTrip;
            _liveOffer = null;
            GlobalDispatchOverlayService.instance.syncOffersToBubble([]);
            GlobalDispatchOverlayService.instance.syncActiveTripToBubble(_liveTrip);
            return;
          }

          // 2. Check if assigned trip exists
          final assignedTrip = trips.firstWhere(
            (t) {
              final status = (t['status'] ?? '').toString().toUpperCase();
              return status == 'ASSIGNED' || status == 'DRIVER_ASSIGNED';
            },
            orElse: () => null,
          );
          if (assignedTrip != null) {
            _liveTrip = assignedTrip as Map<String, dynamic>;
            _currentState = DriverHomeState.assignedTrip;
            _liveOffer = null;
            GlobalDispatchOverlayService.instance.syncOffersToBubble([]);
            GlobalDispatchOverlayService.instance.syncActiveTripToBubble(_liveTrip);
            return;
          }

          // Neither active nor assigned trip exists: clear stale trip and release driver state!
          if (_currentState != DriverHomeState.completedTrip) {
            _liveTrip = null;
          }
          GlobalDispatchOverlayService.instance.syncActiveTripToBubble(null);
          if (_currentState == DriverHomeState.assignedTrip || _currentState == DriverHomeState.activeTrip) {
            _currentState = DriverHomeState.available;
          }

          // Resolve driver vehicle category
          String driverVehicle = VehicleUtils.extractVehicleType(profile);
          if (driverVehicle.isEmpty) {
            driverVehicle = VehicleUtils.extractVehicleType(AuthService.instance.currentUser?.driverProfile);
          }

          // 3. Check for direct dispatch offers strictly matching driver vehicle type.
          // OPS_MANUAL offers are exempt: ops audited the assignment (incl. vehicle override).
          final sentOffers = offers.where((o) {
            final st = o['status'];
            if (st != 'SENT' && st != null) return false;
            if (o['source']?.toString() == 'OPS_MANUAL' || o['manualOverride'] == true) return true;
            final reqMap = o['requirement'] as Map<String, dynamic>?;
            final reqVType = (reqMap?['vehicleType'] ?? o['vehicleType'])?.toString();
            return VehicleUtils.isCompatible(
              driverVehicle: driverVehicle,
              requiredVehicle: reqVType,
            );
          }).toList();

          // Sync filtered dispatch offers to floating overlay window
          GlobalDispatchOverlayService.instance.syncOffersToBubble(sentOffers);

          if (sentOffers.isNotEmpty) {
            final activeOffer = Map<String, dynamic>.from(sentOffers.first as Map);
            final activeOfferId = (activeOffer['id'] ?? activeOffer['offerId'])?.toString() ?? '';
            if (activeOfferId.isEmpty ||
                !GlobalDispatchOverlayService.instance.isOfferClosedSync(activeOfferId)) {
              _liveOffer = activeOffer;
              if (_currentState == DriverHomeState.available &&
                  !GlobalDispatchOverlayService.instance.isShowingOffer) {
                GlobalDispatchOverlayService.instance.showIncomingOffer(activeOffer);
              }
            } else {
              _liveOffer = null;
            }
          } else {
            _liveOffer = null;
          }

          // 4. If driver is available and has no active trip, ensure available state
          if (_currentState != DriverHomeState.offline && _currentState != DriverHomeState.completedTrip) {
            _currentState = DriverHomeState.available;
          }
        });
      }
    } catch (e) {
      debugPrint('Driver home sync notice: $e');
    } finally {
      _isSyncing = false;
      if (!silent && mounted) setState(() => _isLoading = false);
      _syncLocationHeartbeat();
      unawaited(_resumePendingGoOnlineIfGranted());
    }
  }

  /// One location loop at a time: trip pings during an assigned/active trip, the idle heartbeat
  /// while AVAILABLE, nothing while offline (docs/23 RC6/RC8).
  void _syncLocationHeartbeat() {
    if (!mounted) {
      stopDriverLocationLoops();
      return;
    }
    final onTrip = _currentState == DriverHomeState.assignedTrip || _currentState == DriverHomeState.activeTrip;
    final String? tripId = onTrip ? (_liveTrip?['id'])?.toString() : null;
    syncDriverLocationLoops(available: _currentState == DriverHomeState.available, activeTripId: tripId);
  }

  Future<void> _ensureRealtimeConnected() async {
    try {
      final token = await ApiClient.instance.getToken();
      final user = AuthService.instance.currentUser;
      if (token != null) {
        GlobalDispatchOverlayService.instance.startRealtimeListener(
          apiBaseUrl: ApiClient.instance.baseUrl,
          authToken: token,
          channel: user != null ? 'user:${user.id}' : null,
        );
        if (user == null || user.role.toUpperCase() == 'DRIVER') {
          final coord = CorporateEtsCoordinator.instance;
          coord.presenter = (offer) async {
            if (!mounted) return;
            await CorporateOfferSheet.show(
              context,
              offer: offer,
              coordinator: coord,
              onViewDuties: () {
                if (mounted) {
                  context.push(AppRoutes.corporateActiveRouteScreen);
                }
              },
            );
          };
          unawaited(coord.start(
            tokenProvider: () => ApiClient.instance.getToken(),
            baseUrl: ApiClient.instance.baseUrl,
          ));
        }
      }
    } catch (_) {}
  }

  Future<void> _toggleOnline(bool goOnline) async {
    if (_isTogglingOnline) return;

    setState(() {
      _isTogglingOnline = true;
      _togglingOnlineStep = goOnline ? 'Checking permissions...' : 'Going offline...';
    });

    try {
      await AuthService.instance.ensureAuthenticatedSession(role: 'DRIVER');

      Position? currentPos;
      if (goOnline) {
        // 1. Ensure runtime location permission (triggers native OS prompt if not yet granted)
        var hasLocation = await PermissionService.instance.isLocationPermissionGranted();
        if (!hasLocation) {
          if (mounted) {
            setState(() => _togglingOnlineStep = 'Requesting location access...');
          }
          await PermissionService.instance.requestLocationPermission();
          hasLocation = await PermissionService.instance.isLocationPermissionGranted();
          if (!hasLocation) {
            EdgeCaseManager.instance.showLocationDisclosureModal();
            if (mounted) {
              Fluttertoast.showToast(
                msg: 'Please allow location permission to go online and receive trips.',
                backgroundColor: AppColors.warning,
                toastLength: Toast.LENGTH_LONG,
              );
            }
            return;
          }
        }

        // 2. Ensure device GPS is ON using native Android "Turn on Location" popup
        var gpsEnabled = await PermissionService.instance.isLocationServiceEnabled();
        if (!gpsEnabled) {
          if (mounted) {
            setState(() => _togglingOnlineStep = 'Turning on GPS...');
          }
          gpsEnabled = await PermissionService.instance.requestEnableGps();
          if (!gpsEnabled) {
            if (mounted) {
              Fluttertoast.showToast(
                msg: 'Turn on device GPS to go online and receive trips.',
                backgroundColor: AppColors.warning,
                toastLength: Toast.LENGTH_LONG,
              );
            }
            return;
          }
        }

        if (mounted) {
          setState(() {
            _togglingOnlineStep = 'Acquiring GPS fix...';
          });
        }

        // Dispatch-quality fix only: a guessed position (IP / default city) makes the server offer
        // trips far from the driver. No fix → go online without a location (see below).
        currentPos = await PermissionService.instance.getDispatchPosition();
        if (currentPos == null) {
          var gpsOn = await PermissionService.instance.isLocationServiceEnabled();
          if (!gpsOn) {
            gpsOn = await PermissionService.instance.requestEnableGps();
            if (!gpsOn) {
              if (mounted) {
                Fluttertoast.showToast(
                  msg: 'Please enable GPS / Location services on your device to go online.',
                  backgroundColor: AppColors.error,
                  toastLength: Toast.LENGTH_LONG,
                );
              }
              return;
            }
            currentPos = await PermissionService.instance.getDispatchPosition();
          }
        }

        // MANDATORY: Check & Enforce "Display Over Other Apps" (Overlay Permission)
        if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
          if (mounted) {
            setState(() {
              _togglingOnlineStep = 'Verifying floating overlay...';
            });
          }
          if (!mounted) return;
          final alreadyHasOverlay = await GlobalDispatchOverlayService.isOverlayPermissionGranted();
          bool hasOverlay = alreadyHasOverlay;
          if (!alreadyHasOverlay) {
            await _setPendingGoOnlineFlag(true);
            try {
              if (!mounted) return;
              hasOverlay = await GlobalDispatchOverlayService.ensureOverlayPermissionMandatory(context);
            } finally {
              await _setPendingGoOnlineFlag(false);
            }
          }
          if (!hasOverlay) {
            if (mounted) {
              Fluttertoast.showToast(
                msg: 'Display over other apps permission is mandatory to go online.',
                backgroundColor: AppColors.error,
                toastLength: Toast.LENGTH_LONG,
              );
            }
            return;
          }
        }

        if (mounted) {
          setState(() {
            _togglingOnlineStep = 'Connecting to dispatch network...';
          });
        }
      }

      final newStatus = goOnline ? 'AVAILABLE' : 'OFFLINE';
      // Only a real fix is ever sent. Without one the driver is online but not dispatchable until
      // the location heartbeat reports a GPS fix.
      final lat = goOnline ? currentPos?.latitude : null;
      final lng = goOnline ? currentPos?.longitude : null;

      await DriverService.instance.updateAvailability(newStatus, lat: lat, lng: lng);
      if (goOnline && currentPos == null && mounted) {
        Fluttertoast.showToast(
          msg: "Waiting for GPS — you'll start receiving trips once your location is found.",
          backgroundColor: AppColors.warning,
          toastLength: Toast.LENGTH_LONG,
        );
      }

      if (mounted) {
        setState(() {
          _currentState = goOnline ? DriverHomeState.available : DriverHomeState.offline;
        });
        _syncLocationHeartbeat();
        if (goOnline) {
          _ensureRealtimeConnected();
          GlobalDispatchOverlayService.instance.startAssistiveBubble();

          // Start GPS background monitor: auto-switches to OFFLINE if GPS is switched off
          LocationMonitorService.instance.startMonitoring(
            onAutoOffline: () {
              if (mounted) {
                setState(() {
                  _currentState = DriverHomeState.offline;
                });
                _syncLocationHeartbeat();
                GlobalDispatchOverlayService.instance.stopAssistiveBubble();
                Fluttertoast.showToast(
                  msg: 'GPS was turned off. You have been automatically switched to OFFLINE.',
                  backgroundColor: AppColors.error,
                  toastLength: Toast.LENGTH_LONG,
                );
              }
            },
          );
        } else {
          LocationMonitorService.instance.stopMonitoring();
          GlobalDispatchOverlayService.instance.stopRealtimeListener();
          GlobalDispatchOverlayService.instance.stopAssistiveBubble();
        }
        Fluttertoast.showToast(
          msg: goOnline ? 'You are now ONLINE & ready to receive live ride dispatches' : 'You are now OFFLINE',
          backgroundColor: goOnline ? AppColors.accentGreenDark : AppColors.slate700,
        );
        _loadLiveDriverData(silent: true);
      }
    } catch (e) {
      if (mounted) {
        AppToast.showError(e, context: context);
        unawaited(_loadLiveDriverData(silent: true, force: true));
      }
    } finally {
      if (mounted) {
        setState(() {
          _isTogglingOnline = false;
          _togglingOnlineStep = null;
        });
      }
    }
  }

  Widget _buildStatusPill(bool isDark) {
    if (_isTogglingOnline) {
      final color = AppColors.warning;
      final bgColor = AppColors.warning.withValues(alpha: 0.14);
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
        decoration: BoxDecoration(
          color: bgColor,
          borderRadius: BorderRadius.circular(AppRadius.full),
          border: Border.all(color: color.withValues(alpha: 0.3)),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            SizedBox(
              width: 8,
              height: 8,
              child: CircularProgressIndicator(
                strokeWidth: 1.5,
                color: color,
              ),
            ),
            const SizedBox(width: 5),
            Text(
              context.tr('Connecting...'),
              style: TextStyle(
                fontSize: 10,
                fontWeight: FontWeight.bold,
                color: color,
              ),
            ),
          ],
        ),
      );
    }

    final (label, color, bgColor) = switch (_currentState) {
      DriverHomeState.offline => (
          'Offline',
          AppColors.textMutedLight,
          isDark ? AppColors.surfaceElevatedDark : AppColors.borderLight,
        ),
      DriverHomeState.available => (
          'Online & Scanning',
          AppColors.accentGreenDark,
          AppColors.accentGreenDark.withValues(alpha: 0.12),
        ),
      DriverHomeState.offerAttention => (
          'Offer Pending',
          AppColors.warning,
          AppColors.warning.withValues(alpha: 0.14),
        ),
      DriverHomeState.assignedTrip => (
          'Assigned',
          AppColors.primary,
          AppColors.primary.withValues(alpha: 0.14),
        ),
      DriverHomeState.activeTrip => (
          'Busy • On Trip',
          AppColors.brandOrange,
          AppColors.brandOrange.withValues(alpha: 0.14),
        ),
      DriverHomeState.completedTrip => (
          'Completed',
          AppColors.accentPurple,
          AppColors.accentPurple.withValues(alpha: 0.14),
        ),
    };

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(
        color: bgColor,
        borderRadius: BorderRadius.circular(AppRadius.full),
        border: Border.all(color: color.withValues(alpha: 0.3)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 6,
            height: 6,
            decoration: BoxDecoration(
              color: color,
              shape: BoxShape.circle,
            ),
          ),
          const SizedBox(width: 5),
          Text(
            context.tr(label),
            style: TextStyle(
              fontSize: 10,
              fontWeight: FontWeight.bold,
              color: color,
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    context.watch<LanguageProvider>();
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Scaffold(
      backgroundColor: isDark ? AppColors.bgDark : AppColors.bgLight,
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: Column(
              children: [
                // ── App Header ───────────────────────────────────────────────
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.lg,
                    vertical: AppSpacing.md,
                  ),
                  decoration: BoxDecoration(
                    color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                    border: Border(
                      bottom: BorderSide(
                        color: isDark ? AppColors.borderDark : AppColors.borderLight,
                      ),
                    ),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  context.tr('Welcome back,'),
                                  style: AppTypography.caption(
                                    color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                  ).copyWith(fontSize: 11),
                                ),
                                Text(
                                  (_driverName.toLowerCase() == 'driver' || _driverName.toLowerCase() == 'partner') ? context.tr(_driverName) : _driverName,
                                  style: AppTypography.body(
                                    color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                    fontWeight: FontWeight.bold,
                                  ),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ],
                            ),
                          ),
                          IconButton(
                            onPressed: () => context.push(AppRoutes.notificationsFeedScreen),
                            icon: Icon(
                              Icons.notifications_none_rounded,
                              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                            ),
                          ),
                          Semantics(
                            button: true,
                            label: context.tr('Profile'),
                            child: GestureDetector(
                              onTap: () => context.push(AppRoutes.profileScreen),
                              child: Padding(
                                padding: const EdgeInsets.all(4),
                                child: AppProfileAvatar(
                                  radius: 18,
                                  name: _driverName,
                                  isDark: isDark,
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 6,
                        runSpacing: 4,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          _buildStatusPill(isDark),
                          GestureDetector(
                            onTap: () async {
                              await context.push(AppRoutes.driverScoreScreen);
                              if (mounted) {
                                unawaited(_loadLiveDriverData(silent: true, force: false));
                              }
                            },
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                              decoration: BoxDecoration(
                                gradient: LinearGradient(
                                  colors: _trustDisplay.pillGradient,
                                ),
                                borderRadius: BorderRadius.circular(AppRadius.full),
                                boxShadow: [
                                  BoxShadow(
                                    color: _trustDisplay.accentColor.withValues(alpha: 0.35),
                                    blurRadius: 4,
                                    offset: const Offset(0, 1),
                                  ),
                                ],
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Icon(
                                    _trustDisplay.isRookieProtected ? Icons.verified : Icons.shield,
                                    size: 11,
                                    color: Colors.white,
                                  ),
                                  const SizedBox(width: 4),
                                  Flexible(
                                    child: Text(
                                      '${context.tr('Trust Score')}: ${_trustDisplay.formattedScore}/100 • ${_trustDisplay.badgeLabel}',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: const TextStyle(
                                        color: Colors.white,
                                        fontSize: 10,
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 2),
                                  const Icon(Icons.chevron_right, size: 12, color: Colors.white70),
                                ],
                              ),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),

                // ── App Update Notice Banner ─────────────────────────────────
                const AppUpdateBanner(),

                // ── Dynamic State Body ───────────────────────────────────────
                Expanded(
                  child: AdaptiveSkeleton(
                    isLoading: _isLoading && _liveOffer == null && _liveTrip == null,
                    child: RefreshIndicator(
                      onRefresh: () => _loadLiveDriverData(silent: false),
                      child: ListView(
                        physics: const AlwaysScrollableScrollPhysics(),
                        padding: const EdgeInsets.all(AppSpacing.lg),
                        children: [
                          if (!_isFleetDriver)
                            BalanceSummaryCard(
                              label: context.tr('Current Payout Balance'),
                              balance: _availablePayoutBalance,
                              pendingBalance: _pendingPayoutBalance,
                              isLoading: _isWalletLoading,
                              actionLabel: context.tr('View Wallet'),
                              actionIcon: Icons.account_balance_wallet_outlined,
                              onCardTap: () async {
                                await context.push(AppRoutes.walletScreen);
                                if (mounted) {
                                  unawaited(_loadLiveDriverData(silent: true, force: true));
                                }
                              },
                            )
                          else
                            InkWell(
                              onTap: () => context.push(AppRoutes.fleetIncentivesScreen),
                              borderRadius: BorderRadius.circular(AppRadius.lg),
                              child: Container(
                                padding: const EdgeInsets.all(AppSpacing.lg),
                                decoration: BoxDecoration(
                                  color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                                  borderRadius: BorderRadius.circular(AppRadius.lg),
                                  border: Border.all(
                                    color: AppColors.primary.withValues(alpha: 0.3),
                                  ),
                                ),
                                child: Row(
                                  children: [
                                    Container(
                                      padding: const EdgeInsets.all(10),
                                      decoration: BoxDecoration(
                                        color: AppColors.primary.withValues(alpha: 0.12),
                                        borderRadius: BorderRadius.circular(AppRadius.md),
                                      ),
                                      child: const Icon(Icons.domain_verification_rounded, color: AppColors.primary, size: 22),
                                    ),
                                    const SizedBox(width: 12),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            AuthService.instance.currentUser?.fleetName ?? 'Fleet Driver',
                                            style: AppTypography.body(
                                              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                              fontWeight: FontWeight.bold,
                                            ),
                                          ),
                                          Text(
                                            'View active fleet goals & trip targets',
                                            style: AppTypography.caption(
                                              color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                    const Icon(Icons.chevron_right_rounded, color: AppColors.primary),
                                  ],
                                ),
                              ),
                            ),
                          const SizedBox(height: AppSpacing.md),
                          ListenableBuilder(
                            listenable: CorporateEtsCoordinator.instance,
                            builder: (context, _) {
                              final coord = CorporateEtsCoordinator.instance;
                              if (!coord.hasCorporateWork) {
                                return const SizedBox.shrink();
                              }
                              final duties = coord.duties;
                              final activeDuty = duties.where((d) => d.isInTransit).firstOrNull ?? duties.firstOrNull;
                              final pending = coord.pendingOffer;
                              final count = duties.length;
                              final subtitle = pending != null
                                  ? '${pending.tenantName ?? 'Corporate'} • ${pending.direction ?? 'SHIFT'} ${pending.shiftTime ?? ''} (${pending.stopsCount ?? 0} stops)'
                                  : activeDuty != null
                                      ? '${activeDuty.tenantName ?? 'Corporate'} • ${activeDuty.direction ?? 'SHIFT'} ${activeDuty.shiftTime ?? ''} (${activeDuty.stopsCount ?? 0} stops)'
                                      : '$count scheduled corporate shift ${count == 1 ? 'duty' : 'duties'}';
                              final title = pending != null
                                  ? 'Incoming Corporate Route Offer'
                                  : (activeDuty?.isInTransit ?? false)
                                      ? 'Corporate ETS Active Route'
                                      : 'Corporate ETS Duties';
                              return Padding(
                                padding: const EdgeInsets.only(bottom: AppSpacing.md),
                                child: InkWell(
                                  onTap: () {
                                    if (pending != null) {
                                      CorporateOfferSheet.show(
                                        context,
                                        offer: pending,
                                        coordinator: coord,
                                        onViewDuties: () {
                                          if (mounted) {
                                            context.push(AppRoutes.corporateActiveRouteScreen);
                                          }
                                        },
                                      );
                                      return;
                                    }
                                    context.push(AppRoutes.corporateActiveRouteScreen);
                                  },
                                  borderRadius: BorderRadius.circular(AppRadius.lg),
                                  child: Container(
                                    padding: const EdgeInsets.all(AppSpacing.md),
                                    decoration: BoxDecoration(
                                      color: AppColors.primary.withValues(alpha: 0.08),
                                      borderRadius: BorderRadius.circular(AppRadius.lg),
                                      border: Border.all(
                                        color: AppColors.primary.withValues(alpha: 0.35),
                                      ),
                                    ),
                                    child: Row(
                                      children: [
                                        Container(
                                          padding: const EdgeInsets.all(10),
                                          decoration: BoxDecoration(
                                            color: AppColors.primary.withValues(alpha: 0.14),
                                            borderRadius: BorderRadius.circular(AppRadius.md),
                                          ),
                                          child: const Icon(
                                            Icons.business_center_rounded,
                                            color: AppColors.primary,
                                          ),
                                        ),
                                        const SizedBox(width: AppSpacing.md),
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            children: [
                                              Text(
                                                title,
                                                style: AppTypography.body(
                                                  color: isDark
                                                      ? AppColors.textPrimaryDark
                                                      : AppColors.textPrimaryLight,
                                                  fontWeight: FontWeight.bold,
                                                ),
                                              ),
                                              Text(
                                                subtitle,
                                                style: AppTypography.caption(
                                                  color: isDark
                                                      ? AppColors.textMutedDark
                                                      : AppColors.textMutedLight,
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                        const Icon(
                                          Icons.chevron_right_rounded,
                                          color: AppColors.primary,
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                              );
                            },
                          ),
                          switch (_currentState) {
                            DriverHomeState.offline => _buildOfflineState(isDark),
                            DriverHomeState.available => _buildAvailableState(isDark),
                            DriverHomeState.offerAttention => _buildOfferAttentionState(isDark),
                            DriverHomeState.assignedTrip => _buildAssignedState(isDark),
                            DriverHomeState.activeTrip => _buildActiveTripState(isDark),
                            DriverHomeState.completedTrip => _buildCompletedTripState(isDark),
                          },
                          const SizedBox(height: AppSpacing.xl),
                        ],
                      ),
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

  // ───────────────────────────────────────────────────────────────────────────
  // STATE 1: OFFLINE STATE
  // ───────────────────────────────────────────────────────────────────────────
  Widget _buildOfflineState(bool isDark) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          padding: const EdgeInsets.all(AppSpacing.lg),
          decoration: BoxDecoration(
            color: isDark ? AppColors.surfaceDark : AppColors.surfaceElevatedDark,
            borderRadius: BorderRadius.circular(AppRadius.lg),
            border: Border.all(
              color: isDark ? AppColors.borderDark : Colors.transparent,
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                context.tr('Availability'),
                style: AppTypography.caption(color: Colors.white70),
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Container(
                    width: 12,
                    height: 12,
                    decoration: BoxDecoration(
                      color: _isTogglingOnline ? AppColors.warning : AppColors.slate400,
                      shape: BoxShape.circle,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Text(
                    _isTogglingOnline ? context.tr('Connecting...') : context.tr('Offline'),
                    style: AppTypography.h2(
                      color: Colors.white,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 2),
              Text(
                _isTogglingOnline
                    ? (_togglingOnlineStep ?? 'Connecting to dispatch network...')
                    : (_isFleetDriver && !_canGoOnlineForFleetShift)
                        ? (_nextFleetShift != null
                            ? 'Outside assigned shift hours. Active only during ${_formatShiftWindow(_nextFleetShift!)}.'
                            : 'No active shift assigned right now. Contact your fleet manager.')
                        : context.tr('You are currently offline. Go online to receive trip offers.'),
                style: AppTypography.caption(color: Colors.white70),
              ),
              if (_isFleetDriver) ...[
                const SizedBox(height: AppSpacing.md),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(AppSpacing.md),
                  decoration: BoxDecoration(
                    color: Colors.white.withValues(alpha: 0.08),
                    borderRadius: BorderRadius.circular(AppRadius.md),
                    border: Border.all(
                      color: _canGoOnlineForFleetShift
                          ? AppColors.accentGreen.withValues(alpha: 0.45)
                          : Colors.white.withValues(alpha: 0.16),
                    ),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Icon(
                            _canGoOnlineForFleetShift ? Icons.schedule_rounded : Icons.lock_clock_outlined,
                            size: 16,
                            color: _canGoOnlineForFleetShift ? AppColors.accentGreenLight : Colors.amberAccent,
                          ),
                          const SizedBox(width: 6),
                          Expanded(
                            child: Text(
                              (_driverProfile?['fleetName'] ?? AuthService.instance.currentUser?.fleetName ?? 'Fleet Partner').toString(),
                              style: AppTypography.body(color: Colors.white, fontWeight: FontWeight.w700),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 4),
                      if (_activeFleetShift != null) ...[
                        Text(
                          'Active Shift: ${_activeFleetShift!['title']} · ${_formatShiftWindow(_activeFleetShift!)}',
                          style: AppTypography.caption(color: AppColors.accentGreenLight, fontWeight: FontWeight.w600),
                        ),
                        if (_activeFleetShift!['vehicle'] is Map) ...[
                          const SizedBox(height: 2),
                          Text(
                            'Vehicle: ${_activeFleetShift!['vehicle']['registrationNumber']} (${_activeFleetShift!['vehicle']['vehicleType']})',
                            style: AppTypography.caption(color: Colors.white70),
                          ),
                        ],
                      ] else if (_nextFleetShift != null) ...[
                        Text(
                          'Assigned Shift: ${_nextFleetShift!['title']} · ${_formatShiftWindow(_nextFleetShift!)}',
                          style: AppTypography.caption(color: Colors.amberAccent, fontWeight: FontWeight.w600),
                        ),
                        Builder(
                          builder: (_) {
                            final start = DateTime.tryParse(
                                (_nextFleetShift!['effectiveGoOnlineAt'] ?? _nextFleetShift!['shiftStart'] ?? '').toString());
                            final countdown = start != null ? _formatDurationShort(start.difference(_serverNowApprox)) : '';
                            return Text(
                              [
                                if (_nextFleetShift!['vehicle'] is Map)
                                  'Vehicle: ${_nextFleetShift!['vehicle']['registrationNumber']}',
                                if (countdown.isNotEmpty) 'Opens in $countdown',
                              ].join(' · '),
                              style: AppTypography.caption(color: Colors.white70),
                            );
                          },
                        ),
                      ] else ...[
                        Text(
                          'No upcoming vehicle shift assigned yet.',
                          style: AppTypography.caption(color: Colors.white70),
                        ),
                      ],
                    ],
                  ),
                ),
              ],
              const SizedBox(height: AppSpacing.lg),
              Builder(
                builder: (context) {
                  final bool shiftLocked = _isFleetDriver && !_canGoOnlineForFleetShift;
                  final bool buttonDisabled = _isTogglingOnline || shiftLocked;
                  return SizedBox(
                    width: double.infinity,
                    height: 48,
                    child: ElevatedButton(
                      onPressed: buttonDisabled ? null : () => _toggleOnline(true),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: shiftLocked
                            ? Colors.white24
                            : (_isTogglingOnline ? AppColors.primary.withValues(alpha: 0.6) : AppColors.primary),
                        disabledBackgroundColor: Colors.white12,
                        disabledForegroundColor: Colors.white60,
                        foregroundColor: Colors.white,
                        elevation: 0,
                        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 0),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(AppRadius.md),
                        ),
                      ),
                      child: Center(
                        child: _isTogglingOnline
                            ? Row(
                                mainAxisSize: MainAxisSize.min,
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  const SizedBox(
                                    width: 18,
                                    height: 18,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2.2,
                                      color: Colors.white,
                                    ),
                                  ),
                                  const SizedBox(width: 10),
                                  Text(
                                    context.tr('GOING ONLINE...'),
                                    style: AppTypography.button(
                                      color: Colors.white,
                                      fontWeight: FontWeight.bold,
                                      overflow: TextOverflow.visible,
                                    ).copyWith(height: 1.1),
                                  ),
                                ],
                              )
                            : Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  if (shiftLocked) ...[
                                    const Icon(Icons.lock_clock_outlined, size: 17),
                                    const SizedBox(width: 8),
                                  ],
                                  Text(
                                    shiftLocked
                                        ? context.tr('SHIFT INACTIVE — GO ONLINE LOCKED')
                                        : context.tr('GO ONLINE'),
                                    style: AppTypography.button(
                                      color: shiftLocked ? Colors.white70 : Colors.white,
                                      fontWeight: FontWeight.bold,
                                      overflow: TextOverflow.visible,
                                    ).copyWith(height: 1.1),
                                  ),
                                ],
                              ),
                      ),
                    ),
                  );
                },
              ),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.xl),
        Center(
          child: Column(
            children: [
              Container(
                width: 80,
                height: 80,
                decoration: BoxDecoration(
                  color: isDark ? AppColors.surfaceElevatedDark : AppColors.borderLight.withValues(alpha: 0.4),
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  Icons.directions_car_outlined,
                  size: 40,
                  color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                ),
              ),
              const SizedBox(height: AppSpacing.md),
              Text(
                context.tr('You are offline'),
                style: AppTypography.h3(
                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                  fontWeight: FontWeight.bold,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                context.tr('Go online to receive trip opportunities in real-time'),
                style: AppTypography.caption(
                  color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                ),
              ),
              const SizedBox(height: AppSpacing.lg),
              _buildBullet(context.tr('Go online to get live trip dispatches'), isDark),
              const SizedBox(height: 4),
              _buildBullet(context.tr("We'll notify you automatically on new requests"), isDark),
              const SizedBox(height: 4),
              _buildBullet(context.tr('You can go offline anytime with one tap'), isDark),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.xl),
        _buildActivityCard(
          trips: '$_todayTripsCount',
          earnings: '₹ ${_todayEarnings.toStringAsFixed(0)}',
          isDark: isDark,
        ),
        const SizedBox(height: AppSpacing.lg),
        _buildHomeTripLogsSection(),
      ],
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  // STATE 2: AVAILABLE STATE
  // ───────────────────────────────────────────────────────────────────────────
  Widget _buildAvailableState(bool isDark) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (_liveOffer != null) ...[
          Builder(
            builder: (context) {
              final bool offerHasEscort = _liveOffer?['hasEscort'] == true ||
                  _liveOffer?['escortRequired'] == true ||
                  _liveOffer?['requirement']?['hasEscort'] == true ||
                  _liveOffer?['requirement']?['escortRequired'] == true ||
                  (_liveOffer?['notes']?.toString().toLowerCase().contains('escort') ?? false) ||
                  (_liveOffer?['requirement']?['notes']?.toString().toLowerCase().contains('escort') ?? false);

              return GestureDetector(
                onTap: () => GlobalDispatchOverlayService.instance.showIncomingOffer(_liveOffer!),
                child: Container(
                  padding: const EdgeInsets.all(AppSpacing.md),
                  margin: const EdgeInsets.only(bottom: AppSpacing.md),
                  decoration: BoxDecoration(
                    color: AppColors.accentGreenDark.withValues(alpha: isDark ? 0.2 : 0.12),
                    borderRadius: BorderRadius.circular(AppRadius.lg),
                    border: Border.all(color: AppColors.accentGreenDark, width: 1.5),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.notifications_active, color: AppColors.accentGreenDark),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Text(
                                  'Live Dispatch Offer Available',
                                  style: AppTypography.body(
                                    fontWeight: FontWeight.bold,
                                    color: isDark ? Colors.white : AppColors.textPrimaryLight,
                                  ),
                                ),
                                if (offerHasEscort) ...[
                                  const SizedBox(width: 8),
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                    decoration: BoxDecoration(
                                      color: Colors.purple.withValues(alpha: 0.2),
                                      borderRadius: BorderRadius.circular(AppRadius.sm),
                                      border: Border.all(color: Colors.purple.withValues(alpha: 0.6)),
                                    ),
                                    child: const Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        Icon(Icons.shield_outlined, size: 10, color: Colors.purple),
                                        SizedBox(width: 3),
                                        Text(
                                          'ESCORT',
                                          style: TextStyle(
                                            fontSize: 9,
                                            fontWeight: FontWeight.w900,
                                            color: Colors.purple,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ],
                            ),
                            Text(
                              _isFleetDriver
                                  ? (offerHasEscort
                                      ? 'Tap to view route & accept fleet duty • Escort included'
                                      : 'Tap to view route & accept fleet duty')
                                  : (offerHasEscort
                                      ? 'Tap to view route & accept guaranteed fare • Escort included'
                                      : 'Tap to view route & accept guaranteed fare'),
                              style: AppTypography.caption(
                                color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                              ),
                            ),
                          ],
                        ),
                      ),
                      const Icon(Icons.arrow_forward_ios, size: 14, color: AppColors.accentGreenDark),
                    ],
                  ),
                ),
              );
            },
          ),
        ],
        // Unified Live Available & Scanning Card
        Container(
          padding: const EdgeInsets.all(AppSpacing.lg),
          decoration: BoxDecoration(
            color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
            borderRadius: BorderRadius.circular(AppRadius.lg),
            border: Border.all(
              color: AppColors.accentGreenDark.withValues(alpha: isDark ? 0.5 : 0.3),
            ),
            boxShadow: [
              BoxShadow(
                color: AppColors.accentGreenDark.withValues(alpha: isDark ? 0.08 : 0.04),
                blurRadius: 10,
                offset: const Offset(0, 3),
              ),
            ],
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Row(
                    children: [
                      Container(
                        width: 12,
                        height: 12,
                        decoration: const BoxDecoration(
                          color: AppColors.accentGreenDark,
                          shape: BoxShape.circle,
                        ),
                      ),
                      const SizedBox(width: 8),
                      Text(
                        context.tr('Available & Scanning'),
                        style: AppTypography.h3(
                          color: isDark ? AppColors.accentGreen : AppColors.accentGreenDark,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ],
                  ),
                  Container(
                    width: 36,
                    height: 36,
                    decoration: BoxDecoration(
                      color: AppColors.accentGreenDark.withValues(alpha: isDark ? 0.2 : 0.1),
                      shape: BoxShape.circle,
                    ),
                    child: const Icon(Icons.radar, color: AppColors.accentGreenDark, size: 20),
                  ),
                ],
              ),
              if (_isFleetDriver && _activeFleetShift != null) ...[
                const SizedBox(height: AppSpacing.sm),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  decoration: BoxDecoration(
                    color: AppColors.accentGreenDark.withValues(alpha: isDark ? 0.16 : 0.08),
                    borderRadius: BorderRadius.circular(AppRadius.sm),
                  ),
                  child: Text(
                    '${_driverProfile?['fleetName'] ?? AuthService.instance.currentUser?.fleetName ?? 'Fleet'} · ${_activeFleetShift!['title']} (${_formatShiftWindow(_activeFleetShift!)})${_activeFleetShift!['vehicle'] is Map ? ' · ${_activeFleetShift!['vehicle']['registrationNumber']}' : ''}',
                    style: AppTypography.caption(
                      color: isDark ? AppColors.accentGreenLight : AppColors.accentGreenDark,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
              const SizedBox(height: 4),
              Text(
                context.tr('You are online and auto-scanning for live nearby booking requests...'),
                style: AppTypography.caption(
                  color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                ),
              ),
              const SizedBox(height: AppSpacing.lg),
              SizedBox(
                width: double.infinity,
                height: 48,
                child: OutlinedButton(
                  onPressed: _isTogglingOnline ? null : () => _toggleOnline(false),
                  style: OutlinedButton.styleFrom(
                    side: BorderSide(
                      color: isDark ? AppColors.borderDark : AppColors.borderLight,
                    ),
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 0),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(AppRadius.md),
                    ),
                  ),
                  child: Center(
                    child: _isTogglingOnline
                        ? Row(
                            mainAxisSize: MainAxisSize.min,
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2.2,
                                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                ),
                              ),
                              const SizedBox(width: 10),
                              Text(
                                context.tr('GOING OFFLINE...'),
                                style: AppTypography.button(
                                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                  fontWeight: FontWeight.bold,
                                  overflow: TextOverflow.visible,
                                ).copyWith(height: 1.1),
                              ),
                            ],
                          )
                        : Text(
                            context.tr('GO OFFLINE'),
                            style: AppTypography.button(
                              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                              fontWeight: FontWeight.bold,
                              overflow: TextOverflow.visible,
                            ).copyWith(height: 1.1),
                          ),
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.xl),

        _buildActivityCard(
          trips: '$_todayTripsCount',
          earnings: '₹ ${_todayEarnings.toStringAsFixed(0)}',
          isDark: isDark,
        ),
        const SizedBox(height: AppSpacing.lg),
        _buildHomeTripLogsSection(),
      ],
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  // STATE 3: LIVE OFFER / OPPORTUNITY ATTENTION STATE
  // ───────────────────────────────────────────────────────────────────────────
  Widget _buildOfferAttentionState(bool isDark) {
    final offer = _liveOffer;
    final isDirectOffer = offer != null;

    final offerId = (offer?['id'] ?? offer?['offerId'])?.toString();
    final requirementId = (offer?['requirementId'] ?? offer?['id']) as String? ?? '';
    final rawDisplayId = requirementId.length > 8 ? 'REQ-${requirementId.substring(0, 8).toUpperCase()}' : requirementId;

    final reqObj = offer?['requirement'] as Map<String, dynamic>?;
    final vehicle = (offer?['vehicleType'] ?? reqObj?['vehicleType'] ?? 'Vehicle category unavailable').toString();
    final pickup = (offer?['pickupLocation']?['address'] ?? offer?['pickup'] ?? reqObj?['pickupAddress'] ?? 'Pickup Location').toString();
    final drop = (offer?['dropLocation']?['address'] ?? offer?['drop'] ?? offer?['dropAddress'] ?? reqObj?['dropLocation']?['address'] ?? reqObj?['dropAddress'] ?? 'Drop Location').toString();

    final num rate = DriverService.resolveDriverPayout(offer);
    final rateStr = rate > 0 ? '₹ ${rate.toStringAsFixed(0)} Net' : '₹ Net';

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          padding: const EdgeInsets.all(AppSpacing.lg),
          decoration: BoxDecoration(
            color: isDark ? AppColors.warningContainer.withValues(alpha: 0.15) : AppColors.warningContainer,
            borderRadius: BorderRadius.circular(AppRadius.lg),
            border: Border.all(
              color: AppColors.warning,
              width: 1.5,
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Row(
                    children: [
                      const Icon(
                        Icons.flash_on_rounded,
                        size: 16,
                        color: AppColors.warning,
                      ),
                      const SizedBox(width: 4),
                      const Text(
                        'Direct Dispatch Trip Offer',
                        style: TextStyle(
                          color: AppColors.warning,
                          fontWeight: FontWeight.bold,
                          fontSize: 12,
                        ),
                      ),
                    ],
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                    decoration: BoxDecoration(
                      color: AppColors.warning.withValues(alpha: 0.15),
                      borderRadius: BorderRadius.circular(AppRadius.xs),
                    ),
                    child: Text(
                      rawDisplayId,
                      style: const TextStyle(
                        color: AppColors.warning,
                        fontWeight: FontWeight.bold,
                        fontSize: 10,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.md),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    'Corporate Transfer',
                    style: AppTypography.h3(
                      color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: AppColors.primary.withValues(alpha: 0.15),
                      borderRadius: BorderRadius.circular(AppRadius.sm),
                    ),
                    child: Text(
                      vehicle,
                      style: const TextStyle(
                        color: AppColors.primaryLight,
                        fontWeight: FontWeight.bold,
                        fontSize: 12,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.md),

              // Route details
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Icon(Icons.circle, size: 10, color: AppColors.accentGreenDark),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Pickup',
                          style: TextStyle(
                            fontSize: 10,
                            color: isDark ? AppColors.textMutedDark : AppColors.slate500,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        Text(
                          pickup,
                          style: TextStyle(
                            fontWeight: FontWeight.w600,
                            fontSize: 13,
                            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Icon(Icons.location_on_rounded, size: 14, color: AppColors.error),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Drop',
                          style: TextStyle(
                            fontSize: 10,
                            color: isDark ? AppColors.textMutedDark : AppColors.slate500,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        Text(
                          drop,
                          style: TextStyle(
                            fontWeight: FontWeight.w600,
                            fontSize: 13,
                            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.md),

              // Rate Row (hidden for fleet drivers)
              if (!_isFleetDriver)
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: isDark ? AppColors.surfaceElevatedDark : AppColors.surfaceLight,
                    borderRadius: BorderRadius.circular(AppRadius.md),
                    border: Border.all(
                      color: isDark ? AppColors.borderDark : AppColors.borderLight,
                    ),
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        'Guaranteed Net Payout:',
                        style: TextStyle(
                          fontSize: 12,
                          color: isDark ? AppColors.textSecondaryDark : AppColors.slate600,
                        ),
                      ),
                      Text(
                        rateStr,
                        style: TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 18,
                          color: isDark ? AppColors.accentGreen : AppColors.accentGreenDark,
                        ),
                      ),
                    ],
                  ),
                ),

              const SizedBox(height: AppSpacing.lg),

              // Action Buttons: 100% Direct Dispatch
              if (isDirectOffer) ...[
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton(
                        onPressed: () async {
                          try {
                            if (offerId != null && offerId.isNotEmpty) {
                              await DriverService.instance.declineOffer(
                                offerId,
                                reason: 'DRIVER_PASSED',
                              );
                            }
                            Fluttertoast.showToast(msg: 'Offer declined');
                          } catch (_) {}
                          _loadLiveDriverData(silent: false);
                        },
                        style: OutlinedButton.styleFrom(
                          side: const BorderSide(color: AppColors.error),
                          foregroundColor: AppColors.error,
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                        ),
                        child: const Text('DECLINE', style: TextStyle(fontWeight: FontWeight.bold)),
                      ),
                    ),
                    const SizedBox(width: AppSpacing.md),
                    Expanded(
                      flex: 2,
                      child: ElevatedButton(
                        onPressed: _isAcceptingOffer
                            ? null
                            : () async {
                                setState(() => _isAcceptingOffer = true);
                                try {
                                  if (offerId != null) {
                                    await DriverService.instance.acceptOffer(offerId);
                                  }
                                  Fluttertoast.showToast(msg: 'Trip Accepted successfully!', backgroundColor: AppColors.accentGreenDark);
                                  _loadLiveDriverData(silent: false);
                                } catch (e) {
                                  Fluttertoast.showToast(msg: 'Accept failed: $e', backgroundColor: AppColors.error);
                                } finally {
                                  if (mounted) setState(() => _isAcceptingOffer = false);
                                }
                              },
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.accentGreenDark,
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          elevation: 0,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                        ),
                        child: const Text('ACCEPT TRIP', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
                      ),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.xl),
        _buildActivityCard(
          trips: '$_todayTripsCount',
          earnings: '₹ ${_todayEarnings.toStringAsFixed(0)}',
          isDark: isDark,
        ),
        const SizedBox(height: AppSpacing.lg),
        _buildHomeTripLogsSection(),
      ],
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  // STATE 4: ASSIGNED STATE
  // ───────────────────────────────────────────────────────────────────────────
  Widget _buildAssignedState(bool isDark) {
    final trip = _liveTrip;
    final tripId = trip?['id'] as String? ?? 'LIVE';
    final pickup = (trip?['pickupLocation']?['address'] ?? trip?['pickupAddress'] ?? 'Pickup Point').toString();
    final drop = (trip?['dropLocation']?['address'] ?? trip?['dropAddress'] ?? trip?['requirement']?['dropAddress'] ?? 'Drop Point').toString();
    final vehicle = (trip?['vehicleType'] ?? 'Vehicle category unavailable').toString();
    final tripMap = trip ?? const <String, dynamic>{};
    final canArrive = TripGeofenceHelper.canDriverMarkArrived(
      tripMap,
      liveLat: _liveDriverLat,
      liveLng: _liveDriverLng,
    );
    final pickupDistM = TripGeofenceHelper.pickupDistanceMeters(
      tripMap,
      liveLat: _liveDriverLat,
      liveLng: _liveDriverLng,
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.lg, vertical: 12),
          decoration: const BoxDecoration(
            color: AppColors.primary,
            borderRadius: BorderRadius.vertical(top: Radius.circular(AppRadius.lg)),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text(
                'Trip Assigned',
                style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 14),
              ),
              Text(
                'Trip ID: ${tripId.length > 8 ? tripId.substring(0, 8).toUpperCase() : tripId}',
                style: TextStyle(color: Colors.white.withValues(alpha: 0.9), fontSize: 12),
              ),
            ],
          ),
        ),
        Container(
          padding: const EdgeInsets.all(AppSpacing.lg),
          decoration: BoxDecoration(
            color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
            borderRadius: const BorderRadius.vertical(bottom: Radius.circular(AppRadius.lg)),
            border: Border.all(
              color: isDark ? AppColors.borderDark : AppColors.borderLight,
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    'Assigned Booking',
                    style: AppTypography.h3(
                      color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  Text(
                    vehicle,
                    style: const TextStyle(fontWeight: FontWeight.bold, color: AppColors.primaryLight),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.md),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Icon(Icons.circle, size: 8, color: AppColors.accentGreenDark),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      pickup,
                      style: TextStyle(
                        fontWeight: FontWeight.w600,
                        color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Icon(Icons.location_on_rounded, size: 14, color: AppColors.error),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      drop,
                      style: TextStyle(
                        fontWeight: FontWeight.w600,
                        color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.md),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton.icon(
                  onPressed: () async {
                    await context.push(AppRoutes.tripDetailsScreen, extra: trip);
                    if (mounted) {
                      _loadLiveDriverData(silent: true, force: true);
                    }
                  },
                  icon: const Icon(Icons.receipt_long_outlined, size: 18),
                  label: const Text('VIEW TRIP DETAILS'),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: AppColors.primary,
                    side: const BorderSide(color: AppColors.primary),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(AppRadius.md),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: AppSpacing.md),
              if (canArrive)
                SizedBox(
                  width: double.infinity,
                  height: 48,
                  child: ElevatedButton.icon(
                    onPressed: () async {
                      try {
                        await DriverService.instance.markArrived(
                          tripId,
                          lat: _liveDriverLat,
                          lng: _liveDriverLng,
                        );
                        Fluttertoast.showToast(msg: 'Marked arrived! Ask passenger for OTP.', backgroundColor: AppColors.primary);
                        await _loadLiveDriverData(silent: false, force: true);
                      } catch (e) {
                        DriverService.instance.notifyTripChanged(tripId: tripId);
                        await _loadLiveDriverData(silent: true, force: true);
                        if (!mounted) return;
                        if (_liveTrip == null || _currentState != DriverHomeState.assignedTrip) {
                          Fluttertoast.showToast(
                            msg: 'Trip is already completed or cancelled. State updated.',
                            backgroundColor: AppColors.accentGreenDark,
                          );
                        } else {
                          AppToast.showError(e, context: context);
                        }
                      }
                    },
                    icon: const Icon(Icons.pin_drop_rounded, color: Colors.white),
                    label: const Text('ARRIVED AT PICKUP LOCATION', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.primary,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                    ),
                  ),
                )
              else
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
                  decoration: BoxDecoration(
                    color: AppColors.warning.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(AppRadius.md),
                    border: Border.all(color: AppColors.warning.withValues(alpha: 0.4)),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.near_me_outlined, size: 18, color: AppColors.warning),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          pickupDistM != null
                              ? 'Move within 100m of pickup to mark Arrived ($pickupDistM m away)'
                              : 'Arrived button unlocks automatically within 100m of pickup.',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: isDark ? Colors.amber.shade200 : AppColors.warning,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              const SizedBox(height: AppSpacing.sm),
              SizedBox(
                width: double.infinity,
                child: TextButton.icon(
                  onPressed: () => _handleDriverPreOtpCancel(tripId),
                  icon: const Icon(Icons.cancel_outlined, size: 18, color: AppColors.error),
                  label: const Text(
                    'Cancel Ride (Before OTP)',
                    style: TextStyle(color: AppColors.error, fontWeight: FontWeight.w600),
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.lg),
        _buildHomeTripLogsSection(),
      ],
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  // STATE 5: ACTIVE TRIP STATE
  // ───────────────────────────────────────────────────────────────────────────
  Widget _buildActiveTripState(bool isDark) {
    final trip = _liveTrip;
    final tripId = trip?['id'] as String? ?? '';
    final status = (trip?['status'] as String? ?? 'IN_PROGRESS').toUpperCase();
    final pickup = (trip?['pickupLocation']?['address'] ?? trip?['pickupAddress'] ?? trip?['requirement']?['pickupLocation']?['address'] ?? 'Pickup Location').toString();
    final drop = (trip?['dropLocation']?['address'] ?? trip?['dropAddress'] ?? 'Destination').toString();
    final vehicle = (trip?['vehicleType'] ?? trip?['requirement']?['vehicleType'] ?? 'Vehicle').toString();
    final rawPassengerName = trip?['passengerName'] ??
        trip?['userName'] ??
        trip?['customerName'] ??
        trip?['user']?['fullName'] ??
        trip?['vendor']?['user']?['fullName'] ??
        trip?['vendor']?['organizationName'];
    final safePassengerName = sanitizeRealName(rawPassengerName?.toString());
    final passengerName = safePassengerName.isNotEmpty ? safePassengerName : 'Passenger';
    final rawPayout = trip?['driverRate'] ?? trip?['totalDriverEarnings'] ?? trip?['driverEarnings'] ?? trip?['fare'] ?? trip?['rate'];
    final num? parsedPayout = rawPayout != null ? ((rawPayout is num) ? rawPayout : num.tryParse(rawPayout.toString())) : null;
    final payout = (parsedPayout != null && parsedPayout > 0) ? parsedPayout.toStringAsFixed(0) : (rawPayout?.toString() ?? '--');

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.lg, vertical: 12),
          decoration: BoxDecoration(
            color: status == 'ARRIVED' ? AppColors.warning : AppColors.primary,
            borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.lg)),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                status == 'ARRIVED' ? 'Arrived at Pickup (Enter OTP)' : 'Trip in Progress',
                style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 14),
              ),
              Text(
                'Trip: ${tripId.length > 8 ? tripId.substring(0, 8).toUpperCase() : tripId}',
                style: const TextStyle(color: Colors.white, fontSize: 12),
              ),
            ],
          ),
        ),
        Container(
          padding: const EdgeInsets.all(AppSpacing.lg),
          decoration: BoxDecoration(
            color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
            borderRadius: const BorderRadius.vertical(bottom: Radius.circular(AppRadius.lg)),
            border: Border.all(
              color: isDark ? AppColors.borderDark : AppColors.borderLight,
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Vehicle: $vehicle',
                style: TextStyle(
                  fontSize: 13,
                  color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                'Pickup: $pickup',
                style: TextStyle(
                  fontSize: 13,
                  color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                'Drop: $drop',
                style: TextStyle(
                  fontWeight: FontWeight.w600,
                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                'Passenger: $passengerName',
                style: TextStyle(
                  fontSize: 13,
                  color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                ),
              ),
              if (!_isFleetDriver) ...[
                const SizedBox(height: 6),
                Text(
                  'Estimated earnings: ₹$payout',
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                    color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                  ),
                ),
              ],
              const SizedBox(height: AppSpacing.lg),
              if (status == 'ARRIVED') ...[
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(AppSpacing.md),
                  decoration: BoxDecoration(
                    color: AppColors.primary.withValues(alpha: 0.08),
                    borderRadius: BorderRadius.circular(AppRadius.md),
                    border: Border.all(color: AppColors.primary.withValues(alpha: 0.2)),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.pin_outlined, color: AppColors.primary, size: 28),
                      const SizedBox(width: AppSpacing.sm),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '4-Digit Start OTP Required',
                              style: TextStyle(
                                fontWeight: FontWeight.bold,
                                fontSize: 13,
                                color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                              ),
                            ),
                            Text(
                              'Ask passenger for their 4-digit PIN to begin trip',
                              style: TextStyle(
                                fontSize: 11,
                                color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                SizedBox(
                  width: double.infinity,
                  height: 48,
                  child: ElevatedButton.icon(
                    onPressed: () async {
                      final rawName = trip?['passengerName'] ?? trip?['userName'] ?? trip?['customerName'] ?? trip?['user']?['fullName'] ?? trip?['vendor']?['user']?['fullName'];
                      final sanitized = sanitizeRealName(rawName?.toString());
                      final pName = sanitized.isNotEmpty ? sanitized : 'Passenger';
                      final started = await TripStartOtpBottomSheet.show(
                        context: context,
                        tripId: tripId,
                        passengerName: pName,
                      );
                      if (started == true) {
                        Fluttertoast.showToast(
                          msg: 'Trip Started! Drive safely.',
                          backgroundColor: AppColors.success,
                        );
                        _loadLiveDriverData(silent: false);
                      }
                    },
                    icon: const Icon(Icons.verified_outlined, color: Colors.white, size: 20),
                    label: const Text(
                      'ENTER 4-DIGIT OTP & START TRIP →',
                      style: TextStyle(
                        color: Colors.white,
                        fontWeight: FontWeight.bold,
                        fontSize: 14,
                        letterSpacing: 0.5,
                      ),
                    ),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.accentGreenDark,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(AppRadius.md),
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: AppSpacing.xs),
                SizedBox(
                  width: double.infinity,
                  child: TextButton.icon(
                    onPressed: () => _handleDriverPreOtpCancel(tripId),
                    icon: const Icon(Icons.cancel_outlined, size: 18, color: AppColors.error),
                    label: const Text(
                      'Cancel Ride (Before OTP)',
                      style: TextStyle(color: AppColors.error, fontWeight: FontWeight.w600),
                    ),
                  ),
                ),
                const SizedBox(height: AppSpacing.xs),
                SizedBox(
                  width: double.infinity,
                  child: TextButton.icon(
                    onPressed: () async {
                      await context.push(AppRoutes.tripDetailsScreen, extra: trip);
                      if (mounted) {
                        _loadLiveDriverData(silent: true, force: true);
                      }
                    },
                    icon: const Icon(Icons.receipt_long_outlined, size: 18),
                    label: const Text('VIEW TRIP DETAILS'),
                  ),
                ),
              ] else ...[
                Text(
                  'Driving to Destination',
                  style: AppTypography.h3(
                    color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                Builder(builder: (context) {
                  final tripMap = trip ?? const <String, dynamic>{};
                  final canComplete = TripGeofenceHelper.canDriverCompleteTrip(
                    tripMap,
                    liveLat: _liveDriverLat,
                    liveLng: _liveDriverLng,
                  );
                  final dropDistM = TripGeofenceHelper.dropDistanceMeters(
                    tripMap,
                    liveLat: _liveDriverLat,
                    liveLng: _liveDriverLng,
                  );
                  if (canComplete) {
                    return SizedBox(
                      width: double.infinity,
                      height: 48,
                      child: ElevatedButton.icon(
                        onPressed: () => _showCompleteTripModal(context, tripId, drop, payout),
                        icon: const Icon(Icons.check_circle_rounded, color: Colors.white),
                        label: const Text('DESTINATION REACHED • COMPLETE TRIP', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.accentGreenDark,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                        ),
                      ),
                    );
                  }
                  return Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
                    decoration: BoxDecoration(
                      color: AppColors.accentGreenDark.withValues(alpha: 0.1),
                      borderRadius: BorderRadius.circular(AppRadius.md),
                      border: Border.all(color: AppColors.accentGreenDark.withValues(alpha: 0.35)),
                    ),
                    child: Row(
                      children: [
                        const Icon(Icons.flag_outlined, size: 18, color: AppColors.accentGreenDark),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            dropDistM != null
                                ? 'Drive within 100m of destination to Complete Trip ($dropDistM m away)'
                                : 'Complete Trip unlocks automatically within 100m of destination.',
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                              color: AppColors.accentGreenDark,
                            ),
                          ),
                        ),
                      ],
                    ),
                  );
                }),
                const SizedBox(height: AppSpacing.xs),
                SizedBox(
                  width: double.infinity,
                  child: TextButton.icon(
                    onPressed: () async {
                      await context.push(AppRoutes.tripDetailsScreen, extra: trip);
                      if (mounted) {
                        _loadLiveDriverData(silent: true, force: true);
                      }
                    },
                    icon: const Icon(Icons.receipt_long_outlined, size: 18),
                    label: const Text('VIEW TRIP DETAILS'),
                  ),
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.lg),
        _buildHomeTripLogsSection(),
      ],
    );
  }

  void _showCompleteTripModal(BuildContext context, String tripId, String dropAddress, String rawFare) {
    final driverPayout = double.tryParse(rawFare.replaceAll(RegExp(r'[^0-9.]'), '')) ?? 0.0;
    bool isSubmitting = false;

    showModalBottomSheet(
      context: context,
      useRootNavigator: true,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) {
          final isDark = Theme.of(ctx).brightness == Brightness.dark;
          final bottomInset = MediaQuery.of(ctx).viewInsets.bottom;
          return SafeArea(
            top: false,
            child: Container(
              padding: EdgeInsets.only(
                left: AppSpacing.lg,
                right: AppSpacing.lg,
                top: AppSpacing.lg,
                bottom: AppSpacing.lg + bottomInset,
              ),
              decoration: BoxDecoration(
                color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.xl)),
              ),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          'Complete Dropoff',
                          style: AppTypography.h2(
                            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        IconButton(
                          onPressed: () => Navigator.of(ctx).pop(),
                          icon: const Icon(Icons.close),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Arrived at: $dropAddress',
                      style: TextStyle(fontSize: 12, color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight),
                    ),
                    if (!_isFleetDriver) ...[
                      const Divider(height: 24),
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: isDark ? AppColors.slate800 : AppColors.slate100,
                          borderRadius: BorderRadius.circular(AppRadius.md),
                        ),
                        child: Column(
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                const Text('Driver Payout', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                                Text(
                                  '₹ ${driverPayout.toStringAsFixed(0)}',
                                  style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 16, color: AppColors.primary),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ],
                    const SizedBox(height: 20),
                    SizedBox(
                      width: double.infinity,
                      height: 48,
                      child: ElevatedButton(
                        onPressed: isSubmitting
                            ? null
                            : () async {
                                setModalState(() => isSubmitting = true);
                                try {
                                  await DriverService.instance.completeTrip(
                                    tripId,
                                  );
                                  if (ctx.mounted) Navigator.of(ctx).pop();
                                  if (!mounted) return;
                                  Fluttertoast.showToast(
                                    msg: _isFleetDriver
                                        ? 'Trip Completed! Logged to your fleet.'
                                        : 'Trip Completed! ₹${driverPayout.toStringAsFixed(0)} credited.',
                                    backgroundColor: AppColors.success,
                                  );
                                  setState(() => _currentState = DriverHomeState.completedTrip);
                                  unawaited(_loadLiveDriverData(silent: false, force: true));
                                } catch (e) {
                                  if (ctx.mounted) setModalState(() => isSubmitting = false);
                                  if (mounted) {
                                    Fluttertoast.showToast(msg: 'Failed: $e', backgroundColor: AppColors.error);
                                  }
                                }
                              },
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.accentGreenDark,
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                        ),
                        child: isSubmitting
                            ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2))
                            : const Text('CONFIRM & COMPLETE TRIP', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
                      ),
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

  // ───────────────────────────────────────────────────────────────────────────
  // STATE 6: COMPLETED TRIP STATE
  // ───────────────────────────────────────────────────────────────────────────
  Widget _buildCompletedTripState(bool isDark) {
    final tripId = _liveTrip?['id']?.toString() ?? '';
    final vendor = _liveTrip?['vendor'] as Map<String, dynamic>?;
    final customerName = vendor?['organizationName'] ?? vendor?['fullName'] ?? 'Passenger';

    return Column(
      children: [
        Container(
          padding: const EdgeInsets.all(AppSpacing.xl),
          decoration: BoxDecoration(
            color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
            borderRadius: BorderRadius.circular(AppRadius.lg),
            border: Border.all(
              color: AppColors.accentGreenDark.withValues(alpha: isDark ? 0.5 : 0.3),
            ),
          ),
          child: Column(
            children: [
              const Icon(Icons.check_circle_rounded, size: 64, color: AppColors.accentGreenDark),
              const SizedBox(height: 12),
              Text(
                'Trip Successfully Completed!',
                style: AppTypography.h2(
                  color: isDark ? AppColors.accentGreen : AppColors.accentGreenDark,
                  fontWeight: FontWeight.bold,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                _isFleetDriver
                    ? 'Fleet trip completed and dispatch log updated.'
                    : 'Earnings credited directly to your AdhocX Driver Wallet.',
                style: TextStyle(
                  fontSize: 12,
                  color: isDark ? AppColors.textSecondaryDark : AppColors.slate600,
                ),
              ),
              const SizedBox(height: AppSpacing.lg),
              if (tripId.isNotEmpty) ...[
                OutlinedButton.icon(
                  onPressed: () {
                    TripRatingBottomSheet.show(
                      context: context,
                      tripId: tripId,
                      targetName: customerName,
                      isReviewingDriver: false,
                    );
                  },
                  icon: const Icon(Icons.star_rounded, color: AppColors.starAmber),
                  label: const Text('Rate Passenger', style: TextStyle(fontWeight: FontWeight.bold)),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: AppColors.starAmber,
                    side: const BorderSide(color: AppColors.starAmber),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                    minimumSize: const Size.fromHeight(44),
                  ),
                ),
                const SizedBox(height: 10),
              ],
              ElevatedButton(
                onPressed: () {
                  setState(() => _currentState = DriverHomeState.available);
                  _loadLiveDriverData(silent: false);
                },
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  minimumSize: const Size.fromHeight(48),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                ),
                child: const Text('LOOK FOR NEXT TRIP →', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
              ),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.lg),
        _buildHomeTripLogsSection(),
      ],
    );
  }

  Widget _buildHomeTripLogsSection() {
    return DriverTripLogsSection(
      trips: _allTrips,
      isFleetDriver: _isFleetDriver,
      onViewAllTap: () => context.push(AppRoutes.tripsScreen),
      onTripTap: (trip) {
        final tripId = (trip['id'] ?? trip['tripId'])?.toString();
        if (tripId != null && tripId.isNotEmpty) {
          context.push('/trips/$tripId', extra: trip);
        } else {
          context.push(AppRoutes.tripDetailsScreen, extra: trip);
        }
      },
    );
  }

  Widget _buildActivityCard({
    required String trips,
    required String earnings,
    required bool isDark,
  }) {
    return Container(
      padding: const EdgeInsets.all(AppSpacing.lg),
      decoration: BoxDecoration(
        color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
        borderRadius: BorderRadius.circular(AppRadius.lg),
        border: Border.all(
          color: isDark ? AppColors.borderDark : AppColors.borderLight,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            context.tr("Today's Activity"),
            style: AppTypography.caption(
              color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
            ),
          ),
          const SizedBox(height: AppSpacing.md),
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      context.tr('Trips'),
                      style: AppTypography.caption(
                        color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                      ),
                    ),
                    Text(
                      trips,
                      style: AppTypography.h2(
                        color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ],
                ),
              ),
              if (!_isFleetDriver)
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        context.tr('Earnings'),
                        style: AppTypography.caption(
                          color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                        ),
                      ),
                      Text(
                        earnings,
                        style: AppTypography.h2(
                          color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }

  Future<void> _handleDriverPreOtpCancel(String tripId) async {
    await AppCancellationDialog.show(
      context,
      title: 'Cancel Assigned Ride?',
      reasons: const [
        'Vehicle breakdown / flat tyre',
        'Traffic / route emergency',
        'Passenger unresponsive at pickup',
        'Other',
      ],
      onCancelConfirmed: (reason, notes) async {
        final fullReason = (notes != null && notes.trim().isNotEmpty) ? '$reason: ${notes.trim()}' : reason;
        try {
          await DriverService.instance.cancelTrip(tripId, reason: fullReason);
          if (!mounted) return;
          Fluttertoast.showToast(
            msg: 'Ride cancelled before OTP verification.',
            backgroundColor: AppColors.primary,
          );
          await _loadLiveDriverData(silent: false, force: true);
        } catch (e) {
          if (mounted) {
            AppToast.showError(e, context: context);
            await _loadLiveDriverData(silent: true, force: true);
          }
        }
      },
    );
  }

  Widget _buildBullet(String text, bool isDark) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        const Icon(Icons.check, size: 14, color: AppColors.accentGreenDark),
        const SizedBox(width: 6),
        Text(
          text,
          style: TextStyle(
            fontSize: 12,
            color: isDark ? AppColors.textSecondaryDark : AppColors.slate600,
          ),
        ),
      ],
    );
  }
}
