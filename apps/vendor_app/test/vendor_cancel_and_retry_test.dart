import 'package:adhocx_vendor/shared/widgets/trip_cancellation_sheet.dart';
import 'package:adhocx_vendor/user/requirements/user_requirement_details_screen.dart';
import 'package:adhocx_vendor/user/trips/user_trip_details_screen.dart';
import 'package:adhocx_vendor/user/widgets/live_approached_drivers_list.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('Vendor Cancelled Trip Red Alert UI', () {
    testWidgets(
        'Vendor UserTripDetailsScreen removes ChoiceChip carousel and shows red cancel alert + Rebook Trip',
        (tester) async {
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

    testWidgets('TripCancellationSheet renders clean refund notice without ChoiceChips',
        (tester) async {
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
      expect(
          find.textContaining('refunds the full held fare'), findsOneWidget);
    });

    testWidgets(
        'UserRequirementDetailsScreen CANCELLED renders red cancel card with canceller and Rebook Trip',
        (tester) async {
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

  group('LiveApproachedDriversList', () {
    testWidgets(
        'renders currently approached drivers with status pills and wave/distance info',
        (tester) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: LiveApproachedDriversList(
              isDark: false,
              offers: [
                {
                  'id': 'off-1',
                  'status': 'SENT',
                  'waveNumber': 1,
                  'distanceKm': 1.8,
                  'driver': {'fullName': 'Suresh Rao', 'vehiclePlate': 'TS09AB1234'},
                },
              ],
            ),
          ),
        ),
      );
      await tester.pump();
      expect(find.textContaining('Suresh'), findsOneWidget);
    });
  });
}
