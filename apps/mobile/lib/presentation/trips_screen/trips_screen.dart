import 'dart:async';

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../core/utils/app_toast.dart';
import '../../routes/app_routes.dart';
import '../../services/auth_service.dart';
import '../../services/driver_service.dart';
import '../../shared/theme/app_colors.dart';
import '../../shared/theme/app_radius.dart';
import '../../shared/theme/app_spacing.dart';
import '../../shared/theme/app_typography.dart';
import '../../services/language_service.dart';
import '../home_screen/widgets/driver_trip_logs_section.dart';

class TripsScreen extends StatefulWidget {
  const TripsScreen({super.key});

  @override
  State<TripsScreen> createState() => _TripsScreenState();
}

class _TripsScreenState extends State<TripsScreen> with WidgetsBindingObserver {
  static const int _pageSize = 20;

  final ScrollController _scrollController = ScrollController();
  final TextEditingController _searchController = TextEditingController();
  List<Map<String, dynamic>> _allTrips = [];
  String _selectedStatus = 'ALL';
  String _searchQuery = '';
  StreamSubscription<Map<String, dynamic>>? _tripSubscription;
  bool _isLoading = true;
  bool _isLoadingMore = false;
  bool _hasMore = true;
  bool _isFetching = false;
  int _page = 0;
  String? _errorMessage;
  String? _loadMoreError;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _scrollController.addListener(_onScroll);
    unawaited(_loadTrips(forceRefresh: true));
    _tripSubscription = DriverService.instance.tripEventsStream.listen((_) {
      if (mounted) {
        unawaited(_loadTrips(forceRefresh: true, silent: true));
      }
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _scrollController
      ..removeListener(_onScroll)
      ..dispose();
    _searchController.dispose();
    _tripSubscription?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      unawaited(_loadTrips(forceRefresh: true, silent: true));
    }
  }

  void _onScroll() {
    if (!_scrollController.hasClients || _isLoadingMore || !_hasMore) return;
    if (_scrollController.position.extentAfter < 300) {
      unawaited(_loadTrips(loadMore: true));
    }
  }

