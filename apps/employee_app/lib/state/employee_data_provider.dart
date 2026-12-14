import 'dart:async';
import 'dart:collection';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../repositories/http_employee_rider_repository.dart';

/// Shared live data store backed by [HttpEmployeeRiderRepository].
///
/// Caches the authenticated commuter's profile, next trip, live tracking,
/// schedule, trip history, support tickets, notifications, and route details
/// with in-flight request deduplication, short per-resource TTL caching,
/// LRU-capped route detail cache, and batched notifications for multi-fetch
/// refreshes.
class EmployeeDataProvider extends ChangeNotifier {
  static const Duration _profileTtl = Duration(minutes: 5);
  static const Duration _nextTripTtl = Duration(seconds: 30);
  static const Duration _trackingTtl = Duration(seconds: 10);
  static const Duration _scheduleTtl = Duration(seconds: 60);
  static const Duration _tripsHistoryTtl = Duration(minutes: 2);
  static const Duration _noShowsTtl = Duration(minutes: 2);
  static const Duration _ticketsTtl = Duration(seconds: 30);
  static const Duration _notificationsTtl = Duration(seconds: 30);
  static const Duration _addressRequestsTtl = Duration(seconds: 30);
  static const Duration _emergencyContactsTtl = Duration(seconds: 30);
  static const Duration _safetyContactsTtl = Duration(seconds: 60);
  static const Duration _noShowStatusTtl = Duration(seconds: 30);
  static const Duration _routeDetailsTtl = Duration(minutes: 5);
  static const int maxRouteDetailsCacheEntries = 20;

  /// SharedPreferences key caching the last-known organization safety contacts
  /// so safety screens can still show helplines while offline.
  static const String safetyContactsCacheKey = 'employee_safety_contacts_v1';

  final HttpEmployeeRiderRepository _repository;
  final DateTime Function() _now;
  final SharedPreferences? _preferences;

  EmployeeDataProvider({
    required HttpEmployeeRiderRepository repository,
    DateTime Function()? clock,
    SharedPreferences? preferences,
  })  : _repository = repository,
        _now = clock ?? DateTime.now,
        _preferences = preferences {
    _hydrateSafetyContactsCache();
  }

  HttpEmployeeRiderRepository get repository => _repository;

  Map<String, dynamic>? _profile;
  Map<String, dynamic>? _nextTrip;
  Map<String, dynamic>? _activeTracking;
  Map<String, dynamic>? _scheduleResponse;
  Map<String, dynamic>? _locations;
  List<Map<String, dynamic>> _scheduleItems = const [];
  List<Map<String, dynamic>> _tripsHistory = const [];
  Map<String, dynamic>? _noShows;
  List<Map<String, dynamic>> _tickets = const [];
  List<Map<String, dynamic>> _notifications = const [];
  List<Map<String, dynamic>> _addressRequests = const [];
  List<Map<String, dynamic>> _emergencyContacts = const [];
  List<Map<String, dynamic>> _safetyContacts = const [];
  Map<String, dynamic>? _noShowStatus;
  int _unreadCount = 0;
  final LinkedHashMap<String, Map<String, dynamic>> _routeDetailsCache =
      LinkedHashMap();
  final Set<String> _readNotificationIds = {};

  final Map<String, Future<dynamic>> _inFlight = {};
  final Map<String, DateTime> _fetchedAt = {};
  int _generation = 0;
  int _notifyBatchDepth = 0;
  bool _pendingNotify = false;
  bool _disposed = false;

  bool _loadingProfile = false;
  bool _loadingNextTrip = false;
  bool _loadingTracking = false;
  bool _loadingSchedule = false;
  bool _loadingTripsHistory = false;
  bool _loadingNoShows = false;
  bool _loadingTickets = false;
  bool _loadingNotifications = false;
  bool _loadingAddressRequests = false;
  bool _loadingEmergencyContacts = false;
  bool _loadingSafetyContacts = false;
  bool _loadingNoShowStatus = false;

  String? _profileError;
  String? _nextTripError;
  String? _trackingError;
  String? _scheduleError;
  String? _tripsHistoryError;
  String? _noShowsError;
  String? _ticketsError;
  String? _notificationsError;
  String? _addressRequestsError;
  String? _emergencyContactsError;
  String? _safetyContactsError;
  String? _noShowStatusError;

  // ─── Getters ──────────────────────────────────────────────────────────

  Map<String, dynamic>? get profile => _profile;
  Map<String, dynamic>? get nextTrip => _nextTrip;
  Map<String, dynamic>? get activeTracking => _activeTracking;
  Map<String, dynamic>? get scheduleResponse => _scheduleResponse;

  List<Map<String, dynamic>> get scheduleItems => _scheduleItems;

