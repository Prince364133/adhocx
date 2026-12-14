import 'package:flutter/material.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../../repositories/http_employee_rider_repository.dart';
import '../../../routes/app_routes.dart';
import '../../../shared/components/components.dart';
import '../../../shared/components/map/employee_map_canvas.dart';
import '../../../theme/app_colors.dart';
import '../../../theme/app_radius.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';

class AddressRequestDetailScreen extends StatefulWidget {
  final Map<String, dynamic> request;

  const AddressRequestDetailScreen({super.key, required this.request});

  @override
  State<AddressRequestDetailScreen> createState() =>
      _AddressRequestDetailScreenState();
}

class _AddressRequestDetailScreenState
    extends State<AddressRequestDetailScreen> {
  LatLng? _mapPoint;
  bool _loadingMap = true;
  bool _didLoadMap = false;
  String? _mapError;

  String get _status =>
      widget.request['status']?.toString().toUpperCase() ?? 'PENDING';

  String get _proposedAddress =>
      widget.request['proposedAddress']?.toString().trim() ??
      widget.request['requestedAddress']?.toString().trim() ??
      '';

  @override
  void initState() {
    super.initState();
    final latitude =
        double.tryParse(widget.request['latitude']?.toString() ?? '');
    final longitude =
        double.tryParse(widget.request['longitude']?.toString() ?? '');
    if (_isValidPoint(latitude, longitude)) {
      _mapPoint = LatLng(latitude!, longitude!);
      _loadingMap = false;
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_didLoadMap && _mapPoint == null) {
      _didLoadMap = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _loadMapPoint();
      });
    }
  }

  Future<void> _loadMapPoint() async {
    try {
      if (_proposedAddress.isNotEmpty) {
        final result = await context
            .read<HttpEmployeeRiderRepository>()
            .geocodeAddress(address: _proposedAddress);
        final geocodedLatitude =
            double.tryParse(result['latitude']?.toString() ?? '');
        final geocodedLongitude =
            double.tryParse(result['longitude']?.toString() ?? '');
        if (_isValidPoint(geocodedLatitude, geocodedLongitude) && mounted) {
          setState(() {
            _mapPoint = LatLng(geocodedLatitude!, geocodedLongitude!);
          });
        }
      }
    } catch (error) {
      if (mounted) {
        setState(() => _mapError = 'Could not load map preview: $error');
      }
    } finally {
      if (mounted) setState(() => _loadingMap = false);
    }
  }

  bool _isValidPoint(double? latitude, double? longitude) =>
      latitude != null &&
      longitude != null &&
      latitude >= -90 &&
      latitude <= 90 &&
      longitude >= -180 &&
      longitude <= 180;

  @override
  Widget build(BuildContext context) {
    final isApproved = _status == 'APPROVED';
    final isRejected = _status == 'REJECTED';
    final decisionDate = widget.request['decisionDate']?.toString() ?? '';
    final requestDate = widget.request['requestDate']?.toString() ?? '';
    final currentAddress =
        widget.request['registeredAddress']?.toString().trim() ?? '';
    final previousAddress =
        widget.request['previousAddress']?.toString().trim() ?? '';
    final reason = widget.request['reason']?.toString().trim() ?? '';
    final remarks = widget.request['remarks']?.toString().trim() ??
        widget.request['reviewNotes']?.toString().trim() ??
        '';
    final reviewerName = widget.request['reviewerName']?.toString().trim() ??
        widget.request['decidedByName']?.toString().trim() ??
        '';

    final statusColor = isApproved
        ? AppColors.employeeApprovedText
        : isRejected
            ? AppColors.errorText
            : AppColors.employeePendingText;
    final statusBackground = isApproved
        ? AppColors.employeeApprovedBackground
        : isRejected
            ? AppColors.errorContainer
            : AppColors.employeePendingBackground;
    final statusLabel = isApproved
        ? 'Active'
        : isRejected
            ? 'Rejected'
            : 'Pending approval';

    return Scaffold(
      backgroundColor: AppColors.employeeBackground,
      appBar: const EmployeeBrandedAppBar(title: 'Address request'),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(AppSpacing.pageHorizontal),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              FeatureSectionCard(
                padding: const EdgeInsets.all(AppSpacing.md),
                borderColor: AppColors.employeeBorder,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            'Request: $requestDate',
                            style: AppTypography.bodyMedium(
                              color: AppColors.textPrimaryLight,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        RequestStatusBadge(
                          status: _status,
                          label: statusLabel,
                        ),
                      ],
                    ),
                    const SizedBox(height: AppSpacing.md),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(AppSpacing.md),
                      decoration: BoxDecoration(
                        color: statusBackground,
                        borderRadius: AppRadius.borderMd,
                      ),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Icon(
                            isApproved
                                ? Icons.check_circle_outline_rounded
                                : isRejected
                                    ? Icons.cancel_outlined
                                    : Icons.schedule_rounded,
                            color: statusColor,
                          ),
                          const SizedBox(width: AppSpacing.sm),
                          Expanded(
                            child: Text(
                              isApproved
                                  ? 'Your address change has been approved.'
                                  : isRejected
                                      ? 'Your current registered address remains active.'
                                      : 'Your manager is reviewing this request. Your current address remains active.',
                              style: AppTypography.small(
                                color: statusColor,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    if (decisionDate.isNotEmpty) ...[
                      const SizedBox(height: AppSpacing.sm),
                      Text(
                        'Decision date: $decisionDate',
                        style: AppTypography.caption(
                          color: AppColors.textSecondaryLight,
                        ),
                      ),
                    ],
                    if (reviewerName.isNotEmpty) ...[
                      const SizedBox(height: AppSpacing.xs),
                      Text(
                        'Reviewed by $reviewerName',
                        style: AppTypography.caption(
                          color: AppColors.textSecondaryLight,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(height: AppSpacing.md),
              _buildMapPreview(),
              const SizedBox(height: AppSpacing.md),
              FeatureSectionCard(
                padding: const EdgeInsets.all(AppSpacing.md),
                borderColor: AppColors.employeeBorder,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (isApproved && previousAddress.isNotEmpty) ...[
                      _addressBlock('Previous address', previousAddress),
                      const SizedBox(height: AppSpacing.md),
                      _addressBlock('New address', _proposedAddress),
                    ] else if (isApproved) ...[
                      _addressBlock(
                        'New address',
                        currentAddress.isNotEmpty
                            ? currentAddress
                            : _proposedAddress,
                      ),
                    ] else ...[
                      _addressBlock('Current address', currentAddress),
                      const SizedBox(height: AppSpacing.md),
                      _addressBlock('Requested address', _proposedAddress),
                    ],
                    if (reason.isNotEmpty) ...[
                      const SizedBox(height: AppSpacing.md),
                      _addressBlock('Reason for change', reason),
                    ],
                    if (isRejected) ...[
                      const SizedBox(height: AppSpacing.md),
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(AppSpacing.md),
                        decoration: BoxDecoration(
                          color: AppColors.errorContainer,
                          borderRadius: AppRadius.borderMd,
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Reason for rejection',
                              style: AppTypography.caption(
                                color: AppColors.errorText,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(height: AppSpacing.xs),
                            Text(
                              remarks.isNotEmpty
                                  ? remarks
                                  : 'No additional explanation was provided.',
                              style: AppTypography.small(
                                color: AppColors.errorText,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ] else if (isApproved && remarks.isNotEmpty) ...[
                      const SizedBox(height: AppSpacing.md),
                      _addressBlock('Manager note', remarks),
                    ],
                  ],
                ),
              ),
              const SizedBox(height: AppSpacing.xl),
            ],
          ),
        ),
      ),
      bottomNavigationBar: isRejected || isApproved
          ? SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(
                  AppSpacing.pageHorizontal,
                  AppSpacing.sm,
                  AppSpacing.pageHorizontal,
                  AppSpacing.md,
                ),
                child: EmployeePrimaryButton(
                  label: isRejected
                      ? 'Revise and request again'
                      : 'Back to profile',
                  icon: isRejected
                      ? Icons.edit_location_alt_rounded
                      : Icons.person_outline_rounded,
                  onPressed: () => context.go(
                    isRejected
                        ? AppRoutes.addressUpdateForm
                        : AppRoutes.profileOverview,
                  ),
                ),
              ),
            )
          : null,
    );
  }

  Widget _buildMapPreview() {
    if (_loadingMap) {
      return const SizedBox(
        height: 184,
        child: Center(
          child: CircularProgressIndicator(
            color: AppColors.employeeHeader,
            strokeWidth: 2,
          ),
        ),
      );
    }
    final point = _mapPoint;
    if (point == null) {
      return Container(
        height: 184,
        width: double.infinity,
        decoration: BoxDecoration(
          color: AppColors.slate100,
          borderRadius: AppRadius.borderLg,
          border: Border.all(color: AppColors.employeeBorder),
        ),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            const Icon(
              Icons.location_off_outlined,
              color: AppColors.slate500,
            ),
            const SizedBox(height: AppSpacing.xs),
            Text(
              _mapError ?? 'Map preview unavailable for this address',
              textAlign: TextAlign.center,
              style: AppTypography.caption(color: AppColors.textSecondaryLight),
            ),
          ],
        ),
      );
    }
    return ClipRRect(
      borderRadius: AppRadius.borderLg,
      child: SizedBox(
        height: 184,
        child: EmployeeMapCanvas(
          height: 184,
          markers: const [],
          initialPosition: point,
          fixedCenterPointer: true,
          etaLabel: 'Requested location',
          interactive: false,
          borderRadius: 0,
        ),
      ),
    );
  }

  Widget _addressBlock(String label, String address) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: AppTypography.caption(
              color: AppColors.textSecondaryLight,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(
            address.isNotEmpty ? address : 'Address details unavailable.',
            style: AppTypography.small(
              color: AppColors.textPrimaryLight,
            ),
          ),
        ],
      );
}
