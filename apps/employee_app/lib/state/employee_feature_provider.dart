import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'employee_auth_provider.dart';
import 'employee_data_provider.dart';

class EmployeeAddress {
  final String houseNumber;
  final String building;
  final String locality;
  final String landmark;
  final String city;
  final String state;
  final String pinCode;
  final String additionalDetails;

  /// Pre-composed address text supplied by the backend (e.g. the employee's
  /// registered pickup address). When present it is used verbatim for display
  /// because the backend stores a single address string, not structured parts.
  final String? addressText;

  const EmployeeAddress({
    this.houseNumber = '',
    this.building = '',
    this.locality = '',
    this.landmark = '',
    this.city = '',
    this.state = '',
    this.pinCode = '',
    this.additionalDetails = '',
    this.addressText,
  });

  /// Builds a display address from the backend's single address string.
  factory EmployeeAddress.fromBackendAddress(
    String addressText, {
    String? landmark,
  }) =>
      EmployeeAddress(
        addressText: addressText.trim(),
        landmark: landmark?.trim() ?? '',
      );

  factory EmployeeAddress.initial() => const EmployeeAddress();

  String get fullAddress {
    final backend = addressText?.trim() ?? '';
    if (backend.isNotEmpty) return backend;
    return [
      houseNumber,
      building,
      locality,
      landmark,
      city,
      state,
      pinCode,
      additionalDetails,
    ].where((value) => value.trim().isNotEmpty).join(', ');
  }

  Map<String, dynamic> toJson() => {
        'houseNumber': houseNumber,
        'building': building,
        'locality': locality,
        'landmark': landmark,
        'city': city,
        'state': state,
        'pinCode': pinCode,
        'additionalDetails': additionalDetails,
        'addressText': addressText,
      };

  factory EmployeeAddress.fromJson(Map<String, dynamic>? json) =>
      EmployeeAddress(
        houseNumber: json?['houseNumber']?.toString() ?? '',
        building: json?['building']?.toString() ?? '',
        locality: json?['locality']?.toString() ?? '',
        landmark: json?['landmark']?.toString() ?? '',
        city: json?['city']?.toString() ?? '',
        state: json?['state']?.toString() ?? '',
        pinCode: json?['pinCode']?.toString() ?? '',
        additionalDetails: json?['additionalDetails']?.toString() ?? '',
        addressText: json?['addressText']?.toString(),
      );

  EmployeeAddress copyWith({
    String? houseNumber,
    String? building,
    String? locality,
    String? landmark,
    String? city,
    String? state,
    String? pinCode,
    String? additionalDetails,
    String? addressText,
  }) =>
      EmployeeAddress(
        houseNumber: houseNumber ?? this.houseNumber,
        building: building ?? this.building,
        locality: locality ?? this.locality,
        landmark: landmark ?? this.landmark,
        city: city ?? this.city,
        state: state ?? this.state,
        pinCode: pinCode ?? this.pinCode,
        additionalDetails: additionalDetails ?? this.additionalDetails,
        addressText: addressText ?? this.addressText,
      );
}

class PickupPointOption {
  final String id;
  final String name;
  final String description;
  final String landmark;
  final String distance;
  final double x;
  final double y;

  /// Real coordinates from `GET /corporate/me/locations`. Null when the
  /// backend record has no usable position — such points cannot be shown
  /// on the map.
  final double? latitude;
  final double? longitude;

  const PickupPointOption({
    required this.id,
    required this.name,
    required this.description,
    required this.landmark,
    required this.distance,
    required this.x,
    required this.y,
    this.latitude,
    this.longitude,
  });

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'description': description,
        'landmark': landmark,
        'distance': distance,
        'x': x,
        'y': y,
        if (latitude != null) 'latitude': latitude,
        if (longitude != null) 'longitude': longitude,
      };

  factory PickupPointOption.fromJson(Map<String, dynamic> json) =>
      PickupPointOption(
        id: json['id']?.toString() ?? '',
        name: json['name']?.toString() ?? '',
        description: json['description']?.toString() ?? '',
        landmark: json['landmark']?.toString() ?? '',
        distance: json['distance']?.toString() ?? '',
        x: (json['x'] is num) ? (json['x'] as num).toDouble() : 0.5,
        y: (json['y'] is num) ? (json['y'] as num).toDouble() : 0.5,
        latitude:
            (json['latitude'] is num) ? (json['latitude'] as num).toDouble() : null,
        longitude: (json['longitude'] is num)
            ? (json['longitude'] as num).toDouble()
            : null,
      );
}

