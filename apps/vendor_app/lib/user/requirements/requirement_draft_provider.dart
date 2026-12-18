import 'package:flutter/material.dart';
import 'models/cab_cart_item.dart';
import 'models/fleet_template_model.dart';

class RequirementDraftProvider extends ChangeNotifier {
  // Step 1: Category & Vehicle & Quantity
  String _fulfillmentMode = 'DIRECT_DISPATCH';
  String _vehicleType = '';
  int _quantity = 5;
  String _specialRequests = '';
  double _suggestedBudget = 3500.0;
  double _maxBudgetCap = 4500.0;

  // Step 2: Locations & Route
  static const String _tripType = 'One Way';
  String _pickupAddress = '';
  double _pickupLat = 0.0;
  double _pickupLng = 0.0;
  String _pickupInstructions = '';

  String _dropAddress = '';
  double _dropLat = 0.0;
  double _dropLng = 0.0;
  String _dropInstructions = '';

  // Step 3: Date & Time Schedule
  String _pickupDate = '';
  String _pickupTime = '';
  DateTime _reportingDateTime = DateTime.now();

  // Step 4 / Additional Options: Passengers & Stops & Notes
  int _passengers = 4;
  String? _selectedLuggage;
  String _additionalInfo = '';
  List<String> _additionalStops = [];

  // Road Routing Telemetry via Google Maps (Routes API)
  double _roadDistanceKm = 0.0;
  int _estimatedDurationMinutes = 0;
  String _formattedEta = '';
  String _formattedDistance = '';
  int? _selectedRouteDistanceMeters;
  String? _selectedRouteSummary;

  // Server distance quote for the current route and vehicle type. Its amount is the booked price.
  Map<String, dynamic>? _quote;
  // Optional "office" labels on the pickup / drop (display only; pricing is by route distance).
  bool _pickupIsOffice = false;
  bool _dropIsOffice = false;
  bool _hasEscort = false;


  RequirementDraftProvider() {
    _initDefaultDateTime();
  }

  void _initDefaultDateTime() {
    final now = DateTime.now();
    _reportingDateTime = now;
    _pickupDate = '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
    final hour = now.hour;
    final minute = now.minute.toString().padLeft(2, '0');
    final period = hour >= 12 ? 'PM' : 'AM';
    final displayHour = hour > 12 ? hour - 12 : (hour == 0 ? 12 : hour);
    _pickupTime = '${displayHour.toString().padLeft(2, '0')}:$minute $period';
  }

  // Getters
  String get fulfillmentMode => _fulfillmentMode;
  String get vehicleType => _vehicleType;
  int get quantity => _quantity;
  String get specialRequests => _specialRequests;
  String get specialInstructions => _specialRequests;
  double get suggestedBudget => _suggestedBudget;
  double get targetBudget => _suggestedBudget;
  double get maxBudgetCap => _maxBudgetCap;

  String get tripType => _tripType;
  String get pickupAddress => _pickupAddress;
  String get pickupLocation => _pickupAddress;
  double get pickupLat => _pickupLat;
  double get pickupLng => _pickupLng;
  String get pickupInstructions => _pickupInstructions;

  String get dropAddress => _dropAddress;
  String get dropLocation => _dropAddress;
  double get dropLat => _dropLat;
  double get dropLng => _dropLng;
  String get dropInstructions => _dropInstructions;

  String get pickupDate => _pickupDate;
  String get pickupTime => _pickupTime;
  bool get hasReturn => false;
  String? get returnDate => null;
  String? get returnTime => null;
  DateTime get reportingDateTime => _reportingDateTime;
  bool get isScheduled => _reportingDateTime.isAfter(DateTime.now().add(const Duration(minutes: 5)));

  int get passengers => _passengers;
  String? get selectedLuggage => _selectedLuggage;
  String get luggage => _selectedLuggage ?? 'Standard (2 Suitcases)';
  String get additionalInfo => _additionalInfo;
  List<String> get additionalStops => _additionalStops;

  double get roadDistanceKm => _roadDistanceKm;
  int get estimatedDurationMinutes => _estimatedDurationMinutes;
  String get formattedEta => _formattedEta;
  String get formattedDistance => _formattedDistance;
  int? get selectedRouteDistanceMeters => _selectedRouteDistanceMeters;
  String? get selectedRouteSummary => _selectedRouteSummary;

