import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

class EmployeeAddress {
  final String houseNumber;
  final String building;
  final String locality;
  final String landmark;
  final String city;
  final String state;
  final String pinCode;
  final String additionalDetails;

  const EmployeeAddress({
    this.houseNumber = '',
    this.building = '',
    this.locality = '',
    this.landmark = '',
    this.city = '',
    this.state = '',
    this.pinCode = '',
    this.additionalDetails = '',
  });

  factory EmployeeAddress.initial() => const EmployeeAddress();

  String get fullAddress => [
        houseNumber,
        building,
        locality,
        landmark,
        city,
        state,
        pinCode,
      ].where((value) => value.trim().isNotEmpty).join(', ');

  Map<String, dynamic> toJson() => {
        'houseNumber': houseNumber,
        'building': building,
        'locality': locality,
        'landmark': landmark,
        'city': city,
        'state': state,
        'pinCode': pinCode,
        'additionalDetails': additionalDetails,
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
        latitude: (json['latitude'] is num)
            ? (json['latitude'] as num).toDouble()
            : null,
        longitude: (json['longitude'] is num)
            ? (json['longitude'] as num).toDouble()
            : null,
      );
}

class EmployeeFeatureProvider extends ChangeNotifier {
  static const _pickupKey = 'employee_feature_pickup_v1';
  static const _notificationKey = 'employee_feature_notifications_v1';

  final SharedPreferences? _preferences;
  bool _loading = true;

  int noShowCount = 0;
  List<Map<String, dynamic>> noShowHistory = const [];
  String? reactivationStatus;
  EmployeeAddress registeredAddress = EmployeeAddress.initial();
  List<Map<String, dynamic>> addressRequests = const [];

  String? confirmedPickupPointId;
  String? selectedPickupPointId;
  List<PickupPointOption> nearbyPickupPoints = const [];
  List<Map<String, dynamic>> featureNotifications = const [];

  bool get isLoading => _loading;
  bool get transportationBlocked => noShowCount >= 3;

  EmployeeFeatureProvider({SharedPreferences? preferences})
      : _preferences = preferences {
    nearbyPickupPoints = const [
      PickupPointOption(
        id: 'gateway',
        name: 'Metro Station Main Gate',
        description: 'Wide pickup bay near the main road',
        landmark: 'Main entrance, Gate 1',
        distance: '280 m',
        x: 0.30,
        y: 0.38,
        latitude: 17.391842,
        longitude: 78.347615,
      ),
      PickupPointOption(
        id: 'mall',
        name: 'Phoenix Plaza East Bay',
        description: 'Safe roadside pickup near the eastern entrance',
        landmark: 'Opposite food court entrance',
        distance: '420 m',
        x: 0.72,
        y: 0.30,
        latitude: 17.394120,
        longitude: 78.351480,
      ),
      PickupPointOption(
        id: 'pharmacy',
        name: 'Apollo Signal Pickup',
        description: 'Cab-friendly point beside the signal',
        landmark: 'Near Apollo Pharmacy',
        distance: '610 m',
        x: 0.58,
        y: 0.72,
        latitude: 17.388950,
        longitude: 78.349820,
      ),
    ];
    _initialize();
  }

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

    _loading = false;
    notifyListeners();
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
    noShowCount =
        (summary['consecutiveNoShowCount'] as num?)?.toInt() ?? noShowCount;
    noShowHistory = (summary['noShowHistory'] as List?)
            ?.whereType<Map>()
            .map((item) => Map<String, dynamic>.from(item))
            .toList() ??
        noShowHistory;
    final idRequest = summary['idUnblockRequest'];
    reactivationStatus =
        idRequest is Map ? idRequest['status']?.toString() : null;
    addressRequests = (summary['addressRequests'] as List?)
            ?.whereType<Map>()
            .map((item) => Map<String, dynamic>.from(item))
            .toList() ??
        addressRequests;
    final address = summary['registeredAddress']?.toString() ?? '';
    registeredAddress = EmployeeAddress(building: address);
    notifyListeners();
  }

  void syncNoShowSnapshotFromServer({
    required int count,
    required List<Map<String, dynamic>> history,
  }) {
    noShowCount = count;
    noShowHistory = List<Map<String, dynamic>>.unmodifiable(history);
    notifyListeners();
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