class EmployeeFeatureProvider extends ChangeNotifier {
  static const _pickupKey = 'employee_feature_pickup_v1';
  static const _notificationKey = 'employee_feature_notifications_v1';

  final SharedPreferences? _preferences;
  final EmployeeDataProvider? _dataProvider;
  final EmployeeAuthProvider? _authProvider;
  bool _loading = true;
  bool _wasAuthenticated = false;
  bool _disposed = false;
  bool _pickupLoadFailed = false;
  bool _syncQueued = false;
  bool _syncQueuedForce = false;
  Future<void>? _syncInFlight;

  int noShowCount = 0;
  int noShowLimit = 3;
  String? noShowMonthKey;
  bool noShowBlocked = false;
  List<Map<String, dynamic>> noShowHistory = const [];
  String? reactivationStatus;
  String? reactivationReason;
  String? reactivationRemarks;
  String? reactivationDecisionDate;

  /// Empty until the backend profile confirms a registered pickup address —
  /// never seeded with placeholder data.
  EmployeeAddress registeredAddress = const EmployeeAddress();
  List<Map<String, dynamic>> addressRequests = const [];
  List<Map<String, dynamic>> _managerAddressRequests = const [];

  String? confirmedPickupPointId;
  String? selectedPickupPointId;
  List<PickupPointOption> nearbyPickupPoints = const [];
  List<Map<String, dynamic>> featureNotifications = const [];

  bool get isLoading => _loading;

  /// True when the latest no-show sync attempt failed and no backend payload
  /// is available. Screens should offer a retry instead of showing defaults.
  bool get noShowSyncFailed =>
      _dataProvider != null &&
      _dataProvider.noShowStatus == null &&
      _dataProvider.noShowStatusError != null;

  /// True when the latest address-request sync attempt failed.
  bool get addressRequestsSyncFailed =>
      _dataProvider != null && _dataProvider.addressRequestsError != null;

  /// True when pickup locations could not be loaded from the backend.
  bool get pickupSyncFailed => _pickupLoadFailed;

  /// Backend-authoritative block state (monthly no-show limit reached and
  /// no approved reactivation baseline covers it).
  bool get transportationBlocked => noShowBlocked;

  EmployeeFeatureProvider({
    SharedPreferences? preferences,
    EmployeeDataProvider? dataProvider,
    EmployeeAuthProvider? authProvider,
  })  : _preferences = preferences,
        _dataProvider = dataProvider,
        _authProvider = authProvider {
    _dataProvider?.addListener(_onDataProviderChanged);
    _authProvider?.addListener(_onAuthChanged);
    // Resolve the auth edge first so an already-authenticated session queues
    // exactly one forced sync that `_initialize` then joins.
    _onAuthChanged();
    _initialize();
  }

  /// Clears employee-specific cached state on logout / session expiry so it
  /// cannot leak into a different account on the same device. Device-level
  /// preferences (theme, language) are untouched.
  Future<void> clearUserData() async {
    confirmedPickupPointId = null;
    selectedPickupPointId = null;
    nearbyPickupPoints = const [];
    featureNotifications = const [];
    registeredAddress = const EmployeeAddress();
    addressRequests = const [];
    _managerAddressRequests = const [];
    noShowCount = 0;
    noShowLimit = 3;
    noShowMonthKey = null;
    noShowBlocked = false;
    noShowHistory = const [];
    reactivationStatus = null;
    reactivationReason = null;
    reactivationRemarks = null;
    reactivationDecisionDate = null;
    _pickupLoadFailed = false;
    // The next authenticated session must re-sync before screens render
    // backend-managed values.
    _loading = true;
    try {
      final prefs = _preferences ?? await SharedPreferences.getInstance();
      await prefs.remove(_pickupKey);
      await prefs.remove(_notificationKey);
    } catch (_) {}
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _dataProvider?.removeListener(_onDataProviderChanged);
    _authProvider?.removeListener(_onAuthChanged);
    super.dispose();
  }