  Map<String, dynamic>? get quote => _quote;
  String? get quoteId => _quote?['quoteId'] as String?;
  double? get quotedAmount => (_quote?['totalAmount'] as num?)?.toDouble();
  DateTime? get quoteExpiresAt => DateTime.tryParse(_quote?['expiresAt']?.toString() ?? '');
  bool get hasValidQuote {
    final exp = quoteExpiresAt;
    return quoteId != null && (exp == null || exp.isAfter(DateTime.now()));
  }
  bool get pickupIsOffice => _pickupIsOffice;
  bool get dropIsOffice => _dropIsOffice;
  bool get hasEscort => _hasEscort;
  double get escortFeeRupees => (_quote?['escortFareRupees'] as num?)?.toDouble() ?? 0.0;
  double get baseQuotedAmount =>
      (_quote?['baseVendorPriceRupees'] as num?)?.toDouble() ??
      ((quotedAmount ?? 0.0) - escortFeeRupees).clamp(0.0, double.infinity);


  // Setters / Updates
  void updateStep1({
    required String fulfillmentMode,
    required String vehicleType,
    required int quantity,
    int? passengers,
    String? specialRequests,
    double? suggestedBudget,
    double? maxBudgetCap,
  }) {
    _fulfillmentMode = fulfillmentMode;
    // A quote is for one vehicle type; changing the type needs a new quote.
    if (vehicleType != _vehicleType) _quote = null;
    _vehicleType = vehicleType;
    _quantity = quantity;
    if (passengers != null) _passengers = passengers;
    if (specialRequests != null) _specialRequests = specialRequests;
    if (suggestedBudget != null) _suggestedBudget = suggestedBudget;
    if (maxBudgetCap != null) _maxBudgetCap = maxBudgetCap;
    notifyListeners();
  }

  void setStep1({
    required String fulfillmentMode,
    required String vehicleType,
    required int quantity,
    int? passengers,
    String? specialRequests,
  }) => updateStep1(
    fulfillmentMode: fulfillmentMode,
    vehicleType: vehicleType,
    quantity: quantity,
    passengers: passengers,
    specialRequests: specialRequests,
  );

  void updateStep2({
    required String pickupLocation,
    String? pickupInstructions,
    required String dropLocation,
    String? dropInstructions,
    String? tripType,
    double? pickupLat,
    double? pickupLng,
    double? dropLat,
    double? dropLng,
  }) {
    final coordsChanged =
        (pickupLat != null && pickupLat != _pickupLat) ||
        (pickupLng != null && pickupLng != _pickupLng) ||
        (dropLat != null && dropLat != _dropLat) ||
        (dropLng != null && dropLng != _dropLng);
    _pickupAddress = pickupLocation;
    if (pickupInstructions != null) _pickupInstructions = pickupInstructions;
    _dropAddress = dropLocation;
    if (dropInstructions != null) _dropInstructions = dropInstructions;
    if (pickupLat != null) _pickupLat = pickupLat;
    if (pickupLng != null) _pickupLng = pickupLng;
    if (dropLat != null) _dropLat = dropLat;
    if (dropLng != null) _dropLng = dropLng;
    if (coordsChanged) {
      _selectedRouteDistanceMeters = null;
      _selectedRouteSummary = null;
      _quote = null;
    }
    notifyListeners();
  }

  void setStep2({
    required String pickupAddress,
    required double pickupLat,
    required double pickupLng,
    String? pickupInstructions,
    required String dropAddress,
    required double dropLat,
    required double dropLng,
    String? dropInstructions,
    String? tripType,
  }) => updateStep2(
    pickupLocation: pickupAddress,
    pickupInstructions: pickupInstructions,
    dropLocation: dropAddress,
    dropInstructions: dropInstructions,
    tripType: tripType,
    pickupLat: pickupLat,
    pickupLng: pickupLng,
    dropLat: dropLat,
    dropLng: dropLng,
  );

  void updateStep3({
    required String pickupDate,
    required String pickupTime,
    required bool hasReturn,
    String? returnDate,
    String? returnTime,
    DateTime? reportingDateTime,
    List<String>? additionalStops,
    String? additionalInfo,
  }) {
    _pickupDate = pickupDate;
    _pickupTime = pickupTime;
    if (additionalStops != null) _additionalStops = additionalStops;
    if (additionalInfo != null) _additionalInfo = additionalInfo;
    if (reportingDateTime != null) {
      _reportingDateTime = reportingDateTime;
    } else {
      // Try to parse reporting date time
      try {
        final dateParts = _pickupDate.split('-');
        if (dateParts.length == 3) {
          final year = int.parse(dateParts[0]);
          final month = int.parse(dateParts[1]);
          final day = int.parse(dateParts[2]);
          int hour = 12;
          int minute = 0;
          if (_pickupTime.contains(':')) {
            final timeClean = _pickupTime.replaceAll(RegExp(r'[APMapm\s]'), '');
            final timeParts = timeClean.split(':');
            hour = int.parse(timeParts[0]);
            minute = int.parse(timeParts[1]);
            if (_pickupTime.toUpperCase().contains('PM') && hour < 12) hour += 12;
            if (_pickupTime.toUpperCase().contains('AM') && hour == 12) hour = 0;
          }
          _reportingDateTime = DateTime(year, month, day, hour, minute);
        }
      } catch (_) {}
    }
    notifyListeners();
  }

