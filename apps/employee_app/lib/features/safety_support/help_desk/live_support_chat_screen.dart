import 'dart:async';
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

/// Live support chat backed by GET/POST /corporate/support/tickets/:id/messages.
class LiveSupportChatScreen extends StatefulWidget {
  const LiveSupportChatScreen({super.key});

  @override
  State<LiveSupportChatScreen> createState() => _LiveSupportChatScreenState();
}

class _LiveSupportChatScreenState extends State<LiveSupportChatScreen>
    with WidgetsBindingObserver {
  final List<Map<String, dynamic>> _messages = [];
  final TextEditingController _messageController = TextEditingController();
  final ScrollController _scrollController = ScrollController();
  Timer? _pollTimer;
  Map<String, dynamic>? _ticket;
  bool _isLoading = true;
  bool _refreshing = false;
  bool _sending = false;
  bool _isAppForeground = true;
  String? _ticketId;
  String? _connectionError;

  bool get _isClosed {
    final status = (_ticket?['status'] ?? '').toString().toUpperCase();
    return status == 'RESOLVED' || status == 'CLOSED';
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadMessages());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    switch (state) {
      case AppLifecycleState.resumed:
        _isAppForeground = true;
        if (_ticketId != null && _ticketId!.isNotEmpty && !_isClosed) {
          _refreshMessages(silent: true);
          _startPolling();
        }
        break;
      case AppLifecycleState.inactive:
      case AppLifecycleState.paused:
      case AppLifecycleState.hidden:
      case AppLifecycleState.detached:
        _isAppForeground = false;
        _stopPolling();
        break;
    }
  }

  void _stopPolling() {
    _pollTimer?.cancel();
    _pollTimer = null;
  }

  void _startPolling() {
    _stopPolling();
    if (!_isAppForeground ||
        _isClosed ||
        _ticketId == null ||
        _ticketId!.isEmpty) {
      return;
    }
    _pollTimer = Timer.periodic(const Duration(seconds: 10), (_) {
      _refreshMessages(silent: true);
    });
  }

  Future<void> _loadMessages() async {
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
      _connectionError = e.toString();
    }

    final data = maybeEmployeeData(context);
    if (data != null) {
      if (ticketId == null || ticketId.isEmpty) {
        final tickets = await data.loadTickets();
        ticket = tickets.cast<Map<String, dynamic>?>().firstWhere(
              (item) =>
                  item != null &&
                  EmployeeDataProvider.isActiveSupportTicket(item),
              orElse: () => null,
            );
        ticketId = ticket?['id']?.toString();
        if (ticketId == null && data.ticketsError != null) {
          _connectionError = data.ticketsError;
        }
      }
      if (ticketId != null && ticketId.isNotEmpty) {
        try {
          ticket = await data.repository.getTicketDetails(ticketId);
          final rawMessages = await data.repository.getTicketMessages(ticketId);
          _messages
            ..clear()
            ..addAll(rawMessages.whereType<Map>().map((message) =>
                _normalizeMessage(Map<String, dynamic>.from(message))));
          _markMessagesRead(ticketId);
        } catch (e) {
          _connectionError = e.toString().replaceFirst('Exception: ', '');
        }
      }
    }

    if (!mounted) return;
    setState(() {
      _ticket = ticket;
      _ticketId = ticketId;
      _isLoading = false;
    });
    _startPolling();
    _scrollToEnd();
  }

  void _markMessagesRead(String ticketId) {
    final data = maybeEmployeeData(context);
    if (data == null) return;
    unawaited(
        data.repository.markTicketMessagesRead(ticketId).catchError((_) {}));
  }

  Future<void> _refreshMessages({bool silent = false}) async {
    final data = maybeEmployeeData(context);
    final ticketId = _ticketId;
    if (data == null ||
        ticketId == null ||
        ticketId.isEmpty ||
        _refreshing ||
        _isClosed) {
      return;
    }
    if (!silent && mounted) {
      setState(() => _refreshing = true);
    } else {
      _refreshing = true;
    }
    try {
      final rawMessages = await data.repository.getTicketMessages(ticketId);
      if (!mounted) return;
      setState(() {
        _messages
          ..clear()
          ..addAll(rawMessages.whereType<Map>().map((message) =>
              _normalizeMessage(Map<String, dynamic>.from(message))));
        _connectionError = null;
      });
      _markMessagesRead(ticketId);
    } catch (e) {
      if (mounted) {
        setState(() {
          _connectionError = e.toString().replaceFirst('Exception: ', '');
        });
      }
    } finally {
      _refreshing = false;
      if (mounted && !silent) setState(() {});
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
    final createdAt = raw['createdAt']?.toString() ?? raw['time']?.toString();
    final time = EmployeeDataProvider.formatDisplayTime(createdAt);
    final date = EmployeeDataProvider.formatDisplayDate(createdAt);
    return {
      'sender': isEmployee ? 'user' : 'support',
      'text': raw['message']?.toString() ??
          raw['body']?.toString() ??
          raw['text']?.toString() ??
          '',
      'time': time.isNotEmpty ? time : 'Just now',
      'date': date,
      'failed': false,
    };
  }

  void _scrollToEnd() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollController.hasClients) {
        _scrollController.animateTo(
          _scrollController.position.maxScrollExtent,
          duration: const Duration(milliseconds: 250),
          curve: Curves.easeOut,
        );
      }
    });
  }

  Future<void> _sendMessage({int? retryIndex}) async {
    if (_sending || _isClosed) return;
    final retrying = retryIndex != null;
    final text = retrying
        ? _messages[retryIndex]['text'].toString()
        : _messageController.text.trim();
    if (text.isEmpty) return;

    final data = maybeEmployeeData(context);
    if (!retrying) {
      _messages.add({
        'sender': 'user',
        'text': text,
        'time': 'Sending…',
        'date': '',
        'failed': false,
      });
      _messageController.clear();
    } else {
      _messages[retryIndex]['failed'] = false;
      _messages[retryIndex]['time'] = 'Sending…';
    }
    final messageIndex = retrying ? retryIndex : _messages.length - 1;
    setState(() {
      _sending = true;
      _connectionError = null;
    });
    _scrollToEnd();

    try {
      if (data == null) {
        throw StateError('Support service is unavailable. Please try again.');
      }
      var ticketId = _ticketId;
      if (ticketId == null || ticketId.isEmpty) {
        final created = await data.repository.createTicket(
          category: 'GENERAL_SUPPORT',
          subject: 'Live Support Chat',
          description: text,
        );
        ticketId = created['id']?.toString();
        if (ticketId == null || ticketId.isEmpty) {
          throw StateError('The ticket was created without an ID.');
        }
        await data.repository.sendTicketMessage(ticketId, text);
        await data.loadTickets(force: true);
        _ticket = created;
        _ticketId = ticketId;
        _startPolling();
      } else {
        await data.repository.sendTicketMessage(ticketId, text);
      }
      final refreshed = await data.repository.getTicketMessages(ticketId);
      if (!mounted) return;
      if (refreshed.isNotEmpty) {
        setState(() {
          _messages
            ..clear()
            ..addAll(refreshed.whereType<Map>().map((message) =>
                _normalizeMessage(Map<String, dynamic>.from(message))));
        });
      } else {
        setState(() {
          _messages[messageIndex]['time'] = 'Just now';
          _messages[messageIndex]['failed'] = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _messages[messageIndex]['time'] = 'Not sent';
          _messages[messageIndex]['failed'] = true;
          _connectionError = e.toString().replaceFirst('Exception: ', '');
        });
      }
    } finally {
      if (mounted) {
        setState(() => _sending = false);
        _scrollToEnd();
      }
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _stopPolling();
    _messageController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final ticketCode = _ticket?['ticketNumber']?.toString() ??
        _ticket?['id']?.toString() ??
        '';
    final rawStatus =
        (_ticket?['status'] ?? 'OPEN').toString().replaceAll('_', ' ');
    final status = rawStatus.isEmpty
        ? 'Open'
        : '${rawStatus[0].toUpperCase()}${rawStatus.substring(1).toLowerCase()}';
    final ticketDetailsAction = _ticket == null
        ? const <Widget>[]
        : [
            Padding(
              padding: const EdgeInsets.only(right: AppSpacing.sm),
              child: TextButton(
                onPressed: () => context.push(
                  AppRoutes.requestDetailsTracking,
                  extra: _ticket,
                ),
                style: TextButton.styleFrom(
                  foregroundColor: Colors.white,
                  backgroundColor: Colors.white.withAlpha(35),
                  shape: const StadiumBorder(),
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.sm,
                  ),
                  minimumSize: Size.zero,
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  textStyle: AppTypography.micro(
                    color: Colors.white,
                    fontSize: 11,
                  ),
                ),
                child: const Text('Ticket details'),
              ),
            ),
          ];

    return Scaffold(
      backgroundColor: p.background,
      appBar: HelpSupportAppBar(
        titleWidget: Row(
          children: [
            Container(
              width: 36,
              height: 36,
              decoration: const BoxDecoration(
                color: AppColors.employeeTint,
                shape: BoxShape.circle,
              ),
              child: const Icon(
                Icons.support_agent_rounded,
                color: AppColors.employeeHeader,
                size: 20,
              ),
            ),
            const SizedBox(width: AppSpacing.sm),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    'AdhocX Support',
                    style: AppTypography.small(
                      color: Colors.white,
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  Text(
                    ticketCode.isEmpty
                        ? "We're here to help you"
                        : '#$ticketCode · $status',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: AppTypography.micro(color: Colors.white),
                  ),
                ],
              ),
            ),
          ],
        ),
        actions: ticketDetailsAction,
      ),
      body: _isLoading
          ? const Center(
              child: CircularProgressIndicator(color: AppColors.employeeHeader),
            )
          : SafeArea(
              top: false,
              child: Column(
                children: [
                  if (_connectionError != null && !_isClosed)
                    _ConnectionBanner(
                      error: _connectionError!,
                      onRetry: () => _refreshMessages(),
                    ),
                  Expanded(
                    child: _messages.isEmpty
                        ? Center(
                            child: Padding(
                              padding: const EdgeInsets.all(
                                AppSpacing.pageHorizontal,
                              ),
                              child: HelpSupportPanel(
                                child: Text(
                                  'Your ticket has been received. You can add more details here.',
                                  textAlign: TextAlign.center,
                                  style: AppTypography.body(
                                      color: p.textSecondary),
                                ),
                              ),
                            ),
                          )
                        : ListView.builder(
                            controller: _scrollController,
                            padding: const EdgeInsets.fromLTRB(
                              AppSpacing.pageHorizontal,
                              AppSpacing.md,
                              AppSpacing.pageHorizontal,
                              AppSpacing.md,
                            ),
                            itemCount: _messages.length,
                            itemBuilder: (context, index) {
                              final message = _messages[index];
                              final previousDate = index == 0
                                  ? null
                                  : _messages[index - 1]['date'];
                              final date = message['date']?.toString() ?? '';
                              return Column(
                                children: [
                                  if (date.isNotEmpty && date != previousDate)
                                    _ChatDateDivider(date: date),
                                  _ChatMessageBubble(
                                    message: message,
                                    onRetry: () =>
                                        _sendMessage(retryIndex: index),
                                  ),
                                ],
                              );
                            },
                          ),
                  ),
                  if (_isClosed)
                    _ClosedTicketActions(
                      onViewResolution: () => context.push(
                        AppRoutes.requestDetailsTracking,
                        extra: _ticket,
                      ),
                      onNewTicket: () =>
                          context.push(AppRoutes.raiseSupportTicket),
                    )
                  else
                    _MessageComposer(
                      controller: _messageController,
                      sending: _sending,
                      onSend: _sendMessage,
                      onAttach: () => ScaffoldMessenger.of(context)
                        ..hideCurrentSnackBar()
                        ..showSnackBar(
                          const SnackBar(
                            content: Text(
                              'Attachments can be added when you raise a ticket.',
                            ),
                          ),
                        ),
                    ),
                ],
              ),
            ),
    );
  }
}

