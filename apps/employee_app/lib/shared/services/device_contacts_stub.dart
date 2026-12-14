import 'package:flutter/foundation.dart';

import 'device_contact_pick.dart';

/// Web / unsupported-platform fallback: the device contact picker is not
/// available, so callers should fall back to manual entry.
const bool kDeviceContactsSupported = false;

@visibleForTesting
Future<List<DeviceContactPick>> Function()? debugLoadDeviceContactsOverride;

Future<List<DeviceContactPick>> loadDeviceContacts() async {
  if (debugLoadDeviceContactsOverride != null) {
    return debugLoadDeviceContactsOverride!();
  }
  return const <DeviceContactPick>[];
}

Future<DeviceContactPick?> pickNativeDeviceContact() async => null;

Future<void> openDeviceContactsSettings() async {}
