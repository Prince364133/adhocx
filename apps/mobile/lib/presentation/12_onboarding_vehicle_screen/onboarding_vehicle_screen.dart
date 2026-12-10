import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';

import '../../core/utils/app_toast.dart';
import '../../core/utils/name_utils.dart';
import '../../routes/app_routes.dart';
import '../../services/auth_provider.dart';
import '../../services/auth_service.dart';
import '../../services/driver_service.dart';
import '../../services/onboarding_provider.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_radius.dart';
import '../../theme/app_spacing.dart';
import '../../theme/app_typography.dart';
import '../../widgets/common/app_primary_button.dart';
import '../../widgets/common/app_stepper_header.dart';



/// Screen 12: Step 3 of 3: Vehicle Verification & Documents (Matches Add Vehicle layout).
class OnboardingVehicleScreen extends StatefulWidget {
  const OnboardingVehicleScreen({super.key});

  @override
  State<OnboardingVehicleScreen> createState() =>
      _OnboardingVehicleScreenState();
}

class _OnboardingVehicleScreenState extends State<OnboardingVehicleScreen> {
  final _formKey = GlobalKey<FormState>();
  final _plateController = TextEditingController();
  final _modelNameController = TextEditingController();
  final _yearController = TextEditingController();
  final _colorController = TextEditingController();

  String _category = '';
  bool _isSubmitting = false;
  String? _inlineErrorMessage;
  final Map<String, bool> _uploadingState = {};
  final ImagePicker _picker = ImagePicker();

  List<Map<String, dynamic>> _vehicleOptions = [];
  bool _loadingCategories = true;

