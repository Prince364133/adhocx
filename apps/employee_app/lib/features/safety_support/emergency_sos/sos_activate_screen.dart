import 'dart:async';
import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/shared/components/trip/trip_widgets.dart';
import 'package:adhocx_employee/shared/illustrations/safety_illustrations.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import '../widgets/safety_widgets.dart';

/// SOS trigger wired to POST /corporate/safety/sos.
/// Press and hold the siren for 3 seconds to send the emergency alert.
/// NEVER falsely confirms SOS delivery when routeId is missing or API fails.
class SosActivateScreen extends StatefulWidget {
  const SosActivateScreen({super.key});

  static const holdDuration = Duration(seconds: 3);
  static const String emergencyNumber = '112';

  @override
  State<SosActivateScreen> createState() => _SosActivateScreenState();
}

class _SosActivateScreenState extends State<SosActivateScreen> {
  final Map<int, AudioPlayer> _countdownPlayers = {
    1: AudioPlayer(),
    2: AudioPlayer(),
    3: AudioPlayer(),
  };
  final AudioPlayer _alertPlayer = AudioPlayer();
  Timer? _countdownTimer;
  Timer? _completionTimer;
  int _countdown = 0;
  bool _holding = false;
  bool _sent = false;
  bool _sending = false;
  String? _dispatchError;
  String? _helplinePhone;
  Future<void>? _dataPreparation;

