import 'package:flutter/material.dart';
import '../core/utils/name_utils.dart';
import 'auth_service.dart';
import 'digio_service.dart';

enum OnboardingStepTarget {
  basicDetails,
  identityDocs,
  vehicleDetails,
  faceVerification,
}

class DriverOnboardingValidationResult {
  final bool basicDetailsComplete;
  final bool identityDocsComplete;
  final bool vehicleComplete;
  final bool faceVerified;
  final List<String> basicDetailsMissing;
  final List<String> identityDocsMissing;
  final List<String> vehicleMissing;
  final List<String> faceMissing;
  final List<String> missingItems;
  final OnboardingStepTarget? firstMissingStep;

  const DriverOnboardingValidationResult({
    required this.basicDetailsComplete,
    required this.identityDocsComplete,
    required this.vehicleComplete,
    required this.faceVerified,
    required this.basicDetailsMissing,
    required this.identityDocsMissing,
    required this.vehicleMissing,
    required this.faceMissing,
    required this.missingItems,
    required this.firstMissingStep,
  });

  bool get isAllComplete => missingItems.isEmpty;
}

/// State management provider for the 4-step Driver and Vendor Onboarding Flow.
class OnboardingProvider extends ChangeNotifier {
  // Role: 'DRIVER' (Driver by default) or 'VENDOR' / 'USER' (Customer/Booker)
  String _role = 'DRIVER'; 

  // Step 1: Personal Details
  String _fullName = '';
  DateTime? _dateOfBirth;
  String _gender = 'Male'; // 'Male', 'Female', 'Other'
  String _email = '';
  String _phoneNumber = '';
  String _address = '';
  String _emergencyContactName = '';
  String _emergencyContactPhone = '';
  bool _isCorporate = false;
  String _companyName = '';
  String _brandName = '';
  String _businessType = 'Private Limited';
  String _gstNumber = '';
  String _panNumber = '';
  String _city = '';
  String _state = '';
  String _pincode = '';
  String _billingAddress = '';
  String _billingEmail = '';
  String _spocDesignation = 'Travel Desk Lead';
  String _monthlyTrips = '26 - 100 trips / month';

  // Step 2 & 3: Identity and Vehicle Information (Driver)
  String _referralCode = '';
  String _fleetCode = '';
  String? _validatedFleetId;
  String? _validatedFleetName;
  bool _isFleetCodeValidated = false;
  String _vehicleType = '';
  String _carModel = '';
  String _color = '';
  String _registrationNumber = '';
  String _modelYear = '';
  String _dlNumber = '';
  String _rcNumber = '';
  String _insurancePolicyNumber = '';
  String _insuranceCompany = '';
  String _insuranceExpiry = '';

  // Document Uploads (URLs from Cloudflare R2)
  String? _profilePhotoUrl;
  String? _drivingLicenseUrl;
  String? _rcBookUrl;
  String? _rcFrontUrl;
  String? _rcBackUrl;
  String? _insuranceUrl;
  String? _vehiclePhotoUrl;
  String? _aadharFrontUrl;
  String? _aadharBackUrl;
  String? _panCardUrl;
  String? _selfieUrl;
  bool _aadhaarVerifiedDigitally = false;
  bool _panVerifiedDigitally = false;
  bool _dlVerifiedDigitally = false;
  bool _rcVerifiedDigitally = false;
  bool _insuranceVerifiedDigitally = false;
  OnboardingStepTarget? _pendingMissingTarget;
  String? _pendingMissingBanner;
  List<VerificationRejectedItem> _rejectedItems = [];
  final Set<String> _resolvedRejectedKeys = <String>{};

  bool get isResubmissionMode => _rejectedItems.isNotEmpty;
  List<VerificationRejectedItem> get rejectedItems => List.unmodifiable(_rejectedItems);
  Set<String> get resolvedRejectedKeys => Set.unmodifiable(_resolvedRejectedKeys);

  static String canonicalRejectedKey(String rawKey) {
    final upper = rawKey.trim().toUpperCase();
    if (upper == 'DL_FRONT' || upper == 'DRIVING_LICENSE_FRONT') return 'DRIVING_LICENSE';
    if (upper == 'AADHAAR_FRONT' || upper == 'AADHAAR' || upper == 'AADHAR') return 'AADHAR_FRONT';
    if (upper == 'AADHAAR_BACK') return 'AADHAR_BACK';
    if (upper == 'PAN') return 'PAN_CARD';
    if (upper == 'SELFIE') return 'PROFILE_PHOTO';
    if (upper == 'RC_BOOK') return 'RC_FRONT';
    return upper;
  }

  bool isItemRejected(String key) {
    final norm = canonicalRejectedKey(key);
    return _rejectedItems.any((e) => canonicalRejectedKey(e.key) == norm);
  }

