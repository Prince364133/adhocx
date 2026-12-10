import 'package:flutter/material.dart';
import 'package:fluttertoast/fluttertoast.dart';
import '../../core/utils/app_toast.dart';
import '../../services/user_service.dart';
import '../../utils/geofence_utils.dart';
import '../theme/app_colors.dart';
import '../theme/app_radius.dart';
import '../theme/app_spacing.dart';
import '../theme/app_typography.dart';

class TripCancellationSheet extends StatefulWidget {
  final Map<String, dynamic> trip;

  const TripCancellationSheet({super.key, required this.trip});

  /// Returns `true` if the trip was cancelled on the server, `false`/`null` otherwise.
  static Future<bool?> show(BuildContext context,
      {required Map<String, dynamic> trip}) {
    return showModalBottomSheet<bool>(
      context: context,
      useRootNavigator: true,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => TripCancellationSheet(trip: trip),
    );
  }

  @override
  State<TripCancellationSheet> createState() => _TripCancellationSheetState();
}

class _TripCancellationSheetState extends State<TripCancellationSheet> {
  String _selectedReason = 'Driver taking too long to arrive';
  String _preOtpAction = 'CANCEL_AND_REFUND';
  final TextEditingController _otherController = TextEditingController();
  bool _isSubmitting = false;

  static const _reasons = [
    'Driver taking too long to arrive',
    'Driver not responding',
    'Plan changed / booking no longer needed',
    'Vehicle or driver mismatch',
    'Other',
  ];

  @override
  void dispose() {
    _otherController.dispose();
    super.dispose();
  }

