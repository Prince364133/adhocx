import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../../routes/app_routes.dart';
import '../account/logout_confirm_screen.dart';
import '../../../shared/components/navigation/employee_bottom_nav_bar.dart';
import '../../../state/employee_auth_provider.dart';
import '../../../state/employee_data_provider.dart';
import '../../../state/employee_feature_provider.dart';
import '../../../theme/app_colors.dart';
import '../../../theme/app_radius.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../../../theme/employee_palette.dart';
import '../../../theme/theme_provider.dart';

String formatProfileAddress(String address) {
  final original = address.trim();
  if (original.isEmpty) return '';

  final existingLines = original
      .split(RegExp(r'[\r\n]+'))
      .map((line) => line.trim())
      .where((line) => line.isNotEmpty)
      .toList();
  if (existingLines.length > 1) return existingLines.join('\n');

  final parts = original
      .split(',')
      .map((part) => part.trim())
      .where((part) => part.isNotEmpty)
      .toList();
  if (parts.length < 3) return original;

  final hasPincode = RegExp(r'^\d{5,6}(?:-\d{4})?$').hasMatch(parts.last);
  final detailsEnd = hasPincode ? parts.length - 1 : parts.length;
  return [
    parts.take(2).join(', '),
    parts.skip(2).take(detailsEnd - 2).join(', '),
    if (hasPincode) parts.last,
  ].where((line) => line.isNotEmpty).join('\n');
}

class ProfileOverviewScreen extends StatefulWidget {
  const ProfileOverviewScreen({super.key});

  @override
  State<ProfileOverviewScreen> createState() => _ProfileOverviewScreenState();
}

