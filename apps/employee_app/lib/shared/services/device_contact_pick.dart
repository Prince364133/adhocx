class DeviceContactPhone {
  final String number;
  final String label;

  const DeviceContactPhone({required this.number, required this.label});

  String get digits => number.replaceAll(RegExp(r'\D'), '');
}

/// One device contact and its phone numbers. Only name and phone values are
/// carried over; the rest of the address book is not read or sent.
class DeviceContactPick {
  final String name;
  final String phone;
  final List<DeviceContactPhone> phoneOptions;

  const DeviceContactPick({
    required this.name,
    required this.phone,
    this.phoneOptions = const [],
  });

  /// Digits-only form used for duplicate detection.
  String get digits => phone.replaceAll(RegExp(r'\D'), '');

  List<DeviceContactPhone> get availablePhoneOptions => phoneOptions.isEmpty
      ? [DeviceContactPhone(number: phone, label: 'Personal')]
      : phoneOptions;

  String get phoneLabel {
    final selectedDigits = digits;
    for (final option in availablePhoneOptions) {
      if (option.digits == selectedDigits) return option.label;
    }
    return availablePhoneOptions.first.label;
  }

  String get contactKey => [
        name.trim().toLowerCase(),
        ...availablePhoneOptions.map((option) => option.digits),
      ].join('|');

  DeviceContactPick withPhone(DeviceContactPhone option) => DeviceContactPick(
        name: name,
        phone: option.number,
        phoneOptions: phoneOptions,
      );
}
