import 'package:flutter/material.dart';

import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/shared/services/device_contact_pick.dart';
import 'package:adhocx_employee/shared/services/device_contacts.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

class DeviceContactPickerResult {
  final List<DeviceContactPick> contacts;
  final bool permissionDenied;
  final bool addManually;

  const DeviceContactPickerResult({
    this.contacts = const [],
    this.permissionDenied = false,
    this.addManually = false,
  });
}

/// Opens the full-screen device contact selector.
Future<DeviceContactPickerResult?> showDeviceContactPicker(
  BuildContext context, {
  bool multiSelect = true,
  Set<String> alreadyAddedDigits = const {},
}) {
  if (!kDeviceContactsSupported) return Future.value(null);
  return Navigator.of(context).push<DeviceContactPickerResult>(
    MaterialPageRoute(
      builder: (_) => _DeviceContactPickerScreen(
        multiSelect: multiSelect,
        alreadyAddedDigits: alreadyAddedDigits,
      ),
    ),
  );
}

class _DeviceContactPickerScreen extends StatefulWidget {
  final bool multiSelect;
  final Set<String> alreadyAddedDigits;

  const _DeviceContactPickerScreen({
    required this.multiSelect,
    required this.alreadyAddedDigits,
  });

  @override
  State<_DeviceContactPickerScreen> createState() =>
      _DeviceContactPickerScreenState();
}

