/// A single contact picked from the device's native contact list.
/// Only the display name and phone number are carried over — the rest of
/// the address book is never read into app state or sent to the backend.
class DeviceContactPick {
  final String name;
  final String phone;

  const DeviceContactPick({required this.name, required this.phone});

  /// Digits-only form used for duplicate detection.
  String get digits => phone.replaceAll(RegExp(r'\D'), '');
}