  bool isAnyItemRejected(List<String> keys) => keys.any(isItemRejected);

  String? rejectionNoteFor(String key) {
    final norm = canonicalRejectedKey(key);
    for (final item in _rejectedItems) {
      if (canonicalRejectedKey(item.key) == norm) return item.note;
    }
    return null;
  }

  bool isItemResolved(String key) => _resolvedRejectedKeys.contains(canonicalRejectedKey(key));

  bool get areAllRejectedItemsResolved =>
      _rejectedItems.every((e) => _resolvedRejectedKeys.contains(canonicalRejectedKey(e.key)));

  void setRejectedItems(List<VerificationRejectedItem> items, {bool resetResolved = true, bool notify = true}) {
    _rejectedItems = List<VerificationRejectedItem>.from(items);
    if (resetResolved) _resolvedRejectedKeys.clear();
    if (notify) notifyListeners();
  }

  void clearRejectedItems({bool notify = true}) {
    _rejectedItems = [];
    _resolvedRejectedKeys.clear();
    if (notify) notifyListeners();
  }

  void markRejectedItemResolved(String key, {bool notify = true}) {
    final norm = canonicalRejectedKey(key);
    if (!isItemRejected(norm)) return;
    if (_resolvedRejectedKeys.add(norm) && notify) {
      notifyListeners();
    }
  }

  static OnboardingStepTarget stepForRejectedItem(VerificationRejectedItem item) {
    final key = canonicalRejectedKey(item.key);
    final cat = item.category.trim().toUpperCase();
    if (cat == 'BASIC_DETAILS' ||
        const {
          'FULL_NAME',
          'PHONE',
          'EMAIL',
          'DATE_OF_BIRTH',
          'GENDER',
          'ADDRESS',
          'EMERGENCY_CONTACT',
        }.contains(key)) {
      return OnboardingStepTarget.basicDetails;
    }
    if (cat == 'FACE_VERIFICATION' || key == 'PROFILE_PHOTO') {
      return OnboardingStepTarget.faceVerification;
    }
    if (cat == 'VEHICLE_DETAIL' ||
        cat == 'VEHICLE_DOC' ||
        const {
          'VEHICLE_DETAILS',
          'RC_FRONT',
          'RC_BACK',
          'INSURANCE',
          'VEHICLE_PHOTO',
        }.contains(key)) {
      return OnboardingStepTarget.vehicleDetails;
    }
    return OnboardingStepTarget.identityDocs;
  }

  List<VerificationRejectedItem> rejectedItemsForStep(OnboardingStepTarget step) =>
      _rejectedItems.where((i) => stepForRejectedItem(i) == step).toList();

  OnboardingStepTarget? nextUnresolvedRejectedStep({OnboardingStepTarget? afterStep}) {
    const order = [
      OnboardingStepTarget.basicDetails,
      OnboardingStepTarget.identityDocs,
      OnboardingStepTarget.faceVerification,
      OnboardingStepTarget.vehicleDetails,
    ];
    final startIndex = afterStep != null ? order.indexOf(afterStep) + 1 : 0;
    for (int i = startIndex; i < order.length; i++) {
      final step = order[i];
      final stepItems = rejectedItemsForStep(step);
      if (stepItems.any((item) => !isItemResolved(item.key))) {
        return step;
      }
    }
    return null;
  }

  void setPendingMissingPrompt(OnboardingStepTarget target, String message) {
    _pendingMissingTarget = target;
    _pendingMissingBanner = message;
  }

  String? consumeMissingPromptFor(OnboardingStepTarget target) {
    if (_pendingMissingTarget == target && _pendingMissingBanner != null) {
      final msg = _pendingMissingBanner;
      _pendingMissingTarget = null;
      _pendingMissingBanner = null;
      return msg;
    }
    return null;
  }

  // Getters
  String get role => _role;
  bool get isDriver => _role == 'DRIVER';
  bool get isUser => _role == 'USER' || _role == 'VENDOR';
  bool get isVendor => isUser;
  bool get isCorporate => _isCorporate;

  String get fullName => _fullName;
  DateTime? get dateOfBirth => _dateOfBirth;
  String get gender => _gender;
  String get email => _email;
  String get phoneNumber => _phoneNumber;
  String get phone => _phoneNumber;
  String get address => _address;
  String get emergencyContactName => _emergencyContactName;
  String get emergencyContactPhone => _emergencyContactPhone;

