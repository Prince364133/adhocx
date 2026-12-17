import 'dart:async';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../core/networking/api_client.dart';
import '../../core/utils/app_logger.dart';
import '../../core/utils/app_toast.dart';
import '../../core/utils/name_utils.dart';
import '../../routes/app_routes.dart';
import '../../services/auth_provider.dart';
import '../../services/auth_service.dart';
import '../../services/onboarding_provider.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_radius.dart';
import '../../theme/app_spacing.dart';
import '../../theme/app_typography.dart';
import '../../widgets/common/app_primary_button.dart';
import '../../widgets/common/app_text_field.dart';

/// Screen 11: Organization & Contact Details for Vendor / Corporate Onboarding.
class OnboardingPersonalScreen extends StatefulWidget {
  const OnboardingPersonalScreen({super.key});

  @override
  State<OnboardingPersonalScreen> createState() =>
      _OnboardingPersonalScreenState();
}

class _OnboardingPersonalScreenState extends State<OnboardingPersonalScreen> {
  final _formKey = GlobalKey<FormState>();

  final _addressController = TextEditingController();
  final _emergencyPhoneController = TextEditingController();

  // Vendor / Corporate fields
  late final TextEditingController _companyNameController;
  late final TextEditingController _brandNameController;
  late final TextEditingController _panController;
  late final TextEditingController _gstController;
  late final TextEditingController _spocNameController;
  late final TextEditingController _spocDesignationController;
  late final TextEditingController _spocPhoneController;
  late final TextEditingController _billingEmailController;
  final TextEditingController _altPhoneController = TextEditingController();
  late final TextEditingController _cityController;
  late final TextEditingController _stateController;
  late final TextEditingController _pincodeController;

  String _selectedBusinessType = 'IT & Technology Services';
  String _selectedMonthlyTrips = '50 - 200 trips / month';
  bool _isSaving = false;
  bool _isManualAddress = false;
  String? _inlineErrorMessage;

  static const List<String> _businessEntityTypes = [
    'IT & Technology Services',
    'BPO / Call Center & KPO',
    'Consulting & Professional Services',
    'Manufacturing & Engineering',
    'Healthcare & Pharmaceuticals',
    'Banking, Financial Services & Insurance',
    'Logistics & Supply Chain',
    'Travel & Corporate Hospitality',
    'Other Corporate Enterprise',
  ];

  static const List<String> _monthlyTripOptions = [
    '10 - 50 trips / month',
    '50 - 200 trips / month',
    '200 - 500 trips / month',
    '500+ trips / month (Enterprise Fleet)',
  ];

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

    _addressController.text = onboarding.address;
    _inlineErrorMessage =
        onboarding.consumeMissingPromptFor(OnboardingStepTarget.basicDetails);