  /// Reacts to authentication edges: a fresh login/session-restore triggers a
  /// full backend sync; logout clears employee-scoped state (mirroring the
  /// `onSessionCleared` wiring in `main.dart`, kept here so the provider is
  /// self-contained when used without it).
  void _onAuthChanged() {
    if (_disposed) return;
    final authenticated = _authProvider?.isAuthenticated ?? false;
    if (authenticated == _wasAuthenticated) return;
    _wasAuthenticated = authenticated;
    if (authenticated) {
      unawaited(_syncForSession(force: true));
    } else {
      unawaited(clearUserData());
    }
  }

  void _onDataProviderChanged() {
    _syncBackendState();
    notifyListeners();
  }

  /// Mirrors backend state (registered address + address-change requests)
  /// into the local fields consumed by the profile screens.
  void _syncBackendState() {
    final data = _dataProvider;
    if (data == null) return;

    final profile = data.profile;
    final location = profile?['defaultPickupLocation'];
    if (location is Map) {
      final addressText = location['addressText']?.toString().trim() ?? '';
      if (addressText.isNotEmpty) {
        registeredAddress = EmployeeAddress.fromBackendAddress(
          addressText,
          landmark: location['landmark']?.toString(),
        );
      }
    }

    _rebuildAddressRequests();

    _syncNoShowState(data.noShowStatus);
  }

  void _rebuildAddressRequests() {
    final selfService = (_dataProvider?.addressRequests ?? const [])
        .map(_mapBackendAddressRequest)
        .toList(growable: false);
    if (_managerAddressRequests.isEmpty) {
      addressRequests = selfService;
      return;
    }
    if (selfService.isEmpty) {
      addressRequests =
          List<Map<String, dynamic>>.unmodifiable(_managerAddressRequests);
      return;
    }
    final seenIds = <String>{};
    final merged = <Map<String, dynamic>>[];
    for (final item in [..._managerAddressRequests, ...selfService]) {
      final id = item['id']?.toString().trim() ?? '';
      if (id.isNotEmpty && !seenIds.add(id)) continue;
      merged.add(item);
    }
    addressRequests = List<Map<String, dynamic>>.unmodifiable(merged);
  }

  /// Mirrors `GET /corporate/me/no-shows` into the local fields consumed by
  /// the no-show screens. The displayed count always reflects the real
  /// monthly total — approval restores eligibility without resetting it.
  void _syncNoShowState(Map<String, dynamic>? status) {
    if (status == null) return;

    noShowMonthKey = status['monthKey']?.toString();
    noShowCount = (status['monthlyCount'] as num?)?.toInt() ?? 0;
    noShowLimit = (status['limit'] as num?)?.toInt() ?? 3;
    noShowBlocked = status['blocked'] == true;

    final history = status['history'];
    if (history is List) {
      // Backend returns newest-first; store chronologically so card numbers
      // match the order in which the no-shows occurred.
      final items = history.whereType<Map>().toList().reversed.toList();
      noShowHistory = items.asMap().entries.map((entry) {
        final item = Map<String, dynamic>.from(entry.value);
        final direction = item['direction']?.toString().toUpperCase() ?? '';
        final stopType = item['tripType']?.toString().toUpperCase() ?? '';
        final isLogout = direction == 'LOGOUT' || stopType == 'DROPOFF';
        return {
          'number': entry.key + 1,
          'date': item['date']?.toString() ?? '',
          'time': item['time']?.toString() ?? '',
          'tripType': isLogout ? 'Evening Logout' : 'Morning Pickup',
          'tripReference': item['routeId']?.toString() ?? '',
          'reason': item['reason']?.toString() ?? '',
          'status': 'NO_SHOW',
        };
      }).toList(growable: false);
    } else {
      noShowHistory = const [];
    }

    final reactivation = status['reactivation'];
    if (reactivation is Map) {
      final request = Map<String, dynamic>.from(reactivation);
      reactivationStatus = request['status']?.toString().toUpperCase();
      reactivationReason = request['reason']?.toString();
      reactivationRemarks = request['decisionRemarks']?.toString();
      reactivationDecisionDate = _shortDate(request['decidedAt']);
    } else {
      reactivationStatus = null;
      reactivationReason = null;
      reactivationRemarks = null;
      reactivationDecisionDate = null;
    }
  }

