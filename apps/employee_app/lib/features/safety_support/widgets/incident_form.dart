import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/trip/trip_widgets.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';
import 'help_support_widgets.dart';
import 'incident_attachments.dart';

/// Shared scaffold for incident / complaint / lost-property forms,
/// wired directly to POST /corporate/me/tickets.
class IncidentFormScreen extends StatefulWidget {
  final String title;
  final String? intro;
  final List<Widget> Function(BuildContext context) topFields;
  final String descriptionLabel;
  final String descriptionHint;
  final String mediaLabel;
  final String submitLabel;
  final String ticketCategory;
  final String? ticketSubject;
  final String ticketPriority;

  const IncidentFormScreen({
    super.key,
    required this.title,
    this.intro,
    required this.topFields,
    required this.descriptionLabel,
    required this.descriptionHint,
    this.mediaLabel = 'Attachments (optional)',
    required this.submitLabel,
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
  final TextEditingController _description = TextEditingController();
  final List<TicketAttachment> _attachments = [];
  bool _submitting = false;
  bool _picking = false;
  String? _attachmentError;
  String? _submitError;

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
    if (_submitting) return;
    if (desc.isEmpty) {
      setState(() => _submitError = 'Please describe what happened.');
      return;
    }
    if (desc.length < 15) {
      setState(
          () => _submitError = 'Description must be at least 15 characters.');
      return;
    }
    if (desc.length > 500) {
      setState(
          () => _submitError = 'Description must be 500 characters or fewer.');
      return;
    }

    setState(() {
      _submitting = true;
      _submitError = null;
    });
    final data = maybeEmployeeData(context);
    try {
      if (data == null) {
        throw StateError('Unable to verify your existing support tickets.');
      }
      final ticket = await data.repository.createTicket(
        category: widget.ticketCategory,
        subject: widget.ticketSubject ?? widget.title,
        description: desc,
        priority: widget.ticketPriority,
        attachments: _attachments
            .map((a) => a.toMultipartFile())
            .toList(growable: false),
      );
      if (!mounted) return;
      context.push(AppRoutes.ticketSubmitted, extra: ticket);
    } catch (e) {
      if (!mounted) return;
      setState(() => _submitError =
          'Unable to submit ticket: ${e.toString().replaceFirst('Exception: ', '')}');
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final canSubmit = !_submitting;

    return Scaffold(
      backgroundColor: p.background,
      appBar: HelpSupportAppBar(title: widget.title),
      body: SafeArea(
        child: SingleChildScrollView(
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.pageHorizontal,
            AppSpacing.md,
            AppSpacing.pageHorizontal,
            AppSpacing.xl,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (widget.intro != null) ...[
                Padding(
                  padding: const EdgeInsets.only(bottom: AppSpacing.md),
                  child: Text(
                    widget.intro!,
                    style: AppTypography.body(color: p.textSecondary),
                  ),
                ),
              ],
              if (_submitError != null) ...[
                _SubmitErrorBanner(
                  message: _submitError!,
                  submitting: _submitting,
                  onRetry: _submit,
                ),
                const SizedBox(height: AppSpacing.md),
              ],
              HelpSupportPanel(
                padding: const EdgeInsets.all(AppSpacing.md),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    ...widget.topFields(context),
                    FormFieldLabel(widget.descriptionLabel),
                    TextField(
                      controller: _description,
                      maxLines: 4,
                      maxLength: 500,
                      textCapitalization: TextCapitalization.sentences,
                      style: AppTypography.small(color: p.textPrimary),
                      cursorColor: AppColors.employeeHeader,
                      decoration: InputDecoration(
                        hintText: widget.descriptionHint,
                        hintStyle: AppTypography.small(color: p.textMuted),
                        helperText: 'Enter 15 to 500 characters.',
                        helperStyle:
                            AppTypography.caption(color: p.textSecondary),
                        filled: true,
                        fillColor: p.surface,
                        contentPadding: const EdgeInsets.all(AppSpacing.md),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: AppRadius.borderLg,
                          borderSide:
                              const BorderSide(color: AppColors.employeeBorder),
                        ),
                        focusedBorder: OutlineInputBorder(
                          borderRadius: AppRadius.borderLg,
                          borderSide: const BorderSide(
                            color: AppColors.employeeHeader,
                            width: 1.3,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    Row(
                      children: [
                        Expanded(child: FormFieldLabel(widget.mediaLabel)),
                        Text(
                          '${_attachments.length}/$kMaxTicketAttachments added',
                          style: AppTypography.caption(color: p.textSecondary),
                        ),
                      ],
                    ),
                    IncidentAttachmentsBar(
                      attachments: _attachments,
                      picking: _picking,
                      error: _attachmentError,
                      onAdd: _pickAttachments,
                      onRemove: _removeAttachment,
                    ),
                    const SizedBox(height: AppSpacing.lg),
                    HelpSupportPrimaryButton(
                      label: widget.submitLabel,
                      onPressed: canSubmit ? _submit : null,
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SubmitErrorBanner extends StatelessWidget {
  final String message;
  final bool submitting;
  final VoidCallback onRetry;

  const _SubmitErrorBanner({
    required this.message,
    required this.submitting,
    required this.onRetry,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: AppColors.errorContainer,
        borderRadius: AppRadius.borderLg,
        border: Border.all(color: AppColors.error.withAlpha(70)),
      ),
      child: Row(
        children: [
          const Icon(Icons.error_rounded, color: AppColors.errorText, size: 18),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Your details are still here. Review the error and try again.',
                  style: AppTypography.caption(color: AppColors.errorText),
                ),
                Text(
                  message,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: AppTypography.micro(color: p.textSecondary),
                ),
              ],
            ),
          ),
          TextButton(
            onPressed: submitting ? null : onRetry,
            child: Text(submitting ? 'Retrying' : 'Retry'),
          ),
        ],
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
        style: AppTypography.caption(
          color: p.textPrimary,
          fontWeight: FontWeight.w500,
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
      style: AppTypography.small(color: p.textPrimary),
      decoration: InputDecoration(
        filled: true,
        fillColor: p.surface,
        isDense: true,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.md,
          vertical: AppSpacing.sm,
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: AppRadius.borderLg,
          borderSide: const BorderSide(color: AppColors.employeeBorder),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: AppRadius.borderLg,
          borderSide: const BorderSide(
            color: AppColors.employeeHeader,
            width: 1.3,
          ),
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
  final IconData? icon;
  final String title;
  final String? subtitle;
  final bool showChevron;

  const FormValueBox({
    super.key,
    required this.icon,
    required this.title,
    this.subtitle,
    this.showChevron = true,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    return Container(
      padding: const EdgeInsets.all(AppSpacing.sm + 2),
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: AppRadius.borderLg,
        border: Border.all(color: AppColors.employeeBorder),
      ),
      child: Row(
        children: [
          if (icon != null) ...[
            Icon(icon, size: 17, color: AppColors.employeeHeader),
            const SizedBox(width: AppSpacing.md),
          ],
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: AppTypography.small(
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
          if (showChevron)
            Icon(Icons.keyboard_arrow_down_rounded,
                color: p.textSecondary, size: 18),
        ],
      ),
    );
  }
}
