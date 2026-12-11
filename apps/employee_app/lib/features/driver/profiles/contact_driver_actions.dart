import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

Future<void> launchDriverCall(BuildContext context, String? phone) =>
    _launchDriverAction(
      context,
      phone,
      scheme: 'tel',
      unavailableMessage: 'Driver phone number is not available yet.',
      launchFailureMessage: 'Unable to open the phone app.',
    );

Future<void> launchDriverMessage(BuildContext context, String? phone) =>
    _launchDriverAction(
      context,
      phone,
      scheme: 'sms',
      unavailableMessage: 'Driver phone number is not available yet.',
      launchFailureMessage: 'Unable to open the messaging app.',
    );

Future<void> _launchDriverAction(
  BuildContext context,
  String? phone, {
  required String scheme,
  required String unavailableMessage,
  required String launchFailureMessage,
}) async {
  final normalizedPhone = phone?.replaceAll(RegExp(r'[^0-9+]'), '') ?? '';
  if (!RegExp(r'^\+?\d+$').hasMatch(normalizedPhone)) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(unavailableMessage)),
    );
    return;
  }

  final launched = await launchUrl(
    Uri(scheme: scheme, path: normalizedPhone),
    mode: LaunchMode.externalApplication,
  );
  if (!launched && context.mounted) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(launchFailureMessage)),
    );
  }
}
