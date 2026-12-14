import 'package:adhocx_employee/features/profile_settings/profile/address_request_detail_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('approved request shows active and previous/new addresses',
      (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: AddressRequestDetailScreen(
          request: {
            'status': 'APPROVED',
            'requestDate': '2026-12-10',
            'decisionDate': '2026-12-11',
            'previousAddress': 'Old address',
            'proposedAddress': 'Updated address',
            'latitude': 12.9,
            'longitude': 77.6,
          },
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Active'), findsOneWidget);
    expect(find.text('Previous address'), findsOneWidget);
    expect(find.text('Old address'), findsOneWidget);
    expect(find.text('Updated address'), findsOneWidget);
    expect(find.text('Back to profile'), findsOneWidget);
  });

  testWidgets('rejected request shows manager note and revise action',
      (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: AddressRequestDetailScreen(
          request: {
            'status': 'REJECTED',
            'requestDate': '2026-12-10',
            'registeredAddress': 'Current registered home',
            'proposedAddress': '123 Example Road',
            'remarks': 'Please provide a complete street address.',
            'latitude': 12.9,
            'longitude': 77.6,
          },
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Rejected'), findsOneWidget);
    expect(find.text('Current registered home'), findsOneWidget);
    expect(find.text('123 Example Road'), findsOneWidget);
    expect(
      find.text('Please provide a complete street address.'),
      findsOneWidget,
    );
    expect(find.text('Revise and request again'), findsOneWidget);
  });
}
