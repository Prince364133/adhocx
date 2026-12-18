import '../../user/requirements/models/cab_cart_item.dart';

class LocationAddressUtils {
  LocationAddressUtils._();

  static String? _nonEmptyString(dynamic value) {
    if (value is String) {
      final trimmed = value.trim();
      if (trimmed.isNotEmpty) return trimmed;
    }
    return null;
  }

  /// Extracts a real pickup or drop address from a requirement/trip payload.
  /// Supports both nested `{ pickupLocation: { address } }` DTOs and flat fields.
  static String extractAddress(
    Map<String, dynamic>? item, {
    required bool isPickup,
    String fallback = 'Address unavailable',
  }) {
    if (item == null) return fallback;
    final locKey = isPickup ? 'pickupLocation' : 'dropLocation';
    final rawLoc = item[locKey];
    if (rawLoc is Map) {
      final addr = _nonEmptyString(rawLoc['address']) ??
          _nonEmptyString(rawLoc['fullAddress']) ??
          _nonEmptyString(rawLoc['title']);
      if (addr != null) return addr;
    }

    final candidates = isPickup
        ? [
            item['pickupAddress'],
            item['pickup_address'],
            item['pickup'],
          ]
        : [
            item['dropAddress'],
            item['dropoffAddress'],
            item['dropOffAddress'],
            item['drop_address'],
            item['drop'],
          ];

    for (final c in candidates) {
      final s = _nonEmptyString(c);
      if (s != null) return s;
    }

    return fallback;
  }

  /// Builds a deduplicated, human-readable list of real addresses across batch items.
  static String summarizeBatchAddresses(
    List<Map<String, dynamic>> items, {
    required bool isPickup,
    String fallback = 'Address unavailable',
  }) {
    final seen = <String>{};
    final addresses = <String>[];

    for (final it in items) {
      final addr = extractAddress(it, isPickup: isPickup, fallback: '');
      if (addr.isNotEmpty && seen.add(addr.toLowerCase())) {
        addresses.add(addr);
      }
    }

    if (addresses.isEmpty) return fallback;
    return addresses.join(' • ');
  }

  /// Summarizes unique real Pickup or Drop addresses for a FleetTemplate's cabs.
  static String summarizeTemplateAddresses(
    List<CabCartItem> cabs, {
    required bool isPickup,
    String fallback = 'Address unavailable',
  }) {
    final seen = <String>{};
    final addresses = <String>[];

    for (final cab in cabs) {
      final raw = (isPickup ? cab.pickupAddress : cab.dropAddress).trim();
      if (raw.isNotEmpty && seen.add(raw.toLowerCase())) {
        addresses.add(raw);
      }
    }

    if (addresses.isEmpty) return fallback;
    return addresses.join(' • ');
  }

  /// Extracts ordered intermediate stop addresses from a requirement or trip payload.
  /// Checks structured `waypoints`, `customRouteStops` (omitting the final drop if repeated),
  /// and falls back to `Intermediate Stops:` in formatted notes.
  static List<String> extractIntermediateStops(Map<String, dynamic>? item) {
    if (item == null) return const [];

    final directWaypoints = item['waypoints'];
    if (directWaypoints is List && directWaypoints.isNotEmpty) {
      final result = <String>[];
      for (final wp in directWaypoints) {
        if (wp is Map) {
          final addr = _nonEmptyString(wp['address']) ??
              _nonEmptyString(wp['fullAddress']) ??
              _nonEmptyString(wp['title']);
          if (addr != null) result.add(addr);
        } else {
          final s = _nonEmptyString(wp);
          if (s != null) result.add(s);
        }
      }
      if (result.isNotEmpty) return result;
    }

    final rawCustomStops = item['customRouteStops'];
    if (rawCustomStops is List && rawCustomStops.length > 1) {
      final dropAddr = extractAddress(item, isPickup: false, fallback: '').toLowerCase();
      final result = <String>[];
      for (int i = 0; i < rawCustomStops.length; i++) {
        final s = rawCustomStops[i];
        if (s is Map) {
          final addr = _nonEmptyString(s['address']) ?? _nonEmptyString(s['title']);
          if (addr == null) continue;
          // Final stop mirrors dropLocation on vendor multi-stop trips.
          if (i == rawCustomStops.length - 1 &&
              dropAddr.isNotEmpty &&
              addr.toLowerCase() == dropAddr) {
            continue;
          }
          result.add(addr);
        }
      }
      if (result.isNotEmpty) return result;
    }

    final notes = _nonEmptyString(item['notes']);
    if (notes != null) {
      final match = RegExp(r'Intermediate Stops:\s*([^|]+)').firstMatch(notes);
      final raw = match?.group(1)?.trim();
      if (raw != null && raw.isNotEmpty) {
        final parts = raw.contains(' -> ')
            ? raw.split(' -> ')
            : (raw.contains(' • ') ? raw.split(' • ') : raw.split(', '));
        return parts.map((e) => e.trim()).where((e) => e.isNotEmpty).toList();
      }
    }

    return const [];
  }

  /// Counts total intermediate stops across batch items or template cabs.
  static int countStopsInItems(List<Map<String, dynamic>> items) =>
      items.fold<int>(0, (sum, item) => sum + extractIntermediateStops(item).length);
}
