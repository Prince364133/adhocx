import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';
import '../widgets/help_support_widgets.dart';

/// Support ticket history backed by GET /corporate/me/tickets.
class MyRequestsTicketsScreen extends StatefulWidget {
  const MyRequestsTicketsScreen({super.key});

  @override
  State<MyRequestsTicketsScreen> createState() =>
      _MyRequestsTicketsScreenState();
}

class _MyRequestsTicketsScreenState extends State<MyRequestsTicketsScreen> {
  static const _filters = ['All', 'Open', 'In progress', 'Closed'];
  int _selectedFilter = 0;
  bool _initialized = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadTickets());
  }

  Future<void> _loadTickets({bool force = false}) async {
    EmployeeDataProvider? data;
    try {
      data = context.read<EmployeeDataProvider>();
    } catch (_) {}
    if (data != null) await data.loadTickets(force: force);
    if (mounted) setState(() => _initialized = true);
  }

  bool _matches(Map<String, dynamic> ticket) {
    final status = (ticket['status'] ?? '').toString().toUpperCase();
    switch (_selectedFilter) {
      case 1:
        return status == 'OPEN' ||
            status == 'NEW' ||
            status == 'REOPENED' ||
            status == 'ASSIGNED';
      case 2:
        return status == 'IN_PROGRESS' || status == 'WAITING_FOR_CORPORATE';
      case 3:
        return status == 'RESOLVED' || status == 'CLOSED';
      default:
        return true;
    }
  }

  static IconData _icon(String category) {
    final upper = category.toUpperCase();
    if (upper.contains('SAFETY') || upper.contains('INCIDENT')) {
      return Icons.warning_rounded;
    }
    if (upper.contains('DRIVER')) return Icons.person_outline_rounded;
    if (upper.contains('LOST')) return Icons.work_rounded;
    if (upper.contains('COMPLAINT')) return Icons.chat_bubble_rounded;
    return Icons.support_agent_rounded;
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    EmployeeDataProvider? data;
    try {
      data = context.watch<EmployeeDataProvider>();
    } catch (_) {}

    if (!_initialized && (data?.loadingTickets ?? false)) {
      return Scaffold(
        backgroundColor: p.background,
        appBar: const HelpSupportAppBar(title: 'Help & Support'),
        body: const _TicketListSkeleton(),
        bottomNavigationBar: const EmployeeBottomNavBar(currentIndex: 1),
      );
    }

    final allTickets = data?.tickets ?? const <Map<String, dynamic>>[];
    final tickets = allTickets.where(_matches).toList();
    final activeTicket = allTickets.cast<Map<String, dynamic>?>().firstWhere(
          (ticket) =>
              ticket != null &&
              EmployeeDataProvider.isActiveSupportTicket(ticket),
          orElse: () => null,
        );
    final loadError = data?.ticketsError;
    final cannotVerifyTickets = data == null || loadError != null;

    return Scaffold(
      backgroundColor: p.background,
      appBar: const HelpSupportAppBar(title: 'Help & Support'),
      body: SafeArea(
        top: false,
        child: Column(
          children: [
            if (activeTicket != null)
              _ActiveTicketBanner(
                onTap: () => context.push(
                  AppRoutes.requestDetailsTracking,
                  extra: activeTicket,
                ),
              )
            else if (!cannotVerifyTickets)
              Padding(
                padding: const EdgeInsets.fromLTRB(
                  AppSpacing.pageHorizontal,
                  AppSpacing.md,
                  AppSpacing.pageHorizontal,
                  AppSpacing.sm,
                ),
                child: HelpSupportPrimaryButton(
                  label: 'Raise a ticket',
                  icon: Icons.add_circle_rounded,
                  onPressed: () => context.push(AppRoutes.raiseSupportTicket),
                ),
              ),
            Padding(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.pageHorizontal,
                AppSpacing.sm,
                AppSpacing.pageHorizontal,
                AppSpacing.sm,
              ),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  'My tickets',
                  style: AppTypography.small(
                    color: p.textPrimary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ),
            _TicketFilterBar(
              selectedIndex: _selectedFilter,
              onSelected: (index) => setState(() => _selectedFilter = index),
            ),
            Expanded(
              child: RefreshIndicator(
                color: AppColors.employeeHeader,
                onRefresh: () => _loadTickets(force: true),
                child: cannotVerifyTickets || loadError != null
                    ? _TicketErrorState(
                        message: loadError ??
                            'Ticket history is unavailable right now.',
                        onRetry: () => _loadTickets(force: true),
                      )
                    : tickets.isEmpty
                        ? _TicketEmptyState()
                        : ListView.separated(
                            physics: const AlwaysScrollableScrollPhysics(),
                            padding: const EdgeInsets.fromLTRB(
                              AppSpacing.pageHorizontal,
                              AppSpacing.md,
                              AppSpacing.pageHorizontal,
                              AppSpacing.xl,
                            ),
                            itemCount: tickets.length,
                            separatorBuilder: (_, __) =>
                                const SizedBox(height: AppSpacing.md),
                            itemBuilder: (context, index) {
                              final item = tickets[index];
                              return _TicketHistoryCard(
                                ticket: item,
                                onTap: () => context.push(
                                  AppRoutes.requestDetailsTracking,
                                  extra: item,
                                ),
                              );
                            },
                          ),
              ),
            ),
          ],
        ),
      ),
      bottomNavigationBar: const EmployeeBottomNavBar(currentIndex: 1),
    );
  }
}

