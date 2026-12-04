import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

/// Support ticket history backed by GET /corporate/me/tickets.
class MyRequestsTicketsScreen extends StatefulWidget {
  const MyRequestsTicketsScreen({super.key});

  @override
  State<MyRequestsTicketsScreen> createState() =>
      _MyRequestsTicketsScreenState();
}

class _MyRequestsTicketsScreenState extends State<MyRequestsTicketsScreen> {
  static const _filters = ['All', 'Open', 'In Progress', 'Closed'];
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
    } catch (_) {
      data = null;
    }
    if (data != null) {
      await data.loadTickets(force: force);
    }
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
    if (upper.contains('SAFETY') || upper.contains('SOS')) {
      return Icons.notifications_active_rounded;
    }
    if (upper.contains('DRIVER')) return Icons.person_outline_rounded;
    if (upper.contains('LOST')) return Icons.backpack_rounded;
    if (upper.contains('ROUTE') || upper.contains('DELAY')) {
      return Icons.flag_rounded;
    }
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
      return const EmployeeLoadingScaffold(
        appBar: EmployeeAppBar(title: 'Support'),
        skeletonLayout: SkeletonLayout.tickets,
      );
    }

    final tickets = (data?.tickets ?? const <Map<String, dynamic>>[])
        .where(_matches)
        .toList();
    final hasActiveTicket = data?.hasActiveSupportTicket ?? false;
    final cannotVerifyTickets =
        data == null || data.loadingTickets || data.ticketsError != null;
    final blockTicketCreation = hasActiveTicket || cannotVerifyTickets;
    final creationHint = hasActiveTicket
        ? 'You already have an open ticket. Close it before raising another.'
        : data?.ticketsError != null
            ? 'Ticket status could not be checked. Refresh and try again.'
            : data == null
                ? 'Ticket history is unavailable, so a new ticket cannot be raised.'
                : data.loadingTickets
                    ? 'Checking your existing tickets...'
                    : null;

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeAppBar(title: 'Support'),
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.pageHorizontal,
                AppSpacing.lg,
                AppSpacing.pageHorizontal,
                0,
              ),
              child: EmployeePrimaryButton(
                label: 'Raise New Ticket',
                icon: Icons.add_rounded,
                onPressed: blockTicketCreation
                    ? null
                    : () => context.push(AppRoutes.raiseSupportTicket),
              ),
            ),
            if (creationHint != null)
              Padding(
                padding: const EdgeInsets.fromLTRB(
                  AppSpacing.pageHorizontal,
                  AppSpacing.sm,
                  AppSpacing.pageHorizontal,
                  0,
                ),
                child: Row(
                  children: [
                    Icon(
                      hasActiveTicket
                          ? Icons.lock_outline_rounded
                          : Icons.info_outline_rounded,
                      size: 16,
                      color: p.textMuted,
                    ),
                    const SizedBox(width: AppSpacing.xs + 2),
                    Expanded(
                      child: Text(
                        creationHint,
                        style: AppTypography.caption(color: p.textMuted),
                      ),
                    ),
                  ],
                ),
              ),
            Padding(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.pageHorizontal,
                AppSpacing.xl,
                AppSpacing.pageHorizontal,
                AppSpacing.sm,
              ),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  'Previous Ticket History',
                  style: AppTypography.h4(
                    color: p.textPrimary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ),
            EmployeePillFilter(
              options: _filters,
              selectedIndex: _selectedFilter,
              onSelected: (i) => setState(() => _selectedFilter = i),
            ),
            Expanded(
              child: RefreshIndicator(
                onRefresh: () => _loadTickets(force: true),
                child: tickets.isEmpty
                    ? ListView(
                        physics: const AlwaysScrollableScrollPhysics(),
                        padding: const EdgeInsets.all(AppSpacing.xl),
                        children: [
                          if (data?.ticketsError != null) ...[
                            const SizedBox(height: AppSpacing.xxl),
                            EmployeeEmptyState(
                              icon: Icons.cloud_off_rounded,
                              title: 'Could not load ticket history',
                              description: data!.ticketsError!,
                            ),
                            const SizedBox(height: AppSpacing.lg),
                            EmployeeSecondaryButton(
                              label: 'Try Again',
                              icon: Icons.refresh_rounded,
                              onPressed: () => _loadTickets(force: true),
                            ),
                          ] else ...[
                            const SizedBox(height: AppSpacing.xxl),
                            EmployeeEmptyState(
                              icon: Icons.confirmation_number_outlined,
                              title: 'No previous tickets',
                              description: _selectedFilter == 0
                                  ? 'Your submitted support tickets will appear here.'
                                  : 'Nothing matches "${_filters[_selectedFilter]}" right now.',
                            ),
                          ],
                        ],
                      )
                    : ListView.separated(
                        padding: const EdgeInsets.all(AppSpacing.xl),
                        itemCount: tickets.length,
                        separatorBuilder: (_, __) =>
                            const SizedBox(height: AppSpacing.md),
                        itemBuilder: (context, index) {
                          final item = tickets[index];
                          final category =
                              (item['category'] ?? 'GENERAL_SUPPORT')
                                  .toString();
                          final subject = item['subject']?.toString().trim();
                          final title = subject?.isNotEmpty == true
                              ? subject!
                              : category.replaceAll('_', ' ');
                          final created =
                              EmployeeDataProvider.formatDisplayDate(
                            item['createdAt']?.toString(),
                          );
                          final status =
                              (item['status'] ?? 'OPEN').toString().replaceAll(
                                    '_',
                                    ' ',
                                  );
                          final ticketCode = item['ticketNumber']?.toString();
                          return AppCard(
                            onTap: () => context.push(
                              AppRoutes.requestDetailsTracking,
                              extra: item,
                            ),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Container(
                                  padding: const EdgeInsets.all(AppSpacing.sm),
                                  decoration: BoxDecoration(
                                    color: p.accentTint,
                                    borderRadius: BorderRadius.circular(12),
                                  ),
                                  child: Icon(
                                    _icon(category),
                                    color: p.accent,
                                    size: 21,
                                  ),
                                ),
                                const SizedBox(width: AppSpacing.md),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        title,
                                        maxLines: 2,
                                        overflow: TextOverflow.ellipsis,
                                        style: AppTypography.bodyMedium(
                                          color: p.textPrimary,
                                          fontWeight: FontWeight.w700,
                                        ),
                                      ),
                                      const SizedBox(height: AppSpacing.xs),
                                      Text(
                                        created.isEmpty
                                            ? category.replaceAll('_', ' ')
                                            : 'Raised $created',
                                        style: AppTypography.caption(
                                          color: p.textMuted,
                                        ),
                                      ),
                                      if (ticketCode?.isNotEmpty == true) ...[
                                        const SizedBox(height: AppSpacing.xs),
                                        Text(
                                          'Ticket ${ticketCode!}',
                                          style: AppTypography.micro(
                                            color: p.textMuted,
                                          ),
                                        ),
                                      ],
                                      const SizedBox(height: AppSpacing.sm),
                                      Row(
                                        mainAxisSize: MainAxisSize.min,
                                        children: [
                                          if (item['unreadForCorporate'] == true)
                                            Container(
                                              width: 8,
                                              height: 8,
                                              margin: const EdgeInsets.only(right: 6),
                                              decoration: const BoxDecoration(
                                                color: Color(0xFFDC2626),
                                                shape: BoxShape.circle,
                                              ),
                                            ),
                                          EmployeeStatusBadge.fromString(status),
                                        ],
                                      ),
                                    ],
                                  ),
                                ),
                                const SizedBox(width: AppSpacing.sm),
                                Icon(
                                  Icons.chevron_right_rounded,
                                  color: p.textMuted,
                                ),
                              ],
                            ),
                          );
                        },
                      ),
              ),
            ),
          ],
        ),
      ),
      bottomNavigationBar: const EmployeeBottomNavBar(currentIndex: -1),
    );
  }
}