  static String _shortDate(Object? value) {
    final raw = value?.toString() ?? '';
    return raw.length >= 10 ? raw.substring(0, 10) : raw;
  }

  static Map<String, dynamic> _mapBackendAddressRequest(
    Map<String, dynamic> request,
  ) =>
      {
        'id': request['id']?.toString() ?? '',
        'status': request['status']?.toString().toUpperCase() ?? 'PENDING',
        'requestDate': _shortDate(request['createdAt']),
        'decisionDate': _shortDate(request['decidedAt']),
        'previousAddress': request['previousAddress']?.toString() ?? '',
        'proposedAddress': request['proposedAddress']?.toString() ?? '',
        'reason': request['reason']?.toString() ?? '',
        'remarks': request['rejectionReason']?.toString() ?? '',
        'rejectionReason': request['rejectionReason']?.toString() ?? '',
      };

  Future<void> _initialize() async {
    final prefs = _preferences ?? await SharedPreferences.getInstance();

    final pickupJson = prefs.getString(_pickupKey);
    if (pickupJson != null) {
      final data = jsonDecode(pickupJson) as Map<String, dynamic>;
      confirmedPickupPointId = data['confirmedId']?.toString();
      selectedPickupPointId =
          data['selectedId']?.toString() ?? confirmedPickupPointId;
    }

    final notificationJson = prefs.getString(_notificationKey);
    if (notificationJson != null) {
      featureNotifications = (jsonDecode(notificationJson) as List)
          .whereType<Map>()
          .map((item) => Map<String, dynamic>.from(item))
          .toList();
    }

    final auth = _authProvider;
    if (auth != null && !auth.isAuthenticated) {
      // Backend calls would be rejected before the session is established.
      // `_onAuthChanged` runs the sync when authentication completes.
      return;
    }

    await _syncForSession();
  }

  /// Forces a fresh backend sync for the address, no-show and pickup domains.
  /// Used by pull-to-refresh and retry actions after a failed sync.
  Future<void> refreshBackendState() => _syncForSession(force: true);

  /// Runs the backend sync exactly once at a time. Calls made while a sync
  /// is in flight queue a single follow-up pass (with [force] honored) so a
  /// login or refresh that arrives mid-sync still fetches current state.
  Future<void> _syncForSession({bool force = false}) {
    final running = _syncInFlight;
    if (running != null) {
      _syncQueued = true;
      _syncQueuedForce = _syncQueuedForce || force;
      return running;
    }

    _loading = true;
    if (!_disposed) notifyListeners();

    late final Future<void> future;
    future = _runSync(force).whenComplete(() {
      _syncInFlight = null;
      _loading = false;
      if (!_disposed) notifyListeners();
    });
    _syncInFlight = future;
    return future;
  }

  Future<void> _runSync(bool force) async {
    var effectiveForce = force;
    do {
      _syncQueued = false;
      final runForce = effectiveForce || _syncQueuedForce;
      _syncQueuedForce = false;
      effectiveForce = false;

      await Future.wait([
        _loadPickupPoints(force: runForce),
        if (_dataProvider != null) ...[
          _dataProvider.loadAddressRequests(force: runForce),
          _dataProvider.loadNoShowStatus(force: runForce),
        ],
      ]);
      if (_disposed) return;
      _syncBackendState();
    } while (_syncQueued);
  }

  Future<void> _savePickup(SharedPreferences prefs) async {
    await prefs.setString(
      _pickupKey,
      jsonEncode({
        'confirmedId': confirmedPickupPointId,
        'selectedId': selectedPickupPointId,
      }),
    );
  }

  Future<void> _saveNotifications(SharedPreferences prefs) async {
    await prefs.setString(_notificationKey, jsonEncode(featureNotifications));
  }

  void setLoading(bool value) {
    _loading = value;
    notifyListeners();
  }

