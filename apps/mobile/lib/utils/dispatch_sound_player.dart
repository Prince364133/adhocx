import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:audioplayers/audioplayers.dart';
import 'package:vibration/vibration.dart';
import 'dispatch_sound_player_stub.dart'
    if (dart.library.js_interop) 'dispatch_sound_player_web.dart' as web_audio;

/// Cross-platform audio alert and sound player for urgent dispatch offers.
/// Supports native hardware vibration patterns, carrier-grade audio chimes,
/// and synthesized web audio chimes.
class DispatchSoundPlayer {
  DispatchSoundPlayer._();

  static AudioPlayer? _offerAudioPlayer;
  static AudioPlayer? _chimeAudioPlayer;

  // Generation guard: stopAlert() invalidates any in-flight
  // playIncomingOfferAlert() so a late accept/decline can never leave the
  // alert looping after the driver already responded.
  static int _alertGeneration = 0;
  static bool _isAlertActive = false;

  @visibleForTesting
  static bool get isAlertActiveForTest => _isAlertActive;

  @visibleForTesting
  static int get alertGenerationForTest => _alertGeneration;

  @visibleForTesting
  static void setPlayersForTest({AudioPlayer? offerPlayer, AudioPlayer? chimePlayer}) {
    _offerAudioPlayer = offerPlayer;
    _chimeAudioPlayer = chimePlayer;
  }

  @visibleForTesting
  static AudioPlayer? get offerAudioPlayerForTest => _offerAudioPlayer;

  @visibleForTesting
  static AudioPlayer? get chimeAudioPlayerForTest => _chimeAudioPlayer;

  /// Play the incoming trip dispatch alert sound and continuous attention vibration
  static Future<void> playIncomingOfferAlert() async {
    final generation = ++_alertGeneration;
    _isAlertActive = true;
    bool isCurrent() => generation == _alertGeneration && _isAlertActive;

    // 1. Hardware continuous repeating vibration pattern on Mobile
    if (!kIsWeb) {
      try {
        final hasVibrator = await Vibration.hasVibrator();
        if (!isCurrent()) return;
        if (hasVibrator == true) {
          // Continuous repeating attention pulse: buzz 800ms, pause 400ms, repeating until stopAlert()
          await Vibration.vibrate(
            pattern: [0, 800, 400, 800, 400],
            repeat: 0,
          );
        } else {
          HapticFeedback.heavyImpact();
        }
      } catch (e) {
        debugPrint('⚠️ [VIBRATION NOTICE] $e');
        try {
          HapticFeedback.heavyImpact();
        } catch (_) {}
      }
    }

    // 2. Audio Chime Continuous Playback (isolated looping offer player)
    if (!kIsWeb && isCurrent()) {
      try {
        _offerAudioPlayer ??= AudioPlayer();
        await _offerAudioPlayer?.stop();
        if (!isCurrent()) return;
        await _offerAudioPlayer?.setReleaseMode(ReleaseMode.loop);
        await _offerAudioPlayer?.setVolume(1.0);
        if (!isCurrent()) return;
        await _offerAudioPlayer?.play(AssetSource('sounds/dispatch_alert.wav'));
      } catch (e) {
        debugPrint('⚠️ [AUDIO PLAYER NOTICE] $e');
        try {
          SystemSound.play(SystemSoundType.alert);
        } catch (_) {}
      }
    }

    // 3. Synthesize crisp carrier-grade attention chime on Web
    if (kIsWeb && isCurrent()) {
      try {
        web_audio.playWebAudioChime();
      } catch (_) {}
    }
  }

  /// Play a single-shot notification chime for chat messages, proximity alerts, and status updates.
  /// Always enforces ReleaseMode.release so non-offer notifications NEVER loop continuously.
  static Future<void> playNotificationChime({
    String? title,
    String? body,
    bool withVoice = false,
  }) async {
    // 1. Play musical notification chime ONCE
    if (kIsWeb) {
      web_audio.playWebMusicalNotificationChime();
    } else {
      try {
        _chimeAudioPlayer ??= AudioPlayer();
        await _chimeAudioPlayer?.stop();
        await _chimeAudioPlayer?.setReleaseMode(ReleaseMode.release);
        await _chimeAudioPlayer?.setVolume(0.85);
        await _chimeAudioPlayer?.play(AssetSource('sounds/dispatch_alert.wav'));
      } catch (e) {
        debugPrint('⚠️ [AUDIO PLAYER NOTICE] $e');
        try {
          SystemSound.play(SystemSoundType.alert);
        } catch (_) {}
      }
    }

    // 2. Soft haptic feedback on mobile
    if (!kIsWeb) {
      try {
        HapticFeedback.mediumImpact();
      } catch (_) {}
    }

    // 3. Spoken voice announcement (only if requested)
    if (withVoice && title != null && title.trim().isNotEmpty) {
      final voicePrompt = 'AdhocX notification: $title';
      if (kIsWeb) {
        Future.delayed(const Duration(milliseconds: 350), () {
          web_audio.speakWebVoiceAnnouncement(voicePrompt);
        });
      }
    }
  }

  /// Stop vibration and audio when driver responds (accepts / declines) or dialog closes
  static Future<void> stopAlert() async {
    // Invalidate any in-flight playIncomingOfferAlert() before tearing down so
    // a concurrent accept/decline can never be overridden by a late chime.
    _alertGeneration++;
    _isAlertActive = false;
    if (!kIsWeb) {
      try {
        await Vibration.cancel();
      } catch (_) {}
      try {
        await _offerAudioPlayer?.stop();
      } catch (_) {}
      try {
        await _chimeAudioPlayer?.stop();
      } catch (_) {}
    }
  }
}
