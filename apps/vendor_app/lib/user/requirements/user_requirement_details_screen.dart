import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../routes/app_routes.dart';
import '../../services/user_service.dart';
import '../../services/global_dispatch_overlay_service.dart';
import '../../shared/theme/app_colors.dart';
import '../../shared/theme/app_radius.dart';
import '../../shared/theme/app_spacing.dart';
import '../../shared/theme/app_typography.dart';
import '../../shared/widgets/app_primary_button.dart';
import '../../shared/widgets/trip_address_editor_sheet.dart';
import '../../shared/widgets/trip_rating_bottom_sheet.dart';
import '../../core/utils/app_toast.dart';
import '../../core/utils/location_address_utils.dart';
import '../../shared/widgets/app_profile_avatar.dart';
import '../widgets/live_approached_drivers_list.dart';

class UserRequirementDetailsScreen extends StatefulWidget {
  final String? requirementId;
  final Map<String, dynamic>? initialData;

  const UserRequirementDetailsScreen({
    super.key,
    this.requirementId,
    this.initialData,
  });

  @override
  State<UserRequirementDetailsScreen> createState() => _UserRequirementDetailsScreenState();
}

class _UserRequirementDetailsScreenState extends State<UserRequirementDetailsScreen> {
  bool _isLoading = true;
  bool _retrySearchingOverride = false;
  DateTime? _retryInitiatedAt;
  int? _retryBaselineAttempt;
  Map<String, dynamic>? _requirement;
  String? _errorMessage;
  Timer? _refreshTimer;
  StreamSubscription<Map<String, dynamic>>? _tripRealtimeSub;
  bool _shownManualQueuePopup = false;

  bool _isManualAssignmentActive(Map<String, dynamic>? req) {
    if (req == null) return false;
    final status = req['status']?.toString() ?? '';
    if (status == 'FULFILLED' || status == 'COMPLETED' || status == 'CANCELLED' || status == 'EXPIRED') {
      return false;
    }
    return req['manualQueueAt'] != null || req['dispatchPolicy'] == 'MANUAL';
  }