  Future<void> _loadTrips({
    bool forceRefresh = false,
    bool loadMore = false,
    bool silent = false,
  }) async {
    if (_isFetching || (loadMore && !_hasMore)) return;
    _isFetching = true;
    final requestedPage = loadMore ? _page + 1 : 1;

    if (mounted) {
      setState(() {
        if (loadMore) {
          _isLoadingMore = true;
          _loadMoreError = null;
        } else if (!silent || _allTrips.isEmpty) {
          _isLoading = true;
          _errorMessage = null;
        }
      });
    }

    try {
      final response = await DriverService.instance.getTrips(
        status: _selectedStatus == 'ALL' ? null : _selectedStatus,
        page: requestedPage,
        limit: _pageSize,
        forceRefresh: forceRefresh || loadMore,
      );
      final parsed = response.whereType<Map>().map((trip) => Map<String, dynamic>.from(trip)).toList();

      if (!mounted) return;
      setState(() {
        if (requestedPage == 1) {
          _allTrips = parsed;
        } else {
          final knownIds = _allTrips.map((trip) => trip['id']?.toString()).toSet();
          _allTrips.addAll(
            parsed.where((trip) => !knownIds.contains(trip['id']?.toString())),
          );
        }
        _page = requestedPage;
        _hasMore = response.length >= _pageSize;
        _errorMessage = null;
        _loadMoreError = null;
      });
    } catch (error) {
      if (mounted) {
        setState(() {
          final message = AppToast.cleanErrorMessage(error);
          if (loadMore) {
            _loadMoreError = message;
          } else {
            _errorMessage = message;
          }
        });
      }
    } finally {
      _isFetching = false;
      if (mounted) {
        setState(() {
          _isLoading = false;
          _isLoadingMore = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    context.watch<LanguageProvider>();
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final foreground = isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight;
    final surface = isDark ? AppColors.bgDark : AppColors.bgLight;

    return Scaffold(
      backgroundColor: surface,
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: Column(
              children: [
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
                        icon: Icon(Icons.arrow_back_rounded, color: foreground),
                      ),
                      Expanded(
                        child: Text(
                          context.tr('Trip Logs & History'),
                          style: AppTypography.h2(
                            color: foreground,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                      IconButton(
                        tooltip: context.tr('Refresh trip logs'),
                        onPressed: () => _loadTrips(forceRefresh: true),
                        icon: Icon(Icons.refresh_rounded, color: foreground),
                      ),
                    ],
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(AppSpacing.lg, AppSpacing.sm, AppSpacing.lg, 0),
                  child: Column(
                    children: [
                      TextField(
                        controller: _searchController,
                        onChanged: (v) => setState(() => _searchQuery = v),
                        decoration: InputDecoration(
                          hintText: 'Search trip ID, location, status...',
                          prefixIcon: const Icon(Icons.search_rounded, size: 20),
                          suffixIcon: _searchQuery.isNotEmpty
                              ? IconButton(
                                  icon: const Icon(Icons.close_rounded, size: 18),
                                  onPressed: () {
                                    _searchController.clear();
                                    setState(() => _searchQuery = '');
                                  },
                                )
                              : null,
                          isDense: true,
                          contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(AppRadius.md),
                          ),
                        ),
                      ),
                      const SizedBox(height: AppSpacing.xs),
                      SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: Row(
                          children: const [
                            ('ALL', 'All'),
                            ('ASSIGNED', 'Assigned'),
                            ('ARRIVED', 'Arrived'),
                            ('IN_PROGRESS', 'In Progress'),
                            ('COMPLETED', 'Completed'),
                            ('CANCELLED', 'Cancelled'),
                          ].map((entry) {
                            final selected = _selectedStatus == entry.$1;
                            return Padding(
                              padding: const EdgeInsets.only(right: 6),
                              child: ChoiceChip(
                                label: Text(entry.$2),
                                selected: selected,
                                onSelected: (_) {
                                  setState(() => _selectedStatus = entry.$1);
                                  unawaited(_loadTrips(forceRefresh: true));
                                },
                                visualDensity: VisualDensity.compact,
                              ),
                            );
                          }).toList(),
                        ),
                      ),
                    ],
                  ),
                ),
                Expanded(
                  child: _isLoading && _allTrips.isEmpty
                      ? const Center(child: CircularProgressIndicator())
                      : RefreshIndicator(
                          onRefresh: () => _loadTrips(forceRefresh: true),
                          child: _buildTripList(isDark),
                        ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildTripList(bool isDark) {
    final visibleTrips = DriverTripLogsSection.filterTrips(
      _allTrips,
      statusFilter: _selectedStatus,
      query: _searchQuery,
    );
    if (_errorMessage != null && _allTrips.isEmpty) {
      return ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(AppSpacing.xl),
        children: [
          const SizedBox(height: 100),
          Icon(Icons.cloud_off_rounded, size: 48, color: AppColors.error),
          const SizedBox(height: AppSpacing.md),
          Text(
            context.tr('Could not load trip logs'),
            textAlign: TextAlign.center,
            style: AppTypography.h3(
              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
              fontWeight: FontWeight.bold,
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          Text(
            _errorMessage!,
            textAlign: TextAlign.center,
            style: AppTypography.body(
              color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
            ),
          ),
          const SizedBox(height: AppSpacing.lg),
          Center(
            child: OutlinedButton.icon(
              onPressed: () => _loadTrips(forceRefresh: true),
              icon: const Icon(Icons.refresh_rounded),
              label: Text(context.tr('Try Again')),
            ),
          ),
        ],
      );
    }

    if (visibleTrips.isEmpty) {
      return ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(AppSpacing.xl),
        children: [
          const SizedBox(height: 110),
          Icon(
            Icons.history_rounded,
            size: 56,
            color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
          ),
          const SizedBox(height: AppSpacing.md),
          Text(
            context.tr('No Matching Trips'),
            textAlign: TextAlign.center,
            style: AppTypography.h3(
              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
              fontWeight: FontWeight.bold,
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          Text(
            context.tr('Assigned, active, completed, and cancelled trips will appear here.'),
            textAlign: TextAlign.center,
            style: AppTypography.body(
              color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
            ),
          ),
        ],
      );
    }

    return ListView(
      controller: _scrollController,
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.all(AppSpacing.lg),
      children: [
        Text(
          'Showing ${visibleTrips.length} trip(s)',
          style: AppTypography.caption(
            color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
            fontWeight: FontWeight.bold,
          ),
        ),
        const SizedBox(height: AppSpacing.md),
        if (_errorMessage != null)
          Container(
            margin: const EdgeInsets.only(bottom: AppSpacing.md),
            padding: const EdgeInsets.all(AppSpacing.md),
            decoration: BoxDecoration(
              color: AppColors.error.withValues(alpha: 0.08),
              borderRadius: BorderRadius.circular(AppRadius.md),
            ),
            child: Text(
              _errorMessage!,
              style: AppTypography.caption(color: AppColors.error),
            ),
          ),
        ...visibleTrips.map((trip) => _buildTripCard(trip, isDark)),
        if (_isLoadingMore)
          const Padding(
            padding: EdgeInsets.all(AppSpacing.lg),
            child: Center(child: CircularProgressIndicator()),
          ),
        if (_loadMoreError != null)
          TextButton.icon(
            onPressed: () => _loadTrips(loadMore: true),
            icon: const Icon(Icons.refresh_rounded),
            label: Text(context.tr('Could not load more trips. Tap to retry.')),
          ),
      ],
    );
  }

  Widget _buildTripCard(Map<String, dynamic> trip, bool isDark) {
    final requirement = _asMap(trip['requirement']);
    final pickup = _address(trip['pickupLocation']) ?? _address(requirement['pickupLocation']) ?? trip['pickupAddress']?.toString() ?? context.tr('Pickup Location');
    final drop = _address(trip['dropLocation']) ?? _address(requirement['dropLocation']) ?? trip['dropAddress']?.toString() ?? context.tr('Drop Location');
    final vehicle = (trip['vehicleType'] ?? requirement['vehicleType'] ?? 'Vehicle').toString();
    final completedAt = trip['completedAt']?.toString() ?? trip['updatedAt']?.toString();
    final payout = DriverService.resolveDriverPayoutFormatted(trip);

    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.md),
      child: Material(
        color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
        borderRadius: BorderRadius.circular(AppRadius.lg),
        child: InkWell(
          borderRadius: BorderRadius.circular(AppRadius.lg),
          onTap: () {
            final tripId = (trip['id'] ?? trip['tripId'])?.toString() ?? '';
            if (tripId.isNotEmpty) {
              context.push('/trips/$tripId', extra: trip);
            } else {
              context.push(AppRoutes.tripDetailsScreen, extra: trip);
            }
          },
          child: Container(
            padding: const EdgeInsets.all(AppSpacing.lg),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(AppRadius.lg),
              border: Border.all(
                color: isDark ? AppColors.borderDark : AppColors.borderLight,
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        context.tr('$vehicle Transfer'),
                        style: AppTypography.body(
                          color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ),
                    if (AuthService.instance.currentUser?.isFleetDriver != true)
                      Text(
                        payout,
                        style: AppTypography.body(
                          color: isDark ? AppColors.accentGreen : AppColors.accentGreenDark,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                  ],
                ),
                if (completedAt != null && completedAt.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(
                    _formatDate(completedAt),
                    style: AppTypography.caption(
                      color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                    ),
                  ),
                ],
                const SizedBox(height: AppSpacing.md),
                _routeLine(Icons.circle, AppColors.accentGreenDark, pickup, isDark),
                const SizedBox(height: AppSpacing.sm),
                _routeLine(Icons.location_on_rounded, AppColors.error, drop, isDark),
                const SizedBox(height: AppSpacing.md),
                Row(
                  children: [
                    Icon(
                      (trip['status'] ?? '').toString().toUpperCase() == 'CANCELLED'
                          ? Icons.cancel_rounded
                          : ((trip['status'] ?? '').toString().toUpperCase() == 'COMPLETED'
                              ? Icons.check_circle_rounded
                              : Icons.directions_car_rounded),
                      size: 16,
                      color: (trip['status'] ?? '').toString().toUpperCase() == 'CANCELLED'
                          ? AppColors.error
                          : ((trip['status'] ?? '').toString().toUpperCase() == 'COMPLETED'
                              ? (isDark ? AppColors.accentGreen : AppColors.accentGreenDark)
                              : AppColors.primary),
                    ),
                    const SizedBox(width: AppSpacing.xs),
                    Text(
                      (trip['status'] ?? 'COMPLETED').toString().toUpperCase(),
                      style: AppTypography.caption(
                        color: (trip['status'] ?? '').toString().toUpperCase() == 'CANCELLED'
                            ? AppColors.error
                            : ((trip['status'] ?? '').toString().toUpperCase() == 'COMPLETED'
                                ? (isDark ? AppColors.accentGreen : AppColors.accentGreenDark)
                                : AppColors.primary),
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const Spacer(),
                    Text(
                      context.tr('Details'),
                      style: AppTypography.caption(
                        color: AppColors.primary,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const SizedBox(width: 4),
                    const Icon(Icons.chevron_right_rounded, size: 18, color: AppColors.primary),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _routeLine(IconData icon, Color iconColor, String address, bool isDark) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icon, size: 12, color: iconColor),
        const SizedBox(width: AppSpacing.sm),
        Expanded(
          child: Text(
            address,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: AppTypography.caption(
              color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
            ),
          ),
        ),
      ],
    );
  }

  Map<String, dynamic> _asMap(dynamic value) => value is Map ? Map<String, dynamic>.from(value) : const {};

  String? _address(dynamic location) {
    if (location is! Map) return null;
    final address = (location['address'] ?? location['formattedAddress'] ?? '').toString().trim();
    return address.isEmpty ? null : address;
  }

  String _formatDate(String value) {
    final date = DateTime.tryParse(value);
    if (date == null) return value;
    final local = date.toLocal();
    return '${local.day.toString().padLeft(2, '0')}/${local.month.toString().padLeft(2, '0')}/${local.year}';
  }
}
