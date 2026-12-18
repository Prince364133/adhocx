import 'dart:convert';
import 'dart:math' as math;
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

class LocationModel {
  final String title;
  final String fullAddress;
  final double latitude;
  final double longitude;
  final String? city;
  final String? state;
  final String? postcode;
  final String? category;
  final IconData icon;

  const LocationModel({
    required this.title,
    required this.fullAddress,
    required this.latitude,
    required this.longitude,
    this.city,
    this.state,
    this.postcode,
    this.category,
    this.icon = Icons.location_on_rounded,
  });

  Map<String, dynamic> toMap() {
    return {
      'title': title,
      'address': fullAddress,
      'fullAddress': fullAddress,
      'latitude': latitude,
      'longitude': longitude,
      'city': city,
      'state': state,
      'postcode': postcode,
      'category': category,
    };
  }

  factory LocationModel.fromMap(Map<String, dynamic> map) {
    final title = map['title'] as String? ?? 'Location';
    final fullAddress = map['fullAddress'] as String? ?? map['address'] as String? ?? title;
    final cat = map['category'] as String?;
    return LocationModel(
      title: title,
      fullAddress: fullAddress,
      latitude: (map['latitude'] as num?)?.toDouble() ?? 17.4435,
      longitude: (map['longitude'] as num?)?.toDouble() ?? 78.3772,
      city: map['city'] as String?,
      state: map['state'] as String?,
      postcode: map['postcode'] as String?,
      category: cat,
      icon: LocationService.getIconForCategory(cat, title),
    );
  }

  String toJson() => jsonEncode(toMap());
  factory LocationModel.fromJson(String source) => LocationModel.fromMap(jsonDecode(source) as Map<String, dynamic>);
}

class LocationService {
  static LocationService? _instance;
  static LocationService get instance => _instance ??= LocationService._();

  LocationService._();

  /// Google Maps Platform API Key injected at build time via --dart-define=GOOGLE_MAPS_API_KEY=...
  static const String googleMapsApiKey = String.fromEnvironment('GOOGLE_MAPS_API_KEY');

  static const String _placesSearchTextBase = 'https://places.googleapis.com/v1/places:searchText';
  static const String _geocodeBase = 'https://maps.googleapis.com/maps/api/geocode/json';
  static const String _routesBase = 'https://routes.googleapis.com/directions/v2:computeRoutes';
  static const String _recentStorageKey = 'adhocx_recent_locations_v2';

  /// Official Google Play Store App Signing Key Certificates:
  /// SHA-1 Fingerprints:
  /// 1. D8:E6:4F:C8:27:A1:FC:76:86:25:D7:8E:98:A8:ED:F2:45:3D:82:48 (Primary)
  /// 2. CE:1F:B5:B6:08:EE:81:08:F9:56:E0:61:8F:D3:73:1B:FC:B5:8C:1C
  /// 3. 26:02:F9:38:F5:24:B5:97:67:70:D7:85:A6:FD:EC:B8:84:DC:8B:86
  /// SHA-256 Fingerprints:
  /// 1. D5:9A:46:A2:7D:33:AC:39:84:A4:50:B2:5A:59:E2:31:93:45:A8:55:D4:23:41:C5:FA:F2:82:DB:31:F5:09:4F
  /// 2. E2:39:F1:F9:3C:B6:79:C4:B1:0F:4F:D3:B0:0C:C7:BF:CC:41:81:6E:59:0A:55:B8:5E:CD:85:C5:20:5C:B6:30
  /// 3. 69:41:27:BD:FE:E0:A5:18:14:B4:89:8B:BB:57:D3:54:1F:45:90:71:CB:C8:2B:7F:56:EB:92:75:7C:B9:22:14
  static const String googlePlayAppSigningCertSha1 = 'D8E64FC827A1FC768625D78E98A8EDF2453D8248';

  static const Map<String, String> _googleAndroidHeaders = {
    'X-Android-Package': 'com.adhocx.vendor',
    'X-Android-Cert': googlePlayAppSigningCertSha1,
  };

  /// Standard Google Maps API headers for Places & Routes (New)
  static const Map<String, String> _googleJsonHeaders = {
    'Content-Type': 'application/json',
    'X-Goog-Api-Key': googleMapsApiKey,
    'X-Android-Package': 'com.adhocx.vendor',
    'X-Android-Cert': googlePlayAppSigningCertSha1,
  };

  /// Determine icon based on category or place title keywords
  static IconData getIconForCategory(String? category, String? title) {
    final c = (category ?? '').toLowerCase();
    final t = (title ?? '').toLowerCase();

    if (c.contains('airport') || t.contains('airport') || t.contains('terminal') || t.contains('aerodrome') || t.contains('igi')) {
      return Icons.local_airport_rounded;
    }
    if (c.contains('railway') || c.contains('train') || c.contains('station') || t.contains('junction') || t.contains('station') || t.contains('railway')) {
      return Icons.train_rounded;
    }
    if (c.contains('metro') || t.contains('metro') || t.contains('subway')) {
      return Icons.directions_subway_rounded;
    }
    if (c.contains('tech') || c.contains('office') || c.contains('cyber') || t.contains('tech') || t.contains('cyber') || t.contains('park') || t.contains('tower') || t.contains('building')) {
      return Icons.business_rounded;
    }
    if (c.contains('hospital') || t.contains('hospital') || t.contains('medanta') || t.contains('apollo') || t.contains('fortis') || t.contains('aiims')) {
      return Icons.local_hospital_rounded;
    }
    if (c.contains('hotel') || t.contains('hotel') || t.contains('resort') || t.contains('marriott') || t.contains('hyatt') || t.contains('radisson')) {
      return Icons.hotel_rounded;
    }
    if (c.contains('mall') || c.contains('shop') || t.contains('mall') || t.contains('plaza') || t.contains('market') || t.contains('square')) {
      return Icons.storefront_rounded;
    }
    if (c.contains('highway') || t.contains('expressway') || t.contains('road') || t.contains('toll')) {
      return Icons.add_road_rounded;
    }
    return Icons.location_on_rounded;
  }

