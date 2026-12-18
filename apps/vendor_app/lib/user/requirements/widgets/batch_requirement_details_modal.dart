import 'package:flutter/material.dart';
import 'package:fluttertoast/fluttertoast.dart';
import 'package:go_router/go_router.dart';
import '../../../routes/app_routes.dart';
import '../../../services/user_service.dart';
import '../../../shared/theme/app_colors.dart';
import '../../../shared/theme/app_radius.dart';
import '../../../shared/theme/app_spacing.dart';
import '../../../shared/theme/app_typography.dart';
import '../models/cab_cart_item.dart';
import '../models/fleet_template_model.dart';
import '../services/fleet_template_service.dart';
import '../../../core/utils/app_toast.dart';
import '../../../core/utils/location_address_utils.dart';

class BatchRequirementDetailsModal extends StatefulWidget {
  final String groupName;
  final String batchId;
  final List<Map<String, dynamic>> items;
  final VoidCallback onRefreshNeeded;

  const BatchRequirementDetailsModal({
    super.key,
    required this.groupName,
    required this.batchId,
    required this.items,
    required this.onRefreshNeeded,
  });

  @override
  State<BatchRequirementDetailsModal> createState() => _BatchRequirementDetailsModalState();
}

class _BatchRequirementDetailsModalState extends State<BatchRequirementDetailsModal> {
  bool _isSavingTemplate = false;

  int get totalVehicles => widget.items.fold(0, (sum, it) {
        final rawQ = (it['quantity'] as num?)?.toInt() ?? 1;
        final statusStr = it['status']?.toString().toUpperCase() ?? '';
        final q = (rawQ <= 0 && statusStr == 'CANCELLED') ? 1 : (rawQ <= 0 ? 1 : rawQ);
        return sum + q;
      });

  int get fulfilledVehicles =>
      widget.items.fold(0, (sum, it) => sum + ((it['assignedQuantity'] as num?)?.toInt() ?? 0));

  double get totalAmount => widget.items.fold(
      0.0,
      (sum, it) =>
          sum +
          ((it['totalAmount'] as num?)?.toDouble() ??
              (it['ratePerVehicle'] as num?)?.toDouble() ??
              0.0));

  String get overallStatus {
    if (widget.items.isEmpty) return 'POSTED';
    final allCompleted = widget.items.every(
        (it) => it['status'] == 'COMPLETED' || it['status'] == 'FULFILLED');
    if (allCompleted) return 'COMPLETED';

    final allCancelled = widget.items.every((it) => it['status'] == 'CANCELLED');
    if (allCancelled) return 'CANCELLED';

    final anyInProgress = widget.items.any((it) =>
        it['status'] == 'IN_PROGRESS' ||
        ((it['assignedQuantity'] as num?)?.toInt() ?? 0) > 0);
    if (anyInProgress) return 'IN_PROGRESS';

    final allNoDriver = widget.items.every((it) => it['status'] == 'NO_DRIVER_AVAILABLE');
    if (allNoDriver) return 'NO_DRIVER_AVAILABLE';

    return 'DISPATCHING';
  }

  Color _getStatusColor(String status) {
    if (status == 'COMPLETED' || status == 'FULFILLED') return AppColors.success;
    if (status == 'IN_PROGRESS' || status == 'PARTIALLY_FULFILLED') return AppColors.primary;
    if (status == 'NO_DRIVER_AVAILABLE') return AppColors.warning;
    if (status == 'CANCELLED') return AppColors.error;
    return AppColors.info;
  }

