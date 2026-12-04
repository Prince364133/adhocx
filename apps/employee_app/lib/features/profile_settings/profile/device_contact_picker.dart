import 'package:flutter/material.dart';

import 'package:adhocx_employee/shared/services/device_contact_pick.dart';
import 'package:adhocx_employee/shared/services/device_contacts.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

/// Shows a searchable multi-select sheet over the device's contact list.
/// Returns the chosen contacts, or null when dismissed.
/// Only contacts with a phone number are listed; nothing is persisted here —
/// the caller decides which picks to save as emergency contacts.
Future<List<DeviceContactPick>?> showDeviceContactPicker(
  BuildContext context, {
  bool multiSelect = true,
  Set<String> alreadyAddedDigits = const {},
}) {
  if (!kDeviceContactsSupported) return Future.value(null);
  return showModalBottomSheet<List<DeviceContactPick>>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.transparent,
    builder: (ctx) => _DeviceContactPickerSheet(
      multiSelect: multiSelect,
      alreadyAddedDigits: alreadyAddedDigits,
    ),
  );
}

class _DeviceContactPickerSheet extends StatefulWidget {
  final bool multiSelect;
  final Set<String> alreadyAddedDigits;

  const _DeviceContactPickerSheet({
    required this.multiSelect,
    required this.alreadyAddedDigits,
  });

  @override
  State<_DeviceContactPickerSheet> createState() =>
      _DeviceContactPickerSheetState();
}

class _DeviceContactPickerSheetState extends State<_DeviceContactPickerSheet> {
  final _searchController = TextEditingController();
  List<DeviceContactPick> _contacts = const [];
  List<DeviceContactPick> _filtered = const [];
  final Set<String> _selected = {};
  bool _loading = true;
  String? _error;
  bool _permissionDenied = false;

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
      _permissionDenied = false;
    });
    try {
      final contacts = await loadDeviceContacts();
      if (!mounted) return;
      setState(() {
        _contacts = contacts;
        _applyFilter(_searchController.text);
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _permissionDenied = e.toString().contains('contacts_permission_denied');
        _error = _permissionDenied
            ? 'Contacts permission is needed to pick emergency contacts.'
            : 'Could not load contacts. Please try again.';
      });
    }
  }

  void _applyFilter(String query) {
    final q = query.trim().toLowerCase();
    setState(() {
      _filtered = q.isEmpty
          ? _contacts
          : _contacts
              .where(
                (c) =>
                    c.name.toLowerCase().contains(q) ||
                    c.phone.contains(q) ||
                    c.digits.contains(q.replaceAll(RegExp(r'\D'), '')),
              )
              .toList();
    });
  }

  void _toggle(DeviceContactPick contact) {
    setState(() {
      if (_selected.contains(contact.digits)) {
        _selected.remove(contact.digits);
      } else if (widget.multiSelect) {
        _selected.add(contact.digits);
      } else {
        _selected
          ..clear()
          ..add(contact.digits);
      }
    });
  }

  void _confirm() {
    final picks = _contacts
        .where((c) => _selected.contains(c.digits))
        .toList();
    Navigator.of(context).pop(picks.isEmpty ? null : picks);
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final surface = isDark ? AppColors.surfaceDark : Colors.white;

    return Container(
      height: MediaQuery.of(context).size.height * 0.82,
      decoration: BoxDecoration(
        color: surface,
        borderRadius: const BorderRadius.vertical(
          top: Radius.circular(AppRadius.xl),
        ),
      ),
      child: SafeArea(
        top: false,
        child: Column(
          children: [
            Container(
              margin: const EdgeInsets.only(top: AppSpacing.sm),
              width: 40,
              height: 4,
              decoration: BoxDecoration(
                color: p.border,
                borderRadius: BorderRadius.circular(2),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.lg,
                AppSpacing.md,
                AppSpacing.lg,
                AppSpacing.sm,
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      'Select Contacts',
                      style: AppTypography.h4(
                        color: p.textPrimary,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  TextButton(
                    onPressed: () => Navigator.of(context).pop(),
                    child: const Text('Cancel'),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: AppSpacing.lg,
                vertical: AppSpacing.sm,
              ),
              child: TextField(
                controller: _searchController,
                onChanged: _applyFilter,
                decoration: InputDecoration(
                  hintText: 'Search name or number',
                  prefixIcon: const Icon(Icons.search_rounded, size: 20),
                  isDense: true,
                  filled: true,
                  fillColor: p.surface,
                  border: OutlineInputBorder(
                    borderRadius: AppRadius.borderMd,
                    borderSide: BorderSide(color: p.border),
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: AppRadius.borderMd,
                    borderSide: BorderSide(color: p.border),
                  ),
                  focusedBorder: OutlineInputBorder(
                    borderRadius: AppRadius.borderMd,
                    borderSide: const BorderSide(color: AppColors.primary),
                  ),
                ),
              ),
            ),
            Expanded(child: _buildBody(p)),
            if (!_loading && _error == null)
              Padding(
                padding: const EdgeInsets.all(AppSpacing.lg),
                child: SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    onPressed: _selected.isEmpty ? null : _confirm,
                    child: Text(
                      _selected.isEmpty
                          ? 'Select contacts'
                          : 'Add ${_selected.length} contact${_selected.length == 1 ? '' : 's'}',
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildBody(EmployeePalette p) {
    if (_loading) {
      return const Center(child: CircularProgressIndicator());
    }
    if (_error != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.xl),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.contacts_outlined, color: p.textMuted, size: 40),
              const SizedBox(height: AppSpacing.md),
              Text(
                _error!,
                textAlign: TextAlign.center,
                style: AppTypography.body(color: p.textSecondary),
              ),
              const SizedBox(height: AppSpacing.md),
              Wrap(
                spacing: AppSpacing.sm,
                children: [
                  OutlinedButton(
                    onPressed: _load,
                    child: const Text('Retry'),
                  ),
                  if (_permissionDenied)
                    FilledButton.tonalIcon(
                      onPressed: openDeviceContactsSettings,
                      icon: const Icon(Icons.settings_outlined, size: 18),
                      label: const Text('Open Settings'),
                    ),
                ],
              ),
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
          style: AppTypography.body(color: p.textSecondary),
        ),
      );
    }
    return ListView.separated(
      itemCount: _filtered.length,
      separatorBuilder: (_, __) => Divider(
        height: 1,
        color: p.border.withAlpha(120),
      ),
      itemBuilder: (context, index) {
        final contact = _filtered[index];
        final digits = contact.digits;
        final alreadyAdded = widget.alreadyAddedDigits.contains(digits);
        final selected = _selected.contains(digits);
        return CheckboxListTile(
          value: selected,
          onChanged: alreadyAdded ? null : (_) => _toggle(contact),
          secondary: CircleAvatar(
            backgroundColor: p.accentTint,
            child: Text(
              contact.name.isNotEmpty ? contact.name[0].toUpperCase() : '?',
              style: TextStyle(color: p.accent, fontWeight: FontWeight.w700),
            ),
          ),
          title: Text(
            contact.name,
            style: AppTypography.bodyMedium(
              color: alreadyAdded ? p.textMuted : p.textPrimary,
              fontWeight: FontWeight.w600,
            ),
          ),
          subtitle: Text(
            alreadyAdded
                ? '${contact.phone} — already added'
                : contact.phone,
            style: AppTypography.small(color: p.textSecondary),
          ),
          activeColor: AppColors.primary,
          controlAffinity: ListTileControlAffinity.leading,
          contentPadding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.lg,
          ),
        );
      },
    );
  }
}