  /// Generates a Google Maps Static API URL for map preview widgets
  static String getStaticMapUrl({
    required double lat,
    required double lng,
    int zoom = 15,
    int width = 600,
    int height = 380,
    bool isDark = false,
    bool showMarker = true,
  }) {
    final darkStyle = isDark
        ? '&style=element:geometry%7Ccolor:0x242f3e'
          '&style=element:labels.text.stroke%7Ccolor:0x242f3e'
          '&style=element:labels.text.fill%7Ccolor:0x746855'
          '&style=feature:administrative.locality%7Celement:labels.text.fill%7Ccolor:0xd59563'
          '&style=feature:poi%7Celement:labels.text.fill%7Ccolor:0xd59563'
          '&style=feature:poi.park%7Celement:geometry%7Ccolor:0x263c3f'
          '&style=feature:road%7Celement:geometry%7Ccolor:0x38414e'
          '&style=feature:road%7Celement:geometry.stroke%7Ccolor:0x212a37'
          '&style=feature:road%7Celement:labels.text.fill%7Ccolor:0x9ca5b3'
          '&style=feature:road.highway%7Celement:geometry%7Ccolor:0x746855'
          '&style=feature:road.highway%7Celement:geometry.stroke%7Ccolor:0x1f2835'
          '&style=feature:road.highway%7Celement:labels.text.fill%7Ccolor:0xf3d19c'
          '&style=feature:transit%7Celement:geometry%7Ccolor:0x2f3948'
          '&style=feature:water%7Celement:geometry%7Ccolor:0x17263c'
          '&style=feature:water%7Celement:labels.text.fill%7Ccolor:0x515c6d'
        : '&style=feature:poi%7Cvisibility:simplified';

    return 'https://maps.googleapis.com/maps/api/staticmap'
        '?center=$lat,$lng'
        '&zoom=$zoom'
        '&size=${width}x$height'
        '&scale=2'
        '&maptype=roadmap'
        '$darkStyle'
        '${showMarker ? '&markers=color:red%7C$lat,$lng' : ''}'
        '&key=$googleMapsApiKey';
  }

  /// Generates a Google Maps Static API URL for a complete route connecting pickup, drop, and driver
  static String getStaticRouteMapUrl({
    required double pickupLat,
    required double pickupLng,
    required double dropLat,
    required double dropLng,
    double? driverLat,
    double? driverLng,
    int width = 640,
    int height = 360,
    bool isDark = false,
  }) {
    final darkStyle = isDark
        ? '&style=element:geometry%7Ccolor:0x242f3e'
          '&style=element:labels.text.stroke%7Ccolor:0x242f3e'
          '&style=element:labels.text.fill%7Ccolor:0x746855'
          '&style=feature:administrative.locality%7Celement:labels.text.fill%7Ccolor:0xd59563'
          '&style=feature:poi%7Celement:labels.text.fill%7Ccolor:0xd59563'
          '&style=feature:poi.park%7Celement:geometry%7Ccolor:0x263c3f'
          '&style=feature:road%7Celement:geometry%7Ccolor:0x38414e'
          '&style=feature:road%7Celement:geometry.stroke%7Ccolor:0x212a37'
          '&style=feature:road%7Celement:labels.text.fill%7Ccolor:0x9ca5b3'
          '&style=feature:road.highway%7Celement:geometry%7Ccolor:0x746855'
          '&style=feature:road.highway%7Celement:geometry.stroke%7Ccolor:0x1f2835'
          '&style=feature:road.highway%7Celement:labels.text.fill%7Ccolor:0xf3d19c'
          '&style=feature:transit%7Celement:geometry%7Ccolor:0x2f3948'
          '&style=feature:water%7Celement:geometry%7Ccolor:0x17263c'
          '&style=feature:water%7Celement:labels.text.fill%7Ccolor:0x515c6d'
        : '&style=feature:poi%7Cvisibility:simplified';

    String driverMarker = '';
    if (driverLat != null && driverLng != null && driverLat != 0.0 && driverLng != 0.0) {
      driverMarker = '&markers=color:blue%7Clabel:C%7C$driverLat,$driverLng';
    }

    final pathParam = '&path=color:0x2563ebff%7Cweight:5%7C$pickupLat,$pickupLng%7C$dropLat,$dropLng';

    return 'https://maps.googleapis.com/maps/api/staticmap'
        '?size=${width}x$height'
        '&scale=2'
        '&maptype=roadmap'
        '$darkStyle'
        '&markers=color:green%7Clabel:P%7C$pickupLat,$pickupLng'
        '&markers=color:red%7Clabel:D%7C$dropLat,$dropLng'
        '$driverMarker'
        '$pathParam'
        '&key=$googleMapsApiKey';
  }

