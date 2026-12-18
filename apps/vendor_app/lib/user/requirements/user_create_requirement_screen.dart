import 'package:flutter/material.dart';
import 'package:fluttertoast/fluttertoast.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import '../../routes/app_routes.dart';
import '../../services/razorpay_checkout_service.dart';
import '../../services/user_service.dart';
import '../../shared/theme/app_colors.dart';
import '../../shared/theme/app_radius.dart';
import '../../shared/theme/app_spacing.dart';
import '../../shared/theme/app_typography.dart';
import '../../shared/widgets/app_primary_button.dart';
import '../../core/config/feature_flags.dart';
import '../../core/networking/api_client.dart';
import '../../core/utils/app_toast.dart';
import '../../shared/widgets/pending_review_gate.dart';
import 'models/cab_cart_item.dart';
import 'models/fleet_template_model.dart';
import 'requirement_draft_provider.dart';
import 'services/fleet_template_service.dart';
import 'widgets/add_cab_modal_bottom_sheet.dart';
import 'widgets/saved_templates_modal.dart';

class UserCreateRequirementScreen extends StatefulWidget {
  const UserCreateRequirementScreen({super.key});

  @override
  State<UserCreateRequirementScreen> createState() => _UserCreateRequirementScreenState();
}

class _UserCreateRequirementScreenState extends State<UserCreateRequirementScreen> {
  bool _isDeploying = false;
  final TextEditingController _couponController = TextEditingController();
  final TextEditingController _cartNameController = TextEditingController();
  bool _isValidatingCoupon = false;
  Map<String, dynamic>? _appliedCoupon;
  String? _couponError;

  double? _walletBalance;
  bool _isLoadingWallet = true;

  @override
  void initState() {
    super.initState();
    final draft = context.read<RequirementDraftProvider>();
    _cartNameController.text = draft.cartName;
    if (FeatureFlags.isVendorWalletEnabled) {
      _loadWallet();
    } else {
      _isLoadingWallet = false;
    }
    _checkPendingReviewOnEntry();
  }

