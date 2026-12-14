import 'dart:async';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../../routes/app_routes.dart';
import '../../services/auth_service.dart';
import '../../services/driver_service.dart';
import '../../services/global_dispatch_overlay_service.dart';
import '../../services/language_service.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_radius.dart';
import '../../theme/app_spacing.dart';
import '../../theme/app_typography.dart';
import '../../shared/widgets/app_adaptive_skeleton.dart';

/// Screen 1: Main Earnings dashboard matching exact design mockup with live backend wallet metrics
/// and rate-card based trip payout calculations.
class EarningsScreen extends StatefulWidget {
  const EarningsScreen({super.key});

  @override
  State<EarningsScreen> createState() => _EarningsScreenState();
}

class _EarningsScreenState extends State<EarningsScreen> {
  bool _showBalance = true;
  bool _isLoading = true;
  Map<String, dynamic> _walletSummary = {
    'walletBalance': 0.0,
    'totalEarned': 0.0,
    'totalWithdrawn': 0.0,
    'pendingSettlements': 0.0,
    'recentLedgerEntries': [],
  };
  int _tripsTotal = 0;
  int _tripsCompleted = 0;
  int _tripsCancelled = 0;
  double _thisWeekEarned = 0.0;
  Map<int, double> _weekdayEarnings = {1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0};
  StreamSubscription<Map<String, dynamic>>? _tripRealtimeSub;
  StreamSubscription<Map<String, dynamic>>? _notifSub;

  @override
  void initState() {
    super.initState();
    _loadWalletData();
    _tripRealtimeSub =
        GlobalDispatchOverlayService.instance.tripRealtimeStream.listen((evt) {
      if (mounted) {
        unawaited(_loadWalletData(silent: true));
      }
    });
    _notifSub = GlobalDispatchOverlayService.instance.notificationEventsStream
        .listen((_) {
      if (mounted) {
        unawaited(_loadWalletData(silent: true));
      }
    });
  }

  @override
  void dispose() {
    _tripRealtimeSub?.cancel();
    _notifSub?.cancel();
    super.dispose();
  }

