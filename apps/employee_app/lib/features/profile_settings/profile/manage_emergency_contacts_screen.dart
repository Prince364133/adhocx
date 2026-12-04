import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/components.dart';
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

  const EmployeeEmergencyContact({
    required this.id,
    required this.name,
    required this.phone,
  });

  factory EmployeeEmergencyContact.fromJson(Map<String, dynamic> json) {
    final id = json['id']?.toString() ?? '';
    final name = json['name']?.toString() ?? '';
    final phone = json['phone']?.toString() ?? '';
    if (id.isEmpty || name.isEmpty || phone.isEmpty) {
      throw const FormatException('Saved emergency contact is incomplete');
    }
    return EmployeeEmergencyContact(id: id, name: name, phone: phone);
  }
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
  String? _loadError;
  bool _mutating = false;

  EmployeeDataProvider? _data() {
    try {
      return context.read<EmployeeDataProvider>();
    } catch (_) {
      return null;
    }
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
      } catch (_) {
        // Skip malformed rows rather than failing the whole list.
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
      setState(() {
        _contacts = _parseContacts(data.emergencyContacts);
        _isLoading = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loadError = 'Unable to load contacts. Check your connection and retry.';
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

  Future<void> _addContact() async {
    if (kDeviceContactsSupported) {
      await _importFromContacts();
      return;
    }
    await _addContactManually();
  }

  Future<void> _addContactManually() async {
    final data = _data();
    if (data == null || _mutating) return;
    final contact = await context.push<EmployeeEmergencyContact>(
      AppRoutes.emergencyContactForm,
    );
    if (contact == null) return;
    setState(() => _mutating = true);
    try {
      await data.createEmergencyContact(
        name: contact.name,
        phone: contact.phone,
      );
      await _loadContacts();
    } catch (error) {
      _showError('Unable to save contact: $error');
    } finally {
      if (mounted) setState(() => _mutating = false);
    }
  }

  Future<void> _importFromContacts() async {
    final data = _data();
    if (data == null || _mutating) return;

    if (!kDeviceContactsSupported) {
      _showError('Contact picking is only available on the mobile app.');
      return;
    }

    final alreadyAdded = _contacts
        .map((c) => c.phone.replaceAll(RegExp(r'\D'), ''))
        .where((d) => d.isNotEmpty)
        .toSet();

    final picks = await showDeviceContactPicker(
      context,
      alreadyAddedDigits: alreadyAdded,
    );
    if (picks == null || picks.isEmpty || !mounted) return;

    setState(() => _mutating = true);
    var saved = 0;
    var failed = 0;
    try {
      for (final pick in picks) {
        try {
          await data.createEmergencyContact(
            name: pick.name,
            phone: pick.phone,
          );
          saved++;
        } catch (_) {
          failed++;
        }
      }
      await _loadContacts();
      if (!mounted) return;
      if (failed == 0) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('$saved contact${saved == 1 ? '' : 's'} added')),
        );
      } else {
        _showError(
          'Saved $saved contact${saved == 1 ? '' : 's'}; $failed could not be saved.',
        );
      }
    } finally {
      if (mounted) setState(() => _mutating = false);
    }
  }

  Future<void> _editContact(EmployeeEmergencyContact existing) async {
    final data = _data();
    if (data == null || _mutating) return;
    final updated = await context.push<EmployeeEmergencyContact>(
      AppRoutes.emergencyContactForm,
      extra: existing,
    );
    if (updated == null) return;
    setState(() => _mutating = true);
    try {
      await data.updateEmergencyContact(
        existing.id,
        name: updated.name,
        phone: updated.phone,
      );
      await _loadContacts();
    } catch (error) {
      _showError('Unable to update contact: $error');
    } finally {
      if (mounted) setState(() => _mutating = false);
    }
  }

  Future<void> _deleteContact(EmployeeEmergencyContact contact) async {
    final data = _data();
    if (data == null || _mutating) return;
    final shouldDelete = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Delete contact?'),
        content: Text('Remove ${contact.name} from your emergency contacts?'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('Cancel'),
          ),
          TextButton(
            onPressed: () => Navigator.of(context).pop(true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (shouldDelete != true) return;
    setState(() => _mutating = true);
    try {
      await data.deleteEmergencyContact(contact.id);
      await _loadContacts();
    } catch (error) {
      _showError('Unable to delete contact: $error');
    } finally {
      if (mounted) setState(() => _mutating = false);
    }
  }

  Widget _contactCard(
    BuildContext context,
    EmployeeEmergencyContact contact,
  ) {
    final p = EmployeePalette.of(context);
    return AppCard(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: AppSpacing.sm,
      ),
      child: Row(
        children: [
          Container(
            padding: const EdgeInsets.all(AppSpacing.sm),
            decoration: BoxDecoration(
              color: p.accentTint,
              shape: BoxShape.circle,
            ),
            child: Icon(Icons.person_outline_rounded, color: p.accent),
          ),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  contact.name,
                  style: AppTypography.bodyMedium(
                    color: p.textPrimary,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  contact.phone,
                  style: AppTypography.small(color: p.textSecondary),
                ),
              ],
            ),
          ),
          IconButton(
            tooltip: 'Edit ${contact.name}',
            onPressed: _mutating ? null : () => _editContact(contact),
            icon: Icon(Icons.edit_outlined, color: p.accent),
          ),
          IconButton(
            tooltip: 'Delete ${contact.name}',
            onPressed: _mutating ? null : () => _deleteContact(contact),
            icon: const Icon(Icons.delete_outline_rounded,
                color: AppColors.error),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeAppBar(title: 'Manage Contacts'),
      body: SafeArea(
        child: _isLoading
          ? const Padding(
              padding: EdgeInsets.all(AppSpacing.pageHorizontal),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SkeletonText(width: 180, height: 18),
                  SizedBox(height: AppSpacing.xl),
                  SkeletonListItem(),
                  SizedBox(height: AppSpacing.sm),
                  SkeletonListItem(),
                ],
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
                            style: AppTypography.body(color: p.textSecondary),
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
                : ListView(
                    padding: const EdgeInsets.symmetric(
                      horizontal: AppSpacing.pageHorizontal,
                      vertical: AppSpacing.lg,
                    ),
                    children: [
                      Text(
                        'Add and update the people you trust as emergency contacts.',
                        style: AppTypography.small(color: p.textSecondary),
                      ),
                      const SizedBox(height: AppSpacing.lg),
                      if (!kDeviceContactsSupported) ...[
                        Text(
                          'To import phone contacts, open the installed mobile app. You can add a contact manually here.',
                          style: AppTypography.small(color: p.textSecondary),
                        ),
                        const SizedBox(height: AppSpacing.md),
                      ],
                      EmployeePrimaryButton(
                        label: _mutating ? 'Saving…' : 'Add Contact',
                        icon: kDeviceContactsSupported
                            ? Icons.contacts_outlined
                            : Icons.add_rounded,
                        onPressed: _mutating ? null : _addContact,
                      ),
                      if (kDeviceContactsSupported) ...[
                        const SizedBox(height: AppSpacing.sm),
                        EmployeeSecondaryButton(
                          label: 'Add Manually',
                          icon: Icons.edit_outlined,
                          onPressed: _mutating ? null : _addContactManually,
                        ),
                      ],
                      const SizedBox(height: AppSpacing.lg),
                      if (_contacts.isEmpty)
                        AppCard(
                          child: Column(
                            children: [
                              Icon(Icons.contact_phone_outlined,
                                  color: p.textMuted, size: 32),
                              const SizedBox(height: AppSpacing.sm),
                              Text(
                                'No emergency contacts yet',
                                style: AppTypography.bodyMedium(
                                  color: p.textPrimary,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ],
                          ),
                        )
                      else
                        for (final contact in _contacts) ...[
                          _contactCard(context, contact),
                          const SizedBox(height: AppSpacing.sm + 2),
                        ],
                    ],
                  ),
      ),
    );
  }
}

class EmergencyContactFormScreen extends StatefulWidget {
  final EmployeeEmergencyContact? contact;

  const EmergencyContactFormScreen({super.key, this.contact});

  @override
  State<EmergencyContactFormScreen> createState() =>
      _EmergencyContactFormScreenState();
}

class _EmergencyContactFormScreenState
    extends State<EmergencyContactFormScreen> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _nameController;
  late final TextEditingController _phoneController;

  @override
  void initState() {
    super.initState();
    _nameController = TextEditingController(text: widget.contact?.name ?? '');
    _phoneController = TextEditingController(text: widget.contact?.phone ?? '');
  }

  @override
  void dispose() {
    _nameController.dispose();
    _phoneController.dispose();
    super.dispose();
  }

  String? _validateName(String? value) {
    if (value == null || value.trim().isEmpty) return 'Enter a name';
    return null;
  }

  String? _validatePhone(String? value) {
    final phone = value?.trim() ?? '';
    final digits = phone.replaceAll(RegExp(r'\D'), '');
    if (!RegExp(r'^\+?[0-9\s()-]+$').hasMatch(phone) ||
        digits.length < 7 ||
        digits.length > 15) {
      return 'Enter a valid phone number';
    }
    return null;
  }

  void _save() {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    context.pop(
      EmployeeEmergencyContact(
        id: widget.contact?.id ??
            'contact_${DateTime.now().microsecondsSinceEpoch}',
        name: _nameController.text.trim(),
        phone: _phoneController.text.trim(),
      ),
    );
  }

  Future<void> _pickFromContacts() async {
    if (!kDeviceContactsSupported) return;
    final picks = await showDeviceContactPicker(context, multiSelect: false);
    if (picks == null || picks.isEmpty || !mounted) return;
    final pick = picks.first;
    setState(() {
      if (pick.name.isNotEmpty) _nameController.text = pick.name;
      _phoneController.text = pick.phone;
    });
  }

  Widget _field({
    required EmployeePalette palette,
    required String label,
    required TextEditingController controller,
    required String? Function(String?) validator,
    TextInputType? keyboardType,
    TextInputAction? textInputAction,
    void Function(String)? onFieldSubmitted,
  }) {
    OutlineInputBorder border(Color color, [double width = 1.2]) =>
        OutlineInputBorder(
          borderRadius: AppRadius.borderMd,
          borderSide: BorderSide(color: color, width: width),
        );

    return TextFormField(
      controller: controller,
      validator: validator,
      keyboardType: keyboardType,
      textInputAction: textInputAction,
      onFieldSubmitted: onFieldSubmitted,
      textCapitalization:
          label == 'Name' ? TextCapitalization.words : TextCapitalization.none,
      cursorColor: palette.accent,
      style: AppTypography.body(color: palette.textPrimary),
      decoration: InputDecoration(
        labelText: label,
        filled: true,
        fillColor: palette.surface,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.lg,
          vertical: AppSpacing.md,
        ),
        enabledBorder: border(palette.border),
        border: border(palette.border),
        focusedBorder: border(palette.accent, 1.8),
        errorBorder: border(AppColors.error),
        focusedErrorBorder: border(AppColors.error, 1.8),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final isEditing = widget.contact != null;

    return Scaffold(
      backgroundColor: p.background,
      appBar: EmployeeAppBar(
        title: isEditing ? 'Edit Contact' : 'Add Contact',
      ),
      body: SafeArea(
        child: Form(
          key: _formKey,
          child: ListView(
            padding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.pageHorizontal,
              vertical: AppSpacing.xl,
            ),
            children: [
              if (kDeviceContactsSupported) ...[
                EmployeeSecondaryButton(
                  label: 'Choose from Contacts',
                  icon: Icons.contacts_outlined,
                  onPressed: _pickFromContacts,
                ),
                const SizedBox(height: AppSpacing.lg),
              ],
              _field(
                palette: p,
                label: 'Name',
                controller: _nameController,
                validator: _validateName,
                textInputAction: TextInputAction.next,
                onFieldSubmitted: (_) => FocusScope.of(context).nextFocus(),
              ),
              const SizedBox(height: AppSpacing.lg),
              _field(
                palette: p,
                label: 'Phone Number',
                controller: _phoneController,
                validator: _validatePhone,
                keyboardType: TextInputType.phone,
                textInputAction: TextInputAction.done,
                onFieldSubmitted: (_) => _save(),
              ),
              const SizedBox(height: AppSpacing.xxl),
              EmployeePrimaryButton(
                label: isEditing ? 'Save Changes' : 'Add Contact',
                onPressed: _save,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
