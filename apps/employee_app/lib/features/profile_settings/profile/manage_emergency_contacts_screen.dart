import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/shared/services/device_contact_pick.dart';
import 'package:adhocx_employee/shared/services/device_contacts.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';
import 'device_contact_picker.dart';

class EmployeeEmergencyContact {
  final String id;
  final String name;
  final String phone;
  final String relationship;

  const EmployeeEmergencyContact({
    required this.id,
    required this.name,
    required this.phone,
    this.relationship = '',
  });

  factory EmployeeEmergencyContact.fromJson(Map<String, dynamic> json) {
    final id = json['id']?.toString() ?? '';
    final name = json['name']?.toString() ?? '';
    final phone = json['phone']?.toString() ?? '';
    if (id.isEmpty || name.isEmpty || phone.isEmpty) {
      throw const FormatException('Saved emergency contact is incomplete');
    }
    return EmployeeEmergencyContact(
      id: id,
      name: name,
      phone: phone,
      relationship: json['relationship']?.toString() ?? '',
    );
  }
}

class EmergencyContactFormArgs {
  final EmployeeEmergencyContact? contact;
  final List<DeviceContactPick> importedContacts;
  final int importedIndex;

  const EmergencyContactFormArgs({
    this.contact,
    this.importedContacts = const [],
    this.importedIndex = 0,
  });
}

class EmergencyContactFormResult {
  final EmployeeEmergencyContact? contact;
  final bool removeContact;

  const EmergencyContactFormResult.saved(this.contact) : removeContact = false;
  const EmergencyContactFormResult.remove()
      : contact = null,
        removeContact = true;
}

class ManageEmergencyContactsScreen extends StatefulWidget {
  const ManageEmergencyContactsScreen({super.key});

  @override
  State<ManageEmergencyContactsScreen> createState() =>
      _ManageEmergencyContactsScreenState();
}