  void updateManagerRequestSummary(Map<String, dynamic> summary) {
    if (_dataProvider?.noShowStatus == null) {
      noShowCount =
          (summary['consecutiveNoShowCount'] as num?)?.toInt() ?? noShowCount;
      noShowHistory = (summary['noShowHistory'] as List?)
              ?.whereType<Map>()
              .map((item) => Map<String, dynamic>.from(item))
              .toList() ??
          noShowHistory;
      final idRequest = summary['idUnblockRequest'];
      reactivationStatus = idRequest is Map
          ? idRequest['status']?.toString().toUpperCase()
          : null;
      noShowBlocked = (summary['accessBlocked'] as bool?) ??
          (noShowCount >= noShowLimit && reactivationStatus != 'APPROVED');
    }
    if (summary['addressRequests'] is List) {
      _managerAddressRequests = (summary['addressRequests'] as List)
          .whereType<Map>()
          .map((item) => Map<String, dynamic>.from(item))
          .toList(growable: false);
    }
    _rebuildAddressRequests();
    final address = summary['registeredAddress']?.toString().trim() ?? '';
    if (address.isNotEmpty || _dataProvider?.profile == null) {
      registeredAddress = address.isEmpty
          ? const EmployeeAddress()
          : EmployeeAddress(addressText: address, building: address);
    }
    notifyListeners();
  }

  void syncNoShowSnapshotFromServer({
    required int count,
    required List<Map<String, dynamic>> history,
    bool? blocked,
    int? limit,
    Map<String, dynamic>? reactivation,
  }) {
    noShowCount = count;
    if (limit != null) noShowLimit = limit;
    noShowHistory = List<Map<String, dynamic>>.unmodifiable(history);
    if (reactivation != null) {
      reactivationStatus = reactivation['status']?.toString().toUpperCase();
      reactivationReason =
          (reactivation['reason'] ?? reactivation['explanation'])?.toString();
      reactivationRemarks =
          (reactivation['decisionRemarks'] ?? reactivation['managerNotes'])
              ?.toString();
      reactivationDecisionDate =
          _shortDate(reactivation['decidedAt'] ?? reactivation['reviewedAt']);
    }
    noShowBlocked =
        blocked ?? (count >= noShowLimit && reactivationStatus != 'APPROVED');
    notifyListeners();
  }

  Future<void> _loadPickupPoints({bool force = false}) async {
    if (_dataProvider == null) {
      nearbyPickupPoints = const [];
      return;
    }

    _pickupLoadFailed = false;
    try {
      final locationsData = await _dataProvider.loadLocations(force: force);
      if (locationsData == null) {
        nearbyPickupPoints = const [];
        _pickupLoadFailed = true;
        return;
      }

      final locations = locationsData['locations'] as List?;
      if (locations == null || locations.isEmpty) {
        nearbyPickupPoints = const [];
        return;
      }

      final defaultAddress = locationsData['defaultPickupLocation'] as Map?;
      final defaultLat = defaultAddress?['latitude'] as num?;
      final defaultLng = defaultAddress?['longitude'] as num?;

      nearbyPickupPoints = locations.whereType<Map>().map((loc) {
        final lat = loc['latitude'] as num?;
        final lng = loc['longitude'] as num?;
        double x = 0.5;
        double y = 0.5;
        String distance = 'Unknown';

        if (defaultLat != null &&
            defaultLng != null &&
            lat != null &&
            lng != null) {
          final distanceMeters = _haversine(
            defaultLat.toDouble(),
            defaultLng.toDouble(),
            lat.toDouble(),
            lng.toDouble(),
          );
          distance = distanceMeters < 1000
              ? '${distanceMeters.round()} m'
              : '${(distanceMeters / 1000).toStringAsFixed(1)} km';

          x = 0.2 + ((lng.toDouble() + 77.5) / 5).clamp(0.0, 0.8);
          y = 0.2 + ((lat.toDouble() - 12.9) / 2).clamp(0.0, 0.8);
        }

        return PickupPointOption(
          id: loc['id']?.toString() ?? '',
          name: loc['addressText']?.toString() ?? 'Unnamed Location',
          description: loc['isDefault'] == true
              ? 'Default pickup location'
              : 'Alternate pickup location',
          landmark: loc['landmark']?.toString() ?? '',
          distance: distance,
          x: x,
          y: y,
          latitude: lat?.toDouble(),
          longitude: lng?.toDouble(),
        );
      }).toList();

      final validIds = nearbyPickupPoints.map((p) => p.id).toSet();
      if (confirmedPickupPointId != null &&
          !validIds.contains(confirmedPickupPointId)) {
        confirmedPickupPointId = null;
      }
      if (selectedPickupPointId != null &&
          !validIds.contains(selectedPickupPointId)) {
        selectedPickupPointId = confirmedPickupPointId;
      }
    } catch (e) {
      debugPrint('[EmployeeFeatureProvider] Failed to load pickup points: $e');
      nearbyPickupPoints = const [];
      _pickupLoadFailed = true;
    }
  }