  List<Map<String, dynamic>> get tripsHistory => _tripsHistory;
  Map<String, dynamic>? get noShows => _noShows;
  int? get noShowCount => (_noShows?['count'] as num?)?.toInt();
  Map<String, dynamic>? get noShowReactivationRequest {
    final request = _noShows?['reactivationRequest'];
    return request is Map ? Map<String, dynamic>.from(request) : null;
  }

  List<Map<String, dynamic>> get noShowReactivationRequests {
    final requests = _noShows?['reactivationRequests'];
    if (requests is List) {
      return requests
          .whereType<Map>()
          .map((item) => Map<String, dynamic>.from(item))
          .toList(growable: false);
    }
    final latestRequest = noShowReactivationRequest;
    return latestRequest == null ? const [] : [latestRequest];
  }

  List<Map<String, dynamic>> get noShowHistory {
    final history = _noShows?['history'];
    if (history is! List) return const [];
    return history
        .whereType<Map>()
        .map((item) => Map<String, dynamic>.from(item))
        .toList(growable: false);
  }

  List<Map<String, dynamic>> get tickets => _tickets;
  bool get hasActiveSupportTicket => _tickets.any(isActiveSupportTicket);
  List<Map<String, dynamic>> get notifications => _notifications;
  List<Map<String, dynamic>> get addressRequests => _addressRequests;
  List<Map<String, dynamic>> get emergencyContacts => _emergencyContacts;

  /// Organization safety contacts. Falls back to the last-known cached list
  /// when the backend is unreachable.
  List<Map<String, dynamic>> get safetyContacts => _safetyContacts;

  /// Monthly no-show status payload from `GET /corporate/me/no-shows`
  /// (`monthKey`, `monthlyCount`, `limit`, `blocked`, `history`,
  /// `reactivation`). Null until first successful load.
  Map<String, dynamic>? get noShowStatus => _noShowStatus;

  bool get loadingProfile => _loadingProfile;
  bool get loadingNextTrip => _loadingNextTrip;
  bool get loadingTracking => _loadingTracking;
  bool get loadingSchedule => _loadingSchedule;
  bool get loadingTripsHistory => _loadingTripsHistory;
  bool get loadingNoShows => _loadingNoShows;
  bool get loadingTickets => _loadingTickets;
  bool get loadingNotifications => _loadingNotifications;
  bool get loadingAddressRequests => _loadingAddressRequests;
  bool get loadingEmergencyContacts => _loadingEmergencyContacts;
  bool get loadingSafetyContacts => _loadingSafetyContacts;
  bool get loadingNoShowStatus => _loadingNoShowStatus;

  String? get profileError => _profileError;
  String? get nextTripError => _nextTripError;
  String? get trackingError => _trackingError;
  String? get scheduleError => _scheduleError;
  String? get tripsHistoryError => _tripsHistoryError;
  String? get noShowsError => _noShowsError;
  String? get ticketsError => _ticketsError;
  String? get notificationsError => _notificationsError;
  String? get addressRequestsError => _addressRequestsError;
  String? get emergencyContactsError => _emergencyContactsError;
  String? get safetyContactsError => _safetyContactsError;
  String? get noShowStatusError => _noShowStatusError;

  bool get hasActiveTrip => _nextTrip?['hasActiveTrip'] == true;

  static bool isActiveSupportTicket(Map<String, dynamic> ticket) {
    final status = (ticket['status'] ?? 'OPEN').toString().trim().toUpperCase();
    return status != 'RESOLVED' && status != 'CLOSED';
  }

  String? get activeStopId =>
      _nextTrip?['stopId']?.toString() ??
      _activeTracking?['stopId']?.toString();

  String? get activeRouteId =>
      _nextTrip?['routeId']?.toString() ??
      _activeTracking?['routeId']?.toString();

  int get unreadNotificationsCount => _unreadCount;

  @visibleForTesting
  int get routeDetailsCacheLength => _routeDetailsCache.length;

  bool isNotificationUnread(Map<String, dynamic> n) {
    final id = n['id']?.toString() ?? '';
    if (_readNotificationIds.contains(id)) return false;
    return n['read'] != true && n['isRead'] != true;
  }

  void _recomputeUnreadCount() {
    var count = 0;
    for (final n in _notifications) {
      if (isNotificationUnread(n)) count++;
    }
    _unreadCount = count;
  }

  void _rebuildScheduleItems() {
    final raw = _scheduleResponse?['schedule'];
    if (raw is List) {
      _scheduleItems = List<Map<String, dynamic>>.unmodifiable(
        raw.whereType<Map>().map((e) => Map<String, dynamic>.from(e)),
      );
    } else {
      _scheduleItems = const [];
    }
  }

  bool _isFresh(String key, Duration ttl) {
    final fetched = _fetchedAt[key];
    if (fetched == null) return false;
    return _now().difference(fetched) < ttl;
  }

  void _notify() {
    if (_disposed) return;
    if (_notifyBatchDepth > 0) {
      _pendingNotify = true;
      return;
    }
    notifyListeners();
  }

