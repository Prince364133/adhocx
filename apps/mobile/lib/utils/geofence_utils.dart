import 'dart:math' as math;

/// Pure-Dart geodesic distance and 100m geofence evaluator shared by Driver & Vendor UIs
/// and unit/widget tests (no platform location channel dependency).
class TripGeofenceHelper {
  TripGeofenceHelper._();

  static const double geofenceRadiusMeters = 100.0;

  static int haversineMeters(double lat1, double lng1, double lat2, double lng2) {
    const earthRadiusM = 6371000.0;
    final dLat = _toRadians(lat2 - lat1);
    final dLng = _toRadians(lng2 - lng1);
    final a = math.sin(dLat / 2) * math.sin(dLat / 2) +
        math.cos(_toRadians(lat1)) * math.cos(_toRadians(lat2)) * math.sin(dLng / 2) * math.sin(dLng / 2);
    final c = 2 * math.asin(math.min(1.0, math.sqrt(a)));
    return (earthRadiusM * c).round();
  }

  static double _toRadians(double deg) => deg * (math.pi / 180.0);

  static double? _toDouble(dynamic v) {
    if (v == null) return null;
    if (v is num) {
      final d = v.toDouble();
      return d == 0.0 || !d.isFinite ? null : d;
    }
    final parsed = double.tryParse(v.toString());
    if (parsed == null || parsed == 0.0 || !parsed.isFinite) return null;
    return parsed;
  }

  static int? pickupDistanceMeters(
    Map<String, dynamic> trip, {
    double? liveLat,
    double? liveLng,
  }) {
    final req = trip['requirement'] as Map<String, dynamic>?;
    final pLat = _toDouble(trip['pickupLocation']?['latitude'] ?? trip['pickupLat'] ?? req?['pickupLat']);
    final pLng = _toDouble(trip['pickupLocation']?['longitude'] ?? trip['pickupLng'] ?? req?['pickupLng']);

    final curLat = liveLat ?? _toDouble(trip['currentLocation']?['latitude'] ?? trip['driver']?['currentLat']);
    final curLng = liveLng ?? _toDouble(trip['currentLocation']?['longitude'] ?? trip['driver']?['currentLng']);

    if (pLat != null && pLng != null && curLat != null && curLng != null) {
      return haversineMeters(curLat, curLng, pLat, pLng);
    }
    final serverVal = trip['pickupDistanceMeters'];
    if (serverVal is num) return serverVal.round();
    return null;
  }

  static int? dropDistanceMeters(
    Map<String, dynamic> trip, {
    double? liveLat,
    double? liveLng,
  }) {
    final req = trip['requirement'] as Map<String, dynamic>?;
    final dLat = _toDouble(trip['dropLocation']?['latitude'] ?? trip['dropLat'] ?? req?['dropLat']);
    final dLng = _toDouble(trip['dropLocation']?['longitude'] ?? trip['dropLng'] ?? req?['dropLng']);

    final curLat = liveLat ?? _toDouble(trip['currentLocation']?['latitude'] ?? trip['driver']?['currentLat']);
    final curLng = liveLng ?? _toDouble(trip['currentLocation']?['longitude'] ?? trip['driver']?['currentLng']);

    if (dLat != null && dLng != null && curLat != null && curLng != null) {
      return haversineMeters(curLat, curLng, dLat, dLng);
    }
    final serverVal = trip['dropDistanceMeters'];
    if (serverVal is num) return serverVal.round();
    return null;
  }

  static bool canDriverMarkArrived(
    Map<String, dynamic> trip, {
    double? liveLat,
    double? liveLng,
  }) {
    final status = (trip['status'] ?? '').toString().toUpperCase();
    if (status != 'ASSIGNED' && status != 'DRIVER_ASSIGNED') return false;
    final dist = pickupDistanceMeters(trip, liveLat: liveLat, liveLng: liveLng);
    if (dist != null) return dist <= geofenceRadiusMeters;
    return trip['canMarkArrived'] == true;
  }

  static bool canDriverCompleteTrip(
    Map<String, dynamic> trip, {
    double? liveLat,
    double? liveLng,
  }) {
    final status = (trip['status'] ?? '').toString().toUpperCase();
    if (status != 'IN_PROGRESS' && status != 'STARTED') return false;
    final dist = dropDistanceMeters(trip, liveLat: liveLat, liveLng: liveLng);
    if (dist != null) return dist <= geofenceRadiusMeters;
    return trip['canCompleteTrip'] == true;
  }