  void _maybeShowManualAssignmentPopup(Map<String, dynamic>? req) {
    if (_shownManualQueuePopup || !mounted || !_isManualAssignmentActive(req)) return;
    _shownManualQueuePopup = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      showDialog<void>(
        context: context,
        builder: (dialogCtx) => AlertDialog(
          title: const Row(
            children: [
              Icon(Icons.support_agent_rounded, color: AppColors.primary),
              SizedBox(width: 8),
              Expanded(child: Text('Manual Assignment in Progress')),
            ],
          ),
          content: const Text(
            'Operations team is manually assigning a driver to this requirement. Please do not cancel while we connect a driver for your trip.',
          ),
          actions: [
            ElevatedButton(
              onPressed: () => Navigator.of(dialogCtx).pop(),
              style: ElevatedButton.styleFrom(backgroundColor: AppColors.primary),
              child: const Text('Got it', style: TextStyle(color: Colors.white)),
            ),
          ],
        ),
      );
    });
  }

  @override
  void initState() {
    super.initState();
    if (widget.initialData != null && widget.initialData!.length > 1) {
      _requirement = widget.initialData;
      _isLoading = false;
    }
    _loadRequirement();
    _startAutoRefresh();
    _tripRealtimeSub =
        GlobalDispatchOverlayService.instance.tripRealtimeStream.listen((evt) {
      if (!mounted) return;
      final myId = widget.requirementId ?? _requirement?['id']?.toString();
      final evtReqId = evt['requirementId']?.toString();
      if (evtReqId == null || evtReqId.isEmpty || evtReqId == myId) {
        unawaited(_loadRequirement(silent: true));
      }
    });
  }

  @override
  void dispose() {
    _tripRealtimeSub?.cancel();
    _refreshTimer?.cancel();
    super.dispose();
  }

  bool _isSyncing = false;

  void _startAutoRefresh() {
    _refreshTimer?.cancel();
    _refreshTimer = Timer.periodic(const Duration(seconds: 12), (_) {
      final status = _requirement?['status']?.toString().toUpperCase();
      if (status == 'POSTED' ||
          status == 'DISPATCHING' ||
          status == 'PARTIALLY_FULFILLED' ||
          status == 'OPEN' ||
          status == 'NO_DRIVER_AVAILABLE' ||
          status == 'SCHEDULED') {
        _loadRequirement(silent: true);
      }
    });
  }

  Future<void> _loadRequirement({bool silent = false}) async {
    if (_isSyncing) return;
    _isSyncing = true;
    if (!silent) {
      setState(() {
        _isLoading = _requirement == null;
        _errorMessage = null;
      });
    }

    try {
      final effectiveId = widget.requirementId ?? _requirement?['id']?.toString();
      final isUuid = effectiveId != null &&
          RegExp(r'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$')
              .hasMatch(effectiveId);

      if (isUuid) {
        final data = await UserService.instance.getRequirement(effectiveId);
        if (mounted && data is Map) {
          final mapped = Map<String, dynamic>.from(data);
          setState(() => _requirement = mapped);
          _maybeShowManualAssignmentPopup(mapped);
        }
      } else {
        // Fallback: fetch most recent requirements for current vendor
        final list = await UserService.instance.getRequirements();
        if (list.isNotEmpty && mounted) {
          final match = list.firstWhere(
            (r) => r is Map && r['id']?.toString() == effectiveId,
            orElse: () => list.first,
          );
          if (match is Map && match['id'] != null) {
            final targetId = match['id'].toString();
            if (RegExp(r'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$')
                .hasMatch(targetId)) {
              final full = await UserService.instance.getRequirement(targetId);
              if (mounted && full is Map) {
                final fullMap = Map<String, dynamic>.from(full);
                setState(() {
                  _requirement = fullMap;
                  if (_shouldClearRetrySearchingOverride(fullMap)) {
                    _retrySearchingOverride = false;
                    _retryInitiatedAt = null;
                    _retryBaselineAttempt = null;
                  }
                });
                _maybeShowManualAssignmentPopup(fullMap);
              }
            } else if (mounted) {
              final matchMap = Map<String, dynamic>.from(match);
              setState(() {
                _requirement = matchMap;
                if (_shouldClearRetrySearchingOverride(matchMap)) {
                  _retrySearchingOverride = false;
                  _retryInitiatedAt = null;
                  _retryBaselineAttempt = null;
                }
              });
              _maybeShowManualAssignmentPopup(matchMap);
            }
          }

        }
      }
    } catch (e) {
      if (!silent && mounted) setState(() => _errorMessage = e.toString().replaceAll("Exception: ", ""));
    } finally {
      _isSyncing = false;
      if (!silent && mounted) setState(() => _isLoading = false);
    }
  }

  Color _getStatusColor(String status) {
    switch (status) {
      case 'COMPLETED':
      case 'FULFILLED':
        return AppColors.success;
      case 'DISPATCHING':
      case 'IN_PROGRESS':
      case 'OPEN':
      case 'POSTED':
        return AppColors.primary;
      case 'PARTIALLY_FULFILLED':
      case 'ACTIVE':
        return AppColors.warning;
      case 'NO_DRIVER_AVAILABLE':
        return AppColors.warning;
      case 'CANCELLED':
      case 'EXPIRED':
        return AppColors.error;
      default:
        return AppColors.slate500;
    }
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

  int _calculateDurationMinutes(String? startStr, String? endStr) {
    if (startStr == null || startStr.isEmpty) return 1;
    try {
      final start = DateTime.parse(startStr);
      final end = (endStr != null && endStr.isNotEmpty) ? DateTime.parse(endStr) : DateTime.now();
      final diff = end.difference(start).inMinutes;
      return diff < 1 ? 1 : diff;
    } catch (_) {
      return 1;
    }
  }

  Future<void> _confirmCancelRequirement(BuildContext context, String rawId) async {
    final messenger = ScaffoldMessenger.of(context);
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final manualActive = _isManualAssignmentActive(_requirement);

    final confirm = await showModalBottomSheet<bool>(
      context: context,
      useRootNavigator: true,
      backgroundColor: Colors.transparent,
      builder: (sheetCtx) => Container(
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
              Row(
                children: [
                  Container(
                    width: 44,
                    height: 44,
                    decoration: BoxDecoration(
                      color: AppColors.error.withValues(alpha: 0.12),
                      shape: BoxShape.circle,
                    ),
                    child: const Icon(Icons.cancel_outlined, color: AppColors.error, size: 24),
                  ),
                  const SizedBox(width: AppSpacing.md),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          manualActive ? 'Ops Team Assigning Driver' : 'Cancel Searching?',
                          style: AppTypography.h3(
                            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          manualActive
                              ? 'Manual driver assignment is currently in progress'
                              : 'Stop dispatch broadcast and reclaim funds',
                          style: AppTypography.caption(
                            color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.lg),
              Text(
                manualActive
                    ? 'Operations team is manually assigning a driver to this requirement. Please do not cancel unless you no longer need this trip.'
                    : 'Are you sure you want to stop searching for drivers? This will immediately cancel dispatch waves and return any escrow funds to your wallet.',
                style: AppTypography.body(
                  color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                ),
              ),
              const SizedBox(height: AppSpacing.xl),
              SizedBox(
                height: 48,
                child: ElevatedButton(
                  onPressed: () => Navigator.pop(sheetCtx, true),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AppColors.error,
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(AppRadius.md),
                    ),
                    elevation: 0,
                  ),
                  child: Text(manualActive ? 'Cancel Anyway' : 'Stop & Cancel', style: const TextStyle(fontWeight: FontWeight.bold)),
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              TextButton(
                onPressed: () => Navigator.pop(sheetCtx, false),
                child: Text(
                  manualActive ? 'Keep Waiting (Recommended)' : 'Keep Searching',
                  style: AppTypography.body(
                    color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );

    if (confirm == true && mounted) {
      setState(() => _isLoading = true);
      try {
        await UserService.instance.cancelRequirement(rawId, reason: 'Cancelled by user');
        if (mounted) {
          messenger.showSnackBar(
            const SnackBar(
              content: Text('Search stopped and requirement cancelled.'),
              backgroundColor: AppColors.primary,
            ),
          );
          _refreshTimer?.cancel();
          await _loadRequirement(silent: false);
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

  Future<void> _handleRetryDispatch(BuildContext context, String rawId) async {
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
      final retried = await UserService.instance.retryRequirement(rawId);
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
        _startAutoRefresh();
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

  num _parseNum(dynamic val, [num defaultVal = 0.0]) {
    if (val == null) return defaultVal;
    if (val is num) return val;
    return num.tryParse(val.toString()) ?? defaultVal;
  }

  String _formatDuration(int minutes) {
    if (minutes < 1) return '< 1 min';
    if (minutes < 60) return '$minutes mins';
    final hours = minutes ~/ 60;
    final mins = minutes % 60;
    if (mins == 0) return '${hours}h';
    return '${hours}h ${mins}m';
  }



  Widget _buildTelemetryCell({
    required String title,
    required String value,
    required IconData icon,
    required bool isDark,
    Color? valueColor,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Icon(icon, size: 12, color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight),
            const SizedBox(width: 4),
            Text(
              title,
              style: TextStyle(
                fontSize: 10,
                fontWeight: FontWeight.w600,
                letterSpacing: 0.5,
                color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
              ),
            ),
          ],
        ),
        const SizedBox(height: 4),
        Text(
          value,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.bold,
            color: valueColor ?? (isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight),
          ),
        ),
      ],
    );
  }

  Widget _buildDispatchWavesSection({
    required List<Map<String, dynamic>> waveLogs,
    required bool isDark,
  }) =>
      DispatchWaveHistorySection(waveLogs: waveLogs, isDark: isDark);

  Widget _buildApproachedDriversSection({
    required List offers,
    required bool isDark,
    required bool isSearching,
    required bool isNoDriver,
  }) {
    // Keep the latest attempt/wave for each driver in the summary list.
    final uniqueDrivers = <({String name, int attempt, int wave})>[];
    for (final o in offers) {
      if (o is Map) {
        final raw = o['driverName'] ?? (o['driver'] is Map ? o['driver']['fullName'] : null);
        final name = raw?.toString().trim();
        final attempt = o['attemptNumber'] is num
            ? (o['attemptNumber'] as num).toInt()
            : 1;
        final wave = o['waveNumber'] is num ? (o['waveNumber'] as num).toInt() : 1;
        if (name != null && name.isNotEmpty && !uniqueDrivers.any((d) => d.name == name)) {
          uniqueDrivers.add((name: name, attempt: attempt, wave: wave));
        }
      }
    }

    final count = uniqueDrivers.length;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Row(
              children: [
                const Icon(Icons.people_alt_outlined, size: 18, color: AppColors.primary),
                const SizedBox(width: 6),
                Text(
                  'Approached Drivers ($count)',
                  style: AppTypography.h4(
                    color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ],
            ),
            if (count > 0)
              Text(
                '$count Contacted',
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                ),
              ),
          ],
        ),
        const SizedBox(height: 8),
        if (uniqueDrivers.isEmpty)
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(AppSpacing.md),
            decoration: BoxDecoration(
              color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
              borderRadius: BorderRadius.circular(AppRadius.md),
              border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
            ),
            child: Column(
              children: [
                Icon(
                  isSearching ? Icons.radar_rounded : Icons.person_search_outlined,
                  size: 32,
                  color: isSearching ? AppColors.primary : AppColors.slate400,
                ),
                const SizedBox(height: 8),
                Text(
                  isSearching ? 'Broadcasting dispatch waves...' : 'No drivers were approached in this wave',
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  isSearching
                      ? 'Matching nearby verified drivers matching vehicle type & rating criteria...'
                      : 'No verified drivers were within range during the dispatch window.',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontSize: 11,
                    color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                  ),
                ),
              ],
            ),
          )
        else
          ListView.builder(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            itemCount: uniqueDrivers.length,
            itemBuilder: (context, index) {
              final driver = uniqueDrivers[index];
              final driverName = driver.name;

              return Container(
                margin: const EdgeInsets.only(bottom: 8),
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                decoration: BoxDecoration(
                  color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                  borderRadius: BorderRadius.circular(AppRadius.md),
                  border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
                ),
                child: Row(
                  children: [
                    AppProfileAvatar(
                      radius: 16,
                      name: driverName,
                      isDark: isDark,
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            driverName,
                            style: TextStyle(
                              fontWeight: FontWeight.w600,
                              fontSize: 14,
                              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            'Offered in Attempt ${driver.attempt}, Wave ${driver.wave}',
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w500,
                              color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const Icon(Icons.verified, size: 16, color: AppColors.primary),
                  ],
                ),
              );
            },
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;

    final req = _requirement;
    final status = req?['status']?.toString() ?? 'POSTED';
    final statusColor = _getStatusColor(status);
    final requiredQty = _parseNum(req?['quantity'] ?? req?['requiredQuantity'], 1).toInt();
    final assignedQty = _parseNum(req?['assignedQuantity'], 0).toInt();
    final progress = requiredQty > 0 ? (assignedQty / requiredQty).clamp(0.0, 1.0) : 0.0;
    final rawId = req?['id']?.toString() ?? widget.requirementId ?? 'LIVE';
    final displayId = rawId.length > 8 ? 'REQ-${rawId.substring(0, 8).toUpperCase()}' : rawId;

    final vehicle = req?['vehicleType']?.toString() ?? 'Vehicle category unavailable';

    final isFulfilled = status == 'FULFILLED' || status == 'COMPLETED' || (requiredQty > 0 && assignedQty >= requiredQty);
    final isCancelled = status == 'CANCELLED';
    final isExpired = status == 'EXPIRED';
    final isNoDriver = status == 'NO_DRIVER_AVAILABLE';
    final isPartiallyFulfilled = status == 'PARTIALLY_FULFILLED';
    final reportingTimeStr = (req?['reportingTime'] ?? req?['scheduledPickupTime'])?.toString();
    final reportingTime = reportingTimeStr != null ? DateTime.tryParse(reportingTimeStr)?.toLocal() : null;
    final isScheduled = (req?['isScheduled'] == true || (req?['isScheduled'] != false && status == 'SCHEDULED') || (req?['isScheduled'] != false && reportingTime != null && reportingTime.isAfter(DateTime.now().add(const Duration(minutes: 5))))) && !isFulfilled && !isCancelled && !isExpired;
    final isSearching = !isScheduled && !isFulfilled && !isCancelled && !isExpired && !isNoDriver && (status == 'POSTED' || status == 'DISPATCHING' || status == 'OPEN');
    final isManualAssignment = _isManualAssignmentActive(req);

    final offers = req?['offers'] is List ? (req!['offers'] as List) : [];
    final waveLogs = req?['waveLogs'] is List
        ? (req!['waveLogs'] as List)
            .whereType<Map>()
            .map((w) => Map<String, dynamic>.from(w))
            .toList()
        : <Map<String, dynamic>>[];
    final driversApproachedCount = _parseNum(req?['driversApproachedCount'] ?? offers.length, offers.length).toInt();
    final searchStartedAt = req?['searchStartedAt']?.toString() ?? req?['createdAt']?.toString();
    final searchEndedAt = req?['searchEndedAt']?.toString() ?? (isSearching ? null : req?['updatedAt']?.toString());
    final searchDurationMinutes = _parseNum(req?['searchDurationMinutes'], _calculateDurationMinutes(searchStartedAt, searchEndedAt)).toInt();

    final String pickup = LocationAddressUtils.extractAddress(
      req,
      isPickup: true,
      fallback: 'Pickup unavailable',
    );
    final String drop = LocationAddressUtils.extractAddress(
      req,
      isPickup: false,
      fallback: 'Drop unavailable',
    );

    final budget = _parseNum(req?['ratePerVehicle'] ?? req?['suggestedBudget'] ?? req?['totalAmount'], 0.0);
    final assignedDrivers = req?['assignedDrivers'] is List ? (req!['assignedDrivers'] as List) : [];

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
          'Requirement Details',
          style: AppTypography.h3(
            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
            fontWeight: FontWeight.bold,
          ),
        ),
        actions: [
          if (isSearching)
            TextButton.icon(
              onPressed: () => _confirmCancelRequirement(context, rawId),
              icon: const Icon(Icons.cancel_outlined, color: AppColors.error, size: 16),
              label: const Text(
                'Cancel',
                style: TextStyle(color: AppColors.error, fontWeight: FontWeight.bold, fontSize: 13),
              ),
            ),
          IconButton(
            onPressed: () => _loadRequirement(silent: false),
            icon: Icon(Icons.refresh, color: AppColors.primary),
            tooltip: 'Refresh Status',
          ),
        ],
      ),
      body: SafeArea(
        child: _isLoading
            ? const Center(child: CircularProgressIndicator())
            : _errorMessage != null
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(AppSpacing.lg),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Icon(Icons.error_outline, size: 48, color: AppColors.error),
                          const SizedBox(height: 12),
                          Text(_errorMessage!, textAlign: TextAlign.center, style: TextStyle(color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight)),
                          const SizedBox(height: 16),
                          ElevatedButton(onPressed: () => _loadRequirement(silent: false), child: const Text('Retry')),
                        ],
                      ),
                    ),
                  )
                : req == null
                    ? Center(
                        child: Padding(
                          padding: const EdgeInsets.all(AppSpacing.lg),
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Icon(Icons.assignment_outlined, size: 56, color: AppColors.slate400),
                              const SizedBox(height: 16),
                              Text(
                                'No Requirement Details Found',
                                style: TextStyle(
                                  fontWeight: FontWeight.bold,
                                  fontSize: 16,
                                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                ),
                              ),
                              const SizedBox(height: 8),
                              Text(
                                'Select a requirement from your active bookings list.',
                                style: TextStyle(
                                  fontSize: 13,
                                  color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                ),
                              ),
                              const SizedBox(height: 20),
                              ElevatedButton(
                                onPressed: () => context.go(AppRoutes.userRequirementsScreen),
                                style: ElevatedButton.styleFrom(backgroundColor: AppColors.primary),
                                child: const Text('View All Requirements', style: TextStyle(color: Colors.white)),
                              ),
                            ],
                          ),
                        ),
                      )
                    : SingleChildScrollView(
                    padding: const EdgeInsets.all(AppSpacing.md),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        // Status Header Card
                        Container(
                          padding: const EdgeInsets.all(AppSpacing.md),
                          decoration: BoxDecoration(
                            color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                            borderRadius: BorderRadius.circular(AppRadius.lg),
                            border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                                    decoration: BoxDecoration(
                                      color: (isScheduled ? AppColors.starAmber : statusColor).withValues(alpha: 0.15),
                                      borderRadius: BorderRadius.circular(AppRadius.sm),
                                    ),
                                    child: Text(
                                      isScheduled ? 'SCHEDULED' : status.replaceAll('_', ' '),
                                      style: TextStyle(
                                        color: isScheduled ? AppColors.starAmber : statusColor,
                                        fontWeight: FontWeight.bold,
                                        fontSize: 12,
                                      ),
                                    ),
                                  ),
                                  Text(
                                    displayId,
                                    style: const TextStyle(
                                      fontWeight: FontWeight.bold,
                                      fontSize: 12,
                                      color: AppColors.primary,
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: AppSpacing.sm),
                              Text(
                                'Corporate Bulk Booking',
                                style: AppTypography.h2(
                                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                '$vehicle • $requiredQty Vehicle${requiredQty > 1 ? "s" : ""}',
                                style: TextStyle(
                                  fontSize: 13,
                                  color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                ),
                              ),
                            ],
                          ),
                        ),

                        const SizedBox(height: AppSpacing.md),

                        // Fulfillment Progress Card
                        Container(
                          padding: const EdgeInsets.all(AppSpacing.md),
                          decoration: BoxDecoration(
                            color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                            borderRadius: BorderRadius.circular(AppRadius.lg),
                            border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Text(
                                    'Fulfillment Progress',
                                    style: AppTypography.h4(
                                      color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                  Text(
                                    '$assignedQty / $requiredQty Fulfilled',
                                    style: TextStyle(
                                      fontWeight: FontWeight.bold,
                                      color: isFulfilled
                                          ? AppColors.success
                                          : (isNoDriver ? AppColors.warning : AppColors.primary),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              LinearProgressIndicator(
                                value: progress,
                                backgroundColor: isDark ? AppColors.slate800 : AppColors.slate200,
                                valueColor: AlwaysStoppedAnimation<Color>(
                                  isFulfilled
                                      ? AppColors.success
                                      : (isNoDriver ? AppColors.warning : AppColors.primary),
                                ),
                                minHeight: 8,
                                borderRadius: BorderRadius.circular(4),
                              ),
                              const SizedBox(height: 10),
                              if (isScheduled) ...[
                                Container(
                                  padding: const EdgeInsets.all(AppSpacing.sm),
                                  decoration: BoxDecoration(
                                    color: isDark ? const Color(0xFF2A2213) : const Color(0xFFFFFBEB),
                                    borderRadius: BorderRadius.circular(AppRadius.md),
                                    border: Border.all(
                                      color: isDark ? const Color(0xFF78350F) : const Color(0xFFFDE68A),
                                    ),
                                  ),
                                  child: Row(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      const Icon(Icons.alarm_on_rounded, size: 18, color: AppColors.starAmber),
                                      const SizedBox(width: 8),
                                      Expanded(
                                        child: Text(
                                          'This ride is scheduled for this timing. We will notify you before 30 seconds for dispatching the rides.',
                                          style: TextStyle(
                                            fontSize: 12,
                                            height: 1.35,
                                            fontWeight: FontWeight.w600,
                                            color: isDark ? const Color(0xFFFDE047) : const Color(0xFFB45309),
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ] else if (isSearching || _retrySearchingOverride) ...[
                                Row(
                                  children: [
                                    const SizedBox(
                                      width: 14,
                                      height: 14,
                                      child: CircularProgressIndicator(strokeWidth: 2),
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        'Actively dispatching waves to nearby verified drivers...',
                                        style: TextStyle(
                                          fontSize: 12,
                                          fontWeight: FontWeight.w500,
                                          color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                LiveApproachedDriversList(
                                  offers: req['offers'] is List ? (req['offers'] as List) : const [],
                                  isDark: isDark,
                                ),
                              ] else if (isNoDriver && !_retrySearchingOverride) ...[
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                  decoration: BoxDecoration(
                                    color: AppColors.warning.withValues(alpha: 0.12),
                                    borderRadius: BorderRadius.circular(AppRadius.sm),
                                    border: Border.all(color: AppColors.warning.withValues(alpha: 0.3)),
                                  ),
                                  child: Row(
                                    children: [
                                      const Icon(Icons.info_outline_rounded, size: 18, color: AppColors.warning),
                                      const SizedBox(width: 8),
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment: CrossAxisAlignment.start,
                                          children: [
                                            const Text(
                                              'Search Concluded • No Drivers Available',
                                              style: TextStyle(
                                                fontSize: 12,
                                                fontWeight: FontWeight.bold,
                                                color: AppColors.warning,
                                              ),
                                            ),
                                            const SizedBox(height: 2),
                                            Text(
                                              'No driver accepted the rate within the search window. You can retry dispatch waves or cancel to refund escrow holds.',
                                              style: TextStyle(
                                                fontSize: 11,
                                                color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ] else if (isFulfilled) ...[
                                Row(
                                  children: [
                                    const Icon(Icons.check_circle_rounded, size: 16, color: AppColors.success),
                                    const SizedBox(width: 6),
                                    Text(
                                      'All $requiredQty vehicle${requiredQty > 1 ? "s" : ""} fulfilled successfully!',
                                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.success),
                                    ),
                                  ],
                                ),
                              ] else if (isCancelled) ...[
                                Builder(builder: (context) {
                                  final cancelRole = (req['cancelledByRole'] ?? '').toString().trim().toUpperCase();
                                  final canceller = cancelRole == 'DRIVER'
                                      ? 'Driver'
                                      : cancelRole == 'VENDOR'
                                          ? 'Vendor'
                                          : cancelRole == 'ADMIN'
                                              ? 'Admin'
                                              : 'System';
                                  final reason = (req['cancellationReason'] ?? '').toString().trim();
                                  return Container(
                                    padding: const EdgeInsets.all(12),
                                    decoration: BoxDecoration(
                                      color: AppColors.error.withValues(alpha: isDark ? 0.16 : 0.08),
                                      borderRadius: BorderRadius.circular(AppRadius.md),
                                      border: Border.all(color: AppColors.error.withValues(alpha: 0.55)),
                                    ),
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          children: [
                                            const Icon(Icons.error_rounded, size: 18, color: AppColors.error),
                                            const SizedBox(width: 8),
                                            Expanded(
                                              child: Text(
                                                'Ride Cancelled by $canceller',
                                                style: const TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: AppColors.error),
                                              ),
                                            ),
                                          ],
                                        ),
                                        if (reason.isNotEmpty) ...[
                                          const SizedBox(height: 4),
                                          Text(
                                            'Reason: $reason',
                                            style: TextStyle(fontSize: 12, color: isDark ? AppColors.textPrimaryDark : AppColors.slate700),
                                          ),
                                        ],
                                        const SizedBox(height: 8),
                                        SizedBox(
                                          width: double.infinity,
                                          child: ElevatedButton.icon(
                                            onPressed: () => context.push(AppRoutes.userCreateRequirementScreen),
                                            icon: const Icon(Icons.replay_rounded, size: 16, color: Colors.white),
                                            label: const Text('Rebook Trip', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 12)),
                                            style: ElevatedButton.styleFrom(
                                              backgroundColor: AppColors.primary,
                                              padding: const EdgeInsets.symmetric(vertical: 8),
                                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.sm)),
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                  );
                                }),
                              ] else if (isExpired) ...[
                                Row(
                                  children: [
                                    const Icon(Icons.timer_off_outlined, size: 16, color: AppColors.slate400),
                                    const SizedBox(width: 6),
                                    const Text(
                                      'Search window expired.',
                                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.slate400),
                                    ),
                                  ],
                                ),
                              ] else if (isPartiallyFulfilled) ...[
                                Row(
                                  children: [
                                    const Icon(Icons.info_outline, size: 16, color: AppColors.warning),
                                    const SizedBox(width: 6),
                                    Text(
                                      'Search ended with $assignedQty of $requiredQty fulfilled.',
                                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.warning),
                                    ),
                                  ],
                                ),
                              ],
                            ],
                          ),
                        ),

                        const SizedBox(height: AppSpacing.md),

                        if (isManualAssignment) ...[
                          Container(
                            width: double.infinity,
                            padding: const EdgeInsets.all(AppSpacing.md),
                            decoration: BoxDecoration(
                              color: AppColors.primary.withValues(alpha: 0.10),
                              borderRadius: BorderRadius.circular(AppRadius.lg),
                              border: Border.all(color: AppColors.primary.withValues(alpha: 0.35)),
                            ),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const Icon(Icons.support_agent_rounded, color: AppColors.primary, size: 22),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        'Operations Team Is Assigning a Driver',
                                        style: AppTypography.h4(
                                          color: AppColors.primary,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),
                                      const SizedBox(height: 3),
                                      Text(
                                        'Our operations team is manually assigning a verified driver to this requirement. Please do not cancel.',
                                        style: TextStyle(
                                          fontSize: 12,
                                          color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                          height: 1.4,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(height: AppSpacing.md),
                        ],

                        // Search & Dispatch Telemetry Card
                        Container(
                          padding: const EdgeInsets.all(AppSpacing.md),
                          decoration: BoxDecoration(
                            color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                            borderRadius: BorderRadius.circular(AppRadius.lg),
                            border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Row(
                                    children: [
                                      const Icon(Icons.insights_rounded, size: 18, color: AppColors.primary),
                                      const SizedBox(width: 6),
                                      Text(
                                        'Search & Dispatch Telemetry',
                                        style: AppTypography.h4(
                                          color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),
                                    ],
                                  ),
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                    decoration: BoxDecoration(
                                      color: (isSearching ? AppColors.primary : (isNoDriver ? AppColors.warning : AppColors.slate500)).withValues(alpha: 0.12),
                                      borderRadius: BorderRadius.circular(AppRadius.xs),
                                      border: Border.all(
                                        color: (isSearching ? AppColors.primary : (isNoDriver ? AppColors.warning : AppColors.slate500)).withValues(alpha: 0.3),
                                      ),
                                    ),
                                    child: Text(
                                      isSearching ? 'SEARCHING' : (isNoDriver ? 'CONCLUDED' : status),
                                      style: TextStyle(
                                        color: isSearching ? AppColors.primary : (isNoDriver ? AppColors.warning : AppColors.slate500),
                                        fontSize: 10,
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 12),
                              Row(
                                children: [
                                  Expanded(
                                    child: _buildTelemetryCell(
                                      title: 'POSTED AT',
                                      value: _formatDateTime(searchStartedAt),
                                      icon: Icons.access_time_rounded,
                                      isDark: isDark,
                                    ),
                                  ),
                                  const SizedBox(width: 12),
                                  Expanded(
                                    child: _buildTelemetryCell(
                                      title: 'ACTIVE DURATION',
                                      value: _formatDuration(searchDurationMinutes),
                                      icon: Icons.timelapse_rounded,
                                      isDark: isDark,
                                    ),
                                  ),
                                ],
                              ),
                              const Divider(height: 20),
                              Row(
                                children: [
                                  Expanded(
                                    child: _buildTelemetryCell(
                                      title: isSearching ? 'SEARCH STATUS' : 'STOPPED AT',
                                      value: isSearching ? 'Active Searching' : _formatDateTime(searchEndedAt),
                                      icon: isSearching ? Icons.radar_rounded : Icons.stop_circle_outlined,
                                      isDark: isDark,
                                      valueColor: isSearching ? AppColors.primary : null,
                                    ),
                                  ),
                                  const SizedBox(width: 12),
                                  Expanded(
                                    child: _buildTelemetryCell(
                                      title: 'DRIVERS CONTACTED',
                                      value: '$driversApproachedCount in Waves',
                                      icon: Icons.group_outlined,
                                      isDark: isDark,
                                      valueColor: AppColors.primary,
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ),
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
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Route Details',
                                style: AppTypography.h4(
                                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              const SizedBox(height: AppSpacing.sm),
                              Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  const Icon(Icons.my_location_rounded, size: 18, color: AppColors.primary),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text('Pickup', style: TextStyle(fontSize: 11, color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight)),
                                        Text(pickup, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                              for (int i = 0; i < LocationAddressUtils.extractIntermediateStops(req).length; i++) ...[
                                const SizedBox(height: 10),
                                Row(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    const Icon(Icons.alt_route_rounded, size: 18, color: AppColors.warning),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Text('Stop ${i + 1}', style: TextStyle(fontSize: 11, color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight)),
                                          Text(
                                            LocationAddressUtils.extractIntermediateStops(req)[i],
                                            style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                              const SizedBox(height: 12),
                              Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  const Icon(Icons.pin_drop_rounded, size: 18, color: AppColors.accentPurple),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          LocationAddressUtils.extractIntermediateStops(req).isNotEmpty ? 'Final Drop' : 'Drop',
                                          style: TextStyle(fontSize: 11, color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight),
                                        ),
                                        Text(drop, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                              const Divider(height: 24),
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Text(
                                    'Rate per Vehicle',
                                    style: TextStyle(color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight),
                                  ),
                                  Text(
                                    '₹ ${budget.toStringAsFixed(0)}',
                                    style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16, color: AppColors.primary),
                                  ),
                                ],
                              ),
                              if (assignedQty == 0 && !isCancelled && !isExpired && !isFulfilled) ...[
                                const SizedBox(height: 8),
                                Align(
                                  alignment: Alignment.centerRight,
                                  child: TextButton.icon(
                                    onPressed: () async {
                                      final updated = await TripAddressEditorSheet.show(
                                        context,
                                        requirement: req,
                                      );
                                      if (updated != null && mounted) {
                                        await _loadRequirement(silent: false);
                                      }
                                    },
                                    icon: const Icon(Icons.edit_location_alt_outlined, size: 16),
                                    label: const Text(
                                      'Update Pickup / Drop',
                                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold),
                                    ),
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),

                        const SizedBox(height: AppSpacing.md),

                        // Assigned Drivers Section (Live Real-time Dispatch)
                        if (assignedDrivers.isNotEmpty) ...[
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                'Assigned Drivers (${assignedDrivers.length})',
                                style: AppTypography.h4(
                                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              Text(
                                '${assignedDrivers.length} / $requiredQty Assigned',
                                style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w600,
                                  color: assignedDrivers.length >= requiredQty ? AppColors.success : AppColors.primary,
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          ListView.builder(
                            shrinkWrap: true,
                            physics: const NeverScrollableScrollPhysics(),
                            itemCount: assignedDrivers.length,
                            itemBuilder: (context, index) {
                              final d = assignedDrivers[index];
                              if (d is! Map) return const SizedBox.shrink();
                              final driverName = d['driverName']?.toString() ?? 'Verified Driver';
                              final driverPhone = d['driverPhone']?.toString() ?? '—';
                              final driverPhoto = d['driverPhoto'] ??
                                  d['driver']?['photoUrl'] ??
                                  d['driverProfile']?['photoUrl'] ??
                                  d['photoUrl'] ??
                                  d['profilePhotoUrl'];
                              final vehiclePlate = d['vehiclePlate']?.toString() ?? '—';
                              final rawStatus = (d['tripStatus']?.toString() ?? 'ASSIGNED');
                              final tripStatus = rawStatus.replaceAll('_', ' ');
                              final tripId = d['tripId']?.toString();
                              final startOtp = d['startOtp']?.toString();

                              final isArrived = rawStatus == 'ARRIVED';
                              final isInProgress = rawStatus == 'IN_PROGRESS';
                              final isCompleted = rawStatus == 'COMPLETED';

                              Color badgeColor = AppColors.primary;
                              if (isArrived) badgeColor = AppColors.warning;
                              if (isInProgress) badgeColor = AppColors.info;
                              if (isCompleted) badgeColor = AppColors.success;

                              return Container(
                                margin: const EdgeInsets.only(bottom: 12),
                                padding: const EdgeInsets.all(AppSpacing.md),
                                decoration: BoxDecoration(
                                  color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                                  borderRadius: BorderRadius.circular(AppRadius.lg),
                                  border: Border.all(
                                    color: isArrived
                                        ? AppColors.warning.withValues(alpha: 0.6)
                                        : isCompleted
                                            ? AppColors.success.withValues(alpha: 0.5)
                                            : (isDark ? AppColors.borderDark : AppColors.borderLight),
                                    width: isArrived ? 1.5 : 1.0,
                                  ),
                                  boxShadow: [
                                    BoxShadow(
                                      color: (isArrived ? AppColors.warning : Colors.black).withValues(alpha: isDark ? 0.2 : 0.06),
                                      blurRadius: 10,
                                      offset: const Offset(0, 3),
                                    ),
                                  ],
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    // Driver header
                                    Row(
                                      children: [
                                        AppProfileAvatar(
                                          radius: 20,
                                          imageUrl: driverPhoto?.toString(),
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
                                                  Text(
                                                    driverName,
                                                    style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14),
                                                  ),
                                                  const SizedBox(width: 4),
                                                  const Icon(Icons.verified, size: 14, color: AppColors.primary),
                                                ],
                                              ),
                                              Row(
                                                children: [
                                                  if (driverPhone != '—')
                                                    InkWell(
                                                      onTap: () {
                                                        final clean = driverPhone.replaceAll(RegExp(r'[^0-9+]'), '');
                                                        if (clean.isNotEmpty) {
                                                          launchUrl(Uri.parse('tel:$clean'));
                                                        }
                                                      },
                                                      child: Row(
                                                        mainAxisSize: MainAxisSize.min,
                                                        children: [
                                                          Text(
                                                            'Phone: $driverPhone',
                                                            style: const TextStyle(
                                                              fontSize: 11,
                                                              color: AppColors.primary,
                                                              fontWeight: FontWeight.w600,
                                                              decoration: TextDecoration.underline,
                                                            ),
                                                          ),
                                                          const SizedBox(width: 3),
                                                          const Icon(Icons.call, size: 11, color: AppColors.primary),
                                                        ],
                                                      ),
                                                    )
                                                  else
                                                    Text(
                                                      'Phone: $driverPhone',
                                                      style: TextStyle(fontSize: 11, color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight),
                                                    ),
                                                  Text(
                                                    ' • Plate: $vehiclePlate',
                                                    style: TextStyle(fontSize: 11, color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight),
                                                  ),
                                                ],
                                              ),
                                            ],
                                          ),
                                        ),
                                        Container(
                                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                          decoration: BoxDecoration(
                                            color: badgeColor.withValues(alpha: 0.15),
                                            borderRadius: BorderRadius.circular(AppRadius.xs),
                                            border: Border.all(color: badgeColor.withValues(alpha: 0.4)),
                                          ),
                                          child: Text(
                                            tripStatus,
                                            style: TextStyle(color: badgeColor, fontSize: 10, fontWeight: FontWeight.bold),
                                          ),
                                        ),
                                      ],
                                    ),

                                    // Driver Arrival Alert Banner
                                    if (isArrived) ...[
                                      const SizedBox(height: 10),
                                      Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                        decoration: BoxDecoration(
                                          color: AppColors.warning.withValues(alpha: 0.15),
                                          borderRadius: BorderRadius.circular(AppRadius.sm),
                                          border: Border.all(color: AppColors.warning.withValues(alpha: 0.3)),
                                        ),
                                        child: Row(
                                          children: [
                                            const Icon(Icons.location_on, size: 16, color: AppColors.warning),
                                            const SizedBox(width: 6),
                                            Expanded(
                                              child: Text(
                                                'Driver has arrived at your pickup spot! Share the Start OTP below.',
                                                style: TextStyle(
                                                  fontSize: 11,
                                                  fontWeight: FontWeight.w600,
                                                  color: isDark ? AppColors.textPrimaryDark : AppColors.slate900,
                                                ),
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                    ],

                                    // Start Ride OTP Box (Shown before completion if OTP exists)
                                    if (!isCompleted && startOtp != null && startOtp.isNotEmpty) ...[
                                      const SizedBox(height: 10),
                                      Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                                        decoration: BoxDecoration(
                                          gradient: LinearGradient(
                                            colors: [
                                              AppColors.primary.withValues(alpha: 0.12),
                                              AppColors.accentPurple.withValues(alpha: 0.08),
                                            ],
                                          ),
                                          borderRadius: BorderRadius.circular(AppRadius.md),
                                          border: Border.all(color: AppColors.primary.withValues(alpha: 0.3)),
                                        ),
                                        child: Row(
                                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                          children: [
                                            Row(
                                              children: [
                                                const Icon(Icons.lock_outline_rounded, size: 18, color: AppColors.primary),
                                                const SizedBox(width: 8),
                                                Column(
                                                  crossAxisAlignment: CrossAxisAlignment.start,
                                                  children: [
                                                    Text(
                                                      'Ride Start OTP',
                                                      style: TextStyle(
                                                        fontSize: 10,
                                                        fontWeight: FontWeight.bold,
                                                        color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                                        letterSpacing: 0.5,
                                                      ),
                                                    ),
                                                    Text(
                                                      'Give to driver at pickup',
                                                      style: TextStyle(
                                                        fontSize: 11,
                                                        color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                                                      ),
                                                    ),
                                                  ],
                                                ),
                                              ],
                                            ),
                                            InkWell(
                                              onTap: () {
                                                Clipboard.setData(ClipboardData(text: startOtp));
                                                ScaffoldMessenger.of(context).showSnackBar(
                                                  const SnackBar(
                                                    content: Text('Start OTP copied to clipboard!'),
                                                    duration: Duration(seconds: 2),
                                                  ),
                                                );
                                              },
                                              borderRadius: BorderRadius.circular(AppRadius.sm),
                                              child: Container(
                                                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                                                decoration: BoxDecoration(
                                                  color: AppColors.primary,
                                                  borderRadius: BorderRadius.circular(AppRadius.sm),
                                                  boxShadow: [
                                                    BoxShadow(
                                                      color: AppColors.primary.withValues(alpha: 0.3),
                                                      blurRadius: 6,
                                                    ),
                                                  ],
                                                ),
                                                child: Row(
                                                  mainAxisSize: MainAxisSize.min,
                                                  children: [
                                                    Text(
                                                      startOtp,
                                                      style: const TextStyle(
                                                        color: Colors.white,
                                                        fontWeight: FontWeight.w900,
                                                        fontSize: 16,
                                                        letterSpacing: 2,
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
                                    ],

                                    const SizedBox(height: 10),

                                    // Action Buttons Row
                                    Row(
                                      children: [
                                        Expanded(
                                          child: OutlinedButton.icon(
                                            onPressed: () {
                                              if (tripId != null && tripId.isNotEmpty) {
                                                context.push('${AppRoutes.userActiveTripScreen}?id=$tripId');
                                              } else {
                                                context.push(AppRoutes.userActiveTripScreen);
                                              }
                                            },
                                            icon: const Icon(Icons.map_outlined, size: 16),
                                            label: Text(
                                              isInProgress ? 'Track Live Ride' : 'Trip Details',
                                              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold),
                                            ),
                                            style: OutlinedButton.styleFrom(
                                              foregroundColor: AppColors.primary,
                                              side: const BorderSide(color: AppColors.primary),
                                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.sm)),
                                              padding: const EdgeInsets.symmetric(vertical: 8),
                                            ),
                                          ),
                                        ),
                                        if (isCompleted && tripId != null) ...[
                                          const SizedBox(width: 8),
                                          Expanded(
                                            child: TripRatingBottomSheet.isTripRatedSync(tripId)
                                                ? Container(
                                                    padding: const EdgeInsets.symmetric(vertical: 8),
                                                    decoration: BoxDecoration(
                                                      color: AppColors.success.withValues(alpha: 0.15),
                                                      borderRadius: BorderRadius.circular(AppRadius.sm),
                                                      border: Border.all(color: AppColors.success.withValues(alpha: 0.3)),
                                                    ),
                                                    alignment: Alignment.center,
                                                    child: const Row(
                                                      mainAxisAlignment: MainAxisAlignment.center,
                                                      children: [
                                                        Icon(Icons.star_rounded, size: 16, color: AppColors.starAmber),
                                                        SizedBox(width: 4),
                                                        Text(
                                                          'Rated',
                                                          style: TextStyle(color: AppColors.success, fontSize: 12, fontWeight: FontWeight.bold),
                                                        ),
                                                      ],
                                                    ),
                                                  )
                                                : ElevatedButton.icon(
                                                    onPressed: () {
                                                      TripRatingBottomSheet.show(
                                                        context: context,
                                                        tripId: tripId,
                                                        targetName: driverName,
                                                        vehicleInfo: vehiclePlate,
                                                        isReviewingDriver: true,
                                                        onReviewSubmitted: () {
                                                          if (mounted) setState(() {});
                                                          _loadRequirement(silent: true);
                                                        },
                                                      );
                                                    },
                                                    icon: const Icon(Icons.star_rounded, size: 16, color: Colors.white),
                                                    label: const Text(
                                                      'Rate Driver',
                                                      style: TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.bold),
                                                    ),
                                                    style: ElevatedButton.styleFrom(
                                                      backgroundColor: AppColors.starAmber,
                                                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.sm)),
                                                      padding: const EdgeInsets.symmetric(vertical: 8),
                                                    ),
                                                  ),
                                          ),
                                        ],
                                      ],
                                    ),
                                  ],
                                ),
                              );
                            },
                          ),
                          const SizedBox(height: AppSpacing.md),
                        ],

                        // Dispatch Waves Section (all waves fired for this requirement)
                        _buildDispatchWavesSection(
                          waveLogs: waveLogs,
                          isDark: isDark,
                        ),
                        if (waveLogs.isNotEmpty) const SizedBox(height: AppSpacing.md),

                        // Approached Drivers Section (All dispatch waves)
                        _buildApproachedDriversSection(
                          offers: offers,
                          isDark: isDark,
                          isSearching: isSearching,
                          isNoDriver: isNoDriver,
                        ),

                        const SizedBox(height: AppSpacing.xl),

                        // Bottom Actions
                        if (isSearching) ...[
                          Row(
                            children: [
                              Expanded(
                                child: OutlinedButton.icon(
                                  onPressed: () => _confirmCancelRequirement(context, rawId),
                                  icon: const Icon(Icons.stop_circle_outlined, size: 18, color: AppColors.error),
                                  label: const Text(
                                    'Cancel Search',
                                    style: TextStyle(color: AppColors.error, fontWeight: FontWeight.bold),
                                  ),
                                  style: OutlinedButton.styleFrom(
                                    side: const BorderSide(color: AppColors.error),
                                    padding: const EdgeInsets.symmetric(vertical: 14),
                                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                                  ),
                                ),
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: ElevatedButton(
                                  onPressed: () => context.go(AppRoutes.userRequirementsScreen),
                                  style: ElevatedButton.styleFrom(
                                    backgroundColor: AppColors.primary,
                                    padding: const EdgeInsets.symmetric(vertical: 14),
                                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                                  ),
                                  child: const Text('All Bookings', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
                                ),
                              ),
                            ],
                          ),
                        ] else if (isNoDriver && !_retrySearchingOverride) ...[
                          Column(
                            children: [
                              Row(
                                children: [
                                  Expanded(
                                    child: OutlinedButton.icon(
                                      onPressed: () => _confirmCancelRequirement(context, rawId),
                                      icon: const Icon(Icons.cancel_outlined, size: 16, color: AppColors.error),
                                      label: const Text('Cancel Req.', style: TextStyle(color: AppColors.error, fontWeight: FontWeight.bold)),
                                      style: OutlinedButton.styleFrom(
                                        side: const BorderSide(color: AppColors.error),
                                        padding: const EdgeInsets.symmetric(vertical: 14),
                                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 12),
                                  Expanded(
                                    flex: 2,
                                    child: ElevatedButton.icon(
                                      onPressed: () => _handleRetryDispatch(context, rawId),
                                      icon: const Icon(Icons.bolt_rounded, size: 18, color: Colors.white),
                                      label: const Text('Retry Dispatch Waves', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
                                      style: ElevatedButton.styleFrom(
                                        backgroundColor: AppColors.primary,
                                        padding: const EdgeInsets.symmetric(vertical: 14),
                                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 12),
                              SizedBox(
                                width: double.infinity,
                                child: OutlinedButton(
                                  onPressed: () => context.go(AppRoutes.userRequirementsScreen),
                                  style: OutlinedButton.styleFrom(
                                    padding: const EdgeInsets.symmetric(vertical: 14),
                                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                                  ),
                                  child: Text(
                                    'Back to All Requirements',
                                    style: TextStyle(
                                      fontWeight: FontWeight.bold,
                                      color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                    ),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ] else ...[
                          AppPrimaryButton(
                            text: 'Back to All Requirements',
                            onPressed: () => context.go(AppRoutes.userRequirementsScreen),
                          ),
                        ],
                      ],
                    ),
                  ),
      ),
    );
  }
}

class DispatchWaveHistorySection extends StatelessWidget {
  final List<Map<String, dynamic>> waveLogs;
  final bool isDark;

  const DispatchWaveHistorySection({
    super.key,
    required this.waveLogs,
    required this.isDark,
  });

  String _formatWaveTime(DateTime dt) {
    final local = dt.toLocal();
    final hh = local.hour.toString().padLeft(2, '0');
    final mm = local.minute.toString().padLeft(2, '0');
    return '$hh:$mm';
  }

  @override
  Widget build(BuildContext context) {
    if (waveLogs.isEmpty) return const SizedBox.shrink();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            const Icon(Icons.waves_rounded, size: 18, color: AppColors.primary),
            const SizedBox(width: 6),
            Text(
              'Dispatch Waves (${waveLogs.length})',
              style: AppTypography.h4(
                color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                fontWeight: FontWeight.bold,
              ),
            ),
          ],
        ),
        const SizedBox(height: 8),
        ...waveLogs.map((wave) {
          final attemptNumber = _parseDispatchNumber(wave['attemptNumber'], 1).toInt();
          final waveNumber = _parseDispatchNumber(wave['waveNumber'], 0).toInt();
          final radiusKm = _parseDispatchNumber(wave['radiusKm'], 0);
          final candidates = _parseDispatchNumber(wave['candidatesFound'], 0).toInt();
          final offersSent = _parseDispatchNumber(wave['offersSent'], 0).toInt();
          final outcome = wave['outcome']?.toString() ?? 'DISPATCHED';
          final dispatchedAt = DateTime.tryParse(wave['dispatchedAt']?.toString() ?? '');

          final (outcomeLabel, outcomeColor) = switch (outcome) {
            'OFFERS_SENT' => ('Offers Sent', AppColors.primary),
            'NO_SUPPLY' => ('No Drivers in Range', AppColors.warning),
            'NO_OFFERS' => ('No Offers Created', AppColors.warning),
            'EXPIRED' => ('Expired', AppColors.slate400),
            'ACCEPTED' => ('Driver Accepted', AppColors.success),
            _ => (outcome, AppColors.slate400),
          };

          return Container(
            margin: const EdgeInsets.only(bottom: 8),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            decoration: BoxDecoration(
              color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
              borderRadius: BorderRadius.circular(AppRadius.md),
              border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
            ),
            child: Row(
              children: [
                Container(
                  width: 34,
                  height: 34,
                  decoration: BoxDecoration(
                    color: AppColors.primary.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(AppRadius.sm),
                  ),
                  alignment: Alignment.center,
                  child: Text(
                    'W$waveNumber',
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.bold,
                      color: AppColors.primary,
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Attempt $attemptNumber • Wave $waveNumber • ${radiusKm.toStringAsFixed(0)} km radius',
                        style: TextStyle(
                          fontWeight: FontWeight.w600,
                          fontSize: 13,
                          color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        '$candidates candidates found • $offersSent offer${offersSent == 1 ? '' : 's'} sent'
                        '${dispatchedAt != null ? ' • ${_formatWaveTime(dispatchedAt)}' : ''}',
                        style: TextStyle(
                          fontSize: 11,
                          color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                        ),
                      ),
                    ],
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(
                    color: outcomeColor.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(AppRadius.sm),
                  ),
                  child: Text(
                    outcomeLabel,
                    style: TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.bold,
                      color: outcomeColor,
                    ),
                  ),
                ),
              ],
            ),
          );
        }),
      ],
    );
  }
}

num _parseDispatchNumber(Object? value, num fallback) {
  if (value is num) return value;
  return num.tryParse(value?.toString() ?? '') ?? fallback;
}

