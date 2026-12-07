import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:fluttertoast/fluttertoast.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:provider/provider.dart';
import '../../services/auth_service.dart';
import '../../services/onboarding_provider.dart';

import '../../routes/app_routes.dart';
import '../../services/driver_service.dart';
import '../../theme/app_colors.dart';
import './widgets/kyc_banking_section_widget.dart';
import './widgets/kyc_documents_section_widget.dart';
import './widgets/kyc_driving_section_widget.dart';
import './widgets/kyc_identity_section_widget.dart';
import './widgets/kyc_selfie_widget.dart';
import './widgets/kyc_vehicle_section_widget.dart';
import '../../widgets/aadhaar_consent_sheet.dart';

class KycUploadScreen extends StatefulWidget {
  const KycUploadScreen({super.key});

  @override
  State<KycUploadScreen> createState() => _KycUploadScreenState();
}

class _KycUploadScreenState extends State<KycUploadScreen> {
  final _formKey = GlobalKey<FormState>();
  bool _isSubmitting = false;
  String? _submitError;

  // Form data holders
  final Map<String, dynamic> _formData = {
    'full_name': '',
    'phone': '',
    'aadhaar': '',
    'pan': '',
    'dl_number': '',
    'vehicle_type': '',
    'vehicle_number': '',
    'rc_number': '',
    'account_holder_name': '',
    'bank_name': '',
    'account_number': '',
    'ifsc': '',
  };

  String? _selfieUrl;
  final Map<String, String?> _uploadedDocs = {
    'dl_front': null,
    'dl_back': null,
    'rc_book': null,
    'insurance': null,
    'aadhaar_doc': null,
  };

  final Map<String, Uint8List?> _docBytes = {};

  // ─── Helper function to upload files to Cloudflare R2 via DriverService ──────────────
  Future<String?> _uploadToStorage(String? localPath, Uint8List? bytes, String prefix) async {
    if (localPath == null || localPath.isEmpty) return null;

    // If it is already a valid cloud path from a previous upload, skip upload
    if (!localPath.startsWith('blob:') && !localPath.startsWith('/') && !localPath.startsWith('file://')) {
      return localPath;
    }

    try {
      final List<int> fileBytes = bytes ?? (await http.get(Uri.parse(localPath))).bodyBytes;
      final fileName = '${prefix}_${DateTime.now().millisecondsSinceEpoch}.jpg';

      final res = await DriverService.instance.uploadKycDocument(
        documentType: prefix.toUpperCase(),
        fileBytes: fileBytes,
        fileName: fileName,
      );

      if (res is Map<String, dynamic>) {
        return res['url'] ?? res['fileUrl'] ?? res['data']?['url']?.toString() ?? fileName;
      }
      return fileName;
    } catch (e) {
      debugPrint('Cloudflare R2 Upload Error for $prefix: $e');
      return null;
    }
  }

