import 'package:adhocx/presentation/dispatch_overlay/incoming_requirement_bottom_sheet.dart';
import 'package:adhocx/presentation/home_screen/widgets/driver_trip_logs_section.dart';
import 'package:adhocx/presentation/overlay/driver_bubble_overlay.dart';
import 'package:adhocx/services/global_dispatch_overlay_service.dart';
import 'package:adhocx/services/offer_dedup_store.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  group('Phase 3 Cross-Isolate OfferDedupStore & Fleet Overlay Sheet', () {
    test('markClosed prevents duplicate offer presentation across reads', asyncTest);

    test('DISMISS_OFFER with offerId and no action classifies as DISMISS rather than INCOMING_OFFER', () {
      expect(
        DriverAssistiveBubbleOverlay.classifyOverlayMessageAction({
          'type': 'DISMISS_OFFER',
          'offerId': 'offer-foreground-1',
        }),
        'DISMISS',
      );
      expect(
        DriverAssistiveBubbleOverlay.classifyOverlayMessageAction({
          'type': 'OFFER_RECEIVED',
          'offerId': 'offer-bg-1',
        }),
        'INCOMING_OFFER',
      );
    });

    test('OfferDedupStore.setDriverOnlineCached gates offline background overlays', () async {
      await OfferDedupStore.setDriverOnlineCached(false);
      expect(await OfferDedupStore.isDriverOnlineCached(), isFalse);
      await OfferDedupStore.setDriverOnlineCached(true);
      expect(await OfferDedupStore.isDriverOnlineCached(), isTrue);
    });

    testWidgets('hides Guaranteed Fare / ₹0 for fleet drivers and renders DISMISS without wrapping', (tester) async {
      await tester.binding.setSurfaceSize(const Size(360, 780));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: IncomingRequirementBottomSheet(
              overlayPresentation: true,
              offerData: {
                'id': 'offer-fleet-1',
                'offerId': 'offer-fleet-1',
                'isFleetDriver': true,
                'vehicleType': 'SEDAN',
                'pickupAddress': 'Mythripuram, Hyderabad',
                'dropAddress': 'Hitech City, Hyderabad',
                'tripDistanceKm': 26.5,
                'expiresAt': DateTime.now().add(const Duration(seconds: 25)).toIso8601String(),
              },
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.textContaining('Guaranteed Fare'), findsNothing);
      expect(find.textContaining('₹ 0'), findsNothing);
      expect(find.text('FLEET DISPATCH'), findsOneWidget);
      expect(find.text('SEDAN'), findsOneWidget);
      expect(find.text('Mythripuram, Hyderabad'), findsOneWidget);
      expect(find.text('Hitech City, Hyderabad'), findsOneWidget);
      expect(find.text('DISMISS'), findsOneWidget);
    });
  });

  group('Phase 4 DriverTripLogsSection', () {
    final sampleTrips = [
      {
        'id': 'trip-aaa11111',
        'status': 'ASSIGNED',
        'vehicleType': 'SEDAN',
        'pickupAddress': 'Gachibowli Circle',
        'dropAddress': 'Mindspace Gate 2',
        'updatedAt': '2026-12-11T08:00:00Z',
      },
      {
        'id': 'trip-bbb22222',
        'status': 'COMPLETED',
        'vehicleType': 'SUV',
        'driverRate': 950,
        'pickupAddress': 'Madhapur Metro',
        'dropAddress': 'Shamshabad Airport',
        'updatedAt': '2026-12-11T07:00:00Z',
      },
      {
        'id': 'trip-ccc33333',
        'status': 'CANCELLED',
        'cancelledByRole': 'DRIVER',
        'cancellationReason': 'Vehicle breakdown',
        'vehicleType': 'SEDAN',
        'pickupAddress': 'Karmanghat',
        'dropAddress': 'HITEC City',
        'updatedAt': '2026-12-11T06:00:00Z',
      },
    ];

    testWidgets('shows all statuses, supports search & status filter, and opens details on tap', (tester) async {
      Map<String, dynamic>? tapped;

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: DriverTripLogsSection(
                trips: sampleTrips,
                isFleetDriver: false,
                onTripTap: (trip) => tapped = trip,
              ),
            ),
          ),
        ),
      );

      expect(find.text('ASSIGNED'), findsOneWidget);
      expect(find.text('COMPLETED'), findsOneWidget);
      expect(find.text('CANCELLED'), findsOneWidget);
      expect(find.textContaining('Cancelled by DRIVER'), findsOneWidget);

      await tester.enterText(find.byType(TextField), 'Karmanghat');
      await tester.pump();

      expect(find.text('CANCELLED'), findsOneWidget);
      expect(find.text('COMPLETED'), findsNothing);

      await tester.tap(find.textContaining('Cancelled by DRIVER'));
      await tester.pump();
      expect(tapped?['id'], 'trip-ccc33333');
    });

    test('OfferDedupStore.isDriverOnlineCached defaults to false when unrecorded', () async {
      expect(await OfferDedupStore.isDriverOnlineCached(), isFalse);
      await OfferDedupStore.setDriverOnlineCached(true);
      expect(await OfferDedupStore.isDriverOnlineCached(), isTrue);
    });

    test('registerOfferScreenOpen synchronizes active offer lock on direct navigation', () {
      final service = GlobalDispatchOverlayService.instance;
      service.registerOfferScreenOpen('offer-direct-99');
      expect(service.isShowingOffer, isTrue);
      service.dismissCurrentOffer(offerId: 'offer-direct-99', reason: 'test_cleanup');
    });

    test('DriverTripLogsSection filterTrips supports NO_SHOW status filter', () {
      final trips = [
        {'id': 't1', 'status': 'COMPLETED', 'pickupAddress': 'A', 'dropAddress': 'B'},
        {'id': 't2', 'status': 'NO_SHOW', 'pickupAddress': 'C', 'dropAddress': 'D'},
      ];
      final onlyNoShow = DriverTripLogsSection.filterTrips(
        trips,
        statusFilter: 'NO_SHOW',
        query: '',
      );
      expect(onlyNoShow.length, 1);
      expect(onlyNoShow.first['id'], 't2');
    });
  });
}

Future<void> asyncTest() async {
  expect(await OfferDedupStore.isClosed('offer-123'), isFalse);
  await OfferDedupStore.markClosed('offer-123');
  expect(await OfferDedupStore.isClosed('offer-123'), isTrue);
}