  /// Primary search engine: Queries Google Places API (New) Text Search with location bias
  Future<List<LocationModel>> searchLocations(String query, {double? lat, double? lon}) async {
    final cleanQuery = query.trim();
    if (cleanQuery.isEmpty) {
      return fetchCategoryPlaces('All', lat: lat, lon: lon);
    }

    final results = <LocationModel>[];
    final seenKeys = <String>{};

    try {
      final biasLat = lat ?? 17.4435;
      final biasLon = lon ?? 78.3772;

      final body = {
        'textQuery': cleanQuery,
        'languageCode': 'en',
        'locationBias': {
          'circle': {
            'center': {
              'latitude': biasLat,
              'longitude': biasLon,
            },
            'radius': 50000.0,
          },
        },
      };

      final response = await http.post(
        Uri.parse(_placesSearchTextBase),
        headers: {
          ..._googleJsonHeaders,
          'X-Goog-FieldMask':
              'places.id,places.displayName,places.formattedAddress,places.location,places.addressComponents,places.types',
        },
        body: jsonEncode(body),
      ).timeout(const Duration(milliseconds: 3500));

      if (response.statusCode == 200) {
        final data = jsonDecode(response.body) as Map<String, dynamic>;
        final places = data['places'] as List<dynamic>? ?? [];

        for (final item in places) {
          final place = item as Map<String, dynamic>;
          final displayName = place['displayName']?['text']?.toString() ?? '';
          final formattedAddress = place['formattedAddress']?.toString() ?? displayName;

          if (displayName.isEmpty && formattedAddress.isEmpty) continue;

          final location = place['location'] as Map<String, dynamic>?;
          final pLat = (location?['latitude'] as num?)?.toDouble() ?? biasLat;
          final pLon = (location?['longitude'] as num?)?.toDouble() ?? biasLon;

          // Parse address components
          String city = '';
          String state = '';
          String postcode = '';
          final components = place['addressComponents'] as List<dynamic>? ?? [];
          for (final comp in components) {
            final types = (comp['types'] as List<dynamic>?)?.map((e) => e.toString()).toList() ?? [];
            if (types.contains('locality') || types.contains('sublocality_level_1') || types.contains('administrative_area_level_2')) {
              if (city.isEmpty) city = comp['longText']?.toString() ?? comp['shortText']?.toString() ?? '';
            }
            if (types.contains('administrative_area_level_1')) {
              state = comp['longText']?.toString() ?? comp['shortText']?.toString() ?? '';
            }
            if (types.contains('postal_code')) {
              postcode = comp['longText']?.toString() ?? comp['shortText']?.toString() ?? '';
            }
          }

          final typesList = (place['types'] as List<dynamic>?)?.map((e) => e.toString()).toList() ?? [];
          final primaryType = typesList.isNotEmpty ? typesList.first : 'SEARCH';
          final title = displayName.isNotEmpty ? displayName : formattedAddress.split(',').first.trim();

          final dedupeKey = '${title.toLowerCase()}_${city.toLowerCase()}';
          if (!seenKeys.contains(dedupeKey)) {
            seenKeys.add(dedupeKey);
            results.add(
              LocationModel(
                title: title,
                fullAddress: formattedAddress,
                latitude: pLat,
                longitude: pLon,
                city: city.isNotEmpty ? city : null,
                state: state.isNotEmpty ? state : null,
                postcode: postcode.isNotEmpty ? postcode : null,
                category: primaryType.toUpperCase(),
                icon: getIconForCategory(primaryType, title),
              ),
            );
          }
        }
      }
    } catch (e) {
      debugPrint('Google Places search error: $e');
    }

    // Fallback: If network is offline or empty results, filter curated places
    if (results.isEmpty) {
      final curated = _getCuratedFallbackPlaces();
      final qLower = cleanQuery.toLowerCase();
      return curated.where((p) => p.title.toLowerCase().contains(qLower) || p.fullAddress.toLowerCase().contains(qLower)).toList();
    }

    return results;
  }

  /// Live Category Places from Google Places API (New) dynamically biased to user coordinates or city
  Future<List<LocationModel>> fetchCategoryPlaces(String category, {double? lat, double? lon, String? cityName}) async {
    final hasUserCoords = lat != null && lon != null;
    final city = (cityName != null && cityName.trim().isNotEmpty)
        ? cityName.trim()
        : (hasUserCoords ? '' : 'Hyderabad');
    final citySuffix = city.isNotEmpty ? ' in $city' : '';

    String searchQuery;
    switch (category) {
      case 'Airports':
        searchQuery = 'international domestic airport terminal$citySuffix';
        break;
      case 'Tech Parks':
        searchQuery = 'tech park cyber park IT park business hub$citySuffix';
        break;
      case 'Railway Stations':
        searchQuery = 'railway station train junction terminal$citySuffix';
        break;
      case 'Metro Hubs':
        searchQuery = 'metro station rapid transit station$citySuffix';
        break;
      case 'Commercial Hubs':
        searchQuery = 'shopping mall commercial center market$citySuffix';
        break;
      case 'Hospitals':
        searchQuery = 'super speciality hospital medical center$citySuffix';
        break;
      case 'Hotels':
        searchQuery = 'luxury hotel 5 star resort inn$citySuffix';
        break;
      default:
        searchQuery = 'popular transit hubs tech parks airports railway stations$citySuffix';
        break;
    }

    final results = <LocationModel>[];
    final seenKeys = <String>{};
    final biasLat = lat ?? 17.4435;
    final biasLon = lon ?? 78.3772;

    try {
      final body = {
        'textQuery': searchQuery,
        'languageCode': 'en',
        'locationBias': {
          'circle': {
            'center': {
              'latitude': biasLat,
              'longitude': biasLon,
            },
            'radius': 35000.0,
          },
        },
      };

      final response = await http.post(
        Uri.parse(_placesSearchTextBase),
        headers: {
          ..._googleJsonHeaders,
          'X-Goog-FieldMask':
              'places.id,places.displayName,places.formattedAddress,places.location,places.addressComponents,places.types',
        },
        body: jsonEncode(body),
      ).timeout(const Duration(milliseconds: 3500));

      if (response.statusCode == 200) {
        final data = jsonDecode(response.body) as Map<String, dynamic>;
        final places = data['places'] as List<dynamic>? ?? [];

        for (final item in places) {
          final place = item as Map<String, dynamic>;
          final displayName = place['displayName']?['text']?.toString() ?? '';
          final formattedAddress = place['formattedAddress']?.toString() ?? displayName;

          if (displayName.isEmpty && formattedAddress.isEmpty) continue;

          final location = place['location'] as Map<String, dynamic>?;
          final pLat = (location?['latitude'] as num?)?.toDouble() ?? biasLat;
          final pLon = (location?['longitude'] as num?)?.toDouble() ?? biasLon;

          // Parse address components
          String city = '';
          String state = '';
          String postcode = '';
          final components = place['addressComponents'] as List<dynamic>? ?? [];
          for (final comp in components) {
            final types = (comp['types'] as List<dynamic>?)?.map((e) => e.toString()).toList() ?? [];
            if (types.contains('locality') || types.contains('sublocality_level_1') || types.contains('administrative_area_level_2')) {
              if (city.isEmpty) city = comp['longText']?.toString() ?? comp['shortText']?.toString() ?? '';
            }
            if (types.contains('administrative_area_level_1')) {
              state = comp['longText']?.toString() ?? comp['shortText']?.toString() ?? '';
            }
            if (types.contains('postal_code')) {
              postcode = comp['longText']?.toString() ?? comp['shortText']?.toString() ?? '';
            }
          }

          final title = displayName.isNotEmpty ? displayName : formattedAddress.split(',').first.trim();
          final dedupeKey = title.toLowerCase();

          if (!seenKeys.contains(dedupeKey)) {
            seenKeys.add(dedupeKey);
            results.add(
              LocationModel(
                title: title,
                fullAddress: formattedAddress,
                latitude: pLat,
                longitude: pLon,
                city: city.isNotEmpty ? city : cityName,
                state: state.isNotEmpty ? state : null,
                postcode: postcode.isNotEmpty ? postcode : null,
                category: category,
                icon: getIconForCategory(category, title),
              ),
            );
          }
        }
      }
    } catch (e) {
      debugPrint('Google Places category fetch error: $e');
    }

    if (results.isEmpty) {
      return _getCuratedCategoryPlaces(category);
    }

    return results;
  }