class _ManageEmergencyContactsScreenState
    extends State<ManageEmergencyContactsScreen> {
  List<EmployeeEmergencyContact> _contacts = const [];
  bool _isLoading = true;
  bool _mutating = false;
  bool _permissionDenied = false;
  String? _loadError;
  String? _successMessage;

  EmployeeDataProvider? _data() {
    try {
      return context.read<EmployeeDataProvider>();
    } catch (_) {
      return null;
    }
  }

  Future<EmergencyContactFormResult?> _showContactForm(
    EmergencyContactFormArgs args,
  ) {
    return showModalBottomSheet<EmergencyContactFormResult>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: Colors.transparent,
      builder: (_) => EmergencyContactFormScreen(
        args: args,
        asBottomSheet: true,
      ),
    );
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadContacts());
  }

  List<EmployeeEmergencyContact> _parseContacts(
    List<Map<String, dynamic>> raw,
  ) {
    final contacts = <EmployeeEmergencyContact>[];
    for (final item in raw) {
      try {
        contacts.add(EmployeeEmergencyContact.fromJson(item));
      } on FormatException catch (error) {
        debugPrint(
            '[EmergencyContacts] Skipping invalid saved contact: $error');
      }
    }
    return contacts;
  }

  Future<void> _loadContacts({bool force = true}) async {
    final data = _data();
    if (data == null) {
      setState(() {
        _loadError = 'Emergency contacts are unavailable right now.';
        _isLoading = false;
      });
      return;
    }
    setState(() {
      _isLoading = true;
      _loadError = null;
    });
    try {
      await data.loadEmergencyContacts(force: force);
      if (!mounted) return;
      final providerError = data.emergencyContactsError;
      setState(() {
        _contacts = _parseContacts(data.emergencyContacts);
        _loadError = providerError;
        _isLoading = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loadError =
            'Unable to load contacts. Check your connection and retry.';
        _isLoading = false;
      });
    }
  }

  void _showError(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message)),
    );
  }

  Future<void> _addFromPhoneContacts() async {
    if (!kDeviceContactsSupported) {
      await _addContactManually();
      return;
    }
    final continueToPicker = await context.push<bool>(
      AppRoutes.emergencyContactAccess,
    );
    if (!mounted) return;
    if (continueToPicker == false) {
      await _addContactManually();
    } else if (continueToPicker == true) {
      await _importFromContacts();
    }
  }

  Future<void> _addContactManually() async {
    final data = _data();
    if (data == null || _mutating) return;
    final result = await _showContactForm(const EmergencyContactFormArgs());
    final contact = result?.contact;
    if (contact == null || !mounted) return;
    setState(() => _mutating = true);
    try {
      await data.createEmergencyContact(
        name: contact.name,
        phone: contact.phone,
        relationship:
            contact.relationship.isEmpty ? null : contact.relationship,
      );
      await _loadContacts();
      if (mounted) setState(() => _successMessage = 'Emergency contact added');
    } catch (error) {
      _showError('Unable to save contact: $error');
    } finally {
      if (mounted) setState(() => _mutating = false);
    }
  }

  Future<void> _importFromContacts() async {
    final data = _data();
    if (data == null || _mutating) return;
    final alreadyAdded = _contacts
        .map((contact) => contact.phone.replaceAll(RegExp(r'\D'), ''))
        .where((digits) => digits.isNotEmpty)
        .toSet();
    final result = await showDeviceContactPicker(
      context,
      alreadyAddedDigits: alreadyAdded,
    );
    if (result == null || !mounted) return;
    if (result.permissionDenied) {
      setState(() {
        _permissionDenied = true;
        _successMessage = null;
      });
      return;
    }
    if (result.addManually) {
      await _addContactManually();
      return;
    }
    if (result.contacts.isEmpty) return;

    setState(() {
      _mutating = true;
      _permissionDenied = false;
    });
    var saved = 0;
    var failed = 0;
    try {
      for (var index = 0; index < result.contacts.length; index++) {
        final formResult = await _showContactForm(
          EmergencyContactFormArgs(
            importedContacts: result.contacts,
            importedIndex: index,
          ),
        );
        if (formResult?.contact == null || !mounted) break;
        final contact = formResult!.contact!;
        try {
          await data.createEmergencyContact(
            name: contact.name,
            phone: contact.phone,
            relationship:
                contact.relationship.isEmpty ? null : contact.relationship,
          );
          if (!mounted) return;
          saved++;
        } catch (error) {
          failed++;
          debugPrint(
              '[EmergencyContacts] Could not save imported contact: $error');
        }
      }
      if (!mounted) return;
      await _loadContacts();
      if (!mounted) return;
      if (saved > 0) {
        setState(() {
          _successMessage = saved == 1
              ? 'Emergency contact added'
              : '$saved emergency contacts added';
        });
      }
      if (failed > 0) {
        _showError(
          'Saved $saved contact${saved == 1 ? '' : 's'}; '
          '$failed could not be saved.',
        );
      }
    } finally {
      if (mounted) setState(() => _mutating = false);
    }
  }

  Future<void> _editContact(EmployeeEmergencyContact existing) async {
    final data = _data();
    if (data == null || _mutating) return;
    final result =
        await _showContactForm(EmergencyContactFormArgs(contact: existing));
    if (result == null || !mounted) return;
    setState(() => _mutating = true);
    try {
      if (result.removeContact) {
        await data.deleteEmergencyContact(existing.id);
        await _loadContacts();
      } else if (result.contact != null) {
        final updated = result.contact!;
        await data.updateEmergencyContact(
          existing.id,
          name: updated.name,
          phone: updated.phone,
          relationship: updated.relationship,
        );
        await _loadContacts();
        if (mounted) {
          setState(() => _successMessage = 'Emergency contact updated');
        }
      }
    } catch (error) {
      _showError('Unable to update contact: $error');
    } finally {
      if (mounted) setState(() => _mutating = false);
    }
  }

  Widget _emptyStateCard({required bool permissionDenied}) {
    final palette = EmployeePalette.of(context);
    final iconColor = permissionDenied ? AppColors.warningText : palette.accent;
    final iconBackground = permissionDenied
        ? palette.statusWarningContainer
        : palette.brandContainer;
    return FeatureSectionCard(
      padding: const EdgeInsets.all(AppSpacing.xl),
      borderRadius: AppRadius.borderLg,
      borderColor: palette.border,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (permissionDenied)
            Container(
              width: 56,
              height: 56,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: iconBackground,
              ),
              child: Icon(
                Icons.do_not_disturb_on_rounded,
                color: iconColor,
                size: 25,
              ),
            )
          else
            Image.asset(
              'assets/images/emergency_contacts_3d.png',
              width: 92,
              height: 68,
              fit: BoxFit.contain,
              semanticLabel: 'Emergency contacts illustration',
            ),
          const SizedBox(height: AppSpacing.md),
          Text(
            permissionDenied
                ? 'Phone contacts could not be accessed'
                : 'Add someone you trust',
            textAlign: TextAlign.center,
            style: AppTypography.bodyMedium(
              color: palette.textPrimary,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          Text(
            permissionDenied
                ? 'Allow contact access in your device settings to choose from your phone, or add a contact manually.'
                : 'When you activate SOS, these contacts receive an SMS with your tracking link and available trip details.',
            textAlign: TextAlign.center,
            style: AppTypography.small(
              color: palette.textSecondary,
            ),
          ),
          const SizedBox(height: AppSpacing.lg),
          if (permissionDenied) ...[
            const EmployeePrimaryButton(
              label: 'Open settings',
              icon: Icons.settings_rounded,
              onPressed: openDeviceContactsSettings,
            ),
            const SizedBox(height: AppSpacing.sm),
          ] else if (kDeviceContactsSupported) ...[
            EmployeePrimaryButton(
              label: 'Add from phone contacts',
              icon: Icons.contact_page_rounded,
              onPressed: _mutating ? null : _addFromPhoneContacts,
            ),
            const SizedBox(height: AppSpacing.sm),
          ],
          EmployeeSecondaryButton(
            label: 'Add manually',
            onPressed: _mutating ? null : _addContactManually,
          ),
        ],
      ),
    );
  }

  Widget _emptyBody() => LayoutBuilder(
        builder: (context, constraints) => SingleChildScrollView(
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.pageHorizontal,
            vertical: AppSpacing.lg,
          ),
          child: ConstrainedBox(
            constraints: BoxConstraints(minHeight: constraints.maxHeight),
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 440),
                child: _emptyStateCard(permissionDenied: _permissionDenied),
              ),
            ),
          ),
        ),
      );

  Widget _successBanner() {
    final message = _successMessage;
    if (message == null) return const SizedBox.shrink();
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: AppSpacing.sm + 2,
      ),
      decoration: BoxDecoration(
        color: AppColors.successContainer,
        borderRadius: AppRadius.borderMd,
      ),
      child: Row(
        children: [
          const Icon(
            Icons.check_circle_rounded,
            size: 18,
            color: AppColors.successText,
          ),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Text(
              message,
              style: AppTypography.caption(
                color: AppColors.employeeApprovedText,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          IconButton(
            visualDensity: VisualDensity.compact,
            tooltip: 'Dismiss',
            onPressed: () => setState(() => _successMessage = null),
            icon: const Icon(
              Icons.close_rounded,
              size: 18,
              color: AppColors.employeeApprovedText,
            ),
          ),
        ],
      ),
    );
  }

  Widget _contactListBody() {
    final palette = EmployeePalette.of(context);
    return Column(
      children: [
        Expanded(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(
              AppSpacing.pageHorizontal,
              AppSpacing.md,
              AppSpacing.pageHorizontal,
              AppSpacing.md,
            ),
            children: [
              if (_successMessage != null) ...[
                _successBanner(),
                const SizedBox(height: AppSpacing.md),
              ],
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(
                    Icons.shield_rounded,
                    color: palette.accent,
                    size: 17,
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Expanded(
                    child: Text(
                      'When you activate SOS, these contacts receive an SMS with your name, activation time, live tracking link, cab number, and driver details.',
                      style: AppTypography.caption(
                        color: palette.textSecondary,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.md),
              FeatureSectionCard(
                padding: EdgeInsets.zero,
                borderColor: palette.border,
                child: Column(
                  children: [
                    for (var index = 0; index < _contacts.length; index++) ...[
                      if (index > 0)
                        Divider(
                          height: 1,
                          thickness: 1,
                          color: palette.border.withAlpha(160),
                        ),
                      Padding(
                        padding: const EdgeInsets.fromLTRB(
                          AppSpacing.md,
                          AppSpacing.sm + 2,
                          AppSpacing.sm,
                          AppSpacing.sm + 2,
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    _contacts[index].name,
                                    style: AppTypography.bodyMedium(
                                      color: palette.textPrimary,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  if (_contacts[index]
                                      .relationship
                                      .isNotEmpty) ...[
                                    const SizedBox(height: 1),
                                    Text(
                                      _contacts[index].relationship,
                                      style: AppTypography.caption(
                                        color: palette.textSecondary,
                                      ),
                                    ),
                                  ],
                                  const SizedBox(height: AppSpacing.xs),
                                  Text(
                                    _contacts[index].phone,
                                    style: AppTypography.small(
                                      color: palette.textPrimary,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            IconButton(
                              tooltip: 'Edit ${_contacts[index].name}',
                              onPressed: _mutating
                                  ? null
                                  : () => _editContact(_contacts[index]),
                              icon: Icon(
                                Icons.edit_rounded,
                                color: palette.accent,
                                size: 19,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(
              AppSpacing.pageHorizontal,
              AppSpacing.sm,
              AppSpacing.pageHorizontal,
              AppSpacing.md,
            ),
            child: EmployeePrimaryButton(
              label: _mutating ? 'Saving…' : 'Add contact',
              icon: Icons.person_add_alt_1_rounded,
              onPressed: _mutating ? null : _addFromPhoneContacts,
            ),
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final palette = EmployeePalette.of(context);
    return Scaffold(
      backgroundColor: palette.background,
      appBar: const EmployeeBrandedAppBar(title: 'Emergency contacts'),
      body: SafeArea(
        child: _isLoading
            ? Center(
                child: CircularProgressIndicator(
                  color: palette.accent,
                ),
              )
            : _loadError != null
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(AppSpacing.xl),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            _loadError!,
                            textAlign: TextAlign.center,
                            style: AppTypography.body(
                              color: palette.textSecondary,
                            ),
                          ),
                          const SizedBox(height: AppSpacing.md),
                          EmployeeSecondaryButton(
                            label: 'Retry',
                            onPressed: () => _loadContacts(),
                          ),
                        ],
                      ),
                    ),
                  )
                : _contacts.isEmpty
                    ? _emptyBody()
                    : _contactListBody(),
      ),
    );
  }
}

class EmergencyContactAccessScreen extends StatelessWidget {
  const EmergencyContactAccessScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final palette = EmployeePalette.of(context);
    return Scaffold(
      backgroundColor: palette.background,
      appBar: const EmployeeBrandedAppBar(title: 'Emergency contacts'),
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) => SingleChildScrollView(
            padding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.pageHorizontal,
              vertical: AppSpacing.lg,
            ),
            child: ConstrainedBox(
              constraints: BoxConstraints(minHeight: constraints.maxHeight),
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 440),
                  child: FeatureSectionCard(
                    padding: const EdgeInsets.all(AppSpacing.xl),
                    borderRadius: AppRadius.borderLg,
                    borderColor: palette.border,
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Container(
                          width: 56,
                          height: 56,
                          decoration: BoxDecoration(
                            color: palette.brandContainer,
                            shape: BoxShape.circle,
                          ),
                          child: Icon(
                            Icons.contact_page_rounded,
                            color: palette.accent,
                            size: 24,
                          ),
                        ),
                        const SizedBox(height: AppSpacing.md),
                        Text(
                          'Access phone contacts',
                          textAlign: TextAlign.center,
                          style: AppTypography.bodyMedium(
                            color: palette.textPrimary,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        Text(
                          'Select trusted people from your phone to receive SOS alerts.',
                          textAlign: TextAlign.center,
                          style: AppTypography.small(
                            color: palette.textSecondary,
                          ),
                        ),
                        const SizedBox(height: AppSpacing.lg),
                        EmployeePrimaryButton(
                          label: 'Continue',
                          onPressed: () => context.pop(true),
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        EmployeeSecondaryButton(
                          label: 'Add manually',
                          onPressed: () => context.pop(false),
                        ),
                      ],
                    ),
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

class EmergencyContactFormScreen extends StatefulWidget {
  final EmergencyContactFormArgs args;
  final bool asBottomSheet;

  const EmergencyContactFormScreen({
    super.key,
    this.args = const EmergencyContactFormArgs(),
    this.asBottomSheet = false,
  });

  @override
  State<EmergencyContactFormScreen> createState() =>
      _EmergencyContactFormScreenState();
}

class _EmergencyContactFormScreenState
    extends State<EmergencyContactFormScreen> {
  static const _countryCodes = ['+91', '+1', '+44', '+61', '+971'];
  static const _relationships = ['Parent', 'Partner', 'Friend', 'Other'];

  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _nameController;
  late final TextEditingController _phoneController;
  String _countryCode = '+91';
  String _relationship = '';

  EmployeeEmergencyContact? get _existingContact => widget.args.contact;

  DeviceContactPick? get _importedContact {
    final index = widget.args.importedIndex;
    if (index < 0 || index >= widget.args.importedContacts.length) return null;
    return widget.args.importedContacts[index];
  }

  bool get _isEditing => _existingContact != null;
  bool get _isImported => widget.args.importedContacts.isNotEmpty;

  @override
  void initState() {
    super.initState();
    final initialName = _existingContact?.name ?? _importedContact?.name ?? '';
    final initialPhone =
        _existingContact?.phone ?? _importedContact?.phone ?? '';
    final parsed = _splitPhone(initialPhone);
    _countryCode = parsed.$1;
    _nameController = TextEditingController(text: initialName);
    _phoneController = TextEditingController(text: parsed.$2);
    _relationship = _existingContact?.relationship ?? '';
  }

  @override
  void dispose() {
    _nameController.dispose();
    _phoneController.dispose();
    super.dispose();
  }

  (String, String) _splitPhone(String phone) {
    final normalized = phone.trim();
    for (final code in _countryCodes) {
      if (normalized.startsWith(code)) {
        return (
          code,
          normalized
              .substring(code.length)
              .trim()
              .replaceFirst(RegExp(r'^[-()]'), ''),
        );
      }
    }
    if (normalized.startsWith('+')) {
      final match = RegExp(r'^(\+\d{1,3})\s*(.*)$').firstMatch(normalized);
      if (match != null) return (match.group(1)!, match.group(2)!.trim());
    }
    return ('+91', normalized);
  }

  String? _validateName(String? value) {
    final name = value?.trim() ?? '';
    if (name.isEmpty) return 'Enter a contact name';
    if (name.length > 128) return 'Use 128 characters or fewer';
    return null;
  }

  String? _validatePhone(String? value) {
    final phone = value?.trim() ?? '';
    final digits = '$_countryCode$phone'.replaceAll(RegExp(r'\D'), '');
    if (!RegExp(r'^[0-9\s()-]+$').hasMatch(phone) ||
        digits.length < 7 ||
        digits.length > 15) {
      return 'Enter a valid mobile number';
    }
    return null;
  }

  void _save() {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    final relationship = _relationship;
    Navigator.of(context).pop(
      EmergencyContactFormResult.saved(
        EmployeeEmergencyContact(
          id: _existingContact?.id ??
              'contact_${DateTime.now().microsecondsSinceEpoch}',
          name: _nameController.text.trim(),
          phone: '$_countryCode ${_phoneController.text.trim()}',
          relationship: relationship,
        ),
      ),
    );
  }

  Future<void> _remove() async {
    final contact = _existingContact;
    if (contact == null) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Remove contact?'),
        content: Text('Remove ${contact.name} from your emergency contacts?'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('Cancel'),
          ),
          TextButton(
            onPressed: () => Navigator.of(context).pop(true),
            child: const Text('Remove'),
          ),
        ],
      ),
    );
    if (confirmed == true && mounted) {
      Navigator.of(context).pop(const EmergencyContactFormResult.remove());
    }
  }

  Widget _fieldLabel(String text) {
    final palette = EmployeePalette.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.xs),
      child: RichText(
        text: TextSpan(
          style: AppTypography.caption(
            color: palette.textPrimary,
            fontWeight: FontWeight.w500,
          ),
          children: [
            TextSpan(text: text),
            const TextSpan(
              text: ' *',
              style: TextStyle(color: AppColors.error),
            ),
          ],
        ),
      ),
    );
  }

  InputDecoration _inputDecoration({String? hintText}) {
    final palette = EmployeePalette.of(context);
    return InputDecoration(
      hintText: hintText,
      filled: true,
      fillColor: EmployeePalette.of(context).surface,
      isDense: true,
      contentPadding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: AppSpacing.md,
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: AppRadius.borderMd,
        borderSide: BorderSide(color: palette.border),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: AppRadius.borderMd,
        borderSide: BorderSide(
          color: palette.accent,
          width: 1.5,
        ),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: AppRadius.borderMd,
        borderSide: const BorderSide(color: AppColors.error),
      ),
      focusedErrorBorder: OutlineInputBorder(
        borderRadius: AppRadius.borderMd,
        borderSide: const BorderSide(color: AppColors.error, width: 1.5),
      ),
    );
  }

  Widget _nameField() => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _fieldLabel('Contact name'),
          TextFormField(
            controller: _nameController,
            validator: _validateName,
            maxLength: 128,
            maxLengthEnforcement: MaxLengthEnforcement.enforced,
            textCapitalization: TextCapitalization.words,
            textInputAction: TextInputAction.next,
            decoration: _inputDecoration(hintText: 'Enter contact name')
                .copyWith(counterText: ''),
          ),
        ],
      );

  Widget _phoneField() {
    final palette = EmployeePalette.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _fieldLabel('Mobile number'),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              height: 48,
              padding: const EdgeInsets.symmetric(horizontal: AppSpacing.sm),
              decoration: BoxDecoration(
                color: palette.surface,
                borderRadius: AppRadius.borderMd,
                border: Border.all(color: palette.border),
              ),
              child: DropdownButtonHideUnderline(
                child: DropdownButton<String>(
                  value: _countryCode,
                  borderRadius: AppRadius.borderMd,
                  icon: const Icon(Icons.keyboard_arrow_down_rounded),
                  items: [
                    for (final code in _countryCodes)
                      DropdownMenuItem(value: code, child: Text(code)),
                  ],
                  onChanged: (value) {
                    if (value != null) setState(() => _countryCode = value);
                  },
                ),
              ),
            ),
            const SizedBox(width: AppSpacing.sm),
            Expanded(
              child: TextFormField(
                controller: _phoneController,
                validator: _validatePhone,
                keyboardType: TextInputType.phone,
                textInputAction: TextInputAction.done,
                inputFormatters: [
                  FilteringTextInputFormatter.allow(RegExp(r'[0-9 ()-]')),
                ],
                decoration: _inputDecoration(hintText: 'Mobile number'),
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _relationshipChip(String value) {
    final palette = EmployeePalette.of(context);
    final selected = _relationship == value;
    return InkWell(
      borderRadius: AppRadius.borderPill,
      onTap: () => setState(() {
        _relationship = selected ? '' : value;
      }),
      child: Container(
        padding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.md,
          vertical: AppSpacing.sm,
        ),
        decoration: BoxDecoration(
          color: selected ? palette.accent : palette.surface,
          borderRadius: AppRadius.borderPill,
          border: Border.all(
            color: selected ? palette.accent : palette.border,
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (selected) ...[
              Icon(Icons.check_rounded, color: palette.surface, size: 15),
              const SizedBox(width: AppSpacing.xs),
            ],
            Text(
              value,
              style: AppTypography.caption(
                color: selected ? palette.surface : palette.textPrimary,
                fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _importReviewHeader() {
    final palette = EmployeePalette.of(context);
    final contacts = widget.args.importedContacts;
    if (contacts.isEmpty) return const SizedBox.shrink();
    final index = widget.args.importedIndex;
    return FeatureSectionCard(
      padding: const EdgeInsets.all(AppSpacing.sm + 2),
      borderColor: palette.border,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  'Reviewing ${index + 1} of ${contacts.length} selected contacts',
                  style: AppTypography.caption(
                    color: palette.textSecondary,
                  ),
                ),
              ),
              Text(
                'Imported',
                style: AppTypography.caption(
                  color: palette.accent,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          Wrap(
            spacing: AppSpacing.sm,
            runSpacing: AppSpacing.xs,
            children: [
              for (var i = 0; i < contacts.length; i++)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.sm,
                    vertical: AppSpacing.sm,
                  ),
                  decoration: BoxDecoration(
                    color: i == index
                        ? palette.brandContainer
                        : palette.neutralSubtle,
                    borderRadius: AppRadius.borderMd,
                  ),
                  child: Text(
                    contacts[i].name,
                    style: AppTypography.caption(
                      color: palette.accent,
                      fontWeight:
                          i == index ? FontWeight.w600 : FontWeight.w400,
                    ),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _formFields(BuildContext context, {bool shrinkWrap = false}) {
    final palette = EmployeePalette.of(context);
    return Form(
      key: _formKey,
      child: ListView(
        shrinkWrap: shrinkWrap,
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        padding: const EdgeInsets.fromLTRB(
          AppSpacing.pageHorizontal,
          AppSpacing.sm,
          AppSpacing.pageHorizontal,
          AppSpacing.lg,
        ),
        children: [
          if (_isImported) ...[
            _importReviewHeader(),
            const SizedBox(height: AppSpacing.md),
          ],
          FeatureSectionCard(
            padding: const EdgeInsets.all(AppSpacing.md),
            borderColor: palette.border,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _nameField(),
                const SizedBox(height: AppSpacing.md),
                _phoneField(),
                const SizedBox(height: AppSpacing.md),
                Text(
                  'Relationship (optional)',
                  style: AppTypography.caption(
                    color: palette.textPrimary,
                    fontWeight: FontWeight.w500,
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                Wrap(
                  spacing: AppSpacing.xs,
                  runSpacing: AppSpacing.xs,
                  children: [
                    for (final relationship in _relationships)
                      _relationshipChip(relationship),
                  ],
                ),
                if (_isImported) ...[
                  const SizedBox(height: AppSpacing.md),
                  Divider(color: palette.border.withAlpha(180), height: 1),
                  const SizedBox(height: AppSpacing.sm),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Icon(
                        Icons.sms_rounded,
                        color: palette.accent,
                        size: 15,
                      ),
                      const SizedBox(width: AppSpacing.sm),
                      Expanded(
                        child: Text(
                          'This person will receive SMS alerts when you activate SOS.',
                          style: AppTypography.caption(
                            color: palette.textSecondary,
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _formActions() {
    final isEditing = _isEditing;
    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(
          AppSpacing.pageHorizontal,
          AppSpacing.sm,
          AppSpacing.pageHorizontal,
          AppSpacing.md,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            EmployeePrimaryButton(
              label: isEditing ? 'Save changes' : 'Save contact',
              onPressed: _save,
            ),
            if (isEditing) ...[
              const SizedBox(height: AppSpacing.sm),
              SizedBox(
                width: double.infinity,
                height: 46,
                child: OutlinedButton(
                  onPressed: _remove,
                  style: OutlinedButton.styleFrom(
                    foregroundColor: AppColors.error,
                    side: const BorderSide(color: AppColors.error),
                    shape: RoundedRectangleBorder(
                      borderRadius: AppRadius.borderMd,
                    ),
                  ),
                  child: Text(
                    'Remove contact',
                    style: AppTypography.button(color: AppColors.error),
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildBottomSheet(BuildContext context) {
    final palette = EmployeePalette.of(context);
    final title = _isEditing
        ? 'Edit emergency contact'
        : _isImported
            ? 'Review emergency contact'
            : 'Add emergency contact';
    final bottomInset = MediaQuery.viewInsetsOf(context).bottom;

    return AnimatedPadding(
      duration: const Duration(milliseconds: 180),
      curve: Curves.easeOut,
      padding: EdgeInsets.only(bottom: bottomInset),
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxHeight: MediaQuery.sizeOf(context).height * 0.85,
        ),
        child: Material(
          color: palette.surface,
          clipBehavior: Clip.antiAlias,
          shape: const RoundedRectangleBorder(
            borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const SizedBox(height: AppSpacing.md),
              Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: palette.border,
                  borderRadius: BorderRadius.circular(99),
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(
                  AppSpacing.pageHorizontal,
                  AppSpacing.sm,
                  AppSpacing.sm,
                  AppSpacing.xs,
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        title,
                        style: AppTypography.h4(
                          color: palette.textPrimary,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                    IconButton(
                      tooltip: 'Close',
                      onPressed: () => Navigator.of(context).pop(),
                      icon: const Icon(Icons.close_rounded),
                    ),
                  ],
                ),
              ),
              Flexible(child: _formFields(context, shrinkWrap: true)),
              _formActions(),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final palette = EmployeePalette.of(context);
    if (widget.asBottomSheet) return _buildBottomSheet(context);

    final isEditing = _isEditing;
    return Scaffold(
      backgroundColor: palette.background,
      appBar: EmployeeBrandedAppBar(
        title: isEditing ? 'Edit emergency contact' : 'Add emergency contact',
      ),
      body: SafeArea(child: _formFields(context)),
      bottomNavigationBar: _formActions(),
    );
  }
}
