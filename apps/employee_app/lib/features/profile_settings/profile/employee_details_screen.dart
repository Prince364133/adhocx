import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/shared/components/trip/trip_widgets.dart';
import 'package:adhocx_employee/state/employee_auth_provider.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/state/employee_feature_provider.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

class EmployeeDetailsScreen extends StatefulWidget {
  const EmployeeDetailsScreen({super.key});

  @override
  State<EmployeeDetailsScreen> createState() => _EmployeeDetailsScreenState();
}

class _EmployeeDetailsScreenState extends State<EmployeeDetailsScreen> {
  bool _initialized = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadProfile());
  }

  Future<void> _loadProfile({bool force = false}) async {
    final data = context.read<EmployeeDataProvider?>();
    await Future.wait<void>([
      if (data != null) data.loadProfile(force: force),
      if (data != null) data.loadAddressRequests(force: force),
    ]);
    if (mounted) setState(() => _initialized = true);
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final features = context.watch<EmployeeFeatureProvider?>();
    final data = context.watch<EmployeeDataProvider?>();
    final auth = context.watch<EmployeeAuthProvider?>();

    if (!_initialized && (data?.loadingProfile ?? false)) {
      return const EmployeeLoadingScaffold(
        skeletonLayout: SkeletonLayout.profile,
      );
    }

    final profile = data?.profile;
    final user = auth?.currentUser;
    final fullName = profile?['fullName']?.toString() ?? user?.fullName ?? '';
    final employeeId =
        profile?['employeeCode']?.toString() ?? user?.employeeId ?? '';
    final orgName = (profile?['tenant'] is Map
            ? (profile!['tenant'] as Map)['name']?.toString()
            : null) ??
        user?.organization ??
        '';
    final officeName = profile?['office'] is Map
        ? (profile!['office'] as Map)['name']?.toString()
        : user?.office;
    final email = profile?['email']?.toString() ?? user?.email ?? '';
    final phone = profile?['phoneNumber']?.toString() ?? user?.phone ?? '';
    final pickupAddress = profile?['defaultPickupLocation'] is Map
        ? (profile!['defaultPickupLocation'] as Map)['addressText']?.toString()
        : null;
    final department = profile?['department']?.toString();
    final costCenter = profile?['costCenter']?.toString();
    final registeredAddress = features?.registeredAddress.fullAddress.trim();
    final displayAddress = registeredAddress?.isNotEmpty == true
        ? registeredAddress
        : pickupAddress?.trim();
    final items = <TripInfoItem>[];

    void addItem(IconData icon, String label, String? value) {
      final trimmedValue = value?.trim() ?? '';
      if (trimmedValue.isNotEmpty) {
        items.add(TripInfoItem(icon: icon, label: label, value: trimmedValue));
      }
    }

    addItem(Icons.badge_outlined, 'Employee ID', employeeId);
    addItem(Icons.person_outline_rounded, 'Employee Name', fullName);
    addItem(Icons.apartment_rounded, 'Organization', orgName);
    addItem(Icons.business_outlined, 'Office', officeName);
    addItem(Icons.email_outlined, 'Email', email);
    addItem(Icons.phone_outlined, 'Phone Number', phone);
    addItem(Icons.location_on_outlined, 'Address', pickupAddress);
    addItem(Icons.groups_outlined, 'Department', department);
    addItem(Icons.account_balance_outlined, 'Cost Center', costCenter);

    return Scaffold(
      backgroundColor: p.background,
      appBar: EmployeeAppBar(
        title: 'Employee Details',
        onBack: () => context.canPop()
            ? context.pop()
            : context.go(AppRoutes.profileOverview),
      ),
      body: RefreshIndicator(
        onRefresh: () => _loadProfile(force: true),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.all(AppSpacing.pageHorizontal),
          children: [
            if (items.isNotEmpty) TripInfoCard(items: items),
            if (displayAddress?.isNotEmpty == true) ...[
              const SizedBox(height: AppSpacing.lg),
              FeatureSectionCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Icon(
                          Icons.home_work_rounded,
                          color: p.accent,
                          size: 20,
                        ),
                        const SizedBox(width: AppSpacing.sm),
                        Expanded(
                          child: Text(
                            'Registered Address',
                            style: AppTypography.bodyMedium(
                              color: p.textPrimary,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        RequestStatusBadge(
                          status: (features?.addressRequests.any(
                                    (request) =>
                                        request['status']
                                            ?.toString()
                                            .toUpperCase() ==
                                        'PENDING',
                                  ) ??
                                  false)
                              ? 'Pending Approval'
                              : 'Registered',
                        ),
                      ],
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    Text(
                      displayAddress!,
                      style: AppTypography.small(color: p.textSecondary),
                    ),
                  ],
                ),
              ),
            ],
            const SizedBox(height: AppSpacing.lg),
            Container(
              padding: const EdgeInsets.all(AppSpacing.md),
              decoration: BoxDecoration(
                color: p.accent.withAlpha(p.isDark ? 35 : 18),
                borderRadius: AppRadius.borderLg,
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(Icons.info_outline_rounded, size: 18, color: p.accent),
                  const SizedBox(width: AppSpacing.sm),
                  Expanded(
                    child: Text(
                      'Employee details are managed by your Manager through the Corporate Portal.',
                      style: AppTypography.small(color: p.textSecondary),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
      bottomNavigationBar: const EmployeeBottomNavBar(currentIndex: 1),
    );
  }
}
