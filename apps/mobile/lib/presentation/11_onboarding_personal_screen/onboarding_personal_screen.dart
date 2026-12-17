import 'dart:async';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../core/utils/app_logger.dart';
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
import '../../widgets/common/app_text_field.dart';

/// Screen 11: Personal Details for Driver Partner Onboarding.
class OnboardingPersonalScreen extends StatefulWidget {
  const OnboardingPersonalScreen({super.key});

  @override
  State<OnboardingPersonalScreen> createState() =>
      _OnboardingPersonalScreenState();
}

class _OnboardingPersonalScreenState extends State<OnboardingPersonalScreen> {
  final _formKey = GlobalKey<FormState>();

  // Driver details fields
  late final TextEditingController _nameController;
  late final TextEditingController _phoneController;
  late final TextEditingController _emailController;
  final _referralCodeController = TextEditingController();
  final _addressController = TextEditingController();
  final _emergencyNameController = TextEditingController();
  final _emergencyPhoneController = TextEditingController();

  String? _referrerValidationMessage;
  bool _isValidatingReferral = false;
  bool _isReferralValid = false;
  Timer? _referralDebounce;

  void _onReferralChanged(String val) {
    _referralDebounce?.cancel();
    final trimmed = val.trim().toUpperCase();
    final onboarding = context.read<OnboardingProvider>();
    if (trimmed.isEmpty) {
      onboarding.clearFleetCode();
      onboarding.setReferralCode('');
      setState(() {
        _referrerValidationMessage = null;
        _isReferralValid = false;
        _isValidatingReferral = false;
      });
      return;
    }

    final looksLikeFleetCode = trimmed.startsWith('FLT-') ||
        (trimmed.startsWith('FLT') && trimmed.length >= 4);

    if (looksLikeFleetCode) {
      onboarding.setFleetCode(trimmed);
      if (trimmed.length < 6) {
        setState(() {
          _isValidatingReferral = false;
          _isReferralValid = false;
          _referrerValidationMessage = 'Enter full Fleet Code (e.g. FLT-XXXXXX)';
        });
        return;
      }
      setState(() => _isValidatingReferral = true);
      _referralDebounce = Timer(const Duration(milliseconds: 500), () async {
        try {
          final res = await DriverService.instance.checkFleetCode(trimmed);
          if (!mounted) return;
          final valid = res['valid'] == true;
          if (valid) {
            onboarding.setFleetCode(
              trimmed,
              fleetId: res['fleetId']?.toString(),
              fleetName: res['fleetName']?.toString(),
              validated: true,
            );
          }
          setState(() {
            _isValidatingReferral = false;
            _isReferralValid = valid;
            _referrerValidationMessage = valid
                ? '✓ Fleet verified: ${res['fleetName'] ?? trimmed}'
                : 'Invalid Fleet Code';
          });
        } catch (e) {
          if (!mounted) return;
          final msg = e.toString().replaceAll('Exception: ', '');
          final isMissingEndpoint =
              msg.contains('Cannot POST') || msg.contains('404');
          setState(() {
            _isValidatingReferral = false;
            _isReferralValid = isMissingEndpoint;
            _referrerValidationMessage = isMissingEndpoint
                ? 'Fleet code saved — will link on KYC submit'
                : msg;
          });
        }
      });
      return;
    }

    onboarding.clearFleetCode();
    setState(() => _isValidatingReferral = true);
    _referralDebounce = Timer(const Duration(milliseconds: 500), () async {
      try {
        final res = await DriverService.instance.validateReferral(val);
        if (mounted) {
          setState(() {
            _isValidatingReferral = false;
            if (res != null && res['valid'] == true) {
              _isReferralValid = true;
              final ref = res['referrer'];
              _referrerValidationMessage =
                  '✓ Referred by ${ref?['fullName'] ?? 'Partner'} (${ref?['phoneMasked'] ?? ''})';
            } else {
              _isReferralValid = false;
              _referrerValidationMessage =
                  res?['message']?.toString() ?? 'No driver found with this code or phone';
            }
          });
        }
      } catch (_) {
        if (mounted) setState(() => _isValidatingReferral = false);
      }
    });
  }

  DateTime? _selectedDate;
  String _selectedGender = 'Male';
  bool _isSaving = false;
  String? _inlineErrorMessage;

  String clean10Digits(String val) {
    final d = val.replaceAll(RegExp(r'\D'), '');
    return d.length > 10 ? d.substring(d.length - 10) : d;
  }

  String formatIndiaPhone(String raw) {
    final d = raw.replaceAll(RegExp(r'\D'), '');
    if (d.isEmpty) return '';
    final ten = d.length > 10 ? d.substring(d.length - 10) : d;
    return '+91$ten';
  }