  String get vehicleType => _vehicleType;
  String get carModel => _carModel;
  String get color => _color;
  String get registrationNumber => _registrationNumber;
  String get modelYear => _modelYear;
  String get companyName => _companyName;
  String get fleetCode => _fleetCode;
  String? get validatedFleetId => _validatedFleetId;
  String? get validatedFleetName => _validatedFleetName;
  bool get isFleetCodeValidated => _isFleetCodeValidated;
  bool get isJoiningFleet => _fleetCode.trim().isNotEmpty;
  String get brandName => _brandName;
  String get businessType => _businessType;
  String get gstNumber => _gstNumber;
  String get panNumber => _panNumber;
  String get dlNumber => _dlNumber;
  String get rcNumber => _rcNumber;
  String get city => _city;
  String get stateName => _state;
  String get pincode => _pincode;
  String get billingAddress => _billingAddress;
  String get billingEmail => _billingEmail;
  String get spocDesignation => _spocDesignation;
  String get monthlyTrips => _monthlyTrips;

  String? get profilePhotoUrl => _profilePhotoUrl ?? _selfieUrl;
  String? get drivingLicenseUrl => _drivingLicenseUrl;
  String? get rcBookUrl => _rcFrontUrl ?? _rcBookUrl;
  String? get rcFrontUrl => _rcFrontUrl ?? _rcBookUrl;
  String? get rcBackUrl => _rcBackUrl;
  String? get permitUrl => _rcBackUrl;
  String? get insuranceUrl => _insuranceUrl;
  String? get vehiclePhotoUrl => _vehiclePhotoUrl;
  String? get aadharFrontUrl => _aadharFrontUrl;
  String? get aadharBackUrl => _aadharBackUrl;
  String? get panCardUrl => _panCardUrl;
  String? get selfieUrl => _selfieUrl ?? _profilePhotoUrl;

  String get referralCode => _referralCode;

  void setReferralCode(String code) {
    _referralCode = code.trim();
    notifyListeners();
  }

  String get insurancePolicyNumber => _insurancePolicyNumber;
  String get insuranceCompany => _insuranceCompany;
  String get insuranceExpiry => _insuranceExpiry;

  bool get isAadhaarVerifiedDigitally => _aadhaarVerifiedDigitally;
  bool get isPanVerifiedDigitally => _panVerifiedDigitally;
  bool get isDlVerifiedDigitally => _dlVerifiedDigitally;
  bool get isRcVerifiedDigitally => _rcVerifiedDigitally;
  bool get isInsuranceVerifiedDigitally => _insuranceVerifiedDigitally;

  bool get isAadhaarFrontSatisfied =>
      _aadharFrontUrl != null || _aadhaarVerifiedDigitally;
  bool get isAadhaarBackSatisfied =>
      _aadharBackUrl != null || _aadhaarVerifiedDigitally;
  bool get isPanSatisfied => _panCardUrl != null || _panVerifiedDigitally;
  bool get isDlSatisfied => _drivingLicenseUrl != null || _dlVerifiedDigitally;
  bool get isRcFrontSatisfied =>
      _rcFrontUrl != null || _rcBookUrl != null || _rcVerifiedDigitally;
  bool get isRcBackSatisfied => _rcBackUrl != null || _rcVerifiedDigitally;
  bool get isPermitSatisfied => isRcBackSatisfied;
  bool get isInsuranceSatisfied =>
      _insuranceUrl != null || _insuranceVerifiedDigitally;

  int get uploadedDocumentsCount {
    int count = 0;
    if (isDlSatisfied) count++;
    if (isRcFrontSatisfied) count++;
    if (isRcBackSatisfied) count++;
    if (isInsuranceSatisfied) count++;
    if (_vehiclePhotoUrl != null) count++;
    if (isAadhaarFrontSatisfied) count++;
    if (isAadhaarBackSatisfied) count++;
    if (isPanSatisfied) count++;
    return count;
  }

  int get uploadedCount => uploadedDocumentsCount;

  bool get areAllDocumentsUploaded => uploadedDocumentsCount >= 8;

  // Setters
  void setRole(String role) {
    _role = role.toUpperCase();
    notifyListeners();
  }

  void setIsCorporate(bool isCorp) {
    _isCorporate = isCorp;
    notifyListeners();
  }

  void setPersonalDetails({
    String? fullName,
    DateTime? dateOfBirth,
    String? gender,
    String? email,
    String? phone,
    String? address,
    String? emergencyContactName,
    String? emergencyContactPhone,
    String? companyName,
    bool? isCorporate,
  }) {
    if (fullName != null) _fullName = fullName;
    if (dateOfBirth != null) _dateOfBirth = dateOfBirth;
    if (gender != null) _gender = gender;
    if (email != null) _email = email;
    if (phone != null) _phoneNumber = phone;
    if (address != null) _address = address;
    if (emergencyContactName != null) _emergencyContactName = emergencyContactName;
    if (emergencyContactPhone != null) _emergencyContactPhone = emergencyContactPhone;
    if (companyName != null) _companyName = companyName;
    if (isCorporate != null) _isCorporate = isCorporate;
    notifyListeners();
  }

