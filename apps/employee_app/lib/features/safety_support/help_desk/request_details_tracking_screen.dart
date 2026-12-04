import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/shared/components/trip/trip_widgets.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

/// Request Details & Tracking backed by GET /corporate/support/tickets/:id.
class RequestDetailsTrackingScreen extends StatefulWidget {
  const RequestDetailsTrackingScreen({super.key});

  @override
  State<RequestDetailsTrackingScreen> createState() =>
      _RequestDetailsTrackingScreenState();
}

class _RequestDetailsTrackingScreenState
    extends State<RequestDetailsTrackingScreen> {
  Map<String, dynamic>? _ticket;
  final TextEditingController _messageController = TextEditingController();
  List<Map<String, dynamic>> _messages = const [];
  bool _loading = true;
  bool _loadingMessages = false;
  bool _sendingMessage = false;
  String? _ticketError;
  String? _messagesError;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadTicket());
  }

  Future<void> _loadTicket() async {
    Map<String, dynamic>? initial;
    String? ticketId;
    try {
      final extra = GoRouterState.of(context).extra;
      if (extra is Map) {
        initial = Map<String, dynamic>.from(extra);
        ticketId = initial['id']?.toString() ?? initial['ticketId']?.toString();
      } else if (extra is String && extra.isNotEmpty) {
        ticketId = extra;
      }
    } catch (_) {}

    final data = maybeEmployeeData(context);
    if (data != null) {
      if (ticketId == null || ticketId.isEmpty) {
        final tickets = await data.loadTickets();
        if (tickets.isNotEmpty) {
          initial = tickets.first;
          ticketId = initial['id']?.toString();
        }
      }
      if (ticketId != null && ticketId.isNotEmpty) {
        try {
          final detailed = await data.repository.getTicketDetails(ticketId);
          initial = detailed;
        } catch (e) {
          _ticketError = e.toString().replaceFirst('Exception: ', '');
        }
      }
    }

    if (mounted) {
      setState(() {
        _ticket = initial;
        _loading = false;
      });
      if (ticketId != null &&
          ticketId.isNotEmpty &&
          initial != null &&
          EmployeeDataProvider.isActiveSupportTicket(initial)) {
        await _loadMessages(ticketId);
      }
    }
  }

  Future<void> _loadMessages(String ticketId) async {
    final data = maybeEmployeeData(context);
    if (data == null) return;
    setState(() {
      _loadingMessages = true;
      _messagesError = null;
    });
    try {
      final rawMessages = await data.repository.getTicketMessages(ticketId);
      if (!mounted) return;
      setState(() {
        _messages = rawMessages
            .whereType<Map>()
            .map((message) => _normalizeMessage(
                  Map<String, dynamic>.from(message),
                ))
            .toList();
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _messagesError = e.toString().replaceFirst('Exception: ', '');
        });
      }
    } finally {
      if (mounted) setState(() => _loadingMessages = false);
    }
  }

  Map<String, dynamic> _normalizeMessage(Map<String, dynamic> raw) {
    final senderRole =
        (raw['senderRole'] ?? raw['authorRole'] ?? '').toString().toUpperCase();
    final sender = raw['sender']?.toString().toLowerCase();
    final isEmployee = senderRole == 'EMPLOYEE' ||
        senderRole == 'USER' ||
        sender == 'user' ||
        sender == 'employee';
    final time = EmployeeDataProvider.formatDisplayTime(
      raw['createdAt']?.toString() ?? raw['time']?.toString(),
    );
    return {
      'isEmployee': isEmployee,
      'text': raw['message']?.toString() ??
          raw['body']?.toString() ??
          raw['text']?.toString() ??
          '',
      'time': time,
    };
  }

  Future<void> _sendMessage() async {
    final text = _messageController.text.trim();
    final ticketId = _ticket?['id']?.toString();
    final data = maybeEmployeeData(context);
    if (text.isEmpty || ticketId == null || ticketId.isEmpty || data == null) {
      return;
    }
    setState(() {
      _sendingMessage = true;
      _messagesError = null;
    });
    try {
      await data.repository.sendTicketMessage(ticketId, text);
      _messageController.clear();
      await _loadMessages(ticketId);
    } catch (e) {
      if (mounted) {
        setState(() {
          _messagesError =
              'Could not send your message: ${e.toString().replaceFirst('Exception: ', '')}';
        });
      }
    } finally {
      if (mounted) setState(() => _sendingMessage = false);
    }
  }

  @override
  void dispose() {
    _messageController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const EmployeeLoadingScaffold(
        appBar: EmployeeAppBar(title: 'Request Details'),
        skeletonLayout: SkeletonLayout.tickets,
      );
    }
    final p = EmployeePalette.of(context);
    final ticket = _ticket;

    if (ticket == null) {
      return Scaffold(
        backgroundColor: p.background,
        appBar: const EmployeeAppBar(title: 'Request Details'),
        body: const SafeArea(
          child: EmployeeEmptyState(
            icon: Icons.confirmation_number_outlined,
            title: 'No ticket selected',
            description:
                'Submit a support ticket or select one from My Requests.',
          ),
        ),
      );
    }

    final ticketId = ticket['id']?.toString() ?? '';
    final ticketCode = ticket['ticketNumber']?.toString() ??
        (ticketId.length > 8
            ? ticketId.substring(0, 8).toUpperCase()
            : ticketId);
    final subject = ticket['subject']?.toString() ??
        (ticket['category']?.toString() ?? 'Support Request')
            .replaceAll('_', ' ');
    final statusRaw = (ticket['status'] ?? 'OPEN').toString().toUpperCase();
    final statusLabel = statusRaw.replaceAll('_', ' ');
    final createdAt = [
      EmployeeDataProvider.formatDisplayDate(ticket['createdAt']?.toString()),
      EmployeeDataProvider.formatDisplayTime(ticket['createdAt']?.toString()),
    ].where((s) => s.isNotEmpty).join(', ');
    final description = ticket['description']?.toString() ?? '';
    final attachments = (ticket['attachments'] as List?)
            ?.whereType<Map>()
            .map((a) => Map<String, dynamic>.from(a))
            .where((a) => (a['url']?.toString() ?? '').isNotEmpty)
            .toList() ??
        const <Map<String, dynamic>>[];
    final resolutionNotes = ticket['resolutionNotes']?.toString().trim() ?? '';
    final isResolved = statusRaw == 'RESOLVED' || statusRaw == 'CLOSED';
    final showConversation = EmployeeDataProvider.isActiveSupportTicket(ticket);
    final isInProgress = statusRaw == 'IN_PROGRESS' ||
        statusRaw == 'WAITING_FOR_CORPORATE' ||
        statusRaw == 'ASSIGNED';
    final data = maybeEmployeeData(context);

    Widget meta(String label, String value) => Row(
          children: [
            Text(label, style: AppTypography.caption(color: p.textMuted)),
            const SizedBox(width: AppSpacing.md),
            Expanded(
              child: Text(
                value,
                textAlign: TextAlign.end,
                style: AppTypography.small(
                  color: p.textPrimary,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ],
        );

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeAppBar(title: 'Request Details'),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.pageHorizontal,
            vertical: AppSpacing.lg,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              AppCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.all(AppSpacing.sm),
                          decoration: BoxDecoration(
                            color: p.accentTint,
                            borderRadius: AppRadius.borderLg,
                          ),
                          child: Icon(Icons.flag_rounded,
                              color: p.accent, size: 20),
                        ),
                        const SizedBox(width: AppSpacing.md),
                        Expanded(
                          child: Text(
                            subject,
                            style: AppTypography.h4(
                              color: p.textPrimary,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                        EmployeeStatusBadge.fromString(statusLabel),
                      ],
                    ),
                    Divider(color: p.border, height: AppSpacing.xxl),
                    if (ticketCode.isNotEmpty) ...[
                      meta('Request ID', ticketCode),
                      const SizedBox(height: AppSpacing.sm),
                    ],
                    if (createdAt.isNotEmpty) ...[
                      meta('Created On', createdAt),
                      const SizedBox(height: AppSpacing.sm),
                    ],
                    meta(
                      'Category',
                      (ticket['category'] ?? 'GENERAL_SUPPORT')
                          .toString()
                          .replaceAll('_', ' '),
                    ),
                    if (_ticketError != null) ...[
                      Divider(color: p.border, height: AppSpacing.xxl),
                      Text(
                        'Ticket details could not be refreshed: $_ticketError',
                        style: AppTypography.caption(color: AppColors.error),
                      ),
                    ],
                    if (description.isNotEmpty) ...[
                      Divider(color: p.border, height: AppSpacing.xxl),
                      Text(
                        'Description',
                        style: AppTypography.caption(
                          color: p.textMuted,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      const SizedBox(height: AppSpacing.xs),
                      Text(
                        description,
                        style: AppTypography.body(color: p.textPrimary),
                      ),
                    ],
                    if (resolutionNotes.isNotEmpty) ...[
                      Divider(color: p.border, height: AppSpacing.xxl),
                      Text(
                        'Resolution Notes',
                        style: AppTypography.caption(
                          color: p.textMuted,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      const SizedBox(height: AppSpacing.xs),
                      Text(
                        resolutionNotes,
                        style: AppTypography.body(color: p.textPrimary),
                      ),
                    ],
                  ],
                ),
              ),
              if (attachments.isNotEmpty) ...[
                const SizedBox(height: AppSpacing.xl),
                TripSectionCard(
                  title: 'Attachments',
                  child: Wrap(
                    spacing: AppSpacing.sm + 2,
                    runSpacing: AppSpacing.sm + 2,
                    children: [
                      for (final attachment in attachments)
                        _TicketAttachmentThumb(attachment: attachment),
                    ],
                  ),
                ),
              ],
              const SizedBox(height: AppSpacing.xl),
              TripSectionCard(
                title: 'Ticket Progress',
                child: TripTimeline(
                  dotSize: 18,
                  entries: [
                    TripTimelineEntry(
                      dotColor: AppColors.success,
                      dotChild: const Icon(Icons.check,
                          size: 12, color: Colors.white),
                      title: 'Request Received',
                      subtitle: createdAt.isNotEmpty ? createdAt : 'Submitted',
                    ),
                    TripTimelineEntry(
                      dotColor: isResolved
                          ? AppColors.success
                          : (isInProgress ? AppColors.primary : p.border),
                      dotChild: isResolved
                          ? const Icon(Icons.check,
                              size: 12, color: Colors.white)
                          : Container(
                              width: 6,
                              height: 6,
                              decoration: const BoxDecoration(
                                color: Colors.white,
                                shape: BoxShape.circle,
                              ),
                            ),
                      title: 'Under Review',
                      emphasise: !isResolved,
                      subtitle: 'Our support desk is reviewing your request.',
                    ),
                    TripTimelineEntry(
                      dotColor: isResolved ? AppColors.success : p.border,
                      dotChild: isResolved
                          ? const Icon(Icons.check,
                              size: 12, color: Colors.white)
                          : null,
                      title: 'Resolution Update',
                      subtitle: resolutionNotes.isNotEmpty
                          ? resolutionNotes
                          : (isResolved
                              ? 'This request has been resolved.'
                              : "You'll be notified once it's resolved."),
                    ),
                  ],
                ),
              ),
              if (showConversation) ...[
                const SizedBox(height: AppSpacing.xl),
                TripSectionCard(
                  title: 'Conversation',
                  description:
                      'Messages between you and the AdhocX support team.',
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (_loadingMessages)
                        const Padding(
                          padding: EdgeInsets.all(AppSpacing.lg),
                          child: Center(
                            child: CircularProgressIndicator(strokeWidth: 2),
                          ),
                        )
                      else if (_messagesError != null)
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              _messagesError!,
                              style:
                                  AppTypography.caption(color: AppColors.error),
                            ),
                            const SizedBox(height: AppSpacing.sm),
                            TextButton.icon(
                              onPressed: ticketId.isEmpty
                                  ? null
                                  : () => _loadMessages(ticketId),
                              icon: const Icon(Icons.refresh_rounded),
                              label: const Text('Try again'),
                            ),
                          ],
                        )
                      else if (_messages.isEmpty)
                        Text(
                          'No messages yet. Send a message to continue this ticket.',
                          style: AppTypography.caption(color: p.textMuted),
                        )
                      else
                        for (final message in _messages) ...[
                          _TicketMessageBubble(message: message),
                          const SizedBox(height: AppSpacing.md),
                        ],
                      if (ticketId.isNotEmpty) ...[
                        const SizedBox(height: AppSpacing.sm),
                        Row(
                          children: [
                            Expanded(
                              child: TextField(
                                controller: _messageController,
                                textInputAction: TextInputAction.send,
                                textCapitalization:
                                    TextCapitalization.sentences,
                                onSubmitted: (_) => _sendMessage(),
                                style: AppTypography.body(color: p.textPrimary),
                                decoration: InputDecoration(
                                  hintText: 'Write a reply...',
                                  filled: true,
                                  fillColor: p.surfaceElevated,
                                  contentPadding: const EdgeInsets.symmetric(
                                    horizontal: AppSpacing.md,
                                    vertical: AppSpacing.sm + 2,
                                  ),
                                  border: OutlineInputBorder(
                                    borderRadius: AppRadius.borderPill,
                                    borderSide: BorderSide.none,
                                  ),
                                ),
                              ),
                            ),
                            const SizedBox(width: AppSpacing.sm),
                            IconButton.filled(
                              tooltip: 'Send reply',
                              onPressed: _sendingMessage || data == null
                                  ? null
                                  : _sendMessage,
                              style: IconButton.styleFrom(
                                backgroundColor: AppColors.primary,
                                foregroundColor: Colors.white,
                              ),
                              icon: _sendingMessage
                                  ? const SizedBox(
                                      width: 18,
                                      height: 18,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                        color: Colors.white,
                                      ),
                                    )
                                  : const Icon(Icons.send_rounded, size: 18),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _TicketMessageBubble extends StatelessWidget {
  final Map<String, dynamic> message;

  const _TicketMessageBubble({required this.message});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final isEmployee = message['isEmployee'] == true;
    return Align(
      alignment: isEmployee ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        constraints: BoxConstraints(
          maxWidth: MediaQuery.sizeOf(context).width * 0.78,
        ),
        padding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.md,
          vertical: AppSpacing.sm + 2,
        ),
        decoration: BoxDecoration(
          color: isEmployee ? AppColors.primary : p.surface,
          border: isEmployee ? null : Border.all(color: p.border),
          borderRadius: BorderRadius.circular(16),
        ),
        child: Column(
          crossAxisAlignment:
              isEmployee ? CrossAxisAlignment.end : CrossAxisAlignment.start,
          children: [
            Text(
              message['text']?.toString() ?? '',
              style: AppTypography.body(
                color: isEmployee ? Colors.white : p.textPrimary,
              ),
            ),
            if ((message['time']?.toString() ?? '').isNotEmpty) ...[
              const SizedBox(height: AppSpacing.xs),
              Text(
                message['time'].toString(),
                style: AppTypography.micro(
                  color: isEmployee ? Colors.white70 : p.textMuted,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// Tappable attachment thumbnail. The backend returns a short-lived signed
/// URL per attachment; tapping opens it in the browser / image viewer.
class _TicketAttachmentThumb extends StatelessWidget {
  final Map<String, dynamic> attachment;

  const _TicketAttachmentThumb({required this.attachment});

  Future<void> _open() async {
    final url = attachment['url']?.toString() ?? '';
    if (url.isEmpty) return;
    final uri = Uri.tryParse(url);
    if (uri == null) return;
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final name = attachment['fileName']?.toString() ?? 'Attachment';
    final url = attachment['url']?.toString() ?? '';
    return Tooltip(
      message: name,
      child: InkWell(
        onTap: _open,
        borderRadius: AppRadius.borderXl,
        child: ClipRRect(
          borderRadius: AppRadius.borderXl,
          child: Image.network(
            url,
            width: 72,
            height: 72,
            fit: BoxFit.cover,
            errorBuilder: (_, __, ___) => Container(
              width: 72,
              height: 72,
              color: p.surfaceElevated,
              child: Icon(Icons.broken_image_outlined, color: p.textMuted),
            ),
            loadingBuilder: (_, child, progress) => progress == null
                ? child
                : Container(
                    width: 72,
                    height: 72,
                    color: p.surfaceElevated,
                    child: Center(
                      child: SizedBox(
                        width: 20,
                        height: 20,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: p.accent,
                        ),
                      ),
                    ),
                  ),
          ),
        ),
      ),
    );
  }
}