  static bool canVendorCancelTrip(Map<String, dynamic> trip) {
    final status = (trip['status'] ?? '').toString().toUpperCase();
    if (status == 'ASSIGNED' || status == 'DRIVER_ASSIGNED' || status == 'ARRIVED') {
      return true;
    }
    if (status == 'IN_PROGRESS' || status == 'STARTED') {
      final serverFlag = trip['canVendorCancelPostOtp'];
      final dist = pickupDistanceMeters(trip);
      if (dist != null) {
        return dist <= geofenceRadiusMeters && (serverFlag != false);
      }
      return serverFlag == true;
    }
    return false;
  }

  /// Resolves per-stop 100m geofence status for multi-drop trips using live coordinates
  /// or server-emitted `stopStatuses` / `customRouteStops`.
  static List<Map<String, dynamic>> stopStatuses(
    Map<String, dynamic> trip, {
    double? liveLat,
    double? liveLng,
  }) {
    final curLat = liveLat ?? _toDouble(trip['currentLocation']?['latitude'] ?? trip['driver']?['currentLat']);
    final curLng = liveLng ?? _toDouble(trip['currentLocation']?['longitude'] ?? trip['driver']?['currentLng']);

    final rawServer = trip['stopStatuses'] is List ? trip['stopStatuses'] as List : const [];
    final rawStops = trip['customRouteStops'] is List ? trip['customRouteStops'] as List : const [];
    final source = rawStops.isNotEmpty ? rawStops : rawServer;
    if (source.isEmpty) return const [];

    final result = <Map<String, dynamic>>[];
    for (int i = 0; i < source.length; i++) {
      final item = source[i];
      if (item is! Map) continue;
      final serverMatch = i < rawServer.length && rawServer[i] is Map ? rawServer[i] as Map : null;
      final lat = _toDouble(item['latitude'] ?? serverMatch?['latitude']);
      final lng = _toDouble(item['longitude'] ?? serverMatch?['longitude']);
      final reachedAtRaw = (item['reachedAt'] ?? serverMatch?['reachedAt'])?.toString().trim();
      final reachedAt = (reachedAtRaw != null && reachedAtRaw.isNotEmpty) ? reachedAtRaw : null;

      int? distM;
      if (lat != null && lng != null && curLat != null && curLng != null) {
        distM = haversineMeters(curLat, curLng, lat, lng);
      } else if (serverMatch?['distanceMeters'] is num) {
        distM = (serverMatch!['distanceMeters'] as num).round();
      } else if (item['distanceMeters'] is num) {
        distM = (item['distanceMeters'] as num).round();
      }

      final withinRadius = reachedAt != null ||
          (distM != null && distM <= geofenceRadiusMeters) ||
          (serverMatch?['withinRadius'] == true && distM == null);

      result.add({
        'index': i,
        'address': (item['address'] ?? serverMatch?['address'] ?? 'Stop ${i + 1}').toString(),
        if (lat != null) 'latitude': lat,
        if (lng != null) 'longitude': lng,
        if (distM != null) 'distanceMeters': distM,
        'withinRadius': withinRadius,
        if (reachedAt != null) 'reachedAt': reachedAt,
        'isFinalDrop': i == source.length - 1,
      });
    }
    return result;
  }

  /// Returns the next unreached stop (intermediate first, then final drop) with valid
  /// coordinates for turn-by-turn navigation, or null when all stops are reached / none exist.
  static Map<String, dynamic>? nextPendingStop(
    Map<String, dynamic> trip, {
    double? liveLat,
    double? liveLng,
  }) {
    final stops = stopStatuses(trip, liveLat: liveLat, liveLng: liveLng);
    for (final stop in stops) {
      final reachedAt = stop['reachedAt']?.toString().trim() ?? '';
      if (reachedAt.isNotEmpty) continue;
      final lat = _toDouble(stop['latitude']);
      final lng = _toDouble(stop['longitude']);
      if (lat != null && lng != null && !(lat == 0.0 && lng == 0.0)) {
        return stop;
      }
    }
    return null;
  }
}