  void updatePersonalInfo({
    String? fullName,
    DateTime? dateOfBirth,
    String? gender,
    String? email,
    String? phone,
    String? address,
    String? emergencyContactName,
    String? emergencyContactPhone,
    String? companyName,
    bool? isCorporate,
  }) => setPersonalDetails(
    fullName: fullName,
    dateOfBirth: dateOfBirth,
    gender: gender,
    email: email,
    phone: phone,
    address: address,
    emergencyContactName: emergencyContactName,
    emergencyContactPhone: emergencyContactPhone,
    companyName: companyName,
    isCorporate: isCorporate,
  );

  void setVendorDetails({
    String? companyName,
    String? brandName,
    String? businessType,
    String? gstNumber,
    String? panNumber,
    String? address,
    String? city,
    String? state,
    String? pincode,
    String? billingAddress,
    String? billingEmail,
    String? spocName,
    String? spocDesignation,
    String? phone,
    String? monthlyTrips,
  }) {
    if (companyName != null) _companyName = companyName;
    if (brandName != null) _brandName = brandName;
    if (businessType != null) _businessType = businessType;
    if (gstNumber != null) _gstNumber = gstNumber;
    if (panNumber != null) _panNumber = panNumber;
    if (address != null) _address = address;
    if (city != null) _city = city;
    if (state != null) _state = state;
    if (pincode != null) _pincode = pincode;
    if (billingAddress != null) _billingAddress = billingAddress;
    if (billingEmail != null) _billingEmail = billingEmail;
    if (spocName != null) _fullName = spocName;
    if (spocDesignation != null) _spocDesignation = spocDesignation;
    if (phone != null) _phoneNumber = phone;
    if (monthlyTrips != null) _monthlyTrips = monthlyTrips;
    _isCorporate = true;
    notifyListeners();
  }

  void setVehicleDetails({
    required String vehicleType,
    required String carModel,
    required String color,
    required String registrationNumber,
    String? modelYear,
    bool notify = true,
  }) {
    _vehicleType = vehicleType;
    _carModel = carModel;
    _color = color;
    _registrationNumber = registrationNumber;
    if (_rcNumber.isEmpty && registrationNumber.isNotEmpty) {
      _rcNumber = registrationNumber;
    }
    if (modelYear != null) _modelYear = modelYear;
    if (notify) {
      notifyListeners();
    }
  }

  void setInsuranceDetails({
    String? policyNumber,
    String? insurerName,
    String? expiryDate,
  }) {
    if (policyNumber != null) {
      _insurancePolicyNumber = policyNumber.trim().toUpperCase();
    }
    if (insurerName != null) _insuranceCompany = insurerName.trim();
    if (expiryDate != null) _insuranceExpiry = expiryDate.trim();
    notifyListeners();
  }

  void setKycIdentifiers({
    String? dlNumber,
    String? panNumber,
    String? rcNumber,
  }) {
    if (dlNumber != null && dlNumber.trim().isNotEmpty) {
      _dlNumber = dlNumber.trim().toUpperCase();
    }
    if (panNumber != null && panNumber.trim().isNotEmpty) {
      _panNumber = panNumber.trim().toUpperCase();
    }
    if (rcNumber != null && rcNumber.trim().isNotEmpty) {
      _rcNumber = rcNumber.trim().toUpperCase();
    }
    notifyListeners();
  }

  void setFleetCode(String code, {String? fleetId, String? fleetName, bool validated = false}) {
    final normalized = code.trim().toUpperCase();
    _fleetCode = normalized;
    _validatedFleetId = validated ? fleetId : null;
    _validatedFleetName = validated ? fleetName : null;
    _isFleetCodeValidated = validated;
    if (normalized.isNotEmpty) {
      _referralCode = '';
    }
    notifyListeners();
  }

  void clearFleetCode() {
    _fleetCode = '';
    _validatedFleetId = null;
    _validatedFleetName = null;
    _isFleetCodeValidated = false;
    notifyListeners();
  }

  void setVendorCompanyDetails({
    required String companyName,
    required String gstNumber,
  }) {
    _companyName = companyName;
    _gstNumber = gstNumber;
    notifyListeners();
  }

