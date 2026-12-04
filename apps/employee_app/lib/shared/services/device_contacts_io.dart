import 'package:flutter_contacts/flutter_contacts.dart';
import 'device_contact_pick.dart';

/// Native (Android / iOS) device contact access via flutter_contacts.
const bool kDeviceContactsSupported = true;

bool _isGranted(PermissionStatus status) =>
    status == PermissionStatus.granted || status == PermissionStatus.limited;

Future<PermissionStatus> _ensureReadPermission() =>
    FlutterContacts.permissions.request(PermissionType.read);

/// Loads contacts that have at least one phone number.
/// Only name + first phone number are extracted per contact.
Future<List<DeviceContactPick>> loadDeviceContacts() async {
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
    for (final phone in contact.phones) {
      final number = phone.number.trim();
      if (number.isEmpty) continue;
      final key = number.replaceAll(RegExp(r'\D'), '');
      if (key.length < 7 || !seenNumbers.add(key)) continue;
      picks.add(DeviceContactPick(name: name, phone: number));
      break; // first usable number per contact is enough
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

    final number = contact.phones.isNotEmpty
        ? contact.phones.first.number.trim()
        : '';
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
