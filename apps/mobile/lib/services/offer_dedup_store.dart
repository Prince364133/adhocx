import 'dart:convert';
import 'package:shared_preferences/shared_preferences.dart';

/// Cross-isolate offer deduplication & terminal-state store backed by
/// [SharedPreferences]. Because FCM background handlers and `flutter_overlay_window`
/// run in separate Flutter isolates, every read calls `prefs.reload()` so
/// terminal offer decisions (accept / decline / dismiss / expire) made in one
/// isolate are immediately respected by all other isolates.
class OfferDedupStore {
  OfferDedupStore._();

  static const String _storageKey = 'closed_dispatch_offers_v1';
  static const String _driverOnlineKey = 'driver_is_online';
  static const Duration defaultTtl = Duration(minutes: 5);

  static Future<void> setDriverOnlineCached(bool online) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool(_driverOnlineKey, online);
    } catch (_) {}
  }

  /// Returns whether the driver is currently online (`AVAILABLE`) across isolates.
  /// Defaults to `false` (fail-closed) when no status has been recorded yet.
  static Future<bool> isDriverOnlineCached() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.reload();
      if (!prefs.containsKey(_driverOnlineKey)) return false;
      return prefs.getBool(_driverOnlineKey) ?? false;
    } catch (_) {
      return false;
    }
  }

  static Future<Map<String, int>> _readMap({bool reload = true}) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      if (reload) await prefs.reload();
      final raw = prefs.getString(_storageKey);
      if (raw == null || raw.isEmpty) return <String, int>{};
      final decoded = jsonDecode(raw);
      if (decoded is! Map) return <String, int>{};
      final nowMs = DateTime.now().millisecondsSinceEpoch;
      final out = <String, int>{};
      decoded.forEach((k, v) {
        final exp = v is num ? v.toInt() : int.tryParse(v?.toString() ?? '');
        if (k != null && exp != null && exp > nowMs) {
          out[k.toString()] = exp;
        }
      });
      return out;
    } catch (_) {
      return <String, int>{};
    }
  }

  static Future<void> markClosed(
    String offerId, {
    Duration ttl = defaultTtl,
  }) async {
    final trimmed = offerId.trim();
    if (trimmed.isEmpty) return;
    try {
      final prefs = await SharedPreferences.getInstance();
      final map = await _readMap(reload: true);
      map[trimmed] = DateTime.now().add(ttl).millisecondsSinceEpoch;
      await prefs.setString(_storageKey, jsonEncode(map));
    } catch (_) {}
  }

  static Future<bool> isClosed(String offerId) async {
    final trimmed = offerId.trim();
    if (trimmed.isEmpty) return false;
    final map = await _readMap(reload: true);
    final exp = map[trimmed];
    return exp != null && exp > DateTime.now().millisecondsSinceEpoch;
  }

  static Future<bool> isFleetDriverCached() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.reload();
      return prefs.getBool('is_fleet_driver') ?? false;
    } catch (_) {
      return false;
    }
  }
}