  void setStep3({required DateTime reportingDateTime}) {
    _reportingDateTime = reportingDateTime;
    _pickupDate = '${reportingDateTime.year}-${reportingDateTime.month.toString().padLeft(2, '0')}-${reportingDateTime.day.toString().padLeft(2, '0')}';
    final hour = reportingDateTime.hour;
    final minute = reportingDateTime.minute.toString().padLeft(2, '0');
    final period = hour >= 12 ? 'PM' : 'AM';
    final displayHour = hour > 12 ? hour - 12 : (hour == 0 ? 12 : hour);
    _pickupTime = '${displayHour.toString().padLeft(2, '0')}:$minute $period';
    notifyListeners();
  }

  void updateStep4({
    required int passengers,
    String? selectedLuggage,
    String? additionalInfo,
    List<String>? additionalStops,
  }) {
    _passengers = passengers;
    if (selectedLuggage != null) _selectedLuggage = selectedLuggage;
    if (additionalInfo != null) _additionalInfo = additionalInfo;
    if (additionalStops != null) _additionalStops = additionalStops;
    notifyListeners();
  }

  void setStep4({
    required int passengers,
    String? luggage,
    String? specialInstructions,
  }) => updateStep4(
    passengers: passengers,
    selectedLuggage: luggage,
    additionalInfo: specialInstructions,
  );

  void setRoadRoute({
    required double distanceKm,
    required int durationMinutes,
    String? formattedDistance,
    String? formattedEta,
    int? distanceMeters,
    String? routeSummary,
  }) {
    _roadDistanceKm = distanceKm;
    _estimatedDurationMinutes = durationMinutes;
    _formattedDistance = formattedDistance ?? (distanceKm < 1 ? '${(distanceKm * 1000).round()} m' : '${distanceKm.toStringAsFixed(1)} km');
    _formattedEta = formattedEta ?? (durationMinutes < 60 ? '$durationMinutes mins' : '${durationMinutes ~/ 60}h ${durationMinutes % 60}m');
    _selectedRouteDistanceMeters = (distanceMeters != null && distanceMeters > 0) ? distanceMeters : null;
    _selectedRouteSummary = (routeSummary != null && routeSummary.trim().isNotEmpty) ? routeSummary.trim() : null;
    notifyListeners();
  }

  void clearRoadRoute() {
    _roadDistanceKm = 0.0;
    _estimatedDurationMinutes = 0;
    _formattedDistance = '';
    _formattedEta = '';
    _selectedRouteDistanceMeters = null;
    _selectedRouteSummary = null;
    notifyListeners();
  }

  void reset() {
    _fulfillmentMode = 'DIRECT_DISPATCH';
    _vehicleType = '';
    _quantity = 5;
    _specialRequests = '';
    _pickupAddress = '';
    _pickupLat = 0.0;
    _pickupLng = 0.0;
    _pickupInstructions = '';
    _dropAddress = '';
    _dropLat = 0.0;
    _dropLng = 0.0;
    _dropInstructions = '';
    _passengers = 4;
    _selectedLuggage = null;
    _additionalInfo = '';
    _additionalStops = [];
    _roadDistanceKm = 0.0;
    _estimatedDurationMinutes = 0;
    _formattedEta = '';
    _formattedDistance = '';
    _selectedRouteDistanceMeters = null;
    _selectedRouteSummary = null;
    _quote = null;
    _pickupIsOffice = false;
    _dropIsOffice = false;
    _hasEscort = false;
    _cabs.clear();
    _initDefaultDateTime();
    notifyListeners();
  }

  /// Stores the current server quote; pass null to clear it (e.g. after a failed or expired quote).
  void setQuote(Map<String, dynamic>? quote) {
    _quote = quote;
    notifyListeners();
  }

