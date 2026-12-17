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
}
