import 'dart:async';

import 'package:flutter/material.dart';

import '../../../shared/widgets/app_otp_field.dart';
import '../../../shared/widgets/app_primary_button.dart';
import '../../../theme/app_colors.dart';
import '../../../theme/app_radius.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../data/corporate_errors.dart';
import '../data/corporate_models.dart';
import '../logic/corporate_device.dart';
import '../logic/corporate_ets_coordinator.dart';
import '../logic/corporate_timers.dart';
import 'corporate_state_views.dart';

/// No-show reasons offered to the driver; the selected text is sent as the audit reason.
const List<String> kCorporateNoShowReasons = [
  'Employee did not arrive within 5 minutes',
  'Employee not reachable',
  'Employee asked the cab to leave',
  'Other',
];

/// Boarding verification at an arrived pickup (UI-05-04): 5:00 wait countdown from the server
/// arrival time, 4-digit OTP entry, and the no-show action that stays locked for 5 minutes.
class StopBoardingPanel extends StatefulWidget {
  const StopBoardingPanel({
    super.key,
    required this.routeId,
    required this.stop,
    required this.coordinator,
    required this.device,
    required this.onStopUpdated,
  });

  final String routeId;
  final CorporateStop stop;
  final CorporateEtsCoordinator coordinator;
  final CorporateDevice device;

  /// Called after the server confirmed a boarding or a no-show; the parent re-fetches the route.
  final Future<void> Function(String message) onStopUpdated;

  @override
  State<StopBoardingPanel> createState() => _StopBoardingPanelState();
}

class _StopBoardingPanelState extends State<StopBoardingPanel> {
  Timer? _ticker;
  late StopWaitClock _clock;
  String _otp = '';
  int _otpFieldGeneration = 0;
  bool _verifying = false;
  bool _markingNoShow = false;
  bool _autoSheetShownForStop = false;
  bool _sheetOpen = false;
  CorporateError? _otpError;
  CorporateError? _noShowError;

