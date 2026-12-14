import 'package:flutter/material.dart';
import 'package:fluttertoast/fluttertoast.dart';
import 'package:go_router/go_router.dart';
import '../../core/utils/app_toast.dart';
import '../../services/user_service.dart';
import '../../shared/theme/app_colors.dart';
import '../../shared/theme/app_radius.dart';
import '../../shared/theme/app_spacing.dart';
import '../../shared/theme/app_typography.dart';
import '../../shared/widgets/app_profile_avatar.dart';
import '../../utils/geofence_utils.dart';

class UserCancelAssignmentScreen extends StatefulWidget {
  final Map<String, dynamic>? trip;
  const UserCancelAssignmentScreen({super.key, this.trip});

  @override
  State<UserCancelAssignmentScreen> createState() => _UserCancelAssignmentScreenState();
}

class _UserCancelAssignmentScreenState extends State<UserCancelAssignmentScreen> {
  String _selectedReason = 'Driver not responding';
  final TextEditingController _otherReasonController = TextEditingController();
  bool _isSubmitting = false;

  final List<String> _reasons = [
    'Driver not responding',
    'Taking too long to arrive',
    'Vehicle not suitable',
    'Other',
  ];

  @override
  void dispose() {
    _otherReasonController.dispose();
    super.dispose();
  }