class _ConnectionBanner extends StatelessWidget {
  final String error;
  final VoidCallback onRetry;

  const _ConnectionBanner({required this.error, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: AppSpacing.sm + 2,
      ),
      color: AppColors.warningContainer,
      child: Row(
        children: [
          const Icon(Icons.signal_wifi_connected_no_internet_4_rounded,
              size: 17, color: AppColors.warningText),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Connection unavailable. Messages will send when you’re back online.',
                  style: AppTypography.caption(color: AppColors.warningText),
                ),
                Text(
                  error,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AppTypography.micro(color: AppColors.warningText),
                ),
              ],
            ),
          ),
          TextButton(
            onPressed: onRetry,
            child: Text(
              'Retry',
              style: AppTypography.caption(color: AppColors.employeeHeader),
            ),
          ),
        ],
      ),
    );
  }
}

class _ChatDateDivider extends StatelessWidget {
  final String date;

  const _ChatDateDivider({required this.date});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.md),
      child: Center(
        child: Container(
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.md,
            vertical: AppSpacing.xs,
          ),
          decoration: BoxDecoration(
            color: p.surfaceElevated,
            borderRadius: AppRadius.borderPill,
          ),
          child: Text(
            date,
            style: AppTypography.micro(color: p.textSecondary),
          ),
        ),
      ),
    );
  }
}

