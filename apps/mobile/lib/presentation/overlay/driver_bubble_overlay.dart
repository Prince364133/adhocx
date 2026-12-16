import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;
import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_overlay_window/flutter_overlay_window.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:vibration/vibration.dart';
import '../dispatch_overlay/incoming_requirement_bottom_sheet.dart';
import '../../services/offer_dedup_store.dart';
import '../../shared/theme/app_theme.dart';

/// Top-level Entry Point for the Floating Assistive Overlay Window.
/// Runs in a dedicated background Flutter isolate directly on the Android WindowManager.
@pragma("vm:entry-point")
void overlayMain() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(
    MaterialApp(
      debugShowCheckedModeBanner: false,
      theme: AppTheme.lightTheme,
      darkTheme: AppTheme.darkTheme,
      home: const DriverAssistiveBubbleOverlay(),
    ),
  );
}

/// Dynamic Theme Token Helper for the Floating Overlay.
/// Adapts seamlessly between Dark OLED and Clean White / Light modes.
class _OverlayColors {
  final bool isDark;
  const _OverlayColors({required this.isDark});

  Color get surface => isDark ? const Color(0xFF101014) : Colors.white;
  Color get surfaceElevated => isDark ? const Color(0xFF18181B) : const Color(0xFFF4F4F5);
  Color get surfaceCard => isDark ? const Color(0xFF18181B) : const Color(0xFFFAFAFA);
  Color get border => isDark ? const Color(0xFF27272A) : const Color(0xFFE4E4E7);
  Color get borderSubtle => isDark ? const Color(0xFF3F3F46) : const Color(0xFFD4D4D8);
  Color get handle => isDark ? const Color(0xFF3F3F46) : const Color(0xFFD4D4D8);
  Color get textPrimary => isDark ? Colors.white : const Color(0xFF18181B);
  Color get textSecondary => isDark ? const Color(0xFFA1A1AA) : const Color(0xFF71717A);
  Color get textMuted => isDark ? const Color(0xFF71717A) : const Color(0xFFA1A1AA);
  Color get tabUnselected => isDark ? const Color(0xFF18181B) : const Color(0xFFF4F4F5);

  Color get brandPurple => const Color(0xFF5B42F3);
  Color get brandPurpleLight => const Color(0xFF7C68F5);
  Color get onlineGreen => const Color(0xFF22C55E);
  Color get activeTripSky => const Color(0xFF38BDF8);
  Color get warningAmber => const Color(0xFFD97706);
  Color get errorRed => const Color(0xFFDC2626);
  Color get successGreen => const Color(0xFF16A34A);
}

/// Floating Assistive Ball & Live Bottom Sheet for AdhocX Drivers.
class DriverAssistiveBubbleOverlay extends StatefulWidget {
  final Stream<dynamic>? overlayStream;

  const DriverAssistiveBubbleOverlay({super.key, this.overlayStream});

  static const Set<String> _terminalOverlayTypes = {
    'DISMISS_OFFER',
    'OFFER_CANCELLED',
    'OFFER_EXPIRED',
    'OFFER_TAKEN',
    'OFFER_ACCEPTED',
    'OFFER_DECLINED',
    'OFFER_WITHDRAWN',
  };

  /// Determines which overlay message handler branch applies without misclassifying
  /// `DISMISS_OFFER` (which carries `offerId` and no `action`) as an incoming offer.
  static String classifyOverlayMessageAction(Map<String, dynamic> msg) {
    final type = msg['type']?.toString().trim().toUpperCase() ?? '';
    if (_terminalOverlayTypes.contains(type)) return 'DISMISS';
    if (type == 'OFFER_RECEIVED' ||
        type == 'TRIP_OFFER' ||
        (msg.containsKey('offerId') && !msg.containsKey('action'))) {
      return 'INCOMING_OFFER';
    }
    return type;
  }

  @override
  State<DriverAssistiveBubbleOverlay> createState() => _DriverAssistiveBubbleOverlayState();
}