  /// Live Reverse Geocoding via Google Geocoding API with Web CORS support and OSM fallback
  Future<LocationModel> reverseGeocode(double lat, double lng) async {
    try {
      final uri = Uri.parse('$_geocodeBase?latlng=$lat,$lng&key=$googleMapsApiKey');
      final headers = kIsWeb ? <String, String>{} : _googleAndroidHeaders;
      final response = await http.get(uri, headers: headers).timeout(const Duration(milliseconds: 3500));

      if (response.statusCode == 200) {
        final data = jsonDecode(response.body) as Map<String, dynamic>;
        if (data['status'] == 'OK' && data['results'] != null && (data['results'] as List).isNotEmpty) {
          final first = data['results'][0] as Map<String, dynamic>;
          final formattedAddress = first['formatted_address'] as String? ?? 'Pinned Location';
          final parts = formattedAddress.split(',');
          final title = parts.isNotEmpty ? parts[0].trim() : 'Pinned Location';

          String city = '';
          String state = '';
          String postcode = '';
          final components = first['address_components'] as List<dynamic>? ?? [];
          for (final comp in components) {
            final types = (comp['types'] as List<dynamic>?)?.map((e) => e.toString()).toList() ?? [];
            if (types.contains('locality') || types.contains('sublocality_level_1') || types.contains('administrative_area_level_2')) {
              if (city.isEmpty) city = comp['long_name']?.toString() ?? comp['short_name']?.toString() ?? '';
            }
            if (types.contains('administrative_area_level_1')) {
              state = comp['long_name']?.toString() ?? comp['short_name']?.toString() ?? '';
            }
            if (types.contains('postal_code')) {
              postcode = comp['long_name']?.toString() ?? comp['short_name']?.toString() ?? '';
            }
          }

          return LocationModel(
            title: title,
            fullAddress: formattedAddress,
            latitude: lat,
            longitude: lng,
            city: city.isNotEmpty ? city : null,
            state: state.isNotEmpty ? state : null,
            postcode: postcode.isNotEmpty ? postcode : null,
            category: 'PINNED',
            icon: Icons.pin_drop_rounded,
          );
        }
      }
    } catch (e) {
      debugPrint('Google Geocode error: $e');
    }

    // Fallback: OpenStreetMap Nominatim for Web or network failure
    try {
      final osmUri = Uri.parse('https://nominatim.openstreetmap.org/reverse?format=json&lat=$lat&lon=$lng&zoom=18&addressdetails=1');
      final osmRes = await http.get(osmUri, headers: {'User-Agent': 'AdhocX-App/1.0'}).timeout(const Duration(seconds: 3));
      if (osmRes.statusCode == 200) {
        final osmData = jsonDecode(osmRes.body) as Map<String, dynamic>;
        final displayName = osmData['display_name'] as String? ?? 'Current Location';
        final addr = osmData['address'] as Map<String, dynamic>? ?? {};
        final road = addr['road'] ?? addr['suburb'] ?? addr['neighbourhood'] ?? addr['subdivision'] ?? '';
        final city = addr['city'] ?? addr['town'] ?? addr['village'] ?? addr['county'] ?? 'Hyderabad';
        final state = addr['state'] ?? 'Telangana';
        final postcode = addr['postcode'] ?? '';
        final title = road.toString().isNotEmpty ? road.toString() : displayName.split(',').first.trim();

        return LocationModel(
          title: title,
          fullAddress: displayName,
          latitude: lat,
          longitude: lng,
          city: city.toString(),
          state: state.toString(),
          postcode: postcode.toString(),
          category: 'PINNED',
          icon: Icons.my_location_rounded,
        );
      }
    } catch (_) {}

    return LocationModel(
      title: 'Pinned Location (${lat.toStringAsFixed(4)}, ${lng.toStringAsFixed(4)})',
      fullAddress: 'Lat: ${lat.toStringAsFixed(5)}, Lng: ${lng.toStringAsFixed(5)}',
      latitude: lat,
      longitude: lng,
      category: 'PINNED',
      icon: Icons.pin_drop_rounded,
    );
  }