class _ActiveTicketBanner extends StatelessWidget {
  final VoidCallback onTap;

  const _ActiveTicketBanner({required this.onTap});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.pageHorizontal,
        AppSpacing.md,
        AppSpacing.pageHorizontal,
        AppSpacing.sm,
      ),
      child: Container(
        padding: const EdgeInsets.all(AppSpacing.md),
        decoration: BoxDecoration(
          color: AppColors.warningContainer,
          borderRadius: AppRadius.borderXl,
          border: Border.all(color: AppColors.employeeBorder),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Icon(Icons.info_rounded,
                    color: AppColors.warningText, size: 19),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'You already have an active ticket.',
                        style: AppTypography.small(
                          color: AppColors.warningText,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      Text(
                        'Open it to follow up with support.',
                        style: AppTypography.caption(
                          color: AppColors.warningText,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: AppSpacing.md),
            HelpSupportPrimaryButton(
              label: 'View active ticket',
              onPressed: onTap,
            ),
          ],
        ),
      ),
    );
  }
}

class _TicketFilterBar extends StatelessWidget {
  final int selectedIndex;
  final ValueChanged<int> onSelected;

  const _TicketFilterBar({
    required this.selectedIndex,
    required this.onSelected,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      height: 46,
      decoration: BoxDecoration(
        color: p.surface,
        border: const Border(
          top: BorderSide(color: AppColors.employeeBorder),
          bottom: BorderSide(color: AppColors.employeeBorder),
        ),
      ),
      child: Row(
        children: [
          for (var index = 0;
              index < _MyRequestsTicketsScreenState._filters.length;
              index++)
            Expanded(
              child: InkWell(
                onTap: () => onSelected(index),
                child: Column(
                  children: [
                    Expanded(
                      child: Center(
                        child: Text(
                          _MyRequestsTicketsScreenState._filters[index],
                          style: AppTypography.caption(
                            color: index == selectedIndex
                                ? AppColors.employeeHeader
                                : p.textSecondary,
                            fontWeight: index == selectedIndex
                                ? FontWeight.w600
                                : FontWeight.w400,
                          ),
                        ),
                      ),
                    ),
                    Container(
                      height: 2,
                      width: 34,
                      color: index == selectedIndex
                          ? AppColors.employeeHeader
                          : Colors.transparent,
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _TicketHistoryCard extends StatelessWidget {
  final Map<String, dynamic> ticket;
  final VoidCallback onTap;

  const _TicketHistoryCard({required this.ticket, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final category = (ticket['category'] ?? 'GENERAL_SUPPORT').toString();
    final subject = ticket['subject']?.toString().trim();
    final title =
        subject?.isNotEmpty == true ? subject! : category.replaceAll('_', ' ');
    final categoryLabel = category.contains('LOST')
        ? 'Lost property'
        : category.contains('COMPLAINT')
            ? 'Complaint'
            : category.contains('INCIDENT') || category.contains('SAFETY')
                ? 'Incident'
                : category.replaceAll('_', ' ');
    final created = EmployeeDataProvider.formatDisplayDate(
      ticket['createdAt']?.toString(),
    );
    final ticketCode = ticket['ticketNumber']?.toString();
    final status = (ticket['status'] ?? 'OPEN').toString().replaceAll('_', ' ');

    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        borderRadius: AppRadius.borderXl,
        child: Container(
          padding: const EdgeInsets.all(AppSpacing.md),
          decoration: BoxDecoration(
            color: p.surface,
            borderRadius: AppRadius.borderXl,
            border: Border.all(color: AppColors.employeeBorder),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              Container(
                width: 40,
                height: 40,
                decoration: const BoxDecoration(
                  color: AppColors.employeeTint,
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  _MyRequestsTicketsScreenState._icon(category),
                  color: AppColors.employeeHeader,
                  size: 18,
                ),
              ),
              const SizedBox(width: AppSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          child: Text(
                            title,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: AppTypography.bodyMedium(
                              color: p.textPrimary,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                        const SizedBox(width: AppSpacing.xs),
                        HelpSupportStatusChip(status: status),
                      ],
                    ),
                    const SizedBox(height: 3),
                    Text(
                      created.isEmpty
                          ? categoryLabel
                          : '$categoryLabel · $created',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: AppTypography.caption(color: p.textSecondary),
                    ),
                    if (ticketCode?.isNotEmpty == true) ...[
                      const SizedBox(height: 3),
                      Text(
                        '#$ticketCode',
                        style: AppTypography.caption(color: p.textSecondary),
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(width: AppSpacing.xs),
              Icon(Icons.chevron_right_rounded, color: p.textMuted, size: 20),
            ],
          ),
        ),
      ),
    );
  }
}

class _TicketEmptyState extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.pageHorizontal,
        vertical: AppSpacing.xxl,
      ),
      children: [
        const SizedBox(height: 105),
        HelpSupportPanel(
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.lg,
            vertical: AppSpacing.xl,
          ),
          child: Column(
            children: [
              Image.asset(
                'assets/images/help_support_3d.png',
                width: 80,
                height: 76,
                fit: BoxFit.contain,
                semanticLabel: '3D AdhocX support headset illustration',
              ),
              const SizedBox(height: AppSpacing.md),
              Text(
                'No tickets yet. Raise a ticket if you need help with a trip.',
                textAlign: TextAlign.center,
                style: AppTypography.body(color: p.textSecondary),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _TicketErrorState extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;

  const _TicketErrorState({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.pageHorizontal,
        vertical: AppSpacing.xxl,
      ),
      children: [
        const SizedBox(height: 105),
        HelpSupportPanel(
          child: Column(
            children: [
              Container(
                width: 48,
                height: 48,
                decoration: const BoxDecoration(
                  color: AppColors.errorContainer,
                  shape: BoxShape.circle,
                ),
                child: const Icon(Icons.error_rounded,
                    color: AppColors.errorText, size: 23),
              ),
              const SizedBox(height: AppSpacing.md),
              Text(
                'Couldn’t load your tickets',
                textAlign: TextAlign.center,
                style: AppTypography.bodyMedium(
                  color: p.textPrimary,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: AppSpacing.xs),
              Text(
                'Check your connection and try again.',
                textAlign: TextAlign.center,
                style: AppTypography.caption(color: p.textSecondary),
              ),
              if (message.isNotEmpty) ...[
                const SizedBox(height: AppSpacing.xs),
                Text(
                  message,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  textAlign: TextAlign.center,
                  style: AppTypography.micro(color: p.textMuted),
                ),
              ],
              const SizedBox(height: AppSpacing.md),
              HelpSupportPrimaryButton(
                label: 'Try again',
                onPressed: onRetry,
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _TicketListSkeleton extends StatelessWidget {
  const _TicketListSkeleton();

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    Widget bone(double height, {double? width}) => Container(
          width: width,
          height: height,
          decoration: BoxDecoration(
            color: p.surfaceElevated,
            borderRadius: AppRadius.borderLg,
          ),
        );
    return Padding(
      padding: const EdgeInsets.all(AppSpacing.pageHorizontal),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          bone(48),
          const SizedBox(height: AppSpacing.md),
          bone(20, width: 112),
          const SizedBox(height: AppSpacing.md),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              bone(12, width: 32),
              bone(12, width: 52),
              bone(12, width: 64),
              bone(12, width: 46)
            ],
          ),
          const SizedBox(height: AppSpacing.md),
          for (var i = 0; i < 2; i++) ...[
            HelpSupportPanel(
              child: Row(
                children: [
                  bone(40, width: 40),
                  const SizedBox(width: AppSpacing.md),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        bone(14, width: 160),
                        const SizedBox(height: AppSpacing.sm),
                        bone(12, width: 125),
                        const SizedBox(height: AppSpacing.sm),
                        bone(12, width: 90),
                      ],
                    ),
                  ),
                  bone(18, width: 50),
                ],
              ),
            ),
            const SizedBox(height: AppSpacing.md),
          ],
        ],
      ),
    );
  }
}