  /// Display text for the organization safety helpline in messages.
  String get _helplineLabel =>
      (_helplinePhone != null && _helplinePhone!.isNotEmpty)
          ? '($_helplinePhone)'
          : '';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _dataPreparation = _prepareSosData();
    });
    unawaited(_prepareAudio());
  }

  Future<void> _prepareAudio() async {
    try {
      await Future.wait([
        for (final entry in _countdownPlayers.entries)
          entry.value.setSource(
            AssetSource('audio/count-${entry.key}.wav'),
          ),
        _alertPlayer.setSource(AssetSource('audio/alert.wav')),
      ]);
    } catch (_) {
      // Visual countdown remains available when audio playback is unavailable.
    }
  }

  Future<void> _prepareSosData() async {
    final data = maybeEmployeeData(context);
    if (data == null) return;
    try {
      await Future.wait([
        data.loadSafetyContacts(),
        data.loadNextTrip(),
      ]);
      if (!mounted) return;
      setState(() {
        _helplinePhone = data.primarySafetyContact?['phone']?.toString();
      });
    } catch (_) {
      // Cached safety data remains available when prefetching fails.
    }
  }

  @override
  void dispose() {
    _countdownTimer?.cancel();
    _completionTimer?.cancel();
    unawaited(_disposeAudio());
    super.dispose();
  }

  Future<void> _stopAudio() async {
    await Future.wait([
      for (final player in _countdownPlayers.values) player.stop(),
      _alertPlayer.stop(),
    ]);
  }

  Future<void> _disposeAudio() async {
    await _stopAudio();
    await Future.wait([
      for (final player in _countdownPlayers.values) player.dispose(),
      _alertPlayer.dispose(),
    ]);
  }

  void _showFailureDialog(String message) {
    if (!mounted) return;
    setState(() {
      _sending = false;
      _sent = false;
      _dispatchError = message;
    });
    showDialog<void>(
      context: context,
      barrierDismissible: true,
      builder: (dialogContext) => AlertDialog(
        title: const Text('SOS Alert Not Sent'),
        content: Text(message),
        actions: [
          TextButton(
            onPressed: () {
              Navigator.of(dialogContext).pop();
              dialNumber(SosActivateScreen.emergencyNumber);
            },
            child: const Text('Call 112'),
          ),
          if (_helplinePhone != null && _helplinePhone!.isNotEmpty)
            FilledButton.icon(
              onPressed: () {
                Navigator.of(dialogContext).pop();
                dialNumber(_helplinePhone!);
              },
              icon: const Icon(Icons.phone_rounded, size: 18),
              label: Text('Call Safety Helpline $_helplineLabel'),
            ),
        ],
      ),
    );
  }

  Future<void> _send() async {
    if (_sent || _sending) return;
    _sent = true;
    if (mounted) {
      setState(() {
        _holding = false;
        _sending = true;
        _dispatchError = null;
      });
    }

    final data = maybeEmployeeData(context);
    if (data == null) {
      _showFailureDialog(
        'Unable to reach the SOS dispatch service right now. Please call the 24/7 Safety Helpline $_helplineLabel or 112 immediately.',
      );
      return;
    }

    try {
      await _dataPreparation;
      _helplinePhone =
          data.primarySafetyContact?['phone']?.toString() ?? _helplinePhone;
      final next = data.nextTrip;
      final routeId = next?['routeId']?.toString() ?? data.activeRouteId;
      if (routeId == null || routeId.isEmpty) {
        _showFailureDialog(
          'No active trip route was found to dispatch an automated SOS alert. Please call our 24/7 Safety Helpline $_helplineLabel or 112 immediately.',
        );
        return;
      }

      final tracking = data.activeTracking;
      final drvLoc = tracking?['driverLocation'] as Map?;
      final pickupLoc = next?['pickupLocation'] as Map?;
      final lat = (drvLoc?['latitude'] as num?)?.toDouble() ??
          (pickupLoc?['latitude'] as num?)?.toDouble();
      final lng = (drvLoc?['longitude'] as num?)?.toDouble() ??
          (pickupLoc?['longitude'] as num?)?.toDouble();
      if (lat == null ||
          lng == null ||
          !lat.isFinite ||
          !lng.isFinite ||
          lat.abs() > 90 ||
          lng.abs() > 180 ||
          (lat == 0 && lng == 0)) {
        _showFailureDialog(
          'A valid trip location is unavailable, so the automated SOS alert could not be sent. Please call the 24/7 Safety Helpline $_helplineLabel or 112 immediately.',
        );
        return;
      }

      final alertPayload = await data.repository.triggerSos(
        routeId: routeId,
        latitude: lat,
        longitude: lng,
        reason: 'Emergency SOS triggered from Employee App',
      );

      if (!mounted) return;
      setState(() {
        _sending = false;
        _helplinePhone =
            data.primarySafetyContact?['phone']?.toString() ?? _helplinePhone;
      });
      context.push(AppRoutes.sosAlertConfirmed, extra: alertPayload).then((_) {
        if (mounted) setState(() => _sent = false);
      });
    } catch (e) {
      final cleanError = e.toString().replaceFirst('Exception: ', '');
      _showFailureDialog(
        'Failed to dispatch SOS alert ($cleanError). Please call the 24/7 Safety Helpline $_helplineLabel or 112 immediately.',
      );
    }
  }

  void _startHold() {
    if (_holding || _sending || _sent) return;
    setState(() {
      _holding = true;
      _countdown = 1;
    });
    _countdownTimer?.cancel();
    _completionTimer?.cancel();
    _playCountdown(1);
    _countdownTimer = Timer(const Duration(seconds: 1), () {
      if (!_holding || !mounted) return;
      setState(() => _countdown = 2);
      _playCountdown(2);
      _countdownTimer = Timer(const Duration(seconds: 1), () {
        if (!_holding || !mounted) return;
        setState(() => _countdown = 3);
        _playCountdown(3);
        _completionTimer = Timer(const Duration(seconds: 1), () {
          if (!_holding || !mounted) return;
          _playAlert();
          unawaited(_send());
        });
      });
    });
  }

  void _endHold() {
    _countdownTimer?.cancel();
    _completionTimer?.cancel();
    unawaited(_stopAudio());
    if (mounted) {
      setState(() {
        _holding = false;
        _countdown = 0;
      });
    }
  }

  void _playCountdown(int count) {
    final player = _countdownPlayers[count];
    if (player == null) return;
    unawaited(player.resume().catchError((_) => null));
  }

  void _playAlert() {
    unawaited(_alertPlayer.resume().catchError((_) => null));
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.errorText,
      appBar: EmployeeAppBar(
        title: 'SOS',
        centerTitle: true,
        backgroundColor: Colors.transparent,
        foregroundColor: Colors.white,
        leading: IconButton(
          tooltip: 'Close',
          icon: const Icon(Icons.close_rounded, color: Colors.white),
          onPressed: () => Navigator.of(context).maybePop(),
        ),
      ),
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) => SingleChildScrollView(
            padding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.pageHorizontal,
              vertical: AppSpacing.xl,
            ),
            child: ConstrainedBox(
              constraints: BoxConstraints(
                minHeight: (constraints.maxHeight - AppSpacing.xl * 2)
                    .clamp(0.0, double.infinity),
              ),
              child: IntrinsicHeight(
                child: Column(
                  children: [
                    if (_dispatchError != null)
                      Container(
                        width: double.infinity,
                        margin: const EdgeInsets.only(bottom: AppSpacing.lg),
                        padding: const EdgeInsets.all(AppSpacing.md),
                        decoration: BoxDecoration(
                          color: Colors.black.withAlpha(80),
                          borderRadius: AppRadius.borderLg,
                          border:
                              Border.all(color: Colors.white.withAlpha(110)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Text(
                              _dispatchError!,
                              style: AppTypography.small(
                                color: Colors.white,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            const SizedBox(height: AppSpacing.sm),
                            Wrap(
                              spacing: AppSpacing.sm,
                              runSpacing: AppSpacing.sm,
                              children: [
                                FilledButton.icon(
                                  style: FilledButton.styleFrom(
                                    backgroundColor: Colors.white,
                                    foregroundColor: AppColors.errorText,
                                  ),
                                  onPressed: () => dialNumber(
                                      SosActivateScreen.emergencyNumber),
                                  icon:
                                      const Icon(Icons.call_rounded, size: 18),
                                  label: const Text('Call 112'),
                                ),
                                if (_helplinePhone != null &&
                                    _helplinePhone!.isNotEmpty)
                                  OutlinedButton.icon(
                                    style: OutlinedButton.styleFrom(
                                      foregroundColor: Colors.white,
                                      side:
                                          const BorderSide(color: Colors.white),
                                    ),
                                    onPressed: () =>
                                        dialNumber(_helplinePhone!),
                                    icon: const Icon(
                                        Icons.phone_in_talk_rounded,
                                        size: 18),
                                    label:
                                        Text('Call Helpline $_helplineLabel'),
                                  ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    const Spacer(),
                    Semantics(
                      button: true,
                      label: 'Hold for 3 seconds to send an emergency alert',
                      onLongPress: _startHold,
                      child: GestureDetector(
                        onTapDown: (_) => _startHold(),
                        onTapUp: (_) => _endHold(),
                        onTapCancel: _endHold,
                        child: AnimatedScale(
                          scale: _holding ? 0.94 : 1,
                          duration: const Duration(milliseconds: 200),
                          child: const SosSirenBadge(),
                        ),
                      ),
                    ),
                    const SizedBox(height: AppSpacing.xxxl),
                    Text(
                      _sending
                          ? 'Sending emergency SOS alert…'
                          : (_holding
                              ? (_countdown > 0
                                  ? '$_countdown'
                                  : 'Keep holding…')
                              : 'Press and hold for 3 seconds\nto send an emergency alert.'),
                      textAlign: TextAlign.center,
                      style: AppTypography.bodyLarge(
                        color: Colors.white.withAlpha(230),
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const Spacer(),
                    const SizedBox(height: AppSpacing.lg),
                    SizedBox(
                      width: double.infinity,
                      height: 48,
                      child: TextButton(
                        onPressed: () => Navigator.of(context).maybePop(),
                        child: Text(
                          'Cancel',
                          style: AppTypography.button(
                            color: Colors.white.withAlpha(179),
                            fontSize: 14,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
