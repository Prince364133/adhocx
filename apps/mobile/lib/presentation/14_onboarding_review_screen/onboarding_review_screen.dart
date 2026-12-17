import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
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
import '../../widgets/common/app_card.dart';
import '../../widgets/common/app_primary_button.dart';
import '../../widgets/common/app_stepper_header.dart';

/// Screen 14: Step 5 of 5: Strict 4-Pillar Review Checklist & Submit for Verification.
class OnboardingReviewScreen extends StatefulWidget {
  const OnboardingReviewScreen({super.key});

  @override
  State<OnboardingReviewScreen> createState() => _OnboardingReviewScreenState();
}

class _OnboardingReviewScreenState extends State<OnboardingReviewScreen> {
  bool _isConfirmed = true;
  bool _isSubmitting = false;
  String? _inlineErrorMessage;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        _hydrateDraftState();
      }
    });
  }

  Future<void> _hydrateDraftState() async {
    try {
      final onboarding = context.read<OnboardingProvider>();
      final driverService = context.read<DriverService>();
      onboarding.syncFromDigioLatest(
        DigioService.instance.latestByTypeNotifier.value,
      );
      try {
        final profile = await driverService.getProfile();
        if (!mounted) return;
        if (profile is Map) {
          onboarding.hydrateFromDriverProfile(Map<String, dynamic>.from(profile));
        }
      } catch (_) {}
      try {
        final latest = await DigioService.instance.getMyVerifications();
        if (!mounted) return;
        onboarding.syncFromDigioLatest(latest);
      } catch (_) {}
    } catch (_) {}
  }

  String _routeForStep(OnboardingStepTarget target) {
    switch (target) {
      case OnboardingStepTarget.basicDetails:
        return AppRoutes.onboardingPersonalScreen;
      case OnboardingStepTarget.identityDocs:
        return AppRoutes.onboardingDocumentsScreen;
      case OnboardingStepTarget.faceVerification:
        return AppRoutes.onboardingFaceVerificationScreen;
      case OnboardingStepTarget.vehicleDetails:
        return AppRoutes.onboardingVehicleScreen;
    }
  }

  void _navigateToStep(OnboardingStepTarget target) {
    final route = _routeForStep(target);
    if (GoRouter.maybeOf(context) != null) {
      context.go(route);
    }
  }

  Future<void> _handleSubmit() async {
    final onboarding = context.read<OnboardingProvider>();
    final driverService = context.read<DriverService>();
    final authService = context.read<AuthService>();
    final vDocs = DigioService.verifiedDocsFromMap(
      DigioService.instance.latestByTypeNotifier.value,
    );

    // Strictly validate all 4 mandatory pillars before permitting KYC submission.
    final validation = onboarding.validateAllForSubmission(
      digioVerifiedDocs: vDocs,
    );
    if (!validation.isAllComplete) {
      final msg =
          'Complete all required sections before submitting: ${validation.missingItems.join(", ")}';
      setState(() => _inlineErrorMessage = msg);
      AppToast.showError(msg, context: context);
      final target = validation.firstMissingStep;
      if (target != null) {
        onboarding.setPendingMissingPrompt(target, msg);
        _navigateToStep(target);
      }
      return;
    }

    // When re-applying after a rejection, ensure every flagged item was updated/reviewed.
    if (onboarding.isResubmissionMode && !onboarding.areAllRejectedItemsResolved) {
      final firstUnresolved = onboarding.nextUnresolvedRejectedStep();
      final unresolvedLabels = onboarding.rejectedItems
          .where((item) => !onboarding.isItemResolved(item.key))
          .map((item) => item.label)
          .toList();
      final msg =
          'Please update/re-upload the remaining flagged item(s): ${unresolvedLabels.join(", ")}';
      setState(() => _inlineErrorMessage = msg);
      AppToast.showError(msg, context: context);
      if (firstUnresolved != null) {
        onboarding.setPendingMissingPrompt(firstUnresolved, msg);
        _navigateToStep(firstUnresolved);
      }
      return;
    }

    if (!_isConfirmed) {
      const msg = 'Please confirm that the information provided is genuine.';
      setState(() => _inlineErrorMessage = msg);
      AppToast.showWarning(msg, context: context);
      return;
    }

    setState(() {
      _isSubmitting = true;
      _inlineErrorMessage = null;
    });

    try {
      final profileUrl = onboarding.profilePhotoUrl;
      final dlUrl = onboarding.drivingLicenseUrl;
      final rcFUrl = onboarding.rcFrontUrl ?? onboarding.rcBookUrl;
      final rcBUrl = onboarding.rcBackUrl;
      final insUrl = onboarding.insuranceUrl;
      final vehUrl = onboarding.vehiclePhotoUrl;
      final aadharFUrl = onboarding.aadharFrontUrl;
      final aadharBUrl = onboarding.aadharBackUrl;
      final panUrl = onboarding.panCardUrl;

      final docList = [
        if (profileUrl != null) profileUrl,
        if (dlUrl != null) dlUrl,
        if (rcFUrl != null) rcFUrl,
        if (rcBUrl != null) rcBUrl,
        if (insUrl != null) insUrl,
        if (vehUrl != null) vehUrl,
        if (aadharFUrl != null) aadharFUrl,
        if (aadharBUrl != null) aadharBUrl,
        if (panUrl != null) panUrl,
      ];

      final bool skipVehicleDocs = onboarding.isJoiningFleet;
      await driverService.submitKyc(
        fleetCode: onboarding.fleetCode.isNotEmpty ? onboarding.fleetCode : null,
        referralCode: !skipVehicleDocs && onboarding.referralCode.isNotEmpty ? onboarding.referralCode : null,
        // Only a real DL number (entered/OCR'd/verified) is sent; never derived from the plate.
        dlNumber: onboarding.dlNumber.isNotEmpty ? onboarding.dlNumber : null,
        panNumber: onboarding.panNumber.isNotEmpty ? onboarding.panNumber : null,
        rcNumber: !skipVehicleDocs && onboarding.registrationNumber.isNotEmpty ? onboarding.registrationNumber : null,
        color: !skipVehicleDocs && onboarding.color.isNotEmpty ? onboarding.color : null,
        modelYear: !skipVehicleDocs && onboarding.modelYear.isNotEmpty ? onboarding.modelYear : null,
        insurancePolicyNumber: !skipVehicleDocs && onboarding.insurancePolicyNumber.isNotEmpty
            ? onboarding.insurancePolicyNumber
            : null,
        insuranceCompany: !skipVehicleDocs && onboarding.insuranceCompany.isNotEmpty
            ? onboarding.insuranceCompany
            : null,
        insuranceExpiry: !skipVehicleDocs && onboarding.insuranceExpiry.isNotEmpty
            ? onboarding.insuranceExpiry
            : null,
        documentUrls: docList,
        phone: onboarding.phone.isNotEmpty ? onboarding.phone : null,
        email: onboarding.email.isNotEmpty ? onboarding.email.trim() : null,
        fullName: !isPlaceholderName(onboarding.fullName) ? onboarding.fullName.trim() : null,
        profilePhotoUrl: profileUrl,
        dateOfBirth: onboarding.dateOfBirth != null
            ? '${onboarding.dateOfBirth!.day}/${onboarding.dateOfBirth!.month}/${onboarding.dateOfBirth!.year}'
            : null,
        gender: onboarding.gender.isNotEmpty ? onboarding.gender : null,
        address: onboarding.address.isNotEmpty ? onboarding.address : null,
        emergencyContactName: onboarding.emergencyContactName.isNotEmpty
            ? onboarding.emergencyContactName
            : null,
        emergencyContactPhone: onboarding.emergencyContactPhone.isNotEmpty
            ? onboarding.emergencyContactPhone
            : null,
        dlFrontUrl: dlUrl,
        rcDocUrl: skipVehicleDocs ? null : rcFUrl,
        rcFrontUrl: skipVehicleDocs ? null : rcFUrl,
        rcBackUrl: skipVehicleDocs ? null : rcBUrl,
        insuranceDocUrl: skipVehicleDocs ? null : insUrl,
        vehiclePhotoUrl: skipVehicleDocs ? null : vehUrl,
        aadharFrontUrl: aadharFUrl,
        aadharBackUrl: aadharBUrl,
        panDocUrl: panUrl,
        vehicleDetails: skipVehicleDocs
            ? <String, dynamic>{}
            : {
                'type': onboarding.vehicleType,
                'model': onboarding.carModel,
                'color': onboarding.color,
                'registrationNumber': onboarding.registrationNumber,
                if (onboarding.modelYear.isNotEmpty) 'year': onboarding.modelYear,
              },
      );

      // Also persist personal details to driver profile
      try {
        await driverService.updateProfile({
          if (!isPlaceholderName(onboarding.fullName)) 'fullName': onboarding.fullName.trim(),
          if (onboarding.phone.isNotEmpty) 'phone': onboarding.phone,
          if (onboarding.email.isNotEmpty) 'email': onboarding.email.trim(),
          if (onboarding.address.isNotEmpty) 'address': onboarding.address,
          if (onboarding.emergencyContactName.isNotEmpty)
            'emergencyContactName': onboarding.emergencyContactName,
          if (onboarding.emergencyContactPhone.isNotEmpty)
            'emergencyContactPhone': onboarding.emergencyContactPhone,
          if (onboarding.dateOfBirth != null)
            'dateOfBirth': '${onboarding.dateOfBirth!.day}/${onboarding.dateOfBirth!.month}/${onboarding.dateOfBirth!.year}',
          if (onboarding.gender.isNotEmpty) 'gender': onboarding.gender,
        });
      } catch (_) {}

      // Refresh live authenticated session
      UserModel? updatedUser;
      try {
        updatedUser = await authService.fetchCurrentUser(forceRefresh: true);
      } catch (_) {}
      if (updatedUser != null && mounted) {
        context.read<AuthProvider>().setUser(updatedUser);
      }

      if (mounted) {
        onboarding.clearRejectedItems(notify: false);
        AppToast.showSuccess(
          'KYC Application submitted to AdhocX!',
          context: context,
        );

        context.go(AppRoutes.welcomeSuccessScreen);
      }
    } catch (e) {
      if (mounted) {
        final cleanMsg = AppToast.cleanErrorMessage(e);
        setState(() => _inlineErrorMessage = 'KYC submission failed: $cleanMsg');
        AppToast.showError('KYC submission failed: $cleanMsg', context: context);
      }
    } finally {
      if (mounted) setState(() => _isSubmitting = false);
    }
  }

  Widget _buildChecklistRow({
    required String stepLabel,
    required String subtitle,
    required bool isComplete,
    required bool isDark,
    required VoidCallback onTap,
  }) {
    final accent = isComplete
        ? (isDark ? AppColors.accentGreenLight : AppColors.accentGreenDark)
        : AppColors.error;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(AppRadius.sm),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(
          color: accent.withValues(alpha: 0.08),
          borderRadius: BorderRadius.circular(AppRadius.sm),
          border: Border.all(color: accent.withValues(alpha: 0.32)),
        ),
        child: Row(
          children: [
            Icon(
              isComplete ? Icons.check_circle_rounded : Icons.error_outline_rounded,
              size: 20,
              color: accent,
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    stepLabel,
                    style: AppTypography.body(
                      color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
                    style: AppTypography.caption(
                      color: isComplete
                          ? (isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight)
                          : (isDark ? AppColors.errorContainer : AppColors.error),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            Text(
              isComplete ? 'Edit' : 'Complete',
              style: AppTypography.caption(
                color: isComplete
                    ? (isDark ? AppColors.primaryLight : AppColors.primary)
                    : AppColors.error,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(width: 2),
            Icon(
              Icons.chevron_right_rounded,
              size: 18,
              color: isComplete
                  ? (isDark ? AppColors.primaryLight : AppColors.primary)
                  : AppColors.error,
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildDocThumbnail(String label, IconData icon, bool isUploaded, bool isDark) {
    return Container(
      width: 78,
      padding: const EdgeInsets.symmetric(vertical: AppSpacing.sm, horizontal: 4),
      decoration: BoxDecoration(
        color: isDark ? AppColors.surfaceElevatedDark : AppColors.surfaceElevatedLight,
        borderRadius: BorderRadius.circular(AppRadius.sm),
        border: Border.all(
          color: isUploaded
              ? (isDark ? AppColors.accentGreenLight : AppColors.accentGreenDark)
              : (isDark ? AppColors.borderDark : AppColors.borderLight),
          width: isUploaded ? 1.5 : 1,
        ),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(
            icon,
            size: 20,
            color: isUploaded
                ? (isDark ? AppColors.accentGreenLight : AppColors.accentGreenDark)
                : (isDark ? AppColors.primaryLight : AppColors.primary),
          ),
          const SizedBox(height: 4),
          Text(
            label,
            style: TextStyle(
              fontSize: 10,
              fontWeight: FontWeight.w600,
              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
            ),
            textAlign: TextAlign.center,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final onboarding = context.watch<OnboardingProvider>();
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Scaffold(
      backgroundColor: isDark ? AppColors.bgDark : AppColors.bgLight,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.xxl,
              vertical: AppSpacing.lg,
            ),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // ── Progress Header ─────────────────────────────────────
                  AppStepperHeader(
                    currentStep: onboarding.isJoiningFleet ? 4 : 5,
                    totalSteps: onboarding.isJoiningFleet ? 4 : 5,
                    onBack: () {
                      if (context.canPop()) {
                        context.pop();
                      } else {
                        context.go(
                          onboarding.isJoiningFleet
                              ? AppRoutes.onboardingFaceVerificationScreen
                              : AppRoutes.onboardingVehicleScreen,
                        );
                      }
                    },
                  ),
                  const SizedBox(height: AppSpacing.xl),

                  // ── Title & Subtitle ─────────────────────────────────────
                  Text(
                    'Review & Confirm',
                    style: AppTypography.h1(
                      color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.xs),
                  Text(
                    onboarding.isJoiningFleet
                        ? 'Step 4 of 4: Identity verification checklist (vehicles provided by your fleet)'
                        : 'Step 5 of 5: Complete all 4 checklist sections to submit for verification',
                    style: AppTypography.body(
                      color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.lg),

                  // ── Inline Red Alert Banner ──────────────────────────────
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

                  // ── Section 0A: Scoped Resubmission Summary ──────────────
                  if (onboarding.isResubmissionMode) ...[
                    AppCard(
                      padding: const EdgeInsets.all(AppSpacing.lg),
                      backgroundColor:
                          isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                      borderColor: onboarding.areAllRejectedItemsResolved
                          ? (isDark ? AppColors.accentGreenLight : AppColors.accentGreenDark)
                          : AppColors.warning,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Icon(
                                onboarding.areAllRejectedItemsResolved
                                    ? Icons.check_circle_outline_rounded
                                    : Icons.assignment_late_outlined,
                                color: onboarding.areAllRejectedItemsResolved
                                    ? (isDark
                                        ? AppColors.accentGreenLight
                                        : AppColors.accentGreenDark)
                                    : AppColors.warningText,
                                size: 20,
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Text(
                                  onboarding.areAllRejectedItemsResolved
                                      ? 'All Flagged Items Updated'
                                      : 'Re-Submission Checklist',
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
                          const SizedBox(height: AppSpacing.sm),
                          ...onboarding.rejectedItems.map((item) {
                            final resolved = onboarding.isItemResolved(item.key);
                            final stepTarget =
                                OnboardingProvider.stepForRejectedItem(item);
                            final statusColor = resolved
                                ? (isDark
                                    ? AppColors.accentGreenLight
                                    : AppColors.accentGreenDark)
                                : AppColors.error;
                            return Padding(
                              padding: const EdgeInsets.only(top: 6),
                              child: InkWell(
                                onTap: () => _navigateToStep(stepTarget),
                                borderRadius: BorderRadius.circular(AppRadius.sm),
                                child: Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 10,
                                    vertical: 8,
                                  ),
                                  decoration: BoxDecoration(
                                    color: statusColor.withValues(alpha: 0.08),
                                    borderRadius: BorderRadius.circular(AppRadius.sm),
                                    border: Border.all(
                                      color: statusColor.withValues(alpha: 0.3),
                                    ),
                                  ),
                                  child: Row(
                                    children: [
                                      Icon(
                                        resolved
                                            ? Icons.check_circle_rounded
                                            : Icons.upload_file_rounded,
                                        size: 18,
                                        color: statusColor,
                                      ),
                                      const SizedBox(width: 8),
                                      Expanded(
                                        child: Column(
                                          crossAxisAlignment:
                                              CrossAxisAlignment.start,
                                          children: [
                                            Text(
                                              item.label,
                                              style: AppTypography.body(
                                                color: isDark
                                                    ? AppColors.textPrimaryDark
                                                    : AppColors.textPrimaryLight,
                                                fontWeight: FontWeight.w600,
                                              ),
                                            ),
                                            if (item.note != null &&
                                                item.note!.trim().isNotEmpty)
                                              Text(
                                                item.note!.trim(),
                                                style: AppTypography.caption(
                                                  color: isDark
                                                      ? AppColors.textSecondaryDark
                                                      : AppColors.textSecondaryLight,
                                                ),
                                              ),
                                          ],
                                        ),
                                      ),
                                      const SizedBox(width: 8),
                                      Text(
                                        resolved ? 'Updated' : 'Fix',
                                        style: AppTypography.caption(
                                          color: statusColor,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            );
                          }),
                        ],
                      ),
                    ),
                    const SizedBox(height: AppSpacing.md),
                  ],

                  // ── Section 0: 4-Pillar Verification Checklist ───────────
                  ValueListenableBuilder<Map<String, dynamic>>(
                    valueListenable: DigioService.instance.latestByTypeNotifier,
                    builder: (context, latest, _) {
                      final vDocs = DigioService.verifiedDocsFromMap(latest);
                      final validation = onboarding.validateAllForSubmission(
                        digioVerifiedDocs: vDocs,
                      );
                      final int totalRequiredSections = onboarding.isJoiningFleet ? 3 : 4;
                      final completedCount =
                          (validation.basicDetailsComplete ? 1 : 0) +
                              (validation.identityDocsComplete ? 1 : 0) +
                              (validation.faceVerified ? 1 : 0) +
                              (!onboarding.isJoiningFleet && validation.vehicleComplete ? 1 : 0);

                      return AppCard(
                        padding: const EdgeInsets.all(AppSpacing.lg),
                        backgroundColor: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                        borderColor: validation.isAllComplete
                            ? (isDark ? AppColors.accentGreenLight : AppColors.accentGreenDark)
                            : (isDark ? AppColors.borderDark : AppColors.borderLight),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Expanded(
                                  child: Text(
                                    'Verification Checklist',
                                    style: AppTypography.caption(
                                      color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                                  decoration: BoxDecoration(
                                    color: (validation.isAllComplete
                                            ? AppColors.accentGreenDark
                                            : AppColors.primary)
                                        .withValues(alpha: 0.12),
                                    borderRadius: BorderRadius.circular(AppRadius.full),
                                  ),
                                  child: Text(
                                    '$completedCount / $totalRequiredSections Complete',
                                    style: AppTypography.caption(
                                      color: validation.isAllComplete
                                          ? (isDark ? AppColors.accentGreenLight : AppColors.accentGreenDark)
                                          : (isDark ? AppColors.primaryLight : AppColors.primary),
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: AppSpacing.md),
                            _buildChecklistRow(
                              stepLabel: '1. Basic Details',
                              subtitle: validation.basicDetailsComplete
                                  ? 'Full name, phone, DOB, address & emergency contact filled'
                                  : 'Missing: ${validation.basicDetailsMissing.join(", ")}',
                              isComplete: validation.basicDetailsComplete,
                              isDark: isDark,
                              onTap: () => _navigateToStep(OnboardingStepTarget.basicDetails),
                            ),
                            const SizedBox(height: AppSpacing.sm),
                            _buildChecklistRow(
                              stepLabel: '2. Identity Documents',
                              subtitle: validation.identityDocsComplete
                                  ? 'Driving License, Aadhaar (Front & Back) & PAN ready'
                                  : 'Missing: ${validation.identityDocsMissing.join(", ")}',
                              isComplete: validation.identityDocsComplete,
                              isDark: isDark,
                              onTap: () => _navigateToStep(OnboardingStepTarget.identityDocs),
                            ),
                            const SizedBox(height: AppSpacing.sm),
                            _buildChecklistRow(
                              stepLabel: '3. Face Verification',
                              subtitle: validation.faceVerified
                                  ? 'Live face verification selfie captured'
                                  : 'Missing: ${validation.faceMissing.join(", ")}',
                              isComplete: validation.faceVerified,
                              isDark: isDark,
                              onTap: () => _navigateToStep(OnboardingStepTarget.faceVerification),
                            ),
                            if (!onboarding.isJoiningFleet) ...[
                              const SizedBox(height: AppSpacing.sm),
                              _buildChecklistRow(
                                stepLabel: '4. Vehicle Details & Documents',
                                subtitle: validation.vehicleComplete
                                    ? 'Vehicle details, RC (Front & Back) & Insurance ready'
                                    : 'Missing: ${validation.vehicleMissing.join(", ")}',
                                isComplete: validation.vehicleComplete,
                                isDark: isDark,
                                onTap: () => _navigateToStep(OnboardingStepTarget.vehicleDetails),
                              ),
                            ],
                          ],
                        ),
                      );
                    },
                  ),
                  const SizedBox(height: AppSpacing.md),

                  // ── Section 1: Personal Details Card ─────────────────────
                  AppCard(
                    padding: const EdgeInsets.all(AppSpacing.lg),
                    backgroundColor: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                    borderColor: isDark ? AppColors.borderDark : AppColors.borderLight,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Personal Details',
                          style: AppTypography.caption(
                            color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: AppSpacing.xs),
                        Text(
                          onboarding.fullName.isNotEmpty
                              ? onboarding.fullName
                              : 'Driver Account',
                          style: AppTypography.h3(
                            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        if (onboarding.isJoiningFleet && onboarding.fleetCode.isNotEmpty) ...[
                          const SizedBox(height: 2),
                          Text(
                            'Fleet Code: ${onboarding.fleetCode}',
                            style: AppTypography.caption(
                              color: isDark ? AppColors.primaryLight : AppColors.primary,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                        if (onboarding.companyName.isNotEmpty) ...[
                          const SizedBox(height: 2),
                          Text(
                            onboarding.companyName,
                            style: AppTypography.caption(
                              color: isDark ? AppColors.primaryLight : AppColors.primary,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                        const SizedBox(height: 2),
                        Text(
                          onboarding.phoneNumber.isNotEmpty
                              ? onboarding.phoneNumber
                              : (AuthService.instance.currentUser?.phone ?? '—'),
                          style: AppTypography.body(
                            color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                          ),
                        ),
                        if (onboarding.email.isNotEmpty) ...[
                          const SizedBox(height: 2),
                          Text(
                            onboarding.email,
                            style: AppTypography.caption(
                              color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),

                  // ── Section 2: Vehicle Details / Fleet Affiliation Card ──
                  AppCard(
                    padding: const EdgeInsets.all(AppSpacing.lg),
                    backgroundColor: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                    borderColor: isDark ? AppColors.borderDark : AppColors.borderLight,
                    child: onboarding.isJoiningFleet
                        ? Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Fleet Vehicle Provisioning',
                                style: AppTypography.caption(
                                  color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              const SizedBox(height: AppSpacing.xs),
                              Text(
                                onboarding.validatedFleetName?.isNotEmpty == true
                                    ? '${onboarding.validatedFleetName} (${onboarding.fleetCode})'
                                    : 'Fleet Code: ${onboarding.fleetCode}',
                                style: AppTypography.body(
                                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                'Personal vehicle documents are skipped automatically. Your Fleet Manager will assign verified fleet vehicles & shift hours after identity approval.',
                                style: AppTypography.caption(
                                  color: isDark ? AppColors.primaryLight : AppColors.primary,
                                ),
                              ),
                            ],
                          )
                        : Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Vehicle Details',
                                style: AppTypography.caption(
                                  color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              const SizedBox(height: AppSpacing.xs),
                              Text(
                                '${onboarding.carModel.isNotEmpty ? onboarding.carModel : '—'} • ${onboarding.vehicleType.isNotEmpty ? onboarding.vehicleType : '—'} • ${onboarding.color.isNotEmpty ? onboarding.color : '—'}${onboarding.modelYear.isNotEmpty ? ' • ${onboarding.modelYear}' : ''}',
                                style: AppTypography.body(
                                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                onboarding.registrationNumber.isNotEmpty
                                    ? onboarding.registrationNumber
                                    : '—',
                                style: AppTypography.caption(
                                  color: isDark ? AppColors.primaryLight : AppColors.primary,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                            ],
                          ),
                  ),
                  const SizedBox(height: AppSpacing.md),

                  // ── Section 3: Documents Preview Card ────────────────────
                  AppCard(
                    padding: const EdgeInsets.all(AppSpacing.lg),
                    backgroundColor: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                    borderColor: isDark ? AppColors.borderDark : AppColors.borderLight,
                    child: ValueListenableBuilder<Map<String, dynamic>>(
                      valueListenable: DigioService.instance.latestByTypeNotifier,
                      builder: (context, latest, _) {
                        final vDocs = DigioService.verifiedDocsFromMap(latest);
                        final bool skipVeh = onboarding.isJoiningFleet;
                        final bool hasDl = onboarding.isDlSatisfied || vDocs['dl'] == true;
                        final bool hasRcF = !skipVeh && (onboarding.isRcFrontSatisfied || vDocs['rc'] == true);
                        final bool hasRcB = !skipVeh && (onboarding.isRcBackSatisfied || vDocs['rc'] == true);
                        final bool hasIns = !skipVeh && (onboarding.isInsuranceSatisfied || vDocs['insurance'] == true);
                        final bool hasVeh = !skipVeh && onboarding.vehiclePhotoUrl != null;
                        final bool hasAadF = onboarding.isAadhaarFrontSatisfied || vDocs['aadhaar'] == true;
                        final bool hasAadB = onboarding.isAadhaarBackSatisfied || vDocs['aadhaar'] == true;
                        final bool hasPan = onboarding.isPanSatisfied || vDocs['pan'] == true;
                        final int totalDocs = skipVeh ? 4 : (hasVeh ? 8 : 7);
                        final int readyCount = (hasDl ? 1 : 0) +
                            (hasRcF ? 1 : 0) +
                            (hasRcB ? 1 : 0) +
                            (hasIns ? 1 : 0) +
                            (hasVeh ? 1 : 0) +
                            (hasAadF ? 1 : 0) +
                            (hasAadB ? 1 : 0) +
                            (hasPan ? 1 : 0);

                        final chips = <(String, String, bool)>[
                          ('LIVENESS', 'Selfie Liveness', latest['LIVENESS']?['verified'] == true),
                          ('AADHAAR_MASK', 'Aadhaar', latest['AADHAAR_MASK']?['verified'] == true || vDocs['aadhaar'] == true),
                          ('PAN', 'PAN', vDocs['pan'] == true),
                          ('DRIVING_LICENSE', 'DL', vDocs['dl'] == true),
                          if (!skipVeh) ('VEHICLE_RC', 'Vehicle RC', vDocs['rc'] == true),
                          ('FACE_MATCH', 'Face Match', latest['FACE_MATCH']?['verified'] == true),
                        ];

                        return Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Expanded(
                                  child: Text(
                                    'KYC Documents',
                                    style: AppTypography.caption(
                                      color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Text(
                                  '$readyCount/$totalDocs Ready',
                                  style: AppTypography.caption(
                                    color: isDark ? AppColors.accentGreenLight : AppColors.accentGreenDark,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: AppSpacing.md),
                            SingleChildScrollView(
                              scrollDirection: Axis.horizontal,
                              child: Row(
                                children: [
                                  _buildDocThumbnail('DL', Icons.badge, hasDl, isDark),
                                  if (!skipVeh) ...[
                                    const SizedBox(width: AppSpacing.sm),
                                    _buildDocThumbnail('RC Front', Icons.description, hasRcF, isDark),
                                    const SizedBox(width: AppSpacing.sm),
                                    _buildDocThumbnail('Commercial Permit', Icons.description_outlined, hasRcB, isDark),
                                    const SizedBox(width: AppSpacing.sm),
                                    _buildDocThumbnail('Insurance', Icons.verified_user, hasIns, isDark),
                                    const SizedBox(width: AppSpacing.sm),
                                    _buildDocThumbnail('Vehicle', Icons.directions_car, hasVeh, isDark),
                                  ],
                                  const SizedBox(width: AppSpacing.sm),
                                  _buildDocThumbnail('Aadhar Front', Icons.credit_card, hasAadF, isDark),
                                  const SizedBox(width: AppSpacing.sm),
                                  _buildDocThumbnail('Aadhar Back', Icons.credit_card_outlined, hasAadB, isDark),
                                  const SizedBox(width: AppSpacing.sm),
                                  _buildDocThumbnail('PAN Card', Icons.assignment_ind, hasPan, isDark),
                                ],
                              ),
                            ),
                            const SizedBox(height: AppSpacing.md),
                            Wrap(
                              spacing: 6,
                              runSpacing: 6,
                              children: chips.map((c) {
                                final ok = c.$3;
                                final clr = ok ? AppColors.accentGreenDark : (isDark ? AppColors.textMutedDark : AppColors.textMutedLight);
                                return Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                  decoration: BoxDecoration(
                                    color: clr.withValues(alpha: 0.1),
                                    borderRadius: BorderRadius.circular(AppRadius.full),
                                    border: Border.all(color: clr.withValues(alpha: 0.35)),
                                  ),
                                  child: Text(
                                    ok ? '✓ ${c.$2}' : c.$2,
                                    style: TextStyle(fontSize: 10, fontWeight: FontWeight.w600, color: clr),
                                  ),
                                );
                              }).toList(),
                            ),
                          ],
                        );
                      },
                    ),
                  ),
                  const SizedBox(height: AppSpacing.lg),

                  // ── Confirmation Checkbox ────────────────────────────────
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Checkbox(
                        value: _isConfirmed,
                        onChanged: (val) =>
                            setState(() => _isConfirmed = val ?? false),
                        activeColor: isDark ? AppColors.primaryLight : AppColors.primary,
                        checkColor: isDark ? AppColors.bgDark : Colors.white,
                      ),
                      Expanded(
                        child: Padding(
                          padding: const EdgeInsets.only(top: 8),
                          child: Text(
                            'I confirm that all the information is correct and documents are genuine.',
                            style: AppTypography.caption(
                              color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: AppSpacing.xl),

                  // ── Submit Action ────────────────────────────────────────
                  AppPrimaryButton(
                    text: 'SUBMIT FOR VERIFICATION',
                    isLoading: _isSubmitting,
                    onPressed: _isSubmitting ? null : _handleSubmit,
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
