import 'dart:async';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../../routes/app_routes.dart';
import '../../services/auth_service.dart';
import '../../core/networking/api_client.dart';
import '../../core/utils/location_address_utils.dart';
import '../../services/global_dispatch_overlay_service.dart';
import '../../services/language_service.dart';
import '../../services/notification_service.dart';
import '../../services/onboarding_provider.dart';
import '../../services/user_service.dart';
import '../../shared/theme/app_colors.dart';
import '../../shared/theme/app_radius.dart';
import '../../shared/theme/app_spacing.dart';
import '../../shared/theme/app_typography.dart';
import '../../shared/widgets/app_primary_button.dart';
import '../../shared/widgets/app_profile_avatar.dart';
import '../../shared/widgets/balance_summary_card.dart';
import '../../shared/widgets/pending_review_gate.dart';
import '../../presentation/common/app_update_banner.dart';
import '../../services/app_update_service.dart';

class UserHomeScreen extends StatefulWidget {
  const UserHomeScreen({super.key});

  @override
  State<UserHomeScreen> createState() => _UserHomeScreenState();
}

class _UserHomeScreenState extends State<UserHomeScreen> with WidgetsBindingObserver {
  bool _isLoading = true;
  bool _isWalletLoading = true;
  double _walletBalance = 0.0;
  Map<String, dynamic> _summary = {
    'totalRequirements': 0,
    'totalVehiclesRequired': 0,
    'totalVehiclesFulfilled': 0,
    'assignedCount': 0,
    'searchingCount': 0,
    'completedCount': 0,
  };
  List<dynamic> _recentRequirements = [];
  StreamSubscription<Map<String, dynamic>>? _tripRealtimeSub;
  StreamSubscription<Map<String, dynamic>>? _notifSub;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _loadDashboardData();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        AppRoutes.checkAndHandlePendingNotification(context);
        unawaited(AppUpdateService.instance.checkForUpdateAndPrompt(context));
      }
    });
    unawaited(_ensureVendorRealtimeConnected());
    _tripRealtimeSub = GlobalDispatchOverlayService.instance.tripRealtimeStream.listen((_) {
      if (mounted) unawaited(_loadDashboardData(checkReviews: false, silent: true));
    });
    _notifSub = GlobalDispatchOverlayService.instance.notificationEventsStream.listen((_) {
      if (mounted) {
        NotificationService.instance.refreshUnreadCount();
        unawaited(_refreshWalletBalance());
      }
    });
  }

  Future<void> _ensureVendorRealtimeConnected() async {
    try {
      final token = await ApiClient.instance.getToken();
      final user = AuthService.instance.currentUser;
      if (token != null && user != null) {
        GlobalDispatchOverlayService.instance.startRealtimeListener(
          apiBaseUrl: ApiClient.instance.baseUrl,
          authToken: token,
          channel: 'user:${user.id}',
        );
      }
    } catch (_) {}
  }

  @override
  void dispose() {
    _tripRealtimeSub?.cancel();
    _notifSub?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Trip may have completed while the app was backgrounded (or on another device)
    if (state == AppLifecycleState.resumed && mounted) {
      unawaited(_ensureVendorRealtimeConnected());
      _checkPendingReview();
      unawaited(_refreshWalletBalance());
      unawaited(_loadDashboardData(checkReviews: false, silent: true));
      unawaited(AppUpdateService.instance.checkForUpdateAndPrompt(context));
    }
  }

  Future<void> _refreshWalletBalance() async {
    try {
      final walletRes = await UserService.instance.getWalletSummary();
      final bal = (walletRes['walletBalance'] as num?)?.toDouble() ??
          (walletRes['balance'] as num?)?.toDouble() ??
          0.0;
      if (mounted) {
        setState(() {
          _walletBalance = bal;
          _isWalletLoading = false;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() => _isWalletLoading = false);
      }
    }
  }

  void _checkPendingReview() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        PendingReviewGate.check(context, onCleared: () {
          if (mounted) _loadDashboardData(checkReviews: false);
        });
      }
    });
  }

  Future<void> _loadDashboardData({bool checkReviews = true, bool silent = false}) async {
    if (!silent) setState(() => _isLoading = true);
    try {
      await AuthService.instance.ensureAuthenticatedSession(role: 'VENDOR');
      final results = await Future.wait([
        UserService.instance.getRequirementsSummary(),
        UserService.instance.getRequirements(),
        UserService.instance.getWalletSummary().catchError((_) => <String, dynamic>{}),
      ]);
      final summaryRes = results[0] as Map<String, dynamic>;
      final listRes = results[1] as List<dynamic>;
      final walletRes = results[2] is Map ? Map<String, dynamic>.from(results[2] as Map) : <String, dynamic>{};
      final bal = (walletRes['walletBalance'] as num?)?.toDouble() ??
          (walletRes['balance'] as num?)?.toDouble() ??
          _walletBalance;

      if (mounted) {
        setState(() {
          _summary = summaryRes;
          _recentRequirements = listRes;
          _walletBalance = bal;
          _isWalletLoading = false;
          _isLoading = false;
        });
        NotificationService.instance.refreshUnreadCount();
        if (checkReviews) _checkPendingReview();
      }
    } catch (e) {
      debugPrint('Failed to load dashboard: $e');
      if (mounted) {
        setState(() {
          _isLoading = false;
          _isWalletLoading = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final onboarding = context.watch<OnboardingProvider?>();
    final currentUser = AuthService.instance.currentUser;

    final String displayName = () {
      bool isGeneric(String? s) {
        if (s == null) return true;
        final l = s.trim().toLowerCase();
        return l.isEmpty || l == 'partner' || l == 'driver partner' || l == 'vendor partner' || l == 'driver' || l == 'user';
      }

      if (onboarding != null && onboarding.fullName.isNotEmpty && !isGeneric(onboarding.fullName)) {
        return onboarding.fullName;
      }
      final userFullName = currentUser?.fullName;
      if (userFullName != null && userFullName.isNotEmpty && !isGeneric(userFullName)) {
        return userFullName;
      }
      if (onboarding != null && onboarding.companyName.isNotEmpty) {
        return onboarding.companyName;
      }
      return 'Corporate Booker';
    }();

    String getGreeting(BuildContext ctx) {
      final hour = DateTime.now().hour;
      if (hour >= 5 && hour < 12) {
        return ctx.tr('Good morning,');
      } else if (hour >= 12 && hour < 17) {
        return ctx.tr('Good afternoon,');
      } else if (hour >= 17 && hour < 22) {
        return ctx.tr('Good evening,');
      } else {
        return ctx.tr('Good night,');
      }
    }

    final int totalReq = _summary['totalRequirements'] ?? _recentRequirements.length;
    final int vehiclesRequired = _summary['totalVehiclesRequired'] ?? 0;
    final int vehiclesFulfilled = _summary['totalVehiclesFulfilled'] ?? 0;
    final double fulfillmentProgress = vehiclesRequired > 0 ? (vehiclesFulfilled / vehiclesRequired).clamp(0.0, 1.0) : 0.0;

    return Scaffold(
      backgroundColor: isDark ? AppColors.bgDark : AppColors.bgLight,
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: _loadDashboardData,
          color: AppColors.primary,
          child: SingleChildScrollView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(AppSpacing.md, AppSpacing.md, AppSpacing.md, 96),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const AppUpdateBanner(
                  margin: EdgeInsets.only(bottom: AppSpacing.sm),
                ),
                // Header Row
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            getGreeting(context),
                            style: AppTypography.caption(
                              color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            displayName,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: AppTypography.h2(
                              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ],
                      ),
                    ),
                    Row(
                      children: [
                        ValueListenableBuilder<int>(
                          valueListenable: NotificationService.instance.unreadCount,
                          builder: (context, count, _) {
                            return Stack(
                              clipBehavior: Clip.none,
                              children: [
                                IconButton(
                                  tooltip: 'Notifications',
                                  onPressed: () async {
                                    await context.push(AppRoutes.notificationsFeedScreen);
                                    NotificationService.instance.refreshUnreadCount();
                                  },
                                  icon: Icon(
                                    Icons.notifications_outlined,
                                    color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                    size: 25,
                                  ),
                                ),
                                if (count > 0)
                                  Positioned(
                                    right: 6,
                                    top: 6,
                                    child: Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 2),
                                      decoration: BoxDecoration(
                                        color: AppColors.error,
                                        borderRadius: BorderRadius.circular(10),
                                      ),
                                      constraints: const BoxConstraints(
                                        minWidth: 16,
                                        minHeight: 16,
                                      ),
                                      child: Text(
                                        count > 99 ? '99+' : count.toString(),
                                        textAlign: TextAlign.center,
                                        style: const TextStyle(
                                          color: Colors.white,
                                          fontSize: 10,
                                          fontWeight: FontWeight.bold,
                                          height: 1,
                                        ),
                                      ),
                                    ),
                                  ),
                              ],
                            );
                          },
                        ),
                        IconButton(
                          tooltip: 'Requirement History',
                          onPressed: () => context.go(AppRoutes.userRequirementsScreen),
                          icon: Icon(
                            Icons.history_rounded,
                            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                            size: 25,
                          ),
                        ),
                        const SizedBox(width: AppSpacing.xs),
                        GestureDetector(
                          onTap: () => context.go(AppRoutes.userProfileScreen),
                          child: AppProfileAvatar(
                            radius: 18,
                            name: displayName,
                            isDark: isDark,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),

                const SizedBox(height: AppSpacing.md),

                // Current Wallet Balance Card (Click anywhere -> Full Wallet Page)
                BalanceSummaryCard(
                  label: 'Current Wallet Balance',
                  balance: _walletBalance,
                  isLoading: _isWalletLoading,
                  actionLabel: 'Add Money',
                  actionIcon: Icons.add_rounded,
                  onCardTap: () => context.go(AppRoutes.userPaymentsScreen),
                  onActionTap: () => context.go('${AppRoutes.userPaymentsScreen}?topup=true'),
                ),

                const SizedBox(height: AppSpacing.md),

                // Active Requirements Summary Card
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(AppSpacing.md),
                  decoration: BoxDecoration(
                    color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                    borderRadius: BorderRadius.circular(AppRadius.lg),
                    border: Border.all(
                      color: isDark ? AppColors.borderDark : AppColors.borderLight,
                    ),
                    boxShadow: [
                      BoxShadow(
                        color: Colors.black.withValues(alpha: 0.04),
                        blurRadius: 10,
                        offset: const Offset(0, 4),
                      ),
                    ],
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Container(
                            padding: const EdgeInsets.all(8),
                            decoration: BoxDecoration(
                              color: AppColors.primary.withValues(alpha: 0.1),
                              borderRadius: BorderRadius.circular(AppRadius.md),
                            ),
                            child: const Icon(
                              Icons.dashboard_outlined,
                              color: AppColors.primary,
                              size: 20,
                            ),
                          ),
                          const SizedBox(width: 10),
                          Text(
                            'Active Requirements',
                            style: AppTypography.h4(
                              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: AppSpacing.md),

                      // Metrics Row + Ring Chart
                      Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  '$totalReq',
                                  style: AppTypography.display(
                                    fontSize: 32,
                                    fontWeight: FontWeight.bold,
                                    color: AppColors.primary,
                                  ),
                                ),
                                Text(
                                  'Total Requirements',
                                  style: AppTypography.caption(
                                    color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          // Ring Chart graphic
                          Stack(
                            alignment: Alignment.center,
                            children: [
                              SizedBox(
                                width: 64,
                                height: 64,
                                child: CircularProgressIndicator(
                                  value: fulfillmentProgress > 0 ? fulfillmentProgress : 0.05,
                                  strokeWidth: 7,
                                  backgroundColor: isDark ? AppColors.slate800 : AppColors.slate200,
                                  valueColor: const AlwaysStoppedAnimation<Color>(AppColors.primary),
                                ),
                              ),
                              Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(
                                    '$vehiclesFulfilled/$vehiclesRequired',
                                    style: AppTypography.caption(
                                      fontWeight: FontWeight.bold,
                                      fontSize: 10,
                                      color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                    ),
                                  ),
                                  Text(
                                    'Fulfilled',
                                    style: TextStyle(
                                      fontSize: 8,
                                      color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ],
                      ),

                      const SizedBox(height: AppSpacing.md),
                      const Divider(),
                      const SizedBox(height: 8),

                      // Sub Metrics Pills
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceAround,
                        children: [
                          _buildSubMetric(
                            context,
                            '${_summary['assignedCount'] ?? 0}',
                            'Assigned',
                            AppColors.success,
                            isDark,
                          ),
                          _buildSubMetric(
                            context,
                            '${_summary['searchingCount'] ?? 0}',
                            'Searching',
                            AppColors.info,
                            isDark,
                          ),
                          _buildSubMetric(
                            context,
                            '${_summary['completedCount'] ?? 0}',
                            'Completed',
                            AppColors.primary,
                            isDark,
                          ),
                        ],
                      ),
                    ],
                  ),
                ),

                const SizedBox(height: AppSpacing.xl),

                // Separate Scheduled Requirements from Instant / Active ones
                () {
                  final allReqs = _recentRequirements.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
                  final scheduledReqs = allReqs.where(_isRequirementScheduled).toList();
                  final instantReqs = allReqs.where((r) => !_isRequirementScheduled(r)).toList();

                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      // Scheduled Trips Section (Dedicated if scheduled rides exist)
                      if (scheduledReqs.isNotEmpty) ...[
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Row(
                              children: [
                                Container(
                                  padding: const EdgeInsets.all(6),
                                  decoration: BoxDecoration(
                                    color: AppColors.starAmber.withValues(alpha: 0.15),
                                    borderRadius: BorderRadius.circular(AppRadius.sm),
                                  ),
                                  child: const Icon(Icons.alarm_on_rounded, size: 18, color: AppColors.starAmber),
                                ),
                                const SizedBox(width: 8),
                                Text(
                                  'Scheduled Trips',
                                  style: AppTypography.h3(
                                    color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                                  decoration: BoxDecoration(
                                    color: AppColors.starAmber.withValues(alpha: 0.18),
                                    borderRadius: BorderRadius.circular(AppRadius.pill),
                                  ),
                                  child: Text(
                                    '${scheduledReqs.length} PENDING',
                                    style: TextStyle(
                                      color: isDark ? const Color(0xFFFDE047) : const Color(0xFFB45309),
                                      fontSize: 10,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            TextButton(
                              onPressed: () => context.go(AppRoutes.userRequirementsScreen),
                              child: const Text(
                                'View all',
                                style: TextStyle(color: AppColors.primary, fontWeight: FontWeight.w600),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: AppSpacing.xs),
                        ...scheduledReqs.take(3).map((req) => _buildScheduledTripCard(context, req: req, isDark: isDark)),
                        const SizedBox(height: AppSpacing.lg),
                      ],

                      // Recent Requirements Header
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            scheduledReqs.isNotEmpty ? 'Instant & Live Requirements' : 'Recent Requirements',
                            style: AppTypography.h3(
                              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          TextButton(
                            onPressed: () => context.go(AppRoutes.userRequirementsScreen),
                            child: const Text(
                              'View all',
                              style: TextStyle(color: AppColors.primary, fontWeight: FontWeight.w600),
                            ),
                          ),
                        ],
                      ),

                      const SizedBox(height: AppSpacing.xs),

                      // Live Requirements List
                      if (_isLoading)
                        const Center(
                          child: Padding(
                            padding: EdgeInsets.all(AppSpacing.xl),
                            child: CircularProgressIndicator(color: AppColors.primary),
                          ),
                        )
                      else if (_recentRequirements.isEmpty)
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(AppSpacing.xl),
                          decoration: BoxDecoration(
                            color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                            borderRadius: BorderRadius.circular(AppRadius.lg),
                            border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
                          ),
                          child: Column(
                            children: [
                              Icon(Icons.drive_eta_outlined, size: 48, color: AppColors.textMutedLight),
                              const SizedBox(height: AppSpacing.sm),
                              Text(
                                'No Active Requirements Yet',
                                style: AppTypography.h4(
                                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                'Post your first corporate or bulk ride requirement below.',
                                textAlign: TextAlign.center,
                                style: AppTypography.caption(
                                  color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                ),
                              ),
                            ],
                          ),
                        )
                      else if (instantReqs.isEmpty && scheduledReqs.isNotEmpty)
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(AppSpacing.md),
                          decoration: BoxDecoration(
                            color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                            borderRadius: BorderRadius.circular(AppRadius.md),
                            border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
                          ),
                          child: Center(
                            child: Text(
                              'No ongoing live dispatches. Your scheduled trips will begin dispatch automatically.',
                              textAlign: TextAlign.center,
                              style: AppTypography.caption(
                                color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                              ),
                            ),
                          ),
                        )
                      else
                        ...instantReqs.take(4).map((req) {
                          final String pickup = LocationAddressUtils.extractAddress(
                            req,
                            isPickup: true,
                            fallback: 'Pickup unavailable',
                          );
                          final String drop = LocationAddressUtils.extractAddress(
                            req,
                            isPickup: false,
                            fallback: 'Drop unavailable',
                          );
                          final String title = 'Pickup: $pickup • Drop: $drop';
                          final int qty = (req['quantity'] ?? 1) as int;
                          final int assigned = (req['assignedQuantity'] ?? 0) as int;
                          final String status = req['status'] ?? 'POSTED';
                          final String vehicle = req['vehicleType'] ?? 'Vehicle category unavailable';

                          Color statusColor = AppColors.info;
                          if (status == 'FULFILLED' || status == 'COMPLETED') statusColor = AppColors.success;
                          if (status == 'PARTIALLY_FULFILLED') statusColor = AppColors.warning;
                          if (status == 'CANCELLED') statusColor = AppColors.error;

                          return Padding(
                            padding: const EdgeInsets.only(bottom: AppSpacing.sm),
                            child: _buildRequirementCard(
                              context,
                              title: '$vehicle ($qty Vehicles)',
                              subtitle: title,
                              status: status.replaceAll('_', ' '),
                              progressText: '$assigned/$qty',
                              statusColor: statusColor,
                              isDark: isDark,
                              onTap: () => context.push(
                                AppRoutes.userRequirementDetailsScreen,
                                extra: {'id': req['id']},
                              ),
                            ),
                          );
                        }),
                    ],
                  );
                }(),

                const SizedBox(height: AppSpacing.xl),

                // Post New Requirement Button CTA
                AppPrimaryButton(
                  text: '+ Post New Requirement',
                  onPressed: () => context.push(AppRoutes.userCreateRequirementScreen),
                ),
                const SizedBox(height: AppSpacing.xl),
              ],
            ),
          ),
        ),
      ),
      floatingActionButton: FloatingActionButton.extended(
        backgroundColor: AppColors.primary,
        foregroundColor: Colors.white,
        onPressed: () => context.push(AppRoutes.userCreateRequirementScreen),
        icon: const Icon(Icons.add),
        label: const Text('Post Requirement', style: TextStyle(fontWeight: FontWeight.bold)),
      ),
    );
  }

  Widget _buildSubMetric(BuildContext context, String value, String label, Color color, bool isDark) {
    return Column(
      children: [
        Row(
          children: [
            Container(
              width: 8,
              height: 8,
              decoration: BoxDecoration(color: color, shape: BoxShape.circle),
            ),
            const SizedBox(width: 6),
            Text(
              value,
              style: AppTypography.h4(
                color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                fontWeight: FontWeight.bold,
              ),
            ),
          ],
        ),
        const SizedBox(height: 2),
        Text(
          label,
          style: AppTypography.caption(
            color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
            fontSize: 11,
          ),
        ),
      ],
    );
  }

  Widget _buildRequirementCard(
    BuildContext context, {
    required String title,
    required String subtitle,
    required String status,
    required String progressText,
    required Color statusColor,
    required bool isDark,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(AppRadius.lg),
      child: Container(
        padding: const EdgeInsets.all(AppSpacing.md),
        decoration: BoxDecoration(
          color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
          borderRadius: BorderRadius.circular(AppRadius.lg),
          border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: AppTypography.h4(
                      color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    subtitle,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: AppTypography.caption(
                      color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                    decoration: BoxDecoration(
                      color: statusColor.withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(AppRadius.sm),
                    ),
                    child: Text(
                      status,
                      style: TextStyle(color: statusColor, fontSize: 11, fontWeight: FontWeight.bold),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: BoxDecoration(
                color: AppColors.primary.withValues(alpha: 0.1),
                borderRadius: BorderRadius.circular(AppRadius.md),
              ),
              child: Text(
                progressText,
                style: const TextStyle(color: AppColors.primary, fontWeight: FontWeight.bold, fontSize: 13),
              ),
            ),
          ],
        ),
      ),
    );
  }

  bool _isRequirementScheduled(Map<String, dynamic> req) {
    if (req['isScheduled'] == true) return true;
    if (req['isScheduled'] == false) return false;
    final status = req['status']?.toString();
    if (status == 'CANCELLED' || status == 'COMPLETED' || status == 'FULFILLED') return false;
    final reportingTimeStr = req['reportingTime']?.toString() ?? req['scheduledPickupTime']?.toString();
    if (reportingTimeStr == null) return false;
    final reportingTime = DateTime.tryParse(reportingTimeStr)?.toLocal();
    if (reportingTime == null) return false;
    return reportingTime.isAfter(DateTime.now().add(const Duration(minutes: 5)));
  }

  static String _getMonth(int month) {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return (month >= 1 && month <= 12) ? months[month - 1] : '';
  }

  static String _formatTime(DateTime dt) {
    final hour = dt.hour > 12 ? dt.hour - 12 : (dt.hour == 0 ? 12 : dt.hour);
    final minute = dt.minute.toString().padLeft(2, '0');
    final ampm = dt.hour >= 12 ? 'PM' : 'AM';
    return '$hour:$minute $ampm';
  }

  static String _formatScheduleDateTime(DateTime dt) {
    final now = DateTime.now();
    final isToday = dt.year == now.year && dt.month == now.month && dt.day == now.day;
    final tomorrow = now.add(const Duration(days: 1));
    final isTomorrow = dt.year == tomorrow.year && dt.month == tomorrow.month && dt.day == tomorrow.day;

    final timeStr = _formatTime(dt);
    if (isToday) return 'Today • $timeStr';
    if (isTomorrow) return 'Tomorrow • $timeStr';
    return '${dt.day} ${_getMonth(dt.month)} ${dt.year} • $timeStr';
  }

  Widget _buildScheduledTripCard(
    BuildContext context, {
    required Map<String, dynamic> req,
    required bool isDark,
  }) {
    final String pickup = LocationAddressUtils.extractAddress(
      req,
      isPickup: true,
      fallback: 'Pickup unavailable',
    );
    final String drop = LocationAddressUtils.extractAddress(
      req,
      isPickup: false,
      fallback: 'Drop unavailable',
    );
    final int qty = (req['quantity'] ?? req['requiredQuantity'] ?? 1) as int;
    final String vehicle = (req['vehicleType'] ?? 'Vehicle category unavailable').toString();
    final String reportingTimeStr = (req['reportingTime'] ?? req['scheduledPickupTime'] ?? '').toString();
    final DateTime? reportingTime = DateTime.tryParse(reportingTimeStr);
    final String formattedTime = reportingTime != null ? _formatScheduleDateTime(reportingTime.toLocal()) : 'Scheduled';

    return Container(
      margin: const EdgeInsets.only(bottom: AppSpacing.sm),
      decoration: BoxDecoration(
        color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
        borderRadius: BorderRadius.circular(AppRadius.lg),
        border: Border.all(
          color: isDark ? AppColors.starAmber.withValues(alpha: 0.35) : AppColors.starAmber.withValues(alpha: 0.5),
          width: 1.5,
        ),
        boxShadow: [
          BoxShadow(
            color: AppColors.starAmber.withValues(alpha: isDark ? 0.08 : 0.06),
            blurRadius: 10,
            offset: const Offset(0, 3),
          ),
        ],
      ),
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          onTap: () => context.push(
            AppRoutes.userRequirementDetailsScreen,
            extra: {'id': req['id']},
          ),
          borderRadius: BorderRadius.circular(AppRadius.lg),
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.md),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Top Header: Vehicle Type & Scheduled Badge
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.all(6),
                          decoration: BoxDecoration(
                            color: AppColors.starAmber.withValues(alpha: 0.15),
                            borderRadius: BorderRadius.circular(AppRadius.sm),
                          ),
                          child: const Icon(Icons.directions_car_filled_outlined, size: 16, color: AppColors.starAmber),
                        ),
                        const SizedBox(width: 8),
                        Text(
                          '$vehicle • $qty Vehicle${qty > 1 ? "s" : ""}',
                          style: AppTypography.h4(
                            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ],
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: AppColors.starAmber.withValues(alpha: 0.18),
                        borderRadius: BorderRadius.circular(AppRadius.pill),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(Icons.schedule_rounded, size: 12, color: AppColors.starAmber),
                          const SizedBox(width: 4),
                          Text(
                            'SCHEDULED',
                            style: TextStyle(
                              color: isDark ? const Color(0xFFFDE047) : const Color(0xFFB45309),
                              fontSize: 10,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 0.5,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),

                const SizedBox(height: AppSpacing.sm),

                // Route details
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Column(
                      children: [
                        const Icon(Icons.circle, size: 8, color: AppColors.success),
                        Container(
                          width: 1,
                          height: 18,
                          color: isDark ? AppColors.borderDark : AppColors.borderLight,
                          margin: const EdgeInsets.symmetric(vertical: 2),
                        ),
                        const Icon(Icons.square, size: 8, color: AppColors.error),
                      ],
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Pickup: $pickup',
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                            ),
                          ),
                          const SizedBox(height: 8),
                          Text(
                            'Drop: $drop',
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w500,
                              color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),

                const SizedBox(height: AppSpacing.sm),

                // Scheduled timing pill
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: isDark ? AppColors.slate800 : AppColors.slate100,
                    borderRadius: BorderRadius.circular(AppRadius.md),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.access_time_filled, size: 14, color: AppColors.primary),
                      const SizedBox(width: 6),
                      Text(
                        'Pickup: $formattedTime',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                        ),
                      ),
                    ],
                  ),
                ),

                const SizedBox(height: 8),

                // Prominent Status Callout matching user's exact specification
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(AppSpacing.sm),
                  decoration: BoxDecoration(
                    color: isDark ? const Color(0xFF2A2213) : const Color(0xFFFFFBEB),
                    borderRadius: BorderRadius.circular(AppRadius.md),
                    border: Border.all(
                      color: isDark ? const Color(0xFF78350F) : const Color(0xFFFDE68A),
                    ),
                  ),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Icon(Icons.alarm_on_rounded, size: 16, color: AppColors.starAmber),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          'This ride is scheduled for this timing. We will notify you before 30 seconds for dispatching the rides.',
                          style: TextStyle(
                            fontSize: 11,
                            height: 1.35,
                            fontWeight: FontWeight.w600,
                            color: isDark ? const Color(0xFFFDE047) : const Color(0xFFB45309),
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
      ),
    );
  }
}

