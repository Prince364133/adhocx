import 'package:flutter/material.dart';
import '../../../services/driver_service.dart';
import '../../../theme/app_colors.dart';
import '../../../theme/app_radius.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';

/// Reusable Driver Trip Logs & Status Updates section with search, status
/// filter chips, color-coded status badges, and tap-to-open trip details.
class DriverTripLogsSection extends StatefulWidget {
  final List<Map<String, dynamic>> trips;
  final bool isFleetDriver;
  final ValueChanged<Map<String, dynamic>> onTripTap;
  final VoidCallback? onViewAllTap;
  final int maxItems;

  const DriverTripLogsSection({
    super.key,
    required this.trips,
    required this.isFleetDriver,
    required this.onTripTap,
    this.onViewAllTap,
    this.maxItems = 15,
  });

  /// Pure filter helper exposed for unit/widget testing.
  static List<Map<String, dynamic>> filterTrips(
    List<Map<String, dynamic>> trips, {
    required String statusFilter,
    required String query,
  }) {
    final normalizedStatus = statusFilter.trim().toUpperCase();
    final q = query.trim().toLowerCase();

    return trips.where((trip) {
      final rawStatus = (trip['status'] ?? '').toString().toUpperCase();
      if (normalizedStatus.isNotEmpty && normalizedStatus != 'ALL') {
        if (normalizedStatus == 'IN_PROGRESS') {
          if (rawStatus != 'IN_PROGRESS' && rawStatus != 'STARTED') return false;
        } else if (normalizedStatus == 'ASSIGNED') {
          if (rawStatus != 'ASSIGNED' && rawStatus != 'DRIVER_ASSIGNED') return false;
        } else if (rawStatus != normalizedStatus) {
          return false;
        }
      }

      if (q.isEmpty) return true;
      final req = trip['requirement'] is Map ? trip['requirement'] as Map : const {};
      final vendor = (trip['vendor'] is Map ? trip['vendor'] : req['vendor']) as Map? ?? const {};
      final haystack = [
        trip['id'],
        trip['tripId'],
        rawStatus,
        trip['pickupAddress'],
        (trip['pickupLocation'] is Map ? trip['pickupLocation']['address'] : null),
        req['pickupAddress'],
        trip['dropAddress'],
        (trip['dropLocation'] is Map ? trip['dropLocation']['address'] : null),
        req['dropAddress'],
        trip['vehicleType'],
        req['vehicleType'],
        vendor['organizationName'],
        vendor['fullName'],
        trip['cancellationReason'],
        trip['cancelledByRole'],
      ].where((e) => e != null).map((e) => e.toString().toLowerCase()).join(' ');

      return haystack.contains(q);
    }).toList();
  }

  @override
  State<DriverTripLogsSection> createState() => _DriverTripLogsSectionState();
}

class _DriverTripLogsSectionState extends State<DriverTripLogsSection> {
  static const List<({String key, String label})> _statusFilters = [
    (key: 'ALL', label: 'All'),
    (key: 'ASSIGNED', label: 'Assigned'),
    (key: 'ARRIVED', label: 'Arrived'),
    (key: 'IN_PROGRESS', label: 'In Progress'),
    (key: 'COMPLETED', label: 'Completed'),
    (key: 'CANCELLED', label: 'Cancelled'),
    (key: 'NO_SHOW', label: 'No Show'),
  ];

  final TextEditingController _searchController = TextEditingController();
  String _selectedStatus = 'ALL';
  String _searchQuery = '';

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  ({Color color, String label, IconData icon}) _statusStyle(String rawStatus) {
    switch (rawStatus.toUpperCase()) {
      case 'COMPLETED':
        return (color: AppColors.accentGreenDark, label: 'COMPLETED', icon: Icons.check_circle_rounded);
      case 'CANCELLED':
        return (color: AppColors.error, label: 'CANCELLED', icon: Icons.cancel_rounded);
      case 'NO_SHOW':
        return (color: AppColors.warning, label: 'NO SHOW', icon: Icons.person_off_rounded);
      case 'IN_PROGRESS':
      case 'STARTED':
        return (color: AppColors.primary, label: 'IN PROGRESS', icon: Icons.directions_car_rounded);
      case 'ARRIVED':
        return (color: AppColors.accentBlue, label: 'ARRIVED', icon: Icons.place_rounded);
      case 'ASSIGNED':
      case 'DRIVER_ASSIGNED':
        return (color: AppColors.warning, label: 'ASSIGNED', icon: Icons.assignment_turned_in_rounded);
      default:
        return (color: AppColors.slate600, label: rawStatus.isEmpty ? 'UNKNOWN' : rawStatus, icon: Icons.info_outline_rounded);
    }
  }

