import 'dart:convert';
import 'dart:io' show Platform;
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:permission_handler/permission_handler.dart';
import 'package:geolocator/geolocator.dart';

/// Centralized Permission Service for AdhocX Vendor App.
class PermissionService {
  PermissionService._();
  static final PermissionService instance = PermissionService._();

  static const MethodChannel _foregroundChannel =
      MethodChannel('com.adhocx.vendor/foreground');

  Future<Map<String, bool>> requestAllEssentialPermissions() async {
    if (kIsWeb) {
      return {'location': true, 'notification': true, 'camera': true};
    }

    final results = <String, bool>{};
    results['location'] = await isLocationPermissionGranted();
    results['notification'] = await requestNotificationPermission();
    results['camera'] = false;
    return results;
  }

  Future<bool> requestLocationPermission() async {
    if (kIsWeb) return true;

    try {
      final status = await Permission.locationWhenInUse.request();
      if (status.isDenied || status.isPermanentlyDenied) {
        debugPrint('📍 [PermissionService] Location WhenInUse denied: $status');
        return false;
      }

      final serviceEnabled = await Geolocator.isLocationServiceEnabled();
      if (!serviceEnabled) {
        return await requestEnableGps();
      }

      return true;
    } catch (e) {
      debugPrint('📍 [PermissionService] Location permission error: $e');
      return false;
    }
  }

  Future<bool> requestEnableGps() async {
    if (kIsWeb) return true;
    try {
      final alreadyEnabled = await Geolocator.isLocationServiceEnabled();
      if (alreadyEnabled) return true;

      if (Platform.isAndroid) {
        try {
          final enabled =
              await _foregroundChannel.invokeMethod<bool>('requestEnableGps');
          if (enabled == true) {
            return true;
          }
          return await Geolocator.isLocationServiceEnabled();
        } catch (e) {
          debugPrint('📍 [PermissionService] Native requestEnableGps fallback: $e');
        }
      }

      await Geolocator.openLocationSettings();
      return await Geolocator.isLocationServiceEnabled();
    } catch (e) {
      debugPrint('📍 [PermissionService] requestEnableGps error: $e');
      return false;
    }
  }

  Future<bool> openLocationSettings() async {
    if (kIsWeb) return false;
    try {
      return await Geolocator.openLocationSettings();
    } catch (_) {
      return false;
    }
  }

  Future<bool> requestNotificationPermission() async {
    if (kIsWeb) return true;

    try {
      final status = await Permission.notification.request();
      return status.isGranted || status.isProvisional;
    } catch (e) {
      return true;
    }
  }

  Future<bool> requestCameraPermission() async {
    if (kIsWeb) return true;

    try {
      final status = await Permission.camera.request();
      return status.isGranted;
    } catch (e) {
      return false;
    }
  }

  Future<bool> isLocationPermissionGranted() async {
    try {
      final permission = await Geolocator.checkPermission();
      return permission == LocationPermission.always ||
          permission == LocationPermission.whileInUse;
    } catch (_) {
      if (kIsWeb) return true;
      try {
        final status = await Permission.locationWhenInUse.status;
        return status.isGranted;
      } catch (_) {
        return false;
      }
    }
  }

  Future<bool> isLocationServiceEnabled() async {
    if (kIsWeb) return true;
    try {
      return await Geolocator.isLocationServiceEnabled();
    } catch (_) {
      return true;
    }
  }

  /// Get current device GPS position — FOR MAP CENTERING / ADDRESS PICKING ONLY.
  Future<Position?> getCurrentPosition({bool requestIfDenied = true}) async {
    try {
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied && requestIfDenied) {
        permission = await Geolocator.requestPermission();
      }

      if (permission == LocationPermission.whileInUse ||
          permission == LocationPermission.always) {
        Position? lastPosition;
        if (!kIsWeb) {
          try {
            lastPosition = await Geolocator.getLastKnownPosition();
          } catch (_) {}
        }

        try {
          return await Geolocator.getCurrentPosition(
            locationSettings: LocationSettings(
              accuracy: kIsWeb ? LocationAccuracy.medium : LocationAccuracy.high,
              timeLimit: Duration(seconds: kIsWeb ? 8 : 6),
            ),
          );
        } catch (_) {
          if (lastPosition != null) return lastPosition;
        }
      }
    } catch (e) {
      debugPrint('📍 [PermissionService] getCurrentPosition error: $e');
    }

    try {
      final ipRes = await http
          .get(Uri.parse('http://ip-api.com/json'))
          .timeout(const Duration(seconds: 3));
      if (ipRes.statusCode == 200) {
        final data = jsonDecode(ipRes.body) as Map<String, dynamic>;
        if (data['status'] == 'success') {
          final lat = (data['lat'] as num).toDouble();
          final lon = (data['lon'] as num).toDouble();
          return Position(
            latitude: lat,
            longitude: lon,
            timestamp: DateTime.now(),
            accuracy: 1000.0,
            altitude: 0.0,
            altitudeAccuracy: 0.0,
            heading: 0.0,
            headingAccuracy: 0.0,
            speed: 0.0,
            speedAccuracy: 0.0,
          );
        }
      }
    } catch (_) {}

    return Position(
      latitude: 17.4435,
      longitude: 78.3772,
      timestamp: DateTime.now(),
      accuracy: 5000.0,
      altitude: 0.0,
      altitudeAccuracy: 0.0,
      heading: 0.0,
      headingAccuracy: 0.0,
      speed: 0.0,
      speedAccuracy: 0.0,
    );
  }
}