  void setDocumentUrl(String docType, String url) {
    switch (docType) {
      case 'PROFILE_PHOTO':
      case 'SELFIE':
        _profilePhotoUrl = url;
        _selfieUrl = url;
        break;
      case 'DRIVING_LICENSE':
        _drivingLicenseUrl = url;
        break;
      case 'RC_FRONT':
        _rcFrontUrl = url;
        _rcBookUrl = url;
        break;
      case 'RC_BACK':
      case 'COMMERCIAL_PERMIT':
      case 'PERMIT':
        _rcBackUrl = url;
        break;
      case 'RC_BOOK':
        _rcFrontUrl = url;
        _rcBookUrl = url;
        break;
      case 'INSURANCE':
        _insuranceUrl = url;
        break;
      case 'VEHICLE_PHOTO':
        _vehiclePhotoUrl = url;
        break;
      case 'AADHAR_FRONT':
        _aadharFrontUrl = url;
        break;
      case 'AADHAR_BACK':
        _aadharBackUrl = url;
        break;
      case 'PAN_CARD':
        _panCardUrl = url;
        break;
    }
    notifyListeners();
  }

  /// Syncs verified flags, extracted govt IDs, and DigiLocker-attached document URLs
  /// into onboarding state so already-verified documents auto-mark green without re-upload.
  void syncFromDigioLatest(
    Map<String, dynamic> latestByType, {
    Map<String, dynamic>? syncedMediaUrls,
    bool notify = true,
  }) {
    final docs = DigioService.verifiedDocsFromMap(latestByType);
    final ids = DigioService.extractedIdentifiersFromMap(latestByType);
    bool changed = false;

    void setFlag(bool current, bool next, void Function(bool) assign) {
      if (next && !current) {
        assign(true);
        changed = true;
      }
    }

    setFlag(_aadhaarVerifiedDigitally, docs['aadhaar'] == true,
        (v) => _aadhaarVerifiedDigitally = v);
    setFlag(_panVerifiedDigitally, docs['pan'] == true,
        (v) => _panVerifiedDigitally = v);
    setFlag(_dlVerifiedDigitally, docs['dl'] == true,
        (v) => _dlVerifiedDigitally = v);
    setFlag(_rcVerifiedDigitally, docs['rc'] == true,
        (v) => _rcVerifiedDigitally = v);
    setFlag(_insuranceVerifiedDigitally, docs['insurance'] == true,
        (v) => _insuranceVerifiedDigitally = v);

    if (ids['dlNumber'] != null && _dlNumber.isEmpty) {
      _dlNumber = ids['dlNumber']!;
      changed = true;
    }
    if (ids['panNumber'] != null && _panNumber.isEmpty) {
      _panNumber = ids['panNumber']!;
      changed = true;
    }
    if (ids['rcNumber'] != null && _rcNumber.isEmpty) {
      _rcNumber = ids['rcNumber']!;
      changed = true;
    }
    if (ids['rcNumber'] != null && _registrationNumber.isEmpty) {
      _registrationNumber = ids['rcNumber']!;
      changed = true;
    }
    if (ids['vehicleModel'] != null && _carModel.isEmpty) {
      _carModel = ids['vehicleModel']!;
      changed = true;
    }
    if (ids['color'] != null && _color.isEmpty) {
      _color = ids['color']!;
      changed = true;
    }
    if (ids['modelYear'] != null && _modelYear.isEmpty) {
      _modelYear = ids['modelYear']!;
      changed = true;
    }
    if (ids['insurancePolicyNumber'] != null && _insurancePolicyNumber.isEmpty) {
      _insurancePolicyNumber = ids['insurancePolicyNumber']!;
      changed = true;
    }
    if (ids['insuranceCompany'] != null && _insuranceCompany.isEmpty) {
      _insuranceCompany = ids['insuranceCompany']!;
      changed = true;
    }
    if (ids['insuranceUpto'] != null && _insuranceExpiry.isEmpty) {
      _insuranceExpiry = ids['insuranceUpto']!;
      changed = true;
    }

    if (syncedMediaUrls != null) {
      void fillUrl(String? current, dynamic incoming, void Function(String) assign) {
        final s = incoming?.toString().trim() ?? '';
        if ((current == null || current.isEmpty) && s.isNotEmpty) {
          assign(s);
          changed = true;
        }
      }

      fillUrl(_aadharFrontUrl, syncedMediaUrls['aadharFrontUrl'],
          (u) => _aadharFrontUrl = u);
      fillUrl(_aadharBackUrl, syncedMediaUrls['aadharBackUrl'],
          (u) => _aadharBackUrl = u);
      fillUrl(_panCardUrl, syncedMediaUrls['panDocUrl'],
          (u) => _panCardUrl = u);
      fillUrl(_drivingLicenseUrl, syncedMediaUrls['dlFrontUrl'],
          (u) => _drivingLicenseUrl = u);
      final rcUrl = syncedMediaUrls['rcFrontUrl'] ?? syncedMediaUrls['rcDocUrl'];
      fillUrl(_rcFrontUrl, rcUrl, (u) {
        _rcFrontUrl = u;
        _rcBookUrl ??= u;
      });
      fillUrl(_rcBackUrl, syncedMediaUrls['rcBackUrl'], (u) => _rcBackUrl = u);
    }

    if (changed && notify) {
      notifyListeners();
    }
  }

