import 'package:flutter/material.dart';
import '../../shared/theme/app_colors.dart';
import '../../shared/theme/app_radius.dart';
import '../../shared/theme/app_spacing.dart';
import '../../shared/theme/app_typography.dart';

/// Displays the live list of drivers currently approached or pinged during
/// automatic dispatch / re-dispatch waves.
class LiveApproachedDriversList extends StatelessWidget {
  final List<dynamic> offers;
  final bool isDark;

  const LiveApproachedDriversList({
    super.key,
    required this.offers,
    required this.isDark,
  });

  ({String label, Color color}) _offerStatusStyle(String rawStatus) {
    switch (rawStatus.toUpperCase()) {
      case 'SENT':
        return (label: 'APPROACHED', color: AppColors.primary);
      case 'ACCEPTED':
        return (label: 'ACCEPTED', color: AppColors.success);
      case 'DECLINED':
        return (label: 'DECLINED', color: AppColors.error);
      case 'EXPIRED':
      case 'CANCELLED':
        return (label: 'TIMED OUT', color: AppColors.warning);
      default:
        return (label: rawStatus.toUpperCase(), color: AppColors.slate500);
    }
  }

  @override
  Widget build(BuildContext context) {
    final mapOffers = offers.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();

    if (mapOffers.isEmpty) {
      return Container(
        margin: const EdgeInsets.only(top: AppSpacing.sm),
        padding: const EdgeInsets.all(AppSpacing.sm),
        decoration: BoxDecoration(
          color: isDark ? AppColors.surfaceDark : Colors.white.withValues(alpha: 0.75),
          borderRadius: BorderRadius.circular(AppRadius.md),
          border: Border.all(color: AppColors.primary.withValues(alpha: 0.25)),
        ),
        child: Row(
          children: [
            const SizedBox(
              width: 14,
              height: 14,
              child: CircularProgressIndicator(strokeWidth: 2),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                'Scanning nearby verified drivers and sending dispatch offers...',
                style: AppTypography.caption(
                  color: isDark ? AppColors.textSecondaryDark : AppColors.slate700,
                ),
              ),
            ),
          ],
        ),
      );
    }

    // Put active SENT offers first so currently approached drivers are at the top.
    mapOffers.sort((a, b) {
      final aSent = (a['status'] ?? '').toString().toUpperCase() == 'SENT' ? 0 : 1;
      final bSent = (b['status'] ?? '').toString().toUpperCase() == 'SENT' ? 0 : 1;
      if (aSent != bSent) return aSent.compareTo(bSent);
      final aWave = (a['waveNumber'] as num?)?.toInt() ?? 1;
      final bWave = (b['waveNumber'] as num?)?.toInt() ?? 1;
      return bWave.compareTo(aWave);
    });

    final visible = mapOffers.take(8).toList();

    return Container(
      margin: const EdgeInsets.only(top: AppSpacing.sm),
      padding: const EdgeInsets.all(AppSpacing.sm),
      decoration: BoxDecoration(
        color: isDark ? AppColors.surfaceDark : Colors.white.withValues(alpha: 0.85),
        borderRadius: BorderRadius.circular(AppRadius.md),
        border: Border.all(color: AppColors.primary.withValues(alpha: 0.25)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Drivers Currently Approached (${visible.length})',
            style: const TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.bold,
              color: AppColors.primary,
            ),
          ),
          const SizedBox(height: 6),
          ...visible.map((o) {
            final driverObj = o['driver'] is Map ? o['driver'] as Map : const {};
            final name = (o['driverName'] ?? driverObj['fullName'] ?? 'Verified Driver').toString();
            final vehicleModel = (o['vehicleModel'] ?? driverObj['vehicleModel'] ?? o['vehicleType'] ?? 'Cab').toString();
            final plate = (o['vehiclePlate'] ?? driverObj['vehiclePlate'] ?? '').toString();
            final distRaw = o['distanceKm'];
            final distLabel = distRaw is num ? '${distRaw.toStringAsFixed(1)} km away' : '';
            final wave = o['waveNumber'] ?? 1;
            final style = _offerStatusStyle((o['status'] ?? 'SENT').toString());

            return Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                children: [
                  CircleAvatar(
                    radius: 14,
                    backgroundColor: style.color.withValues(alpha: 0.14),
                    child: Icon(Icons.local_taxi_rounded, size: 15, color: style.color),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                          ),
                        ),
                        Text(
                          [
                            vehicleModel,
                            if (plate.isNotEmpty && plate != '—') plate,
                            if (distLabel.isNotEmpty) distLabel,
                            'Wave $wave',
                          ].join(' • '),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 10,
                            color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 6),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    decoration: BoxDecoration(
                      color: style.color.withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(AppRadius.xs),
                    ),
                    child: Text(
                      style.label,
                      style: TextStyle(
                        fontSize: 9,
                        fontWeight: FontWeight.w800,
                        color: style.color,
                      ),
                    ),
                  ),
                ],
              ),
            );
          }),
        ],
      ),
    );
  }
}