class _ProfileOverviewScreenState extends State<ProfileOverviewScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadProfile());
  }

  Future<void> _loadProfile({bool force = false}) async {
    final data = context.read<EmployeeDataProvider?>();
    if (data == null) return;
    await Future.wait([
      data.loadProfile(force: force),
      data.loadEmergencyContacts(force: force),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final palette = EmployeePalette.of(context);
    final data = context.watch<EmployeeDataProvider?>();
    final auth = context.watch<EmployeeAuthProvider?>();
    final features = context.watch<EmployeeFeatureProvider?>();
    final profile = data?.profile;
    final user = auth?.currentUser;
    final fullName = profile?['fullName']?.toString() ?? user?.fullName ?? '';
    final organization = profile?['tenant'] is Map
        ? (profile!['tenant'] as Map)['name']?.toString() ?? ''
        : user?.organization ?? '';
    final employeeId =
        profile?['employeeCode']?.toString() ?? user?.employeeId ?? '';
    final email = profile?['email']?.toString() ?? user?.email ?? '';
    final phone = profile?['phoneNumber']?.toString() ?? user?.phone ?? '';
    final office = profile?['office'] is Map
        ? ((profile!['office'] as Map)['name']?.toString() ??
            (profile['office'] as Map)['addressText']?.toString() ??
            '')
        : user?.office ?? '';
    final pickupAddress = profile?['defaultPickupLocation'] is Map
        ? (profile!['defaultPickupLocation'] as Map)['addressText']?.toString()
        : null;
    final registeredAddress = features?.registeredAddress.fullAddress.trim();
    final rawAddress = registeredAddress?.isNotEmpty == true
        ? registeredAddress!
        : pickupAddress?.trim() ?? '';
    final address = formatProfileAddress(rawAddress);
    final initials = fullName
        .trim()
        .split(RegExp(r'\s+'))
        .where((part) => part.isNotEmpty)
        .take(2)
        .map((part) => String.fromCharCode(part.runes.first).toUpperCase())
        .join();
    final emergencyCount = data?.emergencyContacts.length ?? 0;
    return Scaffold(
      backgroundColor:
          palette.isDark ? AppColors.bgDark : AppColors.employeeBackground,
      body: SafeArea(
        bottom: false,
        child: RefreshIndicator(
          onRefresh: () => _loadProfile(force: true),
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.only(top: AppSpacing.md),
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(
                  AppSpacing.pageHorizontal,
                  0,
                  AppSpacing.pageHorizontal,
                  AppSpacing.xxl,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    _EmployeeIdentityCard(
                      name: fullName,
                      organization: organization,
                      employeeId: employeeId,
                      initials: initials,
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    const _ProfileSectionTitle(title: 'Safety'),
                    const SizedBox(height: AppSpacing.sm),
                    _ProfileActionCard(
                      children: [
                        _ProfileActionRow(
                          icon: Icons.shield_outlined,
                          title: 'Emergency contacts',
                          subtitle: '$emergencyCount contacts added',
                          onTap: () =>
                              context.push(AppRoutes.manageEmergencyContacts),
                          showDivider: false,
                        ),
                      ],
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    const _ProfileSectionTitle(title: 'Personal details'),
                    const SizedBox(height: AppSpacing.sm),
                    _ProfileDetailsCard(
                      email: email,
                      phone: phone,
                      office: office,
                      address: address,
                      onRequestAddressChange: () =>
                          context.push(AppRoutes.addressRequestStatus),
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    const _ProfileSectionTitle(title: 'Account & support'),
                    const SizedBox(height: AppSpacing.sm),
                    _ProfileActionCard(
                      children: [
                        _ProfileActionRow(
                          icon: Icons.history_rounded,
                          title: 'Trip History',
                          onTap: () =>
                              context.push(AppRoutes.tripHistoryOverview),
                        ),
                        _ProfileActionRow(
                          icon: Icons.headset_mic_outlined,
                          title: 'Help & Support',
                          onTap: () =>
                              context.push(AppRoutes.myRequestsTickets),
                          showDivider: false,
                        ),
                      ],
                    ),
                    const SizedBox(height: AppSpacing.xl),
                    Center(
                      child: TextButton(
                        onPressed: () =>
                            showEmployeeLogoutConfirmation(context),
                        child: Text(
                          'Sign out',
                          style: AppTypography.bodyMedium(
                            color: AppColors.error,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
      bottomNavigationBar: const EmployeeBottomNavBar(currentIndex: 1),
    );
  }
}

class _EmployeeIdentityCard extends StatelessWidget {
  const _EmployeeIdentityCard({
    required this.name,
    required this.organization,
    required this.employeeId,
    required this.initials,
  });

  final String name;
  final String organization;
  final String employeeId;
  final String initials;

  @override
  Widget build(BuildContext context) {
    final palette = EmployeePalette.of(context);
    final themeProvider = context.watch<ThemeProvider?>();
    final isDark = themeProvider?.themeMode == ThemeMode.dark ||
        (themeProvider?.themeMode != ThemeMode.light &&
            Theme.of(context).brightness == Brightness.dark);

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: AppColors.employeeHeader,
        borderRadius: AppRadius.borderXxl,
      ),
      child: Row(
        children: [
          CircleAvatar(
            radius: 25,
            backgroundColor: palette.brandContainer,
            child: Text(
              initials.isEmpty ? ' ' : initials,
              style: AppTypography.bodyMedium(
                color: palette.accent,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AppTypography.h4(
                    color: Colors.white,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                if (organization.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(
                    organization,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: AppTypography.caption(color: Colors.white70),
                  ),
                ],
                if (employeeId.isNotEmpty) ...[
                  const SizedBox(height: AppSpacing.xs),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: AppSpacing.sm,
                      vertical: 3,
                    ),
                    decoration: BoxDecoration(
                      color: palette.brandContainer,
                      borderRadius: AppRadius.borderPill,
                    ),
                    child: Text(
                      'Emp ID: $employeeId',
                      style: AppTypography.micro(
                        color: palette.accent,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(width: AppSpacing.xs),
          SizedBox(
            width: 38,
            height: 38,
            child: IconButton(
              tooltip: isDark ? 'Switch to light mode' : 'Switch to dark mode',
              onPressed: () => themeProvider?.setThemeMode(
                isDark ? ThemeMode.light : ThemeMode.dark,
              ),
              style: IconButton.styleFrom(
                backgroundColor: palette.brandContainer,
                foregroundColor: palette.accent,
                fixedSize: const Size(38, 38),
                padding: EdgeInsets.zero,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(AppRadius.md),
                ),
              ),
              icon: Icon(
                isDark ? Icons.light_mode_rounded : Icons.dark_mode_rounded,
                size: 19,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _ProfileSectionTitle extends StatelessWidget {
  const _ProfileSectionTitle({required this.title});

  final String title;

  @override
  Widget build(BuildContext context) => Text(
        title,
        style: AppTypography.bodyMedium(
          color: EmployeePalette.of(context).textPrimary,
          fontWeight: FontWeight.w700,
        ),
      );
}

class _ProfileDetailsCard extends StatelessWidget {
  const _ProfileDetailsCard({
    required this.email,
    required this.phone,
    required this.office,
    required this.address,
    required this.onRequestAddressChange,
  });

  final String email;
  final String phone;
  final String office;
  final String address;
  final VoidCallback onRequestAddressChange;

  @override
  Widget build(BuildContext context) {
    final palette = EmployeePalette.of(context);
    final details = [
      if (email.isNotEmpty) ('Email', email),
      if (phone.isNotEmpty) ('Phone number', phone),
      if (office.isNotEmpty) ('Work location', office),
    ];
    return Container(
      decoration: BoxDecoration(
        color: palette.surface,
        borderRadius: AppRadius.borderXxl,
        border: Border.all(color: palette.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (var index = 0; index < details.length; index++) ...[
            _ProfileInfoRow(label: details[index].$1, value: details[index].$2),
            if (index < details.length - 1)
              Divider(height: 1, color: palette.border),
          ],
          if (address.isNotEmpty) ...[
            if (details.isNotEmpty) Divider(height: 1, color: palette.border),
            _ProfileInfoRow(label: 'Registered address', value: address),
          ],
          if (address.isNotEmpty)
            Padding(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.md,
                0,
                AppSpacing.md,
                AppSpacing.sm,
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      'Needs Manager Approval',
                      style:
                          AppTypography.caption(color: palette.textSecondary),
                    ),
                  ),
                  Semantics(
                    link: true,
                    button: false,
                    label: 'Request change',
                    onTap: onRequestAddressChange,
                    child: GestureDetector(
                      onTap: onRequestAddressChange,
                      behavior: HitTestBehavior.opaque,
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: AppSpacing.xs,
                          vertical: AppSpacing.sm,
                        ),
                        child: ExcludeSemantics(
                          child: Text(
                            'Request change',
                            style: AppTypography.button(
                              color: palette.accent,
                            ).copyWith(
                              decoration: TextDecoration.underline,
                              decorationColor: palette.accent,
                            ),
                          ),
                        ),
                      ),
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

class _ProfileInfoRow extends StatelessWidget {
  const _ProfileInfoRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.all(AppSpacing.md),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              label,
              style: AppTypography.caption(
                color: EmployeePalette.of(context).textSecondary,
              ),
            ),
            const SizedBox(height: AppSpacing.xs),
            Text(
              value,
              style: AppTypography.small(
                color: EmployeePalette.of(context).textPrimary,
              ),
            ),
          ],
        ),
      );
}

class _ProfileActionCard extends StatelessWidget {
  const _ProfileActionCard({required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final palette = EmployeePalette.of(context);
    return Container(
      decoration: BoxDecoration(
        color: EmployeePalette.of(context).surface,
        borderRadius: AppRadius.borderXxl,
        border: Border.all(color: palette.border),
      ),
      child: Column(children: children),
    );
  }
}

class _ProfileActionRow extends StatelessWidget {
  const _ProfileActionRow({
    required this.icon,
    required this.title,
    this.subtitle,
    required this.onTap,
    this.showDivider = true,
  });

  final IconData icon;
  final String title;
  final String? subtitle;
  final VoidCallback onTap;
  final bool showDivider;

  @override
  Widget build(BuildContext context) {
    final palette = EmployeePalette.of(context);
    return Column(
      children: [
        Material(
          color: Colors.transparent,
          child: ListTile(
            leading: Icon(icon, color: palette.accent),
            title: Text(
              title,
              style: AppTypography.small(color: palette.textPrimary),
            ),
            subtitle: subtitle == null
                ? null
                : Text(
                    subtitle!,
                    style: AppTypography.caption(color: palette.textSecondary),
                  ),
            trailing: Icon(
              Icons.chevron_right_rounded,
              color: palette.textMuted,
            ),
            onTap: onTap,
            dense: true,
            contentPadding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.md,
            ),
          ),
        ),
        if (showDivider) Divider(height: 1, color: palette.border),
      ],
    );
  }
}
