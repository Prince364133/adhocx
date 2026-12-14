import 'package:flutter/foundation.dart';
import 'package:flutter_contacts/flutter_contacts.dart';
import 'device_contact_pick.dart';

/// Native (Android / iOS) device contact access via flutter_contacts.
const bool kDeviceContactsSupported = true;

@visibleForTesting
Future<List<DeviceContactPick>> Function()? debugLoadDeviceContactsOverride;

bool _isGranted(PermissionStatus status) =>
    status == PermissionStatus.granted || status == PermissionStatus.limited;

Future<PermissionStatus> _ensureReadPermission() =>
    FlutterContacts.permissions.request(PermissionType.read);

String _phoneLabel(String label, String? customLabel) {
  if (label == 'custom' && customLabel?.trim().isNotEmpty == true) {
    return customLabel!.trim();
  }
  if (label == 'work' || label == 'workMobile' || label == 'companyMain') {
    return 'Work';
  }
  if (label == 'home' || label == 'mobile' || label == 'iPhone') {
    return 'Personal';
  }
  return label.isEmpty
      ? 'Phone'
      : '${label[0].toUpperCase()}${label.substring(1)}';
}

/// Loads phone numbers for each contact. Only names and phone values are used.
Future<List<DeviceContactPick>> loadDeviceContacts() async {
  if (debugLoadDeviceContactsOverride != null) {
    return debugLoadDeviceContactsOverride!();
  }
  final status = await _ensureReadPermission();
  if (!_isGranted(status)) {
    throw StateError('contacts_permission_denied');
  }

  final contacts = await FlutterContacts.getAll(
    properties: const {ContactProperty.phone},
  );

  final picks = <DeviceContactPick>[];
  final seenNumbers = <String>{};
  for (final contact in contacts) {
    final rawName = (contact.displayName ?? '').trim();
    final name = rawName.isEmpty ? 'Unknown' : rawName;
    final phoneOptions = <DeviceContactPhone>[];
    for (final phone in contact.phones) {
      final number = phone.number.trim();
      if (number.isEmpty) continue;
      final key = number.replaceAll(RegExp(r'\D'), '');
      if (key.length < 7 || !seenNumbers.add(key)) continue;
      phoneOptions.add(
        DeviceContactPhone(
          number: number,
          label: _phoneLabel(phone.label.label.name, phone.label.customLabel),
        ),
      );
    }
    if (phoneOptions.isNotEmpty) {
      picks.add(
        DeviceContactPick(
          name: name,
          phone: phoneOptions.first.number,
          phoneOptions: phoneOptions,
        ),
      );
    }
  }

  picks.sort(
    (a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()),
  );
  return picks;
}

/// Opens the OS contact picker and returns the chosen contact, if any.
Future<DeviceContactPick?> pickNativeDeviceContact() async {
  try {
    final status = await _ensureReadPermission();
    if (!_isGranted(status)) return null;

    final contact = await FlutterContacts.native.showPicker(
      properties: const {ContactProperty.phone},
    );
    if (contact == null) return null;

    final number =
        contact.phones.isNotEmpty ? contact.phones.first.number.trim() : '';
    if (number.isEmpty) return null;

    final rawName = (contact.displayName ?? '').trim();
    return DeviceContactPick(
      name: rawName.isEmpty ? 'Unknown' : rawName,
      phone: number,
    );
  } catch (_) {
    return null;
  }
}

Future<void> openDeviceContactsSettings() =>
    FlutterContacts.permissions.openSettings();