  Future<void> _handleCancel() async {
    final trip = widget.trip ?? {};
    final tripId = (trip['id'] ?? trip['tripId'])?.toString();
    final reason = _selectedReason == 'Other' ? _otherReasonController.text.trim() : _selectedReason;
    final status = (trip['status'] ?? 'ASSIGNED').toString().toUpperCase();
    final isPostOtp = status == 'IN_PROGRESS' || status == 'STARTED';

    if (isPostOtp && !TripGeofenceHelper.canVendorCancelTrip(trip)) {
      Fluttertoast.showToast(
        msg: 'Cannot cancel: cab has left the 100m pickup radius after OTP verification.',
        backgroundColor: AppColors.error,
      );
      return;
    }

    setState(() => _isSubmitting = true);
    try {
      const effectiveAction = 'CANCEL_AND_REFUND';
      if (tripId != null && tripId.isNotEmpty) {
        await UserService.instance.cancelTrip(
          tripId,
          reason: reason.isNotEmpty ? reason : _selectedReason,
          action: effectiveAction,
        );
      }
      Fluttertoast.showToast(
        msg: isPostOtp
            ? 'Ride cancelled. ₹100 fine deducted and balance refunded to your wallet.'
            : 'Ride cancelled and full fare refunded to your wallet.',
      );
      if (mounted) context.pop(true);
    } catch (e) {
      if (mounted) {
        AppToast.showError(e, context: context);
      }
    } finally {
      if (mounted) setState(() => _isSubmitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;

    final trip = widget.trip ?? {};
    final driver = trip['driver'] as Map<String, dynamic>?;
    final driverUser = driver?['user'] as Map<String, dynamic>?;
    final driverName = driverUser?['fullName'] ?? driver?['fullName'] ?? 'Assigned Driver';
    final vehiclePlate = driver?['vehiclePlate'] ?? trip['vehiclePlate'] ?? 'Vehicle Assigned';
    final vehicleModel = driver?['vehicleModel'] ?? trip['vehicleModel'] ?? 'Fleet Vehicle';
    final status = (trip['status'] ?? 'ASSIGNED').toString();
    final driverPhoto = (trip['driverPhoto'] ?? driver?['photoUrl'] ?? driver?['profilePhotoUrl'] ?? driverUser?['photoUrl'])?.toString();

    return Scaffold(
      backgroundColor: isDark ? AppColors.bgDark : AppColors.bgLight,
      appBar: AppBar(
        backgroundColor: isDark ? AppColors.bgDark : AppColors.bgLight,
        elevation: 0,
        leading: IconButton(
          onPressed: () => context.pop(),
          icon: Icon(Icons.arrow_back, color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight),
        ),
        title: Text(
          'Cancel Assignment',
          style: AppTypography.h3(
            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
            fontWeight: FontWeight.bold,
          ),
        ),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(AppSpacing.md),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Driver Header Card
              Container(
                padding: const EdgeInsets.all(AppSpacing.md),
                decoration: BoxDecoration(
                  color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                  borderRadius: BorderRadius.circular(AppRadius.lg),
                  border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
                ),
                child: Row(
                  children: [
                    AppProfileAvatar(
                      radius: 20,
                      imageUrl: driverPhoto,
                      name: driverName.toString(),
                      isDark: isDark,
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(driverName, style: AppTypography.h4(color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight, fontWeight: FontWeight.bold)),
                          const SizedBox(height: 2),
                          Text('$vehiclePlate • $vehicleModel', style: AppTypography.caption(color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight)),
                        ],
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(color: AppColors.success.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(AppRadius.sm)),
                      child: Text(status, style: TextStyle(color: AppColors.success, fontSize: 11, fontWeight: FontWeight.bold)),
                    ),
                  ],
                ),
              ),

              const SizedBox(height: AppSpacing.lg),

              Text('Reason for Cancellation', style: AppTypography.h4(color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight, fontWeight: FontWeight.bold)),
              const SizedBox(height: AppSpacing.sm),

              // Radio Options List
              Container(
                decoration: BoxDecoration(
                  color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                  borderRadius: BorderRadius.circular(AppRadius.lg),
                  border: Border.all(color: isDark ? AppColors.borderDark : AppColors.borderLight),
                ),
                child: Column(
                  children: _reasons.map((reason) {
                    // ignore: deprecated_member_use
                    return RadioListTile<String>(
                      value: reason,
                      // ignore: deprecated_member_use
                      groupValue: _selectedReason,
                      activeColor: AppColors.error,
                      title: Text(reason, style: TextStyle(fontSize: 13, color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight)),
                      // ignore: deprecated_member_use
                      onChanged: (val) {
                        if (val != null) setState(() => _selectedReason = val);
                      },
                    );
                  }).toList(),
                ),
              ),

              if (_selectedReason == 'Other') ...[
                const SizedBox(height: AppSpacing.md),
                TextField(
                  controller: _otherReasonController,
                  maxLines: 3,
                  decoration: InputDecoration(
                    hintText: 'Please specify reason',
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                  ),
                ),
              ],

              const SizedBox(height: AppSpacing.md),

              if (status.toUpperCase() != 'IN_PROGRESS' && status.toUpperCase() != 'STARTED') ...[
                Container(
                  padding: const EdgeInsets.all(AppSpacing.md),
                  decoration: BoxDecoration(
                    color: AppColors.accentGreen.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(AppRadius.md),
                    border: Border.all(color: AppColors.accentGreen.withValues(alpha: 0.35)),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.account_balance_wallet_outlined, color: AppColors.accentGreenDark, size: 18),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          'Pre-OTP cancellation stops the booking immediately with ₹0 fine and refunds the full held fare to your wallet.',
                          style: AppTypography.caption(
                            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.md),
              ] else ...[
                Builder(
                  builder: (context) {
                    final req = trip['requirement'] as Map<String, dynamic>?;
                    final num rawCharge = trip['vendorCharge'] ??
                        trip['agreedRate'] ??
                        req?['ratePerVehicle'] ??
                        trip['fare'] ??
                        0;
                    final double totalCharge = rawCharge.toDouble();
                    final double fineInr = (trip['postOtpCancellationFineInr'] as num?)?.toDouble() ?? 100.0;
                    final double refundInr = (trip['estimatedRefundInr'] as num?)?.toDouble() ??
                        (totalCharge > 0 ? (totalCharge - fineInr).clamp(0.0, totalCharge) : 0.0);

                    if (!TripGeofenceHelper.canVendorCancelTrip(trip)) {
                      return Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: AppColors.error.withValues(alpha: 0.1),
                          borderRadius: BorderRadius.circular(AppRadius.md),
                          border: Border.all(color: AppColors.error.withValues(alpha: 0.4)),
                        ),
                        child: const Row(
                          children: [
                            Icon(Icons.lock_outline_rounded, color: AppColors.error, size: 18),
                            SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                'Cab is outside the 100m pickup radius after OTP verification. Cancellation is locked and full fare applies.',
                                style: TextStyle(fontSize: 12, color: AppColors.error, fontWeight: FontWeight.w600),
                              ),
                            ),
                          ],
                        ),
                      );
                    }
                    return Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: AppColors.warning.withValues(alpha: 0.14),
                        borderRadius: BorderRadius.circular(AppRadius.md),
                        border: Border.all(color: AppColors.warning.withValues(alpha: 0.5)),
                      ),
                      child: Row(
                        children: [
                          const Icon(Icons.warning_amber_rounded, color: AppColors.warning, size: 18),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              totalCharge > 0
                                  ? 'Post-OTP Warning: Cancelling within 100m of pickup deducts a ₹${fineInr.toStringAsFixed(0)} fine from ₹${totalCharge.toStringAsFixed(0)} and refunds ₹${refundInr.toStringAsFixed(0)} to your wallet.'
                                  : 'Post-OTP Warning: Cancelling within 100m of pickup deducts a ₹${fineInr.toStringAsFixed(0)} fine from the trip budget and refunds the rest to your wallet.',
                              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                            ),
                          ),
                        ],
                      ),
                    );
                  },
                ),
                const SizedBox(height: AppSpacing.md),
              ],

              // Red Cancel Assignment Button
              ElevatedButton(
                onPressed: (_isSubmitting ||
                        ((status.toUpperCase() == 'IN_PROGRESS' || status.toUpperCase() == 'STARTED') &&
                            !TripGeofenceHelper.canVendorCancelTrip(trip)))
                    ? null
                    : _handleCancel,
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.error,
                  foregroundColor: Colors.white,
                  minimumSize: const Size.fromHeight(48),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                ),
                child: _isSubmitting
                    ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2))
                    : const Text(
                        'Confirm Cancel Assignment',
                        style: TextStyle(fontWeight: FontWeight.bold),
                      ),
              ),

              const SizedBox(height: AppSpacing.md),

              OutlinedButton(
                onPressed: () => context.pop(),
                style: OutlinedButton.styleFrom(
                  minimumSize: const Size.fromHeight(48),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                ),
                child: const Text('Back', style: TextStyle(fontWeight: FontWeight.bold)),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