  /// Recent Searches Storage (Local Persistence via SharedPreferences)
  Future<List<LocationModel>> getRecentLocations() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final list = prefs.getStringList(_recentStorageKey);
      if (list != null && list.isNotEmpty) {
        return list.map((item) => LocationModel.fromJson(item)).toList();
      }
    } catch (e) {
      debugPrint('Error loading recent locations: $e');
    }
    // Return curated recent defaults if storage is empty
    return _getCuratedFallbackPlaces().take(4).toList();
  }

  Future<void> saveRecentLocation(LocationModel location) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final currentList = prefs.getStringList(_recentStorageKey) ?? [];

      // Deduplicate
      currentList.removeWhere((item) {
        try {
          final m = jsonDecode(item) as Map<String, dynamic>;
          return (m['title'] == location.title && m['city'] == location.city);
        } catch (_) {
          return false;
        }
      });

      // Insert at the beginning
      currentList.insert(0, location.toJson());

      // Limit to 10 recents
      if (currentList.length > 10) {
        currentList.removeRange(10, currentList.length);
      }

      await prefs.setStringList(_recentStorageKey, currentList);
    } catch (e) {
      debugPrint('Error saving recent location: $e');
    }
  }

  Future<void> clearRecentLocations() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove(_recentStorageKey);
    } catch (e) {
      debugPrint('Error clearing recent locations: $e');
    }
  }

  /// Curated Fast Fallback Dataset (Google Maps Verified Locations in Hyderabad / Telangana)
  List<LocationModel> _getCuratedFallbackPlaces() {
    return const [
      LocationModel(
        title: 'Cyber Towers',
        fullAddress: 'Hitech City Main Rd, Patrika Nagar, HITEC City, Hyderabad, Telangana 500081',
        latitude: 17.4504,
        longitude: 78.3808,
        city: 'Hyderabad',
        state: 'Telangana',
        postcode: '500081',
        category: 'Tech Parks',
        icon: Icons.business_rounded,
      ),
      LocationModel(
        title: 'Raheja Mindspace IT Park',
        fullAddress: 'Building No. 12B, Mindspace, HITEC City, Madhapur, Hyderabad, Telangana 500081',
        latitude: 17.4399,
        longitude: 78.3800,
        city: 'Hyderabad',
        state: 'Telangana',
        postcode: '500081',
        category: 'Tech Parks',
        icon: Icons.business_rounded,
      ),
      LocationModel(
        title: 'Kokapet SEZ (GAR Infobahn)',
        fullAddress: 'GAR Infobahn, Kokapet, Gandipet, Hyderabad, Telangana 500075',
        latitude: 17.4086,
        longitude: 78.3304,
        city: 'Hyderabad',
        state: 'Telangana',
        postcode: '500075',
        category: 'Tech Parks',
        icon: Icons.business_rounded,
      ),
      LocationModel(
        title: 'Financial District (Waverock)',
        fullAddress: 'Nanakramguda, Gachibowli, Hyderabad, Telangana 500032',
        latitude: 17.4195,
        longitude: 78.3420,
        city: 'Hyderabad',
        state: 'Telangana',
        postcode: '500032',
        category: 'Tech Parks',
        icon: Icons.business_rounded,
      ),
      LocationModel(
        title: 'Rajiv Gandhi International Airport (RGIA)',
        fullAddress: 'Shamshabad, Hyderabad, Telangana 500409',
        latitude: 17.2403,
        longitude: 78.4294,
        city: 'Hyderabad',
        state: 'Telangana',
        postcode: '500409',
        category: 'Airports',
        icon: Icons.local_airport_rounded,
      ),
      LocationModel(
        title: 'Begumpet Airport',
        fullAddress: 'Begumpet Airport Road, Prakash Nagar, Begumpet, Hyderabad, Telangana 500016',
        latitude: 17.4531,
        longitude: 78.4676,
        city: 'Hyderabad',
        state: 'Telangana',
        postcode: '500016',
        category: 'Airports',
        icon: Icons.local_airport_rounded,
      ),
      LocationModel(
        title: 'Secunderabad Railway Station',
        fullAddress: 'Station Road, Railway Colony, Secunderabad, Telangana 500003',
        latitude: 17.4338,
        longitude: 78.5015,
        city: 'Secunderabad',
        state: 'Telangana',
        postcode: '500003',
        category: 'Railway Stations',
        icon: Icons.train_rounded,
      ),
      LocationModel(
        title: 'Hyderabad Deccan Railway Station (Nampally)',
        fullAddress: 'Red Hills, Nampally, Hyderabad, Telangana 500001',
        latitude: 17.3926,
        longitude: 78.4697,
        city: 'Hyderabad',
        state: 'Telangana',
        postcode: '500001',
        category: 'Railway Stations',
        icon: Icons.train_rounded,
      ),
      LocationModel(
        title: 'Raidurg Metro Station',
        fullAddress: 'Mindspace Junction, HITEC City, Hyderabad, Telangana 500081',
        latitude: 17.4402,
        longitude: 78.3758,
        city: 'Hyderabad',
        state: 'Telangana',
        postcode: '500081',
        category: 'Metro Hubs',
        icon: Icons.directions_subway_rounded,
      ),
      LocationModel(
        title: 'Hitec City Metro Station',
        fullAddress: 'Hitech City Rd, Cyber Towers, HITEC City, Hyderabad, Telangana 500081',
        latitude: 17.4500,
        longitude: 78.3820,
        city: 'Hyderabad',
        state: 'Telangana',
        postcode: '500081',
        category: 'Metro Hubs',
        icon: Icons.directions_subway_rounded,
      ),
      LocationModel(
        title: 'Inorbit Mall Cyberabad',
        fullAddress: 'APIIC Software Layout, Mindspace, Madhapur, Hyderabad, Telangana 500081',
        latitude: 17.4343,
        longitude: 78.3868,
        city: 'Hyderabad',
        state: 'Telangana',
        postcode: '500081',
        category: 'Commercial Hubs',
        icon: Icons.storefront_rounded,
      ),
      LocationModel(
        title: 'Sarath City Capital Mall',
        fullAddress: 'Gachibowli - Miyapur Rd, Whitefields, Kondapur, Hyderabad, Telangana 500084',
        latitude: 17.4578,
        longitude: 78.3638,
        city: 'Hyderabad',
        state: 'Telangana',
        postcode: '500084',
        category: 'Commercial Hubs',
        icon: Icons.storefront_rounded,
      ),
      LocationModel(
        title: 'AIG Hospitals (Gachibowli)',
        fullAddress: '1-66/AIG/2 to 5, Mindspace Rd, Gachibowli, Hyderabad, Telangana 500032',
        latitude: 17.4427,
        longitude: 78.3619,
        city: 'Hyderabad',
        state: 'Telangana',
        postcode: '500032',
        category: 'Hospitals',
        icon: Icons.local_hospital_rounded,
      ),
      LocationModel(
        title: 'Apollo Hospitals (Jubilee Hills)',
        fullAddress: 'Road No. 72, Opposite Bharatiya Vidya Bhavan, Jubilee Hills, Hyderabad, Telangana 500033',
        latitude: 17.4184,
        longitude: 78.4111,
        city: 'Hyderabad',
        state: 'Telangana',
        postcode: '500033',
        category: 'Hospitals',
        icon: Icons.local_hospital_rounded,
      ),
      LocationModel(
        title: 'ITC Kohenur, a Luxury Collection Hotel',
        fullAddress: 'Plot No. 5, Survey No. 83/1, Hyderabad Knowledge City, Madhapur, Hyderabad, Telangana 500081',
        latitude: 17.4336,
        longitude: 78.3827,
        city: 'Hyderabad',
        state: 'Telangana',
        postcode: '500081',
        category: 'Hotels',
        icon: Icons.hotel_rounded,
      ),
    ];
  }

  List<LocationModel> _getCuratedCategoryPlaces(String category) {
    final all = _getCuratedFallbackPlaces();
    if (category == 'All') return all;
    final filtered = all.where((p) => p.category == category).toList();
    return filtered.isNotEmpty ? filtered : all;
  }

  /// Real-time road distance and ETA calculation using Google Routes API (New)
  Future<RoadRouteResult> calculateRoadRoute({
    required double startLat,
    required double startLng,
    required double endLat,
    required double endLng,
    List<({double latitude, double longitude})> waypoints = const [],
  }) async {
    if (startLat == 0.0 || startLng == 0.0 || endLat == 0.0 || endLng == 0.0 ||
        (waypoints.isEmpty && startLat == endLat && startLng == endLng)) {
      return const RoadRouteResult(
        distanceKm: 0.0,
        durationMinutes: 0,
        formattedDistance: '0 km',
        formattedEta: '0 mins',
      );
    }

    try {
      final validWaypoints = waypoints
          .where((w) => w.latitude != 0.0 && w.longitude != 0.0)
          .toList();
      final body = <String, dynamic>{
        'origin': {
          'location': {
            'latLng': {
              'latitude': startLat,
              'longitude': startLng,
            },
          },
        },
        'destination': {
          'location': {
            'latLng': {
              'latitude': endLat,
              'longitude': endLng,
            },
          },
        },
        if (validWaypoints.isNotEmpty)
          'intermediates': validWaypoints
              .map((w) => {
                    'location': {
                      'latLng': {
                        'latitude': w.latitude,
                        'longitude': w.longitude,
                      },
                    },
                  })
              .toList(),
        'travelMode': 'DRIVE',
        'routingPreference': 'TRAFFIC_AWARE',
        if (validWaypoints.isEmpty) 'computeAlternativeRoutes': true,
        'routeModifiers': {
          'avoidTolls': true,
        },
      };

      Future<http.Response> query(Map<String, dynamic> payload) => http
          .post(
            Uri.parse(_routesBase),
            headers: {
              ..._googleJsonHeaders,
              'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration,routes.description',
            },
            body: jsonEncode(payload),
          )
          .timeout(const Duration(seconds: 5));

      var response = await query(body);
      List<dynamic>? routes;
      if (response.statusCode == 200) {
        final data = jsonDecode(response.body) as Map<String, dynamic>;
        routes = data['routes'] as List<dynamic>?;
      }
      // Fallback to standard routes only if no toll-free route exists
      if (routes == null || routes.isEmpty) {
        final fallbackBody = Map<String, dynamic>.from(body)..['routeModifiers'] = {'avoidTolls': false};
        response = await query(fallbackBody);
        if (response.statusCode == 200) {
          final data = jsonDecode(response.body) as Map<String, dynamic>;
          routes = data['routes'] as List<dynamic>?;
        }
      }

      if (routes != null && routes.isNotEmpty) {
        Map<String, dynamic>? shortest;
        double shortestMeters = double.infinity;
        for (final r in routes) {
          if (r is! Map) continue;
          final m = (r['distanceMeters'] as num?)?.toDouble() ?? 0.0;
          if (m > 0 && m < shortestMeters) {
            shortestMeters = m;
            shortest = Map<String, dynamic>.from(r);
          }
        }
        final route = shortest ?? (routes[0] as Map<String, dynamic>);
        final distanceMeters = (route['distanceMeters'] as num?)?.toDouble() ?? 0.0;
        final durationRaw = route['duration']?.toString() ?? '0s';
        final durationSeconds = double.tryParse(durationRaw.replaceAll('s', '')) ?? 0.0;

        if (distanceMeters > 0) {
          return RoadRouteResult.fromMetersAndSeconds(distanceMeters, durationSeconds, isAccurate: true);
        }
      }
    } catch (e) {
      debugPrint('Google Routes API error: $e');
    }

    // Fallback: Haversine distance * 1.28x Indian road network curvature factor
    final legPoints = <({double latitude, double longitude})>[
      (latitude: startLat, longitude: startLng),
      ...waypoints.where((w) => w.latitude != 0.0 && w.longitude != 0.0),
      (latitude: endLat, longitude: endLng),
    ];
    double totalKm = 0.0;
    for (int i = 1; i < legPoints.length; i++) {
      totalKm += _calculateHaversineKm(
            legPoints[i - 1].latitude,
            legPoints[i - 1].longitude,
            legPoints[i].latitude,
            legPoints[i].longitude,
          ) *
          1.28;
    }
    final fallbackMins = (totalKm * 2.2).round().clamp(5, 600);
    return RoadRouteResult.fromMetersAndSeconds(totalKm * 1000.0, fallbackMins * 60.0, isAccurate: false);
  }

  /// Fetches 2–3 alternative toll-free driving routes via Google Routes API (`computeRoutes`),
  /// sorted strictly by shortest distance ascending so index 0 is ALWAYS the shortest route.
  /// When [waypoints] are provided, computes the multi-stop route across all intermediates.
  /// Automatically falls back to toll-allowed routes only if no toll-free route exists.
  Future<List<RouteOption>> fetchAlternativeRoutes({
    required double startLat,
    required double startLng,
    required double endLat,
    required double endLng,
    List<({double latitude, double longitude})> waypoints = const [],
    bool avoidTolls = true,
  }) async {
    if (startLat == 0.0 || startLng == 0.0 || endLat == 0.0 || endLng == 0.0) return const [];
    final validWaypoints = waypoints
        .where((w) => w.latitude != 0.0 && w.longitude != 0.0)
        .toList();

    Future<List<Map<String, dynamic>>> requestRoutes(bool noTolls) async {
      final body = <String, dynamic>{
        'origin': {'location': {'latLng': {'latitude': startLat, 'longitude': startLng}}},
        'destination': {'location': {'latLng': {'latitude': endLat, 'longitude': endLng}}},
        if (validWaypoints.isNotEmpty)
          'intermediates': validWaypoints
              .map((w) => {
                    'location': {
                      'latLng': {'latitude': w.latitude, 'longitude': w.longitude},
                    },
                  })
              .toList(),
        'travelMode': 'DRIVE',
        'routingPreference': 'TRAFFIC_AWARE',
        if (validWaypoints.isEmpty) 'computeAlternativeRoutes': true,
        'routeModifiers': {'avoidTolls': noTolls},
        'polylineQuality': 'OVERVIEW',
      };
      final response = await http
          .post(
            Uri.parse(_routesBase),
            headers: {
              ..._googleJsonHeaders,
              'X-Goog-FieldMask':
                  'routes.distanceMeters,routes.duration,routes.description,routes.polyline.encodedPolyline',
            },
            body: jsonEncode(body),
          )
          .timeout(const Duration(seconds: 7));
      if (response.statusCode != 200) {
        debugPrint('Google Routes API (alternatives) HTTP ${response.statusCode}');
        return const [];
      }
      final raw = (jsonDecode(response.body) as Map<String, dynamic>)['routes'] as List<dynamic>?;
      if (raw == null || raw.isEmpty) return const [];
      return raw.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
    }

    try {
      var effectiveAvoidTolls = avoidTolls;
      var rawRoutes = await requestRoutes(avoidTolls);
      if (rawRoutes.isEmpty && avoidTolls) {
        effectiveAvoidTolls = false;
        rawRoutes = await requestRoutes(false);
      }
      if (rawRoutes.isEmpty) return const [];

      // Parse valid routes & deduplicate near-identical polylines/distances
      final parsed = <RouteOption>[];
      for (final r in rawRoutes) {
        final distM = (r['distanceMeters'] as num?)?.toDouble() ?? 0.0;
        if (distM <= 0) continue;
        final encoded = (r['polyline'] as Map?)?['encodedPolyline']?.toString() ?? '';
        final durSec = double.tryParse((r['duration']?.toString() ?? '0s').replaceAll('s', '')) ?? 0.0;
        final desc = (r['description']?.toString() ?? '').trim();
        parsed.add(
          RouteOption.fromRaw(
            index: parsed.length,
            summary: desc,
            distanceMeters: distM,
            durationSeconds: durSec,
            encodedPolyline: encoded,
            avoidTolls: effectiveAvoidTolls,
            isShortest: false,
          ),
        );
      }

      if (parsed.isEmpty) return const [];

      // Always sort by shortest road distance ascending
      parsed.sort((a, b) => a.distanceMeters.compareTo(b.distanceMeters));

      // Keep top 3 routes and tag index 0 as shortest
      final limited = parsed.take(3).toList();
      return List<RouteOption>.generate(limited.length, (i) {
        final r = limited[i];
        return RouteOption(
          index: i,
          summary: r.summary.isNotEmpty ? r.summary : 'Route ${i + 1}',
          distanceMeters: r.distanceMeters,
          distanceKm: r.distanceKm,
          durationSeconds: r.durationSeconds,
          durationMinutes: r.durationMinutes,
          formattedDistance: r.formattedDistance,
          formattedEta: r.formattedEta,
          encodedPolyline: r.encodedPolyline,
          avoidTolls: r.avoidTolls,
          isShortest: i == 0,
        );
      });
    } catch (e) {
      debugPrint('Google Routes API (alternatives) error: $e');
      return const [];
    }
  }

  /// Road geometry + ETA for the live trip map (Routes API `computeRoutes`, encoded polyline).
  /// Uses toll-free alternative routing and selects the shortest road path.
  /// Returns null on any failure so the map simply draws no route line (it never invents one).
  Future<RoutePath?> fetchRoutePath({
    required double startLat,
    required double startLng,
    required double endLat,
    required double endLng,
  }) async {
    if (startLat == 0.0 || startLng == 0.0 || endLat == 0.0 || endLng == 0.0) return null;
    try {
      final options = await fetchAlternativeRoutes(
        startLat: startLat,
        startLng: startLng,
        endLat: endLat,
        endLng: endLng,
        avoidTolls: true,
      );
      if (options.isEmpty) return null;
      final shortest = options.first;
      if (shortest.encodedPolyline.isEmpty) return null;
      return RoutePath(
        encodedPolyline: shortest.encodedPolyline,
        distanceMeters: shortest.distanceMeters,
        durationSeconds: shortest.durationSeconds,
      );
    } catch (e) {
      debugPrint('Google Routes API (path) error: $e');
      return null;
    }
  }

  static double estimateRoadDistanceKm(double lat1, double lon1, double lat2, double lon2) {
    if (lat1 == 0.0 || lon1 == 0.0 || lat2 == 0.0 || lon2 == 0.0 || (lat1 == lat2 && lon1 == lon2)) {
      return 0.0;
    }
    const double p = 0.017453292519943295; // Math.PI / 180
    final dLat = (lat2 - lat1) * p;
    final dLon = (lon2 - lon1) * p;
    final a = math.sin(dLat / 2) * math.sin(dLat / 2) +
        math.cos(lat1 * p) * math.cos(lat2 * p) * math.sin(dLon / 2) * math.sin(dLon / 2);
    final c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a));
    const double earthRadiusKm = 6371.0;
    final directKm = earthRadiusKm * c;
    return (directKm * 1.28 * 10).round() / 10.0;
  }

  static int estimateRoadEtaMinutes(double distanceKm) {
    if (distanceKm <= 0) return 0;
    return (distanceKm * 2.2).round().clamp(5, 600);
  }

  double _calculateHaversineKm(double lat1, double lon1, double lat2, double lon2) {
    const double p = 0.017453292519943295; // Math.PI / 180
    final dLat = (lat2 - lat1) * p;
    final dLon = (lon2 - lon1) * p;
    final a = math.sin(dLat / 2) * math.sin(dLat / 2) +
        math.cos(lat1 * p) * math.cos(lat2 * p) * math.sin(dLon / 2) * math.sin(dLon / 2);
    final c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a));
    const double earthRadiusKm = 6371.0;
    final d = earthRadiusKm * c;
    return d > 0 ? d : 5.0;
  }
}

