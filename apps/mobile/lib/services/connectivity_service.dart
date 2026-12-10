import 'dart:async';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

/// Live reachability probe used to distinguish "interface up" from "actually
/// online". Returns true when any HTTP response is received from the API
/// health endpoint (even error statuses prove reachability); false on
/// socket errors, DNS failures, captive portals, or timeouts.
typedef ReachabilityProbe = Future<bool> Function();

/// Central connectivity monitor.
///
/// Combines [connectivity_plus] interface events with a live internet
/// reachability probe so that dead Wi-Fi, captive portals and interface
/// drops are reflected in [isOnline] immediately instead of only after the
/// next failed API call.
///
/// The service is a plain [ChangeNotifier]; UI layers should listen to it
/// (or to [EdgeCaseManager] which mirrors it) to render the offline gate.
class ConnectivityService extends ChangeNotifier {
  ConnectivityService({
    Stream<List<ConnectivityResult>>? connectivityStream,
    Future<List<ConnectivityResult>> Function()? connectivityCheck,
    ReachabilityProbe? reachabilityProbe,
    Duration probeTimeout = const Duration(seconds: 2),
    Duration debounce = const Duration(milliseconds: 250),
    bool autoStart = true,
  })  : _connectivityStream = connectivityStream,
        _connectivityCheck = connectivityCheck,
        _probe = reachabilityProbe ?? defaultReachabilityProbe,
        _probeTimeout = probeTimeout,
        _debounce = debounce {
    if (autoStart) {
      _start();
    }
  }

  static ConnectivityService? _instance;

  /// App-wide singleton wired to the real platform plugins.
  static ConnectivityService get instance =>
      _instance ??= ConnectivityService(connectivityStream: null);

  /// Test/diagnostic hook to swap the singleton.
  @visibleForTesting
  static set instance(ConnectivityService service) => _instance = service;

  final Stream<List<ConnectivityResult>>? _connectivityStream;
  final Future<List<ConnectivityResult>> Function()? _connectivityCheck;
  final ReachabilityProbe _probe;
  final Duration _probeTimeout;
  final Duration _debounce;

  StreamSubscription<List<ConnectivityResult>>? _subscription;
  Timer? _debounceTimer;
  bool _disposed = false;
  int _probeGeneration = 0;

  bool _isOnline = false;
  bool _isChecking = false;
  bool _hasCompletedFirstCheck = false;

  /// False until the first connectivity event/probe resolves. Consumers that
  /// need to distinguish "unknown" from "online" can read this.
  bool get hasCompletedFirstCheck => _hasCompletedFirstCheck;
  bool get isOnline => _isOnline;
  bool get isChecking => _isChecking;

  void _start() {
    final stream = _connectivityStream ?? Connectivity().onConnectivityChanged;
    _subscription = stream.listen(
      _onConnectivityChanged,
      onError: (Object e) {
        debugPrint('[ConnectivityService] connectivity stream error: $e');
      },
    );
    // Prime the current state so a cold start with no connectivity does not
    // wait for the first stream event.
    unawaited(recheckNow());
  }

  void _onConnectivityChanged(List<ConnectivityResult> results) {
    if (_disposed) return;
    _probeGeneration++;
    _debounceTimer?.cancel();
    final hasInterface = results.any((r) => r != ConnectivityResult.none);
    if (!hasInterface) {
      // Interface fully down — mark offline immediately, no probe needed.
      _isChecking = false;
      _hasCompletedFirstCheck = true;
      _setOnline(false);
      notifyListeners();
      return;
    }
    // Interface exists but may be a dead/captive link — verify with a probe.
    _scheduleProbe();
  }

  void _scheduleProbe() {
    _debounceTimer?.cancel();
    final generation = ++_probeGeneration;
    _debounceTimer = Timer(_debounce, () {
      unawaited(
        _runProbe(generation: generation, reason: 'connectivity-change'),
      );
    });
  }

  Future<void> _runProbe({
    required int generation,
    required String reason,
  }) async {
    if (_disposed || generation != _probeGeneration) return;
    _isChecking = true;
    notifyListeners();
    var online = false;
    try {
      online = await _probe().timeout(_probeTimeout);
    } catch (_) {
      online = false;
    }
    if (_disposed || generation != _probeGeneration) return;
    _isChecking = false;
    _hasCompletedFirstCheck = true;
    _setOnline(online);
    notifyListeners();
    debugPrint('[ConnectivityService] probe ($reason) => online=$online');
  }

  void _setOnline(bool online) {
    if (_isOnline == online) return;
    _isOnline = online;
    notifyListeners();
  }

  /// Force an immediate re-evaluation: reads the current interface state and
  /// runs the reachability probe. Used by the offline screen's RETRY button.
  Future<void> recheckNow() async {
    if (_disposed) return;
    _debounceTimer?.cancel();
    final generation = ++_probeGeneration;
    _isChecking = true;
    notifyListeners();
    try {
      final check = _connectivityCheck ?? Connectivity().checkConnectivity;
      final results = await check();
      if (_disposed || generation != _probeGeneration) return;
      final hasInterface = results.any((r) => r != ConnectivityResult.none);
      if (!hasInterface) {
        _setOnline(false);
        return;
      }
      final online = await _probe().timeout(_probeTimeout);
      if (_disposed || generation != _probeGeneration) return;
      _setOnline(online);
    } catch (_) {
      if (_disposed || generation != _probeGeneration) return;
      _setOnline(false);
    } finally {
      if (!_disposed && generation == _probeGeneration) {
        _isChecking = false;
        _hasCompletedFirstCheck = true;
        notifyListeners();
      }
    }
  }

  /// Called by the API client when a request fails at the transport level
  /// (SocketException, ClientException, timeout). Schedules a probe so a
  /// single dead request flips the gate quickly without waiting for the next
  /// connectivity_plus event.
  void reportTransportFailure() {
    if (_disposed) return;
    _scheduleProbe();
  }

  /// Called by the API client when any HTTP response is received — proof of
  /// reachability, so recover immediately even if connectivity_plus has not
  /// emitted a new event yet.
  void reportHttpResponse() {
    if (_disposed) return;
    _debounceTimer?.cancel();
    _probeGeneration++;
    _isChecking = false;
    _hasCompletedFirstCheck = true;
    _setOnline(true);
    notifyListeners();
  }

  /// Default probe: hits the API liveness endpoint. Any HTTP response counts
  /// as reachable; transport-level failures mean offline.
  static Future<bool> defaultReachabilityProbe() async {
    try {
      final res = await http
          .get(Uri.parse('https://api.adhocx.com/api/v1/health/live'))
          .timeout(const Duration(seconds: 2));
      return res.statusCode > 0;
    } catch (_) {
      return false;
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _debounceTimer?.cancel();
    _subscription?.cancel();
    super.dispose();
  }
}