  @override
  void initState() {
    super.initState();
    final authUser = AuthService.instance.currentUser;
    final onboarding = context.read<OnboardingProvider>();

    final initialName = !isPlaceholderName(onboarding.fullName)
        ? onboarding.fullName.trim()
        : (!isPlaceholderName(authUser?.fullName)
            ? authUser!.fullName!.trim()
            : '');

    final initialPhone = onboarding.phoneNumber.isNotEmpty
        ? onboarding.phoneNumber
        : (authUser?.phone ?? '');

    final initialEmail = onboarding.email.isNotEmpty
        ? onboarding.email
        : (authUser?.email ?? '');

    _nameController = TextEditingController(text: initialName);
    _phoneController = TextEditingController(text: clean10Digits(initialPhone));
    _emailController = TextEditingController(text: initialEmail);
    _addressController.text = onboarding.address;
    _emergencyNameController.text = onboarding.emergencyContactName;
    _emergencyPhoneController.text = clean10Digits(onboarding.emergencyContactPhone);
    _selectedGender = onboarding.gender.isNotEmpty ? onboarding.gender : 'Male';
    _selectedDate = onboarding.dateOfBirth;
    _inlineErrorMessage =
        onboarding.consumeMissingPromptFor(OnboardingStepTarget.basicDetails);

    final initialCode = onboarding.isJoiningFleet
        ? onboarding.fleetCode.trim()
        : onboarding.referralCode.trim();
    if (initialCode.isNotEmpty) {
      _referralCodeController.text = initialCode;
      if (!onboarding.isJoiningFleet) {
        _onReferralChanged(initialCode);
      } else {
        _isReferralValid = onboarding.isFleetCodeValidated;
        if (onboarding.validatedFleetName != null) {
          _referrerValidationMessage =
              '✓ Fleet verified: ${onboarding.validatedFleetName}';
        }
      }
    }

    if (onboarding.isDriver) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _hydrateDriverDraft();
      });
    }
  }

  Future<void> _hydrateDriverDraft() async {
    try {
      final profile = await DriverService.instance.getProfile();
      if (!mounted || profile is! Map) return;
      final map = Map<String, dynamic>.from(profile);
      final onboarding = context.read<OnboardingProvider>();
      onboarding.hydrateFromDriverProfile(map);

      setState(() {
        if (_nameController.text.trim().isEmpty && !isPlaceholderName(onboarding.fullName)) {
          _nameController.text = onboarding.fullName.trim();
        }
        if (_phoneController.text.trim().isEmpty && onboarding.phoneNumber.isNotEmpty) {
          _phoneController.text = clean10Digits(onboarding.phoneNumber);
        }
        if (_emailController.text.trim().isEmpty && onboarding.email.isNotEmpty) {
          _emailController.text = onboarding.email;
        }
        if (_addressController.text.trim().isEmpty && onboarding.address.isNotEmpty) {
          _addressController.text = onboarding.address;
        }
        if (_emergencyNameController.text.trim().isEmpty && onboarding.emergencyContactName.isNotEmpty) {
          _emergencyNameController.text = onboarding.emergencyContactName;
        }
        if (_emergencyPhoneController.text.trim().isEmpty && onboarding.emergencyContactPhone.isNotEmpty) {
          _emergencyPhoneController.text = clean10Digits(onboarding.emergencyContactPhone);
        }
        _selectedDate ??= onboarding.dateOfBirth;
        if (onboarding.gender.isNotEmpty) {
          _selectedGender = onboarding.gender;
        }
        if (_referralCodeController.text.trim().isEmpty) {
          if (onboarding.isJoiningFleet && onboarding.fleetCode.isNotEmpty) {
            _referralCodeController.text = onboarding.fleetCode;
            _isReferralValid = onboarding.isFleetCodeValidated;
            if (onboarding.validatedFleetName != null) {
              _referrerValidationMessage =
                  '✓ Fleet verified: ${onboarding.validatedFleetName}';
            }
          } else if (onboarding.referralCode.isNotEmpty) {
            _referralCodeController.text = onboarding.referralCode;
          }
        }
      });
    } catch (_) {}
  }

  @override
  void dispose() {
    _referralDebounce?.cancel();
    _referralCodeController.dispose();
    _nameController.dispose();
    _phoneController.dispose();
    _emailController.dispose();
    _addressController.dispose();
    _emergencyNameController.dispose();
    _emergencyPhoneController.dispose();
    super.dispose();
  }

  Future<void> _pickDate() async {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final picked = await showDatePicker(
      context: context,
      initialDate: _selectedDate ?? DateTime(1995, 1, 1),
      firstDate: DateTime(1940),
      lastDate: DateTime.now().subtract(const Duration(days: 365 * 18)),
      helpText: 'Select Date of Birth (18+ only)',
      builder: (context, child) {
        return Theme(
          data: Theme.of(context).copyWith(
            colorScheme: isDark
                ? ColorScheme.dark(
                    primary: AppColors.primaryLight,
                    onPrimary: Colors.black,
                    surface: AppColors.surfaceDark,
                    onSurface: AppColors.textPrimaryDark,
                  )
                : const ColorScheme.light(
                    primary: AppColors.primary,
                    onPrimary: Colors.white,
                    onSurface: AppColors.textPrimaryLight,
                  ),
          ),
          child: child!,
        );
      },
    );

    if (picked != null) {
      setState(() => _selectedDate = picked);
    }
  }

  Future<void> _handleContinue() async {
    final onboarding = context.read<OnboardingProvider>();

    String formatIndiaPhone(String raw) {
      final d = raw.replaceAll(RegExp(r'\D'), '');
      if (d.isEmpty) return '';
      final ten = d.length > 10 ? d.substring(d.length - 10) : d;
      return '+91$ten';
    }

    // ── Driver Submission ──
    if (!_formKey.currentState!.validate()) {
        const msg = 'Please fill in all mandatory personal details correctly.';
        setState(() => _inlineErrorMessage = msg);
        AppToast.showError(msg, context: context);
        return;
      }

      if (_selectedDate == null) {
        const msg = 'Please select your Date of Birth before continuing.';
        setState(() => _inlineErrorMessage = msg);
        AppToast.showError(msg, context: context);
        return;
      }

      final age = DateTime.now().difference(_selectedDate!).inDays ~/ 365;
      if (age < 18) {
        const msg = 'Drivers must be at least 18 years old to onboard.';
        setState(() => _inlineErrorMessage = msg);
        AppToast.showError(msg, context: context);
        return;
      }

      final enteredName = _nameController.text.trim();
      final enteredPhone = formatIndiaPhone(_phoneController.text.trim());
      final enteredEmail = _emailController.text.trim().toLowerCase();
      final enteredAddress = _addressController.text.trim();
      final enteredEmergencyName = _emergencyNameController.text.trim();
      final enteredEmergencyPhone = formatIndiaPhone(_emergencyPhoneController.text.trim());

      if (enteredEmail.isNotEmpty && (!enteredEmail.contains('@') || !enteredEmail.contains('.'))) {
        const msg = 'Please enter a valid email address';
        setState(() => _inlineErrorMessage = msg);
        AppToast.showError(msg, context: context);
        return;
      }

      if (enteredAddress.isEmpty) {
        const msg = 'Please enter or select your residential address/location.';
        setState(() => _inlineErrorMessage = msg);
        AppToast.showError(msg, context: context);
        return;
      }

      if (enteredEmergencyName.length < 2 || clean10Digits(enteredEmergencyPhone).length != 10) {
        const msg = 'Please enter a valid emergency contact name and 10-digit phone number.';
        setState(() => _inlineErrorMessage = msg);
        AppToast.showError(msg, context: context);
        return;
      }

      final authUser = AuthService.instance.currentUser;
      final currentAuthPhone = formatIndiaPhone(authUser?.phone ?? onboarding.phoneNumber);
      final isSameAsCurrentPhone = enteredPhone.isNotEmpty &&
          (enteredPhone == currentAuthPhone || clean10Digits(enteredPhone) == clean10Digits(currentAuthPhone));

      setState(() {
        _isSaving = true;
        _inlineErrorMessage = null;
      });

      try {
        if (enteredPhone.isNotEmpty && !isSameAsCurrentPhone) {
          final phoneCheck = await AuthService.instance.checkPhoneAvailability(enteredPhone);
          if (phoneCheck['available'] == false) {
            final errorMsg = phoneCheck['message'] as String? ??
                'This mobile number is already registered to another account. Every account must have a unique mobile number.';
            if (mounted) {
              setState(() => _inlineErrorMessage = errorMsg);
              AppToast.showError(errorMsg, context: context);
            }
            return;
          }
        }

        onboarding.setPersonalDetails(
          fullName: enteredName,
          phone: enteredPhone,
          email: enteredEmail,
          address: enteredAddress,
          emergencyContactName: enteredEmergencyName,
          emergencyContactPhone: enteredEmergencyPhone,
          dateOfBirth: _selectedDate,
          gender: _selectedGender,
        );
        final rawCodeInput = _referralCodeController.text.trim().toUpperCase();
        final looksLikeFleet = rawCodeInput.startsWith('FLT-') ||
            (rawCodeInput.startsWith('FLT') && rawCodeInput.length >= 4);

        String effectiveReferral = '';
        if (looksLikeFleet) {
          final needsValidation = !onboarding.isFleetCodeValidated ||
              onboarding.fleetCode != rawCodeInput;
          if (needsValidation) {
            if (rawCodeInput.length < 6) {
              if (mounted) {
                const msg = 'Enter full Fleet Code (e.g. FLT-XXXXXX)';
                setState(() => _inlineErrorMessage = msg);
                AppToast.showError(msg, context: context);
              }
              return;
            }
            try {
              final res = await DriverService.instance.checkFleetCode(rawCodeInput);
              if (res['valid'] == true) {
                onboarding.setFleetCode(
                  rawCodeInput,
                  fleetId: res['fleetId']?.toString(),
                  fleetName: res['fleetName']?.toString(),
                  validated: true,
                );
              } else {
                if (mounted) {
                  const msg = 'Invalid Fleet Code. Please check the code provided by your Fleet Owner.';
                  setState(() => _inlineErrorMessage = msg);
                  AppToast.showError(msg, context: context);
                }
                return;
              }
            } catch (e) {
              final msg = AppToast.cleanErrorMessage(e);
              final isMissingEndpoint = msg.contains('Cannot POST') || msg.contains('404');
              if (isMissingEndpoint) {
                onboarding.setFleetCode(rawCodeInput);
              } else {
                if (mounted) {
                  setState(() => _inlineErrorMessage = msg);
                  AppToast.showError(msg, context: context);
                }
                return;
              }
            }
          } else {
            onboarding.setFleetCode(
              rawCodeInput,
              fleetId: onboarding.validatedFleetId,
              fleetName: onboarding.validatedFleetName,
              validated: onboarding.isFleetCodeValidated,
            );
          }
        } else if (onboarding.isJoiningFleet && rawCodeInput.isEmpty) {
          // Preserve pre-linked fleet code from sign-up banner
        } else {
          onboarding.clearFleetCode();
          effectiveReferral = rawCodeInput;
          onboarding.setReferralCode(effectiveReferral);
        }

        // Authoritatively persist core User profile (throws ConflictException on collision)
        await AuthService.instance.updateUserProfile(
          fullName: enteredName,
          phone: enteredPhone.isNotEmpty ? enteredPhone : null,
          email: enteredEmail.isNotEmpty ? enteredEmail : null,
        );

        await DriverService.instance.updateProfile({
          if (enteredName.isNotEmpty) 'fullName': enteredName,
          if (enteredPhone.isNotEmpty) 'phone': enteredPhone,
          if (enteredEmail.isNotEmpty) 'email': enteredEmail,
          if (onboarding.isJoiningFleet && onboarding.fleetCode.isNotEmpty)
            'fleetCode': onboarding.fleetCode
          else if (effectiveReferral.isNotEmpty)
            'referralCode': effectiveReferral,
          if (enteredAddress.isNotEmpty) 'address': enteredAddress,
          if (enteredEmergencyName.isNotEmpty)
            'emergencyContactName': enteredEmergencyName,
          if (enteredEmergencyPhone.isNotEmpty)
            'emergencyContactPhone': enteredEmergencyPhone,
          if (_selectedDate != null)
            'dateOfBirth':
                '${_selectedDate!.day}/${_selectedDate!.month}/${_selectedDate!.year}',
          if (_selectedGender.isNotEmpty) 'gender': _selectedGender,
        });

        if (onboarding.isResubmissionMode) {
          for (final key in const [
            'FULL_NAME',
            'PHONE',
            'EMAIL',
            'DATE_OF_BIRTH',
            'GENDER',
            'ADDRESS',
            'EMERGENCY_CONTACT',
          ]) {
            onboarding.markRejectedItemResolved(key, notify: false);
          }
        }

        final updatedUser = await AuthService.instance.fetchCurrentUser(forceRefresh: true);
        if (updatedUser != null && mounted) {
          context.read<AuthProvider>().setUser(updatedUser);
        }

        if (mounted) {
          if (onboarding.isResubmissionMode) {
            final nextStep = onboarding.nextUnresolvedRejectedStep(
                  afterStep: OnboardingStepTarget.basicDetails,
                ) ??
                onboarding.nextUnresolvedRejectedStep();
            if (nextStep != null && nextStep != OnboardingStepTarget.basicDetails) {
              switch (nextStep) {
                case OnboardingStepTarget.basicDetails:
                  break;
                case OnboardingStepTarget.identityDocs:
                  context.push(AppRoutes.onboardingDocumentsScreen);
                  return;
                case OnboardingStepTarget.faceVerification:
                  context.push(AppRoutes.onboardingFaceVerificationScreen);
                  return;
                case OnboardingStepTarget.vehicleDetails:
                  context.push(AppRoutes.onboardingVehicleScreen);
                  return;
              }
            }
            context.push(AppRoutes.onboardingReviewScreen);
            return;
          }
          context.push(AppRoutes.onboardingDocumentsScreen);
        }
      } catch (e) {
        AppLogger.error('Driver personal step error: $e');
        if (mounted) {
          final cleanMsg = AppToast.cleanErrorMessage(e);
          setState(() => _inlineErrorMessage = cleanMsg);
          AppToast.showError(cleanMsg, context: context);
        }
      } finally {
        if (mounted) setState(() => _isSaving = false);
      }
  }

  static const _months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
  ];

  String _formatDate(DateTime dt) {
    return '${dt.day.toString().padLeft(2, '0')} ${_months[dt.month - 1]} ${dt.year}';
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final onboarding = context.watch<OnboardingProvider>();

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
              child: Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    // ── Header Bar ──────────────────────────────────────────
                    AppStepperHeader(
                      currentStep: 1,
                      totalSteps: onboarding.isJoiningFleet ? 4 : 5,
                      onBack: () {
                        onboarding.setPersonalDetails(
                          fullName: _nameController.text.trim(),
                          phone: _phoneController.text.trim().isNotEmpty
                              ? formatIndiaPhone(_phoneController.text.trim())
                              : null,
                          email: _emailController.text.trim(),
                          address: _addressController.text.trim(),
                          emergencyContactName: _emergencyNameController.text.trim(),
                          emergencyContactPhone: _emergencyPhoneController.text.trim().isNotEmpty
                              ? formatIndiaPhone(_emergencyPhoneController.text.trim())
                              : null,
                          dateOfBirth: _selectedDate,
                          gender: _selectedGender,
                        );
                        if (context.canPop()) {
                          context.pop();
                        } else {
                          context.go(AppRoutes.signInScreen);
                        }
                      },
                    ),
                    const SizedBox(height: AppSpacing.xl),

                    // ── Title & Subtitle ─────────────────────────────────────
                    Text(
                      'Basic Details',
                      style: AppTypography.h1(
                        color: isDark
                            ? AppColors.textPrimaryDark
                            : AppColors.textPrimaryLight,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    Text(
                      'Step 1 of 3: Provide your personal and contact details',
                      style: AppTypography.body(
                        color: isDark
                            ? AppColors.textSecondaryDark
                            : AppColors.textSecondaryLight,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.lg),

                    // ── Inline Red Alert Banner ──────────────────────────────
                    if (_inlineErrorMessage != null) ...[
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.symmetric(
                            horizontal: 14, vertical: 12),
                        decoration: BoxDecoration(
                          color: AppColors.error.withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(AppRadius.md),
                          border: Border.all(
                              color: AppColors.error.withValues(alpha: 0.4)),
                        ),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Icon(Icons.error_outline_rounded,
                                color: AppColors.error, size: 20),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Text(
                                _inlineErrorMessage!,
                                style: AppTypography.body(
                                  color: isDark
                                      ? AppColors.errorContainer
                                      : AppColors.error,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: AppSpacing.md),
                    ],

                    // ─────────────────── DRIVER FORM ───────────────────
                    Builder(
                      builder: (context) {
                          final stepFlags = onboarding.rejectedItemsForStep(
                            OnboardingStepTarget.basicDetails,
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
                                          'Action Needed: Update Flagged Personal Details',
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
                                    'Verified fields and documents remain preserved.',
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

                      AppTextField(
                        controller: _nameController,
                        label: 'Full Legal Name *',
                        hintText: 'Enter legal name as per Aadhaar/PAN',
                        prefixIcon: const Icon(Icons.person_outline, size: 20),
                        readOnly: onboarding.isResubmissionMode &&
                            !onboarding.isItemRejected('FULL_NAME') &&
                            _nameController.text.trim().length >= 3 &&
                            !isPlaceholderName(_nameController.text),
                        helperText: onboarding.isResubmissionMode &&
                                onboarding.isItemRejected('FULL_NAME')
                            ? onboarding.rejectionNoteFor('FULL_NAME')
                            : null,
                        validator: (val) {
                          if (val == null || val.trim().length < 3) {
                            return 'Please enter your legal name (min 3 characters)';
                          }
                          if (isPlaceholderName(val)) {
                            return 'Please enter your real legal name as per government ID';
                          }
                          return null;
                        },
                      ),
                      const SizedBox(height: AppSpacing.lg),

                      Builder(
                        builder: (context) {
                          final authPhone = AuthService.instance.currentUser?.phone ?? onboarding.phoneNumber;
                          final isVerified = _phoneController.text.trim().isNotEmpty &&
                              clean10Digits(_phoneController.text.trim()) == clean10Digits(authPhone);
                          return AppTextField(
                            controller: _phoneController,
                            label: 'Mobile Phone Number *',
                            hintText: '98765 43210',
                            prefixIcon: const Icon(Icons.phone_outlined, size: 20),
                            readOnly: onboarding.isResubmissionMode &&
                                !onboarding.isItemRejected('PHONE') &&
                                _phoneController.text.replaceAll(RegExp(r'\D'), '').length == 10,
                            suffixIcon: isVerified
                                ? const Padding(
                                    padding: EdgeInsets.symmetric(horizontal: 10),
                                    child: Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        Icon(Icons.check_circle_rounded, color: AppColors.success, size: 16),
                                        SizedBox(width: 4),
                                        Text(
                                          'Verified',
                                          style: TextStyle(
                                            color: AppColors.success,
                                            fontSize: 12,
                                            fontWeight: FontWeight.w600,
                                          ),
                                        ),
                                      ],
                                    ),
                                  )
                                : null,
                            helperText: isVerified
                                ? 'Verified mobile number linked to this account'
                                : null,
                            keyboardType: TextInputType.phone,
                            onChanged: (_) => setState(() {}),
                            validator: (val) {
                              if (val == null || val.trim().isEmpty) {
                                return 'Please enter your mobile phone number';
                              }
                              final digits = val.replaceAll(RegExp(r'\D'), '');
                              if (digits.length != 10) {
                                return 'Please enter a valid 10-digit mobile number';
                              }
                              return null;
                            },
                          );
                        },
                      ),
                      const SizedBox(height: AppSpacing.lg),

                      // Email Address (Optional for Driver)
                      AppTextField(
                        controller: _emailController,
                        label: 'Email Address (Optional)',
                        hintText: 'e.g. yourname@example.com',
                        prefixIcon: const Icon(Icons.email_outlined, size: 20),
                        readOnly: onboarding.isResubmissionMode &&
                            !onboarding.isItemRejected('EMAIL'),
                        helperText: onboarding.isResubmissionMode &&
                                onboarding.isItemRejected('EMAIL')
                            ? onboarding.rejectionNoteFor('EMAIL')
                            : null,
                        keyboardType: TextInputType.emailAddress,
                        validator: (val) {
                          final e = val?.trim().toLowerCase() ?? '';
                          if (e.isNotEmpty && (!e.contains('@') || !e.contains('.'))) {
                            return 'Please enter a valid email address';
                          }
                          return null;
                        },
                      ),
                      const SizedBox(height: AppSpacing.lg),

                      // Fleet Code banner or Referral Code input
                      if (onboarding.isJoiningFleet) ...[
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                          decoration: BoxDecoration(
                            color: isDark ? AppColors.surfaceElevatedDark : AppColors.surfaceElevatedLight,
                            borderRadius: BorderRadius.circular(AppRadius.md),
                            border: Border.all(color: AppColors.accentGreen.withValues(alpha: 0.45)),
                          ),
                          child: Row(
                            children: [
                              const Icon(Icons.domain_verification_rounded, color: AppColors.accentGreen, size: 20),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'Joining Fleet Account',
                                      style: TextStyle(
                                        fontSize: 11,
                                        fontWeight: FontWeight.w600,
                                        color: isDark ? Colors.white60 : Colors.black54,
                                      ),
                                    ),
                                    Text(
                                      onboarding.validatedFleetName != null
                                          ? '${onboarding.validatedFleetName} (${onboarding.fleetCode})'
                                          : onboarding.fleetCode,
                                      style: const TextStyle(
                                        fontSize: 14,
                                        fontWeight: FontWeight.w800,
                                        color: AppColors.accentGreen,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                      ] else if (onboarding.referralCode.trim().isNotEmpty) ...[
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                          decoration: BoxDecoration(
                            color: isDark ? AppColors.surfaceElevatedDark : AppColors.surfaceElevatedLight,
                            borderRadius: BorderRadius.circular(AppRadius.md),
                            border: Border.all(color: AppColors.accentGreen.withValues(alpha: 0.4)),
                          ),
                          child: Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.all(6),
                                decoration: BoxDecoration(
                                  color: AppColors.accentGreen.withValues(alpha: 0.15),
                                  shape: BoxShape.circle,
                                ),
                                child: const Icon(Icons.check_rounded, color: AppColors.accentGreen, size: 16),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'Referral Code Applied from Sign Up',
                                      style: TextStyle(
                                        fontSize: 11,
                                        fontWeight: FontWeight.w600,
                                        color: isDark ? Colors.white60 : Colors.black54,
                                      ),
                                    ),
                                    const SizedBox(height: 2),
                                    Text(
                                      onboarding.referralCode.trim().toUpperCase(),
                                      style: const TextStyle(
                                        fontSize: 14,
                                        fontWeight: FontWeight.w800,
                                        letterSpacing: 1.2,
                                        color: AppColors.accentGreen,
                                      ),
                                    ),
                                    if (_referrerValidationMessage != null) ...[
                                      const SizedBox(height: 2),
                                      Text(
                                        _referrerValidationMessage!,
                                        style: TextStyle(
                                          fontSize: 11,
                                          fontWeight: FontWeight.w500,
                                          color: _isReferralValid ? AppColors.accentGreen : Colors.orange,
                                        ),
                                      ),
                                    ],
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                      ] else ...[
                        AppTextField(
                          controller: _referralCodeController,
                          label: 'Referral or Fleet Code (Optional)',
                          hintText: 'e.g. FLT-9AB47C or ADH8K9',
                          prefixIcon: const Icon(Icons.confirmation_number_outlined, size: 20),
                          onChanged: _onReferralChanged,
                          suffixIcon: _isValidatingReferral
                              ? const Padding(
                                  padding: EdgeInsets.all(12),
                                  child: SizedBox(
                                    width: 16,
                                    height: 16,
                                    child: CircularProgressIndicator(strokeWidth: 2, color: AppColors.primary),
                                  ),
                                )
                              : (_referrerValidationMessage != null
                                  ? Icon(
                                      _isReferralValid ? Icons.check_circle_rounded : Icons.info_outline_rounded,
                                      color: _isReferralValid ? AppColors.accentGreen : Colors.orange,
                                    )
                                  : null),
                        ),
                        if (_referrerValidationMessage != null) ...[
                          const SizedBox(height: 4),
                          Padding(
                            padding: const EdgeInsets.only(left: 4),
                            child: Text(
                              _referrerValidationMessage!,
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                                color: _isReferralValid ? AppColors.accentGreen : Colors.orange,
                              ),
                            ),
                          ),
                        ],
                      ],
                      const SizedBox(height: AppSpacing.lg),

                      // Gender selector
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Gender *',
                            style: AppTypography.caption(
                              color: isDark
                                  ? AppColors.textMutedDark
                                  : AppColors.textMutedLight,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Row(
                            children: ['Male', 'Female', 'Other'].map((gender) {
                              final isSelected = _selectedGender == gender;
                              return Expanded(
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(
                                      horizontal: 4),
                                  child: InkWell(
                                    onTap: (onboarding.isResubmissionMode &&
                                            !onboarding.isItemRejected('GENDER') &&
                                            _selectedGender.isNotEmpty)
                                        ? null
                                        : () => setState(
                                            () => _selectedGender = gender),
                                    borderRadius:
                                        BorderRadius.circular(AppRadius.md),
                                    child: Container(
                                      height: 44,
                                      alignment: Alignment.center,
                                      decoration: BoxDecoration(
                                        color: isSelected
                                            ? (isDark
                                                ? AppColors.primaryLight
                                                    .withValues(alpha: 0.2)
                                                : AppColors.primary
                                                    .withValues(alpha: 0.12))
                                            : (isDark
                                                ? AppColors.surfaceDark
                                                : AppColors.surfaceLight),
                                        borderRadius: BorderRadius.circular(
                                            AppRadius.md),
                                        border: Border.all(
                                          color: isSelected
                                              ? (isDark
                                                  ? AppColors.primaryLight
                                                  : AppColors.primary)
                                              : (isDark
                                                  ? AppColors.borderDark
                                                  : AppColors.borderLight),
                                          width: isSelected ? 1.5 : 1,
                                        ),
                                      ),
                                      child: Text(
                                        gender,
                                        style: TextStyle(
                                          color: isSelected
                                              ? (isDark
                                                  ? AppColors.primaryLight
                                                  : AppColors.primary)
                                              : (isDark
                                                  ? AppColors.textPrimaryDark
                                                  : AppColors
                                                      .textPrimaryLight),
                                          fontWeight: isSelected
                                              ? FontWeight.bold
                                              : FontWeight.w500,
                                          fontSize: 14,
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              );
                            }).toList(),
                          ),
                        ],
                      ),
                      const SizedBox(height: AppSpacing.lg),

                      // Date of Birth
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Date of Birth (18+ years required) *',
                            style: AppTypography.caption(
                              color: isDark
                                  ? AppColors.textMutedDark
                                  : AppColors.textMutedLight,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          const SizedBox(height: 6),
                          InkWell(
                            onTap: (onboarding.isResubmissionMode &&
                                    !onboarding.isItemRejected('DATE_OF_BIRTH') &&
                                    _selectedDate != null)
                                ? null
                                : _pickDate,
                            borderRadius: BorderRadius.circular(AppRadius.md),
                            child: Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: AppSpacing.lg,
                                vertical: 14,
                              ),
                              decoration: BoxDecoration(
                                color: isDark
                                    ? AppColors.surfaceDark
                                    : AppColors.surfaceLight,
                                borderRadius:
                                    BorderRadius.circular(AppRadius.md),
                                border: Border.all(
                                    color: isDark
                                        ? AppColors.borderDark
                                        : AppColors.borderLight),
                              ),
                              child: Row(
                                children: [
                                  Icon(
                                    Icons.calendar_today_outlined,
                                    size: 18,
                                    color: isDark
                                        ? AppColors.textSecondaryDark
                                        : AppColors.textSecondaryLight,
                                  ),
                                  const SizedBox(width: AppSpacing.md),
                                  Expanded(
                                    child: Text(
                                      _selectedDate != null
                                          ? _formatDate(_selectedDate!)
                                          : 'Select Date of Birth (DD MMM YYYY)',
                                      overflow: TextOverflow.ellipsis,
                                      style: AppTypography.body(
                                        color: _selectedDate != null
                                            ? (isDark
                                                ? AppColors.textPrimaryDark
                                                : AppColors.textPrimaryLight)
                                            : (isDark
                                                ? AppColors.textMutedDark
                                                : AppColors.textMutedLight),
                                      ),
                                    ),
                                  ),
                                  Icon(
                                    Icons.arrow_drop_down,
                                    color: isDark
                                        ? AppColors.textSecondaryDark
                                        : AppColors.textSecondaryLight,
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: AppSpacing.lg),

                      // Residential Address
                      AppTextField(
                        controller: _addressController,
                        label: 'Residential Address / Location *',
                        hintText: 'Enter your residential address/city',
                        prefixIcon:
                            const Icon(Icons.location_on_outlined, size: 20),
                        readOnly: onboarding.isResubmissionMode &&
                            !onboarding.isItemRejected('ADDRESS') &&
                            _addressController.text.trim().length >= 3,
                        helperText: onboarding.isResubmissionMode &&
                                onboarding.isItemRejected('ADDRESS')
                            ? onboarding.rejectionNoteFor('ADDRESS')
                            : null,
                        validator: (val) {
                          if (val == null || val.trim().length < 3) {
                            return 'Please enter residential address';
                          }
                          return null;
                        },
                      ),
                      const SizedBox(height: AppSpacing.lg),

                      // Emergency Contact
                      Container(
                        padding: const EdgeInsets.all(AppSpacing.md),
                        decoration: BoxDecoration(
                          color: isDark
                              ? AppColors.surfaceDark
                              : AppColors.surfaceLight,
                          borderRadius: BorderRadius.circular(AppRadius.md),
                          border: Border.all(
                              color: isDark
                                  ? AppColors.borderDark
                                  : AppColors.borderLight),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Container(
                                  padding: const EdgeInsets.all(6),
                                  decoration: BoxDecoration(
                                    color: AppColors.error
                                        .withValues(alpha: 0.12),
                                    shape: BoxShape.circle,
                                  ),
                                  child: const Icon(
                                      Icons.contact_phone_outlined,
                                      size: 16,
                                      color: AppColors.error),
                                ),
                                const SizedBox(width: AppSpacing.sm),
                                Text(
                                  'Emergency Contact',
                                  style: AppTypography.body(
                                    color: isDark
                                        ? AppColors.textPrimaryDark
                                        : AppColors.textPrimaryLight,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: AppSpacing.sm),
                            AppTextField(
                              controller: _emergencyNameController,
                              label: 'Contact Name & Relation *',
                              hintText: 'e.g. Priya Sharma (Wife)',
                              prefixIcon:
                                  const Icon(Icons.person_outline, size: 18),
                              readOnly: onboarding.isResubmissionMode &&
                                  !onboarding.isItemRejected('EMERGENCY_CONTACT') &&
                                  _emergencyNameController.text.trim().length >= 2,
                              validator: (val) {
                                if (val == null || val.trim().length < 2) {
                                  return 'Please enter emergency contact name';
                                }
                                return null;
                              },
                            ),
                            const SizedBox(height: AppSpacing.md),
                            AppTextField(
                              controller: _emergencyPhoneController,
                              label: 'Emergency Phone Number *',
                              hintText: '98765 43210',
                              prefixIcon:
                                  const Icon(Icons.phone_outlined, size: 18),
                              keyboardType: TextInputType.phone,
                              readOnly: onboarding.isResubmissionMode &&
                                  !onboarding.isItemRejected('EMERGENCY_CONTACT') &&
                                  _emergencyPhoneController.text
                                          .replaceAll(RegExp(r'\D'), '')
                                          .length ==
                                      10,
                              validator: (val) {
                                final d = (val ?? '').replaceAll(RegExp(r'\D'), '');
                                if (d.length != 10) {
                                  return 'Enter valid 10-digit emergency number';
                                }
                                return null;
                              },
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: AppSpacing.xl),

                    // ── Primary Action Button ─────────────────────────────────
                    AppPrimaryButton(
                      text: 'CONTINUE TO IDENTITY VERIFICATION',
                      isLoading: _isSaving,
                      onPressed: _isSaving ? null : _handleContinue,
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