/// Road route geometry for drawing on the map.
class RoutePath {
  const RoutePath({required this.encodedPolyline, required this.distanceMeters, required this.durationSeconds});
  final String encodedPolyline;
  final double distanceMeters;
  final double durationSeconds;
}

/// Selectable driving route option returned by Google Routes API (`computeAlternativeRoutes: true`).
class RouteOption {
  final int index;
  final String summary;
  final double distanceMeters;
  final double distanceKm;
  final double durationSeconds;
  final int durationMinutes;
  final String formattedDistance;
  final String formattedEta;
  final String encodedPolyline;
  final bool avoidTolls;
  final bool isShortest;

  const RouteOption({
    required this.index,
    required this.summary,
    required this.distanceMeters,
    required this.distanceKm,
    required this.durationSeconds,
    required this.durationMinutes,
    required this.formattedDistance,
    required this.formattedEta,
    required this.encodedPolyline,
    this.avoidTolls = true,
    this.isShortest = false,
  });

  factory RouteOption.fromRaw({
    required int index,
    required String summary,
    required double distanceMeters,
    required double durationSeconds,
    required String encodedPolyline,
    bool avoidTolls = true,
    bool isShortest = false,
  }) {
    final km = distanceMeters / 1000.0;
    final mins = (durationSeconds / 60.0).round().clamp(1, 1440);
    final distStr = km < 1 ? '${distanceMeters.round()} m' : '${km.toStringAsFixed(1)} km';
    final etaStr = mins < 60 ? '$mins mins' : '${mins ~/ 60}h ${mins % 60}m';
    return RouteOption(
      index: index,
      summary: summary,
      distanceMeters: distanceMeters,
      distanceKm: km,
      durationSeconds: durationSeconds,
      durationMinutes: mins,
      formattedDistance: distStr,
      formattedEta: etaStr,
      encodedPolyline: encodedPolyline,
      avoidTolls: avoidTolls,
      isShortest: isShortest,
    );
  }

