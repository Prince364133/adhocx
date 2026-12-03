import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/shared/components/trip/trip_widgets.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';
import 'incident_attachments.dart';

/// Shared scaffold for incident / complaint / lost-property forms,
/// wired directly to POST /corporate/me/tickets.
class IncidentFormScreen extends StatefulWidget {
  final String title;
  final String? intro;
  final Widget? header;
  final List<Widget> Function(BuildContext context) topFields;
  final String descriptionLabel;
  final String descriptionHint;
  final String mediaLabel;
  final String submitLabel;
  final String submittedMessage;
  final String ticketCategory;
  final String? ticketSubject;
  final String ticketPriority;

  const IncidentFormScreen({
    super.key,
    required this.title,
    this.intro,
    this.header,
    required this.topFields,
    required this.descriptionLabel,
    required this.descriptionHint,
    this.mediaLabel = 'Add Photos / Video (Optional)',
    required this.submitLabel,
    required this.submittedMessage,
    this.ticketCategory = 'GENERAL_SUPPORT',
    this.ticketSubject,
    this.ticketPriority = 'MEDIUM',
    this.attachmentPicker,
  });

  /// Injectable for tests; defaults to the platform image picker.
  final Future<AttachmentPickResult> Function()? attachmentPicker;

  @override
  State<IncidentFormScreen> createState() => _IncidentFormScreenState();
}

class _IncidentFormScreenState extends State<IncidentFormScreen> {
  static const _maxLength = 200;
  final TextEditingController _description = TextEditingController();
  final List<TicketAttachment> _attachments = [];
  bool _submitting = false;
  bool _picking = false;
  String? _attachmentError;

  @override
  void initState() {
    super.initState();
    _description.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _description.dispose();
    super.dispose();
  }