class _ChatMessageBubble extends StatelessWidget {
  final Map<String, dynamic> message;
  final VoidCallback onRetry;

  const _ChatMessageBubble({
    required this.message,
    required this.onRetry,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final isUser = message['sender'] == 'user';
    final failed = message['failed'] == true;
    return Align(
      alignment: isUser ? Alignment.centerRight : Alignment.centerLeft,
      child: Padding(
        padding: const EdgeInsets.only(bottom: AppSpacing.md),
        child: Column(
          crossAxisAlignment:
              isUser ? CrossAxisAlignment.end : CrossAxisAlignment.start,
          children: [
            Container(
              constraints: BoxConstraints(
                maxWidth: MediaQuery.sizeOf(context).width * 0.78,
              ),
              padding: const EdgeInsets.symmetric(
                horizontal: AppSpacing.md,
                vertical: AppSpacing.md,
              ),
              decoration: BoxDecoration(
                color: failed
                    ? AppColors.errorContainer
                    : isUser
                        ? AppColors.employeeHeader
                        : p.surface,
                border: isUser && !failed
                    ? null
                    : Border.all(
                        color: failed
                            ? AppColors.error.withAlpha(70)
                            : AppColors.employeeBorder,
                      ),
                borderRadius: BorderRadius.only(
                  topLeft: const Radius.circular(AppRadius.xl),
                  topRight: const Radius.circular(AppRadius.xl),
                  bottomLeft: Radius.circular(isUser ? AppRadius.xl : 4),
                  bottomRight: Radius.circular(isUser ? 4 : AppRadius.xl),
                ),
              ),
              child: Text(
                '${message['text'] ?? ''}',
                style: AppTypography.small(
                  color: failed
                      ? AppColors.errorText
                      : isUser
                          ? Colors.white
                          : p.textPrimary,
                ),
              ),
            ),
            const SizedBox(height: AppSpacing.xs),
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (failed) ...[
                  Text(
                    'Not sent',
                    style: AppTypography.caption(color: AppColors.errorText),
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  TextButton(
                    onPressed: onRetry,
                    style: TextButton.styleFrom(
                      minimumSize: Size.zero,
                      padding: const EdgeInsets.symmetric(
                        horizontal: AppSpacing.xs,
                      ),
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    ),
                    child: const Text('Retry'),
                  ),
                ] else ...[
                  if (message['time'] == 'Sending…')
                    const Icon(Icons.schedule_rounded,
                        size: 12, color: AppColors.employeeHeader),
                  if (message['time'] == 'Sending…')
                    const SizedBox(width: AppSpacing.xs),
                  Text(
                    '${message['time'] ?? ''}',
                    style: AppTypography.caption(color: p.textSecondary),
                  ),
                ],
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _MessageComposer extends StatelessWidget {
  final TextEditingController controller;
  final bool sending;
  final VoidCallback onSend;
  final VoidCallback onAttach;

  const _MessageComposer({
    required this.controller,
    required this.sending,
    required this.onSend,
    required this.onAttach,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.sm,
        AppSpacing.xs,
        AppSpacing.sm,
        AppSpacing.xs,
      ),
      decoration: BoxDecoration(
        color: p.surface,
        border: const Border(top: BorderSide(color: AppColors.employeeBorder)),
      ),
      child: SafeArea(
        top: false,
        child: Row(
          children: [
            IconButton(
              tooltip: 'Attach a file',
              onPressed: onAttach,
              icon: Icon(Icons.attach_file_rounded, color: p.textSecondary),
            ),
            Expanded(
              child: TextField(
                controller: controller,
                textInputAction: TextInputAction.send,
                textCapitalization: TextCapitalization.sentences,
                onSubmitted: (_) => onSend(),
                style: AppTypography.small(color: p.textPrimary),
                cursorColor: AppColors.employeeHeader,
                decoration: InputDecoration(
                  hintText: 'Write a message...',
                  hintStyle: AppTypography.caption(color: p.textSecondary),
                  filled: true,
                  fillColor: p.background,
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.md,
                    vertical: AppSpacing.md,
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: AppRadius.borderLg,
                    borderSide:
                        const BorderSide(color: AppColors.employeeBorder),
                  ),
                  focusedBorder: OutlineInputBorder(
                    borderRadius: AppRadius.borderLg,
                    borderSide: const BorderSide(
                      color: AppColors.employeeHeader,
                    ),
                  ),
                ),
              ),
            ),
            Container(
              width: 42,
              height: 42,
              margin: const EdgeInsets.only(left: AppSpacing.xs),
              decoration: BoxDecoration(
                color: AppColors.primaryLight.withAlpha(200),
                shape: BoxShape.circle,
              ),
              child: IconButton(
                tooltip: 'Send message',
                onPressed: sending ? null : onSend,
                color: Colors.white,
                icon: sending
                    ? const SizedBox(
                        width: 17,
                        height: 17,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      )
                    : const Icon(Icons.arrow_forward_rounded, size: 19),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ClosedTicketActions extends StatelessWidget {
  final VoidCallback onViewResolution;
  final VoidCallback onNewTicket;

  const _ClosedTicketActions({
    required this.onViewResolution,
    required this.onNewTicket,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.pageHorizontal,
        AppSpacing.sm,
        AppSpacing.pageHorizontal,
        AppSpacing.md,
      ),
      decoration: BoxDecoration(
        color: p.surface,
        border: const Border(top: BorderSide(color: AppColors.employeeBorder)),
      ),
      child: SafeArea(
        top: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'This ticket is closed.',
                    style: AppTypography.caption(color: p.textPrimary),
                  ),
                ),
                TextButton(
                  onPressed: onViewResolution,
                  child: Text(
                    'View resolution',
                    style: AppTypography.caption(
                      color: AppColors.employeeHeader,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ),
            HelpSupportPrimaryButton(
              label: 'Raise a new ticket',
              onPressed: onNewTicket,
            ),
          ],
        ),
      ),
    );
  }
}