  Future<T> _batchNotifications<T>(Future<T> Function() action) async {
    _notifyBatchDepth++;
    try {
      return await action();
    } finally {
      _notifyBatchDepth--;
      if (_notifyBatchDepth == 0 && _pendingNotify && !_disposed) {
        _pendingNotify = false;
        notifyListeners();
      }
    }
  }

  Future<T> _dedupe<T>(String key, Future<T> Function() run) {
    final existing = _inFlight[key];
    if (existing != null) {
      return existing as Future<T>;
    }
    final completer = Completer<T>();
    final future = completer.future;
    _inFlight[key] = future;
    Future<T>.sync(run).then(
      (value) {
        if (identical(_inFlight[key], future)) {
          _inFlight.remove(key);
        }
        if (!completer.isCompleted) completer.complete(value);
      },
      onError: (Object error, StackTrace stackTrace) {
        if (identical(_inFlight[key], future)) {
          _inFlight.remove(key);
        }
        if (!completer.isCompleted) {
          completer.completeError(error, stackTrace);
        }
      },
    );
    return future;
  }

  Map<String, dynamic>? _touchRouteCache(String routeId) {
    final value = _routeDetailsCache.remove(routeId);
    if (value != null) {
      _routeDetailsCache[routeId] = value;
    }
    return value;
  }

  void _putRouteCache(String routeId, Map<String, dynamic> data) {
    _routeDetailsCache.remove(routeId);
    _routeDetailsCache[routeId] = data;
    while (_routeDetailsCache.length > maxRouteDetailsCacheEntries) {
      final oldestKey = _routeDetailsCache.keys.first;
      _routeDetailsCache.remove(oldestKey);
      _fetchedAt.remove('routeDetails:$oldestKey');
    }
  }

  Future<void> markAllNotificationsRead() async {
    if (!_notifications.any(isNotificationUnread)) return;

    await _repository.markAllNotificationsRead();
    for (final n in _notifications) {
      final id = n['id']?.toString();
      if (isNotificationUnread(n)) {
        if (id != null && id.isNotEmpty) {
          _readNotificationIds.add(id);
        }
        n['isRead'] = true;
        n['read'] = true;
      }
    }
    _unreadCount = 0;
    _notify();
  }

  Future<void> clearAllNotifications() async {
    await _repository.clearAllNotifications();
    _notifications = const [];
    _readNotificationIds.clear();
    _unreadCount = 0;
    _fetchedAt.remove('notifications');
    _notify();
  }

  Future<void> markNotificationRead(String id) async {
    if (id.isEmpty) return;
    final changed = _readNotificationIds.add(id);
    for (final n in _notifications) {
      if (n['id']?.toString() == id) {
        n['isRead'] = true;
        n['read'] = true;
      }
    }
    if (changed) {
      _recomputeUnreadCount();
      _notify();
    }
    try {
      await _repository.markNotificationRead(id);
    } catch (e) {
      debugPrint('[EmployeeDataProvider] markNotificationRead($id) failed: $e');
    }
  }

  Map<String, dynamic>? cachedRouteDetails(String routeId) =>
      _touchRouteCache(routeId);

  // ─── Loaders ──────────────────────────────────────────────────────────

  Future<Map<String, dynamic>?> loadProfile({bool force = false}) {
    const key = 'profile';
    if (_inFlight.containsKey(key)) {
      return _inFlight[key]! as Future<Map<String, dynamic>?>;
    }
    if (!force && _profile != null && _isFresh(key, _profileTtl)) {
      return Future.value(_profile);
    }
    return _dedupe<Map<String, dynamic>?>(key, () async {
      final gen = _generation;
      _loadingProfile = true;
      _profileError = null;
      _notify();
      try {
        final result = await _repository.getProfile();
        if (gen != _generation) return _profile;
        _profile = result;
        _fetchedAt[key] = _now();
        return _profile;
      } catch (e) {
        if (gen == _generation) {
          _profileError = _cleanError(e);
          debugPrint('[EmployeeDataProvider] loadProfile failed: $e');
        }
        return _profile;
      } finally {
        if (gen == _generation) {
          _loadingProfile = false;
          _notify();
        }
      }
    });
  }

  Future<Map<String, dynamic>?> loadLocations({bool force = false}) {
    const key = 'locations';
    if (_inFlight.containsKey(key)) {
      return _inFlight[key]! as Future<Map<String, dynamic>?>;
    }
    if (!force && _locations != null && _isFresh(key, _profileTtl)) {
      return Future.value(_locations);
    }
    return _dedupe<Map<String, dynamic>?>(key, () async {
      final gen = _generation;
      _loadingProfile = true;
      _profileError = null;
      _notify();
      try {
        final result = await _repository.getEmployeeLocations();
        if (gen != _generation) return _locations;
        _locations = result;
        _fetchedAt[key] = _now();
        return _locations;
      } catch (e) {
        if (gen == _generation) {
          _profileError = _cleanError(e);
          debugPrint('[EmployeeDataProvider] loadLocations failed: $e');
        }
        return _locations;
      } finally {
        if (gen == _generation) {
          _loadingProfile = false;
          _notify();
        }
      }
    });
  }

