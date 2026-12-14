import 'package:adhocx/services/dispatch_location.dart';
import 'package:adhocx/services/driver_service.dart';
import 'package:adhocx/services/global_dispatch_overlay_service.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });
  group('Phase 1 SSE frame unwrapping', () {
    test('unwraps NestJS default message frames containing event + payload', () {
      final unwrapped = GlobalDispatchOverlayService.unwrapSseFrame(
        'message',
        {
          'channel': 'user:u-1',
          'event': 'TRIP_CHAT_MESSAGE',
          'payload': {'tripId': 'trip-1', 'text': 'Waiting outside'},
          'timestamp': '2026-12-11T08:00:00Z',
        },
      );

      expect(unwrapped.event, 'TRIP_CHAT_MESSAGE');
      expect(unwrapped.payload['tripId'], 'trip-1');
      expect(unwrapped.payload['text'], 'Waiting outside');
    });

    test('preserves explicit SSE event name when server sets event: line', () {
      final unwrapped = GlobalDispatchOverlayService.unwrapSseFrame(
        'OFFER_RECEIVED',
        {
          'channel': 'user:u-1',
          'event': 'OFFER_RECEIVED',
          'payload': {'offerId': 'off-1', 'isFleetDriver': true},
        },
      );

      expect(unwrapped.event, 'OFFER_RECEIVED');
      expect(unwrapped.payload['offerId'], 'off-1');
      expect(unwrapped.payload['isFleetDriver'], true);
    });

    test('forwards OFFER_EXPIRED, SETTLEMENT_SETTLED and REQUIREMENT_FULFILLMENT_UPDATED onto tripRealtimeStream', () async {
      final emitted = <Map<String, dynamic>>[];
      final sub = GlobalDispatchOverlayService.instance.tripRealtimeStream.listen(emitted.add);
      addTearDown(sub.cancel);

      GlobalDispatchOverlayService.instance.handleRealtimeDispatchEvent('OFFER_EXPIRED', {'offerId': 'off-9'});
      GlobalDispatchOverlayService.instance.handleRealtimeDispatchEvent('SETTLEMENT_SETTLED', {'settlementId': 'stl-1'});
      GlobalDispatchOverlayService.instance.handleRealtimeDispatchEvent('REQUIREMENT_FULFILLMENT_UPDATED', {'requirementId': 'req-1'});
      await Future<void>.delayed(Duration.zero);

      expect(emitted.map((e) => e['event']), containsAll(['OFFER_EXPIRED', 'SETTLEMENT_SETTLED', 'REQUIREMENT_FULFILLMENT_UPDATED']));
    });
  });

  group('Phase 2 GPS tripLocationPingBody & 100m accuracy ceiling', () {
    test('includes finite positive accuracyM and omits negative speed/heading', () {
      final body = tripLocationPingBody(
        lat: 17.4435,
        lng: 78.3772,
        speed: -1,
        heading: -1,
        accuracyM: 11.5,
      );

      expect(body['location'], {'latitude': 17.4435, 'longitude': 78.3772});
      expect(body['accuracyM'], 11.5);
      expect(body.containsKey('speed'), isFalse);
      expect(body.containsKey('heading'), isFalse);
    });

    test('DispatchLocationPolicy enforces 100m maxTripActionAccuracyM for geofence actions', () {
      final now = DateTime.utc(2026, 12, 11, 10, 0, 0);
      Position makePos(double accuracy) => Position(
            latitude: 17.4435,
            longitude: 78.3772,
            timestamp: now,
            accuracy: accuracy,
            altitude: 0,
            altitudeAccuracy: 0,
            heading: 0,
            headingAccuracy: 0,
            speed: 0,
            speedAccuracy: 0,
          );

      expect(
        DispatchLocationPolicy.select(
          fresh: makePos(15),
          now: now,
          maxAccuracyM: DispatchLocationPolicy.maxTripActionAccuracyM,
        ),
        isNotNull,
      );
      expect(
        DispatchLocationPolicy.select(
          fresh: makePos(150),
          now: now,
          maxAccuracyM: DispatchLocationPolicy.maxTripActionAccuracyM,
        ),
        isNull,
      );
    });

    test('includes exact 0m accuracyM in ping payload', () {
      final body = tripLocationPingBody(
        lat: 17.4435,
        lng: 78.3772,
        accuracyM: 0,
      );
      expect(body['accuracyM'], 0);
    });
  });

  group('C1 Dispatch & Requirement SSE realtime stream forwarding', () {
    test('forwards REQUIREMENT_DISPATCHING and REQUIREMENT_NO_DRIVERS onto tripRealtimeStream', () async {
      final service = GlobalDispatchOverlayService.instance;
      final events = <String>[];
      final sub = service.tripRealtimeStream.listen((evt) {
        events.add(evt['event']?.toString() ?? '');
      });

      service.handleRealtimeDispatchEvent('REQUIREMENT_DISPATCHING', {'requirementId': 'req-1'});
      service.handleRealtimeDispatchEvent('REQUIREMENT_NO_DRIVERS', {'requirementId': 'req-1'});
      await Future<void>.delayed(const Duration(milliseconds: 20));
      await sub.cancel();

      expect(events, containsAll(['REQUIREMENT_DISPATCHING', 'REQUIREMENT_NO_DRIVERS']));
    });
  });
}