  /// Hydrates onboarding draft state from `GET /drivers/profile` without overwriting
  /// values already edited in memory during the current session.
  void hydrateFromDriverProfile(Map<String, dynamic> profile, {bool notify = true}) {
    bool changed = false;

    String? cleanStr(dynamic raw) {
      if (raw == null) return null;
      final s = raw.toString().trim();
      if (s.isEmpty || s == 'null' || s == 'undefined') return null;
      return s;
    }

    final apiName = cleanStr(profile['fullName']);
    if (isPlaceholderName(_fullName) && apiName != null && !isPlaceholderName(apiName)) {
      _fullName = apiName;
      changed = true;
    }
    final apiPhone = cleanStr(profile['phone']);
    if (_phoneNumber.trim().isEmpty && apiPhone != null) {
      _phoneNumber = apiPhone;
      changed = true;
    }
    final apiEmail = cleanStr(profile['email']);
    if (_email.trim().isEmpty && apiEmail != null) {
      _email = apiEmail;
      changed = true;
    }
    final apiAddress = cleanStr(profile['address']);
    if (_address.trim().isEmpty && apiAddress != null) {
      _address = apiAddress;
      changed = true;
    }
    final apiGender = cleanStr(profile['gender']);
    if (_gender.trim().isEmpty && apiGender != null) {
      _gender = apiGender;
      changed = true;
    }
    final apiEmergencyName = cleanStr(profile['emergencyContactName']);
    if (_emergencyContactName.trim().isEmpty && apiEmergencyName != null) {
      _emergencyContactName = apiEmergencyName;
      changed = true;
    }
    final apiEmergencyPhone = cleanStr(profile['emergencyContactPhone']);
    if (_emergencyContactPhone.trim().isEmpty && apiEmergencyPhone != null) {
      _emergencyContactPhone = apiEmergencyPhone;
      changed = true;
    }
    if (_dateOfBirth == null) {
      final dobRaw = cleanStr(profile['dateOfBirth']);
      if (dobRaw != null) {
        final parts = dobRaw.split('/');
        if (parts.length == 3) {
          final d = int.tryParse(parts[0]);
          final m = int.tryParse(parts[1]);
          final y = int.tryParse(parts[2]);
          if (d != null && m != null && y != null) {
            _dateOfBirth = DateTime(y, m, d);
            changed = true;
          }
        } else {
          final iso = DateTime.tryParse(dobRaw);
          if (iso != null) {
            _dateOfBirth = iso;
            changed = true;
          }
        }
      }
    }

    // Only restore a pending fleet-code draft for drivers who are NOT already
    // assigned to a fleet. For fleet drivers the API returns their active
    // fleet's code, which must never pre-fill the "join a fleet" field.
    final isFleetDriver = profile['isFleetDriver'] == true;
    final apiFleetCode = isFleetDriver ? null : cleanStr(profile['fleetCode']);
    if (_fleetCode.trim().isEmpty && apiFleetCode != null) {
      _fleetCode = apiFleetCode.toUpperCase();
      _validatedFleetId = cleanStr(profile['fleetId']);
      _validatedFleetName = cleanStr(profile['fleetName']);
      _isFleetCodeValidated =
          _validatedFleetId != null || _validatedFleetName != null;
      changed = true;
    }
    // NOTE: profile['referralCode'] is the driver's OWN shareable referral
    // code (generated at signup), not a code they were referred by. It must
    // never pre-fill the referral input — codes apply only when the user
    // types them during this onboarding session.

    final apiVType = cleanStr(profile['vehicleType']);
    if (_vehicleType.trim().isEmpty && apiVType != null) {
      _vehicleType = apiVType.toUpperCase();
      changed = true;
    }
    final apiVModel = cleanStr(profile['vehicleModel']);
    if (_carModel.trim().isEmpty && apiVModel != null && apiVModel != 'Commercial Fleet') {
      _carModel = apiVModel;
      changed = true;
    }
    final apiPlate = cleanStr(profile['vehiclePlate']) ?? cleanStr(profile['rcNumber']);
    if (_registrationNumber.trim().isEmpty && apiPlate != null) {
      _registrationNumber = apiPlate.toUpperCase();
      if (_rcNumber.trim().isEmpty) _rcNumber = apiPlate.toUpperCase();
      changed = true;
    }
    final apiColor = cleanStr(profile['vehicleColor']);
    if (_color.trim().isEmpty && apiColor != null) {
      _color = apiColor;
      changed = true;
    }
    final apiYear = cleanStr(profile['modelYear']);
    if (_modelYear.trim().isEmpty && apiYear != null) {
      _modelYear = apiYear;
      changed = true;
    }
    final apiDlNum = cleanStr(profile['dlNumber']);
    if (_dlNumber.trim().isEmpty && apiDlNum != null) {
      _dlNumber = apiDlNum.toUpperCase();
      changed = true;
    }
    final apiPanNum = cleanStr(profile['panNumber']);
    if (_panNumber.trim().isEmpty && apiPanNum != null) {
      _panNumber = apiPanNum.toUpperCase();
      changed = true;
    }

    void fillUrl(String? current, dynamic incoming, void Function(String) assign) {
      final s = cleanStr(incoming);
      if ((current == null || current.isEmpty) && s != null) {
        assign(s);
        changed = true;
      }
    }

    final vehiclePhoto = cleanStr(profile['vehiclePhotoUrl']);
    final profPhoto = cleanStr(profile['profilePhotoUrl']);
    if (profPhoto != null && profPhoto != vehiclePhoto) {
      fillUrl(_profilePhotoUrl, profPhoto, (u) {
        _profilePhotoUrl = u;
        _selfieUrl = u;
      });
    }
    fillUrl(_drivingLicenseUrl, profile['dlFrontUrl'], (u) => _drivingLicenseUrl = u);
    fillUrl(_aadharFrontUrl, profile['aadharFrontUrl'], (u) => _aadharFrontUrl = u);
    fillUrl(_aadharBackUrl, profile['aadharBackUrl'], (u) => _aadharBackUrl = u);
    fillUrl(_panCardUrl, profile['panDocUrl'], (u) => _panCardUrl = u);
    fillUrl(_rcFrontUrl, profile['rcFrontUrl'] ?? profile['rcDocUrl'], (u) {
      _rcFrontUrl = u;
      _rcBookUrl ??= u;
    });
    fillUrl(_rcBackUrl, profile['rcBackUrl'], (u) => _rcBackUrl = u);
    fillUrl(_insuranceUrl, profile['insuranceDocUrl'], (u) => _insuranceUrl = u);
    fillUrl(_vehiclePhotoUrl, profile['vehiclePhotoUrl'], (u) => _vehiclePhotoUrl = u);

    if (profile['verificationStatus']?.toString().toUpperCase() == 'REJECTED' &&
        _rejectedItems.isEmpty &&
        profile['rejectedItems'] is List) {
      final parsed = (profile['rejectedItems'] as List)
          .whereType<Map>()
          .map((e) => VerificationRejectedItem.fromJson(Map<String, dynamic>.from(e)))
          .where((e) => e.key.isNotEmpty)
          .toList();
      if (parsed.isNotEmpty) {
        _rejectedItems = parsed;
        changed = true;
      }
    }

    if (changed && notify) {
      notifyListeners();
    }
  }