  Future<Map<String, dynamic>> updateProfile({
    String? fullName,
    String? email,
    String? homeAddress,
    String? landmark,
    double? latitude,
    double? longitude,
  }) async {
    final updated = await _repository.updateProfile(
      fullName: fullName,
      email: email,
      homeAddress: homeAddress,
      landmark: landmark,
      latitude: latitude,
      longitude: longitude,
    );
    _profile = updated;
    _fetchedAt['profile'] = _now();
    _notify();
    return updated;
  }

  Future<Map<String, dynamic>?> loadNextTrip({bool force = false}) {
    const key = 'nextTrip';
    if (_inFlight.containsKey(key)) {
      return _inFlight[key]! as Future<Map<String, dynamic>?>;
    }
    if (!force && _nextTrip != null && _isFresh(key, _nextTripTtl)) {
      return Future.value(_nextTrip);
    }
    return _dedupe<Map<String, dynamic>?>(key, () async {
      final gen = _generation;
      _loadingNextTrip = true;
      _nextTripError = null;
      _notify();
      try {
        final result = await _repository.getNextTrip();
        if (gen != _generation) return _nextTrip;
        _nextTrip = result;
        _fetchedAt[key] = _now();
        return _nextTrip;
      } catch (e) {
        if (gen == _generation) {
          _nextTripError = _cleanError(e);
          debugPrint('[EmployeeDataProvider] loadNextTrip failed: $e');
        }
        return _nextTrip;
      } finally {
        if (gen == _generation) {
          _loadingNextTrip = false;
          _notify();
        }
      }
    });
  }

  Future<Map<String, dynamic>?> loadTracking({
    String? tripOrStopId,
    bool force = false,
  }) async {
    String? targetId = tripOrStopId ?? activeStopId ?? activeRouteId;
    if (targetId == null || targetId.isEmpty) {
      await loadNextTrip(force: force);
      targetId = activeStopId ?? activeRouteId;
    }
    if (targetId == null || targetId.isEmpty) {
      _activeTracking = null;
      _trackingError = null;
      _notify();
      return null;
    }
    final key = 'tracking:$targetId';
    if (_inFlight.containsKey(key)) {
      return _inFlight[key]! as Future<Map<String, dynamic>?>;
    }
    if (!force &&
        _activeTracking != null &&
        (_activeTracking!['stopId'] == targetId ||
            _activeTracking!['routeId'] == targetId) &&
        _isFresh(key, _trackingTtl)) {
      return _activeTracking;
    }

    final resolvedTargetId = targetId;
    return _dedupe<Map<String, dynamic>?>(key, () async {
      final gen = _generation;
      _loadingTracking = true;
      _trackingError = null;
      _notify();
      try {
        final result = await _repository.getTripTracking(resolvedTargetId);
        if (gen != _generation) return _activeTracking;
        _activeTracking = result;
        _fetchedAt[key] = _now();
        return _activeTracking;
      } catch (e) {
        if (gen == _generation) {
          _trackingError = _cleanError(e);
          debugPrint('[EmployeeDataProvider] loadTracking failed: $e');
        }
        return _activeTracking;
      } finally {
        if (gen == _generation) {
          _loadingTracking = false;
          _notify();
        }
      }
    });
  }

  Future<Map<String, dynamic>?> loadSchedule({
    DateTime? startDate,
    DateTime? endDate,
    bool force = false,
  }) {
    final startStr = startDate != null ? formatIsoDate(startDate) : null;
    final endStr = endDate != null ? formatIsoDate(endDate) : null;
    final key = 'schedule:${startStr ?? ''}:${endStr ?? ''}';
    if (_inFlight.containsKey(key)) {
      return _inFlight[key]! as Future<Map<String, dynamic>?>;
    }
    if (!force &&
        _scheduleResponse != null &&
        startStr == null &&
        endStr == null &&
        _isFresh(key, _scheduleTtl)) {
      return Future.value(_scheduleResponse);
    }
    return _dedupe<Map<String, dynamic>?>(key, () async {
      final gen = _generation;
      _loadingSchedule = true;
      _scheduleError = null;
      _notify();
      try {
        final result = await _repository.getSchedule(
          startDate: startStr,
          endDate: endStr,
        );
        if (gen != _generation) return _scheduleResponse;
        _scheduleResponse = result;
        _rebuildScheduleItems();
        _fetchedAt[key] = _now();
        return _scheduleResponse;
      } catch (e) {
        if (gen == _generation) {
          _scheduleError = _cleanError(e);
          debugPrint('[EmployeeDataProvider] loadSchedule failed: $e');
        }
        return _scheduleResponse;
      } finally {
        if (gen == _generation) {
          _loadingSchedule = false;
          _notify();
        }
      }
    });
  }

