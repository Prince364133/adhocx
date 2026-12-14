import 'package:adhocx/presentation/trips_screen/trip_details_screen.dart';
import 'package:adhocx/shared/widgets/trip_cancellation_sheet.dart';
import 'package:adhocx/user/requirements/user_requirement_details_screen.dart';
import 'package:adhocx/user/trips/user_trip_details_screen.dart';
import 'package:adhocx/user/widgets/live_approached_drivers_list.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('Phase 5 Cancelled Trip Red Alert UI', () {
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

    testWidgets('Vendor UserTripDetailsScreen removes ChoiceChip carousel and shows red cancel alert + Rebook Trip', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: UserTripDetailsScreen(
            initialStatus: TripStatusState.cancelled,
            trip: {
              'id': '319c618f-2222-4222-8222-222222222222',
              'status': 'CANCELLED',
              'cancelledByRole': 'DRIVER',
              'cancellationReason': 'Driver unavailable',
              'pickupLocation': {'address': 'Office Hub'},
              'dropLocation': {'address': 'Airport'},
              'driver': {'fullName': 'Raju'},
            },
          ),
        ),
      );
      await tester.pump();

      expect(find.byType(ChoiceChip), findsNothing);
      expect(find.text('Ride Cancelled by Driver'), findsOneWidget);
      expect(find.textContaining('Driver unavailable'), findsOneWidget);
      expect(find.text('Rebook Trip'), findsOneWidget);
    });

    testWidgets('TripCancellationSheet removes REDISPATCH_DRIVER ChoiceChips cleanly', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: TripCancellationSheet(
                trip: {
                  'id': 'trip-cancel-sheet-1',
                  'status': 'ASSIGNED',
                  'requirement': {'ratePerVehicle': 900},
                },
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.byType(ChoiceChip), findsNothing);
      expect(find.text('Find Another Cab'), findsNothing);
      expect(find.textContaining('refunds the full held fare'), findsOneWidget);
    });

    testWidgets('UserRequirementDetailsScreen CANCELLED renders red cancel card with canceller and Rebook Trip', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: UserRequirementDetailsScreen(
            requirementId: 'req-cancel-1',
            initialData: {
              'id': 'req-cancel-1',
              'status': 'CANCELLED',
              'cancelledByRole': 'DRIVER',
              'cancellationReason': 'Traffic blockage',
              'vehicleType': 'SEDAN',
              'quantity': 1,
              'assignedQuantity': 0,
              'pickupLocation': {'address': 'Madhapur'},
              'dropLocation': {'address': 'Airport'},
            },
          ),
        ),
      );
      await tester.pump();

      expect(find.text('Ride Cancelled by Driver'), findsOneWidget);
      expect(find.textContaining('Traffic blockage'), findsOneWidget);
      expect(find.text('Rebook Trip'), findsOneWidget);
    });
  });

  group('Phase 6 LiveApproachedDriversList', () {
    testWidgets('renders currently approached drivers with status pills and wave/distance info', (tester) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: LiveApproachedDriversList(
              isDark: false,
              offers: [
                {
                  'driverName': 'Suresh Kumar',
                  'vehicleModel': 'Dzire',
                  'vehiclePlate': 'TS09AB1234',
                  'distanceKm': 1.4,
                  'waveNumber': 2,
                  'status': 'SENT',
                },
                {
                  'driverName': 'Mahesh Reddy',
                  'vehicleModel': 'Etios',
                  'vehiclePlate': 'TS08CD5678',
                  'distanceKm': 2.8,
                  'waveNumber': 1,
                  'status': 'EXPIRED',
                },
              ],
            ),
          ),
        ),
      );

      expect(find.text('Drivers Currently Approached (2)'), findsOneWidget);
      expect(find.text('Suresh Kumar'), findsOneWidget);
      expect(find.text('APPROACHED'), findsOneWidget);
      expect(find.text('Mahesh Reddy'), findsOneWidget);
      expect(find.text('TIMED OUT'), findsOneWidget);
    });
  });
}