  Future<void> _confirmCancel() async {
    final tripId = (widget.trip['id'] ?? widget.trip['tripId'])?.toString();
    if (tripId == null || tripId.isEmpty) return;

    final reason = _selectedReason == 'Other'
        ? (_otherController.text.trim().isNotEmpty
            ? _otherController.text.trim()
            : 'Other reason')
        : _selectedReason;

    final status = (widget.trip['status'] ?? '').toString().toUpperCase();
    final isPostOtp = status == 'IN_PROGRESS' || status == 'STARTED';
    final action = isPostOtp ? 'CANCEL_AND_REFUND' : _preOtpAction;

    setState(() => _isSubmitting = true);
    try {
      await UserService.instance
          .cancelTrip(tripId, reason: reason, action: action);
      if (mounted) {
        Fluttertoast.showToast(
          msg: isPostOtp
              ? 'Trip cancelled. ₹100 fine deducted and balance refunded to your wallet.'
              : (_preOtpAction == 'REDISPATCH_DRIVER'
                  ? 'Driver unassigned. Searching for a replacement driver.'
                  : 'Trip cancelled and full fare refunded to your wallet.'),
          backgroundColor: AppColors.primary,
        );
        Navigator.of(context).pop(true);
      }
    } catch (e) {
      if (mounted) {
        setState(() => _isSubmitting = false);
        AppToast.showError(e, context: context);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final trip = widget.trip;
    final req = trip['requirement'] as Map<String, dynamic>?;
    final status = (trip['status'] ?? 'ASSIGNED').toString().toUpperCase();
    final isPostOtp = status == 'IN_PROGRESS' || status == 'STARTED';
    final canPostOtpCancel = TripGeofenceHelper.canVendorCancelTrip(trip);
    final pickupDistM = TripGeofenceHelper.pickupDistanceMeters(trip);

    final num rawCharge = trip['vendorCharge'] ??
        trip['agreedRate'] ??
        req?['ratePerVehicle'] ??
        trip['fare'] ??
        0;
    final double totalCharge = rawCharge.toDouble();
    final double fineInr = isPostOtp
        ? ((trip['postOtpCancellationFineInr'] as num?)?.toDouble() ?? 100.0)
        : 0.0;
    final double refundInr = isPostOtp
        ? ((trip['estimatedRefundInr'] as num?)?.toDouble() ??
            (totalCharge > 0
                ? (totalCharge - fineInr).clamp(0.0, totalCharge)
                : 0.0))
        : totalCharge;

    final isBlockedPostOtp = isPostOtp && !canPostOtpCancel;

    return Padding(
      padding:
          EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: Container(
        padding: const EdgeInsets.all(AppSpacing.lg),
        decoration: BoxDecoration(
          color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
          borderRadius:
              const BorderRadius.vertical(top: Radius.circular(AppRadius.xl)),
        ),
        child: Material(
          type: MaterialType.transparency,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Center(
                  child: Container(
                    width: 40,
                    height: 4,
                    decoration: BoxDecoration(
                        color: AppColors.slate400,
                        borderRadius: BorderRadius.circular(2)),
                  ),
                ),
                const SizedBox(height: AppSpacing.md),
                Text(
                  isPostOtp
                      ? 'Cancel Ride After OTP Verification'
                      : 'Cancel Ride / Change Driver',
                  style: AppTypography.h3(
                    color: isDark
                        ? AppColors.textPrimaryDark
                        : AppColors.textPrimaryLight,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                if (isBlockedPostOtp) ...[
                  Container(
                    padding: const EdgeInsets.all(AppSpacing.md),
                    decoration: BoxDecoration(
                      color: AppColors.error.withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(AppRadius.md),
                      border: Border.all(
                          color: AppColors.error.withValues(alpha: 0.4)),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Icon(Icons.lock_outline_rounded,
                            color: AppColors.error, size: 22),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            pickupDistM != null
                                ? 'You are $pickupDistM m outside the pickup area (>100m). You cannot cancel this ride after OTP verification once the cab has left the 100m pickup radius; full trip fare applies.'
                                : 'This ride has moved past the 100m pickup radius after OTP verification and cannot be cancelled. Full trip fare applies.',
                            style: TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w600,
                              color: isDark
                                  ? Colors.red.shade200
                                  : AppColors.error,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton(
                      onPressed: () => Navigator.of(context).pop(false),
                      child: const Text('Close'),
                    ),
                  ),
                ] else ...[
                  if (isPostOtp)
                    Container(
                      padding: const EdgeInsets.all(AppSpacing.md),
                      decoration: BoxDecoration(
                        color: AppColors.warning.withValues(alpha: 0.14),
                        borderRadius: BorderRadius.circular(AppRadius.md),
                        border: Border.all(
                            color: AppColors.warning.withValues(alpha: 0.5)),
                      ),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Icon(Icons.warning_amber_rounded,
                              color: AppColors.warning, size: 22),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const Text(
                                  '₹100 Post-OTP Cancellation Fine',
                                  style: TextStyle(
                                      fontWeight: FontWeight.bold,
                                      fontSize: 13,
                                      color: AppColors.warning),
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  totalCharge > 0
                                      ? 'Since OTP is already verified (cab within ${pickupDistM ?? '<=100'}m of pickup), cancelling now deducts ₹${fineInr.toStringAsFixed(0)} as a fine from ₹${totalCharge.toStringAsFixed(0)} and refunds ₹${refundInr.toStringAsFixed(0)} to your AdhocX Wallet.'
                                      : 'Since OTP is already verified, cancelling within 100m of pickup deducts a ₹100 fine and refunds the remaining trip amount to your AdhocX Wallet.',
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: isDark
                                        ? AppColors.textPrimaryDark
                                        : AppColors.textPrimaryLight,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    )
                  else ...[
                    Container(
                      padding: const EdgeInsets.all(AppSpacing.md),
                      decoration: BoxDecoration(
                        color: AppColors.accentBlue.withValues(alpha: 0.1),
                        borderRadius: BorderRadius.circular(AppRadius.md),
                      ),
                      child: Text(
                        totalCharge > 0
                            ? 'Pre-OTP Cancellation: No fine. ₹${totalCharge.toStringAsFixed(0)} stays safe (100% wallet refund if cancelling booking).'
                            : 'Pre-OTP Cancellation: No cancellation fee applies.',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: isDark
                              ? AppColors.textPrimaryDark
                              : AppColors.textPrimaryLight,
                        ),
                      ),
                    ),
                    const SizedBox(height: AppSpacing.md),
                    Text('Choose Action',
                        style: AppTypography.caption(
                            color: isDark
                                ? AppColors.textMutedDark
                                : AppColors.textMutedLight,
                            fontWeight: FontWeight.bold)),
                    const SizedBox(height: 6),
                    Row(
                      children: [
                        Expanded(
                          child: ChoiceChip(
                            label: const Text('Cancel & Refund',
                                style: TextStyle(fontSize: 12)),
                            selected: _preOtpAction == 'CANCEL_AND_REFUND',
                            onSelected: (v) {
                              if (v) {
                                setState(
                                    () => _preOtpAction = 'CANCEL_AND_REFUND');
                              }
                            },
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: ChoiceChip(
                            label: const Text('Find Another Cab',
                                style: TextStyle(fontSize: 12)),
                            selected: _preOtpAction == 'REDISPATCH_DRIVER',
                            onSelected: (v) {
                              if (v) {
                                setState(
                                    () => _preOtpAction = 'REDISPATCH_DRIVER');
                              }
                            },
                          ),
                        ),
                      ],
                    ),
                  ],
                  const SizedBox(height: AppSpacing.md),
                  Text('Reason',
                      style: AppTypography.caption(
                          color: isDark
                              ? AppColors.textMutedDark
                              : AppColors.textMutedLight,
                          fontWeight: FontWeight.bold)),
                  const SizedBox(height: 4),
                  ..._reasons.map((r) => RadioListTile<String>(
                        dense: true,
                        contentPadding: EdgeInsets.zero,
                        value: r,
                        // ignore: deprecated_member_use
                        groupValue: _selectedReason,
                        activeColor: AppColors.error,
                        title: Text(r, style: const TextStyle(fontSize: 13)),
                        // ignore: deprecated_member_use
                        onChanged: (val) {
                          if (val != null) {
                            setState(() => _selectedReason = val);
                          }
                        },
                      )),
                  if (_selectedReason == 'Other')
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: TextField(
                        controller: _otherController,
                        decoration: const InputDecoration(
                          hintText: 'Enter reason...',
                          border: OutlineInputBorder(),
                          isDense: true,
                        ),
                      ),
                    ),
                  const SizedBox(height: AppSpacing.md),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton(
                          onPressed: _isSubmitting
                              ? null
                              : () => Navigator.of(context).pop(false),
                          child: const Text('Keep Ride'),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: ElevatedButton(
                          onPressed: _isSubmitting ? null : _confirmCancel,
                          style: ElevatedButton.styleFrom(
                            backgroundColor: AppColors.error,
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(vertical: 14),
                          ),
                          child: _isSubmitting
                              ? const SizedBox(
                                  width: 18,
                                  height: 18,
                                  child: CircularProgressIndicator(
                                      strokeWidth: 2, color: Colors.white),
                                )
                              : Text(
                                  isPostOtp
                                      ? 'Cancel (₹100 Fine)'
                                      : 'Confirm Cancel',
                                  style: const TextStyle(
                                      fontWeight: FontWeight.bold),
                                ),
                        ),
                      ),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