  Future<List<Map<String, dynamic>>> loadTripsHistory({
    int limit = 50,
    int offset = 0,
    bool force = false,
  }) {
    final key = 'tripsHistory:$limit:$offset';
    if (_inFlight.containsKey(key)) {
      return _inFlight[key]! as Future<List<Map<String, dynamic>>>;
    }
    if (!force && offset == 0 && _isFresh(key, _tripsHistoryTtl)) {
      return Future.value(_tripsHistory);
    }
    return _dedupe<List<Map<String, dynamic>>>(key, () async {
      final gen = _generation;
      _loadingTripsHistory = true;
      _tripsHistoryError = null;
      _notify();
      try {
        final raw = await _repository.getTripsHistory(
          limit: limit,
          offset: offset,
        );
        if (gen != _generation) return _tripsHistory;
        _tripsHistory = raw
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
        _fetchedAt[key] = _now();
        return _tripsHistory;
      } catch (e) {
        if (gen == _generation) {
          _tripsHistoryError = _cleanError(e);
          debugPrint('[EmployeeDataProvider] loadTripsHistory failed: $e');
        }
        return _tripsHistory;
      } finally {
        if (gen == _generation) {
          _loadingTripsHistory = false;
          _notify();
        }
      }
    });
  }

  Future<void> loadNoShows({bool force = false}) async {
    const key = 'noShows';
    if (_inFlight.containsKey(key)) {
      await _inFlight[key]!;
      return;
    }
    if (!force && _isFresh(key, _noShowsTtl)) return;
    await _dedupe<void>(key, () async {
      final gen = _generation;
      _loadingNoShows = true;
      _noShowsError = null;
      _notify();
      try {
        final response = await _repository.getNoShows();
        if (gen != _generation) return;
        final rawHistory = response['history'];
        final rawCount = response['count'] ?? response['monthlyCount'];
        if (rawCount is! num ||
            rawHistory is! List ||
            rawHistory.any((item) => item is! Map)) {
          throw const FormatException(
            'No-Show response did not contain a valid count and history.',
          );
        }
        _noShows = {
          ...response,
          'count': rawCount.toInt(),
          'monthlyCount':
              (response['monthlyCount'] as num?)?.toInt() ?? rawCount.toInt(),
          'history': rawHistory
              .whereType<Map>()
              .map((item) => Map<String, dynamic>.from(item))
              .toList(growable: false),
        };
        _fetchedAt[key] = _now();
      } catch (e) {
        if (gen == _generation) {
          _noShowsError = _cleanError(e);
          debugPrint('[EmployeeDataProvider] loadNoShows failed: $e');
        }
      } finally {
        if (gen == _generation) {
          _loadingNoShows = false;
          _notify();
        }
      }
    });
  }

  Future<Map<String, dynamic>> submitNoShowReactivationRequest(
    String explanation,
  ) async {
    final request =
        await _repository.submitNoShowReactivationRequest(explanation);
    final current = _noShows;
    if (current != null) {
      final requests = noShowReactivationRequests
          .where((item) => item['id'] != request['id'])
          .toList(growable: true);
      requests.insert(0, request);
      _noShows = {
        ...current,
        'reactivationRequest': request,
        'reactivationRequests': requests,
      };
      _notify();
    }
    return request;
  }

  Future<List<Map<String, dynamic>>> loadTickets({bool force = false}) {
    const key = 'tickets';
    if (_inFlight.containsKey(key)) {
      return _inFlight[key]! as Future<List<Map<String, dynamic>>>;
    }
    if (!force && _isFresh(key, _ticketsTtl)) {
      return Future.value(_tickets);
    }
    return _dedupe<List<Map<String, dynamic>>>(key, () async {
      final gen = _generation;
      _loadingTickets = true;
      _ticketsError = null;
      _notify();
      try {
        final raw = await _repository.getTickets();
        if (gen != _generation) return _tickets;
        _tickets = raw
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
        _fetchedAt[key] = _now();
        return _tickets;
      } catch (e) {
        if (gen == _generation) {
          _ticketsError = _cleanError(e);
          debugPrint('[EmployeeDataProvider] loadTickets failed: $e');
        }
        return _tickets;
      } finally {
        if (gen == _generation) {
          _loadingTickets = false;
          _notify();
        }
      }
    });
  }

  Future<List<Map<String, dynamic>>> loadNotifications({
    bool force = false,
  }) {
    const key = 'notifications';
    if (_inFlight.containsKey(key)) {
      return _inFlight[key]! as Future<List<Map<String, dynamic>>>;
    }
    if (!force && _isFresh(key, _notificationsTtl)) {
      return Future.value(_notifications);
    }
    return _dedupe<List<Map<String, dynamic>>>(key, () async {
      final gen = _generation;
      _loadingNotifications = true;
      _notificationsError = null;
      _notify();
      try {
        final raw = await _repository.getNotifications();
        if (gen != _generation) return _notifications;
        _notifications = raw
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
        _recomputeUnreadCount();
        _fetchedAt[key] = _now();
        return _notifications;
      } catch (e) {
        if (gen == _generation) {
          _notificationsError = _cleanError(e);
          debugPrint('[EmployeeDataProvider] loadNotifications failed: $e');
        }
        return _notifications;
      } finally {
        if (gen == _generation) {
          _loadingNotifications = false;
          _notify();
        }
      }
    });
  }