  Future<void> _saveBatchAsTemplate() async {
    setState(() => _isSavingTemplate = true);

    try {
      final List<CabCartItem> templateCabs = [];
      for (int i = 0; i < widget.items.length; i++) {
        final it = widget.items[i];
        final vehicleType = it['vehicleType']?.toString() ?? '';
        if (vehicleType.isEmpty) continue;
        final pickupAddress = LocationAddressUtils.extractAddress(it, isPickup: true);
        final dropAddress = LocationAddressUtils.extractAddress(it, isPickup: false);
        final reportingTimeStr = it['reportingTime']?.toString();
        DateTime reporting = DateTime.now();
        if (reportingTimeStr != null) {
          reporting = (DateTime.tryParse(reportingTimeStr) ?? reporting).toLocal();
        }
        final isScheduled = it['isScheduled'] == true ||
            reporting.isAfter(DateTime.now().add(const Duration(minutes: 5)));

        // Last booked price, shown until the cab is re-priced by the server before booking.
        final fare = (it['ratePerVehicle'] as num?)?.toDouble() ?? (it['totalAmount'] as num?)?.toDouble() ?? 0.0;

        final notes = it['notes']?.toString() ?? '';
        final pickupInstructions = CabCartItem.parsePickupGuide(notes);
        final dropInstructions = CabCartItem.parseDropGuide(notes);

        final pLat = (it['pickupLocation']?['latitude'] as num?)?.toDouble() ?? 0.0;
        final pLng = (it['pickupLocation']?['longitude'] as num?)?.toDouble() ?? 0.0;
        final dLat = (it['dropLocation']?['latitude'] as num?)?.toDouble() ?? 0.0;
        final dLng = (it['dropLocation']?['longitude'] as num?)?.toDouble() ?? 0.0;

        final rawQty = (it['quantity'] as num?)?.toInt() ?? 1;
        final expandCount = rawQty > 0 ? rawQty : 1;

        for (int copy = 0; copy < expandCount; copy++) {
          templateCabs.add(
            CabCartItem(
              id: 'tmpl_cab_${DateTime.now().millisecondsSinceEpoch}_${i}_$copy',
              vehicleType: vehicleType,
              vehicleLabel: it['categoryLabel']?.toString() ?? vehicleType,
              passengers: (it['passengers'] as num?)?.toInt() ?? 1,
              pickupAddress: pickupAddress,
              pickupLat: pLat,
              pickupLng: pLng,
              pickupIsOffice: CabCartItem.parsePickupIsOffice(notes),
              pickupInstructions: pickupInstructions,
              dropAddress: dropAddress,
              dropLat: dLat,
              dropLng: dLng,
              dropIsOffice: CabCartItem.parseDropIsOffice(notes),
              dropInstructions: dropInstructions,
              tripType: 'One Way',
              hasEscort: it['hasEscort'] == true || CabCartItem.parseHasEscort(notes),
              escortFee: (it['escortFareRupees'] as num?)?.toDouble() ?? 0.0,
              isScheduled: isScheduled,
              pickupDate: '${reporting.year}-${reporting.month.toString().padLeft(2, '0')}-${reporting.day.toString().padLeft(2, '0')}',
              pickupTime: '${reporting.hour > 12 ? reporting.hour - 12 : (reporting.hour == 0 ? 12 : reporting.hour)}:${reporting.minute.toString().padLeft(2, '0')} ${reporting.hour >= 12 ? 'PM' : 'AM'}',
              reportingDateTime: reporting,
              selectedRouteDistanceMeters: (it['selectedRouteDistanceMeters'] as num?)?.toInt(),
              selectedRouteSummary: it['selectedRouteSummary']?.toString(),
              estimatedFare: fare,
            ),
          );
        }
      }

      if (templateCabs.isEmpty) {
        if (mounted) {
          AppToast.showWarning('No valid cab routes found to save as a template.', context: context);
        }
        return;
      }

      final template = FleetTemplate(
        id: 'tmpl_${DateTime.now().millisecondsSinceEpoch}',
        name: widget.groupName,
        cabs: templateCabs,
        createdAt: DateTime.now(),
        notes: 'Saved from batch ${widget.batchId}',
      );

      await FleetTemplateService.instance.saveTemplate(template);

      Fluttertoast.showToast(
        msg: 'Batch saved as template "${widget.groupName}"! Available for 1-click daily runs.',
        backgroundColor: AppColors.success,
        textColor: Colors.white,
      );
    } catch (e) {
      if (mounted) {
        AppToast.showError(e, context: context);
      }
    } finally {
      if (mounted) setState(() => _isSavingTemplate = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final statusColor = _getStatusColor(overallStatus);

    return Container(
      constraints: BoxConstraints(
        maxHeight: MediaQuery.of(context).size.height * 0.88,
      ),
      decoration: BoxDecoration(
        color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.xl)),
      ),
      child: SafeArea(
        top: false,
        child: Column(
          children: [
            // Handle Bar
            Center(
              child: Container(
                width: 40,
                height: 4,
                margin: const EdgeInsets.only(top: 12, bottom: 8),
                decoration: BoxDecoration(
                  color: isDark ? AppColors.slate700 : AppColors.slate300,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
            ),

            // Modal Header
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md, vertical: 8),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: AppColors.primary.withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(AppRadius.md),
                    ),
                    child: const Icon(Icons.corporate_fare_rounded, color: AppColors.primary, size: 24),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          widget.groupName,
                          style: AppTypography.h3(
                            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                            fontWeight: FontWeight.bold,
                          ),
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                        ),
                        const SizedBox(height: 2),
                        Text(
                          'Batch ID: ${widget.batchId}',
                          style: TextStyle(
                            fontSize: 11,
                            color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                            fontFamily: 'monospace',
                          ),
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    icon: const Icon(Icons.close),
                    onPressed: () => Navigator.pop(context),
                  ),
                ],
              ),
            ),

            // Group Metrics Card & Save as Template Button
            Container(
              margin: const EdgeInsets.symmetric(horizontal: AppSpacing.md, vertical: 6),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: isDark ? AppColors.surfaceElevatedDark : AppColors.surfaceElevatedLight,
                borderRadius: BorderRadius.circular(AppRadius.lg),
                border: Border.all(
                  color: isDark ? AppColors.borderDark : AppColors.borderLight,
                ),
              ),
              child: Column(
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      // Status badge
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                        decoration: BoxDecoration(
                          color: statusColor.withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(AppRadius.sm),
                        ),
                        child: Text(
                          overallStatus.replaceAll('_', ' '),
                          style: TextStyle(
                            color: statusColor,
                            fontSize: 11,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                      // Fulfilled indicator
                      Text(
                        'Progress: $fulfilledVehicles/$totalVehicles Fulfilled',
                        style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.bold,
                          color: AppColors.primary,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  // Progress bar
                  ClipRRect(
                    borderRadius: BorderRadius.circular(AppRadius.full),
                    child: LinearProgressIndicator(
                      value: totalVehicles > 0 ? (fulfilledVehicles / totalVehicles) : 0.0,
                      backgroundColor: isDark ? AppColors.slate800 : AppColors.slate200,
                      valueColor: AlwaysStoppedAnimation<Color>(
                        fulfilledVehicles == totalVehicles ? AppColors.success : AppColors.primary,
                      ),
                      minHeight: 6,
                    ),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        'Total Manifest Fare: ₹${totalAmount.toStringAsFixed(0)}',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.bold,
                          color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                        ),
                      ),
                      Container(
                        decoration: BoxDecoration(
                          border: Border.all(color: AppColors.primary),
                          borderRadius: BorderRadius.circular(AppRadius.md),
                        ),
                        child: IconButton(
                          onPressed: _isSavingTemplate ? null : _saveBatchAsTemplate,
                          icon: _isSavingTemplate
                              ? const SizedBox(
                                  width: 16,
                                  height: 16,
                                  child: CircularProgressIndicator(strokeWidth: 2, color: AppColors.primary),
                                )
                              : const Icon(Icons.bookmark_add_outlined, size: 18, color: AppColors.primary),
                          tooltip: 'Save as Template',
                          visualDensity: VisualDensity.compact,
                          padding: const EdgeInsets.all(6),
                          constraints: const BoxConstraints(),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),

            // Subheader: Individual Cabs / Orders
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 6),
              child: Row(
                children: [
                  Text(
                    'Vehicles & Orders in this Batch (${widget.items.length})',
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.bold,
                      color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                    ),
                  ),
                ],
              ),
            ),

            // List of Individual Cabs in this Batch
            Expanded(
              child: ListView.separated(
                padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md, vertical: 6),
                itemCount: widget.items.length,
                separatorBuilder: (context, index) => const SizedBox(height: 10),
                itemBuilder: (context, index) {
                  final item = widget.items[index];
                  return _buildCabItemCard(item, index + 1, isDark);
                },
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildCabItemCard(Map<String, dynamic> item, int index, bool isDark) {
    final String id = item['id'] ?? '';
    final String vehicle = item['vehicleType'] ?? 'Vehicle category unavailable';
    final String pickup = LocationAddressUtils.extractAddress(item, isPickup: true);
    final String drop = LocationAddressUtils.extractAddress(item, isPickup: false);
    final String status = item['status'] ?? 'POSTED';
    final double amount = (item['ratePerVehicle'] as num?)?.toDouble() ??
        (item['totalAmount'] as num?)?.toDouble() ??
        0.0;

    final Color itemStatusColor = _getStatusColor(status);

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: isDark ? AppColors.surfaceElevatedDark : AppColors.surfaceElevatedLight,
        borderRadius: BorderRadius.circular(AppRadius.lg),
        border: Border.all(
          color: isDark ? AppColors.borderDark : AppColors.borderLight,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Header: Cab index, Vehicle, Status & Fare
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    decoration: BoxDecoration(
                      color: AppColors.primary.withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(AppRadius.sm),
                    ),
                    child: Text(
                      'Cab #$index',
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.bold,
                        color: AppColors.primary,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Text(
                    vehicle,
                    style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
                  ),
                ],
              ),
              Row(
                children: [
                  Text(
                    '₹${amount.toStringAsFixed(0)}',
                    style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13),
                  ),
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    decoration: BoxDecoration(
                      color: itemStatusColor.withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(AppRadius.sm),
                    ),
                    child: Text(
                      status.replaceAll('_', ' '),
                      style: TextStyle(
                        color: itemStatusColor,
                        fontSize: 10,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),

          const SizedBox(height: 8),

          // Pickup, Intermediate Stops, and Drop locations
          Builder(builder: (context) {
            final stops = LocationAddressUtils.extractIntermediateStops(item);
            return Column(
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Padding(
                      padding: EdgeInsets.only(top: 2),
                      child: Icon(Icons.trip_origin, size: 12, color: AppColors.primary),
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: RichText(
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        text: TextSpan(
                          style: TextStyle(
                            fontSize: 12,
                            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                          ),
                          children: [
                            const TextSpan(
                              text: 'Pickup: ',
                              style: TextStyle(fontWeight: FontWeight.bold, color: AppColors.primary),
                            ),
                            TextSpan(text: pickup),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
                for (int i = 0; i < stops.length; i++) ...[
                  const SizedBox(height: 4),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Padding(
                        padding: EdgeInsets.only(top: 2),
                        child: Icon(Icons.circle, size: 9, color: AppColors.warning),
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: RichText(
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          text: TextSpan(
                            style: TextStyle(
                              fontSize: 12,
                              color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                            ),
                            children: [
                              TextSpan(
                                text: 'Stop ${i + 1}: ',
                                style: const TextStyle(
                                  fontWeight: FontWeight.bold,
                                  color: AppColors.warning,
                                ),
                              ),
                              TextSpan(text: stops[i]),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
                const SizedBox(height: 4),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Padding(
                      padding: EdgeInsets.only(top: 2),
                      child: Icon(Icons.location_on, size: 12, color: AppColors.accentPurple),
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: RichText(
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        text: TextSpan(
                          style: TextStyle(
                            fontSize: 12,
                            color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
                          ),
                          children: [
                            TextSpan(
                              text: stops.isNotEmpty ? 'Final Drop: ' : 'Drop: ',
                              style: const TextStyle(fontWeight: FontWeight.bold, color: AppColors.accentPurple),
                            ),
                            TextSpan(text: drop),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            );
          }),

          const SizedBox(height: 10),

          // Action row
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              if (status == 'NO_DRIVER_AVAILABLE')
                TextButton.icon(
                  onPressed: () async {
                    try {
                      await UserService.instance.retryRequirement(id);
                      Fluttertoast.showToast(msg: 'Retrying driver dispatch for Cab #$index...');
                      widget.onRefreshNeeded();
                    } catch (e) {
                      AppToast.showError(e);
                    }
                  },
                  icon: const Icon(Icons.refresh, size: 14, color: AppColors.warning),
                  label: const Text('Retry Dispatch', style: TextStyle(fontSize: 11, color: AppColors.warning)),
                  style: TextButton.styleFrom(padding: EdgeInsets.zero),
                )
              else
                const SizedBox.shrink(),

              // View Full Trip Details Button
              InkWell(
                onTap: () {
                  Navigator.pop(context); // close batch sheet
                  context.push(
                    AppRoutes.userRequirementDetailsScreen,
                    extra: {'id': id, 'initialData': item},
                  );
                },
                borderRadius: BorderRadius.circular(AppRadius.sm),
                child: const Padding(
                  padding: EdgeInsets.symmetric(horizontal: 6, vertical: 4),
                  child: Row(
                    children: [
                      Text(
                        'View Trip Details',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.bold,
                          color: AppColors.primary,
                        ),
                      ),
                      SizedBox(width: 4),
                      Icon(Icons.arrow_forward_ios, size: 10, color: AppColors.primary),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