class _DriverAssistiveBubbleOverlayState extends State<DriverAssistiveBubbleOverlay>
    with TickerProviderStateMixin {
  // Method channels for Android overlay control & foreground switching
  static const MethodChannel _foregroundChannel = MethodChannel('com.adhocx.app/foreground');
  static const MethodChannel _overlayChannel = MethodChannel('x-slayer/overlay');
  static const MethodChannel _mainOverlayChannel = MethodChannel('x-slayer/overlay_channel');

  // Sizing Constants (dp)
  static const int bubbleWidth = 72;
  static const int bubbleHeight = 72;
  static const int sheetHeightDefault = 540;
  static const int sheetHeightExpanded = 720;

  // View Mode & Interactive Dragging
  bool _isBottomSheetOpen = false;
  bool _isBallVisible = true;
  bool _isTransitioning = false;
  bool _isLockedUp = false;
  double _dragOffsetY = 0.0;
  bool _isOfferActive = false;
  bool _isClosingOffer = false;
  int _savedBallX = 0;
  int _savedBallY = 150;

  // Dynamic Driver Metadata & Theme (defaults to clean light theme to match app)
  String _driverName = '';
  String _appThemeMode = 'light';
  bool _isFleetDriver = false;

  // State Data
  Map<String, dynamic>? _activeTripData;
  List<Map<String, dynamic>> _availableOffers = [];
  Map<String, dynamic>? _currentOfferData;

  // Animations
  late AnimationController _pulseController;
  late AnimationController _sheetAnimController;
  late Animation<double> _sheetSlideAnim;
  late AnimationController _dragSnapController;
  Animation<double>? _dragSnapAnim;

  StreamSubscription? _overlaySub;
  AudioPlayer? _overlayAudioPlayer;
  Timer? _bottomPinVerifyTimer;

  int get _currentSheetHeight => _isLockedUp ? sheetHeightExpanded : sheetHeightDefault;

  @override
  void initState() {
    super.initState();

    // 1. Pulsing animation for subtle indicators
    _pulseController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1400),
    )..repeat(reverse: true);

    // 2. Smooth slide animation for the bottom sheet
    _sheetAnimController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 260),
    );

    _sheetSlideAnim = CurvedAnimation(
      parent: _sheetAnimController,
      curve: Curves.easeOutCubic,
      reverseCurve: Curves.easeInCubic,
    );

    _dragSnapController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 180),
    );

    // 3. Listen to real-time events and state updates from the Main AdhocX App
    final stream = widget.overlayStream ?? FlutterOverlayWindow.overlayListener;
    _overlaySub = stream.listen(_handleMainAppMessage);

    // 4. Read cached driver name and theme preference from SharedPreferences
    _loadCachedPreferences();

    // 5. Initial positioning: Start as compact ball on the side (150dp from bottom)
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      try {
        await _restoreBallWindow();
        _sendToMainApp({'action': 'REQUEST_STATE_SYNC'});
      } catch (e) {
        debugPrint('⚠️ [Overlay] Post-frame initialization notice: $e');
      }
    });
  }

  /// Fire-and-forget message dispatch from Overlay -> Main App.
  /// CRITICAL: flutter_overlay_window 0.5.0's OverlayService.java forwards messages on
  /// BasicMessageChannel without invoking reply.reply(...), so awaiting shareData() from
  /// the overlay isolate DEADLOCKS forever. Never await shareData() in this isolate.
  void _sendToMainApp(Map<String, dynamic> payload) {
    try {
      unawaited(
        FlutterOverlayWindow.shareData(jsonEncode(payload))
            .timeout(const Duration(milliseconds: 200), onTimeout: () => null)
            .catchError((_) => null),
      );
    } catch (_) {}
  }

  Future<void> _loadCachedPreferences() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.reload();
      final storedTheme = prefs.getString('app_theme_mode');
      final isFleet = prefs.getBool('is_fleet_driver') ?? false;
      final storedUser = prefs.getString('auth_user') ?? prefs.getString('user_profile');
      String? parsedName;
      if (storedUser != null) {
        try {
          final userJson = jsonDecode(storedUser);
          parsedName = userJson['fullName'] ?? userJson['name'];
        } catch (_) {}
      }
      if (mounted) {
        setState(() {
          _appThemeMode = (storedTheme != null && storedTheme.isNotEmpty) ? storedTheme.toLowerCase() : 'light';
          _isFleetDriver = isFleet;
          if (parsedName != null && parsedName.isNotEmpty) _driverName = parsedName;
          if (isFleet && _currentOfferData != null) {
            _currentOfferData = {..._currentOfferData!, 'isFleetDriver': true};
          }
        });
      }
    } catch (_) {}
  }

  /// Reliably updates the WindowManager position across overlay and plugin channels.
  /// (x: 0, y: 0) with Gravity.BOTTOM snaps the window directly against the base.
  Future<void> _updateOverlayPosition(int x, int y) async {
    try {
      await _overlayChannel.invokeMethod('updateOverlayPosition', {'x': x, 'y': y});
    } catch (_) {
      try {
        await _mainOverlayChannel.invokeMethod('moveOverlay', {'x': x, 'y': y});
      } catch (_) {}
    }
  }

  /// Captures the floating ball's current dp coordinates before expanding so
  /// minimizing the bottom sheet returns the ball to where the driver left it.
  Future<void> _captureBallPosition() async {
    try {
      final pos = await _foregroundChannel
          .invokeMethod<dynamic>('getOverlayWindowPosDp')
          .timeout(const Duration(milliseconds: 150));
      if (pos is Map) {
        final x = (pos['x'] as num?)?.round();
        final y = (pos['y'] as num?)?.round();
        if (x != null) _savedBallX = x.clamp(0, 420);
        if (y != null) _savedBallY = y.clamp(24, 520);
        return;
      }
    } catch (_) {}
    try {
      final pos = await FlutterOverlayWindow.getOverlayPosition()
          .timeout(const Duration(milliseconds: 150));
      _savedBallX = pos.x.round().clamp(0, 420);
      _savedBallY = pos.y.round().clamp(24, 520);
    } catch (_) {}
  }

  /// Pins the overlay window flush to the bottom edge with Gravity.BOTTOM and
  /// cancels any pending tray animation from OverlayService so it can never float.
  Future<void> _pinBottomSheetWindow(int heightDp) async {
    _bottomPinVerifyTimer?.cancel();
    bool pinnedNatively = false;
    try {
      final res = await _foregroundChannel
          .invokeMethod<bool>('pinOverlayToBottom', {
            'widthDp': -1,
            'heightDp': heightDp,
            'enableDrag': false,
          })
          .timeout(const Duration(milliseconds: 300));
      pinnedNatively = res == true;
    } catch (_) {}

    if (!pinnedNatively) {
      await _updateOverlayPosition(0, 0);
      await FlutterOverlayWindow.resizeOverlay(
        WindowSize.matchParent,
        heightDp,
        false,
      );
      await _updateOverlayPosition(0, 0);
    }

    // Re-verify bottom gravity attachment after any queued platform layout pass.
    _bottomPinVerifyTimer = Timer(const Duration(milliseconds: 120), () {
      if (!mounted || (!_isBottomSheetOpen && !_isOfferActive)) return;
      unawaited(_ensureBottomPinned(heightDp));
    });
  }

  Future<void> _ensureBottomPinned(int heightDp) async {
    try {
      final res = await _foregroundChannel
          .invokeMethod<bool>('pinOverlayToBottom', {
            'widthDp': -1,
            'heightDp': heightDp,
            'enableDrag': false,
          })
          .timeout(const Duration(milliseconds: 250));
      if (res == true) return;
    } catch (_) {}
    await _updateOverlayPosition(0, 0);
  }

  /// Restores the compact draggable floating assistive ball.
  Future<bool> _restoreBallWindow() async {
    _bottomPinVerifyTimer?.cancel();
    try {
      final res = await _foregroundChannel
          .invokeMethod<bool>('restoreOverlayBall', {
            'widthDp': bubbleWidth,
            'heightDp': bubbleHeight,
            'xDp': _savedBallX,
            'yDp': _savedBallY,
          })
          .timeout(const Duration(milliseconds: 350));
      if (res == true) return true;
    } catch (_) {}

    try {
      await _updateOverlayPosition(_savedBallX, _savedBallY)
          .timeout(const Duration(milliseconds: 350));
      final resized = await FlutterOverlayWindow.resizeOverlay(
        bubbleWidth,
        bubbleHeight,
        true,
      ).timeout(const Duration(milliseconds: 500));
      return resized == true;
    } catch (_) {
      return false;
    }
  }

  void _animateDragOffsetTo(double target) {
    _dragSnapController.stop();
    final start = _dragOffsetY;
    _dragSnapAnim = Tween<double>(begin: start, end: target).animate(
      CurvedAnimation(parent: _dragSnapController, curve: Curves.easeOutCubic),
    )..addListener(() {
        if (!mounted) return;
        setState(() {
          _dragOffsetY = _dragSnapAnim?.value ?? target;
        });
      });
    _dragSnapController.forward(from: 0.0);
  }

  void _handleMainAppMessage(dynamic data) {
    if (data == null) return;
    try {
      Map<String, dynamic> msg;
      if (data is Map<String, dynamic>) {
        msg = data;
      } else if (data is Map) {
        msg = Map<String, dynamic>.from(data);
      } else {
        msg = jsonDecode(data.toString()) as Map<String, dynamic>;
      }

      final type = msg['type']?.toString();

      // Extract synced driver name and theme mode if present
      if (msg['driverName'] != null) {
        final dName = msg['driverName'].toString().trim();
        if (dName.isNotEmpty && _driverName != dName) {
          setState(() => _driverName = dName);
        }
      }
      if (msg['themeMode'] != null) {
        final tMode = msg['themeMode'].toString().trim().toLowerCase();
        if (tMode.isNotEmpty && _appThemeMode != tMode) {
          setState(() => _appThemeMode = tMode);
        }
      }
      if (msg['isFleetDriver'] == true || msg['isFleetDriver']?.toString() == 'true') {
        _isFleetDriver = true;
        if (_currentOfferData != null) {
          setState(() {
            _currentOfferData = {..._currentOfferData!, 'isFleetDriver': true};
          });
        }
      }

      final classified = DriverAssistiveBubbleOverlay.classifyOverlayMessageAction(msg);
      if (classified == 'DISMISS') {
        _dismissOfferLocally();
      } else if (classified == 'INCOMING_OFFER') {
        final effectiveFleet = _isFleetDriver ||
            msg['isFleetDriver'] == true ||
            msg['isFleetDriver']?.toString() == 'true';
        final enriched = <String, dynamic>{
          ...msg,
          if (effectiveFleet) 'isFleetDriver': true,
        };
        _triggerIncomingOffer(enriched);
      } else if (type == 'ACTIVE_TRIP_UPDATE') {
        _handleActiveTripUpdate(msg['trip']);
      } else if (type == 'TRIP_COMPLETED' || type == 'TRIP_CANCELLED') {
        _clearActiveTrip();
      } else if (type == 'OFFERS_LIST_UPDATE') {
        final rawList = msg['offers'] as List<dynamic>? ?? [];
        setState(() {
          _availableOffers = rawList.map((o) => Map<String, dynamic>.from(o as Map)).toList();
        });
      } else if (type == 'APP_OPENED_COLLAPSE_SHEET') {
        if (_isBottomSheetOpen && !_isOfferActive) {
          unawaited(_closeBottomSheet());
        }
      }
    } catch (e) {
      debugPrint('⚠️ [Overlay] Error parsing incoming message: $e');
    }
  }

  void _handleActiveTripUpdate(dynamic tripData) {
    if (tripData == null) {
      _clearActiveTrip();
      return;
    }
    setState(() {
      if (tripData is Map<String, dynamic>) {
        _activeTripData = tripData;
      } else if (tripData is Map) {
        _activeTripData = Map<String, dynamic>.from(tripData);
      }
    });
  }

  void _clearActiveTrip() {
    setState(() {
      _activeTripData = null;
    });
  }

  /// Auto-opens the Bottom Sheet into the 30-Second Countdown Dispatch Offer View
  Future<void> _triggerIncomingOffer(Map<String, dynamic> offerData) async {
    final incomingOfferId = (offerData['id'] ?? offerData['offerId'])?.toString();
    if (incomingOfferId != null &&
        incomingOfferId.isNotEmpty &&
        await OfferDedupStore.isClosed(incomingOfferId)) {
      return;
    }
    if (_isOfferActive && incomingOfferId != null &&
        incomingOfferId == (_currentOfferData?['id'] ?? _currentOfferData?['offerId'])?.toString()) {
      return;
    }
    final isFleet = _isFleetDriver ||
        await OfferDedupStore.isFleetDriverCached() ||
        offerData['isFleetDriver'] == true ||
        offerData['isFleetDriver']?.toString() == 'true';
    final effectiveOfferData = <String, dynamic>{
      ...offerData,
      if (isFleet) 'isFleetDriver': true,
    };

    setState(() {
      _isFleetDriver = isFleet;
      _currentOfferData = effectiveOfferData;
      _isOfferActive = true;
      _isBallVisible = false;
      _dragOffsetY = 0.0;
    });

    // 1. Expand overlay to full-width Bottom Sheet attached flush to the base (x:0, y:0)
    try {
      await _pinBottomSheetWindow(_currentSheetHeight);
      _sheetAnimController.forward(from: 0.0);
    } catch (_) {}

    // 2. Start repeating hardware vibration
    try {
      final hasVib = await Vibration.hasVibrator();
      if (hasVib == true) {
        await Vibration.vibrate(
          pattern: [0, 800, 400, 800, 400],
          repeat: 0,
        );
      }
    } catch (_) {}

    // 3. Start looping alert siren
    try {
      _overlayAudioPlayer ??= AudioPlayer();
      await _overlayAudioPlayer?.stop();
      await _overlayAudioPlayer?.setReleaseMode(ReleaseMode.loop);
      await _overlayAudioPlayer?.setVolume(1.0);
      await _overlayAudioPlayer?.play(AssetSource('sounds/dispatch_alert.wav'));
    } catch (e) {
      debugPrint('⚠️ [Overlay] Audio playback notice: $e');
    }

  }

  Future<void> _dismissOfferLocally({bool instant = false}) async {
    // 1. Stop vibration & siren immediately without blocking dismissal
    unawaited(Vibration.cancel().catchError((_) {}));
    try {
      final player = _overlayAudioPlayer;
      if (player != null) {
        unawaited(player.stop().catchError((_) {}));
      }
    } catch (_) {}

    if (instant) {
      _sheetAnimController.value = 0.0;
    } else {
      try {
        await _sheetAnimController
            .reverse()
            .timeout(const Duration(milliseconds: 280));
      } catch (_) {
        _sheetAnimController.value = 0.0;
      }
    }

    if (mounted) {
      setState(() {
        _isOfferActive = false;
        _currentOfferData = null;
        _isBottomSheetOpen = false;
        _isLockedUp = false;
        _dragOffsetY = 0.0;
        _isBallVisible = true;
      });
    } else {
      _isOfferActive = false;
      _currentOfferData = null;
      _isBottomSheetOpen = false;
      _isLockedUp = false;
      _dragOffsetY = 0.0;
      _isBallVisible = true;
    }

    // 2. Immediately collapse the full-width bottom sheet window back to the compact draggable ball.
    // Fail-safe: if resizeOverlay fails or times out, stop OverlayService so it can NEVER lock the screen.
    final collapsed = await _restoreBallWindow();

    if (!collapsed) {
      try {
        await _foregroundChannel
            .invokeMethod('closeOverlayService')
            .timeout(const Duration(milliseconds: 400));
      } catch (_) {
        try {
          await FlutterOverlayWindow.closeOverlay()
              .timeout(const Duration(milliseconds: 400));
        } catch (_) {}
      }
    }
  }

  Future<void> _finishOverlayOffer(String outcome) async {
    if (_isClosingOffer) return;
    _isClosingOffer = true;

    try {
      final offerId = (_currentOfferData?['id'] ?? _currentOfferData?['offerId'])?.toString();
      if (offerId != null && offerId.isNotEmpty) {
        await OfferDedupStore.markClosed(offerId);
      }

      // 1. Instantly close and collapse the bottom sheet FIRST so the screen is never blocked
      await _dismissOfferLocally(
        instant: outcome == 'accepted' || outcome == 'declined' || outcome == 'dismissed',
      );

      // 2. Fire-and-forget sync to the main app isolate (NEVER await shareData here!)
      if (offerId != null && offerId.isNotEmpty) {
        _sendToMainApp({
          'action': 'OFFER_ACTION_COMPLETED',
          'offerId': offerId,
          'outcome': outcome,
        });
      }

      // 3. On Accept, immediately launch / bring the main AdhocX app to the foreground
      if (outcome == 'accepted') {
        await _bringAppToFront(acceptedOfferId: offerId);
      }
    } finally {
      _isClosingOffer = false;
    }
  }

  Future<void> _bringAppToFront({String? acceptedOfferId}) async {
    if (_isBottomSheetOpen && !_isOfferActive) {
      unawaited(_closeBottomSheet());
    }
    var launched = false;

    // 1. Primary path: Native MainActivity foreground channel (works even when backgrounded)
    try {
      final res = await _foregroundChannel
          .invokeMethod('bringToFront')
          .timeout(const Duration(milliseconds: 400));
      launched = res == true;
    } catch (e) {
      debugPrint('⚠️ [Foreground Channel] Primary bringToFront unavailable: $e');
    }

    // 2. Bulletproof fallback: Custom Android deep link intent (works even if MainActivity was killed)
    if (!launched) {
      try {
        final query = acceptedOfferId != null && acceptedOfferId.isNotEmpty
            ? '?action=trip_accepted&offerId=${Uri.encodeComponent(acceptedOfferId)}'
            : '?action=open';
        final deepLink = Uri.parse('adhocx://open$query');
        launched = await launchUrl(deepLink, mode: LaunchMode.externalApplication)
            .timeout(const Duration(milliseconds: 600));
      } catch (e) {
        debugPrint('⚠️ [Overlay] Deep link bringToFront fallback failed: $e');
      }
    }

    // 3. Backup signal to main app isolate if alive
    _sendToMainApp({'action': 'BRING_APP_TO_FRONT'});
  }

  /// Opens the Bottom Sheet over other apps, attached flush to the base
  Future<void> _openBottomSheet() async {
    if (_isTransitioning || _isBottomSheetOpen) return;
    _isTransitioning = true;
    HapticFeedback.lightImpact();

    await _captureBallPosition();

    // 1. Smoothly fade out the assistive ball
    if (mounted) {
      setState(() => _isBallVisible = false);
    }
    await Future.delayed(const Duration(milliseconds: 90));

    try {
      // 2. Pin to base (Gravity.BOTTOM, x: 0, y: 0) and expand overlay to full width and sheet height
      await _pinBottomSheetWindow(_currentSheetHeight);

      // 3. Switch to bottom sheet view and trigger smooth slide-up animation
      if (mounted) {
        setState(() {
          _isBottomSheetOpen = true;
          _dragOffsetY = 0.0;
        });
        await _sheetAnimController.forward(from: 0.0);
        // 4. Request sync with latest trip and available offers
        _sendToMainApp({'action': 'REQUEST_STATE_SYNC'});
      }
    } catch (e) {
      debugPrint('⚠️ [Overlay] Error opening bottom sheet: $e');
      if (mounted) {
        setState(() {
          _isBottomSheetOpen = false;
          _isBallVisible = true;
        });
      }
    } finally {
      if (mounted) setState(() => _isTransitioning = false);
    }
  }

  /// Collapses Bottom Sheet smoothly back to the draggable Assistive Ball
  Future<void> _closeBottomSheet({bool fromDrag = false}) async {
    if (_isTransitioning || !_isBottomSheetOpen) return;
    _isTransitioning = true;
    _bottomPinVerifyTimer?.cancel();
    _dragSnapController.stop();
    HapticFeedback.lightImpact();

    try {
      // 1. Smoothly slide the bottom sheet down off-screen with gravity acceleration
      try {
        if (fromDrag && _dragOffsetY > 0) {
          final sheetH = _currentSheetHeight.toDouble();
          final currentVisualOffset =
              (1.0 - _sheetAnimController.value) * sheetH + _dragOffsetY;
          final normalizedProgress = (1.0 - (currentVisualOffset / sheetH)).clamp(0.0, 1.0);
          _sheetAnimController.value = normalizedProgress;
          if (mounted) {
            setState(() => _dragOffsetY = 0.0);
          } else {
            _dragOffsetY = 0.0;
          }
          await _sheetAnimController.animateTo(
            0.0,
            duration: Duration(milliseconds: (220 * normalizedProgress).round().clamp(90, 220)),
            curve: Curves.easeInCubic,
          );
        } else {
          await _sheetAnimController.reverse();
        }
      } catch (_) {}

      // 2. Return to draggable bubble on the side edge
      await _restoreBallWindow();

      // 3. Switch back to ball and smoothly fade it in
      if (mounted) {
        setState(() {
          _isBottomSheetOpen = false;
          _isLockedUp = false;
          _dragOffsetY = 0.0;
          _isBallVisible = true;
        });
      }
    } catch (e) {
      debugPrint('⚠️ [Overlay] Error closing bottom sheet: $e');
      if (mounted) {
        setState(() {
          _isBottomSheetOpen = false;
          _isBallVisible = true;
        });
      }
    } finally {
      if (mounted) setState(() => _isTransitioning = false);
    }
  }

  /// Pull down to refresh handler for Ongoing & Coming rides
  Future<void> _handlePullToRefresh() async {
    HapticFeedback.lightImpact();
    _sendToMainApp({'action': 'REQUEST_STATE_SYNC'});
    await Future.delayed(const Duration(milliseconds: 700));
  }

  Future<void> _launchGoogleMapsNavigation() async {
    final trip = _activeTripData;
    if (trip == null) return;

    final status = trip['status']?.toString().toUpperCase();
    final isEnRouteToDrop = status == 'STARTED' || status == 'IN_PROGRESS';

    double? targetLat;
    double? targetLng;

    if (isEnRouteToDrop) {
      targetLat = (trip['dropLocation']?['latitude'] as num?)?.toDouble() ??
          (trip['dropLat'] as num?)?.toDouble();
      targetLng = (trip['dropLocation']?['longitude'] as num?)?.toDouble() ??
          (trip['dropLng'] as num?)?.toDouble();
    } else {
      targetLat = (trip['pickupLocation']?['latitude'] as num?)?.toDouble() ??
          (trip['pickupLat'] as num?)?.toDouble();
      targetLng = (trip['pickupLocation']?['longitude'] as num?)?.toDouble() ??
          (trip['pickupLng'] as num?)?.toDouble();
    }

    if (targetLat != null && targetLng != null) {
      final googleMapsNavUri = Uri.parse('google.navigation:q=$targetLat,$targetLng&mode=d');
      final webFallbackUri =
          Uri.parse('https://www.google.com/maps/dir/?api=1&destination=$targetLat,$targetLng');

      if (await canLaunchUrl(googleMapsNavUri)) {
        await launchUrl(googleMapsNavUri, mode: LaunchMode.externalApplication);
      } else {
        await launchUrl(webFallbackUri, mode: LaunchMode.externalApplication);
      }
    }
  }

  Future<void> _callPassenger(String? phone) async {
    if (phone == null || phone.isEmpty) return;
    final uri = Uri.parse('tel:$phone');
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  bool _computeIsDark(BuildContext context) {
    if (_appThemeMode == 'dark') return true;
    if (_appThemeMode == 'light') return false;
    if (_appThemeMode == 'system') {
      return MediaQuery.maybeOf(context)?.platformBrightness == Brightness.dark;
    }
    return false;
  }

  @override
  void dispose() {
    _bottomPinVerifyTimer?.cancel();
    _overlaySub?.cancel();
    _pulseController.dispose();
    _sheetAnimController.dispose();
    _dragSnapController.dispose();
    try {
      Vibration.cancel();
    } catch (_) {}
    try {
      _overlayAudioPlayer?.stop();
      _overlayAudioPlayer?.dispose();
    } catch (_) {}
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = _OverlayColors(isDark: _computeIsDark(context));

    return Material(
      color: Colors.transparent,
      child: _isOfferActive
          ? _buildIncomingOfferCard()
          : (_isBottomSheetOpen ? _buildLiveBottomSheet(colors) : _buildAssistiveBall()),
    );
  }

  // ===========================================================================
  // 1. COMPACT FLOATING ASSISTIVE BALL (CLEAN APP ICON • NO GREEN BORDER RING)
  // ===========================================================================
  Widget _buildAssistiveBall() {
    final hasActiveTrip = _activeTripData != null;
    final offerCount = _availableOffers.length;
    final statusColor = hasActiveTrip ? const Color(0xFF38BDF8) : const Color(0xFF22C55E);

    return AnimatedOpacity(
      duration: const Duration(milliseconds: 140),
      curve: Curves.easeInOut,
      opacity: _isBallVisible ? 1.0 : 0.0,
      child: Center(
        child: GestureDetector(
          onTap: _openBottomSheet,
          child: Container(
            width: 64,
            height: 64,
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(18),
              boxShadow: [
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.22),
                  blurRadius: 10,
                  spreadRadius: 1,
                  offset: const Offset(0, 4),
                ),
              ],
            ),
            child: Stack(
              clipBehavior: Clip.none,
              alignment: Alignment.center,
              children: [
                // Pure Official App Icon as the Floating Bubble (Clean centered in white card)
                ClipRRect(
                  borderRadius: BorderRadius.circular(14),
                  child: Padding(
                    padding: const EdgeInsets.all(7.0),
                    child: Image.asset(
                      'assets/images/adhocx_icon.png',
                      width: 50,
                      height: 50,
                      fit: BoxFit.contain,
                    ),
                  ),
                ),

                // Discrete Status Indicator Pip (Top-Right)
                Positioned(
                  top: -2,
                  right: -2,
                  child: Container(
                    width: 14,
                    height: 14,
                    decoration: BoxDecoration(
                      color: statusColor,
                      shape: BoxShape.circle,
                      border: Border.all(color: Colors.white, width: 2.2),
                      boxShadow: [
                        BoxShadow(
                          color: statusColor.withValues(alpha: 0.65),
                          blurRadius: 5,
                          spreadRadius: 1,
                        ),
                      ],
                    ),
                  ),
                ),

                // Offer Count Notification Badge (When opportunities are waiting)
                if (offerCount > 0 && !hasActiveTrip)
                  Positioned(
                    top: -4,
                    right: -4,
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: const Color(0xFFD97706), // AdhocX Warning Amber
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: Colors.white, width: 1.5),
                        boxShadow: [
                          BoxShadow(
                            color: const Color(0xFFD97706).withValues(alpha: 0.6),
                            blurRadius: 6,
                            spreadRadius: 1,
                          ),
                        ],
                      ),
                      child: Text(
                        '$offerCount',
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 10,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  // ===========================================================================
  // 2. LIVE BOTTOM SHEET (ATTACHED TO BASE • DRAG DOWN TO CLOSE • DRAG UP TO LOCK)
  // ===========================================================================
  Widget _buildLiveBottomSheet(_OverlayColors colors) {
    final hasActiveTrip = _activeTripData != null;
    final availableHeight = MediaQuery.of(context).size.height;
    final effectiveHeight = availableHeight > 0
        ? math.min(_currentSheetHeight.toDouble(), availableHeight)
        : _currentSheetHeight.toDouble();

    return Align(
      alignment: Alignment.bottomCenter,
      child: AnimatedBuilder(
        animation: _sheetSlideAnim,
        builder: (context, child) {
          final slideOffset = (1.0 - _sheetSlideAnim.value) * effectiveHeight;
          final interactiveOffset = _dragOffsetY > 0 ? _dragOffsetY : 0.0;
          return Transform.translate(
            offset: Offset(0, slideOffset + interactiveOffset),
            child: child,
          );
        },
        child: Container(
          width: double.infinity,
          height: effectiveHeight,
          decoration: BoxDecoration(
            color: colors.surface,
            borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
            border: Border(
              top: BorderSide(color: colors.border, width: 1.5),
              left: BorderSide(color: colors.border, width: 1.0),
              right: BorderSide(color: colors.border, width: 1.0),
            ),
            boxShadow: [
              BoxShadow(
                color: colors.isDark ? Colors.black87 : Colors.black26,
                blurRadius: 32,
                spreadRadius: 2,
                offset: const Offset(0, -8),
              ),
            ],
          ),
          child: SafeArea(
            top: false,
            bottom: true,
            child: Column(
              children: [
                // Top Drag Handle + Header Row (Drag down anywhere on top area to slide down)
                GestureDetector(
                  behavior: HitTestBehavior.translucent,
                  onVerticalDragStart: (_) {
                    _dragSnapController.stop();
                  },
                  onVerticalDragUpdate: (details) {
                    final dy = details.delta.dy;
                    setState(() {
                      final next = _dragOffsetY + (dy < 0 && _isLockedUp ? dy * 0.25 : dy);
                      _dragOffsetY = next.clamp(-90.0, effectiveHeight);
                    });
                  },
                  onVerticalDragEnd: (details) async {
                    final velocity = details.primaryVelocity ?? 0.0;
                    if (_isLockedUp && (_dragOffsetY > 180 || velocity > 900)) {
                      // Strong fling or deep drag down from expanded -> slide all the way down
                      await _closeBottomSheet(fromDrag: true);
                    } else if (_dragOffsetY > 65 || velocity > 250) {
                      // Dragged down -> if locked up, drop to default; if default, slide down & close!
                      if (_isLockedUp) {
                        HapticFeedback.selectionClick();
                        setState(() {
                          _isLockedUp = false;
                        });
                        _animateDragOffsetTo(0.0);
                        await _pinBottomSheetWindow(sheetHeightDefault);
                      } else {
                        await _closeBottomSheet(fromDrag: true);
                      }
                    } else if (_dragOffsetY < -45 || velocity < -250) {
                      // Dragged up -> lock up expanded!
                      if (!_isLockedUp) {
                        HapticFeedback.mediumImpact();
                        setState(() {
                          _isLockedUp = true;
                        });
                        _animateDragOffsetTo(0.0);
                        await _pinBottomSheetWindow(sheetHeightExpanded);
                      } else {
                        _animateDragOffsetTo(0.0);
                      }
                    } else {
                      // Gravity spring back to bottom anchor
                      _animateDragOffsetTo(0.0);
                    }
                  },
                  onVerticalDragCancel: () {
                    if (_dragOffsetY != 0.0) {
                      _animateDragOffsetTo(0.0);
                    }
                  },
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.symmetric(vertical: 10),
                        alignment: Alignment.center,
                        child: Container(
                          width: 44,
                          height: 5,
                          decoration: BoxDecoration(
                            color: colors.handle,
                            borderRadius: BorderRadius.circular(3),
                          ),
                        ),
                      ),
                      // Header Row: Brand Icon, Online Pip, Driver Name, Open In App & Controls
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 16),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            // Driver Info (Tap opens main app)
                            Expanded(
                              child: GestureDetector(
                                behavior: HitTestBehavior.opaque,
                                onTap: _bringAppToFront,
                                child: Row(
                                  children: [
                                    ClipRRect(
                                      borderRadius: BorderRadius.circular(6),
                                      child: Image.asset(
                                        'assets/images/adhocx_icon.png',
                                        width: 24,
                                        height: 24,
                                        fit: BoxFit.contain,
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    // Online Indicator Dot
                                    Container(
                                      width: 8,
                                      height: 8,
                                      decoration: BoxDecoration(
                                        color: hasActiveTrip ? colors.activeTripSky : colors.onlineGreen,
                                        shape: BoxShape.circle,
                                        boxShadow: [
                                          BoxShadow(
                                            color: (hasActiveTrip
                                                    ? colors.activeTripSky
                                                    : colors.onlineGreen)
                                                .withValues(alpha: 0.6),
                                            blurRadius: 5,
                                            spreadRadius: 1.5,
                                          ),
                                        ],
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    // Driver Name
                                    Flexible(
                                      child: Text(
                                        _driverName.isNotEmpty
                                            ? _driverName
                                            : (hasActiveTrip ? 'Active Trip' : 'Online'),
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(
                                          color: colors.textPrimary,
                                          fontSize: 14,
                                          fontWeight: FontWeight.bold,
                                          letterSpacing: 0.2,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                            Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                // Open App in Foreground
                                IconButton(
                                  tooltip: 'Open AdhocX App',
                                  icon: Icon(Icons.open_in_new_rounded,
                                      color: colors.textSecondary, size: 20),
                                  onPressed: _bringAppToFront,
                                ),
                                // Minimize to Floating Ball
                                IconButton(
                                  tooltip: 'Minimize to Ball',
                                  icon: Icon(Icons.keyboard_arrow_down_rounded,
                                      color: colors.textSecondary, size: 26),
                                  onPressed: _closeBottomSheet,
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),

                const SizedBox(height: 6),

                // Main Content (Ongoing Ride View / Empty State with Pull to Refresh)
                Expanded(
                  child: _buildOngoingRideTab(colors),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  // ===========================================================================
  // TAB 1: ONGOING RIDE VIEW (PULL DOWN TO REFRESH • THEME AWARE)
  // ===========================================================================
  Widget _buildOngoingRideTab(_OverlayColors colors) {
    final trip = _activeTripData;
    if (trip == null) {
      return RefreshIndicator(
        color: colors.brandPurple,
        backgroundColor: colors.surfaceElevated,
        onRefresh: _handlePullToRefresh,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
          padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 36),
          children: [
            Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 58,
                    height: 58,
                    decoration: BoxDecoration(
                      color: colors.surfaceElevated,
                      shape: BoxShape.circle,
                      border: Border.all(color: colors.border),
                    ),
                    child: Icon(Icons.directions_car_filled_rounded,
                        color: colors.textMuted, size: 28),
                  ),
                  const SizedBox(height: 14),
                  Text(
                    'No Active Ongoing Ride',
                    style: TextStyle(
                        color: colors.textPrimary, fontSize: 16, fontWeight: FontWeight.bold),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'When you accept a trip, live route navigation, passenger contact, and start OTP will appear here.\nPull down to check for updates.',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: colors.textSecondary, fontSize: 12),
                  ),
                ],
              ),
            ),
          ],
        ),
      );
    }

    final status = trip['status']?.toString().toUpperCase() ?? 'ASSIGNED';
    final rider =
        trip['user']?['name'] ?? trip['userName'] ?? trip['requesterName'] ?? 'Corporate Rider';
    final riderPhone =
        trip['user']?['phone'] ?? trip['phone'] ?? trip['requesterPhone']?.toString();
    final otp = trip['otp']?.toString() ?? trip['startOtp']?.toString();
    final isEnRouteToDrop = status == 'STARTED' || status == 'IN_PROGRESS';
    final isArrived = status == 'ARRIVED';
    final pickupAddress =
        (trip['pickupLocation']?['address'] ?? trip['pickupAddress'] ?? 'Pickup point').toString();
    final dropAddress =
        (trip['dropLocation']?['address'] ?? trip['dropAddress'] ?? 'Drop destination').toString();
    final tripId = trip['id'] ?? trip['tripId'];

    Color statusBadgeColor = colors.warningAmber;
    String statusText = 'ON THE WAY TO PICKUP';
    if (isArrived) {
      statusBadgeColor = const Color(0xFF0284C7); // Info Sky Blue
      statusText = 'ARRIVED AT PICKUP LOCATION';
    } else if (isEnRouteToDrop) {
      statusBadgeColor = colors.successGreen;
      statusText = 'RIDE IN PROGRESS TO DROP';
    }

    return RefreshIndicator(
      color: colors.brandPurple,
      backgroundColor: colors.surfaceElevated,
      onRefresh: _handlePullToRefresh,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
        children: [
          // Status Chip & Trip ID
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: statusBadgeColor.withValues(alpha: 0.15),
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: statusBadgeColor.withValues(alpha: 0.4)),
                ),
                child: Text(
                  statusText,
                  style: TextStyle(
                    color: statusBadgeColor,
                    fontSize: 10,
                    fontWeight: FontWeight.bold,
                    letterSpacing: 0.5,
                  ),
                ),
              ),
              if (tripId != null)
                Text(
                  '#${tripId.toString().substring(0, tripId.toString().length > 6 ? 6 : tripId.toString().length)}',
                  style: TextStyle(color: colors.textMuted, fontSize: 11),
                ),
            ],
          ),

          const SizedBox(height: 10),

          // Passenger Info Card
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: colors.surfaceCard,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: colors.border),
            ),
            child: Row(
              children: [
                Container(
                  width: 40,
                  height: 40,
                  decoration: BoxDecoration(
                    color: colors.brandPurple.withValues(alpha: 0.15),
                    shape: BoxShape.circle,
                  ),
                  child: Icon(Icons.person_rounded, color: colors.brandPurpleLight, size: 22),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        rider.toString(),
                        style: TextStyle(
                            color: colors.textPrimary, fontWeight: FontWeight.bold, fontSize: 14),
                      ),
                      Text(
                        'Corporate Verified Passenger',
                        style: TextStyle(color: colors.textSecondary, fontSize: 11),
                      ),
                    ],
                  ),
                ),
                if (riderPhone != null && riderPhone.isNotEmpty)
                  IconButton(
                    onPressed: () => _callPassenger(riderPhone),
                    icon: Icon(Icons.phone_rounded, color: colors.onlineGreen),
                    style: IconButton.styleFrom(
                      backgroundColor: colors.onlineGreen.withValues(alpha: 0.15),
                    ),
                  ),
              ],
            ),
          ),

          const SizedBox(height: 10),

          // Start OTP Callout (If trip has not started yet)
          if (otp != null && !isEnRouteToDrop)
            Container(
              margin: const EdgeInsets.only(bottom: 10),
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              decoration: BoxDecoration(
                color: colors.onlineGreen.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: colors.onlineGreen, width: 1.5),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Row(
                    children: [
                      Icon(Icons.key_rounded, color: colors.onlineGreen, size: 18),
                      const SizedBox(width: 8),
                      Text(
                        'START RIDE OTP:',
                        style: TextStyle(
                            color: colors.onlineGreen, fontWeight: FontWeight.bold, fontSize: 12),
                      ),
                    ],
                  ),
                  Text(
                    otp,
                    style: TextStyle(
                      color: colors.onlineGreen,
                      fontSize: 18,
                      fontWeight: FontWeight.w900,
                      letterSpacing: 2.0,
                    ),
                  ),
                ],
              ),
            ),

          // Route Details Card
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: colors.surfaceCard,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: colors.border),
            ),
            child: Column(
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Padding(
                      padding: const EdgeInsets.only(top: 2),
                      child: Icon(Icons.circle, color: colors.onlineGreen, size: 12),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'PICKUP',
                            style: TextStyle(
                                color: colors.textMuted, fontSize: 10, fontWeight: FontWeight.bold),
                          ),
                          Text(
                            pickupAddress,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                                color: colors.textPrimary,
                                fontSize: 12,
                                fontWeight: FontWeight.w500),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                Padding(
                  padding: const EdgeInsets.only(left: 5, top: 4, bottom: 4),
                  child: Align(
                    alignment: Alignment.centerLeft,
                    child: Container(
                      width: 2,
                      height: 16,
                      color: colors.borderSubtle,
                    ),
                  ),
                ),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Padding(
                      padding: const EdgeInsets.only(top: 2),
                      child: Icon(Icons.location_on, color: colors.errorRed, size: 14),
                    ),
                    const SizedBox(width: 9),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'DROP OFF',
                            style: TextStyle(
                                color: colors.textMuted, fontSize: 10, fontWeight: FontWeight.bold),
                          ),
                          Text(
                            dropAddress,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                                color: colors.textSecondary,
                                fontSize: 12,
                                fontWeight: FontWeight.w500),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),

          const SizedBox(height: 14),

          // Action Buttons: GOOGLE MAPS NAVIGATION & OPEN APP
          Row(
            children: [
              Expanded(
                flex: 3,
                child: ElevatedButton.icon(
                  onPressed: _launchGoogleMapsNavigation,
                  icon: const Icon(Icons.navigation_rounded, size: 16),
                  label: const Text('GOOGLE MAPS NAV',
                      style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12)),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: colors.brandPurple,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    elevation: 3,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                flex: 2,
                child: OutlinedButton.icon(
                  onPressed: () {
                    _sendToMainApp({
                      'action': 'OPEN_TRIP_IN_APP',
                      'tripId': tripId?.toString(),
                    });
                    _bringAppToFront();
                  },
                  icon: const Icon(Icons.open_in_new_rounded, size: 14),
                  label: const Text('OPEN APP',
                      style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12)),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: colors.textPrimary,
                    side: BorderSide(color: colors.borderSubtle, width: 1.5),
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
        ],
      ),
    );
  }

  Widget _buildIncomingOfferCard() {
    final offer = _currentOfferData;
    if (offer == null) return const SizedBox.shrink();

    return Align(
      alignment: Alignment.bottomCenter,
      child: GestureDetector(
        behavior: HitTestBehavior.translucent,
        onVerticalDragUpdate: (details) {
          if (details.delta.dy > 0 || _dragOffsetY > 0) {
            _dragSnapController.stop();
            setState(() {
              _dragOffsetY = (_dragOffsetY + details.delta.dy).clamp(0.0, 420.0);
            });
          }
        },
        onVerticalDragEnd: (details) {
          final velocity = details.primaryVelocity ?? 0.0;
          if (_dragOffsetY > 65 || velocity > 280) {
            HapticFeedback.lightImpact();
            unawaited(_finishOverlayOffer('dismissed'));
          } else if (_dragOffsetY != 0.0) {
            _animateDragOffsetTo(0.0);
          }
        },
        onVerticalDragCancel: () {
          if (_dragOffsetY != 0.0) {
            _animateDragOffsetTo(0.0);
          }
        },
        child: AnimatedBuilder(
          animation: _sheetSlideAnim,
          builder: (context, child) {
            final dy = (1.0 - _sheetSlideAnim.value) * _currentSheetHeight;
            return Transform.translate(
              offset: Offset(0, dy + _dragOffsetY.clamp(0.0, 420.0)),
              child: child,
            );
          },
          child: SizedBox(
            width: double.infinity,
            child: IncomingRequirementBottomSheet(
              key: ValueKey(offer['id'] ?? offer['offerId']),
              offerData: offer,
              overlayPresentation: true,
              onOverlayAccepted: () => unawaited(_finishOverlayOffer('accepted')),
              onOverlayDeclined: () => unawaited(_finishOverlayOffer('declined')),
              onOverlayExpired: () => unawaited(_finishOverlayOffer('expired')),
            ),
          ),
        ),
      ),
    );
  }

}
