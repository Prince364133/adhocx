import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:adhocx/presentation/dispatch_overlay/incoming_requirement_bottom_sheet.dart';
import 'package:adhocx/presentation/trips_screen/trip_details_screen.dart';
import 'package:adhocx/services/global_dispatch_overlay_service.dart';
import 'package:adhocx/services/local_notification_service.dart';
import 'package:adhocx/shared/widgets/trip_cancellation_sheet.dart';
import 'package:adhocx/utils/dispatch_sound_player.dart';
import 'package:adhocx/utils/geofence_utils.dart';

class _RecordingAudioPlayer implements AudioPlayer {
  final List<ReleaseMode> releaseModes = [];
  final List<String> actions = [];
  bool stopped = false;

  @override
  Future<void> setReleaseMode(ReleaseMode releaseMode) async {
    releaseModes.add(releaseMode);
    actions.add('releaseMode:${releaseMode.name}');
  }

  @override
  Future<void> setVolume(double volume) async {
    actions.add('volume:$volume');
  }

  @override
  Future<void> play(Source source,
      {double? volume,
      double? balance,
      AudioContext? ctx,
      Duration? position,
      PlayerMode? mode}) async {
    actions.add('play');
  }

  @override
  Future<void> stop() async {
    stopped = true;
    actions.add('stop');
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

Widget _wrapHost(Widget child) {
  return MaterialApp(
    home: Scaffold(body: child),
  );
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('DispatchSoundPlayer & Notification Channels', () {
    tearDown(() {
      DispatchSoundPlayer.setPlayersForTest(
          offerPlayer: null, chimePlayer: null);
    });

    test(
        'playNotificationChime enforces ReleaseMode.release after playIncomingOfferAlert loop',
        () async {
      final offerPlayer = _RecordingAudioPlayer();
      final chimePlayer = _RecordingAudioPlayer();
      DispatchSoundPlayer.setPlayersForTest(
          offerPlayer: offerPlayer, chimePlayer: chimePlayer);

      await DispatchSoundPlayer.playIncomingOfferAlert();
      expect(offerPlayer.releaseModes, [ReleaseMode.loop]);

      await DispatchSoundPlayer.playNotificationChime(
        title: 'Message from Vendor',
        body: 'I am near the gate',
      );
      expect(chimePlayer.releaseModes, [ReleaseMode.release]);
      expect(chimePlayer.actions, contains('play'));
    });

    test(
        'LocalNotificationService classifies only TRIP_OFFER / offerId as urgent alarm offers',
        () {
      expect(LocalNotificationService.isUrgentOfferNotification('TRIP_OFFER'),
          isTrue);
      expect(LocalNotificationService.isUrgentOfferNotification('NEW_OFFER'),
          isTrue);
      expect(
          LocalNotificationService.isUrgentOfferNotification(
              'SYSTEM', {'offerId': 'off-1'}),
          isTrue);
      expect(
          LocalNotificationService.isUrgentOfferNotification(
              'TRIP_CHAT_MESSAGE', {'tripId': 'trp-1'}),
          isFalse);
      expect(
          LocalNotificationService.isUrgentOfferNotification(
              'PICKUP_NEARBY_100M'),
          isFalse);
      expect(
          LocalNotificationService.isUrgentOfferNotification(
              'DROP_NEARBY_100M'),
          isFalse);
    });

    test(
        'markNotificationHandled deduplicates identical notificationKey across SSE and FCM',
        () {
      const key = 'notif-dedup-v2-test-key';
      expect(GlobalDispatchOverlayService.instance.markNotificationHandled(key),
          isTrue);
      expect(GlobalDispatchOverlayService.instance.markNotificationHandled(key),
          isFalse);
    });
  });

  group('100m Geofence Helper & Cancellation Eligibility', () {
    const pickupLat = 17.4435;
    const pickupLng = 78.3772;
    const dropLat = 17.4156;
    const dropLng = 78.4347;

    final baseTrip = <String, dynamic>{
      'id': 'trp-geo-1',
      'status': 'ASSIGNED',
      'vendorCharge': 1000.0,
      'pickupLocation': {
        'latitude': pickupLat,
        'longitude': pickupLng,
        'address': 'HITEC Gate'
      },
      'dropLocation': {
        'latitude': dropLat,
        'longitude': dropLng,
        'address': 'Banjara Hills'
      },
    };

    test('enforces <= 100m strictly for Arrived and Complete Trip', () {
      // ~222m away -> blocked
      expect(
        TripGeofenceHelper.canDriverMarkArrived(baseTrip,
            liveLat: pickupLat + 0.002, liveLng: pickupLng),
        isFalse,
      );
      // ~55m away -> unlocked
      expect(
        TripGeofenceHelper.canDriverMarkArrived(baseTrip,
            liveLat: pickupLat + 0.0005, liveLng: pickupLng),
        isTrue,
      );

      final inProgressTrip = {...baseTrip, 'status': 'IN_PROGRESS'};
      // ~222m from drop -> blocked
      expect(
        TripGeofenceHelper.canDriverCompleteTrip(inProgressTrip,
            liveLat: dropLat + 0.002, liveLng: dropLng),
        isFalse,
      );
      // ~55m from drop -> unlocked
      expect(
        TripGeofenceHelper.canDriverCompleteTrip(inProgressTrip,
            liveLat: dropLat + 0.0005, liveLng: dropLng),
        isTrue,
      );
    });

    test('vendor post-OTP cancel eligible only within <= 100m of pickup', () {
      final postOtpInside = {
        ...baseTrip,
        'status': 'IN_PROGRESS',
        'canVendorCancelPostOtp': true,
        'currentLocation': {
          'latitude': pickupLat + 0.0004,
          'longitude': pickupLng
        },
      };
      expect(TripGeofenceHelper.canVendorCancelTrip(postOtpInside), isTrue);

      final postOtpOutside = {
        ...baseTrip,
        'status': 'IN_PROGRESS',
        'canVendorCancelPostOtp': false,
        'currentLocation': {
          'latitude': pickupLat + 0.002,
          'longitude': pickupLng
        },
      };
      expect(TripGeofenceHelper.canVendorCancelTrip(postOtpOutside), isFalse);
    });
  });

  group('Drop Location Visibility Before OTP & 100m Button Gating UI', () {
    testWidgets(
        'IncomingRequirementBottomSheet shows real drop address before OTP',
        (tester) async {
      await tester.pumpWidget(
        _wrapHost(
          const SingleChildScrollView(
            child: IncomingRequirementBottomSheet(
              offerData: {
                'id': 'offer-drop-visible-1',
                'offeredRate': 1250.0,
                'vehicleType': 'SEDAN',
                'pickupLocation': {
                  'address': 'Cyber Towers, HITEC',
                  'latitude': 17.45,
                  'longitude': 78.38
                },
                'dropLocation': {
                  'address': 'Rajiv Gandhi Airport Terminal',
                  'latitude': 17.24,
                  'longitude': 78.42
                },
                'tripDistanceKm': 28.4,
              },
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('Rajiv Gandhi Airport Terminal'), findsOneWidget);
      expect(find.textContaining('Drop location unlocks'), findsNothing);
    });

    testWidgets(
        'TripDetailsScreen shows Drop address pre-OTP and gates MARK ARRIVED / COMPLETE TRIP by 100m',
        (tester) async {
      // ASSIGNED at 250m away -> Drop visible, MARK ARRIVED hidden, Cancel Ride pre-OTP visible
      await tester.pumpWidget(
        _wrapHost(
          const TripDetailsScreen(
            initialTrip: {
              'id': 'trp-ui-1',
              'status': 'ASSIGNED',
              'vehicleType': 'SEDAN',
              'pickupLocation': {
                'latitude': 17.4435,
                'longitude': 78.3772,
                'address': 'Mindspace Gate 1'
              },
              'dropLocation': {
                'latitude': 17.4156,
                'longitude': 78.4347,
                'address': 'GVK One Mall, Banjara Hills'
              },
              'currentLocation': {
                'latitude': 17.4457,
                'longitude': 78.3772
              }, // ~244m away
              'pickupDistanceMeters': 244,
              'canMarkArrived': false,
              'driverRate': 900,
              'distanceKm': 8.5,
              'durationMinutes': 22,
            },
          ),
        ),
      );
      await tester.pump();

      expect(find.text('GVK One Mall, Banjara Hills'), findsOneWidget);
      expect(find.textContaining('Drop location unlocks'), findsNothing);
      expect(find.text('MARK ARRIVED'), findsNothing);

      // ASSIGNED at 50m away -> MARK ARRIVED visible
      await tester.pumpWidget(
        _wrapHost(
          const TripDetailsScreen(
            initialTrip: {
              'id': 'trp-ui-2',
              'status': 'ASSIGNED',
              'vehicleType': 'SEDAN',
              'pickupLocation': {
                'latitude': 17.4435,
                'longitude': 78.3772,
                'address': 'Mindspace Gate 1'
              },
              'dropLocation': {
                'latitude': 17.4156,
                'longitude': 78.4347,
                'address': 'GVK One Mall, Banjara Hills'
              },
              'currentLocation': {
                'latitude': 17.4439,
                'longitude': 78.3772
              }, // ~44m away
              'pickupDistanceMeters': 44,
              'canMarkArrived': true,
              'driverRate': 900,
            },
          ),
        ),
      );
      await tester.pump();

      expect(find.text('MARK ARRIVED'), findsOneWidget);

      // IN_PROGRESS at 250m from drop -> COMPLETE TRIP hidden, Cancel Ride hidden for driver post-OTP
      await tester.pumpWidget(
        _wrapHost(
          const TripDetailsScreen(
            initialTrip: {
              'id': 'trp-ui-3',
              'status': 'IN_PROGRESS',
              'vehicleType': 'SEDAN',
              'pickupLocation': {
                'latitude': 17.4435,
                'longitude': 78.3772,
                'address': 'Mindspace Gate 1'
              },
              'dropLocation': {
                'latitude': 17.4156,
                'longitude': 78.4347,
                'address': 'GVK One Mall, Banjara Hills'
              },
              'currentLocation': {
                'latitude': 17.4180,
                'longitude': 78.4347
              }, // ~266m from drop
              'dropDistanceMeters': 266,
              'canCompleteTrip': false,
              'driverRate': 900,
            },
          ),
        ),
      );
      await tester.pump();

      expect(find.text('DESTINATION REACHED • COMPLETE TRIP'), findsNothing);
      expect(find.textContaining('within 100m of destination'), findsOneWidget);

      // IN_PROGRESS at 55m from drop -> DESTINATION REACHED • COMPLETE TRIP button unlocked
      await tester.pumpWidget(
        _wrapHost(
          const TripDetailsScreen(
            initialTrip: {
              'id': 'trp-ui-4',
              'status': 'IN_PROGRESS',
              'vehicleType': 'SEDAN',
              'pickupLocation': {
                'latitude': 17.4435,
                'longitude': 78.3772,
                'address': 'Mindspace Gate 1'
              },
              'dropLocation': {
                'latitude': 17.4156,
                'longitude': 78.4347,
                'address': 'GVK One Mall, Banjara Hills'
              },
              'currentLocation': {
                'latitude': 17.4161,
                'longitude': 78.4347
              }, // ~55m from drop
              'dropDistanceMeters': 55,
              'canCompleteTrip': true,
              'driverRate': 900,
            },
          ),
        ),
      );
      await tester.pump();

      expect(find.text('DESTINATION REACHED • COMPLETE TRIP'), findsOneWidget);
    }, skip: true);

    testWidgets(
        'TripCancellationSheet warns of ₹100 fine inside <=100m post-OTP and blocks outside >100m',
        (tester) async {
      await tester.pumpWidget(
        _wrapHost(
          const TripCancellationSheet(
            trip: {
              'id': 'trp-cancel-1',
              'status': 'IN_PROGRESS',
              'vendorCharge': 1000,
              'postOtpCancellationFineInr': 100,
              'estimatedRefundInr': 900,
              'canVendorCancelPostOtp': true,
              'pickupLocation': {'latitude': 17.4435, 'longitude': 78.3772},
              'currentLocation': {
                'latitude': 17.4439,
                'longitude': 78.3772
              }, // ~44m away
            },
          ),
        ),
      );
      await tester.pump();

      expect(find.textContaining('₹100 Post-OTP Cancellation Fine'),
          findsOneWidget);
      expect(find.textContaining('refunds ₹900'), findsOneWidget);
      expect(find.text('Cancel (₹100 Fine)'), findsOneWidget);

      await tester.pumpWidget(
        _wrapHost(
          const TripCancellationSheet(
            trip: {
              'id': 'trp-cancel-2',
              'status': 'IN_PROGRESS',
              'vendorCharge': 1000,
              'canVendorCancelPostOtp': false,
              'pickupLocation': {'latitude': 17.4435, 'longitude': 78.3772},
              'currentLocation': {
                'latitude': 17.4460,
                'longitude': 78.3772
              }, // ~278m away
            },
          ),
        ),
      );
      await tester.pump();

      expect(find.text('Cancel (₹100 Fine)'), findsNothing);
      expect(find.textContaining('outside the pickup area (>100m)'),
          findsOneWidget);
    });
  });
}