  String _resolveAddress(Map<String, dynamic> trip, bool isPickup) {
    final req = trip['requirement'] is Map ? trip['requirement'] as Map : const {};
    final locKey = isPickup ? 'pickupLocation' : 'dropLocation';
    final addrKey = isPickup ? 'pickupAddress' : 'dropAddress';
    final candidates = [
      trip[locKey] is Map ? trip[locKey]['address'] : null,
      trip[addrKey],
      req[locKey] is Map ? req[locKey]['address'] : null,
      req[addrKey],
    ];
    for (final c in candidates) {
      final s = c?.toString().trim() ?? '';
      if (s.isNotEmpty && s.toLowerCase() != 'null') return s;
    }
    return isPickup ? 'Pickup Location' : 'Drop Location';
  }

  String _formatShortDate(dynamic raw) {
    if (raw == null) return '';
    final dt = DateTime.tryParse(raw.toString())?.toLocal();
    if (dt == null) return '';
    final hh = dt.hour.toString().padLeft(2, '0');
    final mm = dt.minute.toString().padLeft(2, '0');
    return '${dt.day.toString().padLeft(2, '0')}/${dt.month.toString().padLeft(2, '0')} • $hh:$mm';
  }

  String _statusUpdateSubtitle(Map<String, dynamic> trip, String status) {
    switch (status) {
      case 'CANCELLED':
        final by = trip['cancelledByRole']?.toString().trim();
        final reason = trip['cancellationReason']?.toString().trim();
        if (by != null && by.isNotEmpty) {
          return reason != null && reason.isNotEmpty
              ? 'Cancelled by $by • $reason'
              : 'Cancelled by $by';
        }
        return reason != null && reason.isNotEmpty ? reason : 'Trip cancelled';
      case 'COMPLETED':
        return 'Completed & recorded in ledger';
      case 'IN_PROGRESS':
      case 'STARTED':
        return 'Trip currently in progress';
      case 'ARRIVED':
        return 'Driver arrived at pickup location';
      case 'ASSIGNED':
      case 'DRIVER_ASSIGNED':
        return 'Assigned — proceed to pickup';
      default:
        return 'Tap to view trip details';
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final filtered = DriverTripLogsSection.filterTrips(
      widget.trips,
      statusFilter: _selectedStatus,
      query: _searchQuery,
    );
    final visibleTrips = filtered.take(widget.maxItems).toList();

    return Container(
      padding: const EdgeInsets.all(AppSpacing.lg),
      decoration: BoxDecoration(
        color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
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
                  'Trip Logs & Status Updates',
                  style: AppTypography.h3(
                    color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
              if (widget.onViewAllTap != null)
                TextButton(
                  onPressed: widget.onViewAllTap,
                  style: TextButton.styleFrom(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    minimumSize: Size.zero,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  ),
                  child: const Text('View All'),
                ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          TextField(
            controller: _searchController,
            onChanged: (val) => setState(() => _searchQuery = val),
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
              filled: true,
              fillColor: isDark ? AppColors.surfaceElevatedDark : AppColors.bgLight,
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(AppRadius.md),
                borderSide: BorderSide(
                  color: isDark ? AppColors.borderDark : AppColors.borderLight,
                ),
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(AppRadius.md),
                borderSide: BorderSide(
                  color: isDark ? AppColors.borderDark : AppColors.borderLight,
                ),
              ),
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: _statusFilters.map((f) {
                final isSelected = _selectedStatus == f.key;
                return Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: ChoiceChip(
                    label: Text(f.label),
                    selected: isSelected,
                    onSelected: (_) => setState(() => _selectedStatus = f.key),
                    selectedColor: AppColors.primary.withValues(alpha: 0.16),
                    labelStyle: TextStyle(
                      fontSize: 11,
                      fontWeight: isSelected ? FontWeight.bold : FontWeight.w500,
                      color: isSelected
                          ? AppColors.primary
                          : (isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight),
                    ),
                    visualDensity: VisualDensity.compact,
                    materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  ),
                );
              }).toList(),
            ),
          ),
          const SizedBox(height: AppSpacing.md),
          if (visibleTrips.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: AppSpacing.lg),
              child: Center(
                child: Text(
                  _searchQuery.isNotEmpty || _selectedStatus != 'ALL'
                      ? 'No matching trip logs found.'
                      : 'No trip logs recorded yet.',
                  style: AppTypography.caption(
                    color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                  ),
                ),
              ),
            )
          else
            ...visibleTrips.map((trip) {
              final rawStatus = (trip['status'] ?? '').toString().toUpperCase();
              final style = _statusStyle(rawStatus);
              final rawId = (trip['id'] ?? trip['tripId'] ?? '').toString();
              final shortId = rawId.length > 8 ? rawId.substring(0, 8).toUpperCase() : rawId.toUpperCase();
              final pickup = _resolveAddress(trip, true);
              final drop = _resolveAddress(trip, false);
              final ts = _formatShortDate(trip['updatedAt'] ?? trip['completedAt'] ?? trip['createdAt']);
              final payout = widget.isFleetDriver ? '' : DriverService.resolveDriverPayoutFormatted(trip);

              return Padding(
                padding: const EdgeInsets.only(bottom: AppSpacing.sm),
                child: Material(
                  color: isDark ? AppColors.surfaceElevatedDark : AppColors.bgLight,
                  borderRadius: BorderRadius.circular(AppRadius.md),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(AppRadius.md),
                    onTap: () => widget.onTripTap(trip),
                    child: Container(
                      padding: const EdgeInsets.all(AppSpacing.md),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(AppRadius.md),
                        border: Border.all(
                          color: rawStatus == 'CANCELLED'
                              ? AppColors.error.withValues(alpha: 0.35)
                              : (isDark ? AppColors.borderDark : AppColors.borderLight),
                        ),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Icon(style.icon, size: 15, color: style.color),
                              const SizedBox(width: 6),
                              Container(
                                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                                decoration: BoxDecoration(
                                  color: style.color.withValues(alpha: 0.14),
                                  borderRadius: BorderRadius.circular(AppRadius.xs),
                                ),
                                child: Text(
                                  style.label,
                                  style: TextStyle(
                                    fontSize: 10,
                                    fontWeight: FontWeight.w800,
                                    color: style.color,
                                  ),
                                ),
                              ),
                              if (shortId.isNotEmpty) ...[
                                const SizedBox(width: 8),
                                Text(
                                  '#$shortId',
                                  style: AppTypography.caption(
                                    color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ],
                              const Spacer(),
                              if (payout.isNotEmpty && rawStatus == 'COMPLETED')
                                Text(
                                  payout,
                                  style: AppTypography.caption(
                                    color: AppColors.accentGreenDark,
                                    fontWeight: FontWeight.bold,
                                  ),
                                )
                              else if (ts.isNotEmpty)
                                Text(
                                  ts,
                                  style: AppTypography.caption(
                                    color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                  ),
                                ),
                              const SizedBox(width: 4),
                              Icon(
                                Icons.chevron_right_rounded,
                                size: 18,
                                color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                              ),
                            ],
                          ),
                          const SizedBox(height: 6),
                          Text(
                            _statusUpdateSubtitle(trip, rawStatus),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w600,
                              color: rawStatus == 'CANCELLED'
                                  ? AppColors.error
                                  : (isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight),
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            '$pickup -> $drop',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: AppTypography.caption(
                              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              );
            }),
        ],
      ),
    );
  }
}
