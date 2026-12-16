import 'package:flutter/material.dart';
import '../../shared/theme/app_colors.dart';

/// Unified presentation model for driver trust score across HomeScreen heading
/// and DriverScoreScreen so both screens always render the exact same score,
/// tier label, and semantic color.
class DriverTrustScoreDisplay {
  final double score;
  final String tier;
  final bool isRookieProtected;
  final String badgeLabel;
  final Color accentColor;
  final List<Color> pillGradient;

  const DriverTrustScoreDisplay({
    required this.score,
    required this.tier,
    required this.isRookieProtected,
    required this.badgeLabel,
    required this.accentColor,
    required this.pillGradient,
  });

  String get formattedScore => score.toStringAsFixed(1);

  factory DriverTrustScoreDisplay.fromResponses({
    dynamic trustScoreResponse,
    Map<String, dynamic>? profile,
  }) {
    Map<String, dynamic>? scoreData;
    if (trustScoreResponse is Map<String, dynamic>) {
      scoreData = trustScoreResponse['data'] is Map<String, dynamic>
          ? trustScoreResponse['data'] as Map<String, dynamic>
          : trustScoreResponse;
    } else if (trustScoreResponse is Map) {
      final rawMap = Map<String, dynamic>.from(trustScoreResponse);
      scoreData = rawMap['data'] is Map
          ? Map<String, dynamic>.from(rawMap['data'] as Map)
          : rawMap;
    }

    double score;
    String tier;
    bool isRookie;

    if (scoreData != null &&
        (scoreData.containsKey('currentScore') ||
            scoreData.containsKey('trustScore'))) {
      score = ((scoreData['currentScore'] ?? scoreData['trustScore'] ?? 100.0) as num)
          .toDouble()
          .clamp(0.0, 100.0);
      isRookie = scoreData['isRookieProtected'] == true;
      tier = (scoreData['tier'] as String?)?.toUpperCase() ?? 'SILVER';
    } else if (profile != null) {
      final num? scoreNum = profile['trustScore'] as num? ??
          profile['trust_score'] as num? ??
          profile['currentScore'] as num?;
      final rawScore = scoreNum?.toDouble() ?? 100.0;
      final totalTrips = (profile['totalTrips'] as num?)?.toInt() ?? 0;
      isRookie = profile['isRookieProtected'] == true || totalTrips < 25;
      score = isRookie
          ? rawScore.clamp(85.0, 100.0).toDouble()
          : rawScore.clamp(0.0, 100.0).toDouble();
      if (isRookie) {
        tier = totalTrips >= 15 ? 'GOLD' : 'SILVER';
      } else if (score >= 90.0) {
        tier = 'PLATINUM';
      } else if (score >= 80.0) {
        tier = 'GOLD';
      } else if (score >= 70.0) {
        tier = 'SILVER';
      } else {
        tier = 'BRONZE';
      }
    } else {
      score = 100.0;
      isRookie = false;
      tier = 'PLATINUM';
    }

    return DriverTrustScoreDisplay.fromResolved(
      score: score,
      tier: tier,
      isRookieProtected: isRookie,
    );
  }

  factory DriverTrustScoreDisplay.fromResolved({
    required double score,
    required String tier,
    required bool isRookieProtected,
  }) {
    final normalizedTier = tier.toUpperCase();
    if (isRookieProtected) {
      return DriverTrustScoreDisplay(
        score: score,
        tier: normalizedTier,
        isRookieProtected: true,
        badgeLabel: 'ROOKIE DRIVER (PROTECTED)',
        accentColor: AppColors.accentGreen,
        pillGradient: const [Color(0xFF16A34A), Color(0xFF15803D)],
      );
    }

    switch (normalizedTier) {
      case 'PLATINUM':
        return DriverTrustScoreDisplay(
          score: score,
          tier: normalizedTier,
          isRookieProtected: false,
          badgeLabel: 'PLATINUM DRIVER',
          accentColor: const Color(0xFF818CF8),
          pillGradient: const [Color(0xFF6366F1), Color(0xFF4F46E5)],
        );
      case 'GOLD':
        return DriverTrustScoreDisplay(
          score: score,
          tier: normalizedTier,
          isRookieProtected: false,
          badgeLabel: 'GOLD DRIVER',
          accentColor: const Color(0xFFF59E0B),
          pillGradient: const [Color(0xFFD97706), Color(0xFFB45309)],
        );
      case 'SILVER':
        return DriverTrustScoreDisplay(
          score: score,
          tier: normalizedTier,
          isRookieProtected: false,
          badgeLabel: 'SILVER DRIVER',
          accentColor: const Color(0xFF94A3B8),
          pillGradient: const [Color(0xFF64748B), Color(0xFF475569)],
        );
      default:
        return DriverTrustScoreDisplay(
          score: score,
          tier: normalizedTier,
          isRookieProtected: false,
          badgeLabel: 'PROBATION RECOVERY',
          accentColor: const Color(0xFFD97706),
          pillGradient: const [Color(0xFFD97706), Color(0xFFB45309)],
        );
    }
  }
}