  /// Strictly validates all 4 required verification pillars before final submission.
  DriverOnboardingValidationResult validateAllForSubmission({
    Map<String, bool> digioVerifiedDocs = const {},
  }) {
    final basicMissing = <String>[];
    final identityMissing = <String>[];
    final vehicleMissing = <String>[];
    final faceMissing = <String>[];

    // 1. Basic Details
    if (_fullName.trim().length < 3 || isPlaceholderName(_fullName)) {
      basicMissing.add('Full Legal Name');
    }
    final phoneDigits = _phoneNumber.replaceAll(RegExp(r'\D'), '');
    if (phoneDigits.length < 10) {
      basicMissing.add('Mobile Phone Number');
    }
    if (_dateOfBirth == null) {
      basicMissing.add('Date of Birth');
    } else {
      final age = DateTime.now().difference(_dateOfBirth!).inDays ~/ 365;
      if (age < 18) {
        basicMissing.add('Date of Birth (18+ required)');
      }
    }
    if (_gender.trim().isEmpty) {
      basicMissing.add('Gender');
    }
    if (_address.trim().length < 3) {
      basicMissing.add('Residential Address');
    }
    if (_emergencyContactName.trim().length < 2) {
      basicMissing.add('Emergency Contact Name');
    }
    final emergencyDigits = _emergencyContactPhone.replaceAll(RegExp(r'\D'), '');
    if (emergencyDigits.length < 10) {
      basicMissing.add('Emergency Contact Phone');
    }

    // 2. Identity Documents
    if (!isDlSatisfied && digioVerifiedDocs['dl'] != true) {
      identityMissing.add('Driving License');
    }
    if (!isAadhaarFrontSatisfied && digioVerifiedDocs['aadhaar'] != true) {
      identityMissing.add('Aadhaar Card (Front)');
    }
    if (!isAadhaarBackSatisfied && digioVerifiedDocs['aadhaar'] != true) {
      identityMissing.add('Aadhaar Card (Back)');
    }
    if (!isPanSatisfied && digioVerifiedDocs['pan'] != true) {
      identityMissing.add('PAN Card');
    }

    // 3. Vehicle Details & Documents
    if (_vehicleType.trim().isEmpty) {
      vehicleMissing.add('Vehicle Category');
    }
    final effectiveReg = _registrationNumber.trim().isNotEmpty
        ? _registrationNumber.trim()
        : _rcNumber.trim();
    if (effectiveReg.length < 6) {
      vehicleMissing.add('Registration Plate Number');
    }
    if (_carModel.trim().length < 2) {
      vehicleMissing.add('Vehicle Model Name');
    }
    final yearTrim = _modelYear.trim();
    final parsedYear = RegExp(r'^\d{4}$').hasMatch(yearTrim) ? int.tryParse(yearTrim) : null;
    final maxAllowedYear = DateTime.now().year + 1;
    if (parsedYear == null || parsedYear < 1990 || parsedYear > maxAllowedYear) {
      vehicleMissing.add('Model Year (1990-$maxAllowedYear)');
    }
    if (_color.trim().length < 2) {
      vehicleMissing.add('Vehicle Color');
    }
    if (!isRcFrontSatisfied && digioVerifiedDocs['rc'] != true) {
      vehicleMissing.add('Vehicle RC (Front)');
    }
    if (!isRcBackSatisfied && digioVerifiedDocs['rc'] != true) {
      vehicleMissing.add('Vehicle RC (Back) / Commercial Permit');
    }
    if (!isInsuranceSatisfied && digioVerifiedDocs['insurance'] != true) {
      vehicleMissing.add('Commercial Insurance Certificate');
    }

    // 4. Face Verification
    if (profilePhotoUrl == null || profilePhotoUrl!.trim().isEmpty) {
      faceMissing.add('Live Face Verification Selfie');
    }

    final allMissing = <String>[
      ...basicMissing,
      ...identityMissing,
      ...faceMissing,
      ...vehicleMissing,
    ];

    OnboardingStepTarget? firstMissing;
    if (basicMissing.isNotEmpty) {
      firstMissing = OnboardingStepTarget.basicDetails;
    } else if (identityMissing.isNotEmpty) {
      firstMissing = OnboardingStepTarget.identityDocs;
    } else if (faceMissing.isNotEmpty) {
      firstMissing = OnboardingStepTarget.faceVerification;
    } else if (vehicleMissing.isNotEmpty) {
      firstMissing = OnboardingStepTarget.vehicleDetails;
    }

    return DriverOnboardingValidationResult(
      basicDetailsComplete: basicMissing.isEmpty,
      identityDocsComplete: identityMissing.isEmpty,
      vehicleComplete: vehicleMissing.isEmpty,
      faceVerified: faceMissing.isEmpty,
      basicDetailsMissing: basicMissing,
      identityDocsMissing: identityMissing,
      vehicleMissing: vehicleMissing,
      faceMissing: faceMissing,
      missingItems: allMissing,
      firstMissingStep: firstMissing,
    );
  }