  Future<List<Map<String, dynamic>>> loadAddressRequests({
    bool force = false,
  }) {
    const key = 'addressRequests';
    if (_inFlight.containsKey(key)) {
      return _inFlight[key]! as Future<List<Map<String, dynamic>>>;
    }
    if (!force && _isFresh(key, _addressRequestsTtl)) {
      return Future.value(_addressRequests);
    }
    return _dedupe<List<Map<String, dynamic>>>(key, () async {
      final gen = _generation;
      _loadingAddressRequests = true;
      _addressRequestsError = null;
      _notify();
      try {
        final raw = await _repository.getAddressRequests();
        if (gen != _generation) return _addressRequests;
        _addressRequests = raw
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
        _fetchedAt[key] = _now();
        return _addressRequests;
      } catch (e) {
        if (gen == _generation) {
          _addressRequestsError = _cleanError(e);
          debugPrint('[EmployeeDataProvider] loadAddressRequests failed: $e');
        }
        return _addressRequests;
      } finally {
        if (gen == _generation) {
          _loadingAddressRequests = false;
          _notify();
        }
      }
    });
  }

  /// Submits an address-change request (PENDING until a manager approves it)
  /// and refreshes the cached request history.
  Future<Map<String, dynamic>> submitAddressRequest({
    required String addressText,
    String? landmark,
    double? latitude,
    double? longitude,
    String? reason,
  }) async {
    final result = await _repository.submitAddressRequest(
      addressText: addressText,
      landmark: landmark,
      latitude: latitude,
      longitude: longitude,
      reason: reason,
    );
    _fetchedAt.remove('addressRequests');
    await loadAddressRequests(force: true);
    return result;
  }

  // ─── Emergency & safety contacts ──────────────────────────────────────

  void _hydrateSafetyContactsCache() {
    final raw = _preferences?.getString(safetyContactsCacheKey);
    if (raw == null || raw.isEmpty) return;
    try {
      final decoded = jsonDecode(raw);
      if (decoded is List) {
        _safetyContacts = decoded
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
      }
    } catch (_) {
      // Corrupt cache — ignore and let the next fetch repopulate it.
    }
  }

  void _persistSafetyContactsCache() {
    try {
      _preferences?.setString(
          safetyContactsCacheKey, jsonEncode(_safetyContacts));
    } catch (e) {
      debugPrint(
          '[EmployeeDataProvider] persistSafetyContactsCache failed: $e');
    }
  }

  /// Returns the organization's primary safety contact (prefers category
  /// COMPANY), or null when none are configured.
  Map<String, dynamic>? get primarySafetyContact {
    for (final c in _safetyContacts) {
      if ((c['category']?.toString().toUpperCase() ?? '') == 'COMPANY') {
        return c;
      }
    }
    return _safetyContacts.isEmpty ? null : _safetyContacts.first;
  }

  Future<List<Map<String, dynamic>>> loadEmergencyContacts({
    bool force = false,
  }) {
    const key = 'emergencyContacts';
    if (_inFlight.containsKey(key)) {
      return _inFlight[key]! as Future<List<Map<String, dynamic>>>;
    }
    if (!force &&
        _emergencyContacts.isNotEmpty &&
        _isFresh(key, _emergencyContactsTtl)) {
      return Future.value(_emergencyContacts);
    }
    return _dedupe<List<Map<String, dynamic>>>(key, () async {
      final gen = _generation;
      _loadingEmergencyContacts = true;
      _emergencyContactsError = null;
      _notify();
      try {
        final raw = await _repository.getEmergencyContacts();
        if (gen != _generation) return _emergencyContacts;
        _emergencyContacts = raw
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
        _fetchedAt[key] = _now();
        return _emergencyContacts;
      } catch (e) {
        if (gen == _generation) {
          _emergencyContactsError = _cleanError(e);
          debugPrint('[EmployeeDataProvider] loadEmergencyContacts failed: $e');
        }
        return _emergencyContacts;
      } finally {
        if (gen == _generation) {
          _loadingEmergencyContacts = false;
          _notify();
        }
      }
    });
  }