class _DeviceContactPickerScreenState
    extends State<_DeviceContactPickerScreen> {
  final _searchController = TextEditingController();
  List<DeviceContactPick> _contacts = const [];
  List<DeviceContactPick> _filtered = const [];
  final Map<String, DeviceContactPick> _selected = {};
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final contacts = await loadDeviceContacts();
      if (!mounted) return;
      setState(() {
        _contacts = contacts;
        _applyFilter(_searchController.text);
        _loading = false;
      });
    } catch (error) {
      if (!mounted) return;
      if (error.toString().contains('contacts_permission_denied')) {
        Navigator.of(context).pop(
          const DeviceContactPickerResult(permissionDenied: true),
        );
        return;
      }
      setState(() {
        _loading = false;
        _error = 'Could not load contacts. Please try again.';
      });
    }
  }

  void _applyFilter(String query) {
    final normalizedQuery = query.trim().toLowerCase();
    setState(() {
      _filtered = normalizedQuery.isEmpty
          ? _contacts
          : _contacts.where((contact) {
              return contact.name.toLowerCase().contains(normalizedQuery) ||
                  contact.availablePhoneOptions.any(
                    (option) =>
                        option.number.toLowerCase().contains(normalizedQuery) ||
                        option.digits.contains(
                          normalizedQuery.replaceAll(RegExp(r'\D'), ''),
                        ),
                  );
            }).toList();
    });
  }

  bool _isAlreadyAdded(DeviceContactPick contact) =>
      contact.availablePhoneOptions.every(
        (option) => widget.alreadyAddedDigits.contains(option.digits),
      );

  bool _isNumberAlreadyAdded(DeviceContactPhone option) =>
      widget.alreadyAddedDigits.contains(option.digits);

  DeviceContactPick _firstAvailableNumber(DeviceContactPick contact) {
    final options = contact.availablePhoneOptions;
    final available = options.where((option) => !_isNumberAlreadyAdded(option));
    final first = available.isEmpty ? options.first : available.first;
    return contact.withPhone(first);
  }

  void _toggle(DeviceContactPick contact) {
    final key = contact.contactKey;
    if (_isAlreadyAdded(contact)) return;
    setState(() {
      if (_selected.containsKey(key)) {
        _selected.remove(key);
      } else {
        if (!widget.multiSelect) _selected.clear();
        _selected[key] = _firstAvailableNumber(contact);
      }
    });
  }

  void _selectPhone(DeviceContactPick contact, DeviceContactPhone phone) {
    if (_isNumberAlreadyAdded(phone)) return;
    setState(() => _selected[contact.contactKey] = contact.withPhone(phone));
  }

  void _finishSelection() {
    final picks = _contacts
        .where((contact) => _selected.containsKey(contact.contactKey))
        .map((contact) => _selected[contact.contactKey]!)
        .toList();
    if (picks.isEmpty) return;
    Navigator.of(context).pop(DeviceContactPickerResult(contacts: picks));
  }

  Widget _searchField(EmployeePalette palette) => TextField(
        controller: _searchController,
        onChanged: _applyFilter,
        decoration: InputDecoration(
          hintText: 'Search by name or phone number',
          prefixIcon: const Icon(Icons.search_rounded, size: 20),
          isDense: true,
          filled: true,
          fillColor: Colors.white,
          contentPadding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.md,
            vertical: AppSpacing.sm + 2,
          ),
          border: OutlineInputBorder(
            borderRadius: AppRadius.borderMd,
            borderSide: BorderSide(color: palette.border),
          ),
          enabledBorder: OutlineInputBorder(
            borderRadius: AppRadius.borderMd,
            borderSide: BorderSide(color: palette.border),
          ),
          focusedBorder: OutlineInputBorder(
            borderRadius: AppRadius.borderMd,
            borderSide: const BorderSide(color: AppColors.employeeHeader),
          ),
        ),
      );

  Widget _contactTile(DeviceContactPick contact, EmployeePalette palette) {
    final selected = _selected[contact.contactKey];
    final alreadyAdded = _isAlreadyAdded(contact);
    final defaultPhone = selected ?? _firstAvailableNumber(contact);
    return Padding(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: AppSpacing.sm,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          InkWell(
            onTap: alreadyAdded ? null : () => _toggle(contact),
            borderRadius: AppRadius.borderSm,
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: AppSpacing.xs),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          contact.name,
                          style: AppTypography.bodyMedium(
                            color: alreadyAdded
                                ? palette.textMuted
                                : palette.textPrimary,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          selected != null && contact.phoneOptions.length > 1
                              ? 'Choose mobile number to use'
                              : '${defaultPhone.phone}  ${defaultPhone.phoneLabel}',
                          style: AppTypography.caption(
                            color: palette.textSecondary,
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (alreadyAdded)
                    _addedBadge()
                  else
                    Icon(
                      selected == null
                          ? Icons.radio_button_unchecked_rounded
                          : Icons.check_circle_rounded,
                      color: selected == null
                          ? palette.border
                          : AppColors.employeeHeader,
                      size: 22,
                    ),
                ],
              ),
            ),
          ),
          if (selected != null && contact.availablePhoneOptions.length > 1)
            Padding(
              padding: const EdgeInsets.only(
                left: AppSpacing.xs,
                top: AppSpacing.xs,
              ),
              child: Column(
                children: [
                  for (final option in contact.availablePhoneOptions)
                    _phoneOption(contact, option, selected, palette),
                ],
              ),
            ),
          if (alreadyAdded)
            Padding(
              padding: const EdgeInsets.only(top: AppSpacing.xs),
              child: Text(
                'This contact is already added.',
                style: AppTypography.caption(color: palette.textMuted),
              ),
            ),
        ],
      ),
    );
  }

  Widget _phoneOption(
    DeviceContactPick contact,
    DeviceContactPhone option,
    DeviceContactPick selected,
    EmployeePalette palette,
  ) {
    final isSelected = selected.digits == option.digits;
    final alreadyAdded = _isNumberAlreadyAdded(option);
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.xs),
      child: InkWell(
        onTap: alreadyAdded ? null : () => _selectPhone(contact, option),
        borderRadius: AppRadius.borderMd,
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.sm,
            vertical: AppSpacing.xs + 2,
          ),
          decoration: BoxDecoration(
            color: isSelected ? AppColors.employeeBackground : Colors.white,
            borderRadius: AppRadius.borderMd,
            border: Border.all(
              color: isSelected
                  ? AppColors.employeeHeader
                  : palette.border.withAlpha(180),
            ),
          ),
          child: Row(
            children: [
              Icon(
                isSelected
                    ? Icons.radio_button_checked_rounded
                    : Icons.radio_button_unchecked_rounded,
                color:
                    isSelected ? AppColors.employeeHeader : palette.textMuted,
                size: 18,
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Text(
                  option.number,
                  style: AppTypography.caption(
                    color:
                        alreadyAdded ? palette.textMuted : palette.textPrimary,
                  ),
                ),
              ),
              Text(
                alreadyAdded ? 'Added' : option.label,
                style: AppTypography.caption(
                  color:
                      alreadyAdded ? palette.textMuted : palette.textSecondary,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _addedBadge() => Container(
        padding: const EdgeInsets.symmetric(
          horizontal: AppSpacing.sm,
          vertical: AppSpacing.xs,
        ),
        decoration: BoxDecoration(
          color: AppColors.employeeTint,
          borderRadius: AppRadius.borderPill,
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(
              Icons.check_rounded,
              size: 13,
              color: AppColors.employeeHeader,
            ),
            const SizedBox(width: AppSpacing.xs),
            Text(
              'Added',
              style: AppTypography.caption(
                color: AppColors.employeeHeader,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
      );

  Widget _buildBody(EmployeePalette palette) {
    if (_loading) {
      return const Center(
        child: CircularProgressIndicator(color: AppColors.employeeHeader),
      );
    }
    if (_error != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.xl),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(
                Icons.contacts_outlined,
                color: AppColors.employeeHeader,
                size: 40,
              ),
              const SizedBox(height: AppSpacing.md),
              Text(
                _error!,
                textAlign: TextAlign.center,
                style: AppTypography.body(color: palette.textSecondary),
              ),
              const SizedBox(height: AppSpacing.md),
              EmployeeSecondaryButton(label: 'Retry', onPressed: _load),
            ],
          ),
        ),
      );
    }
    if (_filtered.isEmpty) {
      return Center(
        child: Text(
          _contacts.isEmpty
              ? 'No contacts with phone numbers found.'
              : 'No contacts match your search.',
          style: AppTypography.body(color: palette.textSecondary),
        ),
      );
    }

    return ListView(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.pageHorizontal,
        AppSpacing.md,
        AppSpacing.pageHorizontal,
        AppSpacing.md,
      ),
      children: [
        FeatureSectionCard(
          padding: EdgeInsets.zero,
          borderColor: AppColors.employeeBorder,
          child: Column(
            children: [
              for (var index = 0; index < _filtered.length; index++) ...[
                if (index > 0)
                  Divider(
                    height: 1,
                    thickness: 1,
                    color: palette.border.withAlpha(160),
                  ),
                _contactTile(_filtered[index], palette),
              ],
            ],
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final palette = EmployeePalette.of(context);
    return Scaffold(
      backgroundColor: AppColors.employeeBackground,
      appBar: const EmployeeBrandedAppBar(title: 'Select contacts'),
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.pageHorizontal,
                AppSpacing.md,
                AppSpacing.pageHorizontal,
                AppSpacing.sm,
              ),
              child: _searchField(palette),
            ),
            if (!_loading && _error == null)
              Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: AppSpacing.pageHorizontal,
                  vertical: AppSpacing.sm,
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        '${_selected.length} selected',
                        style: AppTypography.caption(
                          color: palette.textSecondary,
                        ),
                      ),
                    ),
                    if (_selected.isNotEmpty)
                      TextButton(
                        onPressed: () => setState(_selected.clear),
                        child: Text(
                          'Clear selection',
                          style: AppTypography.caption(
                            color: AppColors.employeeHeader,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            Expanded(child: _buildBody(palette)),
          ],
        ),
      ),
      bottomNavigationBar: !_loading && _error == null
          ? SafeArea(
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
                    TextButton(
                      onPressed: () => Navigator.of(context).pop(
                        const DeviceContactPickerResult(addManually: true),
                      ),
                      child: Text(
                        'Add manually instead',
                        style: AppTypography.caption(
                          color: AppColors.employeeHeader,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                    EmployeePrimaryButton(
                      label: 'Continue (${_selected.length})',
                      onPressed: _selected.isEmpty ? null : _finishSelection,
                    ),
                  ],
                ),
              ),
            )
          : null,
    );
  }
}