  void reset() {
    _role = 'DRIVER';
    _fullName = '';
    _dateOfBirth = null;
    _gender = 'Male';
    _email = '';
    _phoneNumber = '';
    _address = '';
    _emergencyContactName = '';
    _emergencyContactPhone = '';
    _isCorporate = false;
    _vehicleType = '';
    _carModel = '';
    _color = '';
    _registrationNumber = '';
    _modelYear = '';
    _dlNumber = '';
    _rcNumber = '';
    _companyName = '';
    _gstNumber = '';
    _panNumber = '';
    _profilePhotoUrl = null;
    _drivingLicenseUrl = null;
    _rcBookUrl = null;
    _rcFrontUrl = null;
    _rcBackUrl = null;
    _insuranceUrl = null;
    _vehiclePhotoUrl = null;
    _aadharFrontUrl = null;
    _aadharBackUrl = null;
    _panCardUrl = null;
    _selfieUrl = null;
    _aadhaarVerifiedDigitally = false;
    _panVerifiedDigitally = false;
    _dlVerifiedDigitally = false;
    _rcVerifiedDigitally = false;
    _insuranceVerifiedDigitally = false;
    _insurancePolicyNumber = '';
    _insuranceCompany = '';
    _insuranceExpiry = '';
    _pendingMissingTarget = null;
    _pendingMissingBanner = null;
    _rejectedItems = [];
    _resolvedRejectedKeys.clear();
    notifyListeners();
  }
}
