import 'package:flutter/material.dart';
import '../../services/auth_service.dart';
import '../../services/driver_service.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_radius.dart';
import '../../theme/app_spacing.dart';
import '../../theme/app_typography.dart';

/// Displays active fleet incentives and progress for a Fleet Driver without any monetary amounts.
class FleetIncentivesScreen extends StatefulWidget {
  final Future<List<Map<String, dynamic>>> Function()? loader;

  const FleetIncentivesScreen({super.key, this.loader});

  @override
  State<FleetIncentivesScreen> createState() => _FleetIncentivesScreenState();
}

class _FleetIncentivesScreenState extends State<FleetIncentivesScreen> {
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _items = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await (widget.loader?.call() ?? DriverService.instance.getMyFleetIncentives());
      if (!mounted) return;
      setState(() {
        _items = list;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString().replaceAll('Exception: ', '');
        _loading = false;
      });
    }
  }

  String _formatDate(dynamic raw) {
    final dt = DateTime.tryParse(raw?.toString() ?? '')?.toLocal();
    if (dt == null) return '--';
    return '${dt.day.toString().padLeft(2, '0')}/${dt.month.toString().padLeft(2, '0')}/${dt.year}';
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final fleetName = AuthService.instance.currentUser?.fleetName ?? 'Your Fleet';

    return Scaffold(
      backgroundColor: isDark ? AppColors.bgDark : AppColors.bgLight,
      appBar: AppBar(
        title: const Text('Fleet Goals & Incentives'),
        backgroundColor: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
        foregroundColor: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
        elevation: 0,
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null
                ? ListView(
                    padding: const EdgeInsets.all(AppSpacing.xl),
                    children: [
                      Text(_error!, style: AppTypography.body(color: AppColors.error)),
                      const SizedBox(height: AppSpacing.md),
                      ElevatedButton(onPressed: _load, child: const Text('Retry')),
                    ],
                  )
                : _items.isEmpty
                    ? ListView(
                        padding: const EdgeInsets.all(AppSpacing.xl),
                        children: [
                          Container(
                            padding: const EdgeInsets.all(AppSpacing.xl),
                            decoration: BoxDecoration(
                              color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                              borderRadius: BorderRadius.circular(AppRadius.lg),
                              border: Border.all(
                                color: isDark ? AppColors.borderDark : AppColors.borderLight,
                              ),
                            ),
                            child: Column(
                              children: [
                                const Icon(Icons.flag_outlined, size: 42, color: AppColors.primary),
                                const SizedBox(height: AppSpacing.md),
                                Text(
                                  'No active fleet goals',
                                  style: AppTypography.h3(
                                    color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                const SizedBox(height: 6),
                                Text(
                                  'When $fleetName publishes trip or active-hour goals, your live progress will appear here.',
                                  textAlign: TextAlign.center,
                                  style: AppTypography.caption(
                                    color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      )
                    : ListView.separated(
                        padding: const EdgeInsets.all(AppSpacing.lg),
                        itemCount: _items.length,
                        separatorBuilder: (_, __) => const SizedBox(height: AppSpacing.md),
                        itemBuilder: (context, index) {
                          final inc = _items[index];
                          final type = (inc['type'] ?? 'TARGET_BASED').toString();
                          final isTarget = type == 'TARGET_BASED';
                          final prog = inc['progress'] is Map
                              ? Map<String, dynamic>.from(inc['progress'] as Map)
                              : <String, dynamic>{};
                          final completedCount = (prog['completedCount'] as num?)?.toInt() ?? 0;
                          final activeMinutes = (prog['activeMinutes'] as num?)?.toInt() ?? 0;
                          final targetTrips = (inc['targetTrips'] as num?)?.toInt() ?? 0;
                          final reqMinutes = (inc['requiredDurationMinutes'] as num?)?.toInt() ?? 0;
                          final qualified = prog['qualified'] == true;
                          final goalTotal = isTarget ? targetTrips : reqMinutes;
                          final currentVal = isTarget ? completedCount : activeMinutes;
                          final pct = goalTotal > 0 ? (currentVal / goalTotal).clamp(0.0, 1.0) : 0.0;

                          return Container(
                            padding: const EdgeInsets.all(AppSpacing.lg),
                            decoration: BoxDecoration(
                              color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                              borderRadius: BorderRadius.circular(AppRadius.lg),
                              border: Border.all(
                                color: qualified
                                    ? AppColors.accentGreen.withValues(alpha: 0.5)
                                    : (isDark ? AppColors.borderDark : AppColors.borderLight),
                              ),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    Expanded(
                                      child: Text(
                                        (inc['name'] ?? 'Fleet Goal').toString(),
                                        style: AppTypography.h4(
                                          color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),
                                    ),
                                    Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                                      decoration: BoxDecoration(
                                        color: (qualified ? AppColors.accentGreen : AppColors.primary)
                                            .withValues(alpha: 0.14),
                                        borderRadius: BorderRadius.circular(AppRadius.full),
                                      ),
                                      child: Text(
                                        qualified ? 'Qualified' : 'In Progress',
                                        style: TextStyle(
                                          fontSize: 11,
                                          fontWeight: FontWeight.w700,
                                          color: qualified ? AppColors.accentGreen : AppColors.primary,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 6),
                                Text(
                                  isTarget
                                      ? 'Target: Complete $targetTrips trips'
                                      : 'Time Goal: $reqMinutes active mins${inc['timeWindowStart'] != null ? ' (${inc['timeWindowStart']} - ${inc['timeWindowEnd'] ?? ''})' : ''}',
                                  style: AppTypography.caption(
                                    color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                                  ),
                                ),
                                const SizedBox(height: 10),
                                ClipRRect(
                                  borderRadius: BorderRadius.circular(AppRadius.full),
                                  child: LinearProgressIndicator(
                                    value: pct,
                                    minHeight: 8,
                                    backgroundColor: isDark ? AppColors.slate800 : AppColors.slate100,
                                    valueColor: AlwaysStoppedAnimation<Color>(
                                      qualified ? AppColors.accentGreen : AppColors.primary,
                                    ),
                                  ),
                                ),
                                const SizedBox(height: 8),
                                Row(
                                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                  children: [
                                    Text(
                                      isTarget
                                          ? '$completedCount / $targetTrips trips'
                                          : '$activeMinutes / $reqMinutes mins',
                                      style: TextStyle(
                                        fontSize: 12,
                                        fontWeight: FontWeight.w700,
                                        color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                      ),
                                    ),
                                    Text(
                                      'Valid: ${_formatDate(inc['startsAt'])} – ${_formatDate(inc['endsAt'])}',
                                      style: AppTypography.caption(
                                        color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          );
                        },
                      ),
      ),
    );
  }
}
