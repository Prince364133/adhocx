import 'package:adhocx/presentation/trips_screen/trip_details_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('Phase 5 Cancelled Trip Red Alert UI (Driver)', () {
    testWidgets('Driver TripDetailsScreen shows TRIP CANCELLED red banner and canceller info', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: TripDetailsScreen(
            initialTrip: {
              'id': '319c618f-1111-4111-8111-111111111111',
              'status': 'CANCELLED',
              'cancelledByRole': 'DRIVER',
              'cancellationReason': 'Flat tyre near pickup',
              'cancelledAt': '2026-12-11T08:30:00Z',
              'pickupLocation': {'address': 'Mythripuram, Hyderabad', 'latitude': 17.34, 'longitude': 78.54},
              'dropLocation': {'address': 'HITEC City, Hyderabad', 'latitude': 17.44, 'longitude': 78.37},
              'requirement': {'vehicleType': 'SEDAN'},
            },
          ),
        ),
      );
      await tester.pump();

      expect(find.text('TRIP CANCELLED'), findsOneWidget);
      expect(find.text('TRIP IN PROGRESS'), findsNothing);
      expect(find.text('Ride Cancelled by Driver'), findsOneWidget);
      expect(find.textContaining('Flat tyre near pickup'), findsOneWidget);
      expect(find.text('MARK ARRIVED'), findsNothing);
      expect(find.text('Cancel Ride (Before OTP)'), findsNothing);
    });
  });
}