  @override
  void initState() {
    super.initState();
    final onboarding = context.read<OnboardingProvider>();
    _category = onboarding.vehicleType.toUpperCase();
    _plateController.text = onboarding.registrationNumber;
    if (onboarding.carModel.isNotEmpty &&
        !_vehicleOptions.any((v) =>
            (v['label'] as String).toLowerCase() ==
            onboarding.carModel.toLowerCase())) {
      _modelNameController.text = onboarding.carModel;
    }
    _yearController.text = onboarding.modelYear;
    _colorController.text = onboarding.color;
    _inlineErrorMessage =
        onboarding.consumeMissingPromptFor(OnboardingStepTarget.vehicleDetails);

    _plateController.addListener(_clearErrorOnType);
    _modelNameController.addListener(_clearErrorOnType);
    _yearController.addListener(_clearErrorOnType);
    _colorController.addListener(_clearErrorOnType);

    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      _loadCategoriesAndProfile();
    });
  }

  Future<void> _loadCategoriesAndProfile() async {
    await _loadDynamicCategories();
    await _loadExistingData();
    if (!mounted) return;
    if (!_vehicleOptions.any((v) => v['id'] == _category)) {
      _category = _vehicleOptions.isNotEmpty ? _vehicleOptions.first['id'] as String : '';
    }
    if (_category.isNotEmpty) _syncCategoryToProvider(_category);
    setState(() {});
  }

  void _clearErrorOnType() {
    if (mounted) {
      context.read<OnboardingProvider>().setVehicleDetails(
            vehicleType: _category,
            carModel: _modelNameController.text.trim(),
            color: _colorController.text.trim(),
            registrationNumber: _plateController.text.trim().toUpperCase(),
            modelYear: _yearController.text.trim(),
            notify: false,
          );
    }
    if (_inlineErrorMessage != null && mounted) {
      setState(() {
        _inlineErrorMessage = null;
      });
    }
  }

  void _syncCategoryToProvider(String catId) {
    final modelText = _modelNameController.text.trim();
    context.read<OnboardingProvider>().setVehicleDetails(
      vehicleType: catId,
      carModel: modelText,
      color: _colorController.text.trim(),
      registrationNumber: _plateController.text.trim().toUpperCase(),
      modelYear: _yearController.text.trim(),
    );
  }

  Future<void> _loadExistingData() async {
    try {
      final onboarding = context.read<OnboardingProvider>();
      final results = await Future.wait<dynamic>([
        DriverService.instance.getProfile(),
        DigioService.instance
            .getMyVerifications(force: true)
            .catchError((_) => <String, dynamic>{}),
      ]);
      if (!mounted) return;

      onboarding.syncFromDigioLatest(
        DigioService.instance.latestByTypeNotifier.value,
      );

      final profile = results[0];
      if (profile is Map) {
        final profileMap = Map<String, dynamic>.from(profile);
        onboarding.hydrateFromDriverProfile(profileMap);
      }
      final profilePlate = (profile is Map ? profile['vehiclePlate']?.toString().trim() : null) ?? '';
      final preferredPlate = profilePlate.isNotEmpty
          ? profilePlate
          : (onboarding.rcNumber.isNotEmpty
              ? onboarding.rcNumber
              : onboarding.registrationNumber);
      if (_plateController.text.isEmpty && preferredPlate.isNotEmpty) {
        _plateController.text = preferredPlate;
      }
      if (_modelNameController.text.isEmpty && onboarding.carModel.isNotEmpty) {
        _modelNameController.text = onboarding.carModel;
      }
      if (_yearController.text.isEmpty && onboarding.modelYear.isNotEmpty) {
        _yearController.text = onboarding.modelYear;
      }
      if (_colorController.text.isEmpty && onboarding.color.isNotEmpty) {
        _colorController.text = onboarding.color;
      }
      if (profile['vehicleType'] != null &&
          onboarding.vehicleType.isEmpty &&
          _vehicleOptions.any((v) => v['id'] == profile['vehicleType'].toString().toUpperCase())) {
        final vType = profile['vehicleType'].toString().toUpperCase();
        setState(() {
          _category = vType;
        });
        _syncCategoryToProvider(vType);
      } else if (profile['vehicleModel'] != null && onboarding.vehicleType.isEmpty) {
        final vModel = profile['vehicleModel'].toString().toLowerCase();
        final match = _vehicleOptions.firstWhere(
          (v) => (v['label'] as String? ?? '').toLowerCase() == vModel ||
                 (v['id'] as String? ?? '').toLowerCase() == vModel,
          orElse: () => {},
        );
        if (match.isNotEmpty && match['id'] != null) {
          final matchedCat = match['id'] as String;
          setState(() {
            _category = matchedCat;
          });
          _syncCategoryToProvider(matchedCat);
        }
      }
      if (_modelNameController.text.isEmpty && profile['vehicleModel'] != null) {
        _modelNameController.text = profile['vehicleModel'].toString().trim();
      }
      if (profile['rcFrontUrl'] != null && onboarding.rcFrontUrl == null) {
        onboarding.setDocumentUrl('RC_FRONT', profile['rcFrontUrl'].toString());
      }
      if (profile['rcBackUrl'] != null && onboarding.rcBackUrl == null) {
        onboarding.setDocumentUrl('RC_BACK', profile['rcBackUrl'].toString());
      }
      if (profile['rcDocUrl'] != null && onboarding.rcFrontUrl == null) {
        onboarding.setDocumentUrl('RC_FRONT', profile['rcDocUrl'].toString());
      }
      if (profile['insuranceDocUrl'] != null && onboarding.insuranceUrl == null) {
        onboarding.setDocumentUrl('INSURANCE', profile['insuranceDocUrl'].toString());
      }
      setState(() {});
    } catch (_) {}
  }

  Future<void> _loadDynamicCategories() async {
    try {
      final tiers = await DriverService.instance.getVehicleCategories(forceRefresh: true);
      final activeTiers = tiers.where((t) =>
          t['isActive'] != false &&
          t['vehicleType'] is String &&
          (t['vehicleType'] as String).trim().isNotEmpty).toList();
      if (mounted) {
        setState(() {
          _vehicleOptions = activeTiers.map((t) {
            final vType = (t['vehicleType'] as String).toUpperCase();
            final iconKey = t['iconKey'] as String? ?? '';
            IconData icon = Icons.directions_car_rounded;
            if (iconKey == 'bike') {
              icon = Icons.two_wheeler_rounded;
            } else if (iconKey == 'bus') {
              icon = Icons.directions_bus_rounded;
            } else if (iconKey == 'truck') {
              icon = Icons.local_shipping_rounded;
            }

            final hidePricing = (mounted &&
                    context.read<OnboardingProvider>().isJoiningFleet) ||
                (AuthService.instance.currentUser?.isFleetDriver ?? false);
            return {
              'id': vType,
              'label': t['categoryLabel'] ?? vType,
              'subtitle': t['seatingCapacity'] ?? t['description'] ?? '',
              'icon': icon,
              'perKmRate': hidePricing ? 0.0 : ((t['perKmRate'] as num?)?.toDouble() ?? 0.0),
              'baseFare': hidePricing ? 0.0 : ((t['baseFare'] as num?)?.toDouble() ?? 0.0),
              'baseKm': hidePricing ? 0 : ((t['baseKm'] as num?)?.toInt() ?? 0),
              'description': t['description'] ?? '',
            };
          }).toList();

          if (!_vehicleOptions.any((v) => v['id'] == _category)) _category = '';
        });
      }
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loadingCategories = false);
    }
  }

  @override
  void dispose() {
    _plateController.removeListener(_clearErrorOnType);
    _modelNameController.removeListener(_clearErrorOnType);
    _yearController.removeListener(_clearErrorOnType);
    _colorController.removeListener(_clearErrorOnType);
    _plateController.dispose();
    _modelNameController.dispose();
    _yearController.dispose();
    _colorController.dispose();
    super.dispose();
  }

  Future<void> _showDocumentSourcePicker(String docType, String docTitle) async {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    showModalBottomSheet(
      context: context,
      useRootNavigator: true,
      backgroundColor: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(AppRadius.lg)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.lg,
            vertical: AppSpacing.md,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 40,
                height: 4,
                margin: const EdgeInsets.only(bottom: AppSpacing.md),
                decoration: BoxDecoration(
                  color: isDark ? AppColors.borderDark : AppColors.borderLight,
                  borderRadius: BorderRadius.circular(AppRadius.pill),
                ),
              ),
              Text(
                'Upload $docTitle',
                style: AppTypography.h3(
                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                  fontWeight: FontWeight.bold,
                ),
              ),
              const SizedBox(height: AppSpacing.md),
              ListTile(
                leading: Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: AppColors.primary.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(AppRadius.sm),
                  ),
                  child: Icon(Icons.camera_alt_rounded, color: isDark ? AppColors.primaryLight : AppColors.primary),
                ),
                title: Text(
                  'Take Photo with Camera',
                  style: AppTypography.body(
                    color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                subtitle: Text(
                  'Capture document directly using camera',
                  style: AppTypography.caption(
                    color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                  ),
                ),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickAndUpload(docType, docTitle, ImageSource.camera);
                },
              ),
              const Divider(height: 1),
              ListTile(
                leading: Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: AppColors.accentGreenDark.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(AppRadius.sm),
                  ),
                  child: Icon(Icons.photo_library_rounded, color: isDark ? AppColors.accentGreenLight : AppColors.accentGreenDark),
                ),
                title: Text(
                  'Choose from Gallery',
                  style: AppTypography.body(
                    color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                subtitle: Text(
                  'Select existing image from photo library',
                  style: AppTypography.caption(
                    color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                  ),
                ),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickAndUpload(docType, docTitle, ImageSource.gallery);
                },
              ),
              const Divider(height: 1),
              ListTile(
                leading: Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: AppColors.warning.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(AppRadius.sm),
                  ),
                  child: const Icon(Icons.picture_as_pdf_rounded, color: AppColors.warningText),
                ),
                title: Text(
                  'Choose PDF / Document File',
                  style: AppTypography.body(
                    color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                subtitle: Text(
                  'Upload PDF or scanned image file (up to 10MB)',
                  style: AppTypography.caption(
                    color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                  ),
                ),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickDocumentFile(docType, docTitle);
                },
              ),
              const SizedBox(height: AppSpacing.sm),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _pickAndUpload(
    String docType,
    String docTitle,
    ImageSource source,
  ) async {
    try {
      final XFile? pickedFile = await _picker.pickImage(
        source: source,
        imageQuality: 85,
        maxWidth: 1920,
        maxHeight: 1920,
      );
      if (pickedFile == null) return;
      final bytes = await pickedFile.readAsBytes();
      final ext = pickedFile.name.split('.').last.toLowerCase();
      await _uploadDocumentBytes(
        docType: docType,
        docTitle: docTitle,
        bytes: bytes,
        ext: ext.isEmpty ? 'jpg' : ext,
      );
    } catch (e) {
      if (mounted) {
        final cleanMsg = AppToast.cleanErrorMessage(e);
        setState(() => _inlineErrorMessage = 'Failed to pick $docTitle: $cleanMsg');
        AppToast.showError('Failed to pick $docTitle: $cleanMsg', context: context);
      }
    }
  }

  Future<void> _pickDocumentFile(String docType, String docTitle) async {
    try {
      final picked = await FilePicker.pickFile(
        type: FileType.custom,
        allowedExtensions: const ['pdf', 'jpg', 'jpeg', 'png'],
      );
      if (picked == null) return;
      final bytes = await picked.readAsBytes();
      if (bytes.isEmpty) {
        throw Exception('Could not read the selected file.');
      }
      if (bytes.length > 10 * 1024 * 1024) {
        throw Exception('File exceeds the 10MB upload limit.');
      }
      final ext = (picked.extension ?? picked.name.split('.').last).toLowerCase();
      await _uploadDocumentBytes(
        docType: docType,
        docTitle: docTitle,
        bytes: bytes,
        ext: ext.isEmpty ? 'pdf' : ext,
      );
    } catch (e) {
      if (mounted) {
        final cleanMsg = AppToast.cleanErrorMessage(e);
        setState(() => _inlineErrorMessage = 'Failed to pick $docTitle: $cleanMsg');
        AppToast.showError('Failed to pick $docTitle: $cleanMsg', context: context);
      }
    }
  }

  Future<void> _uploadDocumentBytes({
    required String docType,
    required String docTitle,
    required List<int> bytes,
    required String ext,
  }) async {
    final driverService = context.read<DriverService>();
    final onboarding = context.read<OnboardingProvider>();

    setState(() {
      _uploadingState[docType] = true;
      _inlineErrorMessage = null;
    });

    try {
      final normalizedExt = (ext == 'pdf' || ext == 'png' || ext == 'jpeg' || ext == 'jpg')
          ? ext
          : 'jpg';
      final mimeType = normalizedExt == 'pdf'
          ? 'application/pdf'
          : (normalizedExt == 'png' ? 'image/png' : 'image/jpeg');
      final filename = '${docType.toLowerCase()}_${DateTime.now().millisecondsSinceEpoch}.$normalizedExt';

      final res = await driverService.uploadKycDocument(
        documentType: docType,
        fileBytes: bytes,
        filename: filename,
        mimeType: mimeType,
      );

      final uploadedUrl = res['url'];
      if (uploadedUrl == null || uploadedUrl.toString().isEmpty) {
        throw Exception('Upload succeeded but no URL returned from server');
      }

      onboarding.setDocumentUrl(docType, uploadedUrl);
      onboarding.markRejectedItemResolved(docType);

      // Background OCR & quality check for Vehicle RC image upload
      if (docType == 'RC_FRONT' && normalizedExt != 'pdf') {
        DigioService.instance
            .analyzeStoredIdCard(
              frontDocUrl: uploadedUrl.toString(),
              expectedIds: const ['RC'],
              saveMaskedToDriver: false,
            )
            .then((res) {
          final summary = res['summary'];
          if (summary is Map && summary['idNumber'] != null) {
            final extractedRc = summary['idNumber']
                .toString()
                .trim()
                .toUpperCase()
                .replaceAll(RegExp(r'[\s-]+'), '');
            if (extractedRc.length >= 6) {
              onboarding.setKycIdentifiers(rcNumber: extractedRc);
              if (_plateController.text.trim().isEmpty && mounted) {
                _plateController.text = extractedRc;
              }
            }
          }
          if (mounted && res['complianceOk'] == false) {
            AppToast.showInfo(
              res['complianceNotes']?.toString() ?? 'RC photo uploaded; clearer image recommended.',
              context: context,
            );
          }
        }).catchError((_) {});
      }

      if (mounted) {
        AppToast.showSuccess('$docTitle uploaded — pending admin review', context: context);
      }
    } catch (e) {
      if (mounted) {
        final cleanMsg = AppToast.cleanErrorMessage(e);
        setState(() => _inlineErrorMessage = 'Failed to upload $docTitle: $cleanMsg');
        AppToast.showError('Failed to upload $docTitle: $cleanMsg', context: context);
      }
    } finally {
      if (mounted) setState(() => _uploadingState[docType] = false);
    }
  }

  Future<void> _handleSubmit() async {
    if (!_vehicleOptions.any((v) => v['id'] == _category)) {
      const msg = 'Please select an active vehicle category.';
      setState(() => _inlineErrorMessage = msg);
      AppToast.showError(msg, context: context);
      return;
    }
    if (!_formKey.currentState!.validate()) {
      const msg = 'Please fill in all mandatory vehicle details correctly.';
      setState(() => _inlineErrorMessage = msg);
      AppToast.showError(msg, context: context);
      return;
    }

    final onboarding = context.read<OnboardingProvider>();
    final driverService = context.read<DriverService>();
    final vDocs = DigioService.verifiedDocsFromMap(
      DigioService.instance.latestByTypeNotifier.value,
    );
    final bool rcVerifiedDigitally =
        onboarding.isRcVerifiedDigitally || vDocs['rc'] == true;
    final bool insSatisfied = onboarding.isInsuranceSatisfied;

    if (onboarding.rcFrontUrl == null &&
        onboarding.rcBookUrl == null &&
        !rcVerifiedDigitally) {
      const msg = 'Please upload your Vehicle RC (Front) document.';
      setState(() => _inlineErrorMessage = msg);
      AppToast.showError(msg, context: context);
      return;
    }

    if (onboarding.rcBackUrl == null && !rcVerifiedDigitally) {
      const msg = 'Please upload your Vehicle RC (Back) or Commercial Permit document.';
      setState(() => _inlineErrorMessage = msg);
      AppToast.showError(msg, context: context);
      return;
    }

    if (!insSatisfied) {
      const msg = 'Please upload your Commercial Vehicle Insurance Certificate.';
      setState(() => _inlineErrorMessage = msg);
      AppToast.showError(msg, context: context);
      return;
    }

    if (onboarding.isResubmissionMode) {
      final pendingDocs = <String>[];
      if (onboarding.isItemRejected('RC_FRONT') &&
          !onboarding.isItemResolved('RC_FRONT')) {
        pendingDocs.add('Vehicle RC (Front)');
      }
      if (onboarding.isItemRejected('RC_BACK') &&
          !onboarding.isItemResolved('RC_BACK')) {
        pendingDocs.add('Vehicle RC (Back) / Commercial Permit');
      }
      if (onboarding.isItemRejected('INSURANCE') &&
          !onboarding.isItemResolved('INSURANCE')) {
        pendingDocs.add('Commercial Insurance Certificate');
      }
      if (pendingDocs.isNotEmpty) {
        final msg =
            'Please re-upload the flagged document(s): ${pendingDocs.join(", ")}';
        setState(() => _inlineErrorMessage = msg);
        AppToast.showError(msg, context: context);
        return;
      }
    }

    final plate = _plateController.text.trim().toUpperCase();
    final year = _yearController.text.trim();
    final color = _colorController.text.trim();
    final makeModel = _modelNameController.text.trim();

    onboarding.setVehicleDetails(
      vehicleType: _category,
      carModel: makeModel,
      color: color,
      registrationNumber: plate,
      modelYear: year,
    );

    setState(() {
      _isSubmitting = true;
      _inlineErrorMessage = null;
    });

    try {
      // Save Vehicle details as draft on backend while keeping verificationStatus = PENDING.
      // Final verification submission happens exclusively in Step 5 (OnboardingReviewScreen)
      // after all 4 pillars (Basic Details, Identity Docs, Face Verification, Vehicle & Docs) are validated.
      await driverService.updateProfile({
        'vehicleType': _category,
        'vehicleModel': makeModel,
        'vehiclePlate': plate,
        'vehicleColor': color,
        'modelYear': year,
        'rcNumber': plate,
        if (!isPlaceholderName(onboarding.fullName))
          'fullName': onboarding.fullName.trim(),
        if (onboarding.phone.isNotEmpty) 'phone': onboarding.phone,
        if (onboarding.address.isNotEmpty) 'address': onboarding.address,
        if (onboarding.emergencyContactName.isNotEmpty)
          'emergencyContactName': onboarding.emergencyContactName,
        if (onboarding.emergencyContactPhone.isNotEmpty)
          'emergencyContactPhone': onboarding.emergencyContactPhone,
        if (onboarding.dateOfBirth != null)
          'dateOfBirth':
              '${onboarding.dateOfBirth!.day}/${onboarding.dateOfBirth!.month}/${onboarding.dateOfBirth!.year}',
        if (onboarding.gender.isNotEmpty) 'gender': onboarding.gender,
      });

      onboarding.markRejectedItemResolved('VEHICLE_DETAILS', notify: false);

      // Refresh live session from backend so auth provider reflects saved draft
      UserModel? updatedUser;
      try {
        updatedUser = await AuthService.instance.fetchCurrentUser(forceRefresh: true);
      } catch (_) {}
      if (updatedUser != null && mounted) {
        context.read<AuthProvider>().setUser(updatedUser);
      }

      if (mounted) {
        AppToast.showSuccess(
          onboarding.isResubmissionMode
              ? 'Vehicle updates saved. Please review and re-submit your verification.'
              : 'Vehicle details saved. Review all sections to submit for verification.',
          context: context,
        );
        if (onboarding.isResubmissionMode) {
          final nextStep = onboarding.nextUnresolvedRejectedStep(
                afterStep: OnboardingStepTarget.vehicleDetails,
              ) ??
              onboarding.nextUnresolvedRejectedStep();
          if (nextStep != null && nextStep != OnboardingStepTarget.vehicleDetails) {
            switch (nextStep) {
              case OnboardingStepTarget.basicDetails:
                context.push(AppRoutes.onboardingPersonalScreen);
                break;
              case OnboardingStepTarget.identityDocs:
                context.push(AppRoutes.onboardingDocumentsScreen);
                break;
              case OnboardingStepTarget.faceVerification:
                context.push(AppRoutes.onboardingFaceVerificationScreen);
                break;
              case OnboardingStepTarget.vehicleDetails:
                context.push(AppRoutes.onboardingReviewScreen);
                break;
            }
            return;
          }
        }
        context.push(AppRoutes.onboardingReviewScreen);
      }
    } catch (e) {
      debugPrint('Error saving vehicle details draft: $e');
      if (mounted) {
        final cleanMsg = AppToast.cleanErrorMessage(e);
        setState(() => _inlineErrorMessage = cleanMsg);
        AppToast.showError(cleanMsg, context: context);
      }
    } finally {
      if (mounted) setState(() => _isSubmitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final onboarding = context.watch<OnboardingProvider>();

    return Scaffold(
      backgroundColor: isDark ? AppColors.bgDark : AppColors.bgLight,
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: Column(
              children: [
                Expanded(
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.symmetric(
                      horizontal: AppSpacing.xxl,
                      vertical: AppSpacing.lg,
                    ),
                    child: Form(
                      key: _formKey,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          // ── 5-Step Progress Header ─────────────────────────
                          AppStepperHeader(
                            currentStep: 4,
                            totalSteps: 5,
                            onBack: () {
                              onboarding.setVehicleDetails(
                                vehicleType: _category,
                                carModel: _modelNameController.text.trim(),
                                color: _colorController.text.trim(),
                                registrationNumber: _plateController.text.trim().toUpperCase(),
                                modelYear: _yearController.text.trim(),
                              );
                              if (context.canPop()) {
                                context.pop();
                              } else {
                                context.go(AppRoutes.onboardingFaceVerificationScreen);
                              }
                            },
                          ),
                          const SizedBox(height: AppSpacing.xl),

                          // ── Title & Subtitle ───────────────────────────────
                          Text(
                            'Add Vehicle Details',
                            style: AppTypography.h1(
                              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          const SizedBox(height: AppSpacing.xs),
                          Text(
                            'Step 4 of 5: Provide vehicle information and registration documents',
                            style: AppTypography.body(
                              color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                            ),
                          ),
                          const SizedBox(height: AppSpacing.lg),

                          // ── Inline Red Alert Banner ────────────────────────
                          if (_inlineErrorMessage != null) ...[
                            Container(
                              width: double.infinity,
                              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                              decoration: BoxDecoration(
                                color: AppColors.error.withValues(alpha: 0.12),
                                borderRadius: BorderRadius.circular(AppRadius.md),
                                border: Border.all(color: AppColors.error.withValues(alpha: 0.4)),
                              ),
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  const Icon(Icons.error_outline_rounded, color: AppColors.error, size: 20),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Text(
                                      _inlineErrorMessage!,
                                      style: AppTypography.body(
                                        color: isDark ? AppColors.errorContainer : AppColors.error,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(height: AppSpacing.md),
                          ],

                          // ── Resubmission Action Banner ─────────────────────
                          Builder(
                            builder: (context) {
                              final stepFlags = onboarding.rejectedItemsForStep(
                                OnboardingStepTarget.vehicleDetails,
                              );
                              if (!onboarding.isResubmissionMode || stepFlags.isEmpty) {
                                return const SizedBox.shrink();
                              }
                              return Padding(
                                padding: const EdgeInsets.only(bottom: AppSpacing.md),
                                child: Container(
                                  width: double.infinity,
                                  padding: const EdgeInsets.all(AppSpacing.md),
                                  decoration: BoxDecoration(
                                    color: AppColors.warning.withValues(alpha: 0.10),
                                    borderRadius: BorderRadius.circular(AppRadius.md),
                                    border: Border.all(
                                      color: AppColors.warning.withValues(alpha: 0.45),
                                    ),
                                  ),
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Row(
                                        children: [
                                          const Icon(
                                            Icons.assignment_late_outlined,
                                            color: AppColors.warningText,
                                            size: 18,
                                          ),
                                          const SizedBox(width: 8),
                                          Expanded(
                                            child: Text(
                                              'Action Needed: Re-upload Flagged Vehicle Items',
                                              style: AppTypography.body(
                                                color: isDark
                                                    ? AppColors.textPrimaryDark
                                                    : AppColors.textPrimaryLight,
                                                fontWeight: FontWeight.w700,
                                              ),
                                            ),
                                          ),
                                        ],
                                      ),
                                      const SizedBox(height: 6),
                                      ...stepFlags.map(
                                        (flag) => Padding(
                                          padding: const EdgeInsets.only(top: 4),
                                          child: Text(
                                            flag.note != null && flag.note!.trim().isNotEmpty
                                                ? '• ${flag.label}: ${flag.note!.trim()}'
                                                : '• ${flag.label}',
                                            style: AppTypography.caption(
                                              color: isDark
                                                  ? AppColors.textSecondaryDark
                                                  : AppColors.textSecondaryLight,
                                            ),
                                          ),
                                        ),
                                      ),
                                      const SizedBox(height: 6),
                                      Text(
                                        'Other previously submitted details and documents remain preserved.',
                                        style: AppTypography.caption(
                                          color: isDark
                                              ? AppColors.textMutedDark
                                              : AppColors.textMutedLight,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              );
                            },
                          ),

                          // ── Vehicle Category ───────────────────────────────
                          Text(
                            'Vehicle Category *',
                            style: AppTypography.caption(
                              color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          const SizedBox(height: 6),

                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md, vertical: 4),
                            decoration: BoxDecoration(
                              color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                              borderRadius: BorderRadius.circular(AppRadius.md),
                              border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
                            ),
                            child: DropdownButtonHideUnderline(
                              child: DropdownButton<String>(
                                value: _vehicleOptions.any((v) => v['id'] == _category)
                                    ? _category
                                    : (_vehicleOptions.isNotEmpty ? _vehicleOptions.first['id'] as String : null),
                                hint: Text(
                                  _loadingCategories ? 'Loading available cabs...' : 'Select vehicle category',
                                  style: TextStyle(
                                    fontSize: 13,
                                    color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                  ),
                                ),
                                isExpanded: true,
                                itemHeight: 64.0,
                                icon: _loadingCategories
                                    ? const SizedBox(
                                        width: 18,
                                        height: 18,
                                        child: CircularProgressIndicator(strokeWidth: 2),
                                      )
                                    : Icon(Icons.keyboard_arrow_down_rounded, color: AppColors.primary),
                                dropdownColor: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                                borderRadius: BorderRadius.circular(AppRadius.md),
                                selectedItemBuilder: (BuildContext context) {
                                  return _vehicleOptions.map((v) {
                                    return Row(
                                      crossAxisAlignment: CrossAxisAlignment.center,
                                      children: [
                                        Container(
                                          padding: const EdgeInsets.all(6),
                                          decoration: BoxDecoration(
                                            color: AppColors.primary.withValues(alpha: 0.1),
                                            borderRadius: BorderRadius.circular(AppRadius.sm),
                                          ),
                                          child: Icon(v['icon'] as IconData, size: 18, color: AppColors.primary),
                                        ),
                                        const SizedBox(width: 10),
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            mainAxisAlignment: MainAxisAlignment.center,
                                            mainAxisSize: MainAxisSize.min,
                                            children: [
                                              Text(
                                                v['label'] as String,
                                                style: AppTypography.body(
                                                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                                  fontWeight: FontWeight.bold,
                                                ),
                                              ),
                                              Text(
                                                v['subtitle'] as String,
                                                style: TextStyle(
                                                  fontSize: 11,
                                                  color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                                ),
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                              ),
                                            ],
                                          ),
                                        ),
                                      ],
                                    );
                                  }).toList();
                                },
                                items: _vehicleOptions.map((v) {
                                  final isSelected = v['id'] == _category;
                                  return DropdownMenuItem<String>(
                                    value: v['id'] as String,
                                    child: Row(
                                      crossAxisAlignment: CrossAxisAlignment.center,
                                      children: [
                                        Container(
                                          padding: const EdgeInsets.all(8),
                                          decoration: BoxDecoration(
                                            color: isSelected
                                                ? AppColors.primary.withValues(alpha: 0.15)
                                                : (isDark ? AppColors.slate800 : AppColors.slate100),
                                            borderRadius: BorderRadius.circular(AppRadius.sm),
                                          ),
                                          child: Icon(
                                            v['icon'] as IconData,
                                            size: 20,
                                            color: isSelected
                                                ? AppColors.primary
                                                : (isDark ? AppColors.slate400 : AppColors.slate600),
                                          ),
                                        ),
                                        const SizedBox(width: 12),
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            mainAxisAlignment: MainAxisAlignment.center,
                                            children: [
                                              Text(
                                                v['label'] as String,
                                                style: TextStyle(
                                                  fontSize: 14,
                                                  fontWeight: isSelected ? FontWeight.bold : FontWeight.w600,
                                                  color: isSelected
                                                      ? AppColors.primary
                                                      : (isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight),
                                                ),
                                              ),
                                              Text(
                                                v['subtitle'] as String,
                                                style: TextStyle(
                                                  fontSize: 12,
                                                  color: isDark ? AppColors.slate400 : AppColors.slate600,
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                        if (isSelected)
                                          const Icon(Icons.check_circle_rounded, color: AppColors.primary, size: 20),
                                      ],
                                    ),
                                  );
                                }).toList(),
                                onChanged: (onboarding.isResubmissionMode &&
                                        !onboarding.isItemRejected('VEHICLE_DETAILS'))
                                    ? null
                                    : (val) {
                                        if (val != null) {
                                          setState(() {
                                            _category = val;
                                          });
                                          _syncCategoryToProvider(val);
                                        }
                                      },
                              ),
                            ),
                          ),
                          const SizedBox(height: AppSpacing.lg),

                          // ── Registration Number (Plate) ────────────────────
                          _buildTextField(
                            label: 'Registration Number (Plate) *',
                            controller: _plateController,
                            icon: Icons.badge_outlined,
                            hint: 'e.g. HR 26 AB 1234',
                            isDark: isDark,
                            readOnly: onboarding.isResubmissionMode &&
                                !onboarding.isItemRejected('VEHICLE_DETAILS') &&
                                _plateController.text.trim().isNotEmpty,
                            validator: (val) {
                              if (val == null || val.trim().length < 6) {
                                return 'Please enter valid registration plate number';
                              }
                              return null;
                            },
                          ),
                          const SizedBox(height: AppSpacing.lg),

                          // ── Model Name ───────────────────────────────────
                          _buildTextField(
                            label: 'Vehicle Model Name *',
                            controller: _modelNameController,
                            icon: Icons.directions_car_outlined,
                            hint: 'e.g. Maruti Swift Dzire',
                            isDark: isDark,
                            readOnly: onboarding.isResubmissionMode &&
                                !onboarding.isItemRejected('VEHICLE_DETAILS') &&
                                _modelNameController.text.trim().isNotEmpty,
                            validator: (val) {
                              if (val == null || val.trim().length < 2) {
                                return 'Please enter vehicle model name';
                              }
                              return null;
                            },
                          ),
                          const SizedBox(height: AppSpacing.lg),

                          // ── Model Year & Color ─────────────────────────────
                          Row(
                            children: [
                              Expanded(
                                child: _buildTextField(
                                  label: 'Model Year *',
                                  controller: _yearController,
                                  icon: Icons.calendar_today_outlined,
                                  keyboardType: TextInputType.number,
                                  hint: 'e.g. 2022',
                                  isDark: isDark,
                                  readOnly: onboarding.isResubmissionMode &&
                                      !onboarding.isItemRejected('VEHICLE_DETAILS') &&
                                      _yearController.text.trim().isNotEmpty,
                                  validator: (val) {
                                    final trim = (val ?? '').trim();
                                    final parsed = RegExp(r'^\d{4}$').hasMatch(trim)
                                        ? int.tryParse(trim)
                                        : null;
                                    final maxY = DateTime.now().year + 1;
                                    if (parsed == null || parsed < 1990 || parsed > maxY) {
                                      return 'Enter year (1990-$maxY)';
                                    }
                                    return null;
                                  },
                                ),
                              ),
                              const SizedBox(width: AppSpacing.md),
                              Expanded(
                                child: _buildTextField(
                                  label: 'Color *',
                                  controller: _colorController,
                                  icon: Icons.palette_outlined,
                                  hint: 'e.g. White',
                                  isDark: isDark,
                                  readOnly: onboarding.isResubmissionMode &&
                                      !onboarding.isItemRejected('VEHICLE_DETAILS') &&
                                      _colorController.text.trim().isNotEmpty,
                                  validator: (val) {
                                    if (val == null || val.trim().length < 2) {
                                      return 'Enter color';
                                    }
                                    return null;
                                  },
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: AppSpacing.xl),

                          // ── Upload Vehicle Documents ───────────────────────
                          Text(
                            'Upload Vehicle Documents (Mandatory)',
                            style: AppTypography.h3(
                              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          const SizedBox(height: AppSpacing.md),

                          // ── Vehicle RC & Commercial Insurance ─────────────
                          ValueListenableBuilder<Map<String, dynamic>>(
                            valueListenable: DigioService.instance.latestByTypeNotifier,
                            builder: (context, latest, _) {
                              final vDocs = DigioService.verifiedDocsFromMap(latest);
                              final bool rcDigitallyVerified =
                                  vDocs['rc'] == true || onboarding.isRcVerifiedDigitally;

                              final bool isResubmission = onboarding.isResubmissionMode;
                              final bool rcFrontRejected =
                                  isResubmission && onboarding.isItemRejected('RC_FRONT');
                              final bool rcBackRejected =
                                  isResubmission && onboarding.isItemRejected('RC_BACK');
                              final bool insRejected =
                                  isResubmission && onboarding.isItemRejected('INSURANCE');

                              final bool rcFrontUploaded =
                                  onboarding.rcFrontUrl != null || onboarding.rcBookUrl != null;
                              final bool rcBackUploaded = onboarding.rcBackUrl != null;
                              final bool insUploaded = onboarding.insuranceUrl != null;

                              return Column(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: [
                                  _buildUploadTile(
                                    title: 'Vehicle RC Photo (Front) *',
                                    isDark: isDark,
                                    isUploaded: rcFrontUploaded,
                                    isVerifiedDigitally: rcDigitallyVerified,
                                    verifiedBadgeLabel: 'DigiLocker',
                                    verifiedSubtitle:
                                        'Verified via DigiLocker — already uploaded',
                                    isRejected: rcFrontRejected,
                                    isReuploaded: rcFrontRejected && onboarding.isItemResolved('RC_FRONT'),
                                    isPreserved: isResubmission && !rcFrontRejected && (rcFrontUploaded || rcDigitallyVerified),
                                    rejectionNote: onboarding.rejectionNoteFor('RC_FRONT'),
                                    isUploading: _uploadingState['RC_FRONT'] ?? false,
                                    onTap: () => _showDocumentSourcePicker(
                                        'RC_FRONT', 'Vehicle RC Photo (Front)'),
                                  ),
                                  const SizedBox(height: AppSpacing.md),
                                  _buildUploadTile(
                                    title: 'Vehicle RC (Back) / Commercial Permit *',
                                    isDark: isDark,
                                    isUploaded: rcBackUploaded,
                                    isVerifiedDigitally: rcDigitallyVerified,
                                    verifiedBadgeLabel: 'DigiLocker',
                                    verifiedSubtitle:
                                        'Verified via DigiLocker — already uploaded',
                                    isRejected: rcBackRejected,
                                    isReuploaded: rcBackRejected && onboarding.isItemResolved('RC_BACK'),
                                    isPreserved: isResubmission && !rcBackRejected && (rcBackUploaded || rcDigitallyVerified),
                                    rejectionNote: onboarding.rejectionNoteFor('RC_BACK'),
                                    isUploading: _uploadingState['RC_BACK'] ?? false,
                                    onTap: () => _showDocumentSourcePicker(
                                        'RC_BACK', 'Vehicle RC (Back) / Permit'),
                                  ),
                                  const SizedBox(height: AppSpacing.md),
                                  _buildUploadTile(
                                    title: 'Commercial Insurance Certificate *',
                                    isDark: isDark,
                                    isUploaded: insUploaded,
                                    isRejected: insRejected,
                                    isReuploaded: insRejected && onboarding.isItemResolved('INSURANCE'),
                                    isPreserved: isResubmission && !insRejected && insUploaded,
                                    rejectionNote: onboarding.rejectionNoteFor('INSURANCE'),
                                    isUploading: _uploadingState['INSURANCE'] ?? false,
                                    onTap: () => _showDocumentSourcePicker(
                                        'INSURANCE', 'Insurance Certificate'),
                                  ),
                                ],
                              );
                            },
                          ),
                          const SizedBox(height: AppSpacing.xxl),

                          // ── Primary Action: Continue to Final Review & Submit ──
                          AppPrimaryButton(
                            text: 'CONTINUE TO REVIEW & SUBMIT',
                            isLoading: _isSubmitting,
                            onPressed: _isSubmitting ? null : _handleSubmit,
                          ),
                          const SizedBox(height: AppSpacing.lg),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildTextField({
    required String label,
    required TextEditingController controller,
    required IconData icon,
    required bool isDark,
    String? hint,
    TextInputType? keyboardType,
    bool readOnly = false,
    String? Function(String?)? validator,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: AppTypography.caption(
            color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
            fontWeight: FontWeight.bold,
          ),
        ),
        const SizedBox(height: 6),
        TextFormField(
          controller: controller,
          keyboardType: keyboardType,
          readOnly: readOnly,
          enabled: !readOnly,
          validator: validator,
          style: AppTypography.body(
            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
          ),
          decoration: InputDecoration(
            hintText: hint,
            hintStyle: AppTypography.body(
              color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
            ),
            prefixIcon: Icon(
              icon,
              size: 20,
              color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
            ),
            filled: true,
            fillColor: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(AppRadius.md),
              borderSide: BorderSide(
                color: isDark ? AppColors.borderDark : AppColors.borderLight,
              ),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(AppRadius.md),
              borderSide: BorderSide(
                color: isDark ? AppColors.borderDark : AppColors.borderLight,
              ),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(AppRadius.md),
              borderSide: BorderSide(
                color: isDark ? AppColors.primaryLight : AppColors.primary,
                width: 1.5,
              ),
            ),
            contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          ),
        ),
      ],
    );
  }

  Widget _buildUploadTile({
    required String title,
    required bool isDark,
    required bool isUploaded,
    required bool isUploading,
    required VoidCallback onTap,
    bool isVerifiedDigitally = false,
    bool isRejected = false,
    bool isReuploaded = false,
    bool isPreserved = false,
    String? rejectionNote,
    String verifiedBadgeLabel = 'DigiLocker',
    String verifiedSubtitle = 'Verified via DigiLocker — already uploaded',
  }) {
    final bool effectiveDigitalLock = isVerifiedDigitally && !isRejected;
    final bool isSatisfied = isUploaded || effectiveDigitalLock;
    final Color greenColor =
        isDark ? AppColors.accentGreenLight : AppColors.accentGreenDark;
    const Color amberColor = AppColors.warningText;
    final bool needsReupload = isRejected && !isReuploaded;
    final bool lockTile = isUploading || effectiveDigitalLock || (isPreserved && !isRejected);

    final Color borderColor = needsReupload
        ? AppColors.error
        : (isReuploaded || effectiveDigitalLock || isPreserved)
            ? greenColor
            : (isUploaded
                ? AppColors.warning
                : (isDark ? AppColors.borderDark : AppColors.borderLight));
    final Color iconBgColor = needsReupload
        ? AppColors.error.withValues(alpha: 0.14)
        : (isReuploaded || effectiveDigitalLock || isPreserved)
            ? AppColors.accentGreenDark.withValues(alpha: 0.15)
            : (isUploaded
                ? AppColors.warning.withValues(alpha: 0.14)
                : (isDark
                    ? AppColors.surfaceElevatedDark
                    : AppColors.primary.withValues(alpha: 0.08)));
    final Color iconColor = needsReupload
        ? AppColors.error
        : (isReuploaded || effectiveDigitalLock || isPreserved)
            ? greenColor
            : (isUploaded
                ? amberColor
                : (isDark ? AppColors.primaryLight : AppColors.primary));

    final String subtitleText = needsReupload
        ? (rejectionNote != null && rejectionNote.trim().isNotEmpty
            ? 'Action needed: ${rejectionNote.trim()}'
            : 'Flagged by reviewer — tap to re-upload')
        : isReuploaded
            ? 'Re-uploaded — tap to replace if needed'
            : effectiveDigitalLock
                ? verifiedSubtitle
                : isPreserved
                    ? 'Preserved from previous submission'
                    : (isUploaded
                        ? 'Uploaded — pending review'
                        : 'PDF or JPG/PNG up to 10MB');

    final Color subtitleColor = needsReupload
        ? AppColors.error
        : (isReuploaded || effectiveDigitalLock || isPreserved)
            ? greenColor
            : (isUploaded
                ? amberColor
                : (isDark ? AppColors.textMutedDark : AppColors.textMutedLight));

    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: lockTile ? null : onTap,
        borderRadius: BorderRadius.circular(AppRadius.md),
        child: Container(
          padding: const EdgeInsets.all(AppSpacing.md),
          decoration: BoxDecoration(
            color: needsReupload
                ? AppColors.error.withValues(alpha: isDark ? 0.12 : 0.05)
                : (isReuploaded || effectiveDigitalLock)
                    ? AppColors.accentGreenDark.withValues(alpha: isDark ? 0.14 : 0.06)
                    : (isDark ? AppColors.surfaceDark : AppColors.surfaceLight),
            borderRadius: BorderRadius.circular(AppRadius.md),
            border: Border.all(
              color: borderColor,
              width: (isSatisfied || needsReupload) ? 1.5 : 1,
            ),
          ),
          child: Row(
            children: [
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: iconBgColor,
                  borderRadius: BorderRadius.circular(AppRadius.sm),
                ),
                child: Icon(
                  needsReupload
                      ? Icons.error_outline_rounded
                      : (isReuploaded || effectiveDigitalLock || isPreserved)
                          ? Icons.check_circle_rounded
                          : (isUploaded ? Icons.description_outlined : Icons.cloud_upload_outlined),
                  color: iconColor,
                  size: 22,
                ),
              ),
              const SizedBox(width: AppSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: AppTypography.body(
                        color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    Text(
                      subtitleText,
                      style: AppTypography.caption(
                        color: subtitleColor,
                        fontWeight: (isSatisfied || needsReupload) ? FontWeight.w600 : FontWeight.normal,
                      ),
                    ),
                  ],
                ),
              ),
              if (isUploading)
                const SizedBox(
                  width: 24,
                  height: 24,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              else if (needsReupload)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: AppColors.error.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(AppRadius.sm),
                    border: Border.all(color: AppColors.error.withValues(alpha: 0.45)),
                  ),
                  child: const Text(
                    'Re-Upload',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.bold,
                      color: AppColors.error,
                    ),
                  ),
                )
              else if (isReuploaded)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: greenColor.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(AppRadius.sm),
                    border: Border.all(color: greenColor.withValues(alpha: 0.4)),
                  ),
                  child: Text(
                    'Updated',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.bold,
                      color: greenColor,
                    ),
                  ),
                )
              else if (effectiveDigitalLock)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: greenColor.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(AppRadius.sm),
                    border: Border.all(color: greenColor.withValues(alpha: 0.4)),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.verified_rounded, size: 14, color: greenColor),
                      const SizedBox(width: 4),
                      Text(
                        verifiedBadgeLabel,
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.bold,
                          color: greenColor,
                        ),
                      ),
                    ],
                  ),
                )
              else if (isPreserved)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                  decoration: BoxDecoration(
                    color: greenColor.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(AppRadius.pill),
                    border: Border.all(color: greenColor.withValues(alpha: 0.35)),
                  ),
                  child: Text(
                    'Preserved',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      color: greenColor,
                    ),
                  ),
                )
              else if (isUploaded)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                  decoration: BoxDecoration(
                    color: AppColors.warning.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(AppRadius.pill),
                    border: Border.all(color: AppColors.warning.withValues(alpha: 0.45)),
                  ),
                  child: const Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.schedule_rounded, size: 13, color: amberColor),
                      SizedBox(width: 4),
                      Text(
                        'Pending Review',
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                          color: amberColor,
                        ),
                      ),
                    ],
                  ),
                )
              else
                TextButton(
                  onPressed: onTap,
                  child: Text(
                    'Upload',
                    style: TextStyle(
                      color: isDark ? AppColors.primaryLight : AppColors.primary,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
