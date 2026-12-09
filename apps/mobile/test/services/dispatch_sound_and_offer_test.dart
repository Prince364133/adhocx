import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:adhocx/services/global_dispatch_overlay_service.dart';
import 'package:adhocx/utils/dispatch_sound_player.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  group('DispatchSoundPlayer alert lifecycle', () {
    test('stopAlert invalidates an in-flight playIncomingOfferAlert', () async {
      // Start the alert and stop it immediately — simulates the accept/decline
      // race where the driver responds while the chime is still starting.
      final playFuture = DispatchSoundPlayer.playIncomingOfferAlert();
      final stopFuture = DispatchSoundPlayer.stopAlert();
      await Future.wait([playFuture, stopFuture]);

      expect(DispatchSoundPlayer.isAlertActiveForTest, isFalse);
    });

    test('a new alert supersedes the previous generation', () async {
      final first = DispatchSoundPlayer.playIncomingOfferAlert();
      final second = DispatchSoundPlayer.playIncomingOfferAlert();
      await Future.wait([first, second]);
      await DispatchSoundPlayer.stopAlert();

      expect(DispatchSoundPlayer.isAlertActiveForTest, isFalse);
      expect(DispatchSoundPlayer.alertGenerationForTest, greaterThan(0));
    });
  });

  group('GlobalDispatchOverlayService offer dismissal', () {
    test('dismissCurrentOffer broadcasts onOfferDismissed with offerId',
        () async {
      final events = <Map<String, dynamic>>[];
      final sub = GlobalDispatchOverlayService.instance.onOfferDismissed
          .listen(events.add);

      GlobalDispatchOverlayService.instance
          .dismissCurrentOffer(offerId: 'offer-123', reason: 'accepted');
      // Allow the broadcast stream to deliver.
      await Future<void>.delayed(Duration.zero);

      expect(events, hasLength(1));
      expect(events.single['offerId'], 'offer-123');
      expect(events.single['reason'], 'accepted');

      await sub.cancel();
    });

    test('dismissCurrentOffer is safe when no offer is being shown', () async {
      final service = GlobalDispatchOverlayService.instance;
      // Should not throw even though _isShowingOffer is false.
      service.dismissCurrentOffer(offerId: 'nonexistent-offer');
      await Future<void>.delayed(Duration.zero);
      expect(service.isShowingOffer, isFalse);
    });
  });
}