  static String _normSummary(String? raw) => (raw ?? '')
      .trim()
      .toLowerCase()
      .replaceFirst(RegExp(r'^via\s+'), '')
      .replaceAll(RegExp(r'\s+'), ' ');

  /// Matches a previously selected route option by road summary and/or distance tolerance,
  /// returning index `0` (shortest) when no hint is provided or none match.
  static int findMatchingAlternativeIndex(
    List<RouteOption> options, {
    int? targetDistanceMeters,
    String? targetSummary,
  }) {
    if (options.isEmpty) return 0;
    final normTargetSummary = _normSummary(targetSummary);
    if ((targetDistanceMeters == null || targetDistanceMeters <= 0) && normTargetSummary.isEmpty) {
      return 0;
    }

    int bestIdx = 0;
    int bestTier = -1;
    double bestDiff = double.infinity;
    final tol = targetDistanceMeters != null && targetDistanceMeters > 0
        ? (targetDistanceMeters * 0.05).clamp(500.0, 5000.0)
        : double.infinity;

    for (var i = 0; i < options.length; i++) {
      final opt = options[i];
      final diff =
          targetDistanceMeters != null && targetDistanceMeters > 0 ? (opt.distanceMeters - targetDistanceMeters).abs() : 0.0;
      if (diff > tol) continue;

      final optNorm = _normSummary(opt.summary);
      int tier = 0;
      if (normTargetSummary.isNotEmpty && optNorm.isNotEmpty) {
        if (optNorm == normTargetSummary) {
          tier = 2;
        } else if (optNorm.contains(normTargetSummary) || normTargetSummary.contains(optNorm)) {
          tier = 1;
        }
      }
      if (tier > bestTier || (tier == bestTier && diff < bestDiff)) {
        bestIdx = i;
        bestTier = tier;
        bestDiff = diff;
      }
    }
    return bestTier >= 0 ? bestIdx : 0;
  }
}

/// Result of a Google Maps road routing computation
class RoadRouteResult {
  final double distanceKm;
  final int durationMinutes;
  final String formattedDistance;
  final String formattedEta;
  final bool isAccurateRoad;

  const RoadRouteResult({
    required this.distanceKm,
    required this.durationMinutes,
    required this.formattedDistance,
    required this.formattedEta,
    this.isAccurateRoad = true,
  });

  factory RoadRouteResult.fromMetersAndSeconds(double distanceMeters, double durationSeconds, {bool isAccurate = true}) {
    final km = (distanceMeters / 1000.0);
    final mins = (durationSeconds / 60.0).round();
    final String distStr = km < 1 ? '${(km * 1000).round()} m' : '${km.toStringAsFixed(1)} km';
    final String etaStr = mins < 60 ? '$mins mins' : '${mins ~/ 60}h ${mins % 60}m';
    return RoadRouteResult(
      distanceKm: km,
      durationMinutes: mins,
      formattedDistance: distStr,
      formattedEta: etaStr,
      isAccurateRoad: isAccurate,
    );
  }
}
