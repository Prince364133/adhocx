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
}