  Future<void> _pickAttachments() async {
    if (_picking || _submitting) return;
    final remaining = kMaxTicketAttachments - _attachments.length;
    if (remaining <= 0) {
      setState(() => _attachmentError =
          'You can attach up to $kMaxTicketAttachments photos.');
      return;
    }
    setState(() {
      _picking = true;
      _attachmentError = null;
    });
    try {
      final picker = widget.attachmentPicker ?? pickTicketImages;
      final result = await picker();
      if (!mounted) return;
      final room = kMaxTicketAttachments - _attachments.length;
      final accepted = result.attachments.take(room).toList();
      setState(() {
        _attachments.addAll(accepted);
        _attachmentError = result.error ??
            (result.attachments.length > accepted.length
                ? 'Only $kMaxTicketAttachments photos can be attached.'
                : null);
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _attachmentError =
          'Could not open photo picker: ${e.toString().replaceFirst('Exception: ', '')}');
    } finally {
      if (mounted) setState(() => _picking = false);
    }
  }

  void _removeAttachment(int index) {
    setState(() {
      _attachments.removeAt(index);
      _attachmentError = null;
    });
  }

  Future<void> _submit() async {
    final desc = _description.text.trim();
    if (desc.isEmpty || _submitting) return;

    setState(() => _submitting = true);
    final data = maybeEmployeeData(context);
    try {
      if (data == null) {
        throw StateError('Unable to verify your existing support tickets.');
      }
      await data.loadTickets(force: true);
      if (data.ticketsError != null) {
        throw StateError(
            'Could not check your existing tickets. Please retry.');
      }
      if (data.hasActiveSupportTicket) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text(
                'You already have an open ticket. Close it before raising another.',
              ),
              backgroundColor: AppColors.error,
            ),
          );
        }
        return;
      }
      await data.repository.createTicket(
        category: widget.ticketCategory,
        subject: widget.ticketSubject ?? widget.title,
        description: desc,
        priority: widget.ticketPriority,
        attachments: _attachments
            .map((a) => a.toMultipartFile())
            .toList(growable: false),
      );
      await data.loadTickets(force: true);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(widget.submittedMessage),
          backgroundColor: AppColors.success,
        ),
      );
      context.push(AppRoutes.myRequestsTickets);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'Unable to submit ticket: ${e.toString().replaceFirst('Exception: ', '')}',
          ),
          backgroundColor: AppColors.error,
        ),
      );
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final canSubmit = _description.text.trim().isNotEmpty && !_submitting;

    return Scaffold(
      backgroundColor: p.background,
      appBar: EmployeeAppBar(title: widget.title),
      body: SafeArea(
        child: SingleChildScrollView(
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.pageHorizontal,
            vertical: AppSpacing.xl,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (widget.header != null) ...[
                widget.header!,
                const SizedBox(height: AppSpacing.lg),
              ],
              if (widget.intro != null) ...[
                Text(widget.intro!,
                    style: AppTypography.body(color: p.textSecondary)),
                const SizedBox(height: AppSpacing.xxl),
              ],
              ...widget.topFields(context),
              FormFieldLabel(widget.descriptionLabel),
              TextField(
                controller: _description,
                maxLines: 4,
                maxLength: _maxLength,
                textCapitalization: TextCapitalization.sentences,
                style: AppTypography.body(color: p.textPrimary),
                cursorColor: p.accent,
                decoration: InputDecoration(
                  hintText: widget.descriptionHint,
                  hintStyle: AppTypography.body(color: p.textMuted),
                  counterStyle: AppTypography.micro(color: p.textMuted),
                  filled: true,
                  fillColor: p.surface,
                  enabledBorder: OutlineInputBorder(
                    borderRadius: AppRadius.borderXl,
                    borderSide: BorderSide(color: p.border),
                  ),
                  focusedBorder: OutlineInputBorder(
                    borderRadius: AppRadius.borderXl,
                    borderSide: BorderSide(color: p.accent, width: 1.5),
                  ),
                ),
              ),
              const SizedBox(height: AppSpacing.lg),
              FormFieldLabel(widget.mediaLabel),
              IncidentAttachmentsBar(
                attachments: _attachments,
                picking: _picking,
                error: _attachmentError,
                onAdd: _pickAttachments,
                onRemove: _removeAttachment,
              ),
              const SizedBox(height: AppSpacing.xxxl),
              EmployeePrimaryButton(
                label: widget.submitLabel,
                isLoading: _submitting,
                onPressed: canSubmit ? _submit : null,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class FormFieldLabel extends StatelessWidget {
  final String text;

  const FormFieldLabel(this.text, {super.key});

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.sm),
      child: Text(
        text,
        style: AppTypography.small(
          color: p.textPrimary,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}

class FormSelectField extends StatelessWidget {
  final String value;
  final List<String> options;
  final ValueChanged<String> onChanged;

  const FormSelectField({
    super.key,
    required this.value,
    required this.options,
    required this.onChanged,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return DropdownButtonFormField<String>(
      initialValue: value,
      isExpanded: true,
      dropdownColor: p.surface,
      icon: Icon(Icons.keyboard_arrow_down_rounded, color: p.textSecondary),
      style: AppTypography.bodyMedium(color: p.textPrimary),
      decoration: InputDecoration(
        filled: true,
        fillColor: p.surface,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.lg,
          vertical: AppSpacing.md,
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: AppRadius.borderXl,
          borderSide: BorderSide(color: p.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: AppRadius.borderXl,
          borderSide: BorderSide(color: p.accent, width: 1.5),
        ),
      ),
      items: [
        for (final o in options) DropdownMenuItem(value: o, child: Text(o)),
      ],
      onChanged: (v) {
        if (v != null) onChanged(v);
      },
    );
  }
}

class FormValueBox extends StatelessWidget {
  final IconData icon;
  final String title;
  final String? subtitle;

  const FormValueBox({
    super.key,
    required this.icon,
    required this.title,
    this.subtitle,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return AppCard(
      child: Row(
        children: [
          Icon(icon, size: 18, color: p.accent),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: AppTypography.bodyMedium(
                    color: p.textPrimary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                if (subtitle != null)
                  Text(subtitle!,
                      style: AppTypography.caption(color: p.textSecondary)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
