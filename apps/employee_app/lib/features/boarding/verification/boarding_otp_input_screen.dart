import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/shared/components/trip/trip_widgets.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

/// Displays the employee's boarding OTP so it can be shared with the driver.
///
/// Boarding is verified authoritatively by the driver through
/// `POST /corporate/trips/routes/:id/stops/:stopId/verify-otp` (driver/admin/ops
/// only). This screen never compares the OTP locally — the employee cannot and
/// must not confirm boarding. "Check Status" only navigates to the polling
/// screen, which reflects the backend `stopStatus` (BOARDED) transition.
class BoardingOtpInputScreen extends StatefulWidget {
  const BoardingOtpInputScreen({super.key});

  @override
  State<BoardingOtpInputScreen> createState() => _BoardingOtpInputScreenState();
}

class _BoardingOtpInputScreenState extends State<BoardingOtpInputScreen> {
  String? _boardingOtp;
  int? _dwellRemainingSeconds;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadOtp());
  }

  Future<void> _loadOtp({bool force = false}) async {
    final snapshot = await loadLiveTripSnapshot(context, force: force);
    final next = (snapshot['nextTrip'] as Map<String, dynamic>?) ?? const {};
    final tracking =
        (snapshot['tracking'] as Map<String, dynamic>?) ?? const {};
    final rawOtp = tracking['boardingOtp']?.toString().trim() ??
        next['boardingOtp']?.toString().trim();
    if (mounted) {
      setState(() {
        _boardingOtp = (rawOtp != null && rawOtp.isNotEmpty) ? rawOtp : null;
        _dwellRemainingSeconds = tracking['dwellRemainingSeconds'] is num
            ? (tracking['dwellRemainingSeconds'] as num).toInt()
            : null;
        _loading = false;
      });
    }
  }

  void _checkStatus() {
    context.push(AppRoutes.verifyingBoarding);
  }

  String get _dwellText {
    final secs = _dwellRemainingSeconds;
    if (secs == null || secs <= 0) return 'Active for current stop';
    final mins = (secs ~/ 60).toString().padLeft(2, '0');
    final rem = (secs % 60).toString().padLeft(2, '0');
    return 'OTP valid for $mins:$rem';
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const EmployeeLoadingScaffold(
        appBar: EmployeeAppBar(),
        skeletonLayout: SkeletonLayout.form,
      );
    }
    final p = EmployeePalette.of(context);
    final otp = _boardingOtp;

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeAppBar(),
      resizeToAvoidBottomInset: true,
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: SingleChildScrollView(
                keyboardDismissBehavior:
                    ScrollViewKeyboardDismissBehavior.onDrag,
                padding: const EdgeInsets.symmetric(
                  horizontal: AppSpacing.pageHorizontal,
                  vertical: AppSpacing.lg,
                ),
                child: Column(
                  children: [
                    Text(
                      'Your Boarding OTP',
                      style: AppTypography.h2(color: p.textPrimary),
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    Text(
                      'Show this code to your driver. Boarding is confirmed '
                      'by the driver — you do not need to enter it.',
                      textAlign: TextAlign.center,
                      style: AppTypography.body(color: p.textSecondary),
                    ),
                    const SizedBox(height: AppSpacing.xxxl + 4),
                    Center(
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: AppSpacing.pageHorizontal,
                          vertical: AppSpacing.md + 2,
                        ),
                        decoration: BoxDecoration(
                          color: p.accentTint,
                          borderRadius: AppRadius.borderXxl,
                          border: Border.all(
                            color: p.accent.withAlpha(77),
                          ),
                        ),
                        child: Semantics(
                          label: otp != null
                              ? 'Boarding code ${otp.split('').join(' ')}'
                              : 'Boarding code unavailable',
                          excludeSemantics: true,
                          child: Text(
                            otp ?? '------',
                            style: AppTypography.display(
                              color: otp != null ? p.accent : p.textMuted,
                              fontSize: 32,
                              fontWeight: FontWeight.w900,
                              overflow: null,
                            ).copyWith(letterSpacing: 8),
                          ),
                        ),
                      ),
                    ),
                    if (otp == null) ...[
                      const SizedBox(height: AppSpacing.md),
                      Text(
                        'No active boarding OTP is available for this trip '
                        'yet. It appears once your cab arrives at your stop.',
                        textAlign: TextAlign.center,
                        style: AppTypography.small(
                          color: AppColors.error,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                    const SizedBox(height: AppSpacing.xxl),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(Icons.access_time_rounded,
                            size: 16, color: p.textMuted),
                        const SizedBox(width: AppSpacing.xs + 2),
                        Text(
                          _dwellText,
                          style: AppTypography.small(
                            color: p.accent,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    Wrap(
                      alignment: WrapAlignment.center,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Text(
                          'Need to refresh OTP?',
                          style: AppTypography.small(color: p.textMuted),
                        ),
                        TextButton(
                          onPressed: () async {
                            await _loadOtp(force: true);
                            if (!context.mounted) return;
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(
                                content: Text(
                                  _boardingOtp != null
                                      ? 'Refreshed active boarding OTP.'
                                      : 'No active boarding OTP returned yet.',
                                ),
                              ),
                            );
                          },
                          child: Text(
                            'Refresh',
                            style: AppTypography.label(
                              color: p.accent,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.pageHorizontal,
                AppSpacing.sm,
                AppSpacing.pageHorizontal,
                AppSpacing.lg,
              ),
              child: EmployeePrimaryButton(
                label: 'Check Boarding Status',
                icon: Icons.sync_rounded,
                onPressed: _checkStatus,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
