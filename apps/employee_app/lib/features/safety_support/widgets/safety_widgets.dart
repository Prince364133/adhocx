import 'package:url_launcher/url_launcher.dart';

/// National emergency fallback numbers (statutory, not company-configured).
/// Organization safety contacts are fetched from the backend via
/// [EmployeeDataProvider.safetyContacts]; company-specific numbers must never
/// be hardcoded here.
const List<Map<String, String>> kNationalEmergencyContacts = [
  {
    'name': 'National Emergency Response',
    'phone': '112',
    'type': 'security',
  },
  {
    'name': 'Police Control Room',
    'phone': '100',
    'type': 'police',
  },
  {
    'name': 'Medical / Ambulance',
    'phone': '108',
    'type': 'medical',
  },
  {
    'name': 'Fire & Rescue',
    'phone': '101',
    'type': 'fire',
  },
  {
    'name': 'Women Safety Helpline',
    'phone': '181',
    'type': 'security',
  },
];

/// Opens the phone dialer for [phone] (spaces and dashes are stripped).
Future<void> dialNumber(String phone) async {
  final clean = phone.replaceAll(RegExp(r'[^0-9+]'), '');
  if (clean.isEmpty) return;
  final uri = Uri.parse('tel:$clean');
  if (await canLaunchUrl(uri)) await launchUrl(uri);
}