  Future<void> _submitKyc() async {
    if (!_formKey.currentState!.validate()) return;
    _formKey.currentState!.save();

    // The Aadhaar image may only be uploaded and processed after the driver's consent is recorded.
    final hasAadhaar = _uploadedDocs['aadhaar_doc'] != null || _docBytes['aadhaar_doc'] != null;
    if (hasAadhaar) {
      bool? consented;
      try {
        consented = await withAadhaarConsent<bool>(context, () async => true);
      } catch (e) {
        if (!mounted) return;
        setState(() => _submitError = DigioService.friendlyErrorMessage(e) ?? e.toString());
        return;
      }
      if (consented != true) {
        if (!mounted) return;
        setState(() => _submitError = 'Aadhaar consent is required to submit your Aadhaar. Remove the Aadhaar image or accept the consent.');
        return;
      }
      if (!mounted) return;
    }

    setState(() {
      _isSubmitting = true;
      _submitError = null;
    });

    try {
      final user = AuthService.instance.currentUser;
      if (user == null) {
        throw Exception('You must be signed in to submit KYC.');
      }

      // 1. Upload all local images to Cloudflare R2 first
      final selfiePath = await _uploadToStorage(_selfieUrl, null, 'selfie');
      final dlFrontPath = await _uploadToStorage(_uploadedDocs['dl_front'], _docBytes['dl_front'], 'dl_front');
      final dlBackPath = await _uploadToStorage(_uploadedDocs['dl_back'], _docBytes['dl_back'], 'dl_back');
      final rcBookPath = await _uploadToStorage(_uploadedDocs['rc_book'], _docBytes['rc_book'], 'rc_book');
      final insurancePath = await _uploadToStorage(_uploadedDocs['insurance'], _docBytes['insurance'], 'insurance');
      final aadhaarPath = await _uploadToStorage(_uploadedDocs['aadhaar_doc'], _docBytes['aadhaar_doc'], 'aadhaar');

      // 2. Map dynamic vehicle_type for authoritative database
      final rawVehicleType = (_formData['vehicle_type'] as String?) ?? '';
      if (rawVehicleType.trim().isEmpty) {
        throw Exception('Select an active vehicle category before submitting KYC.');
      }
      final dynamicVehicleType = rawVehicleType.toUpperCase();

      final bankAcc = (_formData['account_number'] as String?)?.trim();
      final bankIfsc = (_formData['ifsc'] as String?)?.trim().toUpperCase();
      final bankName = (_formData['bank_name'] as String?)?.trim();
      final bankHolder = (_formData['account_holder_name'] as String?)?.trim() ?? _formData['full_name'];

      if (!mounted) return;
      final onboarding = context.read<OnboardingProvider>();
      final isFleet = (AuthService.instance.currentUser?.isFleetDriver ?? false) ||
          onboarding.isJoiningFleet;

      final effectiveSelfie = selfiePath ?? _selfieUrl;
      final effectiveDlFront = dlFrontPath ?? _uploadedDocs['dl_front'];
      final effectiveDlBack = dlBackPath ?? _uploadedDocs['dl_back'];
      final effectiveRcDoc = rcBookPath ?? _uploadedDocs['rc_book'];
      final effectiveInsurance = insurancePath ?? _uploadedDocs['insurance'];
      final effectiveAadhaar = aadhaarPath ?? _uploadedDocs['aadhaar_doc'];

      final documentUrls = <String>[
        if (effectiveSelfie != null && effectiveSelfie.isNotEmpty) effectiveSelfie,
        if (effectiveDlFront != null && effectiveDlFront.isNotEmpty) effectiveDlFront,
        if (effectiveDlBack != null && effectiveDlBack.isNotEmpty) effectiveDlBack,
        if (effectiveRcDoc != null && effectiveRcDoc.isNotEmpty) effectiveRcDoc,
        if (effectiveInsurance != null && effectiveInsurance.isNotEmpty) effectiveInsurance,
        if (effectiveAadhaar != null && effectiveAadhaar.isNotEmpty) effectiveAadhaar,
      ];

      final vehiclePlate = (_formData['vehicle_number'] as String?)?.trim().toUpperCase();
      final rcNumber = (_formData['rc_number'] as String?)?.trim().toUpperCase();
      final dlNumber = (_formData['dl_number'] as String?)?.trim().toUpperCase();
      final panNumber = (_formData['pan'] as String?)?.trim().toUpperCase();

      if (!isFleet &&
          bankAcc != null &&
          bankAcc.isNotEmpty &&
          bankIfsc != null &&
          bankIfsc.isNotEmpty) {
        await DriverService.instance.updateBankDetails(
          bankAccountName: bankHolder ?? 'Driver',
          bankAccountNumber: bankAcc,
          bankIfsc: bankIfsc,
          bankName: bankName,
        ).catchError((_) => null);
      }

      // 3. Authoritative Backend Submission via DriverService (transitions status to UNDER_REVIEW)
      await DriverService.instance.submitKyc(
        fleetCode: onboarding.isJoiningFleet && onboarding.fleetCode.isNotEmpty
            ? onboarding.fleetCode
            : null,
        fullName: (_formData['full_name'] as String?)?.trim(),
        phone: (_formData['phone'] as String?)?.trim(),
        dlNumber: dlNumber,
        licenseNumber: dlNumber,
        panNumber: (panNumber != null && panNumber.isNotEmpty) ? panNumber : null,
        rcNumber: (rcNumber != null && rcNumber.isNotEmpty) ? rcNumber : null,
        profilePhotoUrl: effectiveSelfie,
        dlFrontUrl: effectiveDlFront,
        dlBackUrl: effectiveDlBack,
        rcDocUrl: effectiveRcDoc,
        rcFrontUrl: effectiveRcDoc,
        insuranceDocUrl: effectiveInsurance,
        aadharFrontUrl: effectiveAadhaar,
        documentUrls: documentUrls,
        vehicleDetails: {
          'vehicleType': dynamicVehicleType,
          if (vehiclePlate != null && vehiclePlate.isNotEmpty) 'vehiclePlate': vehiclePlate,
          if (vehiclePlate != null && vehiclePlate.isNotEmpty) 'plateNumber': vehiclePlate,
          if (rcNumber != null && rcNumber.isNotEmpty) 'rcNumber': rcNumber,
        },
      );

      // Trigger non-blocking Digio automated verification checks
      if (effectiveSelfie != null && effectiveSelfie.isNotEmpty) {
        DigioService.instance.checkStoredLiveness(imageUrl: effectiveSelfie).catchError((_) => <String, dynamic>{});
      }
      if (aadhaarPath != null && aadhaarPath.isNotEmpty) {
        DigioService.instance.maskStoredAadhaar(documentUrl: aadhaarPath, side: 'FRONT').catchError((_) => <String, dynamic>{});
      }

      if (!mounted) return;
      setState(() => _isSubmitting = false);
      Fluttertoast.showToast(
        msg: 'KYC submitted! Awaiting admin review.',
        toastLength: Toast.LENGTH_LONG,
      );
      context.go(AppRoutes.waitlistGateScreen);
    } catch (e) {
      if (!mounted) return;
      final clean = e.toString().replaceFirst('Exception: ', '').trim();
      setState(() {
        _isSubmitting = false;
        _submitError = clean.isNotEmpty
            ? clean
            : 'Please complete all required verification steps in onboarding before submitting.';
      });
      debugPrint('KYC submit error: $e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Scaffold(
      backgroundColor: isDark ? AppColors.bgDark : AppColors.bgLight,
      appBar: AppBar(
        backgroundColor: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
        elevation: 0,
        leading: GestureDetector(
          onTap: () {
            if (context.canPop()) {
              context.pop(); 
            } else {
              context.go(AppRoutes.authScreen); 
            }
          },
          child: Icon(
            Icons.arrow_back_rounded,
            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
          ),
        ),
        title: Text(
          'KYC Onboarding',
          style: TextStyle(
            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
            fontSize: 18,
            fontWeight: FontWeight.w600,
          ),
        ),
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(1),
          child: Container(
            height: 1,
            color: isDark ? AppColors.borderDark : AppColors.borderLight,
          ), 
        ),
      ),
      body: SafeArea(
        child: Form(
          key: _formKey,
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: Column(
              children: [
                KycSelfieWidget(
                  selfieUrl: _selfieUrl,
                  onSelfieChanged: (url) => setState(() => _selfieUrl = url),
                ),
                const SizedBox(height: 24),
                KycIdentitySectionWidget(
                  onSaved: (data) => _formData.addAll(data),
                ),
                const SizedBox(height: 24),
                KycDrivingSectionWidget(
                  onSaved: (data) => _formData.addAll(data),
                ),
                const SizedBox(height: 24),
                KycVehicleSectionWidget(
                  initialVehicleType: _formData['vehicle_type'] as String,
                  onVehicleTypeChanged: (type) =>
                      setState(() => _formData['vehicle_type'] = type),
                  onSaved: (data) => _formData.addAll(data),
                ),
                if (!(AuthService.instance.currentUser?.isFleetDriver ?? false) &&
                    !context.watch<OnboardingProvider>().isJoiningFleet) ...[
                  const SizedBox(height: 24),
                  KycBankingSectionWidget(
                    onSaved: (data) => _formData.addAll(data),
                  ),
                ],
                const SizedBox(height: 24),
                
                KycDocumentsSectionWidget(
                  uploadedDocs: _uploadedDocs,
                  onDocUploaded: (key, filePath, fileBytes) {
                    setState(() {
                      _uploadedDocs[key] = filePath;
                      _docBytes[key] = fileBytes;
                    });
                  },
                ),
                
                if (_submitError != null) ...[
                  const SizedBox(height: 16),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: AppColors.error.withAlpha(26),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(
                        color: AppColors.error.withAlpha(77),
                      ),
                    ),
                    child: Text(
                      _submitError!,
                      style: TextStyle(
                        color: AppColors.error,
                        fontSize: 13,
                      ),
                    ),
                  ),
                ],
                const SizedBox(height: 32),
                SizedBox(
                  height: 52,
                  child: ElevatedButton(
                    onPressed: _isSubmitting ? null : _submitKyc,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: isDark ? AppColors.accentGreenLight : AppColors.accentGreenDark, 
                      foregroundColor: isDark ? AppColors.bgDark : Colors.white, 
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                      ),
                      disabledBackgroundColor: (isDark ? AppColors.accentGreenLight : AppColors.accentGreenDark).withValues(alpha: 0.4),
                    ),
                    child: _isSubmitting
                        ? Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              SizedBox(
                                width: 20,
                                height: 20,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  color: isDark ? AppColors.bgDark : Colors.white, 
                                ),
                              ),
                              const SizedBox(width: 12),
                              Text(
                                'Submitting...',
                                style: TextStyle(
                                  fontWeight: FontWeight.w600,
                                  fontSize: 15,
                                  color: isDark ? AppColors.bgDark : Colors.white,
                                ),
                              ),
                            ],
                          )
                        : Text(
                            'Submit KYC for Review',
                            style: TextStyle(
                              fontWeight: FontWeight.w700,
                              fontSize: 15,
                              color: isDark ? AppColors.bgDark : Colors.white,
                            ),
                          ),
                  ),
                ),
                const SizedBox(height: 40),
              ],
            ),
          ),
        ),
      ),
    );
  }
}