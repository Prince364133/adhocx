import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/trip/trip_widgets.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';
import '../widgets/help_support_widgets.dart';

/// Ticket details backed by GET /corporate/support/tickets/:id.
class RequestDetailsTrackingScreen extends StatefulWidget {
  const RequestDetailsTrackingScreen({super.key});

  @override
  State<RequestDetailsTrackingScreen> createState() =>
      _RequestDetailsTrackingScreenState();
}

class _RequestDetailsTrackingScreenState
    extends State<RequestDetailsTrackingScreen> {
  Map<String, dynamic>? _ticket;
  bool _loading = true;
  String? _ticketError;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadTicket());
  }

  Future<void> _loadTicket() async {
    Map<String, dynamic>? ticket;
    String? ticketId;
    try {
      final extra = GoRouterState.of(context).extra;
      if (extra is Map) {
        ticket = Map<String, dynamic>.from(extra);
        ticketId = ticket['id']?.toString() ?? ticket['ticketId']?.toString();
      } else if (extra is String && extra.isNotEmpty) {
        ticketId = extra;
      }
    } catch (e) {
      _ticketError = e.toString();
    }

    final data = maybeEmployeeData(context);
    if (data != null) {
      if (ticketId == null || ticketId.isEmpty) {
        final tickets = await data.loadTickets();
        if (tickets.isNotEmpty) {
          ticket = tickets.first;
          ticketId = ticket['id']?.toString();
        } else if (data.ticketsError != null) {
          _ticketError = data.ticketsError;
        }
      }
      if (ticketId != null && ticketId.isNotEmpty) {
        try {
          ticket = await data.repository.getTicketDetails(ticketId);
        } catch (e) {
          _ticketError = e.toString().replaceFirst('Exception: ', '');
        }
      }
    }

    if (mounted) {
      setState(() {
        _ticket = ticket;
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    if (_loading) {
      return Scaffold(
        backgroundColor: p.background,
        appBar: const HelpSupportAppBar(title: 'Ticket details'),
        body: const Center(
          child: CircularProgressIndicator(color: AppColors.employeeHeader),
        ),
      );
    }
    final ticket = _ticket;
    if (ticket == null) {
      return Scaffold(
        backgroundColor: p.background,
        appBar: const HelpSupportAppBar(title: 'Ticket details'),
        body: SafeArea(
          child: Center(
            child: Padding(
              padding: const EdgeInsets.all(AppSpacing.pageHorizontal),
              child: HelpSupportPanel(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.error_outline_rounded,
                        color: AppColors.errorText, size: 32),
                    const SizedBox(height: AppSpacing.md),
                    Text(
                      'Couldn’t load ticket details',
                      style: AppTypography.small(
                        color: p.textPrimary,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    if (_ticketError != null) ...[
                      const SizedBox(height: AppSpacing.xs),
                      Text(
                        _ticketError!,
                        textAlign: TextAlign.center,
                        style: AppTypography.caption(color: p.textSecondary),
                      ),
                    ],
                    const SizedBox(height: AppSpacing.md),
                    HelpSupportPrimaryButton(
                      label: 'Try again',
                      onPressed: () {
                        setState(() {
                          _loading = true;
                          _ticketError = null;
                        });
                        _loadTicket();
                      },
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      );
    }

    final ticketId = ticket['id']?.toString() ?? '';
    final ticketCode = ticket['ticketNumber']?.toString() ??
        (ticketId.length > 8
            ? ticketId.substring(0, 8).toUpperCase()
            : ticketId);
    final subject = ticket['subject']?.toString().trim().isNotEmpty == true
        ? ticket['subject'].toString()
        : (ticket['category']?.toString() ?? 'Support request')
            .replaceAll('_', ' ');
    final status = (ticket['status'] ?? 'OPEN').toString().toUpperCase();
    final statusLabel = status.replaceAll('_', ' ');
    final createdAt = ticket['createdAt']?.toString();
    final submittedDate = EmployeeDataProvider.formatDisplayDate(createdAt);
    final submittedTime = EmployeeDataProvider.formatDisplayTime(createdAt);
    final submitted = [
      submittedDate,
      submittedTime,
    ].where((part) => part.isNotEmpty).join(', ');
    final category = _categoryLabel(ticket['category']?.toString());
    final description = ticket['description']?.toString().trim() ?? '';
    final isClosed = status == 'RESOLVED' || status == 'CLOSED';
    final isInProgress = status == 'IN_PROGRESS' ||
        status == 'WAITING_FOR_CORPORATE' ||
        status == 'ASSIGNED';
    final progressTime =
        isInProgress ? _formatTime(ticket['updatedAt']?.toString()) : 'Pending';
    final closedTime = isClosed
        ? _formatTime(
            (ticket['resolvedAt'] ?? ticket['closedAt'] ?? ticket['updatedAt'])
                ?.toString(),
          )
        : 'Pending';
    final resolution = ticket['resolutionNotes']?.toString().trim() ?? '';
    final attachments = (ticket['attachments'] as List?)
            ?.whereType<Map>()
            .map((item) => Map<String, dynamic>.from(item))
            .toList() ??
        const <Map<String, dynamic>>[];
    final relatedTrip = ticket['relatedTrip'] ?? ticket['trip'];
    final relatedTripLabel = relatedTrip is Map
        ? (relatedTrip['label'] ??
                relatedTrip['tripLabel'] ??
                relatedTrip['routeName'] ??
                relatedTrip['routeId'])
            ?.toString()
        : relatedTrip?.toString();
    final unreadCount = int.tryParse(
          (ticket['unreadForEmployee'] ?? ticket['unreadCount'] ?? 0)
              .toString(),
        ) ??
        0;

    return Scaffold(
      backgroundColor: p.background,
      appBar: const HelpSupportAppBar(title: 'Ticket details'),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.pageHorizontal,
            AppSpacing.md,
            AppSpacing.pageHorizontal,
            AppSpacing.md,
          ),
          children: [
            HelpSupportPanel(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        child: Text(
                          subject,
                          style: AppTypography.small(
                            color: p.textPrimary,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                      const SizedBox(width: AppSpacing.sm),
                      HelpSupportStatusChip(status: statusLabel),
                    ],
                  ),
                  if (ticketCode.isNotEmpty) ...[
                    const SizedBox(height: AppSpacing.xs),
                    Text(
                      '#$ticketCode',
                      style: AppTypography.caption(color: p.textSecondary),
                    ),
                  ],
                  const Divider(
                    color: AppColors.employeeBorder,
                    height: AppSpacing.xxl,
                  ),
                  Row(
                    children: [
                      Expanded(
                        child: _DetailMeta(
                          label: 'Category',
                          value: category,
                        ),
                      ),
                      Expanded(
                        child: _DetailMeta(
                          label: 'Submitted',
                          value: submitted.isEmpty ? '—' : submitted,
                        ),
                      ),
                    ],
                  ),
                  if (relatedTripLabel?.isNotEmpty == true) ...[
                    const SizedBox(height: AppSpacing.md),
                    _DetailMeta(
                      label: 'Related trip',
                      value: relatedTripLabel!,
                    ),
                  ],
                  if (_ticketError != null) ...[
                    const SizedBox(height: AppSpacing.md),
                    Text(
                      'Showing saved ticket details. Refresh failed: $_ticketError',
                      style: AppTypography.caption(color: AppColors.errorText),
                    ),
                  ],
                ],
              ),
            ),
            if (isClosed) ...[
              const SizedBox(height: AppSpacing.md),
              _OutcomeCard(
                closedAt: closedTime,
                resolution: resolution,
              ),
            ],
            const SizedBox(height: AppSpacing.md),
            HelpSupportPanel(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Ticket progress',
                    style: AppTypography.small(
                      color: p.textPrimary,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                  _ProgressRow(
                    icon: Icons.check_rounded,
                    complete: true,
                    title: 'Received',
                    time: submitted.isEmpty ? 'Submitted' : submitted,
                  ),
                  const SizedBox(height: AppSpacing.md),
                  _ProgressRow(
                    icon: isInProgress || isClosed
                        ? Icons.more_horiz_rounded
                        : Icons.circle_outlined,
                    complete: isInProgress || isClosed,
                    title: 'In progress',
                    time: isInProgress || isClosed ? progressTime : 'Pending',
                    subtitle: isInProgress ? 'Support is working on it.' : null,
                  ),
                  const SizedBox(height: AppSpacing.md),
                  _ProgressRow(
                    icon:
                        isClosed ? Icons.check_rounded : Icons.circle_outlined,
                    complete: isClosed,
                    title: 'Closed',
                    time: closedTime,
                  ),
                ],
              ),
            ),
            if (description.isNotEmpty || attachments.isNotEmpty) ...[
              const SizedBox(height: AppSpacing.md),
              HelpSupportPanel(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (description.isNotEmpty) ...[
                      Text(
                        'Description',
                        style: AppTypography.small(
                          color: p.textPrimary,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: AppSpacing.xs),
                      Text(
                        description,
                        style: AppTypography.small(color: p.textPrimary),
                      ),
                    ],
                    if (attachments.isNotEmpty) ...[
                      if (description.isNotEmpty)
                        const Divider(
                          color: AppColors.employeeBorder,
                          height: AppSpacing.xxl,
                        ),
                      Text(
                        'Attachments (${attachments.length})',
                        style: AppTypography.caption(color: p.textSecondary),
                      ),
                      const SizedBox(height: AppSpacing.xs),
                      for (final attachment in attachments) ...[
                        _AttachmentItem(attachment: attachment),
                        const SizedBox(height: AppSpacing.xs),
                      ],
                    ],
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
      bottomNavigationBar: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.pageHorizontal,
            AppSpacing.sm,
            AppSpacing.pageHorizontal,
            AppSpacing.md,
          ),
          child: HelpSupportPrimaryButton(
            label:
                'Open conversation${unreadCount > 0 ? '  ·  $unreadCount new reply' : ''}',
            icon: Icons.chat_rounded,
            outlined: isClosed,
            onPressed: () => context.push(
              AppRoutes.liveSupportChat,
              extra: ticket,
            ),
          ),
        ),
      ),
    );
  }

  static String _categoryLabel(String? value) {
    final category = (value ?? 'GENERAL_SUPPORT').toUpperCase();
    if (category.contains('LOST')) return 'Lost property';
    if (category.contains('COMPLAINT')) return 'Complaint';
    if (category.contains('INCIDENT') || category.contains('SAFETY')) {
      return 'Incident';
    }
    return category
        .toLowerCase()
        .split('_')
        .map((part) => part.isEmpty
            ? part
            : '${part[0].toUpperCase()}${part.substring(1)}')
        .join(' ');
  }

  static String _formatTime(String? raw) {
    final date = EmployeeDataProvider.formatDisplayDate(raw);
    final time = EmployeeDataProvider.formatDisplayTime(raw);
    return [date, time].where((part) => part.isNotEmpty).join(', ');
  }
}

class _DetailMeta extends StatelessWidget {
  final String label;
  final String value;

  const _DetailMeta({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: AppTypography.caption(color: p.textSecondary)),
        const SizedBox(height: AppSpacing.xs),
        Text(
          value,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: AppTypography.small(
            color: p.textPrimary,
            fontWeight: FontWeight.w500,
          ),
        ),
      ],
    );
  }
}

class _ProgressRow extends StatelessWidget {
  final IconData icon;
  final bool complete;
  final String title;
  final String time;
  final String? subtitle;

  const _ProgressRow({
    required this.icon,
    required this.complete,
    required this.title,
    required this.time,
    this.subtitle,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: 25,
          height: 25,
          decoration: BoxDecoration(
            color: complete ? AppColors.successContainer : p.surfaceElevated,
            shape: BoxShape.circle,
          ),
          child: Icon(
            icon,
            size: 14,
            color: complete ? AppColors.successText : p.textSecondary,
          ),
        ),
        const SizedBox(width: AppSpacing.md),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      title,
                      style: AppTypography.small(
                        color: p.textPrimary,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                  Text(time,
                      style: AppTypography.caption(color: p.textSecondary)),
                ],
              ),
              if (subtitle != null) ...[
                const SizedBox(height: 2),
                Text(
                  subtitle!,
                  style: AppTypography.caption(color: p.textSecondary),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

class _OutcomeCard extends StatelessWidget {
  final String closedAt;
  final String resolution;

  const _OutcomeCard({required this.closedAt, required this.resolution});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: AppColors.successContainer,
        borderRadius: AppRadius.borderXl,
        border: Border.all(color: AppColors.success.withAlpha(55)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  'Outcome: Resolved',
                  style: AppTypography.small(
                    color: AppColors.successText,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              Text(
                closedAt.isEmpty ? 'Closed' : 'Closed $closedAt',
                style: AppTypography.caption(color: AppColors.successText),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          Text(
            resolution.isEmpty
                ? 'Your request has been reviewed and resolved by the support team.'
                : 'Support remarks: $resolution',
            style: AppTypography.caption(color: AppColors.successText),
          ),
        ],
      ),
    );
  }
}

class _AttachmentItem extends StatelessWidget {
  final Map<String, dynamic> attachment;

  const _AttachmentItem({required this.attachment});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final name = (attachment['originalName'] ??
            attachment['fileName'] ??
            attachment['name'] ??
            'Attachment')
        .toString();
    final sizeBytes = int.tryParse(
          (attachment['size'] ?? attachment['sizeBytes'] ?? '').toString(),
        ) ??
        0;
    final size = sizeBytes > 0
        ? sizeBytes < 1024 * 1024
            ? '${(sizeBytes / 1024).round()} KB'
            : '${(sizeBytes / (1024 * 1024)).toStringAsFixed(1)} MB'
        : '';
    return Container(
      padding: const EdgeInsets.all(AppSpacing.sm + 2),
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: AppRadius.borderLg,
        border: Border.all(color: AppColors.employeeBorder),
      ),
      child: Row(
        children: [
          Container(
            width: 40,
            height: 40,
            decoration: const BoxDecoration(
              color: AppColors.employeeTint,
              shape: BoxShape.circle,
            ),
            child: const Icon(
              Icons.insert_drive_file_rounded,
              color: AppColors.employeeHeader,
              size: 19,
            ),
          ),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AppTypography.caption(color: p.textPrimary),
                ),
                if (size.isNotEmpty)
                  Text(
                    size,
                    style: AppTypography.caption(color: p.textSecondary),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