    // Vendor specific initialization
    _companyNameController = TextEditingController(
      text: onboarding.companyName.isNotEmpty && !isPlaceholderName(onboarding.companyName)
          ? onboarding.companyName
          : (!isPlaceholderName(authUser?.vendorProfile?['organizationName'])
              ? authUser!.vendorProfile!['organizationName']
              : ''),
    );
    _brandNameController = TextEditingController(text: onboarding.brandName);
    _selectedBusinessType = onboarding.businessType.isNotEmpty &&
            _businessEntityTypes.contains(onboarding.businessType)
        ? onboarding.businessType
        : 'IT & Technology Services';
    _panController = TextEditingController(text: onboarding.panNumber);
    _gstController = TextEditingController(
      text: onboarding.gstNumber.isNotEmpty
          ? onboarding.gstNumber
          : (authUser?.vendorProfile?['gstNumber'] ?? ''),
    );
    _selectedMonthlyTrips = onboarding.monthlyTrips.isNotEmpty &&
            _monthlyTripOptions.contains(onboarding.monthlyTrips)
        ? onboarding.monthlyTrips
        : '50 - 200 trips / month';
    _spocNameController = TextEditingController(text: initialName);
    _spocDesignationController = TextEditingController(
      text: onboarding.spocDesignation.isNotEmpty
          ? onboarding.spocDesignation
          : 'Corporate Lead',
    );
    _spocPhoneController = TextEditingController(text: clean10Digits(initialPhone));
    _billingEmailController = TextEditingController(
      text: onboarding.billingEmail.isNotEmpty
          ? onboarding.billingEmail
          : initialEmail,
    );
    _altPhoneController.text =
        clean10Digits((authUser?.vendorProfile?['alternatePhone'] ?? '').toString());
    if (_emergencyPhoneController.text.isEmpty) {
      _emergencyPhoneController.text =
          clean10Digits((authUser?.vendorProfile?['emergencyContactPhone'] ?? '').toString());
    }
    _cityController = TextEditingController(text: onboarding.city);
    _stateController = TextEditingController(text: onboarding.stateName);
    _pincodeController = TextEditingController(text: onboarding.pincode);
  }

  @override
  void dispose() {
    _addressController.dispose();
    _emergencyPhoneController.dispose();
    _companyNameController.dispose();
    _brandNameController.dispose();
    _panController.dispose();
    _gstController.dispose();
    _spocNameController.dispose();
    _spocDesignationController.dispose();
    _spocPhoneController.dispose();
    _billingEmailController.dispose();
    _altPhoneController.dispose();
    _cityController.dispose();
    _stateController.dispose();
    _pincodeController.dispose();
    super.dispose();
  }

  Future<void> _pickLocation() async {
    final result = await context.push<Map<String, dynamic>>(
      AppRoutes.universalLocationSearchScreen,
      extra: {
        'title': 'Select Office Location',
        'initialAddress': _addressController.text.trim(),
      },
    );
    if (result != null && mounted) {
      final address = (result['fullAddress'] as String?) ??
          (result['address'] as String?) ??
          (result['title'] as String?) ??
          '';
      if (address.isNotEmpty) {
        setState(() {
          _addressController.text = address;
        });
      }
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

      // ── Vendor / Corporate Booker Submission ──
      if (!_formKey.currentState!.validate()) {
        const msg = 'Please fill in all mandatory organization details.';
        setState(() => _inlineErrorMessage = msg);
        AppToast.showError(msg, context: context);
        return;
      }

      final companyName = _companyNameController.text.trim();
      final spocName = _spocNameController.text.trim();
      final spocPhone = formatIndiaPhone(_spocPhoneController.text.trim());
      final billingEmail = _billingEmailController.text.trim();
      final altPhone = formatIndiaPhone(_altPhoneController.text.trim());
      final emergencyPhone = formatIndiaPhone(_emergencyPhoneController.text.trim());
      final location = _addressController.text.trim();

      final authUser = AuthService.instance.currentUser;
      final currentAuthPhone = formatIndiaPhone(authUser?.phone ?? onboarding.phoneNumber);
      final isSameAsCurrentPhone = spocPhone.isNotEmpty &&
          (spocPhone == currentAuthPhone || clean10Digits(spocPhone) == clean10Digits(currentAuthPhone));

      setState(() {
        _isSaving = true;
        _inlineErrorMessage = null;
      });

      try {
        if (spocPhone.isNotEmpty && !isSameAsCurrentPhone) {
          final phoneCheck = await AuthService.instance.checkPhoneAvailability(spocPhone);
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

        onboarding.setVendorDetails(
          companyName: companyName,
          businessType: _selectedBusinessType,
          address: location,
          city: location,
          billingAddress: location,
          billingEmail: billingEmail,
          spocName: spocName,
          phone: spocPhone,
          monthlyTrips: _selectedMonthlyTrips,
        );

        // Authoritatively persist core User profile (throws ConflictException if duplicate)
        await AuthService.instance.updateUserProfile(
          fullName: spocName,
          phone: spocPhone.isNotEmpty ? spocPhone : null,
          email: billingEmail.isNotEmpty ? billingEmail : null,
        );

        await ApiClient.instance.post(
          '/vendors/profile',
          body: {
            'organizationName': companyName,
            'fullName': spocName,
            if (spocPhone.isNotEmpty) 'phone': spocPhone,
            if (billingEmail.isNotEmpty) 'email': billingEmail,
            if (billingEmail.isNotEmpty) 'billingEmail': billingEmail,
            if (altPhone.isNotEmpty) 'alternatePhone': altPhone,
            if (emergencyPhone.isNotEmpty) 'emergencyContactPhone': emergencyPhone,
            'address': location.isNotEmpty ? location : 'India',
            'city': location,
            'businessType': _selectedBusinessType,
            'monthlyTrips': _selectedMonthlyTrips,
            if (_brandNameController.text.trim().isNotEmpty) 'brandName': _brandNameController.text.trim(),
            if (_gstController.text.trim().isNotEmpty) 'gstNumber': _gstController.text.trim(),
            if (_panController.text.trim().isNotEmpty) 'panNumber': _panController.text.trim(),
          },
        );

        final updatedUser =
            await AuthService.instance.fetchCurrentUser(forceRefresh: true);
        if (updatedUser != null && mounted) {
          context.read<AuthProvider>().setUser(updatedUser);
        }

        if (mounted) {
          AppToast.showSuccess(
            'Organization Profile submitted for review!',
            context: context,
          );
          context.go(AppRoutes.welcomeSuccessScreen);
        }
      } catch (e) {
        AppLogger.error('Failed to create vendor profile: $e');
        if (mounted) {
          final cleanMsg = AppToast.cleanErrorMessage(e);
          setState(() => _inlineErrorMessage = 'Submission failed: $cleanMsg');
          AppToast.showError('Submission failed: $cleanMsg', context: context);
        }
      } finally {
        if (mounted) setState(() => _isSaving = false);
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
                    Row(
                        children: [
                          IconButton(
                            onPressed: () {
                              if (context.canPop()) {
                                context.pop();
                              } else {
                                context.go(AppRoutes.signInScreen);
                              }
                            },
                            icon: Icon(
                              Icons.arrow_back,
                              color: isDark
                                  ? AppColors.textPrimaryDark
                                  : AppColors.textPrimaryLight,
                            ),
                            padding: EdgeInsets.zero,
                            constraints: const BoxConstraints(),
                          ),
                          const Spacer(),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 4,
                            ),
                            decoration: BoxDecoration(
                              color: isDark
                                  ? AppColors.primary.withValues(alpha: 0.25)
                                  : AppColors.primarySubtle,
                              borderRadius:
                                  BorderRadius.circular(AppRadius.full),
                            ),
                            child: Text(
                              'Corporate Fleet Booker',
                              style: AppTypography.micro(
                                color: isDark
                                    ? AppColors.primaryLight
                                    : AppColors.primary,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ),
                        ],
                      ),
                    const SizedBox(height: AppSpacing.xl),

                    // ── Title & Subtitle ─────────────────────────────────────
                    Text(
                      'Organization Information',
                      style: AppTypography.h1(
                        color: isDark
                            ? AppColors.textPrimaryDark
                            : AppColors.textPrimaryLight,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    Text(
                      'Provide your contact and organization details to activate corporate booking',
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

                      // SECTION 1: User & Contact Details
                      _buildSectionHeader(
                        context,
                        icon: Icons.person_pin_rounded,
                        title: 'User & Contact Details',
                        subtitle: 'Primary account manager and contact details',
                      ),
                      const SizedBox(height: AppSpacing.md),

                      AppTextField(
                        controller: _spocNameController,
                        label: 'Full Name *',
                        hintText: 'Enter your name as the app user',
                        prefixIcon: const Icon(Icons.person_outline, size: 20),
                        validator: (val) {
                          if (val == null || val.trim().length < 2) {
                            return 'Please enter your full name';
                          }
                          return null;
                        },
                      ),
                      const SizedBox(height: AppSpacing.md),

                      Builder(
                        builder: (context) {
                          final authPhone = AuthService.instance.currentUser?.phone ?? onboarding.phoneNumber;
                          final isVerified = _spocPhoneController.text.trim().isNotEmpty &&
                              clean10Digits(_spocPhoneController.text.trim()) == clean10Digits(authPhone);
                          return AppTextField(
                            controller: _spocPhoneController,
                            label: 'Official Mobile Number *',
                            hintText: '98765 43210',
                            prefixIcon: const Icon(Icons.phone_outlined, size: 20),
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
                              final p = val?.trim() ?? '';
                              final d = p.replaceAll(RegExp(r'\D'), '');
                              if (d.length != 10) {
                                return 'Enter valid 10-digit mobile number';
                              }
                              return null;
                            },
                          );
                        },
                      ),
                      const SizedBox(height: AppSpacing.md),

                      AppTextField(
                        controller: _billingEmailController,
                        label: 'Official Email Address *',
                        hintText: 'e.g. yourname@company.com',
                        prefixIcon:
                            const Icon(Icons.email_outlined, size: 20),
                        keyboardType: TextInputType.emailAddress,
                        validator: (val) {
                          final e = val?.trim().toLowerCase() ?? '';
                          if (e.isEmpty || !e.contains('@') || !e.contains('.')) {
                            return 'Enter a valid official email address';
                          }
                          return null;
                        },
                      ),
                      const SizedBox(height: AppSpacing.md),

                      AppTextField(
                        controller: _altPhoneController,
                        label: 'Alternative Contact Number (Optional)',
                        hintText: '91234 56789',
                        prefixIcon:
                            const Icon(Icons.phone_iphone_outlined, size: 20),
                        keyboardType: TextInputType.phone,
                        validator: (val) {
                          if (val != null && val.trim().isNotEmpty) {
                            final d = val.replaceAll(RegExp(r'\D'), '');
                            if (d.length != 10) {
                              return 'Enter valid 10-digit alternative number';
                            }
                          }
                          return null;
                        },
                      ),
                      const SizedBox(height: AppSpacing.md),

                      AppTextField(
                        controller: _emergencyPhoneController,
                        label: 'Emergency Helpline Number (Optional)',
                        hintText: '98765 43210',
                        prefixIcon:
                            const Icon(Icons.support_agent_outlined, size: 20),
                        keyboardType: TextInputType.phone,
                        validator: (val) {
                          if (val != null && val.trim().isNotEmpty) {
                            final d = val.replaceAll(RegExp(r'\D'), '');
                            if (d.length != 10) {
                              return 'Enter valid 10-digit helpline number';
                            }
                          }
                          return null;
                        },
                      ),
                      const SizedBox(height: AppSpacing.xl),

                      // SECTION 2: Organization & Company Details
                      _buildSectionHeader(
                        context,
                        icon: Icons.business_rounded,
                        title: 'Company & Organization Details',
                        subtitle: 'Official registered entity and branch details',
                      ),
                      const SizedBox(height: AppSpacing.md),

                      AppTextField(
                        controller: _companyNameController,
                        label: 'Company Name / Branch Name *',
                        hintText: 'e.g. Acme Mobility / Gurugram Branch',
                        prefixIcon:
                            const Icon(Icons.apartment_rounded, size: 20),
                        validator: (val) {
                          if (val == null || val.trim().length < 2) {
                            return 'Please enter company name or branch name';
                          }
                          return null;
                        },
                      ),
                      const SizedBox(height: AppSpacing.md),

                      AppTextField(
                        controller: _addressController,
                        readOnly: !_isManualAddress,
                        onTap: _isManualAddress ? null : _pickLocation,
                        label: 'Company Location / Office Address *',
                        hintText: _isManualAddress
                            ? 'Building, Floor, Area, City'
                            : 'Tap to select location on map or search',
                        prefixIcon:
                            const Icon(Icons.location_on_outlined, size: 20),
                        suffixIcon: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            if (_addressController.text.isNotEmpty)
                              IconButton(
                                icon: const Icon(Icons.clear_rounded, size: 18),
                                tooltip: 'Clear',
                                onPressed: () =>
                                    setState(() => _addressController.clear()),
                              ),
                            IconButton(
                              icon: const Icon(Icons.my_location_rounded,
                                  color: AppColors.primary, size: 20),
                              tooltip: 'Select on Map',
                              onPressed: _pickLocation,
                            ),
                          ],
                        ),
                        validator: (val) {
                          if (val == null || val.trim().length < 3) {
                            return 'Enter company location or office address';
                          }
                          return null;
                        },
                      ),
                      const SizedBox(height: 4),
                      Align(
                        alignment: Alignment.centerRight,
                        child: TextButton.icon(
                          style: TextButton.styleFrom(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 4, vertical: 0),
                            minimumSize: Size.zero,
                            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          ),
                          onPressed: () {
                            setState(() {
                              _isManualAddress = !_isManualAddress;
                            });
                          },
                          icon: Icon(
                            _isManualAddress
                                ? Icons.map_outlined
                                : Icons.edit_note_rounded,
                            size: 15,
                            color: AppColors.primary,
                          ),
                          label: Text(
                            _isManualAddress
                                ? 'Pick from Map / Search instead'
                                : 'Or type address manually',
                            style: AppTypography.micro(
                              color: AppColors.primary,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: AppSpacing.md),

                      // Business Industry / Sector Dropdown
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Business Industry / Sector *',
                            style: AppTypography.caption(
                              color: isDark
                                  ? AppColors.textMutedDark
                                  : AppColors.textMutedLight,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: AppSpacing.md),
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
                            child: DropdownButtonHideUnderline(
                              child: DropdownButton<String>(
                                isExpanded: true,
                                value: _selectedBusinessType,
                                dropdownColor: isDark
                                    ? AppColors.surfaceDark
                                    : AppColors.surfaceLight,
                                icon: const Icon(Icons.arrow_drop_down),
                                items: _businessEntityTypes.map((type) {
                                  return DropdownMenuItem<String>(
                                    value: type,
                                    child: Text(
                                      type,
                                      style: AppTypography.body(
                                        color: isDark
                                            ? AppColors.textPrimaryDark
                                            : AppColors.textPrimaryLight,
                                      ),
                                    ),
                                  );
                                }).toList(),
                                onChanged: (val) {
                                  if (val != null) {
                                    setState(
                                        () => _selectedBusinessType = val);
                                  }
                                },
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: AppSpacing.md),

                      // Monthly Volume Dropdown
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Estimated Monthly Ride Requirements *',
                            style: AppTypography.caption(
                              color: isDark
                                  ? AppColors.textMutedDark
                                  : AppColors.textMutedLight,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: AppSpacing.md),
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
                            child: DropdownButtonHideUnderline(
                              child: DropdownButton<String>(
                                isExpanded: true,
                                value: _selectedMonthlyTrips,
                                dropdownColor: isDark
                                    ? AppColors.surfaceDark
                                    : AppColors.surfaceLight,
                                icon: const Icon(Icons.arrow_drop_down),
                                items: _monthlyTripOptions.map((opt) {
                                  return DropdownMenuItem<String>(
                                    value: opt,
                                    child: Text(
                                      opt,
                                      style: AppTypography.body(
                                        color: isDark
                                            ? AppColors.textPrimaryDark
                                            : AppColors.textPrimaryLight,
                                      ),
                                    ),
                                  );
                                }).toList(),
                                onChanged: (val) {
                                  if (val != null) {
                                    setState(
                                        () => _selectedMonthlyTrips = val);
                                  }
                                },
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: AppSpacing.xl),

                    // ── Primary Action Button ─────────────────────────────────
                    AppPrimaryButton(
                      text: 'SUBMIT ORGANIZATION DETAILS FOR REVIEW',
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

  Widget _buildSectionHeader(
    BuildContext context, {
    required IconData icon,
    required String title,
    required String subtitle,
  }) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: isDark
            ? AppColors.surfaceDark
            : AppColors.primary.withValues(alpha: 0.05),
        borderRadius: BorderRadius.circular(AppRadius.md),
        border: Border.all(
          color: isDark
              ? AppColors.borderDark
              : AppColors.primary.withValues(alpha: 0.15),
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.all(6),
            decoration: BoxDecoration(
              color: isDark
                  ? AppColors.primaryLight.withValues(alpha: 0.2)
                  : AppColors.primary.withValues(alpha: 0.12),
              shape: BoxShape.circle,
            ),
            child: Icon(
              icon,
              size: 18,
              color: isDark ? AppColors.primaryLight : AppColors.primary,
            ),
          ),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: AppTypography.body(
                    color: isDark
                        ? AppColors.textPrimaryDark
                        : AppColors.textPrimaryLight,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                Text(
                  subtitle,
                  style: AppTypography.caption(
                    color: isDark
                        ? AppColors.textMutedDark
                        : AppColors.textMutedLight,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
