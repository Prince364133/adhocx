import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/shared/illustrations/trip_illustrations.dart';
import 'package:adhocx_employee/state/employee_auth_provider.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';
import 'package:adhocx_employee/state/employee_feature_provider.dart';

const _homeDarkBackground = Color(0xFF0D1526);
const _homeDarkCard = Color(0xFF151F32);
const _homeDarkRaised = Color(0xFF1C2940);
const _homeDarkBorder = Color(0xFF2A3850);
const _homeDarkMuted = Color(0xFFADBAD0);

/// Home dashboard for an upcoming pickup (login) or drop (logout) trip:
/// greeting header, hero trip card, route/stops & OTP summary, assigned driver,
/// and track / change / cancel actions backed by live backend APIs.
class HomeUpcomingTripView extends StatefulWidget {
  final String greeting;

  const HomeUpcomingTripView({
    super.key,
    required this.greeting,
  });

  @override
  State<HomeUpcomingTripView> createState() => _HomeUpcomingTripViewState();
}

class _HomeUpcomingTripViewState extends State<HomeUpcomingTripView> {
  bool _initialized = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadLiveData());
  }

  Future<void> _loadLiveData({bool force = false}) async {
    EmployeeDataProvider? dataProvider;
    try {
      dataProvider = context.read<EmployeeDataProvider>();
    } catch (_) {
      dataProvider = null;
    }
    if (dataProvider == null) {
      if (mounted) setState(() => _initialized = true);
      return;
    }
    await Future.wait([
      dataProvider.loadProfile(force: force),
      dataProvider.loadNextTrip(force: force),
      dataProvider.loadNotifications(force: force),
    ]);
    if (mounted) setState(() => _initialized = true);
  }

  EmployeeDataProvider? _watchDataProvider(BuildContext context) {
    try {
      return context.watch<EmployeeDataProvider>();
    } catch (_) {
      return null;
    }
  }

  EmployeeAuthProvider? _watchAuthProvider(BuildContext context) {
    try {
      return context.watch<EmployeeAuthProvider>();
    } catch (_) {
      return null;
    }
  }

  EmployeeFeatureProvider? _watchFeatureProvider(BuildContext context) {
    try {
      return context.watch<EmployeeFeatureProvider>();
    } catch (_) {
      return null;
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final dataProvider = _watchDataProvider(context);
    final authProvider = _watchAuthProvider(context);
    final features = _watchFeatureProvider(context);

    final isLoading = !_initialized && (dataProvider?.loadingNextTrip ?? false);
    if (isLoading) {
      return const EmployeeLoadingScaffold(
        skeletonLayout: SkeletonLayout.home,
      );
    }

    final profile = dataProvider?.profile;
    final authUser = authProvider?.currentUser;
    final name = _firstNonEmpty([
      profile?['fullName']?.toString(),
      authUser?.fullName,
      'Commuter',
    ]);
    final employeeCode = _firstNonEmpty([
      profile?['employeeCode']?.toString(),
      authUser?.employeeId,
    ]);
    final tenant = profile?['tenant'];
    final office = profile?['office'];
    final companyName = tenant is Map
        ? tenant['name']?.toString() ?? ''
        : profile?['companyName']?.toString() ?? '';
    final officeName = office is Map
        ? office['name']?.toString() ?? ''
        : profile?['officeName']?.toString() ?? '';
    final unreadCount = dataProvider?.unreadNotificationsCount ?? 0;
    final nextTrip = dataProvider?.nextTrip;
    final hasActiveTrip = nextTrip?['hasActiveTrip'] == true;

    final isDark = Theme.of(context).brightness == Brightness.dark;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: const SystemUiOverlayStyle(
        statusBarColor: AppColors.primaryDark,
        statusBarIconBrightness: Brightness.light,
        statusBarBrightness: Brightness.dark,
      ),
      child: Scaffold(
        backgroundColor: isDark ? _homeDarkBackground : p.background,
        body: RefreshIndicator(
          onRefresh: () => _loadLiveData(force: true),
          child: SingleChildScrollView(
            physics: const AlwaysScrollableScrollPhysics(),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _HomeWelcomeHeader(
                  name: name,
                  employeeCode: employeeCode,
                  companyName: companyName,
                  officeName: officeName,
                  unreadNotificationsCount: unreadCount,
                  noShowCount: features?.noShowCount ?? 0,
                  showSos: !hasActiveTrip,
                  onNotificationTap: () =>
                      context.push(AppRoutes.notificationsCenter),
                  onNoShowTap: () => context.push(AppRoutes.myNoShows),
                  onSosTap: () => context.push(AppRoutes.safetySos),
                  onProfileTap: () => context.push(AppRoutes.profileDetails),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(
                    AppSpacing.pageHorizontal,
                    AppSpacing.md,
                    AppSpacing.pageHorizontal,
                    AppSpacing.xxl,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (dataProvider?.nextTripError != null &&
                          nextTrip == null)
                        _HomeErrorCard(
                          message: dataProvider!.nextTripError!,
                          onRetry: () => _loadLiveData(force: true),
                        )
                      else if (features?.transportationBlocked ?? false)
                        AppCard(
                          padding: AppSpacing.paddingXl,
                          child: Column(
                            children: [
                              const Icon(
                                Icons.block_rounded,
                                size: 40,
                                color: AppColors.error,
                              ),
                              const SizedBox(height: AppSpacing.md),
                              Text(
                                'Transportation Access Blocked',
                                textAlign: TextAlign.center,
                                style: AppTypography.h4(
                                  color: AppColors.error,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              const SizedBox(height: AppSpacing.sm),
                              Text(
                                'Future trips are restricted. General app access remains active.',
                                textAlign: TextAlign.center,
                                style: AppTypography.small(
                                  color: p.textSecondary,
                                ),
                              ),
                              const SizedBox(height: AppSpacing.lg),
                              EmployeePrimaryButton(
                                label: 'View My No-Shows',
                                icon: Icons.event_busy_rounded,
                                onPressed: () =>
                                    context.push(AppRoutes.myNoShows),
                              ),
                            ],
                          ),
                        )
                      else if (!hasActiveTrip)
                        _NoUpcomingTripContent(
                          message: nextTrip?['message']?.toString() ??
                              'No upcoming trips assigned yet.',
                        )
                      else
                        _ActiveTripContent(
                          trip: nextTrip!,
                          isDark: isDark,
                          onTrack: () =>
                              context.push(AppRoutes.liveTrackingOverview),
                          onSos: () => context.push(AppRoutes.safetySos),
                          onDetails: () => context.push(AppRoutes.tripDetails),
                          onCallDriver: () =>
                              context.push(AppRoutes.contactDriverSheet),
                          onDriverDetails: () =>
                              context.push(AppRoutes.driverDetails),
                          onRequestChange: () =>
                              context.push(AppRoutes.requestChangeOptions),
                          onCancelTrip: () =>
                              context.push(AppRoutes.cancelTrip),
                        ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
        bottomNavigationBar: const EmployeeBottomNavBar(currentIndex: 0),
      ),
    );
  }

  static String _firstNonEmpty(List<String?> candidates) {
    for (final c in candidates) {
      if (c != null && c.trim().isNotEmpty) return c.trim();
    }
    return '';
  }
}

class _HomeWelcomeHeader extends StatelessWidget {
  final String name;
  final String employeeCode;
  final String companyName;
  final String officeName;
  final int unreadNotificationsCount;
  final int noShowCount;
  final bool showSos;
  final VoidCallback onNotificationTap;
  final VoidCallback onNoShowTap;
  final VoidCallback onSosTap;
  final VoidCallback onProfileTap;

  const _HomeWelcomeHeader({
    required this.name,
    required this.employeeCode,
    required this.companyName,
    required this.officeName,
    required this.unreadNotificationsCount,
    required this.noShowCount,
    required this.showSos,
    required this.onNotificationTap,
    required this.onNoShowTap,
    required this.onSosTap,
    required this.onProfileTap,
  });

  @override
  Widget build(BuildContext context) {
    final topInset = MediaQuery.paddingOf(context).top;
    final organization = [
      if (companyName.isNotEmpty) companyName,
      if (officeName.isNotEmpty) officeName,
    ].join(' • ');

    return Container(
      width: double.infinity,
      padding: EdgeInsets.fromLTRB(16, topInset + 10, 16, 20),
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [Color(0xFF35116F), Color(0xFF6424B5)],
        ),
        borderRadius: BorderRadius.vertical(bottom: Radius.circular(24)),
        boxShadow: [
          BoxShadow(
            color: Color(0x55351A73),
            blurRadius: 22,
            offset: Offset(0, 9),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              InkWell(
                onTap: onProfileTap,
                borderRadius: BorderRadius.circular(8),
                child: const Padding(
                  padding: EdgeInsets.symmetric(vertical: 4),
                  child: Text.rich(
                    TextSpan(
                      children: [
                        TextSpan(
                          text: 'Adhoc',
                          style: TextStyle(
                            color: Colors.white,
                            fontSize: 17,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        TextSpan(
                          text: 'X',
                          style: TextStyle(
                            color: Color(0xFFFF7A24),
                            fontSize: 17,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              const Spacer(),
              if (employeeCode.isNotEmpty)
                Container(
                  constraints: const BoxConstraints(maxWidth: 92),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 5,
                  ),
                  decoration: BoxDecoration(
                    color: Colors.white.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(6),
                    border:
                        Border.all(color: Colors.white.withValues(alpha: 0.2)),
                  ),
                  child: Text(
                    employeeCode,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 9,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 0.35,
                    ),
                  ),
                ),
              const SizedBox(width: 4),
              if (showSos)
                EmployeeSosButton(
                  size: 30,
                  onPressed: onSosTap,
                ),
              EmployeeNotificationBell(
                unreadCount: unreadNotificationsCount,
                onPressed: onNotificationTap,
              ),
              NoShowIconButton(
                count: noShowCount,
                onPressed: onNoShowTap,
              ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            'Welcome back,',
            style: AppTypography.small(
              color: Colors.white.withValues(alpha: 0.82),
            ),
          ),
          const SizedBox(height: 2),
          Text(
            name,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: AppTypography.h2(
              color: Colors.white,
              fontSize: 18,
              fontWeight: FontWeight.w800,
            ),
          ),
          if (organization.isNotEmpty) ...[
            const SizedBox(height: 5),
            Text(
              organization,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: AppTypography.caption(
                color: Colors.white.withValues(alpha: 0.88),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _ActiveTripContent extends StatelessWidget {
  final Map<String, dynamic> trip;
  final bool isDark;
  final VoidCallback onTrack;
  final VoidCallback onSos;
  final VoidCallback onDetails;
  final VoidCallback onCallDriver;
  final VoidCallback onDriverDetails;
  final VoidCallback onRequestChange;
  final VoidCallback onCancelTrip;

  const _ActiveTripContent({
    required this.trip,
    required this.isDark,
    required this.onTrack,
    required this.onSos,
    required this.onDetails,
    required this.onCallDriver,
    required this.onDriverDetails,
    required this.onRequestChange,
    required this.onCancelTrip,
  });

  @override
  Widget build(BuildContext context) {
    final direction = (trip['direction'] ?? '').toString().toUpperCase();
    final isDrop = direction == 'LOGOUT' || direction == 'DROP';
    final tripType = direction.isEmpty
        ? 'Upcoming Trip'
        : (isDrop ? 'Office Drop (Logout)' : 'Office Pickup (Login)');
    final date = EmployeeDataProvider.formatDisplayDate(
      trip['shiftDate']?.toString(),
    );
    final etaTime = EmployeeDataProvider.formatDisplayTime(
      trip['plannedEta']?.toString() ?? trip['shiftTime']?.toString(),
    );
    final boardingOtp = trip['boardingOtp']?.toString() ?? '';
    final pickupLoc = trip['pickupLocation'] is Map
        ? Map<String, dynamic>.from(trip['pickupLocation'] as Map)
        : null;
    final officeDest = trip['officeDestination'] is Map
        ? Map<String, dynamic>.from(trip['officeDestination'] as Map)
        : null;
    final pickupAddress = pickupLoc?['addressText']?.toString() ?? '';
    final officeAddress = officeDest?['name']?.toString() ??
        officeDest?['addressText']?.toString() ??
        '';
    final driver = trip['driver'] is Map
        ? Map<String, dynamic>.from(trip['driver'] as Map)
        : null;
    final vehicle = trip['vehicle'] is Map
        ? Map<String, dynamic>.from(trip['vehicle'] as Map)
        : null;
    final driverName = driver?['name']?.toString() ??
        driver?['fullName']?.toString() ??
        'Not yet assigned';
    final vehicleNumber = vehicle?['registrationNumber']?.toString() ??
        vehicle?['plateNumber']?.toString() ??
        '';
    final vehicleModel = vehicle?['model']?.toString() ??
        vehicle?['vehicleType']?.toString() ??
        '';

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _PickupSummaryCard(
          title: tripType,
          date: date,
          time: etaTime,
          status: (trip['stopStatus'] ?? trip['routeStatus'] ?? '').toString(),
          pickupAddress: pickupAddress,
          officeAddress: officeAddress,
          driverName: driverName,
          vehicleNumber: vehicleNumber,
          vehicleModel: vehicleModel,
          rating: driver?['rating'] is num
              ? (driver!['rating'] as num).toDouble()
              : null,
          boardingOtp: boardingOtp,
          isDrop: isDrop,
          isDark: isDark,
          onTrack: onTrack,
          onSos: onSos,
          onDetails: onDetails,
          onCallDriver: driver != null ? onCallDriver : null,
          onDriverDetails: onDriverDetails,
        ),
        const SizedBox(height: AppSpacing.sm),
        Row(
          children: [
            Expanded(
              child: EmployeeSecondaryButton(
                label: 'Request Change',
                icon: Icons.edit_calendar_rounded,
                onPressed: onRequestChange,
              ),
            ),
            const SizedBox(width: AppSpacing.sm),
            Expanded(
              child: EmployeeSecondaryButton(
                label: 'Cancel Trip',
                icon: Icons.cancel_outlined,
                textColor: AppColors.error,
                borderColor: AppColors.error.withAlpha(110),
                onPressed: onCancelTrip,
              ),
            ),
          ],
        ),
      ],
    );
  }
}

class _PickupSummaryCard extends StatelessWidget {
  final String title;
  final String date;
  final String time;
  final String status;
  final String pickupAddress;
  final String officeAddress;
  final String driverName;
  final String vehicleNumber;
  final String vehicleModel;
  final double? rating;
  final String boardingOtp;
  final bool isDrop;
  final bool isDark;
  final VoidCallback onTrack;
  final VoidCallback onSos;
  final VoidCallback onDetails;
  final VoidCallback? onCallDriver;
  final VoidCallback onDriverDetails;

  const _PickupSummaryCard({
    required this.title,
    required this.date,
    required this.time,
    required this.status,
    required this.pickupAddress,
    required this.officeAddress,
    required this.driverName,
    required this.vehicleNumber,
    required this.vehicleModel,
    required this.rating,
    required this.boardingOtp,
    required this.isDrop,
    required this.isDark,
    required this.onTrack,
    required this.onSos,
    required this.onDetails,
    required this.onCallDriver,
    required this.onDriverDetails,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final surface = isDark ? _homeDarkCard : p.surface;
    final raisedSurface = isDark ? _homeDarkRaised : p.surfaceElevated;
    final border = isDark ? _homeDarkBorder : p.border;
    final secondary = isDark ? _homeDarkMuted : p.textSecondary;
    final displayStatus = _displayStatus(status);

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AppTypography.small(
                    color: isDark ? Colors.white : p.textPrimary,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              _TripStatusPill(status: displayStatus, isDark: isDark),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Icon(Icons.access_time_rounded, size: 14, color: secondary),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  '$date · $time',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AppTypography.caption(color: secondary),
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                decoration: BoxDecoration(
                  color: isDark
                      ? const Color(0xFF292352)
                      : AppColors.primarySubtle,
                  borderRadius: AppRadius.borderPill,
                ),
                child: Text(
                  'ETA $time',
                  style: AppTypography.caption(
                    color: isDark ? const Color(0xFFC9B7FF) : AppColors.primary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ],
          ),
          if (pickupAddress.isNotEmpty || officeAddress.isNotEmpty) ...[
            const SizedBox(height: 11),
            _PickupRouteLine(
              pickupLabel: isDrop ? 'Drop' : 'Pickup',
              pickupAddress: pickupAddress,
              officeLabel: isDrop ? 'Pickup' : 'Drop',
              officeAddress: officeAddress,
              isDark: isDark,
              secondary: secondary,
            ),
          ],
          if (boardingOtp.isNotEmpty) ...[
            const SizedBox(height: 8),
            Row(
              children: [
                Icon(Icons.lock_outline_rounded, size: 13, color: secondary),
                const SizedBox(width: 5),
                Text(
                  'Boarding OTP',
                  style: AppTypography.caption(color: secondary),
                ),
                const Spacer(),
                Text(
                  boardingOtp,
                  style: AppTypography.caption(
                    color: isDark ? Colors.white : p.textPrimary,
                    fontWeight: FontWeight.w800,
                  ).copyWith(letterSpacing: 1.1),
                ),
              ],
            ),
          ],
          const SizedBox(height: 11),
          Material(
            color: raisedSurface,
            borderRadius: BorderRadius.circular(12),
            child: InkWell(
              onTap: onDriverDetails,
              borderRadius: BorderRadius.circular(12),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 8),
                child: Row(
                  children: [
                    CircleAvatar(
                      radius: 15,
                      backgroundColor: isDark
                          ? const Color(0xFF35235E)
                          : AppColors.primarySubtle,
                      child: Text(
                        _initials(driverName),
                        style: AppTypography.caption(
                          color: isDark ? const Color(0xFFD8C9FF) : p.accent,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Text(
                                  driverName,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: AppTypography.caption(
                                    color:
                                        isDark ? Colors.white : p.textPrimary,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                              if (vehicleNumber.isNotEmpty) ...[
                                const SizedBox(width: 4),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 5,
                                    vertical: 3,
                                  ),
                                  decoration: BoxDecoration(
                                    color: const Color(0xFF332B20),
                                    border: Border.all(
                                      color: const Color(0xFF8A6A32),
                                    ),
                                    borderRadius: BorderRadius.circular(5),
                                  ),
                                  child: Text(
                                    vehicleNumber,
                                    maxLines: 1,
                                    style: AppTypography.micro(
                                      color: const Color(0xFFFFD166),
                                      fontSize: 8,
                                      fontWeight: FontWeight.w800,
                                    ),
                                  ),
                                ),
                              ],
                            ],
                          ),
                          const SizedBox(height: 2),
                          Row(
                            children: [
                              Expanded(
                                child: Text(
                                  vehicleModel.isNotEmpty
                                      ? vehicleModel
                                      : 'Vehicle details pending',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: AppTypography.micro(color: secondary),
                                ),
                              ),
                              if (rating != null) ...[
                                Icon(
                                  Icons.star_rounded,
                                  size: 13,
                                  color: isDark
                                      ? const Color(0xFFFFC857)
                                      : AppColors.starAmber,
                                ),
                                Text(
                                  rating!.toStringAsFixed(1),
                                  style: AppTypography.micro(
                                    color: isDark
                                        ? const Color(0xFFFFD166)
                                        : p.textPrimary,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ],
                      ),
                    ),
                    if (onCallDriver != null)
                      _DriverActionIcon(
                        icon: Icons.call_outlined,
                        label: 'Call driver',
                        onPressed: onCallDriver!,
                        color: secondary,
                      ),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(height: 11),
          Row(
            children: [
              Expanded(
                child: SizedBox(
                  height: 40,
                  child: FilledButton.icon(
                    onPressed: onTrack,
                    icon: const Icon(Icons.navigation_rounded, size: 15),
                    label: const Text(
                      'Track Cab Live',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    style: FilledButton.styleFrom(
                      backgroundColor: const Color(0xFF7435E8),
                      foregroundColor: Colors.white,
                      textStyle: AppTypography.button(
                        color: Colors.white,
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                      ),
                      padding: const EdgeInsets.symmetric(horizontal: 8),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(11),
                      ),
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              SizedBox(
                width: 70,
                height: 40,
                child: OutlinedButton(
                  onPressed: onSos,
                  style: OutlinedButton.styleFrom(
                    foregroundColor:
                        isDark ? const Color(0xFFFF8B95) : AppColors.error,
                    side: BorderSide(
                      color: isDark
                          ? const Color(0xFF823B47)
                          : AppColors.error.withAlpha(110),
                    ),
                    backgroundColor: isDark
                        ? const Color(0xFF281A25)
                        : AppColors.errorContainer,
                    padding: EdgeInsets.zero,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(11),
                    ),
                  ),
                  child: Text(
                    'SOS',
                    style: AppTypography.button(
                      color: isDark ? const Color(0xFFFF8B95) : AppColors.error,
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 6),
              IconButton(
                tooltip: 'Trip details',
                onPressed: onDetails,
                visualDensity: VisualDensity.compact,
                icon: Icon(
                  Icons.chevron_right_rounded,
                  color: secondary,
                  size: 22,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _PickupRouteLine extends StatelessWidget {
  final String pickupLabel;
  final String pickupAddress;
  final String officeLabel;
  final String officeAddress;
  final bool isDark;
  final Color secondary;

  const _PickupRouteLine({
    required this.pickupLabel,
    required this.pickupAddress,
    required this.officeLabel,
    required this.officeAddress,
    required this.isDark,
    required this.secondary,
  });

  @override
  Widget build(BuildContext context) {
    final primaryText = isDark ? Colors.white : AppColors.textPrimaryLight;
    final pickupDot = pickupAddress.isNotEmpty;
    final officeDot = officeAddress.isNotEmpty;

    Widget routeText(String label, String address) => RichText(
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          text: TextSpan(
            style: AppTypography.caption(color: secondary),
            children: [
              TextSpan(
                text: '$label: ',
                style: AppTypography.caption(
                  color: primaryText,
                  fontWeight: FontWeight.w700,
                ),
              ),
              TextSpan(text: address),
            ],
          ),
        );

    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          width: 14,
          child: Column(
            children: [
              if (pickupDot)
                const _RouteDot(color: Color(0xFF22C55E))
              else
                const SizedBox(height: 8),
              if (pickupDot && officeDot)
                Container(
                  width: 2,
                  height: 13,
                  color:
                      isDark ? const Color(0xFF45536B) : AppColors.borderLight,
                ),
              if (officeDot)
                const _RouteDot(color: Color(0xFF9B6BFA))
              else
                const SizedBox(height: 8),
            ],
          ),
        ),
        const SizedBox(width: 7),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (pickupAddress.isNotEmpty)
                routeText(pickupLabel, pickupAddress),
              if (pickupAddress.isNotEmpty && officeAddress.isNotEmpty)
                const SizedBox(height: 6),
              if (officeAddress.isNotEmpty)
                routeText(officeLabel, officeAddress),
            ],
          ),
        ),
      ],
    );
  }
}

class _RouteDot extends StatelessWidget {
  final Color color;

  const _RouteDot({required this.color});

  @override
  Widget build(BuildContext context) => Container(
        width: 8,
        height: 8,
        decoration: BoxDecoration(
          color: color,
          shape: BoxShape.circle,
          boxShadow: [
            BoxShadow(color: color.withValues(alpha: 0.35), blurRadius: 5),
          ],
        ),
      );
}

class _TripStatusPill extends StatelessWidget {
  final String status;
  final bool isDark;

  const _TripStatusPill({required this.status, required this.isDark});

  @override
  Widget build(BuildContext context) {
    const color = Color(0xFF36D887);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: isDark ? const Color(0xFF11392F) : const Color(0xFFE6F8EF),
        borderRadius: AppRadius.borderPill,
        border: Border.all(
          color: isDark ? const Color(0xFF1C765C) : const Color(0xFF9ED9B8),
        ),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 5,
            height: 5,
            decoration: const BoxDecoration(
              color: color,
              shape: BoxShape.circle,
            ),
          ),
          const SizedBox(width: 5),
          Text(
            status,
            style: AppTypography.micro(
              color: isDark ? color : const Color(0xFF168354),
              fontWeight: FontWeight.w700,
            ),
          ),
        ],
      ),
    );
  }
}

class _DriverActionIcon extends StatelessWidget {
  final IconData icon;
  final String label;
  final VoidCallback onPressed;
  final Color color;

  const _DriverActionIcon({
    required this.icon,
    required this.label,
    required this.onPressed,
    required this.color,
  });

  @override
  Widget build(BuildContext context) => IconButton(
        tooltip: label,
        onPressed: onPressed,
        visualDensity: VisualDensity.compact,
        constraints: const BoxConstraints.tightFor(width: 28, height: 28),
        padding: EdgeInsets.zero,
        icon: Icon(icon, size: 15, color: color),
      );
}

String _displayStatus(String status) {
  switch (status.trim().toUpperCase()) {
    case 'ASSIGNED':
    case 'PLANNED':
    case 'CONFIRMED':
      return 'Confirmed';
    case 'APPROACHING':
    case 'EN_ROUTE':
    case 'IN_TRANSIT':
    case 'DISPATCHING':
      return 'On the way';
    case 'ARRIVED':
      return 'Arrived';
    case 'BOARDED':
      return 'On trip';
    default:
      return status.trim().isEmpty
          ? 'Scheduled'
          : status.trim().toLowerCase().split('_').map((word) {
              return word.isEmpty
                  ? word
                  : '${word[0].toUpperCase()}${word.substring(1)}';
            }).join(' ');
  }
}

String _initials(String value) {
  final parts =
      value.trim().split(RegExp(r'\s+')).where((part) => part.isNotEmpty);
  final initials = parts.take(2).map((part) => part[0].toUpperCase()).join();
  return initials.isEmpty ? 'DR' : initials;
}

class _NoUpcomingTripContent extends StatelessWidget {
  final String message;

  const _NoUpcomingTripContent({required this.message});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return AppCard(
      padding: AppSpacing.paddingXl,
      child: Column(
        children: [
          const EmptyScheduleIllustration(),
          const SizedBox(height: AppSpacing.xl),
          Text(
            'No Upcoming Trips',
            textAlign: TextAlign.center,
            style: AppTypography.h2(color: p.textPrimary),
          ),
          const SizedBox(height: AppSpacing.sm),
          Text(
            message,
            textAlign: TextAlign.center,
            style: AppTypography.body(color: p.textSecondary),
          ),
          const SizedBox(height: AppSpacing.xl),
          Row(
            children: [
              Expanded(
                child: EmployeePrimaryButton(
                  label: 'Schedule',
                  icon: Icons.calendar_month_outlined,
                  onPressed: () => context.go(AppRoutes.scheduleToday),
                ),
              ),
              const SizedBox(width: AppSpacing.md),
              Expanded(
                child: EmployeeSecondaryButton(
                  label: 'Trip History',
                  icon: Icons.history_rounded,
                  onPressed: () => context.push(AppRoutes.historyOverview),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _HomeErrorCard extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;

  const _HomeErrorCard({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return AppCard(
      padding: AppSpacing.paddingXl,
      child: Column(
        children: [
          Icon(Icons.cloud_off_rounded, size: 40, color: p.textMuted),
          const SizedBox(height: AppSpacing.md),
          Text(
            'Unable to load upcoming trip',
            style: AppTypography.h4(color: p.textPrimary),
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(
            message,
            textAlign: TextAlign.center,
            style: AppTypography.small(color: p.textSecondary),
          ),
          const SizedBox(height: AppSpacing.lg),
          EmployeePrimaryButton(
            label: 'Retry',
            icon: Icons.refresh_rounded,
            onPressed: onRetry,
          ),
        ],
      ),
    );
  }
}