  Future<void> _loadWalletData({bool silent = false}) async {
    if (!silent) {
      setState(() => _isLoading = true);
    }
    try {
      await AuthService.instance.ensureAuthenticatedSession(role: 'DRIVER');

      final summary = await DriverService.instance.getWalletSummary(forceRefresh: true);
      final trips = await DriverService.instance.getTrips(forceRefresh: true);

      int completed = 0;
      int cancelled = 0;
      double weekTotal = 0.0;
      final Map<int, double> weekdayMap = {1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0};

      for (final t in trips) {
        final st = (t['status'] ?? '').toString().toUpperCase();
        if (st == 'COMPLETED') {
          completed++;
          final fare = (t['fare'] is num) ? (t['fare'] as num).toDouble() : (double.tryParse(t['fare']?.toString() ?? '0') ?? 0.0);
          weekTotal += fare;

          final dateStr = t['createdAt'] ?? t['dropoffTime'] ?? t['pickupTime'];
          if (dateStr != null) {
            try {
              final d = DateTime.parse(dateStr.toString());
              weekdayMap[d.weekday] = (weekdayMap[d.weekday] ?? 0) + fare;
            } catch (_) {}
          }
        }
        if (st == 'CANCELLED') cancelled++;
      }

      if (mounted) {
        setState(() {
          if (summary is Map) {
            _walletSummary = Map<String, dynamic>.from(summary);
          }
          _tripsTotal = trips.length;
          _tripsCompleted = completed;
          _tripsCancelled = cancelled;
          final totalEarnedFromWallet = (_walletSummary['totalEarned'] is num)
              ? (_walletSummary['totalEarned'] as num).toDouble()
              : (double.tryParse(_walletSummary['totalEarned']?.toString() ?? '0') ?? 0.0);
          _thisWeekEarned = weekTotal > 0 ? weekTotal : totalEarnedFromWallet;
          _weekdayEarnings = weekdayMap;
        });
      }
    } catch (e) {
      debugPrint('Error loading earnings: $e');
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final balance = (_walletSummary['walletBalance'] ?? 0.0);
    final totalEarned = (_walletSummary['totalEarned'] ?? 0.0);
    final totalWithdrawn = (_walletSummary['totalWithdrawn'] ?? 0.0);
    final num pendingRaw = _walletSummary['pendingSettlements'] as num? ?? 0.0;
    final double pendingPayout = pendingRaw.toDouble();

    return Scaffold(
      backgroundColor: isDark ? AppColors.bgDark : AppColors.bgLight,
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: Column(
              children: [
                // ── App Header ───────────────────────────────────────────────
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.lg,
                    vertical: AppSpacing.md,
                  ),
                  decoration: BoxDecoration(
                    color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                    border: Border(
                      bottom: BorderSide(
                        color: isDark ? AppColors.borderDark : AppColors.borderLight,
                      ),
                    ),
                  ),
                  child: Row(
                    children: [
                      IconButton(
                        tooltip: context.tr('Back'),
                        onPressed: () {
                          if (context.canPop()) {
                            context.pop();
                          } else {
                            context.go(AppRoutes.profileScreen);
                          }
                        },
                        icon: Icon(
                          Icons.arrow_back_rounded,
                          color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                        ),
                      ),
                      Expanded(
                        child: Text(
                          context.tr('Earnings'),
                          style: AppTypography.h2(
                            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                      IconButton(
                        onPressed: () => context.push(AppRoutes.notificationsFeedScreen),
                        icon: Icon(
                          Icons.notifications_none_rounded,
                          color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                        ),
                      ),
                    ],
                  ),
                ),

                // ── Scrollable Content ───────────────────────────────────────
                Expanded(
                  child: AdaptiveSkeleton(
                    isLoading: _isLoading,
                    child: RefreshIndicator(
                      onRefresh: _loadWalletData,
                      child: ListView(
                        physics: const AlwaysScrollableScrollPhysics(),
                        padding: const EdgeInsets.all(AppSpacing.lg),
                        children: [
                          // ── Available Balance Purple Hero Card ─────────────────
                          Container(
                            padding: const EdgeInsets.all(AppSpacing.xl),
                            decoration: BoxDecoration(
                              gradient: const LinearGradient(
                                colors: [AppColors.primary, AppColors.primaryHover],
                                begin: Alignment.topLeft,
                                end: Alignment.bottomRight,
                              ),
                              borderRadius: BorderRadius.circular(AppRadius.xl),
                              boxShadow: [
                                BoxShadow(
                                  color: AppColors.primary.withValues(alpha: 0.35),
                                  blurRadius: 12,
                                  offset: const Offset(0, 4),
                                ),
                              ],
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                  children: [
                                    Text(
                                      context.tr('Available Balance'),
                                      style: AppTypography.caption(
                                        color: Colors.white.withValues(alpha: 0.8),
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                    if (pendingPayout > 0)
                                      Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                        decoration: BoxDecoration(
                                          color: Colors.amber.withValues(alpha: 0.25),
                                          borderRadius: BorderRadius.circular(AppRadius.full),
                                          border: Border.all(color: Colors.amber.withValues(alpha: 0.5)),
                                        ),
                                        child: Row(
                                          mainAxisSize: MainAxisSize.min,
                                          children: [
                                            const Icon(Icons.hourglass_top_rounded, color: Colors.amberAccent, size: 12),
                                            const SizedBox(width: 4),
                                            Text(
                                              '₹${pendingPayout.toStringAsFixed(0)} in payout',
                                              style: const TextStyle(
                                                color: Colors.white,
                                                fontSize: 10.5,
                                                fontWeight: FontWeight.bold,
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                  ],
                                ),
                                const SizedBox(height: 6),
                                Row(
                                  children: [
                                    Text(
                                      _showBalance ? '₹${balance.toString()}' : '••••••',
                                      style: AppTypography.h1(
                                        color: Colors.white,
                                        fontWeight: FontWeight.bold,
                                      ).copyWith(fontSize: 32),
                                    ),
                                    const SizedBox(width: 10),
                                    GestureDetector(
                                      onTap: () => setState(() => _showBalance = !_showBalance),
                                      child: Icon(
                                        _showBalance ? Icons.visibility_outlined : Icons.visibility_off_outlined,
                                        color: Colors.white.withValues(alpha: 0.9),
                                        size: 20,
                                      ),
                                    ),
                                  ],
                                ),
                                if (pendingPayout > 0) ...[
                                  const SizedBox(height: AppSpacing.md),
                                  InkWell(
                                    onTap: () => context.push(AppRoutes.earningsWithdrawalDetailsScreen),
                                    borderRadius: BorderRadius.circular(AppRadius.md),
                                    child: Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                                      decoration: BoxDecoration(
                                        color: Colors.black.withValues(alpha: 0.18),
                                        borderRadius: BorderRadius.circular(AppRadius.md),
                                        border: Border.all(color: Colors.white.withValues(alpha: 0.2)),
                                      ),
                                      child: Row(
                                        children: [
                                          const Icon(Icons.hourglass_top_rounded, color: Colors.amberAccent, size: 15),
                                          const SizedBox(width: 8),
                                          Expanded(
                                            child: Text(
                                              context.tr('₹${pendingPayout.toStringAsFixed(0)} payout is processing to your bank'),
                                              style: const TextStyle(
                                                color: Colors.white,
                                                fontSize: 11.5,
                                                fontWeight: FontWeight.w500,
                                              ),
                                            ),
                                          ),
                                          const SizedBox(width: 6),
                                          Text(
                                            context.tr('TRACK >'),
                                            style: const TextStyle(
                                              color: Colors.amberAccent,
                                              fontSize: 11,
                                              fontWeight: FontWeight.bold,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ),
                                ],
                                const SizedBox(height: AppSpacing.lg),
                                Row(
                                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                  children: [
                                    Text(
                                      context.tr('Min withdrawal: ₹1,000'),
                                      style: AppTypography.caption(
                                        color: Colors.white.withValues(alpha: 0.9),
                                        fontWeight: FontWeight.w500,
                                      ),
                                    ),
                                    ElevatedButton(
                                      onPressed: () {
                                        if (balance >= 1000) {
                                          context.push(AppRoutes.earningsWithdrawScreen);
                                        } else if (pendingPayout > 0) {
                                          context.push(AppRoutes.earningsWithdrawalDetailsScreen);
                                        } else {
                                          context.push(AppRoutes.earningsWithdrawScreen);
                                        }
                                      },
                                      style: ElevatedButton.styleFrom(
                                        backgroundColor: Colors.white,
                                        foregroundColor: AppColors.primaryHover,
                                        elevation: 0,
                                        shape: RoundedRectangleBorder(
                                          borderRadius: BorderRadius.circular(AppRadius.md),
                                        ),
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 16,
                                          vertical: 10,
                                        ),
                                      ),
                                      child: Text(
                                        pendingPayout > 0 && balance < 1000
                                            ? context.tr('TRACK PAYOUT')
                                            : context.tr('WITHDRAW NOW'),
                                        style: AppTypography.caption(
                                          color: AppColors.primaryHover,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(height: AppSpacing.xl),

                          // ── "This Week" Chart Card ─────────────────────────────
                          Container(
                            padding: const EdgeInsets.all(AppSpacing.lg),
                            decoration: BoxDecoration(
                              color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                              borderRadius: BorderRadius.circular(AppRadius.lg),
                              border: Border.all(
                                color: isDark ? AppColors.borderDark : AppColors.borderLight,
                              ),
                              boxShadow: [
                                BoxShadow(
                                  color: Colors.black.withValues(alpha: isDark ? 0.2 : 0.03),
                                  blurRadius: 4,
                                  offset: const Offset(0, 2),
                                ),
                              ],
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                  children: [
                                    Text(
                                      context.tr('This Week'),
                                      style: AppTypography.caption(
                                        color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                    Container(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 8,
                                        vertical: 2,
                                      ),
                                      decoration: BoxDecoration(
                                        color: AppColors.accentGreenDark.withValues(alpha: isDark ? 0.18 : 0.12),
                                        borderRadius: BorderRadius.circular(AppRadius.full),
                                      ),
                                      child: Text(
                                        _thisWeekEarned > 0 ? context.tr('Live Balance') : context.tr('Current Period'),
                                        style: AppTypography.caption(
                                          color: isDark ? AppColors.accentGreen : AppColors.accentGreenDark,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  '₹${_thisWeekEarned.toStringAsFixed(0)}',
                                  style: AppTypography.h1(
                                    color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                const SizedBox(height: AppSpacing.xl),

                                // Weekly Bar Chart Visualization
                                Row(
                                  mainAxisAlignment: MainAxisAlignment.spaceAround,
                                  crossAxisAlignment: CrossAxisAlignment.end,
                                  children: [
                                    _buildBarColumn(context.tr('Mon'), _getBarHeight(1), isHigh: DateTime.now().weekday == 1, isDark: isDark),
                                    _buildBarColumn(context.tr('Tue'), _getBarHeight(2), isHigh: DateTime.now().weekday == 2, isDark: isDark),
                                    _buildBarColumn(context.tr('Wed'), _getBarHeight(3), isHigh: DateTime.now().weekday == 3, isDark: isDark),
                                    _buildBarColumn(context.tr('Thu'), _getBarHeight(4), isHigh: DateTime.now().weekday == 4, isDark: isDark),
                                    _buildBarColumn(context.tr('Fri'), _getBarHeight(5), isHigh: DateTime.now().weekday == 5, isDark: isDark),
                                    _buildBarColumn(context.tr('Sat'), _getBarHeight(6), isHigh: DateTime.now().weekday == 6, isDark: isDark),
                                    _buildBarColumn(context.tr('Sun'), _getBarHeight(7), isHigh: DateTime.now().weekday == 7, isDark: isDark),
                                  ],
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(height: AppSpacing.lg),

                          // ── Trips Summary Count Grid ───────────────────────────
                          Row(
                            children: [
                              Expanded(
                                child: _buildCountCard(
                                  title: context.tr('Trips'),
                                  count: '$_tripsTotal',
                                  icon: Icons.directions_car_outlined,
                                  color: AppColors.primary,
                                  isDark: isDark,
                                ),
                              ),
                              const SizedBox(width: AppSpacing.md),
                              Expanded(
                                child: _buildCountCard(
                                  title: context.tr('Completed'),
                                  count: '$_tripsCompleted',
                                  icon: Icons.check_circle_outline,
                                  color: isDark ? AppColors.accentGreen : AppColors.accentGreenDark,
                                  isDark: isDark,
                                ),
                              ),
                              const SizedBox(width: AppSpacing.md),
                              Expanded(
                                child: _buildCountCard(
                                  title: context.tr('Cancelled'),
                                  count: '$_tripsCancelled',
                                  icon: Icons.cancel_outlined,
                                  color: AppColors.error,
                                  isDark: isDark,
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: AppSpacing.xl),

                          // ── Financial Summary Breakdown Card ───────────────────
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                context.tr('Summary'),
                                style: AppTypography.h3(
                                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              GestureDetector(
                                onTap: () => context.push(AppRoutes.earningsTransactionsScreen),
                                child: Text(
                                  context.tr('View Transactions'),
                                  style: AppTypography.caption(
                                    color: isDark ? AppColors.primaryLight : AppColors.primary,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: AppSpacing.md),

                          Container(
                            decoration: BoxDecoration(
                              color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                              borderRadius: BorderRadius.circular(AppRadius.lg),
                              border: Border.all(
                                color: isDark ? AppColors.borderDark : AppColors.borderLight,
                              ),
                            ),
                            child: Column(
                              children: [
                                _buildSummaryRow(
                                  icon: Icons.account_balance_wallet_outlined,
                                  label: 'Total Earnings',
                                  value: '₹$totalEarned',
                                  valueColor: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                  isDark: isDark,
                                ),
                                if (pendingPayout > 0) ...[
                                  Divider(
                                    height: 1,
                                    color: isDark ? AppColors.borderDark : AppColors.borderLight,
                                  ),
                                  _buildSummaryRow(
                                    icon: Icons.hourglass_top_rounded,
                                    label: 'Payout in Progress',
                                    value: '₹${pendingPayout.toStringAsFixed(0)}',
                                    valueColor: isDark ? const Color(0xFFFCD34D) : const Color(0xFFD97706),
                                    onTap: () => context.push(AppRoutes.earningsWithdrawalDetailsScreen),
                                    isDark: isDark,
                                  ),
                                ],
                                Divider(
                                  height: 1,
                                  color: isDark ? AppColors.borderDark : AppColors.borderLight,
                                ),
                                _buildSummaryRow(
                                  icon: Icons.emoji_events_outlined,
                                  label: 'Incentives',
                                  value: '₹0',
                                  valueColor: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                  isDark: isDark,
                                ),
                                Divider(
                                  height: 1,
                                  color: isDark ? AppColors.borderDark : AppColors.borderLight,
                                ),
                                _buildSummaryRow(
                                  icon: Icons.unarchive_outlined,
                                  label: 'Settled Payouts',
                                  value: '-₹$totalWithdrawn',
                                  valueColor: AppColors.error,
                                  onTap: () => context.push(AppRoutes.earningsWithdrawalDetailsScreen),
                                  isDark: isDark,
                                ),
                              ],
                            ),
                          ),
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

  double _getBarHeight(int weekday) {
    final maxVal = _weekdayEarnings.values.fold<double>(0.0, (max, v) => v > max ? v : max);
    if (maxVal <= 0) return 25.0;
    final val = _weekdayEarnings[weekday] ?? 0.0;
    return 15.0 + (val / maxVal) * 75.0;
  }

  Widget _buildBarColumn(String label, double heightRatio, {bool isHigh = false, required bool isDark}) {
    return Column(
      children: [
        Container(
          width: 14,
          height: heightRatio,
          decoration: BoxDecoration(
            color: isHigh ? AppColors.primary : (isDark ? AppColors.primary.withValues(alpha: 0.25) : AppColors.primaryLight.withValues(alpha: 0.35)),
            borderRadius: BorderRadius.circular(AppRadius.xs),
          ),
        ),
        const SizedBox(height: 6),
        Text(
          label,
          style: AppTypography.caption(
            color: isHigh ? (isDark ? AppColors.primaryLight : AppColors.primary) : (isDark ? AppColors.textMutedDark : AppColors.textMutedLight),
            fontWeight: isHigh ? FontWeight.bold : FontWeight.w500,
          ),
        ),
      ],
    );
  }

  Widget _buildCountCard({
    required String title,
    required String count,
    required IconData icon,
    required Color color,
    required bool isDark,
  }) {
    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
        borderRadius: BorderRadius.circular(AppRadius.md),
        border: Border.all(
          color: isDark ? AppColors.borderDark : AppColors.borderLight,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                title,
                style: AppTypography.caption(
                  color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                ),
              ),
              Icon(icon, size: 16, color: color),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            count,
            style: AppTypography.h2(
              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
              fontWeight: FontWeight.bold,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildSummaryRow({
    required IconData icon,
    required String label,
    required String value,
    required Color valueColor,
    VoidCallback? onTap,
    required bool isDark,
  }) {
    return ListTile(
      onTap: onTap,
      leading: Icon(
        icon,
        size: 20,
        color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
      ),
      title: Text(
        context.tr(label),
        style: AppTypography.body(
          color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
          fontWeight: FontWeight.w500,
        ),
      ),
      trailing: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            value,
            style: AppTypography.body(
              color: valueColor,
              fontWeight: FontWeight.bold,
            ),
          ),
          if (onTap != null) ...[
            const SizedBox(width: 4),
            Icon(
              Icons.chevron_right,
              size: 16,
              color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
            ),
          ],
        ],
      ),
    );
  }
}