  double _haversine(double lat1, double lon1, double lat2, double lon2) {
    const R = 6371e3;
    final dLat = _toRad(lat2 - lat1);
    final dLon = _toRad(lon2 - lon1);
    final a = (sin(dLat / 2) * sin(dLat / 2)) +
        (cos(_toRad(lat1)) * cos(_toRad(lat2)) * sin(dLon / 2) * sin(dLon / 2));
    final c = 2 * atan2(sqrt(a), sqrt(1 - a));
    return R * c;
  }

  double _toRad(double deg) => deg * (pi / 180);

  /// Submits a manager reactivation request to the backend. Only allowed
  /// while transportation access is blocked and no request is already
  /// pending for the current month. The backend decision (approve/reject)
  /// arrives through [EmployeeDataProvider.loadNoShowStatus].
  Future<void> submitReactivation(String reason) async {
    final data = _dataProvider;
    if (data == null) {
      throw StateError('Employee data provider is not available');
    }
    if (!noShowBlocked || reactivationStatus == 'PENDING') return;
    await data.submitNoShowReactivation(reason: reason);
    _addNotification(
      'Reactivation Request Submitted',
      'Your request is awaiting manager approval.',
    );
  }

  /// Submits an address-change request to the backend. The request stays
  /// PENDING until a manager approves or rejects it; the registered address
  /// is only updated by the backend after approval.
  Future<void> submitAddressRequest({
    required EmployeeAddress proposedAddress,
    required String reason,
  }) async {
    final data = _dataProvider;
    if (data == null) {
      throw StateError('Employee data provider is not available');
    }
    if (addressRequests.any((request) =>
        request['status']?.toString().toUpperCase() == 'PENDING')) {
      return;
    }

    final details = proposedAddress.additionalDetails.trim();
    final composed = proposedAddress.fullAddress;
    final addressText = details.isEmpty ? composed : '$composed, $details';
    final landmark = proposedAddress.landmark.trim();

    await data.submitAddressRequest(
      addressText: addressText,
      landmark: landmark.isEmpty ? null : landmark,
      reason: reason.trim(),
    );

    _addNotification(
      'Address Request Submitted',
      'Your address update request is awaiting manager approval.',
    );
  }

  void selectPickupPoint(String id) {
    selectedPickupPointId = id;
    notifyListeners();
  }

  Future<void> confirmPickupPoint() async {
    if (selectedPickupPointId == null) return;
    final wasConfirmed = confirmedPickupPointId != null;
    confirmedPickupPointId = selectedPickupPointId;
    await _savePickup(_preferences ?? await SharedPreferences.getInstance());
    _addNotification(
      wasConfirmed ? 'Pickup Point Updated' : 'Pickup Point Confirmed',
      wasConfirmed
          ? 'Your pickup point has been updated successfully.'
          : 'Your pickup point selection has been saved successfully.',
    );
  }

  PickupPointOption? get confirmedPickupPoint {
    if (confirmedPickupPointId == null) return null;
    for (final point in nearbyPickupPoints) {
      if (point.id == confirmedPickupPointId) return point;
    }
    return null;
  }

  PickupPointOption? get selectedPickupPoint {
    if (selectedPickupPointId == null) return null;
    for (final point in nearbyPickupPoints) {
      if (point.id == selectedPickupPointId) return point;
    }
    return null;
  }

  void _addNotification(String title, String message) {
    featureNotifications = [
      {
        'id': 'local-${DateTime.now().millisecondsSinceEpoch}',
        'title': title,
        'message': message,
        'timestamp': DateTime.now().toIso8601String(),
        'type': 'FEATURE_UPDATE',
        'read': false,
        'frontendSimulation': true,
      },
      ...featureNotifications,
    ];
    if (_preferences != null) {
      _saveNotifications(_preferences);
    } else {
      SharedPreferences.getInstance().then(_saveNotifications);
    }
    notifyListeners();
  }
}