  /// Loads organization safety contacts and caches the last-known list for
  /// offline fallback. On failure the cached list is preserved.
  Future<List<Map<String, dynamic>>> loadSafetyContacts({
    bool force = false,
  }) {
    const key = 'safetyContacts';
    if (_inFlight.containsKey(key)) {
      return _inFlight[key]! as Future<List<Map<String, dynamic>>>;
    }
    if (!force &&
        _safetyContacts.isNotEmpty &&
        _isFresh(key, _safetyContactsTtl)) {
      return Future.value(_safetyContacts);
    }
    return _dedupe<List<Map<String, dynamic>>>(key, () async {
      final gen = _generation;
      _loadingSafetyContacts = true;
      _safetyContactsError = null;
      _notify();
      try {
        final raw = await _repository.getSafetyContacts();
        if (gen != _generation) return _safetyContacts;
        _safetyContacts = raw
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
        _fetchedAt[key] = _now();
        _persistSafetyContactsCache();
        return _safetyContacts;
      } catch (e) {
        if (gen == _generation) {
          _safetyContactsError = _cleanError(e);
          debugPrint('[EmployeeDataProvider] loadSafetyContacts failed: $e');
        }
        return _safetyContacts;
      } finally {
        if (gen == _generation) {
          _loadingSafetyContacts = false;
          _notify();
        }
      }
    });
  }

  Future<Map<String, dynamic>> createEmergencyContact({
    required String name,
    required String phone,
    String? relationship,
  }) async {
    final created = await _repository.createEmergencyContact(
      name: name,
      phone: phone,
      relationship: relationship,
    );
    _fetchedAt.remove('emergencyContacts');
    await loadEmergencyContacts(force: true);
    return created;
  }

  Future<Map<String, dynamic>> updateEmergencyContact(
    String contactId, {
    String? name,
    String? phone,
    String? relationship,
  }) async {
    final updated = await _repository.updateEmergencyContact(
      contactId,
      name: name,
      phone: phone,
      relationship: relationship,
    );
    _fetchedAt.remove('emergencyContacts');
    await loadEmergencyContacts(force: true);
    return updated;
  }

  Future<void> deleteEmergencyContact(String contactId) async {
    await _repository.deleteEmergencyContact(contactId);
    _fetchedAt.remove('emergencyContacts');
    await loadEmergencyContacts(force: true);
  }

  // ─── Monthly no-show status & reactivation ────────────────────────────

  /// Loads the employee's monthly no-show count, block state, history and
  /// latest reactivation request. Keeps the last-known payload on failure.
  Future<Map<String, dynamic>?> loadNoShowStatus({bool force = false}) {
    const key = 'noShowStatus';
    if (_inFlight.containsKey(key)) {
      return _inFlight[key]! as Future<Map<String, dynamic>?>;
    }
    if (!force && _noShowStatus != null && _isFresh(key, _noShowStatusTtl)) {
      return Future.value(_noShowStatus);
    }
    return _dedupe<Map<String, dynamic>?>(key, () async {
      final gen = _generation;
      _loadingNoShowStatus = true;
      _noShowStatusError = null;
      _notify();
      try {
        final data = await _repository.getNoShowStatus();
        if (gen != _generation) return _noShowStatus;
        _noShowStatus = data;
        _fetchedAt[key] = _now();
        return _noShowStatus;
      } catch (e) {
        if (gen == _generation) {
          _noShowStatusError = _cleanError(e);
          debugPrint('[EmployeeDataProvider] loadNoShowStatus failed: $e');
        }
        return _noShowStatus;
      } finally {
        if (gen == _generation) {
          _loadingNoShowStatus = false;
          _notify();
        }
      }
    });
  }

  /// Submits a manager reactivation request, then refreshes the status.
  Future<Map<String, dynamic>> submitNoShowReactivation({
    required String reason,
  }) async {
    final created = await _repository.submitNoShowReactivation(reason: reason);
    _fetchedAt.remove('noShowStatus');
    await loadNoShowStatus(force: true);
    return created;
  }

  Future<Map<String, dynamic>?> loadRouteDetails(
    String routeId, {
    bool force = false,
  }) {
    final key = 'routeDetails:$routeId';
    if (_inFlight.containsKey(key)) {
      return _inFlight[key]! as Future<Map<String, dynamic>?>;
    }
    if (!force &&
        _routeDetailsCache.containsKey(routeId) &&
        _isFresh(key, _routeDetailsTtl)) {
      return Future.value(_touchRouteCache(routeId));
    }
    return _dedupe<Map<String, dynamic>?>(key, () async {
      final gen = _generation;
      try {
        final data = await _repository.getRouteDetails(routeId);
        if (gen != _generation) return _routeDetailsCache[routeId];
        _putRouteCache(routeId, data);
        _fetchedAt[key] = _now();
        _notify();
        return data;
      } catch (e) {
        debugPrint(
            '[EmployeeDataProvider] loadRouteDetails($routeId) failed: $e');
        return _routeDetailsCache[routeId];
      }
    });
  }

  /// Refreshes primary home dashboard data in parallel with batched
  /// listener notifications to avoid redundant widget rebuild storms.
  Future<void> refreshHome({bool force = true}) async {
    await _batchNotifications(() async {
      await Future.wait([
        loadProfile(force: force),
        loadNextTrip(force: force),
        loadNotifications(force: force),
        loadAddressRequests(force: force),
        loadSafetyContacts(force: force),
      ]);
    });
  }

