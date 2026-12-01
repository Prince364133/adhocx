import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../../routes/app_routes.dart';
import '../../../repositories/http_employee_rider_repository.dart';
import '../../../shared/components/components.dart';
import '../../../state/employee_feature_provider.dart';
import '../../../theme/app_colors.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../../../theme/employee_palette.dart';

class AddressRequestStatusScreen extends StatefulWidget {
  const AddressRequestStatusScreen({super.key});

  @override
  State<AddressRequestStatusScreen> createState() =>
      _AddressRequestStatusScreenState();
}

class _AddressRequestStatusScreenState
    extends State<AddressRequestStatusScreen> {
  Map<String, dynamic> _summary = const {};
  Object? _loadError;
  bool _loading = true;
  bool _didLoad = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_didLoad) {
      _didLoad = true;
      _refresh();
    }
  }

  Future<void> _refresh() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final summary = await context
          .read<HttpEmployeeRiderRepository>()
          .getManagerRequestSummary();
      if (!mounted) return;
      setState(() {
        _summary = summary;
        _loading = false;
      });
      context
          .read<EmployeeFeatureProvider>()
          .updateManagerRequestSummary(summary);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loadError = error;
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    if (_loading) {
      return const EmployeeLoadingScaffold(
        appBar: EmployeeAppBar(title: 'Address Update'),
        skeletonLayout: SkeletonLayout.analytics,
      );
    }
    if (_loadError != null) {
      return Scaffold(
        backgroundColor: p.background,
        appBar: const EmployeeAppBar(title: 'Address Update'),
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.pageHorizontal),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  'Could not load address requests: $_loadError',
                  textAlign: TextAlign.center,
                  style: AppTypography.small(color: AppColors.error),
                ),
                const SizedBox(height: AppSpacing.md),
                EmployeePrimaryButton(label: 'Retry', onPressed: _refresh),
              ],
            ),
          ),
        ),
      );
    }
    final requests = (_summary['addressRequests'] as List?)
            ?.whereType<Map>()
            .map((item) => Map<String, dynamic>.from(item))
            .toList() ??
        const <Map<String, dynamic>>[];
    final pending = requests
        .where((request) =>
            request['status']?.toString().toUpperCase() == 'PENDING')
        .toList();

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeAppBar(title: 'Address Update'),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: _refresh,
          child: SingleChildScrollView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.all(AppSpacing.pageHorizontal),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Registered address',
                  style: AppTypography.h4(
                    color: p.textPrimary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                FeatureSectionCard(
                  borderColor: p.accent.withAlpha(80),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Icon(Icons.home_rounded, color: p.accent),
                      const SizedBox(width: AppSpacing.md),
                      Expanded(
                        child: Text(
                          (_summary['registeredAddress']
                                      ?.toString()
                                      .trim()
                                      .isNotEmpty ==
                                  true)
                              ? _summary['registeredAddress'].toString()
                              : 'No registered address is on file.',
                          style: AppTypography.small(
                            color: p.textPrimary,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.lg),
                EmployeePrimaryButton(
                  label: 'Request Address Change',
                  icon: Icons.edit_location_alt_rounded,
                  onPressed: () async {
                    final submitted =
                        await context.push<bool>(AppRoutes.addressUpdateForm);
                    if (submitted == true) await _refresh();
                  },
                ),
                if (pending.isNotEmpty) ...[
                  const SizedBox(height: AppSpacing.xxl),
                  Text(
                    'Pending Approval',
                    style: AppTypography.h4(
                      color: p.textPrimary,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  for (final request in pending) ...[
                    AddressRequestHistoryCard(request: request),
                    const SizedBox(height: AppSpacing.md),
                  ],
                ],
                const SizedBox(height: AppSpacing.xxl),
                Text(
                  'Address request history',
                  style: AppTypography.h4(
                    color: p.textPrimary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                if (requests.isEmpty)
                  const EmployeeEmptyState(
                    icon: Icons.location_on_outlined,
                    title: 'No address requests',
                    description:
                        'Your registered address has no submitted change requests.',
                  )
                else
                  for (final request in requests) ...[
                    AddressRequestHistoryCard(request: request),
                    const SizedBox(height: AppSpacing.sm),
                  ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
