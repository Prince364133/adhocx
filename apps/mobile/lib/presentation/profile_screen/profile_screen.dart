import 'package:flutter/material.dart';
import 'package:fluttertoast/fluttertoast.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';

import '../../core/utils/app_logger.dart';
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
import '../../theme/theme_provider.dart';
import './modals/rate_card_modal.dart';
import './modals/terms_modal.dart';
import './modals/privacy_modal.dart';
import './modals/about_modal.dart';
import '../../shared/widgets/app_version_label.dart';
import './widgets/profile_driver_card_widget.dart';
import '../language_selection_widget.dart';
import './widgets/profile_menu_item_widget.dart';

class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key});

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  Map<String, dynamic> _driverProfile = {};
  bool _isUploadingPhoto = false;
  final ImagePicker _picker = ImagePicker();

  @override
  void initState() {
    super.initState();
    _fetchProfile();
  }

  Future<void> _pickAndUploadPhoto() async {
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
          padding: const EdgeInsets.symmetric(vertical: AppSpacing.lg, horizontal: AppSpacing.md),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                context.tr('Upload Profile Photo'),
                style: AppTypography.h3(
                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                  fontWeight: FontWeight.bold,
                ),
              ),
              const SizedBox(height: AppSpacing.md),
              ListTile(
                leading: const Icon(Icons.photo_camera_outlined, color: AppColors.primary),
                title: Text(context.tr('Take a Photo')),
                onTap: () {
                  Navigator.pop(ctx);
                  _captureProfilePhoto(ImageSource.camera);
                },
              ),
              ListTile(
                leading: const Icon(Icons.photo_library_outlined, color: AppColors.primary),
                title: Text(context.tr('Choose from Gallery')),
                onTap: () {
                  Navigator.pop(ctx);
                  _captureProfilePhoto(ImageSource.gallery);
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _captureProfilePhoto(ImageSource source) async {
    try {
      final XFile? image = await _picker.pickImage(
        source: source,
        maxWidth: 1024,
        maxHeight: 1024,
        imageQuality: 85,
      );
      if (image == null || !mounted) return;
      setState(() => _isUploadingPhoto = true);

      final bytes = await image.readAsBytes();
      final lower = image.name.toLowerCase();
      final mimeType = (image.mimeType != null && image.mimeType!.contains('/'))
          ? image.mimeType!
          : (lower.endsWith('.png')
              ? 'image/png'
              : (lower.endsWith('.webp') ? 'image/webp' : 'image/jpeg'));

      final res = await DriverService.instance.uploadProfilePhoto(
        fileBytes: bytes,
        fileName: image.name.isNotEmpty ? image.name : 'profile_photo.jpg',
        mimeType: mimeType,
      );
      final uploadedUrl = (res is Map ? (res['accessUrl'] ?? res['url'] ?? res['data']?['accessUrl'] ?? res['data']?['url']) : null)?.toString();
      if (uploadedUrl != null && uploadedUrl.isNotEmpty && uploadedUrl != 'null') {
        AuthService.instance.updateCurrentUserProfilePhoto(uploadedUrl);
        if (mounted) {
          setState(() => _driverProfile['profilePhotoUrl'] = uploadedUrl);
        }
      }
      if (mounted) {
        Fluttertoast.showToast(
          msg: context.tr('Profile photo updated!'),
          backgroundColor: AppColors.accentGreenDark,
        );
        await _fetchProfile();
      }
    } catch (e) {
      if (mounted) {
        Fluttertoast.showToast(
          msg: 'Failed to upload photo: $e',
          backgroundColor: Colors.redAccent,
        );
      }
    } finally {
      if (mounted) setState(() => _isUploadingPhoto = false);
    }
  }

  Future<void> _fetchProfile() async {
    try {
      await AuthService.instance.ensureAuthenticatedSession(role: 'DRIVER');

      final profileRes = await DriverService.instance.getProfile();
      final tripsRes = await DriverService.instance.getTrips();

      if (mounted) {
        setState(() {
          if (profileRes is Map) {
            _driverProfile = Map<String, dynamic>.from(profileRes);
          }
          final user = AuthService.instance.currentUser;
          final rawPName = _driverProfile['fullName'] ?? _driverProfile['full_name'] ?? user?.fullName;
          _driverProfile['name'] = !isPlaceholderName(rawPName) ? rawPName! : 'Partner';
          _driverProfile['phone'] = _driverProfile['phone'] ?? user?.phone ?? '';

          final veh = _driverProfile['vehicle'] ?? (_driverProfile['vehicles'] is List && (_driverProfile['vehicles'] as List).isNotEmpty ? _driverProfile['vehicles'][0] : null);
          if (veh is Map) {
            final plate = veh['registrationNumber'] ?? veh['vehicleNumber'] ?? '';
            final model = veh['model'] ?? veh['vehicleType'] ?? 'Commercial Fleet';
            _driverProfile['vehicle'] = plate.toString().isNotEmpty ? '$plate · $model' : '$model';
          } else {
            _driverProfile['vehicle'] = 'Verified Commercial Fleet';
          }

          final status = (_driverProfile['verificationStatus'] ?? _driverProfile['verification_status'] ?? '').toString().toUpperCase();
          _driverProfile['is_verified'] = status == 'VERIFIED' || status == 'APPROVED' || _driverProfile['isApproved'] == true;

          final totalTrips = tripsRes.length;
          _driverProfile['total_trips'] = '$totalTrips';
          _driverProfile['rating'] = (_driverProfile['rating'] != null && _driverProfile['rating'] != 0) ? _driverProfile['rating'].toString() : '5.0';
          _driverProfile['acceptance_rate'] = (_driverProfile['acceptanceRate'] != null && _driverProfile['acceptanceRate'] != 0) ? '${_driverProfile['acceptanceRate']}%' : '100%';
        });
      }
    } catch (e) {
      debugPrint('Error loading live driver profile: $e');
    }
  }

  Future<void> _openModal(Widget modal) async {
    await showModalBottomSheet(
      context: context,
      useRootNavigator: true,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: Colors.transparent,
      builder: (_) => modal,
    );
  }

  void _signOut() {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    showModalBottomSheet(
      context: context,
      useRootNavigator: true,
      backgroundColor: Colors.transparent,
      builder: (sheetCtx) => Container(
        decoration: BoxDecoration(
          color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
          borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.xl)),
        ),
        padding: const EdgeInsets.all(AppSpacing.xl),
        child: SafeArea(
          top: false,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: Container(
                  width: 38,
                  height: 4,
                  margin: const EdgeInsets.only(bottom: AppSpacing.md),
                  decoration: BoxDecoration(
                    color: isDark ? AppColors.borderSubtleDark : AppColors.borderSubtleLight,
                    borderRadius: AppRadius.borderPill,
                  ),
                ),
              ),
              Row(
                children: [
                  Container(
                    width: 44,
                    height: 44,
                    decoration: BoxDecoration(
                      color: AppColors.primary.withValues(alpha: 0.12),
                      shape: BoxShape.circle,
                    ),
                    child: const Icon(Icons.logout_rounded, color: AppColors.primary, size: 22),
                  ),
                  const SizedBox(width: AppSpacing.md),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Sign Out',
                          style: AppTypography.h3(
                            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          'Are you sure you want to sign out?',
                          style: AppTypography.caption(
                            color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.lg),
              Text(
                'You will need to log back in to receive new ride requests and access your driver earnings dashboard.',
                style: AppTypography.body(
                  color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                ),
              ),
              const SizedBox(height: AppSpacing.xl),
              SizedBox(
                height: 48,
                child: ElevatedButton(
                  onPressed: () async {
                    Navigator.of(sheetCtx).pop();
                    final authProvider = context.read<AuthProvider>();
                    final onboardingProvider = context.read<OnboardingProvider>();

                    try {
                      AppLogger.info('Driver confirmed sign out', tag: 'AUTH');
                      await authProvider.logout();
                      onboardingProvider.reset();
                      Fluttertoast.showToast(
                        msg: 'Signed out successfully',
                        backgroundColor: AppColors.primaryDark,
                        textColor: Colors.white,
                      );
                    } catch (e) {
                      AppLogger.error('Error signing out: $e', tag: 'AUTH', error: e);
                    }
                    appRouter.go(AppRoutes.signInScreen);
                  },
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AppColors.error,
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(AppRadius.md),
                    ),
                    elevation: 0,
                  ),
                  child: const Text('Sign Out', style: TextStyle(fontWeight: FontWeight.bold)),
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              TextButton(
                onPressed: () => Navigator.of(sheetCtx).pop(),
                child: Text(
                  'Cancel',
                  style: AppTypography.body(
                    color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _confirmDeleteAccount() {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final authProvider = context.read<AuthProvider>();
    final onboardingProvider = context.read<OnboardingProvider>();

    showModalBottomSheet(
      context: context,
      useRootNavigator: true,
      backgroundColor: Colors.transparent,
      builder: (sheetCtx) => Container(
        decoration: BoxDecoration(
          color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
          borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.xl)),
        ),
        padding: const EdgeInsets.all(AppSpacing.xl),
        child: SafeArea(
          top: false,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: Container(
                  width: 38,
                  height: 4,
                  margin: const EdgeInsets.only(bottom: AppSpacing.md),
                  decoration: BoxDecoration(
                    color: isDark ? AppColors.borderSubtleDark : AppColors.borderSubtleLight,
                    borderRadius: AppRadius.borderPill,
                  ),
                ),
              ),
              Row(
                children: [
                  Container(
                    width: 44,
                    height: 44,
                    decoration: BoxDecoration(
                      color: AppColors.error.withValues(alpha: 0.12),
                      shape: BoxShape.circle,
                    ),
                    child: const Icon(Icons.delete_forever_rounded, color: AppColors.error, size: 24),
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Expanded(
                    child: Text(
                      'Delete Account',
                      style: AppTypography.h3(
                        color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.md),
              Text(
                'Are you sure you want to permanently delete your AdhocX driver account?',
                style: AppTypography.body(
                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              Container(
                padding: const EdgeInsets.all(AppSpacing.md),
                decoration: BoxDecoration(
                  color: AppColors.error.withValues(alpha: 0.08),
                  borderRadius: BorderRadius.circular(AppRadius.md),
                  border: Border.all(color: AppColors.error.withValues(alpha: 0.2)),
                ),
                child: Text(
                  'This action is permanent and cannot be undone. All your profile records, uploaded KYC documents, vehicle details, trip history, and credentials will be completely erased from our database.',
                  style: AppTypography.caption(
                    color: isDark ? const Color(0xFFFFA4A4) : const Color(0xFFC92A2A),
                  ),
                ),
              ),
              const SizedBox(height: AppSpacing.xl),
              SizedBox(
                height: 48,
                child: ElevatedButton(
                  onPressed: () async {
                    Navigator.of(sheetCtx).pop();
                    try {
                      AppLogger.warn('Driver confirmed permanent account deletion from DB', tag: 'AUTH');
                      await authProvider.deleteAccount();
                      onboardingProvider.reset();
                      Fluttertoast.showToast(
                        msg: 'Your account has been disabled',
                        backgroundColor: AppColors.error,
                        textColor: Colors.white,
                      );
                      appRouter.go(AppRoutes.signInScreen);
                    } catch (e) {
                      AppLogger.error('Error deleting account: $e', tag: 'AUTH', error: e);
                      Fluttertoast.showToast(
                        msg: 'Failed to delete account: $e',
                        backgroundColor: AppColors.error,
                        textColor: Colors.white,
                      );
                    }
                  },
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AppColors.error,
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(AppRadius.md),
                    ),
                    elevation: 0,
                  ),
                  child: const Text('Delete Forever', style: TextStyle(fontWeight: FontWeight.bold)),
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              TextButton(
                onPressed: () => Navigator.of(sheetCtx).pop(),
                child: Text(
                  'Cancel',
                  style: AppTypography.body(
                    color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _showThemeSelector() {
    final themeProvider = context.read<ThemeProvider>();
    showModalBottomSheet(
      context: context,
      useRootNavigator: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) {
        return _ThemeSelectorSheet(themeProvider: themeProvider);
      },
    );
  }

  void _showLanguageSelector() {
    final languageProvider = context.read<LanguageProvider>();
    showModalBottomSheet(
      context: context,
      useRootNavigator: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) {
        return _LanguageSelectorSheet(languageProvider: languageProvider);
      },
    );
  }

  Future<void> _showJoinFleetDialog() async {
    final controller = TextEditingController();
    String? errorMsg;
    bool submitting = false;

    await showDialog<void>(
      context: context,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setDialogState) {
            return AlertDialog(
              title: const Text('Join a Fleet (Switch Role)'),
              content: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Enter the Fleet Code shared by your Fleet Partner. Switching to a Fleet Driver links your rides to the fleet and hides wallet, payout, and fare pricing screens.',
                    style: TextStyle(fontSize: 13),
                  ),
                  const SizedBox(height: 14),
                  TextField(
                    controller: controller,
                    textCapitalization: TextCapitalization.characters,
                    decoration: InputDecoration(
                      labelText: 'Fleet Code',
                      hintText: 'e.g. FLT-9AB47C',
                      border: const OutlineInputBorder(),
                      errorText: errorMsg,
                    ),
                  ),
                ],
              ),
              actions: [
                TextButton(
                  onPressed: submitting ? null : () => Navigator.of(ctx).pop(),
                  child: const Text('Cancel'),
                ),
                ElevatedButton(
                  onPressed: submitting
                      ? null
                      : () async {
                          final code = controller.text.trim().toUpperCase();
                          if (code.length < 6) {
                            setDialogState(() {
                              errorMsg = 'Please enter a valid Fleet Code.';
                            });
                            return;
                          }
                          setDialogState(() {
                            submitting = true;
                            errorMsg = null;
                          });
                          try {
                            final res = await DriverService.instance
                                .validateAndAssociateFleetCode(code);
                            if (!ctx.mounted) return;
                            Navigator.of(ctx).pop();
                            if (!mounted) return;
                            await _fetchProfile();
                            if (!mounted) return;
                            setState(() {});
                            final fleetName = res['fleetName']?.toString() ?? 'Fleet';
                            Fluttertoast.showToast(
                              msg: 'Switched to Fleet Driver ($fleetName)',
                              backgroundColor: AppColors.accentGreen,
                              textColor: Colors.white,
                            );
                          } catch (e) {
                            setDialogState(() {
                              submitting = false;
                              errorMsg = e
                                  .toString()
                                  .replaceAll('Exception: ', '');
                            });
                          }
                        },
                  child: submitting
                      ? const SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text('Switch to Fleet Driver'),
                ),
              ],
            );
          },
        );
      },
    );
    controller.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final themeProvider = context.watch<ThemeProvider>();
    final languageProvider = context.watch<LanguageProvider>();
    final onboarding = context.watch<OnboardingProvider>();

    // Dynamic profile resolution
    final effectiveProfile = {
      'name': (_driverProfile['name'] != null && _driverProfile['name'].toString().isNotEmpty && !isPlaceholderName(_driverProfile['name'].toString()))
          ? _driverProfile['name'].toString()
          : (!isPlaceholderName(onboarding.fullName)
              ? onboarding.fullName
              : (!isPlaceholderName(AuthService.instance.currentUser?.fullName) ? AuthService.instance.currentUser!.fullName! : 'Partner')),
      'phone': (_driverProfile['phone'] != null && _driverProfile['phone'].toString().isNotEmpty)
          ? _driverProfile['phone'].toString()
          : (onboarding.phoneNumber.isNotEmpty
              ? onboarding.phoneNumber
              : (AuthService.instance.currentUser?.phone?.isNotEmpty == true ? AuthService.instance.currentUser!.phone! : '—')),
      'vehicle': (_driverProfile['vehicle'] != null && _driverProfile['vehicle'].toString().isNotEmpty)
          ? _driverProfile['vehicle'].toString()
          : (onboarding.registrationNumber.isNotEmpty ? '${onboarding.registrationNumber} · ${onboarding.vehicleType}' : 'Verified Commercial Fleet'),
      'is_verified': _driverProfile['is_verified'] ?? true,
      'rating': _driverProfile['rating'] ?? '5.0',
      'total_trips': _driverProfile['total_trips'] ?? '0',
      'acceptance_rate': _driverProfile['acceptance_rate'] ?? '100%',
      'profilePhotoUrl': _driverProfile['profilePhotoUrl'] ??
          _driverProfile['photoUrl'] ??
          AuthService.instance.currentUser?.effectivePhotoUrl ??
          (onboarding.profilePhotoUrl?.isNotEmpty == true ? onboarding.profilePhotoUrl : null),
    };

    return Scaffold(
      backgroundColor: isDark ? AppColors.bgDark : AppColors.bgLight,
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: ListView(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.lg,
                AppSpacing.lg,
                AppSpacing.lg,
                AppSpacing.xl,
              ),
              children: [
                Row(
                  children: [
                    IconButton(
                      tooltip: context.tr('Back'),
                      onPressed: () {
                        if (context.canPop()) {
                          context.pop();
                        } else {
                          context.go(AppRoutes.homeScreen);
                        }
                      },
                      icon: Icon(
                        Icons.arrow_back_rounded,
                        color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                      ),
                    ),
                    const SizedBox(width: AppSpacing.xs),
                    Text(
                      context.tr('Profile'),
                      style: AppTypography.h2(
                        color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.md),
                // ── Hero Profile Card ──────────────────────────────────
                ProfileDriverCardWidget(
                  profile: effectiveProfile,
                  isUploadingPhoto: _isUploadingPhoto,
                  onAvatarTap: _pickAndUploadPhoto,
                  onTap: () async {
                    await context.push(AppRoutes.personalInfoScreen);
                    if (mounted) _fetchProfile();
                  },
                ),
                const SizedBox(height: AppSpacing.xl),

                // ── Section 1: Vehicle & Fleet ────────────────────────
                _buildSectionTitle('VEHICLE & FLEET', isDark),
                const SizedBox(height: AppSpacing.xs),
                Builder(
                  builder: (context) {
                    final currentUser = AuthService.instance.currentUser;
                    final isFleetDriver = currentUser?.isFleetDriver == true ||
                        _driverProfile['isFleetDriver'] == true ||
                        (_driverProfile['fleetId']?.toString().trim().isNotEmpty == true);
                    final fleetName =
                        (_driverProfile['fleetName'] ?? currentUser?.fleetName ?? '').toString().trim();
                    final activeShift = _driverProfile['activeShift'] is Map
                        ? Map<String, dynamic>.from(_driverProfile['activeShift'] as Map)
                        : null;
                    final upcomingList = _driverProfile['upcomingShifts'];
                    final nextShift = (upcomingList is List && upcomingList.isNotEmpty && upcomingList.first is Map)
                        ? Map<String, dynamic>.from(upcomingList.first as Map)
                        : null;
                    final shownShift = activeShift ?? nextShift;

                    String formatShiftSummary(Map<String, dynamic>? shift) {
                      if (shift == null) return 'No shift assigned yet';
                      final start = DateTime.tryParse((shift['shiftStart'] ?? '').toString())?.toLocal();
                      final end = DateTime.tryParse((shift['shiftEnd'] ?? '').toString())?.toLocal();
                      final title = shift['title']?.toString() ?? 'Shift';
                      if (start == null || end == null) return title;
                      String fmt(DateTime d) {
                        final h = d.hour % 12 == 0 ? 12 : d.hour % 12;
                        final m = d.minute.toString().padLeft(2, '0');
                        final ap = d.hour >= 12 ? 'PM' : 'AM';
                        return '$h:$m $ap';
                      }
                      final plate = (shift['vehicle'] is Map ? shift['vehicle']['registrationNumber'] : null)?.toString();
                      return '$title (${fmt(start)} – ${fmt(end)})${plate != null ? ' · $plate' : ''}';
                    }

                    return _buildCardGroup(
                      isDark: isDark,
                      children: [
                        if (isFleetDriver) ...[
                          ProfileMenuItemWidget(
                            icon: Icons.business_outlined,
                            iconColor: AppColors.primary,
                            label: fleetName.isNotEmpty ? fleetName : 'Linked Fleet Partner',
                            subtitle: formatShiftSummary(shownShift),
                            onTap: () {
                              _fetchProfile();
                            },
                          ),
                          _divider(isDark),
                        ],
                        ProfileMenuItemWidget(
                          icon: Icons.directions_car_outlined,
                          iconColor: AppColors.info,
                          label: context.tr(isFleetDriver ? 'Assigned Shift Vehicle' : 'Vehicle Details'),
                          subtitle: isFleetDriver
                              ? ((shownShift?['vehicle'] is Map)
                                  ? '${shownShift!['vehicle']['registrationNumber']} · ${shownShift['vehicle']['vehicleType'] ?? ''}'
                                  : 'Assigned by your fleet manager per shift')
                              : context.tr('Car model, plate & specifications'),
                          onTap: () async {
                            if (isFleetDriver) return;
                            await context.push(AppRoutes.myVehicleScreen);
                            if (mounted) _fetchProfile();
                          },
                        ),
                      ],
                    );
                  },
                ),
                const SizedBox(height: AppSpacing.xl),

                // ── Section 2: Operations / Earnings & Rates ─────────
                Builder(
                  builder: (context) {
                    final currentUser = AuthService.instance.currentUser;
                    final isFleetDriver = currentUser?.isFleetDriver == true ||
                        _driverProfile['isFleetDriver'] == true ||
                        (_driverProfile['fleetId']?.toString().trim().isNotEmpty == true);
                    final canViewDriverPricing =
                        (currentUser?.canViewDriverPricing ?? true) && !isFleetDriver;

                    return Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        _buildSectionTitle(
                          isFleetDriver ? 'FLEET & TRIPS' : 'EARNINGS & RATES',
                          isDark,
                        ),
                        const SizedBox(height: AppSpacing.xs),
                        _buildCardGroup(
                          isDark: isDark,
                          children: [
                            if (!isFleetDriver) ...[
                              ProfileMenuItemWidget(
                                icon: Icons.account_balance_wallet_outlined,
                                iconColor: AppColors.accentGreen,
                                label: context.tr('Earnings'),
                                subtitle: context.tr('Wallet balance, transactions & withdrawals'),
                                onTap: () => context.push(AppRoutes.walletScreen),
                              ),
                              _divider(isDark),
                              ProfileMenuItemWidget(
                                icon: Icons.card_giftcard_rounded,
                                iconColor: AppColors.primary,
                                label: context.tr('Refer & Earn ₹500'),
                                subtitle: context.tr('Invite drivers & unlock milestone cash rewards'),
                                onTap: () => context.push(AppRoutes.referralScreen),
                              ),
                              _divider(isDark),
                            ] else ...[
                              ProfileMenuItemWidget(
                                icon: Icons.flag_outlined,
                                iconColor: AppColors.accentGreen,
                                label: context.tr('Fleet Goals & Incentives'),
                                subtitle: context.tr('Track trip targets & active fleet milestones'),
                                onTap: () => context.push(AppRoutes.fleetIncentivesScreen),
                              ),
                              _divider(isDark),
                            ],
                            ProfileMenuItemWidget(
                              icon: Icons.history_rounded,
                              iconColor: AppColors.info,
                              label: context.tr('Completed Trips'),
                              subtitle: context.tr('Review your completed rides'),
                              onTap: () => context.push(AppRoutes.tripsScreen),
                            ),
                            if (canViewDriverPricing) ...[
                              _divider(isDark),
                              ProfileMenuItemWidget(
                                icon: Icons.receipt_long_outlined,
                                iconColor: AppColors.primary,
                                label: context.tr('Driver Rate Card'),
                                subtitle: context.tr('Standard base fare & distance rates'),
                                onTap: () => _openModal(const RateCardModal()),
                              ),
                            ],
                          ],
                        ),
                      ],
                    );
                  },
                ),
                const SizedBox(height: AppSpacing.xl),

                // ── Section 3: Preferences & System ───────────────────
                _buildSectionTitle('PREFERENCES & SYSTEM', isDark),
                const SizedBox(height: AppSpacing.xs),
                _buildCardGroup(
                  isDark: isDark,
                  children: [
                    ProfileMenuItemWidget(
                      icon: Icons.language_rounded,
                      iconColor: AppColors.info,
                      label: context.tr('App Language'),
                      subtitle: context.tr('Select your preferred dialect'),
                      trailing: _buildPill(
                        text: languageProvider.currentLanguageLabel,
                        color: AppColors.primary,
                        isDark: isDark,
                      ),
                      onTap: _showLanguageSelector,
                    ),
                    _divider(isDark),
                    ProfileMenuItemWidget(
                      icon: _themeIcon(themeProvider.themeMode),
                      iconColor: AppColors.success,
                      label: context.tr('App Theme'),
                      subtitle: context.tr('Light, dark, or system default'),
                      trailing: _buildPill(
                        text: themeProvider.themeModeLabel,
                        color: AppColors.accentGreen,
                        isDark: isDark,
                      ),
                      onTap: _showThemeSelector,
                    ),
                    if (AuthService.instance.currentUser?.isDriver == true &&
                        AuthService.instance.currentUser?.isFleetDriver != true &&
                        _driverProfile['isFleetDriver'] != true &&
                        (_driverProfile['fleetId']?.toString().trim().isEmpty ?? true)) ...[
                      _divider(isDark),
                      ProfileMenuItemWidget(
                        icon: Icons.domain_add_rounded,
                        iconColor: AppColors.primary,
                        label: context.tr('Join a Fleet (Switch Role)'),
                        subtitle: context.tr('Enter Fleet Code to convert to Fleet Driver'),
                        onTap: _showJoinFleetDialog,
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: AppSpacing.xl),

                // ── Section 4: Support & Security ─────────────────────
                _buildSectionTitle('SUPPORT & SECURITY', isDark),
                const SizedBox(height: AppSpacing.xs),
                _buildCardGroup(
                  isDark: isDark,
                  children: [
                    ProfileMenuItemWidget(
                      icon: Icons.headset_mic_outlined,
                      iconColor: AppColors.primaryLight,
                      label: context.tr('Help & 24/7 Support'),
                      subtitle: context.tr('Driver helpline & incident support'),
                      onTap: () => context.push(AppRoutes.helpSupportScreen),
                    ),
                    _divider(isDark),
                    ProfileMenuItemWidget(
                      icon: Icons.delete_forever_outlined,
                      iconColor: AppColors.error,
                      label: context.tr('Delete Account'),
                      subtitle: context.tr('Permanently remove account & all data'),
                      onTap: _confirmDeleteAccount,
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.xl),

                // ── Section 5: Legal & Policies ─────────────────────────
                _buildSectionTitle('LEGAL & POLICIES', isDark),
                const SizedBox(height: AppSpacing.xs),
                _buildCardGroup(
                  isDark: isDark,
                  children: [
                    ProfileMenuItemWidget(
                      icon: Icons.gavel_rounded,
                      iconColor: AppColors.warning,
                      label: context.tr('Terms & Conditions'),
                      subtitle: context.tr('Driver partner agreements & operating terms'),
                      onTap: () {
                        showModalBottomSheet(
                          context: context,
                          useRootNavigator: true,
                          isScrollControlled: true,
                          backgroundColor: Colors.transparent,
                          builder: (_) => const SingleChildScrollView(child: TermsModal()),
                        );
                      },
                    ),
                    _divider(isDark),
                    ProfileMenuItemWidget(
                      icon: Icons.privacy_tip_outlined,
                      iconColor: AppColors.primary,
                      label: context.tr('Privacy Policy'),
                      subtitle: context.tr('Data protection & location privacy policies'),
                      onTap: () {
                        showModalBottomSheet(
                          context: context,
                          useRootNavigator: true,
                          isScrollControlled: true,
                          backgroundColor: Colors.transparent,
                          builder: (_) => const SingleChildScrollView(child: PrivacyModal()),
                        );
                      },
                    ),
                    _divider(isDark),
                    ProfileMenuItemWidget(
                      icon: Icons.info_outline_rounded,
                      iconColor: AppColors.info,
                      label: context.tr('About Us'),
                      subtitle: context.tr('Company information & operating entity'),
                      onTap: () {
                        showModalBottomSheet(
                          context: context,
                          useRootNavigator: true,
                          isScrollControlled: true,
                          backgroundColor: Colors.transparent,
                          builder: (_) => const SingleChildScrollView(child: AboutModal()),
                        );
                      },
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.xxl),

                // ── Sign Out Button ────────────────────────────────────
                _buildSignOutButton(isDark),

                const SizedBox(height: AppSpacing.xl),

                // ── App Version Footer ─────────────────────────────────
                Center(
                  child: Column(
                    children: [
                      Text(
                        'AdhocX Driver • Enterprise Edition',
                        style: AppTypography.caption(
                          color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      const SizedBox(height: 2),
                      AppVersionLabel(
                        style: AppTypography.micro(
                          color: isDark ? AppColors.textMutedDark.withValues(alpha: 0.7) : AppColors.textMutedLight.withValues(alpha: 0.7),
                        ),
                      ),
                      const SizedBox(height: 8),
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 24),
                        child: Text(
                          kAdhocxOperatorStatement,
                          textAlign: TextAlign.center,
                          style: AppTypography.micro(
                            color: isDark ? AppColors.textMutedDark.withValues(alpha: 0.85) : AppColors.textMutedLight.withValues(alpha: 0.85),
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      const SizedBox(height: 16),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildSectionTitle(String title, bool isDark) {
    return Padding(
      padding: const EdgeInsets.only(left: 4, bottom: 4),
      child: Text(
        context.tr(title),
        style: AppTypography.micro(
          color: isDark ? AppColors.textMutedDark : AppColors.textSecondaryLight,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }

  Widget _buildCardGroup({
    required bool isDark,
    required List<Widget> children,
  }) {
    return Container(
      decoration: BoxDecoration(
        color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
        borderRadius: BorderRadius.circular(AppRadius.lg),
        border: Border.all(
          color: isDark ? AppColors.borderDark : AppColors.borderLight,
          width: 1,
        ),
        boxShadow: [
          BoxShadow(
            color: isDark ? Colors.black.withValues(alpha: 0.15) : AppColors.textSecondaryLight.withValues(alpha: 0.05),
            blurRadius: 10,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(AppRadius.lg),
        child: Column(
          children: children,
        ),
      ),
    );
  }

  Widget _buildPill({
    required String text,
    required Color color,
    required bool isDark,
  }) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: color.withValues(alpha: isDark ? 0.2 : 0.12),
        borderRadius: BorderRadius.circular(AppRadius.full),
        border: Border.all(
          color: color.withValues(alpha: isDark ? 0.35 : 0.25),
        ),
      ),
      child: Text(
        text,
        style: AppTypography.micro(
          color: color,
          fontWeight: FontWeight.bold,
        ),
      ),
    );
  }

  IconData _themeIcon(ThemeMode mode) {
    switch (mode) {
      case ThemeMode.light:
        return Icons.light_mode_rounded;
      case ThemeMode.dark:
        return Icons.dark_mode_rounded;
      case ThemeMode.system:
        return Icons.brightness_auto_rounded;
    }
  }

  Widget _buildSignOutButton(bool isDark) {
    return SizedBox(
      width: double.infinity,
      height: 52,
      child: OutlinedButton.icon(
        onPressed: _signOut,
        icon: const Icon(Icons.logout_rounded, size: 18),
        label: Text(context.tr('Sign Out')),
        style: OutlinedButton.styleFrom(
          backgroundColor: isDark ? AppColors.errorContainer.withValues(alpha: 0.15) : AppColors.errorContainer.withValues(alpha: 0.4),
          foregroundColor: isDark ? AppColors.error : AppColors.error,
          side: BorderSide(
            color: isDark ? AppColors.error.withValues(alpha: 0.4) : AppColors.error.withValues(alpha: 0.3),
            width: 1,
          ),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(AppRadius.lg),
          ),
          textStyle: AppTypography.body(fontWeight: FontWeight.bold),
        ),
      ),
    );
  }

  Widget _divider(bool isDark) => Divider(
        color: isDark ? AppColors.borderDark : AppColors.borderLight,
        height: 1,
        indent: AppSpacing.lg + 38 + AppSpacing.md,
        endIndent: AppSpacing.lg,
      );
}

// ─────────────────────────────────────────────────────────────────────────────
// Theme Selector Bottom Sheet
// ─────────────────────────────────────────────────────────────────────────────
class _ThemeSelectorSheet extends StatefulWidget {
  final ThemeProvider themeProvider;
  const _ThemeSelectorSheet({required this.themeProvider});

  @override
  State<_ThemeSelectorSheet> createState() => _ThemeSelectorSheetState();
}

class _ThemeSelectorSheetState extends State<_ThemeSelectorSheet> {
  late ThemeMode _selected;

  @override
  void initState() {
    super.initState();
    _selected = widget.themeProvider.themeMode;
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    final options = [
      const _ThemeOption(
        mode: ThemeMode.system,
        icon: Icons.brightness_auto_rounded,
        label: 'System Default',
        subtitle: 'Syncs automatically with your device settings',
      ),
      const _ThemeOption(
        mode: ThemeMode.light,
        icon: Icons.light_mode_rounded,
        label: 'Light Mode',
        subtitle: 'Crisp white & clean enterprise theme',
      ),
      const _ThemeOption(
        mode: ThemeMode.dark,
        icon: Icons.dark_mode_rounded,
        label: 'Dark Mode',
        subtitle: 'Sleek operational night-friendly theme',
      ),
    ];

    return Container(
      decoration: BoxDecoration(
        color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.xl)),
        border: Border(
          top: BorderSide(
            color: isDark ? AppColors.borderDark : AppColors.borderLight,
            width: 1,
          ),
        ),
      ),
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.xl,
        AppSpacing.md,
        AppSpacing.xl,
        AppSpacing.xxl,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Center(
            child: Container(
              width: 44,
              height: 5,
              decoration: BoxDecoration(
                color: isDark ? AppColors.borderDark : AppColors.borderSubtleLight,
                borderRadius: BorderRadius.circular(AppRadius.full),
              ),
            ),
          ),
          const SizedBox(height: AppSpacing.lg),
          Text(
            'Choose Appearance',
            style: AppTypography.h2(
              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
              fontWeight: FontWeight.bold,
            ),
          ),
          const SizedBox(height: 2),
          Text(
            'Select your preferred visual style',
            style: AppTypography.caption(
              color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
            ),
          ),
          const SizedBox(height: AppSpacing.lg),
          ...options.map((opt) {
            final isSelected = _selected == opt.mode;
            return GestureDetector(
              onTap: () async {
                setState(() => _selected = opt.mode);
                await widget.themeProvider.setThemeMode(opt.mode);
                if (context.mounted) Navigator.of(context).pop();
              },
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 180),
                margin: const EdgeInsets.only(bottom: AppSpacing.sm),
                padding: const EdgeInsets.symmetric(
                  horizontal: AppSpacing.lg,
                  vertical: AppSpacing.md,
                ),
                decoration: BoxDecoration(
                  color: isSelected ? AppColors.primary.withValues(alpha: isDark ? 0.18 : 0.08) : (isDark ? AppColors.surfaceElevatedDark : AppColors.surfaceElevatedLight),
                  borderRadius: BorderRadius.circular(AppRadius.md),
                  border: Border.all(
                    color: isSelected ? AppColors.primary : (isDark ? AppColors.borderDark : AppColors.borderLight),
                    width: isSelected ? 1.5 : 1,
                  ),
                ),
                child: Row(
                  children: [
                    Container(
                      width: 42,
                      height: 42,
                      decoration: BoxDecoration(
                        color: isSelected ? AppColors.primary.withValues(alpha: isDark ? 0.3 : 0.15) : (isDark ? AppColors.borderDark : AppColors.borderLight),
                        borderRadius: BorderRadius.circular(AppRadius.md),
                      ),
                      child: Icon(
                        opt.icon,
                        color: isSelected ? AppColors.primary : (isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight),
                        size: 20,
                      ),
                    ),
                    const SizedBox(width: AppSpacing.md),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            opt.label,
                            style: AppTypography.body(
                              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                              fontWeight: isSelected ? FontWeight.bold : FontWeight.w600,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            opt.subtitle,
                            style: AppTypography.caption(
                              color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                            ),
                          ),
                        ],
                      ),
                    ),
                    if (isSelected)
                      Icon(
                        Icons.check_circle_rounded,
                        color: AppColors.primary,
                        size: 22,
                      ),
                  ],
                ),
              ),
            );
          }),
        ],
      ),
    );
  }
}

class _ThemeOption {
  final ThemeMode mode;
  final IconData icon;
  final String label;
  final String subtitle;
  const _ThemeOption({
    required this.mode,
    required this.icon,
    required this.label,
    required this.subtitle,
  });
}

class _LanguageSelectorSheet extends StatelessWidget {
  final LanguageProvider languageProvider;

  const _LanguageSelectorSheet({required this.languageProvider});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final currentCode = languageProvider.currentLocale.languageCode;

    return Container(
      decoration: BoxDecoration(
        color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.xl)),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.25),
            blurRadius: 20,
            offset: const Offset(0, -4),
          ),
        ],
      ),
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.lg, vertical: AppSpacing.md),
      child: SafeArea(
        top: false,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                margin: const EdgeInsets.only(bottom: AppSpacing.md),
                decoration: BoxDecoration(
                  color: isDark ? AppColors.borderDark : AppColors.borderLight,
                  borderRadius: BorderRadius.circular(AppRadius.pill),
                ),
              ),
            ),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Row(
                  children: [
                    Icon(
                      Icons.translate_rounded,
                      color: isDark ? AppColors.primaryLight : AppColors.primary,
                      size: 20,
                    ),
                    const SizedBox(width: 8),
                    Text(
                      context.tr('Select Language'),
                      style: AppTypography.h3(
                        color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ],
                ),
                IconButton(
                  onPressed: () => Navigator.of(context).pop(),
                  icon: Icon(
                    Icons.close_rounded,
                    color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                    size: 20,
                  ),
                ),
              ],
            ),
            const SizedBox(height: AppSpacing.sm),
            ...AppLanguageService.supportedLanguages.map((lang) {
              final isSelected = currentCode == lang.code;
              return Container(
                margin: const EdgeInsets.only(bottom: AppSpacing.sm),
                decoration: BoxDecoration(
                  color: isSelected ? AppColors.primary.withValues(alpha: isDark ? 0.2 : 0.1) : (isDark ? AppColors.surfaceElevatedDark : AppColors.surfaceLight),
                  borderRadius: BorderRadius.circular(AppRadius.md),
                  border: Border.all(
                    color: isSelected ? AppColors.primary : (isDark ? AppColors.borderDark : AppColors.borderLight),
                    width: isSelected ? 1.5 : 1,
                  ),
                ),
                child: ListTile(
                  contentPadding: const EdgeInsets.symmetric(horizontal: AppSpacing.md, vertical: 2),
                  leading: CircleAvatar(
                    backgroundColor: isSelected ? AppColors.primary : (isDark ? AppColors.surfaceDark : AppColors.surfaceElevatedLight),
                    radius: 18,
                    child: Text(
                      lang.code.toUpperCase(),
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.bold,
                        color: isSelected ? Colors.white : (isDark ? Colors.white70 : Colors.black87),
                      ),
                    ),
                  ),
                  title: Text(
                    lang.nativeName,
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: isSelected ? FontWeight.bold : FontWeight.w600,
                      color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                    ),
                  ),
                  subtitle: Text(
                    lang.englishName,
                    style: TextStyle(
                      fontSize: 12,
                      color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                    ),
                  ),
                  trailing: isSelected ? const Icon(Icons.check_circle_rounded, color: AppColors.primary, size: 22) : null,
                  onTap: () {
                    languageProvider.setLanguage(lang.code);
                    Navigator.of(context).pop();
                  },
                ),
              );
            }),
            const SizedBox(height: AppSpacing.sm),
          ],
        ),
      ),
    );
  }
}
