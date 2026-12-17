import 'dart:async';

import 'package:flutter/material.dart';

import '../../../theme/app_radius.dart';
import '../../../theme/app_spacing.dart';
import '../../../theme/app_typography.dart';
import '../../../theme/employee_palette.dart';
import '../../maps/map_env.dart';

class LiveWaitCountdown extends StatefulWidget {
  const LiveWaitCountdown({
    super.key,
    required this.initialSeconds,
    this.compact = false,
  });

  final int initialSeconds;
  final bool compact;

  @override
  State<LiveWaitCountdown> createState() => _LiveWaitCountdownState();
}

class _LiveWaitCountdownState extends State<LiveWaitCountdown> {
  late int _remainingSeconds;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _remainingSeconds = widget.initialSeconds < 0 ? 0 : widget.initialSeconds;
    _startTimer();
  }

  @override
  void didUpdateWidget(covariant LiveWaitCountdown oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.initialSeconds != widget.initialSeconds) {
      _remainingSeconds = widget.initialSeconds < 0 ? 0 : widget.initialSeconds;
      if (_remainingSeconds == 0) {
        _timer?.cancel();
        _timer = null;
      } else {
        _startTimer();
      }
    }
  }

  void _startTimer() {
    if (isFlutterTestEnv || _remainingSeconds == 0 || _timer != null) return;
    _timer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted || _remainingSeconds == 0) {
        _timer?.cancel();
        _timer = null;
        return;
      }
      setState(() => _remainingSeconds--);
      if (_remainingSeconds == 0) {
        _timer?.cancel();
        _timer = null;
      }
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final mins = (_remainingSeconds ~/ 60).toString().padLeft(2, '0');
    final secs = (_remainingSeconds % 60).toString().padLeft(2, '0');
    return Container(
      width: widget.compact ? null : double.infinity,
      constraints: widget.compact ? const BoxConstraints(maxWidth: 210) : null,
      padding: EdgeInsets.symmetric(
        horizontal: widget.compact ? AppSpacing.sm : AppSpacing.md,
        vertical: widget.compact ? AppSpacing.xs : AppSpacing.sm,
      ),
      decoration: BoxDecoration(
        color: p.statusWarningContainer,
        borderRadius: AppRadius.borderMd,
      ),
      child: Row(
        mainAxisSize: widget.compact ? MainAxisSize.min : MainAxisSize.max,
        children: [
          Icon(
            Icons.timer_rounded,
            size: 16,
            color: p.statusWarningText,
          ),
          SizedBox(width: widget.compact ? AppSpacing.xs : AppSpacing.sm),
          if (widget.compact)
            Flexible(
              child: Text(
                _remainingSeconds > 0
                    ? 'Waiting Time: $mins:$secs'
                    : 'Wait expired: 00:00',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: AppTypography.caption(
                  color: p.statusWarningText,
                  fontWeight: FontWeight.w700,
                ),
              ),
            )
          else
            Expanded(
              child: Text(
                _remainingSeconds > 0
                    ? 'Waiting time: $mins:$secs remaining'
                    : 'Waiting time expired · 00:00',
                style: AppTypography.caption(
                  color: p.statusWarningText,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
        ],
      ),
    );
  }
}