  /// Cancels an upcoming stop and refreshes schedule + next trip caches.
  Future<Map<String, dynamic>> cancelStop(
    String stopId, {
    String? reason,
  }) async {
    final res = await _repository.cancelStop(stopId, reason: reason);
    await _batchNotifications(() async {
      await Future.wait([
        loadNextTrip(force: true),
        loadSchedule(force: true),
      ]);
    });
    return res;
  }

  /// Reschedules a scheduled transport request and refreshes schedule.
  Future<Map<String, dynamic>> rescheduleRequest(
    String requestId,
    Map<String, dynamic> body,
  ) async {
    final res = await _repository.rescheduleRequest(requestId, body);
    await _batchNotifications(() async {
      await Future.wait([
        loadNextTrip(force: true),
        loadSchedule(force: true),
      ]);
    });
    return res;
  }

  /// Clears all cached rider state on logout / account deletion.
  void clear() {
    _generation++;
    _inFlight.clear();
    _fetchedAt.clear();
    _profile = null;
    _nextTrip = null;
    _activeTracking = null;
    _scheduleResponse = null;
    _scheduleItems = const [];
    _tripsHistory = const [];
    _noShows = null;
    _tickets = const [];
    _notifications = const [];
    _addressRequests = const [];
    _emergencyContacts = const [];
    _safetyContacts = const [];
    _noShowStatus = null;
    _unreadCount = 0;
    _routeDetailsCache.clear();
    _readNotificationIds.clear();
    _loadingProfile = false;
    _loadingNextTrip = false;
    _loadingTracking = false;
    _loadingSchedule = false;
    _loadingTripsHistory = false;
    _loadingNoShows = false;
    _loadingTickets = false;
    _loadingNotifications = false;
    _loadingAddressRequests = false;
    _loadingEmergencyContacts = false;
    _loadingSafetyContacts = false;
    _loadingNoShowStatus = false;
    _profileError = null;
    _nextTripError = null;
    _trackingError = null;
    _scheduleError = null;
    _tripsHistoryError = null;
    _noShowsError = null;
    _ticketsError = null;
    _notificationsError = null;
    _addressRequestsError = null;
    _emergencyContactsError = null;
    _safetyContactsError = null;
    _noShowStatusError = null;
    // Tenant-scoped safety contacts must not leak across accounts.
    try {
      _preferences?.remove(safetyContactsCacheKey);
    } catch (_) {}
    _notify();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  // ─── Formatting Helpers ───────────────────────────────────────────────

  static String formatIsoDate(DateTime date) {
    final y = date.year.toString().padLeft(4, '0');
    final m = date.month.toString().padLeft(2, '0');
    final d = date.day.toString().padLeft(2, '0');
    return '$y-$m-$d';
  }

  static String formatDisplayDate(String? isoDateOrTimestamp) {
    if (isoDateOrTimestamp == null || isoDateOrTimestamp.trim().isEmpty) {
      return '';
    }
    final dt = DateTime.tryParse(isoDateOrTimestamp.trim());
    if (dt == null) return isoDateOrTimestamp;
    final local = dt.isUtc ? dt.toLocal() : dt;
    const months = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    return '${local.day} ${months[local.month - 1]} ${local.year}';
  }

  static String formatDisplayTime(String? raw) {
    if (raw == null || raw.trim().isEmpty) return '';
    final value = raw.trim();
    // Handle ISO timestamps
    final dt = DateTime.tryParse(value);
    if (dt != null) {
      final local = dt.isUtc ? dt.toLocal() : dt;
      return _formatHourMinute(local.hour, local.minute);
    }
    // Handle HH:mm or HH:mm:ss
    final hhmm = RegExp(r'^(\d{1,2}):(\d{2})').firstMatch(value);
    if (hhmm != null) {
      final hour = int.tryParse(hhmm.group(1)!) ?? 0;
      final minute = int.tryParse(hhmm.group(2)!) ?? 0;
      return _formatHourMinute(hour, minute);
    }
    return value;
  }

  static String _formatHourMinute(int hour, int minute) {
    final period = hour >= 12 ? 'PM' : 'AM';
    final h12 = hour % 12 == 0 ? 12 : hour % 12;
    final mStr = minute.toString().padLeft(2, '0');
    return '$h12:$mStr $period';
  }

  static String formatDirectionLabel(String? direction) {
    final upper = (direction ?? '').toUpperCase();
    if (upper == 'LOGIN' || upper == 'PICKUP') return 'Login (Pickup)';
    if (upper == 'LOGOUT' || upper == 'DROP') return 'Logout (Drop)';
    return direction?.isNotEmpty == true ? direction! : 'Commute Trip';
  }

  static String _cleanError(Object error) {
    return error.toString().replaceFirst('Exception: ', '');
  }
}