  void setOfficeLabels({bool? pickupIsOffice, bool? dropIsOffice}) {
    if (pickupIsOffice != null) _pickupIsOffice = pickupIsOffice;
    if (dropIsOffice != null) _dropIsOffice = dropIsOffice;
    if (_pickupIsOffice && _dropIsOffice) {
      if (dropIsOffice == true && pickupIsOffice != true) {
        _pickupIsOffice = false;
      } else {
        _dropIsOffice = false;
      }
    }
    notifyListeners();
  }

  void setHasEscort(bool value) {
    if (_hasEscort == value) return;
    _hasEscort = value;
    _quote = null;
    notifyListeners();
  }

  // ── Multi-Cab Cart / Booking Manifest ─────────────────────────────────────
  final List<CabCartItem> _cabs = [];
  String _cartName = 'Corporate Fleet Manifest';
  String? _editingTemplateId;
  DateTime? _editingTemplateCreatedAt;
  DateTime? _editingTemplateLastRunAt;
  String? _editingTemplateNotes;

  List<CabCartItem> get cabs => List.unmodifiable(_cabs);
  int get totalCabsCount => _cabs.length;
  bool get hasCabs => _cabs.isNotEmpty;
  String get cartName => _cartName;
  String? get editingTemplateId => _editingTemplateId;
  DateTime? get editingTemplateCreatedAt => _editingTemplateCreatedAt;
  DateTime? get editingTemplateLastRunAt => _editingTemplateLastRunAt;
  String? get editingTemplateNotes => _editingTemplateNotes;
  bool get isEditingTemplate => _editingTemplateId != null;

  void clearEditingTemplate() {
    _editingTemplateId = null;
    _editingTemplateCreatedAt = null;
    _editingTemplateLastRunAt = null;
    _editingTemplateNotes = null;
    notifyListeners();
  }

  void setCartName(String name) {
    _cartName = name.trim().isNotEmpty ? name.trim() : 'Corporate Fleet Manifest';
    notifyListeners();
  }

  double get cartTotalEstimatedFare =>
      _cabs.fold(0.0, (sum, cab) => sum + cab.estimatedFare);

  void addCab(CabCartItem cab) {
    _cabs.add(cab);
    notifyListeners();
  }

  void updateCab(int index, CabCartItem cab) {
    if (index >= 0 && index < _cabs.length) {
      _cabs[index] = cab;
      notifyListeners();
    }
  }

  void removeCab(int index) {
    if (index >= 0 && index < _cabs.length) {
      _cabs.removeAt(index);
      notifyListeners();
    }
  }

  void toggleCabExpanded(int index) {
    if (index >= 0 && index < _cabs.length) {
      _cabs[index].isExpanded = !_cabs[index].isExpanded;
      notifyListeners();
    }
  }

  void clearCart() {
    _cabs.clear();
    _cartName = 'Corporate Fleet Manifest';
    _editingTemplateId = null;
    _editingTemplateCreatedAt = null;
    _editingTemplateLastRunAt = null;
    _editingTemplateNotes = null;
    notifyListeners();
  }

  /// Loads a saved template into the manifest builder specifically for editing.
  void loadTemplateForEditing(FleetTemplate template) {
    _cabs.clear();
    _cartName = template.name;
    _editingTemplateId = template.id;
    _editingTemplateCreatedAt = template.createdAt;
    _editingTemplateLastRunAt = template.lastRunAt;
    _editingTemplateNotes = template.notes;

    for (int i = 0; i < template.cabs.length; i++) {
      final item = template.cabs[i];
      _cabs.add(item.copyWith(id: 'cab_${DateTime.now().millisecondsSinceEpoch}_$i', isExpanded: false));
    }
    notifyListeners();
  }

  /// Loads cabs from a saved template, automatically adjusting date to today
  /// so users can run it daily with 1 click.
  void loadCartFromTemplate(FleetTemplate template, {bool adjustToToday = true}) {
    _cabs.clear();
    _cartName = template.name;
    _editingTemplateId = null;
    _editingTemplateCreatedAt = null;
    _editingTemplateLastRunAt = null;
    _editingTemplateNotes = null;

    final targetDate = DateTime.now();
    for (int i = 0; i < template.cabs.length; i++) {
      final item = template.cabs[i];
      if (adjustToToday) {
        _cabs.add(item.copyForDate(targetDate, index: i));
      } else {
        _cabs.add(item.copyWith(id: 'cab_${DateTime.now().millisecondsSinceEpoch}_$i', isExpanded: false));
      }
    }
    notifyListeners();
  }
}