  @override
  void initState() {
    super.initState();
    _clock = _buildClock();
    _ticker = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) return;
      setState(() {});
      _maybeAutoOpenNoShowSheet();
    });
    WidgetsBinding.instance.addPostFrameCallback((_) => _maybeAutoOpenNoShowSheet());
  }

  @override
  void didUpdateWidget(covariant StopBoardingPanel oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.stop.stopId != widget.stop.stopId ||
        oldWidget.stop.actualArrivalTime != widget.stop.actualArrivalTime) {
      _clock = _buildClock();
      _autoSheetShownForStop = false;
      WidgetsBinding.instance.addPostFrameCallback((_) => _maybeAutoOpenNoShowSheet());
    }
  }

  void _maybeAutoOpenNoShowSheet() {
    if (!mounted || _autoSheetShownForStop || _sheetOpen || _verifying || _markingNoShow) {
      return;
    }
    if (_clock.noShowUnlocked(widget.coordinator.now())) {
      _autoSheetShownForStop = true;
      unawaited(_markNoShow(autoTriggered: true));
    }
  }

  StopWaitClock _buildClock() => StopWaitClock(
        // A missing arrival time is treated as "just arrived": the lock never opens early.
        arrivalTime: widget.stop.actualArrivalTime ?? widget.coordinator.now(),
        dwell: Duration(seconds: widget.stop.dwellBufferSeconds),
        serverOffset: widget.coordinator.clockOffsetFor(widget.stop.stopId),
      );

  @override
  void dispose() {
    _ticker?.cancel();
    super.dispose();
  }

  Future<void> _submitOtp() async {
    final code = _otp.trim();
    if (code.length != 4) {
      setState(() => _otpError = CorporateError(CorporateErrorKind.rejected, 'Enter the 4-digit OTP shown in the employee app.'));
      return;
    }
    setState(() {
      _verifying = true;
      _otpError = null;
    });
    try {
      await widget.coordinator.api.verifyOtp(widget.routeId, widget.stop.stopId, code);
      if (!mounted) return;
      setState(() => _verifying = false);
      await widget.onStopUpdated('Boarding verified for ${widget.stop.employeeName ?? 'the employee'}.');
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _verifying = false;
        _otpError = CorporateError.from(e);
        _otp = '';
        _otpFieldGeneration++;
      });
    }
  }

  Future<void> _markNoShow({bool autoTriggered = false}) async {
    if (_sheetOpen || !mounted) return;
    _sheetOpen = true;
    String? reason;
    try {
      reason = await showModalBottomSheet<String>(
        context: context,
        isScrollControlled: true,
        backgroundColor: Colors.transparent,
        builder: (sheetCtx) => CorporateNoShowBottomSheet(
          employeeName: widget.stop.employeeName,
          autoTriggered: autoTriggered,
        ),
      );
    } finally {
      _sheetOpen = false;
    }
    if (reason == null || reason.trim().isEmpty || !mounted) return;
    setState(() {
      _markingNoShow = true;
      _noShowError = null;
    });
    CorporateFix? fix;
    try {
      fix = await widget.device.currentFix();
    } catch (_) {}
    try {
      await widget.coordinator.api.markNoShow(
        widget.routeId,
        widget.stop.stopId,
        reason: reason.trim(),
        lat: fix?.latitude,
        lng: fix?.longitude,
      );
      if (!mounted) return;
      setState(() => _markingNoShow = false);
      await widget.onStopUpdated('No-show recorded. Proceed to the next stop.');
    } catch (e) {
      if (!mounted) return;
      final err = CorporateError.from(e);
      setState(() {
        _markingNoShow = false;
        _noShowError = err;
        final left = err.noShowSecondsRemaining;
        if (left != null) _clock = _clock.reanchored(widget.coordinator.now(), left);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final now = widget.coordinator.now();
    final remaining = _clock.remaining(now);
    final unlocked = _clock.noShowUnlocked(now);
    final busy = _verifying || _markingNoShow;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: AppSpacing.paddingLg,
          decoration: BoxDecoration(
            color: (unlocked ? AppColors.error : AppColors.warning).withValues(alpha: 0.12),
            borderRadius: AppRadius.borderLg,
            border: Border.all(color: (unlocked ? AppColors.error : AppColors.warning).withValues(alpha: 0.5)),
          ),
          child: Column(
            children: [
              Text(
                unlocked ? 'WAIT WINDOW OVER' : 'STOP WAIT TIMER',
                style: AppTypography.micro(color: unlocked ? AppColors.error : AppColors.warningText, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: AppSpacing.xs),
              Text(
                StopWaitClock.format(remaining),
                key: const Key('corporate-wait-countdown'),
                style: AppTypography.display(color: unlocked ? AppColors.error : AppColors.warning, fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: AppSpacing.xs),
              Text(
                unlocked
                    ? 'The employee did not board within 5 minutes. You may mark a no-show.'
                    : 'Wait for the employee. The 5-minute window started when you arrived.',
                textAlign: TextAlign.center,
                style: AppTypography.small(color: CorporateSurface.muted(context)),
                overflow: TextOverflow.visible,
              ),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.lg),
        Text(
          'Enter the boarding OTP from ${widget.stop.employeeName ?? 'the employee'}',
          style: AppTypography.body(color: CorporateSurface.text(context), fontWeight: FontWeight.w600),
          overflow: TextOverflow.visible,
        ),
        const SizedBox(height: AppSpacing.sm),
        AppOtpField(
          key: ValueKey('corporate-otp-${widget.stop.stopId}-$_otpFieldGeneration'),
          length: 4,
          autofocus: false,
          onChanged: (v) => _otp = v,
          onCompleted: (v) => _otp = v,
        ),
        if (_otpError != null) ...[
          const SizedBox(height: AppSpacing.sm),
          Text(
            _otpError!.message,
            key: const Key('corporate-otp-error'),
            style: AppTypography.small(color: AppColors.error, fontWeight: FontWeight.w600),
            overflow: TextOverflow.visible,
          ),
        ],
        const SizedBox(height: AppSpacing.md),
        AppPrimaryButton(
          key: const Key('corporate-otp-submit'),
          text: 'Verify & board',
          icon: Icons.verified_user_rounded,
          height: 56,
          isLoading: _verifying,
          onPressed: busy ? null : _submitOtp,
        ),
        const SizedBox(height: AppSpacing.xl),
        Divider(color: CorporateSurface.border(context)),
        const SizedBox(height: AppSpacing.md),
        AppPrimaryButton(
          key: const Key('corporate-noshow-button'),
          text: unlocked ? 'Mark no-show (employee absent)' : 'No-show unlocks in ${StopWaitClock.format(remaining)}',
          icon: Icons.person_off_rounded,
          variant: AppButtonVariant.danger,
          isLoading: _markingNoShow,
          onPressed: (unlocked && !busy) ? _markNoShow : null,
        ),
        if (_noShowError != null) ...[
          const SizedBox(height: AppSpacing.sm),
          CorporateInlineError(error: _noShowError!, title: 'No-show not recorded'),
        ],
      ],
    );
  }
}

/// Bottom sheet automatically surfaced when the 5-minute boarding countdown expires
/// (or opened manually via the Mark no-show button) to record the driver's no-show reason.
class CorporateNoShowBottomSheet extends StatefulWidget {
  const CorporateNoShowBottomSheet({
    super.key,
    this.employeeName,
    this.autoTriggered = false,
  });

  final String? employeeName;
  final bool autoTriggered;

  @override
  State<CorporateNoShowBottomSheet> createState() => _CorporateNoShowBottomSheetState();
}

class _CorporateNoShowBottomSheetState extends State<CorporateNoShowBottomSheet> {
  String? _selected;
  final TextEditingController _other = TextEditingController();

  @override
  void dispose() {
    _other.dispose();
    super.dispose();
  }

  String? get _reason {
    if (_selected == null) return null;
    if (_selected == 'Other') {
      final t = _other.text.trim();
      return t.length >= 3 ? t : null;
    }
    return _selected;
  }

  @override
  Widget build(BuildContext context) {
    final bottomInset = MediaQuery.of(context).viewInsets.bottom;
    return Material(
      key: const Key('corporate-noshow-bottom-sheet'),
      color: Theme.of(context).colorScheme.surface,
      borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
      clipBehavior: Clip.antiAlias,
      child: Padding(
        padding: EdgeInsets.fromLTRB(20, 14, 20, 20 + bottomInset),
        child: SafeArea(
          top: false,
          child: SingleChildScrollView(
            child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: Container(
                  width: 40,
                  height: 4,
                  decoration: BoxDecoration(
                    color: Colors.grey.shade300,
                    borderRadius: BorderRadius.circular(999),
                  ),
                ),
              ),
              const SizedBox(height: AppSpacing.md),
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: AppColors.error.withValues(alpha: 0.12),
                      borderRadius: AppRadius.borderMd,
                    ),
                    child: const Icon(Icons.timer_off_rounded, color: AppColors.error),
                  ),
                  const SizedBox(width: AppSpacing.md),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          widget.autoTriggered ? '5-Min Waiting Time Over' : 'Confirm No-Show',
                          style: AppTypography.h4(
                            color: CorporateSurface.text(context),
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          '${widget.employeeName ?? 'Employee'} did not board within 5 minutes.',
                          style: AppTypography.small(color: CorporateSurface.muted(context)),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.md),
              Text(
                'Select or write a reason to mark No-Show (their return trip will be cancelled automatically and reported to Corporate):',
                style: AppTypography.small(color: CorporateSurface.muted(context)),
              ),
              const SizedBox(height: AppSpacing.sm),
              RadioGroup<String>(
                groupValue: _selected,
                onChanged: (v) => setState(() => _selected = v),
                child: Column(
                  children: [
                    for (final r in kCorporateNoShowReasons)
                      RadioListTile<String>(
                        key: Key('corporate-noshow-reason-$r'),
                        value: r,
                        title: Text(r),
                        contentPadding: EdgeInsets.zero,
                        dense: true,
                      ),
                  ],
                ),
              ),
              if (_selected == 'Other') ...[
                const SizedBox(height: AppSpacing.xs),
                TextField(
                  key: const Key('corporate-noshow-other'),
                  controller: _other,
                  maxLength: 200,
                  decoration: const InputDecoration(
                    labelText: 'Write reason (min 3 characters)',
                    border: OutlineInputBorder(),
                  ),
                  onChanged: (_) => setState(() {}),
                ),
              ],
              const SizedBox(height: AppSpacing.lg),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      key: const Key('corporate-noshow-keep-waiting'),
                      onPressed: () => Navigator.of(context).pop(),
                      child: const Text('Keep waiting'),
                    ),
                  ),
                  const SizedBox(width: AppSpacing.md),
                  Expanded(
                    flex: 2,
                    child: FilledButton(
                      key: const Key('corporate-noshow-confirm'),
                      style: FilledButton.styleFrom(backgroundColor: AppColors.error),
                      onPressed: _reason == null ? null : () => Navigator.of(context).pop(_reason),
                      child: const Text('Submit No-Show'),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
      ),
    );
  }
}
