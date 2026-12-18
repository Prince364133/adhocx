import 'package:flutter/material.dart';
import 'package:fluttertoast/fluttertoast.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import '../../../core/utils/app_toast.dart';
import '../../../routes/app_routes.dart';
import '../../../services/user_service.dart';
import '../../../shared/theme/app_colors.dart';
import '../../../shared/theme/app_radius.dart';
import '../../../shared/theme/app_spacing.dart';
import '../../../shared/theme/app_typography.dart';
import '../models/fleet_template_model.dart';
import '../requirement_draft_provider.dart';
import '../services/fleet_template_service.dart';
import 'batch_requirement_details_modal.dart';

class SavedTemplatesModal extends StatefulWidget {
  final List<FleetTemplate>? initialTemplates;
  final Future<List<Map<String, dynamic>>> Function(FleetTemplate template)?
      onDeployTemplate;
  final void Function(BuildContext ctx, Map<String, dynamic> extra)?
      onNavigateToDetails;
  final void Function(FleetTemplate template)? onEditTemplate;

  const SavedTemplatesModal({
    super.key,
    this.initialTemplates,
    this.onDeployTemplate,
    this.onNavigateToDetails,
    this.onEditTemplate,
  });

  @override
  State<SavedTemplatesModal> createState() => _SavedTemplatesModalState();
}

class _SavedTemplatesModalState extends State<SavedTemplatesModal> {
  bool _isLoading = true;
  String? _runningTemplateId;
  List<FleetTemplate> _templates = [];

  @override
  void initState() {
    super.initState();
    if (widget.initialTemplates != null) {
      _templates = List<FleetTemplate>.from(widget.initialTemplates!);
      _isLoading = false;
    } else {
      _loadTemplates();
    }
  }

  Future<void> _loadTemplates() async {
    setState(() => _isLoading = true);
    final list = await FleetTemplateService.instance.getTemplates();
    if (mounted) {
      setState(() {
        _templates = list;
        _isLoading = false;
      });
    }
  }