  void _checkPendingReviewOnEntry() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) PendingReviewGate.check(context);
    });
  }

  @override
  void dispose() {
    _couponController.dispose();
    _cartNameController.dispose();
    super.dispose();
  }

  void _showSavedTemplatesBottomSheet() async {
    final loaded = await showModalBottomSheet<bool>(
      context: context,
      useRootNavigator: true,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => const SavedTemplatesModal(),
    );

    if (loaded == true && mounted) {
      final draft = context.read<RequirementDraftProvider>();
      _cartNameController.text = draft.cartName;
      setState(() {});
    }
  }

  Future<void> _saveDraftAsTemplate(RequirementDraftProvider draft) async {
    if (draft.cabs.isEmpty) {
      AppToast.showWarning('Add at least one cab to save as a template.', context: context);
      return;
    }
    final isUpdating = draft.isEditingTemplate;
    final name = _cartNameController.text.trim().isNotEmpty
        ? _cartNameController.text.trim()
        : (draft.cartName.trim().isNotEmpty ? draft.cartName.trim() : 'Corporate Fleet Manifest');
    draft.setCartName(name);
    final template = FleetTemplate(
      id: draft.editingTemplateId ?? 'tmpl_${DateTime.now().millisecondsSinceEpoch}',
      name: name,
      cabs: List<CabCartItem>.from(draft.cabs),
      createdAt: draft.editingTemplateCreatedAt ?? DateTime.now(),
      lastRunAt: draft.editingTemplateLastRunAt,
      notes: draft.editingTemplateNotes ?? 'Saved from Fleet Manifest builder',
    );
    await FleetTemplateService.instance.saveTemplate(template);
    if (isUpdating) {
      draft.clearEditingTemplate();
    }
    if (mounted) {
      Fluttertoast.showToast(
        msg: isUpdating
            ? 'Updated "$name" template!'
            : 'Saved "$name" as reusable template!',
        backgroundColor: AppColors.success,
        textColor: Colors.white,
      );
    }
  }

  Future<void> _loadWallet() async {
    try {
      final summary = await UserService.instance.getWalletSummary();
      if (mounted) {
        setState(() {
          _walletBalance = (summary['walletBalance'] as num?)?.toDouble() ??
              (summary['escrowBalance'] as num?)?.toDouble() ??
              0.0;
          _isLoadingWallet = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _isLoadingWallet = false);
    }
  }

  Future<void> _applyCoupon(double totalFare) async {
    final code = _couponController.text.trim().toUpperCase();
    if (code.isEmpty) {
      setState(() => _couponError = 'Please enter a promo code');
      return;
    }

    setState(() {
      _isValidatingCoupon = true;
      _couponError = null;
    });

    try {
      final res = await UserService.instance.validateCoupon(
        code: code,
        amount: totalFare > 0 ? totalFare : 500,
        context: 'REQUIREMENT_POSTING',
      );

      if (res['valid'] == true) {
        setState(() {
          _appliedCoupon = res;
          _couponError = null;
          _isValidatingCoupon = false;
        });
        Fluttertoast.showToast(
          msg: 'Coupon $code applied successfully!',
          backgroundColor: AppColors.success,
          textColor: Colors.white,
        );
      } else {
        setState(() {
          _appliedCoupon = null;
          _couponError = res['message']?.toString() ?? 'Invalid coupon code';
          _isValidatingCoupon = false;
        });
      }
    } catch (e) {
      setState(() {
        _appliedCoupon = null;
        _couponError = AppToast.cleanErrorMessage(e);
        _isValidatingCoupon = false;
      });
    }
  }

  Future<void> _openAddCabSheet() async {
    final draft = context.read<RequirementDraftProvider>();
    final newCab = await showModalBottomSheet<CabCartItem>(
      context: context,
      useRootNavigator: true,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => AddCabModalBottomSheet(
        cabNumber: draft.totalCabsCount + 1,
      ),
    );

    if (newCab != null && mounted) {
      draft.addCab(newCab);
      Fluttertoast.showToast(
        msg: 'Cab #${draft.totalCabsCount} added to manifest!',
        backgroundColor: AppColors.success,
        textColor: Colors.white,
      );
    }
  }

  Future<void> _openEditCabSheet(int index, CabCartItem cab) async {
    final draft = context.read<RequirementDraftProvider>();
    final updatedCab = await showModalBottomSheet<CabCartItem>(
      context: context,
      useRootNavigator: true,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => AddCabModalBottomSheet(
        existingItem: cab,
        cabNumber: index + 1,
      ),
    );

    if (updatedCab != null && mounted) {
      draft.updateCab(index, updatedCab);
      Fluttertoast.showToast(
        msg: 'Cab #${index + 1} updated!',
        backgroundColor: AppColors.primary,
        textColor: Colors.white,
      );
    }
  }

  void _duplicateCab(CabCartItem cab) {
    final draft = context.read<RequirementDraftProvider>();
    final clone = cab.copyWith(
      id: 'cab_${DateTime.now().millisecondsSinceEpoch}',
      isExpanded: false,
    );
    draft.addCab(clone);
    Fluttertoast.showToast(
      msg: 'Cab #${draft.totalCabsCount} cloned from Cab #${draft.cabs.indexOf(cab) + 1}!',
      backgroundColor: AppColors.primary,
      textColor: Colors.white,
    );
  }

  void _showTopUpBottomSheet() {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final amountController = TextEditingController(text: '1000');
    bool isProcessing = false;

    showModalBottomSheet(
      context: context,
      useRootNavigator: true,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (context, setModalState) {
            return SafeArea(
              top: false,
              child: Container(
                padding: EdgeInsets.only(
                  bottom: MediaQuery.of(context).viewInsets.bottom + 24,
                  top: 16,
                  left: 16,
                  right: 16,
                ),
              decoration: BoxDecoration(
                color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.xl)),
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Center(
                    child: Container(
                      width: 40,
                      height: 4,
                      margin: const EdgeInsets.only(bottom: 12),
                      decoration: BoxDecoration(
                        color: isDark ? AppColors.slate700 : AppColors.slate300,
                        borderRadius: BorderRadius.circular(2),
                      ),
                    ),
                  ),
                  Text(
                    'Instant Wallet Top Up',
                    style: AppTypography.h4(
                      color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: amountController,
                    keyboardType: TextInputType.number,
                    decoration: InputDecoration(
                      prefixIcon: const Icon(Icons.currency_rupee, size: 20),
                      labelText: 'Top-up Amount (INR)',
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                    ),
                  ),
                  const SizedBox(height: 16),
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton(
                      onPressed: isProcessing
                          ? null
                          : () async {
                              final amt = double.tryParse(amountController.text.trim()) ?? 0;
                              if (amt < 100) {
                                Fluttertoast.showToast(msg: 'Minimum top up is ₹100');
                                return;
                              }
                              setModalState(() => isProcessing = true);
                              try {
                                final order = await UserService.instance.createTopUpOrder(amt);
                                final isFullyDiscounted = order['isFullyDiscounted'] == true || ((order['finalPayableAmount'] as num?)?.toDouble() ?? amt) <= 0;
                                if (isFullyDiscounted) {
                                  if (ctx.mounted) {
                                    Navigator.pop(ctx);
                                  }
                                  _loadWallet();
                                  Fluttertoast.showToast(msg: 'Wallet credited successfully!');
                                  return;
                                }
                                final orderId = (order['orderId'] ?? order['razorpayOrderId']) as String;
                                final keyId = (order['keyId'] as String?) ?? const String.fromEnvironment('RAZORPAY_KEY_ID', defaultValue: '');
                                if (keyId.isEmpty) {
                                  Fluttertoast.showToast(msg: 'Payment gateway is not configured.');
                                  return;
                                }
                                if (ctx.mounted) {
                                  Navigator.pop(ctx);
                                }
                                final result = await RazorpayCheckoutService.instance.openCheckout(
                                  keyId: keyId,
                                  orderId: orderId,
                                  amount: amt,
                                  name: 'AdhocX Wallet Top-Up',
                                  description: 'Add funds to AdhocX wallet',
                                );
                                if (result.success && result.paymentId != null && result.signature != null) {
                                  await UserService.instance.verifyWalletTopUp(
                                    razorpayOrderId: result.orderId ?? orderId,
                                    razorpayPaymentId: result.paymentId!,
                                    razorpaySignature: result.signature!,
                                    amount: amt,
                                  );
                                  _loadWallet();
                                  Fluttertoast.showToast(msg: 'Wallet credited successfully!');
                                } else {
                                  final isCancelled = result.isCancelled ||
                                      (result.errorMessage ?? '').toLowerCase().contains('cancel') ||
                                      (result.errorMessage ?? '').toLowerCase() == 'undefined' ||
                                      (result.errorMessage ?? '').toLowerCase() == 'null';
                                  final displayMsg = isCancelled
                                      ? 'Payment cancelled by user'
                                      : ((result.errorMessage == null ||
                                              result.errorMessage!.trim().isEmpty ||
                                              result.errorMessage!.trim().toLowerCase() == 'undefined' ||
                                              result.errorMessage!.trim().toLowerCase() == 'null')
                                          ? 'Payment was cancelled or failed'
                                          : result.errorMessage!);
                                  Fluttertoast.showToast(
                                    msg: displayMsg,
                                    backgroundColor: isCancelled ? AppColors.slate700 : AppColors.error,
                                  );
                                }
                              } catch (e) {
                                setModalState(() => isProcessing = false);
                                AppToast.showError(e);
                              }
                            },
                      style: ElevatedButton.styleFrom(
                        backgroundColor: AppColors.primary,
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(vertical: 14),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                      ),
                      child: isProcessing
                          ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                          : const Text('Proceed to Pay & Top Up', style: TextStyle(fontWeight: FontWeight.bold)),
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      );
    },
    );
  }

  /// Cabs without a usable quote (added from a template, or older than the quote lifetime) get a
  /// fresh server price. Returns false when any cab could not be priced or any price changed, so the
  /// vendor sees the current total before anything is booked.
  Future<bool> _ensureFreshQuotes(RequirementDraftProvider draft) async {
    int changed = 0;
    final failed = <int>[];
    for (var i = 0; i < draft.cabs.length; i++) {
      final cab = draft.cabs[i];
      if (cab.hasValidQuote) continue;
      if (!cab.hasLocations) {
        failed.add(i + 1);
        continue;
      }
      try {
        final q = await UserService.instance.createDistanceTripQuote(
          pickupLat: cab.pickupLat,
          pickupLng: cab.pickupLng,
          pickupAddress: cab.pickupAddress,
          dropLat: cab.dropLat,
          dropLng: cab.dropLng,
          dropAddress: cab.dropAddress,
          vehicleCategory: cab.vehicleType,
          pickupIsOffice: cab.pickupIsOffice,
          dropIsOffice: cab.dropIsOffice,
          hasEscort: cab.hasEscort,
          pickupTime: cab.reportingDateTime,
          selectedRouteDistanceMeters: cab.stopWaypoints.isEmpty ? cab.selectedRouteDistanceMeters : null,
          selectedRouteSummary: cab.stopWaypoints.isEmpty ? cab.selectedRouteSummary : null,
          waypoints: cab.stopWaypoints.map((s) => s.toJson()).toList(),
        );
        final amount = (q['totalAmount'] as num?)?.toDouble();
        final quoteId = q['quoteId']?.toString();
        if (quoteId == null || amount == null) {
          failed.add(i + 1);
          continue;
        }
        if ((amount - cab.estimatedFare).abs() >= 0.5) changed++;
        draft.updateCab(
          i,
          cab.copyWith(
            estimatedFare: amount,
            escortFee: cab.hasEscort ? ((q['escortFareRupees'] as num?)?.toDouble() ?? cab.escortFee) : 0.0,
            quoteId: quoteId,
            quoteExpiresAt: DateTime.tryParse(q['expiresAt']?.toString() ?? ''),
          ),
        );
      } catch (_) {
        failed.add(i + 1);
      }
    }
    if (failed.isNotEmpty) {
      Fluttertoast.showToast(
        msg: 'Cab ${failed.map((n) => '#$n').join(', ')} could not be priced. Edit the route or try again.',
        backgroundColor: AppColors.error,
        textColor: Colors.white,
      );
      return false;
    }
    if (changed > 0) {
      Fluttertoast.showToast(
        msg: 'Prices were refreshed for $changed cab(s). Check the total and tap deploy again.',
        backgroundColor: AppColors.warning,
        textColor: Colors.white,
      );
      return false;
    }
    return true;
  }

  Future<void> _handleDeployAllCabs() async {
    final draft = context.read<RequirementDraftProvider>();
    if (draft.cabs.isEmpty) {
      Fluttertoast.showToast(
        msg: 'Please add at least one cab to deploy.',
        backgroundColor: AppColors.error,
        textColor: Colors.white,
      );
      return;
    }

    setState(() => _isDeploying = true);
    final quotesReady = await _ensureFreshQuotes(draft);
    if (!mounted) return;
    setState(() => _isDeploying = false);
    if (!quotesReady) return;

    final double discount = ((_appliedCoupon?['discountAmount'] as num?)?.toDouble() ?? 0.0);
    final double netTotal = (draft.cartTotalEstimatedFare - discount).clamp(0.0, double.infinity);

    // Check wallet balance
    if (FeatureFlags.isVendorWalletEnabled &&
        _walletBalance != null &&
        _walletBalance! < netTotal) {
      Fluttertoast.showToast(
        msg: 'Insufficient wallet balance. Please top up to deploy fleet.',
        backgroundColor: AppColors.error,
        textColor: Colors.white,
      );
      _showTopUpBottomSheet();
      return;
    }

    setState(() => _isDeploying = true);

    // Show parallel deployment progress dialog
    final List<String> deploymentLogs = [];
    final List<bool> completedFlags = List.filled(draft.cabs.length, false);

    final isDark = Theme.of(context).brightness == Brightness.dark;

    showModalBottomSheet(
      context: context,
      useRootNavigator: true,
      isDismissible: false,
      enableDrag: false,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (dialogCtx) {
        return StatefulBuilder(
          builder: (context, setDialogState) {
            return Container(
              decoration: BoxDecoration(
                color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.xl)),
              ),
              padding: const EdgeInsets.all(AppSpacing.xl),
              child: SafeArea(
                top: false,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Center(
                      child: Container(
                        width: 38,
                        height: 4,
                        margin: const EdgeInsets.only(bottom: AppSpacing.md),
                        decoration: BoxDecoration(
                          color: isDark ? AppColors.borderSubtleDark : AppColors.borderSubtleLight,
                          borderRadius: AppRadius.borderPill,
                        ),
                      ),
                    ),
                    Row(
                      children: [
                        Container(
                          width: 40,
                          height: 40,
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: AppColors.primary.withValues(alpha: 0.12),
                            shape: BoxShape.circle,
                          ),
                          child: const CircularProgressIndicator(strokeWidth: 2.5),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Parallel Fleet Dispatch',
                                style: AppTypography.h3(
                                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                'Broadcasting ${draft.cabs.length} cabs in parallel...',
                                style: AppTypography.caption(
                                  color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: AppSpacing.md),
                    ConstrainedBox(
                      constraints: BoxConstraints(
                        maxHeight: MediaQuery.of(context).size.height * 0.4,
                      ),
                      child: ListView.separated(
                        shrinkWrap: true,
                        itemCount: draft.cabs.length,
                        separatorBuilder: (_, __) => const SizedBox(height: 8),
                        itemBuilder: (context, idx) {
                          final cab = draft.cabs[idx];
                          final isDone = completedFlags[idx];
                          return Container(
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                            decoration: BoxDecoration(
                              color: isDone
                                  ? AppColors.success.withValues(alpha: 0.08)
                                  : (isDark ? AppColors.bgDark : AppColors.slate100),
                              borderRadius: BorderRadius.circular(AppRadius.md),
                              border: Border.all(
                                color: isDone
                                    ? AppColors.success.withValues(alpha: 0.3)
                                    : (isDark ? AppColors.borderDark : AppColors.borderLight),
                              ),
                            ),
                            child: Row(
                              children: [
                                Icon(
                                  isDone ? Icons.check_circle_rounded : Icons.search_rounded,
                                  size: 18,
                                  color: isDone ? AppColors.success : AppColors.primary,
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Text(
                                    'Cab #${idx + 1}: ${cab.vehicleLabel} (${cab.pickupShort} → ${cab.dropShort})',
                                    style: TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.w600,
                                      color: isDone
                                          ? AppColors.success
                                          : (isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight),
                                    ),
                                  ),
                                ),
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                  decoration: BoxDecoration(
                                    color: (isDone ? AppColors.success : AppColors.primary).withValues(alpha: 0.12),
                                    borderRadius: BorderRadius.circular(AppRadius.pill),
                                  ),
                                  child: Text(
                                    isDone ? 'Dispatched' : 'Searching...',
                                    style: TextStyle(
                                      fontSize: 10,
                                      fontWeight: FontWeight.w700,
                                      color: isDone ? AppColors.success : AppColors.primary,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          );
                        },
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );

    try {
      final List<dynamic> createdRequirements = [];
      final List<Object> deployErrors = [];
      final Set<int> deployedIndexes = {};
      final batchId = 'BATCH_${DateTime.now().millisecondsSinceEpoch}_${draft.cabs.length}';
      final groupName = _cartNameController.text.trim().isNotEmpty
          ? _cartNameController.text.trim()
          : draft.cartName;

      // Deploy each cab in parallel
      await Future.wait(
        draft.cabs.asMap().entries.map((entry) async {
          final idx = entry.key;
          final cab = entry.value;

          try {
            final res = await UserService.instance.createRequirement(
              vehicleType: cab.vehicleType,
              quantity: 1,
              fulfillmentMode: 'DIRECT_DISPATCH',
              pickupAddress: cab.pickupAddress,
              pickupLat: cab.pickupLat,
              pickupLng: cab.pickupLng,
              dropAddress: cab.dropAddress,
              dropLat: cab.dropLat,
              dropLng: cab.dropLng,
              reportingTime: cab.reportingDateTime,
              isScheduled: cab.isScheduled,
              hasEscort: cab.hasEscort,
              ratePerVehicle: cab.estimatedFare,
              notes: cab.buildFormattedNotes(
                batchId: batchId,
                groupName: groupName,
                cabIndex: idx + 1,
                totalCabs: draft.cabs.length,
              ),
              couponCode: _appliedCoupon?['code'] as String?,
              quoteId: cab.quoteId,
              selectedRouteDistanceMeters: cab.stopWaypoints.isEmpty ? cab.selectedRouteDistanceMeters : null,
              selectedRouteSummary: cab.stopWaypoints.isEmpty ? cab.selectedRouteSummary : null,
              waypoints: cab.stopWaypoints.map((s) => s.toJson()).toList(),
            );
            createdRequirements.add(res);
            deployedIndexes.add(idx);
            completedFlags[idx] = true;
          } catch (err) {
            completedFlags[idx] = true;
            deployErrors.add(err);
            deploymentLogs.add('Cab #${idx + 1} deployment notice: $err');
          }
        }),
      );

      // Dismiss dialog
      if (mounted) {
        Navigator.of(context, rootNavigator: true).pop();
      }

      setState(() => _isDeploying = false);

      // Server-side review gate: keep the cart intact and ask for the owed rating first
      final gateError = deployErrors.cast<Object?>().firstWhere(
            (e) => e is ApiException && e.statusCode == 403,
            orElse: () => null,
          );
      if (createdRequirements.isEmpty) {
        if (gateError != null && mounted && PendingReviewGate.handleBookingError(context, gateError)) {
          Fluttertoast.showToast(msg: 'Please rate your previous ride, then tap deploy again.');
          return;
        }
        if (!FeatureFlags.isVendorWalletEnabled &&
            deployErrors.any(FeatureFlags.isVendorRequirementWalletError)) {
          AppToast.showWarning(
            FeatureFlags.vendorPaymentGatewayPendingMessage,
            context: mounted ? context : null,
          );
          return;
        }
        final reason = deployErrors.isNotEmpty && deployErrors.first is ApiException
            ? (deployErrors.first as ApiException).message
            : 'Please check your connection and try again.';
        AppToast.showError(
          'No cabs were booked. $reason',
          context: mounted ? context : null,
        );
        return; // nothing booked: cart stays as it was
      }

      final totalCabs = draft.cabs.length;
      final totalDeploys = createdRequirements.length;
      Fluttertoast.showToast(
        msg: totalDeploys == totalCabs
            ? 'All $totalCabs cabs deployed to parallel driver search!'
            : '$totalDeploys of $totalCabs cabs booked. The rest are still in your cart.',
        backgroundColor: totalDeploys == totalCabs ? AppColors.success : AppColors.warning,
        textColor: Colors.white,
      );

      final firstReq = createdRequirements.first is Map<String, dynamic>
          ? createdRequirements.first as Map<String, dynamic>
          : <String, dynamic>{'vehicleType': 'MULTI_CAB_FLEET', 'quantity': totalDeploys, 'status': 'ACTIVE'};

      // Only remove cabs that were actually booked (highest index first keeps indexes valid)
      if (deployedIndexes.length == totalCabs) {
        draft.clearCart();
      } else {
        final sorted = deployedIndexes.toList()..sort((a, b) => b.compareTo(a));
        for (final i in sorted) {
          draft.removeCab(i);
        }
      }

      if (mounted) {
        context.push(
          AppRoutes.userRequirementPostedConfirmationScreen,
          extra: {
            ...firstReq,
            'isBatch': true,
            'batchId': batchId,
            'groupName': groupName,
            'totalCabs': totalDeploys,
            'deployedCount': totalDeploys,
          },
        );
      }
    } catch (e) {
      if (mounted) {
        Navigator.of(context, rootNavigator: true).pop();
        setState(() => _isDeploying = false);
      }
      Fluttertoast.showToast(
        msg: 'Deployment error: ${e.toString().replaceAll("Exception: ", "")}',
        backgroundColor: AppColors.error,
        textColor: Colors.white,
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final draft = context.watch<RequirementDraftProvider>();

    final double discount = ((_appliedCoupon?['discountAmount'] as num?)?.toDouble() ?? 0.0);
    final double netTotal = (draft.cartTotalEstimatedFare - discount).clamp(0.0, double.infinity);
    final bool isInsufficient = FeatureFlags.isVendorWalletEnabled &&
        _walletBalance != null &&
        _walletBalance! < netTotal;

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
          'Create Requirement',
          style: AppTypography.h3(
            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
            fontWeight: FontWeight.bold,
          ),
        ),
        actions: [
          IconButton(
            onPressed: _showSavedTemplatesBottomSheet,
            icon: const Icon(Icons.bookmark_rounded, color: AppColors.primary),
            tooltip: 'Saved Templates',
          ),
        ],
      ),
      body: SafeArea(
        child: Column(
          children: [
            // Main Manifest List
            Expanded(
              child: draft.cabs.isEmpty
                  ? Center(
                      child: SingleChildScrollView(
                        padding: const EdgeInsets.all(AppSpacing.xl),
                        child: ConstrainedBox(
                          constraints: const BoxConstraints(maxWidth: 420),
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Container(
                                width: 80,
                                height: 80,
                                decoration: BoxDecoration(
                                  color: AppColors.primary.withValues(alpha: 0.1),
                                  shape: BoxShape.circle,
                                ),
                                child: const Icon(Icons.add_shopping_cart_rounded, size: 40, color: AppColors.primary),
                              ),
                              const SizedBox(height: 16),
                              Text(
                                'Your Fleet Manifest is Empty',
                                style: AppTypography.h4(
                                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                  fontWeight: FontWeight.bold,
                                ),
                                textAlign: TextAlign.center,
                              ),
                              const SizedBox(height: 8),
                              Text(
                                'Add cabs with custom routes, timings, and passenger counts. All cabs will be searched in parallel.',
                                textAlign: TextAlign.center,
                                style: TextStyle(
                                  fontSize: 13,
                                  color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                ),
                              ),
                              const SizedBox(height: 24),
                              Row(
                                children: [
                                  Expanded(
                                    child: ElevatedButton.icon(
                                      onPressed: _openAddCabSheet,
                                      icon: const Icon(Icons.add_rounded, size: 20),
                                      label: const Text('Add First Cab', style: TextStyle(fontWeight: FontWeight.bold)),
                                      style: ElevatedButton.styleFrom(
                                        backgroundColor: AppColors.primary,
                                        foregroundColor: Colors.white,
                                        padding: const EdgeInsets.symmetric(vertical: 14),
                                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 10),
                                  Container(
                                    decoration: BoxDecoration(
                                      border: Border.all(color: AppColors.primary),
                                      borderRadius: BorderRadius.circular(AppRadius.md),
                                    ),
                                    child: IconButton(
                                      onPressed: _showSavedTemplatesBottomSheet,
                                      icon: const Icon(Icons.bookmark_rounded, color: AppColors.primary),
                                      tooltip: 'Saved Templates',
                                      padding: const EdgeInsets.all(12),
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      ),
                    )
                  : ListView(
                      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md, vertical: 8),
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(
                              child: Text(
                                'Cabs in Manifest (${draft.cabs.length})',
                                style: TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.bold,
                                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                ),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                            Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                IconButton(
                                  onPressed: _showSavedTemplatesBottomSheet,
                                  icon: const Icon(Icons.bookmarks_outlined, size: 18, color: AppColors.primary),
                                  tooltip: 'Saved Templates',
                                  visualDensity: VisualDensity.compact,
                                  padding: const EdgeInsets.symmetric(horizontal: 4),
                                  constraints: const BoxConstraints(),
                                ),
                                const SizedBox(width: 4),
                                TextButton(
                                  onPressed: () => draft.clearCart(),
                                  style: TextButton.styleFrom(
                                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
                                    minimumSize: Size.zero,
                                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                                  ),
                                  child: const Text('Clear All', style: TextStyle(fontSize: 11, color: AppColors.error)),
                                ),
                              ],
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),

                        if (draft.isEditingTemplate) ...[
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                            decoration: BoxDecoration(
                              color: AppColors.primary.withValues(alpha: 0.08),
                              borderRadius: BorderRadius.circular(AppRadius.md),
                              border: Border.all(
                                color: AppColors.primary.withValues(alpha: 0.3),
                              ),
                            ),
                            child: Row(
                              children: [
                                const Icon(Icons.edit_note_rounded, size: 18, color: AppColors.primary),
                                const SizedBox(width: 8),
                                const Expanded(
                                  child: Text(
                                    'Editing Saved Template — modify cabs or addresses and save.',
                                    style: TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.w600,
                                      color: AppColors.primary,
                                    ),
                                  ),
                                ),
                                TextButton(
                                  onPressed: () => draft.clearEditingTemplate(),
                                  style: TextButton.styleFrom(
                                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                    minimumSize: Size.zero,
                                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                                  ),
                                  child: const Text('Cancel', style: TextStyle(fontSize: 11)),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(height: 8),
                        ],

                        // Manifest / Template Name + Save as Template
                        Container(
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                            borderRadius: BorderRadius.circular(AppRadius.md),
                            border: Border.all(
                              color: isDark ? AppColors.borderDark : AppColors.borderLight,
                            ),
                          ),
                          child: Row(
                            children: [
                              Expanded(
                                child: TextField(
                                  controller: _cartNameController,
                                  onChanged: (v) => draft.setCartName(v),
                                  decoration: const InputDecoration(
                                    labelText: 'Manifest / Template Name',
                                    hintText: 'e.g. Morning Tech Park Shift',
                                    isDense: true,
                                    border: InputBorder.none,
                                    contentPadding: EdgeInsets.zero,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              OutlinedButton.icon(
                                onPressed: () => _saveDraftAsTemplate(draft),
                                icon: Icon(
                                  draft.isEditingTemplate
                                      ? Icons.save_outlined
                                      : Icons.bookmark_add_outlined,
                                  size: 16,
                                ),
                                label: Text(
                                  draft.isEditingTemplate ? 'Save Changes' : 'Save Template',
                                  style: const TextStyle(fontSize: 11),
                                ),
                                style: OutlinedButton.styleFrom(
                                  foregroundColor: AppColors.primary,
                                  side: const BorderSide(color: AppColors.primary),
                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 10),

                        // List of Cabs
                        ...draft.cabs.asMap().entries.map((entry) {
                          final idx = entry.key;
                          final cab = entry.value;

                          return Container(
                            margin: const EdgeInsets.only(bottom: 12),
                            decoration: BoxDecoration(
                              color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                              borderRadius: BorderRadius.circular(AppRadius.lg),
                              border: Border.all(
                                color: isDark ? AppColors.borderDark : AppColors.borderLight,
                              ),
                            ),
                            child: Column(
                              children: [
                                // Closed / Collapsed Header Bar
                                InkWell(
                                  onTap: () => draft.toggleCabExpanded(idx),
                                  borderRadius: BorderRadius.circular(AppRadius.lg),
                                  child: Padding(
                                    padding: const EdgeInsets.all(12),
                                    child: Row(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        // Vehicle Icon
                                        Container(
                                          padding: const EdgeInsets.all(10),
                                          decoration: BoxDecoration(
                                            color: AppColors.primary.withValues(alpha: 0.12),
                                            borderRadius: BorderRadius.circular(AppRadius.md),
                                          ),
                                          child: Icon(
                                            Icons.directions_car_rounded,
                                            color: AppColors.primary,
                                            size: 22,
                                          ),
                                        ),
                                        const SizedBox(width: 12),

                                        // Summary Content
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            children: [
                                              Row(
                                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                                children: [
                                                  Expanded(
                                                    child: Text(
                                                      'Cab #${idx + 1} • ${cab.vehicleLabel}',
                                                      style: const TextStyle(
                                                        fontWeight: FontWeight.bold,
                                                        fontSize: 14,
                                                      ),
                                                      maxLines: 1,
                                                      overflow: TextOverflow.ellipsis,
                                                    ),
                                                  ),
                                                  const SizedBox(width: 8),
                                                  Container(
                                                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                                    decoration: BoxDecoration(
                                                      color: AppColors.success.withValues(alpha: 0.12),
                                                      borderRadius: BorderRadius.circular(AppRadius.sm),
                                                    ),
                                                    child: Text(
                                                      '₹${cab.estimatedFare.toStringAsFixed(0)}',
                                                      style: const TextStyle(
                                                        fontSize: 13,
                                                        fontWeight: FontWeight.bold,
                                                        color: AppColors.success,
                                                      ),
                                                    ),
                                                  ),
                                                ],
                                              ),
                                              const SizedBox(height: 4),

                                              if (!cab.isExpanded) ...[
                                                // Route Summary (marked as Pickup & Drop when collapsed)
                                                Text(
                                                  'Pickup: ${cab.pickupAddress}',
                                                  style: const TextStyle(
                                                    fontSize: 12,
                                                    fontWeight: FontWeight.w600,
                                                    color: AppColors.primary,
                                                  ),
                                                  maxLines: 1,
                                                  overflow: TextOverflow.ellipsis,
                                                ),
                                                const SizedBox(height: 2),
                                                Text(
                                                  'Drop: ${cab.dropAddress}',
                                                  style: TextStyle(
                                                    fontSize: 12,
                                                    fontWeight: FontWeight.w600,
                                                    color: isDark
                                                        ? AppColors.textPrimaryDark
                                                        : AppColors.textPrimaryLight,
                                                  ),
                                                  maxLines: 1,
                                                  overflow: TextOverflow.ellipsis,
                                                ),
                                                const SizedBox(height: 6),
                                              ],

                                              // Chips row
                                              Wrap(
                                                spacing: 6,
                                                runSpacing: 4,
                                                children: [
                                                  _buildMiniChip(
                                                    Icons.calendar_today_rounded,
                                                    '${cab.pickupDate}, ${cab.pickupTime}',
                                                    isDark,
                                                  ),
                                                  _buildMiniChip(
                                                    Icons.people_outline,
                                                    '${cab.passengers} pax',
                                                    isDark,
                                                  ),
                                                  if (cab.effectiveStopAddresses.isNotEmpty)
                                                    _buildMiniChip(
                                                      Icons.alt_route_rounded,
                                                      '${cab.effectiveStopAddresses.length} ${cab.effectiveStopAddresses.length == 1 ? 'stop' : 'stops'}',
                                                      isDark,
                                                      chipColor: AppColors.warning,
                                                    ),
                                                  if (cab.hasEscort)
                                                    _buildMiniChip(
                                                      Icons.shield_outlined,
                                                      cab.escortFee > 0
                                                          ? 'Escort (+₹${cab.escortFee.toStringAsFixed(0)})'
                                                          : 'Security Escort',
                                                      isDark,
                                                      chipColor: AppColors.accentPurple,
                                                    ),
                                                ],
                                              ),
                                            ],
                                          ),
                                        ),

                                        // Expand chevron
                                        Icon(
                                          cab.isExpanded ? Icons.expand_less : Icons.expand_more,
                                          color: AppColors.slate400,
                                        ),
                                      ],
                                    ),
                                  ),
                                ),

                                // Expanded Details View
                                if (cab.isExpanded) ...[
                                  const Divider(height: 1),
                                  Padding(
                                    padding: const EdgeInsets.all(12),
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        // Direction
                                        Row(
                                          children: [
                                            const Icon(Icons.swap_horiz_rounded, size: 16, color: AppColors.primary),
                                            const SizedBox(width: 6),
                                            Expanded(
                                              child: Text(
                                                'Route: ${cab.routeSummary}',
                                                style: TextStyle(
                                                  fontSize: 12,
                                                  fontWeight: FontWeight.w600,
                                                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                                ),
                                                maxLines: 2,
                                                overflow: TextOverflow.ellipsis,
                                              ),
                                            ),
                                          ],
                                        ),
                                        const SizedBox(height: 8),

                                        // Pickup, Intermediate Stops & Drop full addresses
                                        Row(
                                          crossAxisAlignment: CrossAxisAlignment.start,
                                          children: [
                                            const Padding(
                                              padding: EdgeInsets.only(top: 4),
                                              child: Icon(Icons.circle, size: 8, color: AppColors.success),
                                            ),
                                            const SizedBox(width: 8),
                                            Expanded(
                                              child: Text('Pickup: ${cab.pickupAddress}',
                                                  style: const TextStyle(fontSize: 12)),
                                            ),
                                          ],
                                        ),
                                        for (int sIdx = 0; sIdx < cab.effectiveStopAddresses.length; sIdx++) ...[
                                          const SizedBox(height: 6),
                                          Row(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            children: [
                                              const Padding(
                                                padding: EdgeInsets.only(top: 4),
                                                child: Icon(Icons.circle, size: 8, color: AppColors.warning),
                                              ),
                                              const SizedBox(width: 8),
                                              Expanded(
                                                child: Text(
                                                  'Stop ${sIdx + 1}: ${cab.effectiveStopAddresses[sIdx]}',
                                                  style: const TextStyle(fontSize: 12),
                                                ),
                                              ),
                                            ],
                                          ),
                                        ],
                                        const SizedBox(height: 6),
                                        Row(
                                          crossAxisAlignment: CrossAxisAlignment.start,
                                          children: [
                                            const Padding(
                                              padding: EdgeInsets.only(top: 4),
                                              child: Icon(Icons.circle, size: 8, color: AppColors.error),
                                            ),
                                            const SizedBox(width: 8),
                                            Expanded(
                                              child: Text(
                                                '${cab.effectiveStopAddresses.isNotEmpty ? 'Final Drop' : 'Drop'}: ${cab.dropAddress}',
                                                style: const TextStyle(fontSize: 12),
                                              ),
                                            ),
                                          ],
                                        ),

                                        if (cab.additionalInfo.isNotEmpty) ...[
                                          const SizedBox(height: 6),
                                          Text(
                                            'Notes: ${cab.additionalInfo}',
                                            style: TextStyle(
                                              fontSize: 11,
                                              fontStyle: FontStyle.italic,
                                              color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                            ),
                                          ),
                                        ],

                                        if (cab.formattedDistance.isNotEmpty) ...[
                                          const SizedBox(height: 6),
                                          Text(
                                            'Road Telemetry: ${cab.formattedDistance} (~${cab.formattedEta})',
                                            style: TextStyle(
                                              fontSize: 11,
                                              color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                            ),
                                          ),
                                        ],

                                        const SizedBox(height: 12),

                                        // Action buttons (Edit, Duplicate, Remove)
                                        Align(
                                          alignment: Alignment.centerRight,
                                          child: Wrap(
                                            alignment: WrapAlignment.end,
                                            spacing: 8,
                                            runSpacing: 6,
                                            children: [
                                              OutlinedButton.icon(
                                                onPressed: () => _duplicateCab(cab),
                                                icon: const Icon(Icons.copy_rounded, size: 14),
                                                label: const Text('Clone', style: TextStyle(fontSize: 11)),
                                                style: OutlinedButton.styleFrom(
                                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                                                ),
                                              ),
                                              OutlinedButton.icon(
                                                onPressed: () => _openEditCabSheet(idx, cab),
                                                icon: const Icon(Icons.edit_outlined, size: 14),
                                                label: const Text('Edit', style: TextStyle(fontSize: 11)),
                                                style: OutlinedButton.styleFrom(
                                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                                                ),
                                              ),
                                              OutlinedButton.icon(
                                                onPressed: () => draft.removeCab(idx),
                                                icon: const Icon(Icons.delete_outline, size: 14, color: AppColors.error),
                                                label: const Text('Remove', style: TextStyle(fontSize: 11, color: AppColors.error)),
                                                style: OutlinedButton.styleFrom(
                                                  foregroundColor: AppColors.error,
                                                  side: const BorderSide(color: AppColors.error),
                                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          );
                        }),

                        // "+ Add More Cab" Button
                        OutlinedButton.icon(
                          onPressed: _openAddCabSheet,
                          icon: const Icon(Icons.add_circle_outline, size: 18),
                          label: const Text('+ Add More Cab to Booking',
                              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
                          style: OutlinedButton.styleFrom(
                            foregroundColor: AppColors.primary,
                            side: BorderSide(color: AppColors.primary.withValues(alpha: 0.6), style: BorderStyle.solid),
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                          ),
                        ),
                        const SizedBox(height: 20),
                      ],
                    ),
            ),

            // Bottom Sticky Panel (Promo code, Wallet, Summary, Deploy)
            if (draft.cabs.isNotEmpty)
              Container(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
                decoration: BoxDecoration(
                  color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
                  boxShadow: [
                    BoxShadow(
                      color: Colors.black.withValues(alpha: 0.08),
                      blurRadius: 10,
                      offset: const Offset(0, -3),
                    ),
                  ],
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    // Promo code row
                    Row(
                      children: [
                        Expanded(
                          child: SizedBox(
                            height: 40,
                            child: TextField(
                              controller: _couponController,
                              textCapitalization: TextCapitalization.characters,
                              onChanged: (_) {
                                setState(() {
                                  if (_couponError != null) _couponError = null;
                                });
                              },
                              decoration: InputDecoration(
                                hintText: 'Enter promo code (e.g. ADHOC100)',
                                hintStyle: const TextStyle(fontSize: 12),
                                isDense: true,
                                prefixIcon: const Icon(Icons.local_offer_outlined, size: 18, color: AppColors.primary),
                                contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                                border: OutlineInputBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        SizedBox(
                          height: 40,
                          child: OutlinedButton(
                            onPressed: _isValidatingCoupon
                                ? null
                                : () => _applyCoupon(draft.cartTotalEstimatedFare),
                            style: OutlinedButton.styleFrom(
                              foregroundColor: AppColors.primary,
                              side: const BorderSide(color: AppColors.primary),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
                            ),
                            child: _isValidatingCoupon
                                ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2))
                                : const Text('APPLY', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12)),
                          ),
                        ),
                      ],
                    ),

                    if (_couponError != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Align(
                          alignment: Alignment.centerLeft,
                          child: Text(_couponError!, style: const TextStyle(fontSize: 11, color: AppColors.error)),
                        ),
                      ),

                    if (_appliedCoupon != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Row(
                          children: [
                            const Icon(Icons.check_circle, size: 14, color: AppColors.success),
                            const SizedBox(width: 4),
                            Text(
                              '${_appliedCoupon!['code']}: ₹${discount.toStringAsFixed(0)} discount applied!',
                              style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: AppColors.success),
                            ),
                          ],
                        ),
                      ),

                    if (FeatureFlags.isVendorWalletEnabled) ...[
                      const SizedBox(height: 10),

                      // Wallet Balance
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                        decoration: BoxDecoration(
                          color: isInsufficient
                              ? AppColors.error.withValues(alpha: 0.08)
                              : (isDark ? AppColors.bgDark : AppColors.slate100),
                          borderRadius: BorderRadius.circular(AppRadius.md),
                          border: Border.all(
                            color: isInsufficient
                                ? AppColors.error.withValues(alpha: 0.3)
                                : Colors.transparent,
                          ),
                        ),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(
                              child: Row(
                                children: [
                                  Icon(
                                    Icons.account_balance_wallet_outlined,
                                    size: 16,
                                    color: isInsufficient ? AppColors.error : AppColors.primary,
                                  ),
                                  const SizedBox(width: 6),
                                  Expanded(
                                    child: Text(
                                      _isLoadingWallet
                                          ? 'Checking Wallet...'
                                          : 'Wallet: ₹${(_walletBalance ?? 0.0).toStringAsFixed(0)} Available',
                                      style: TextStyle(
                                        fontSize: 12,
                                        fontWeight: FontWeight.bold,
                                        color: isInsufficient ? AppColors.error : null,
                                      ),
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 8),
                            InkWell(
                              onTap: _showTopUpBottomSheet,
                              child: const Text('+ Top Up', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: AppColors.primary)),
                            ),
                          ],
                        ),
                      ),
                    ],

                    const SizedBox(height: 10),

                    // Summary & Deploy Button Row
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${draft.cabs.length} Cabs Selected',
                                style: TextStyle(
                                  fontSize: 11,
                                  color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                                ),
                              ),
                              Text(
                                '₹${netTotal.toStringAsFixed(0)}',
                                style: const TextStyle(
                                  fontSize: 20,
                                  fontWeight: FontWeight.bold,
                                  color: AppColors.primary,
                                ),
                              ),
                            ],
                          ),
                        ),
                        if (draft.isEditingTemplate) ...[
                          OutlinedButton(
                            onPressed: () => _saveDraftAsTemplate(draft),
                            style: OutlinedButton.styleFrom(
                              foregroundColor: AppColors.primary,
                              side: const BorderSide(color: AppColors.primary),
                              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 14),
                            ),
                            child: const Text('Save Template', style: TextStyle(fontSize: 12)),
                          ),
                          const SizedBox(width: 8),
                        ],
                        Expanded(
                          flex: 2,
                          child: AppPrimaryButton(
                            text: 'Review & Deploy (${draft.cabs.length})',
                            isLoading: _isDeploying,
                            onPressed: _handleDeployAllCabs,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildMiniChip(IconData icon, String text, bool isDark, {Color? chipColor}) {
    final color = chipColor ?? AppColors.primary;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(4),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 11, color: color),
          const SizedBox(width: 3),
          Flexible(
            child: Text(
              text,
              style: TextStyle(
                fontSize: 10,
                fontWeight: FontWeight.bold,
                color: color,
              ),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
          ),
        ],
      ),
    );
  }
}