  Future<void> _deleteTemplate(FleetTemplate template) async {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final confirm = await showModalBottomSheet<bool>(
      context: context,
      useRootNavigator: true,
      backgroundColor: Colors.transparent,
      builder: (sheetCtx) => Container(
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
                    width: 44,
                    height: 44,
                    decoration: BoxDecoration(
                      color: AppColors.error.withValues(alpha: 0.12),
                      shape: BoxShape.circle,
                    ),
                    child: const Icon(Icons.delete_outline_rounded, color: AppColors.error, size: 24),
                  ),
                  const SizedBox(width: AppSpacing.md),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Delete Template',
                          style: AppTypography.h3(
                            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          'Remove saved route configuration',
                          style: AppTypography.caption(
                            color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.lg),
              Text(
                'Are you sure you want to delete "${template.name}"? This action cannot be undone.',
                style: AppTypography.body(
                  color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                ),
              ),
              const SizedBox(height: AppSpacing.xl),
              SizedBox(
                height: 48,
                child: ElevatedButton(
                  onPressed: () => Navigator.pop(sheetCtx, true),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AppColors.error,
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(AppRadius.md),
                    ),
                    elevation: 0,
                  ),
                  child: const Text('Delete Template', style: TextStyle(fontWeight: FontWeight.bold)),
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              TextButton(
                onPressed: () => Navigator.pop(sheetCtx, false),
                child: Text(
                  'Cancel',
                  style: AppTypography.body(
                    color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );

    if (confirm == true) {
      await FleetTemplateService.instance.deleteTemplate(template.id);
      _loadTemplates();
      Fluttertoast.showToast(msg: 'Template "${template.name}" deleted');
    }
  }

  Future<void> _renameTemplate(FleetTemplate template) async {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final controller = TextEditingController(text: template.name);

    final newName = await showModalBottomSheet<String>(
      context: context,
      useRootNavigator: true,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (sheetCtx) {
        final bottomInset = MediaQuery.of(sheetCtx).viewInsets.bottom;
        return Container(
          decoration: BoxDecoration(
            color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
            borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.xl)),
          ),
          padding: EdgeInsets.only(
            left: AppSpacing.xl,
            right: AppSpacing.xl,
            top: AppSpacing.xl,
            bottom: AppSpacing.xl + bottomInset,
          ),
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
                      width: 44,
                      height: 44,
                      decoration: BoxDecoration(
                        color: AppColors.primary.withValues(alpha: 0.12),
                        shape: BoxShape.circle,
                      ),
                      child: const Icon(Icons.edit_rounded, color: AppColors.primary, size: 22),
                    ),
                    const SizedBox(width: AppSpacing.md),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Rename Template',
                            style: AppTypography.h3(
                              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            'Update name for saved route setup',
                            style: AppTypography.caption(
                              color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.lg),
                TextField(
                  controller: controller,
                  autofocus: true,
                  style: TextStyle(
                    color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                  ),
                  decoration: InputDecoration(
                    labelText: 'Template Name',
                    hintText: 'e.g. Corporate Transfer to Malakpet',
                    filled: true,
                    fillColor: isDark ? AppColors.bgDark : AppColors.bgLight,
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(AppRadius.md),
                      borderSide: BorderSide(
                        color: isDark ? AppColors.borderDark : AppColors.borderLight,
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: AppSpacing.xl),
                SizedBox(
                  height: 48,
                  child: ElevatedButton(
                    onPressed: () => Navigator.pop(sheetCtx, controller.text.trim()),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.primary,
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(AppRadius.md),
                      ),
                      elevation: 0,
                    ),
                    child: const Text('Save Changes', style: TextStyle(fontWeight: FontWeight.bold)),
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                TextButton(
                  onPressed: () => Navigator.pop(sheetCtx),
                  child: Text(
                    'Cancel',
                    style: AppTypography.body(
                      color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );

    if (newName != null && newName.isNotEmpty && newName != template.name) {
      await FleetTemplateService.instance.saveTemplate(template.copyWith(name: newName));
      _loadTemplates();
      Fluttertoast.showToast(msg: 'Template renamed');
    }
  }

  void _editTemplate(FleetTemplate template) {
    RequirementDraftProvider? draft;
    try {
      draft = context.read<RequirementDraftProvider>();
    } catch (_) {}
    draft?.loadTemplateForEditing(template);

    final editFn = widget.onEditTemplate;
    final router = GoRouter.maybeOf(context);
    final currentPath = router?.routerDelegate.currentConfiguration.uri.path;
    final navigator = Navigator.of(context);
    navigator.pop(true);

    if (editFn != null) {
      editFn(template);
      return;
    }

    if (currentPath != AppRoutes.userCreateRequirementScreen) {
      router?.push(AppRoutes.userCreateRequirementScreen);
    }
  }

  Future<void> _runTemplateToday(FleetTemplate template) async {
    if (_runningTemplateId != null) return;
    if (template.cabs.isEmpty) {
      AppToast.showWarning('Template has no cabs configured.', context: context);
      return;
    }

    setState(() => _runningTemplateId = template.id);

    try {
      final draft = context.read<RequirementDraftProvider?>();
      draft?.loadCartFromTemplate(template, adjustToToday: true);
      if (widget.initialTemplates == null) {
        await FleetTemplateService.instance.recordTemplateRun(template.id);
      }

      final batchId =
          'BATCH_${DateTime.now().millisecondsSinceEpoch}_${template.cabs.length}';
      final now = DateTime.now();

      List<Map<String, dynamic>> createdRequirements;
      if (widget.onDeployTemplate != null) {
        createdRequirements = await widget.onDeployTemplate!(template);
      } else {
        final results = await Future.wait(
          template.cabs.asMap().entries.map((entry) async {
            final idx = entry.key;
            final cab = entry.value;
            String? freshQuoteId = cab.quoteId;
            double? quotedFare = cab.estimatedFare > 0 ? cab.estimatedFare : null;

            if (cab.pickupLat != 0 && cab.dropLat != 0) {
              try {
                final quote = await UserService.instance.createDistanceTripQuote(
                  pickupLat: cab.pickupLat,
                  pickupLng: cab.pickupLng,
                  pickupAddress: cab.pickupAddress,
                  dropLat: cab.dropLat,
                  dropLng: cab.dropLng,
                  dropAddress: cab.dropAddress,
                  vehicleCategory: cab.vehicleType,
                  pickupTime: now,
                  pickupIsOffice: cab.pickupIsOffice,
                  dropIsOffice: cab.dropIsOffice,
                  hasEscort: cab.hasEscort,
                  waypoints: cab.stopWaypoints.map((s) => s.toJson()).toList(),
                );
                freshQuoteId = quote['quoteId']?.toString() ?? freshQuoteId;
                quotedFare =
                    (quote['totalAmount'] as num?)?.toDouble() ?? quotedFare;
              } catch (_) {}
            }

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
              reportingTime: now,
              isScheduled: false,
              hasEscort: cab.hasEscort,
              ratePerVehicle: quotedFare,
              notes: cab.buildFormattedNotes(
                batchId: batchId,
                groupName: template.name,
                cabIndex: idx + 1,
                totalCabs: template.cabs.length,
              ),
              quoteId: freshQuoteId,
              selectedRouteDistanceMeters: cab.stopWaypoints.isEmpty ? cab.selectedRouteDistanceMeters : null,
              selectedRouteSummary: cab.stopWaypoints.isEmpty ? cab.selectedRouteSummary : null,
              waypoints: cab.stopWaypoints.map((s) => s.toJson()).toList(),
            );
            return res is Map
                ? Map<String, dynamic>.from(res)
                : <String, dynamic>{};
          }),
        );
        createdRequirements = results
            .where((m) => (m['id'] ?? m['requirementId']) != null)
            .toList();
      }

      if (createdRequirements.isEmpty) {
        if (mounted) {
          setState(() => _runningTemplateId = null);
          AppToast.showError(
            'Unable to dispatch template right now. Please try again.',
            context: context,
          );
        }
        return;
      }

      draft?.clearCart();

      final firstReq = createdRequirements.first;
      final reqId = (firstReq['id'] ?? firstReq['requirementId'])?.toString();
      final navExtra = <String, dynamic>{
        ...firstReq,
        if (reqId != null) 'requirementId': reqId,
        'isBatch': template.cabs.length > 1,
        'batchId': batchId,
        'groupName': template.name,
        'totalCabs': createdRequirements.length,
        'batchItems': createdRequirements,
      };

      if (!mounted) return;
      final navFn = widget.onNavigateToDetails;
      final router = navFn == null ? GoRouter.maybeOf(context) : null;
      final navigator = Navigator.of(context);
      final parentCtx = navigator.context;
      navigator.pop(true);

      Fluttertoast.showToast(
        msg: 'Running "${template.name}" now! Searching for nearby drivers...',
        backgroundColor: AppColors.success,
        textColor: Colors.white,
      );

      if (navFn != null) {
        if (parentCtx.mounted) {
          navFn(parentCtx, navExtra);
        }
      } else if (createdRequirements.length > 1 && parentCtx.mounted) {
        showModalBottomSheet(
          context: parentCtx,
          useRootNavigator: true,
          isScrollControlled: true,
          backgroundColor: Colors.transparent,
          builder: (_) => BatchRequirementDetailsModal(
            groupName: template.name,
            batchId: batchId,
            items: createdRequirements,
            onRefreshNeeded: () {},
          ),
        );
      } else {
        router?.push(AppRoutes.userRequirementDetailsScreen, extra: navExtra);
      }
    } catch (e) {
      if (mounted) {
        setState(() => _runningTemplateId = null);
        AppToast.showError(e, context: context);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Container(
      constraints: BoxConstraints(
        maxHeight: MediaQuery.of(context).size.height * 0.85,
      ),
      decoration: BoxDecoration(
        color: isDark ? AppColors.surfaceDark : AppColors.surfaceLight,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(AppRadius.xl)),
      ),
      child: SafeArea(
        top: false,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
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

            // Header
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: AppSpacing.lg, vertical: 8),
              child: Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: AppColors.primary.withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(AppRadius.md),
                    ),
                    child: const Icon(Icons.bookmark_rounded, color: AppColors.primary, size: 22),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Saved Fleet Templates',
                          style: AppTypography.h3(
                            color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        Text(
                          'Run recurring multi-cab batches daily with 1 click',
                          style: TextStyle(
                            fontSize: 12,
                            color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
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

            const Divider(height: 1),

            // Content List
            Expanded(
              child: _isLoading
                  ? const Center(child: CircularProgressIndicator())
                  : _templates.isEmpty
                      ? Center(
                          child: Padding(
                            padding: const EdgeInsets.all(AppSpacing.xl),
                            child: Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                const Icon(Icons.bookmark_border_rounded, size: 54, color: AppColors.slate400),
                                const SizedBox(height: 12),
                                Text(
                                  'No Saved Templates Yet',
                                  style: AppTypography.h4(
                                    color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                const SizedBox(height: 6),
                                const Text(
                                  'Add cabs to your cart, name your cart, and tap the bookmark icon to save and run it anytime.',
                                  textAlign: TextAlign.center,
                                  style: TextStyle(fontSize: 13, color: AppColors.slate500),
                                ),
                              ],
                            ),
                          ),
                        )
                      : ListView.separated(
                          padding: const EdgeInsets.all(AppSpacing.md),
                          itemCount: _templates.length,
                          separatorBuilder: (context, index) => const SizedBox(height: 12),
                          itemBuilder: (context, index) {
                            final template = _templates[index];
                            return _buildTemplateCard(template, isDark);
                          },
                        ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildTemplateCard(FleetTemplate template, bool isDark) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: isDark ? AppColors.surfaceElevatedDark : AppColors.surfaceElevatedLight,
        borderRadius: BorderRadius.circular(AppRadius.lg),
        border: Border.all(
          color: isDark ? AppColors.borderDark : AppColors.borderLight,
        ),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.03),
            blurRadius: 6,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Title & Quick Actions
          Row(
            children: [
              Expanded(
                child: Row(
                  children: [
                    const Icon(Icons.directions_car_filled_rounded, size: 18, color: AppColors.primary),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        template.name,
                        style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ],
                ),
              ),
              PopupMenuButton<String>(
                icon: const Icon(Icons.more_vert, size: 20),
                onSelected: (val) {
                  if (val == 'edit') _editTemplate(template);
                  if (val == 'rename') _renameTemplate(template);
                  if (val == 'delete') _deleteTemplate(template);
                },
                itemBuilder: (context) => [
                  const PopupMenuItem(
                    value: 'edit',
                    child: Row(
                      children: [
                        Icon(Icons.edit_note_rounded, size: 18),
                        SizedBox(width: 8),
                        Text('Edit'),
                      ],
                    ),
                  ),
                  const PopupMenuItem(
                    value: 'rename',
                    child: Row(
                      children: [
                        Icon(Icons.edit_outlined, size: 18),
                        SizedBox(width: 8),
                        Text('Rename'),
                      ],
                    ),
                  ),
                  const PopupMenuItem(
                    value: 'delete',
                    child: Row(
                      children: [
                        Icon(Icons.delete_outline, size: 18, color: AppColors.error),
                        SizedBox(width: 8),
                        Text('Delete', style: TextStyle(color: AppColors.error)),
                      ],
                    ),
                  ),
                ],
              ),
            ],
          ),

          const SizedBox(height: 8),

          // Vehicle count & Estimated Fare badges
          Wrap(
            spacing: 8,
            runSpacing: 6,
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: AppColors.primary.withValues(alpha: 0.1),
                  borderRadius: BorderRadius.circular(AppRadius.sm),
                ),
                child: Text(
                  '${template.totalCabsCount} Cabs Batch',
                  style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: AppColors.primary),
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: AppColors.success.withValues(alpha: 0.1),
                  borderRadius: BorderRadius.circular(AppRadius.sm),
                ),
                child: Text(
                  'Est. Total: ₹${template.totalEstimatedFare.toStringAsFixed(0)}',
                  style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: AppColors.success),
                ),
              ),
            ],
          ),

          const SizedBox(height: 8),

          // Route & Fleet breakdown
          Text(
            'Fleet: ${template.vehicleSummary}',
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w500,
              color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
            ),
          ),
          const SizedBox(height: 6),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Padding(
                padding: EdgeInsets.only(top: 2),
                child: Icon(Icons.radio_button_checked, size: 13, color: AppColors.primary),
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
                        text: 'Pickup: ',
                        style: TextStyle(
                          fontWeight: FontWeight.w600,
                          color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                        ),
                      ),
                      TextSpan(text: template.pickupSummary),
                    ],
                  ),
                ),
              ),
            ],
          ),
          if (template.cabs.any((c) => c.effectiveStopAddresses.isNotEmpty)) ...[
            const SizedBox(height: 4),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Padding(
                  padding: EdgeInsets.only(top: 2),
                  child: Icon(Icons.alt_route_rounded, size: 13, color: AppColors.warning),
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    'Stops: ${template.cabs.expand((c) => c.effectiveStopAddresses).toSet().join(' • ')}',
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w500,
                      color: isDark ? AppColors.textMutedDark : AppColors.textMutedLight,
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
                child: Icon(Icons.location_on_outlined, size: 13, color: AppColors.success),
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
                        text: 'Drop: ',
                        style: TextStyle(
                          fontWeight: FontWeight.w600,
                          color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                        ),
                      ),
                      TextSpan(text: template.dropSummary),
                    ],
                  ),
                ),
              ),
            ],
          ),

          if (template.lastRunAt != null) ...[
            const SizedBox(height: 6),
            Row(
              children: [
                const Icon(Icons.history_rounded, size: 13, color: AppColors.slate400),
                const SizedBox(width: 4),
                Text(
                  'Last executed: ${_formatDate(template.lastRunAt!)}',
                  style: const TextStyle(fontSize: 11, color: AppColors.slate500),
                ),
              ],
            ),
          ],

          const SizedBox(height: 12),

          // Run Today Button (1-Click)
          SizedBox(
            width: double.infinity,
            child: ElevatedButton.icon(
              onPressed: _runningTemplateId != null
                  ? null
                  : () => _runTemplateToday(template),
              icon: _runningTemplateId == template.id
                  ? const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: Colors.white,
                      ),
                    )
                  : const Icon(Icons.play_arrow_rounded, size: 18),
              label: Text(
                _runningTemplateId == template.id
                    ? 'Deploying & Searching...'
                    : 'Run Today (1-Click Schedule)',
                style: const TextStyle(fontWeight: FontWeight.bold),
              ),
              style: ElevatedButton.styleFrom(
                backgroundColor: AppColors.primary,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(vertical: 12),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppRadius.md)),
              ),
            ),
          ),
        ],
      ),
    );
  }

  String _formatDate(DateTime dt) {
    final now = DateTime.now();
    if (dt.year == now.year && dt.month == now.month && dt.day == now.day) {
      final hour = dt.hour > 12 ? dt.hour - 12 : (dt.hour == 0 ? 12 : dt.hour);
      final period = dt.hour >= 12 ? 'PM' : 'AM';
      final min = dt.minute.toString().padLeft(2, '0');
      return 'Today at $hour:$min $period';
    }
    return '${dt.day}/${dt.month}/${dt.year}';
  }
}
