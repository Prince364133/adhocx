import 'dart:async';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../services/employee_api_client.dart';
import '../services/employee_push_notification_service.dart';
import '../services/notification_realtime_client.dart';
import '../shared/maps/map_env.dart';
import '../state/employee_auth_provider.dart';
import '../state/employee_data_provider.dart';

/// Keeps a Server-Sent Events subscription to the signed-in employee's
/// personal `user:<id>` notification & rider lifecycle channel alive,
/// automatically refreshing active trip, OTP, tracking, schedule, and
/// notifications while surfacing real-time alerts via [scaffoldMessengerKey].
class NotificationRealtimeListener extends StatefulWidget {
  const NotificationRealtimeListener({
    super.key,
    required this.child,
    required this.scaffoldMessengerKey,
    this.pushNotificationService,
    this.onOpenTrip,
  });

  final Widget child;
  final GlobalKey<ScaffoldMessengerState> scaffoldMessengerKey;
  final EmployeePushNotificationService? pushNotificationService;
  final PushPayloadCallback? onOpenTrip;

  @override
  State<NotificationRealtimeListener> createState() =>
      NotificationRealtimeListenerState();
}

class NotificationRealtimeListenerState
    extends State<NotificationRealtimeListener> with WidgetsBindingObserver {
  static const Set<String> _tripRefreshEvents = {
    'NEW_NOTIFICATION',
    'CAB_ASSIGNED',
    'CAB_EN_ROUTE',
    'CAB_APPROACHING',
    'CAB_ARRIVED_AT_STOP',
    'BOARDING_CONFIRMED',
    'RIDE_NO_SHOW',
    'RIDE_DROPPED',
    'CORPORATE_ROUTE_CANCELLED',
    'CORPORATE_PICKUP_UPDATED',
    'LOGOUT_AUTO_CANCELLED_ON_NO_SHOW',
    'ROUTE_COMPLETED',
  };

  late final EmployeeRealtimeClient _client;
  EmployeeAuthProvider? _auth;
  AudioPlayer? _arrivalPlayer;
  EmployeePushNotificationService? _pushNotificationService;
  final Set<String> _seenArrivalEvents = <String>{};
  DateTime? _lastBannerAt;
  String? _lastBannerKey;
  bool _arrivalAlertActive = false;
  bool _arrivalAcknowledged = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _client = EmployeeRealtimeClient(
      onEvent: _handleEvent,
      onConnected: _refreshAllOnConnect,
    );
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _syncSubscription();
      _refreshRiderState('RESUMED');
      unawaited(_pushNotificationService?.syncDeviceToken());
      if (_arrivalAlertActive && !_arrivalAcknowledged) {
        unawaited(_playArrivalSound());
      }
    } else {
      unawaited(_stopArrivalSound());
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _pushNotificationService = widget.pushNotificationService;
    final auth = context.read<EmployeeAuthProvider>();
    if (!identical(auth, _auth)) {
      _auth?.removeListener(_syncSubscription);
      _auth = auth;
      _auth?.addListener(_syncSubscription);
      _syncSubscription();
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _auth?.removeListener(_syncSubscription);
    _client.dispose();
    unawaited(_stopArrivalSound());
    unawaited(_arrivalPlayer?.dispose());
    super.dispose();
  }

  void _syncSubscription() {
    final auth = _auth;
    if (auth == null || !auth.isAuthenticated || auth.currentUser == null) {
      _client.disconnect();
      unawaited(_pushNotificationService?.dispose());
      return;
    }
    final api = context.read<EmployeeApiClient>();
    _client.connect(
      baseUrl: api.baseUrl,
      tokenProvider: api.getAccessToken,
    );
    final push = _pushNotificationService;
    if (push != null) {
      unawaited(
        push.initialize(
          onMessageOpened: _handlePushOpened,
          onForegroundMessage: _handleForegroundPush,
        ),
      );
    }
  }

  void _refreshAllOnConnect() {
    if (!mounted) return;
    _refreshRiderState('CONNECTED');
  }

  void _refreshRiderState(String eventName) {
    unawaited(_refreshRiderStateAsync(eventName));
  }

  Future<void> _refreshRiderStateAsync(String eventName) async {
    if (!mounted) return;
    try {
      final data = context.read<EmployeeDataProvider>();
      data.loadNotifications(force: true);
      final now = DateTime.now();
      final today = DateTime(now.year, now.month, now.day);
      data.loadSchedule(
        startDate: today,
        endDate: today.add(const Duration(days: 7)),
        force: true,
      );
      final nextTrip = await data.loadNextTrip(force: true);
      final trackingId =
          nextTrip?['stopId']?.toString() ?? nextTrip?['routeId']?.toString();
      if (nextTrip?['hasActiveTrip'] == true &&
          trackingId != null &&
          trackingId.isNotEmpty) {
        await data.loadTracking(tripOrStopId: trackingId, force: true);
      }
      if (eventName == 'CONNECTED' ||
          eventName == 'RESUMED' ||
          eventName == 'NEW_NOTIFICATION' ||
          eventName == 'RIDE_NO_SHOW' ||
          eventName == 'LOGOUT_AUTO_CANCELLED_ON_NO_SHOW') {
        data.loadNoShows(force: true);
        data.loadNoShowStatus(force: true);
      }
    } catch (error) {
      debugPrint('[NotificationRealtimeListener] Rider refresh failed: $error');
    }
  }

  @visibleForTesting
  void handleRealtimeEvent(EmployeeRealtimeEvent event) => _handleEvent(event);

  ({String title, String body, String dedupKey})? _bannerForEvent(
    EmployeeRealtimeEvent event,
  ) {
    final p = event.payload;
    if (event.event == 'NEW_NOTIFICATION') {
      final title = p['title']?.toString().trim() ?? 'Notification';
      final body = p['body']?.toString().trim() ?? '';
      final notificationData = p['data'] is Map
          ? Map<String, dynamic>.from(p['data'] as Map)
          : const <String, dynamic>{};
      final actionKey =
          (notificationData['action'] ?? notificationData['event'] ?? '')
              .toString();
      return (
        title: title,
        body: body,
        dedupKey: actionKey.isNotEmpty ? actionKey : title,
      );
    }

    final otp = p['boardingOtp']?.toString().trim() ?? '';
    switch (event.event) {
      case 'CAB_ASSIGNED':
        return (
          title: 'Cab Assigned',
          body: otp.isNotEmpty
              ? 'Your cab is assigned. Boarding PIN: $otp'
              : 'Your driver and cab have been assigned.',
          dedupKey: 'CAB_ASSIGNED',
        );
      case 'CAB_EN_ROUTE':
        return (
          title: 'Cab On The Way',
          body: 'Your cab is heading towards your pickup point.',
          dedupKey: 'CAB_EN_ROUTE',
        );
      case 'CAB_APPROACHING':
        return (
          title: 'Cab Approaching',
          body: 'Your cab is close to your pickup stop.',
          dedupKey: 'CAB_APPROACHING',
        );
      case 'CAB_ARRIVED_AT_STOP':
        return (
          title: 'Your driver has arrived at your pickup location!',
          body: _arrivalMessage(p),
          dedupKey: 'CORPORATE_RIDE_ARRIVED',
        );
      case 'BOARDING_CONFIRMED':
        return (
          title: 'Boarding Confirmed',
          body: 'You are boarded. Enjoy your ride.',
          dedupKey: 'BOARDING_CONFIRMED',
        );
      case 'RIDE_NO_SHOW':
        final reason = p['reason']?.toString().trim() ?? '';
        return (
          title: 'Marked as No-Show',
          body: reason.isNotEmpty
              ? reason
              : 'You missed boarding within the 5-minute waiting window.',
          dedupKey: 'RIDE_NO_SHOW',
        );
      case 'LOGOUT_AUTO_CANCELLED_ON_NO_SHOW':
        return (
          title: 'Return Trip Automatically Cancelled',
          body:
              'Your paired return logout trip was cancelled after your morning login no-show.',
          dedupKey: 'LOGOUT_AUTO_CANCELLED_ON_NO_SHOW',
        );
      case 'CORPORATE_ROUTE_CANCELLED':
        return (
          title: 'Trip Cancelled',
          body: p['reason']?.toString() ??
              'Your scheduled corporate ride was cancelled.',
          dedupKey: 'CORPORATE_ROUTE_CANCELLED',
        );
      case 'CORPORATE_PICKUP_UPDATED':
        return (
          title: 'Pickup Schedule Updated',
          body: 'Your pickup time or route sequence has been updated.',
          dedupKey: 'CORPORATE_PICKUP_UPDATED',
        );
      case 'RIDE_DROPPED':
      case 'ROUTE_COMPLETED':
        return (
          title: 'Trip Completed',
          body: 'You have reached your destination safely.',
          dedupKey: 'RIDE_DROPPED',
        );
      default:
        return null;
    }
  }

  void _handleEvent(EmployeeRealtimeEvent event) {
    if (!_tripRefreshEvents.contains(event.event)) return;
    _refreshRiderState(event.event);
    if (!mounted) return;
    final banner = _bannerForEvent(event);
    if (banner == null) return;

    if (_isArrivalEvent(event)) {
      final arrivalKey = _arrivalKey(event);
      if (!_seenArrivalEvents.add(arrivalKey)) return;
      if (_seenArrivalEvents.length > 128) _seenArrivalEvents.clear();
      _showArrivalAlert(event, banner);
      return;
    }

    final now = DateTime.now();
    if (_lastBannerKey == banner.dedupKey &&
        _lastBannerAt != null &&
        now.difference(_lastBannerAt!) < const Duration(seconds: 3)) {
      return;
    }
    _lastBannerKey = banner.dedupKey;
    _lastBannerAt = now;

    final messenger = widget.scaffoldMessengerKey.currentState;
    if (messenger == null) return;
    messenger.showSnackBar(
      SnackBar(
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              banner.title,
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
            if (banner.body.isNotEmpty)
              Text(
                banner.body,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
              ),
          ],
        ),
        behavior: SnackBarBehavior.floating,
        duration: const Duration(seconds: 5),
      ),
    );
  }

  bool _isArrivalEvent(EmployeeRealtimeEvent event) {
    if (event.event == 'CAB_ARRIVED_AT_STOP') return true;
    if (event.event != 'NEW_NOTIFICATION') return false;
    final data = event.payload['data'];
    if (data is! Map) return false;
    return (data['action'] ?? data['event']).toString() ==
        'CORPORATE_RIDE_ARRIVED';
  }

  String _arrivalKey(EmployeeRealtimeEvent event) {
    final payload =
        event.event == 'NEW_NOTIFICATION' && event.payload['data'] is Map
            ? Map<String, dynamic>.from(event.payload['data'] as Map)
            : event.payload;
    final routeId = payload['routeId']?.toString() ?? '';
    final stopId = payload['stopId']?.toString() ?? '';
    if (routeId.isNotEmpty && stopId.isNotEmpty) return '$routeId:$stopId';
    return payload['notificationKey']?.toString() ??
        payload['notificationId']?.toString() ??
        event.timestamp ??
        'arrival:${DateTime.now().millisecondsSinceEpoch}';
  }

  String _arrivalMessage(Map<String, dynamic> payload) {
    final driverName = payload['driverName']?.toString().trim() ?? '';
    final vehicle = [
      payload['vehicleModel']?.toString().trim() ?? '',
      payload['vehicleNumber']?.toString().trim() ?? '',
      payload['vehicleType']?.toString().trim() ?? '',
    ].where((part) => part.isNotEmpty).join(' ');
    final seconds = int.tryParse(payload['dwellSeconds']?.toString() ?? '');
    final wait = seconds != null && seconds > 0
        ? 'Configured waiting time: ${(seconds + 59) ~/ 60} min.'
        : '';
    final otp = payload['boardingOtp']?.toString().trim() ?? '';
    return [
      if (driverName.isNotEmpty) 'Driver: $driverName.',
      if (vehicle.isNotEmpty) 'Vehicle: $vehicle.',
      if (wait.isNotEmpty) wait,
      if (otp.isNotEmpty) 'Boarding PIN: $otp.',
    ].join(' ');
  }

  void _handleForegroundPush(Map<String, dynamic> payload) {
    final event = (payload['event'] ?? payload['action'] ?? '').toString();
    if (event == 'CORPORATE_RIDE_ARRIVED') {
      _handleEvent(
        EmployeeRealtimeEvent(
          channel: 'fcm',
          event: 'CAB_ARRIVED_AT_STOP',
          payload: payload,
        ),
      );
      return;
    }

    _refreshRiderState('PUSH_FOREGROUND');
    if (!mounted) return;
    final title =
        payload['title']?.toString().trim() ?? 'AdhocX Notification';
    final body = payload['body']?.toString().trim() ?? '';
    final imageUrl = payload['imageUrl']?.toString().trim() ?? '';
    final dedupKey = (payload['notificationKey'] ??
            payload['messageId'] ??
            payload['action'] ??
            payload['event'] ??
            '$title:$body')
        .toString();

    final now = DateTime.now();
    if (_lastBannerKey == dedupKey &&
        _lastBannerAt != null &&
        now.difference(_lastBannerAt!) < const Duration(seconds: 3)) {
      return;
    }
    _lastBannerKey = dedupKey;
    _lastBannerAt = now;

    final messenger = widget.scaffoldMessengerKey.currentState;
    if (messenger == null) return;
    messenger.showSnackBar(
      SnackBar(
        behavior: SnackBarBehavior.floating,
        duration: const Duration(seconds: 6),
        content: Row(
          children: [
            if (imageUrl.startsWith('http://') ||
                imageUrl.startsWith('https://'))
              Padding(
                padding: const EdgeInsets.only(right: 10),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(6),
                  child: Image.network(
                    imageUrl,
                    width: 44,
                    height: 44,
                    fit: BoxFit.cover,
                    errorBuilder: (_, __, ___) => const SizedBox.shrink(),
                  ),
                ),
              ),
            Expanded(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  if (body.isNotEmpty)
                    Text(
                      body,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                ],
              ),
            ),
          ],
        ),
        action: SnackBarAction(
          label: 'View',
          onPressed: () => unawaited(widget.onOpenTrip?.call(payload)),
        ),
      ),
    );
  }

  Future<void> _handlePushOpened(Map<String, dynamic> payload) async {
    _refreshRiderState('PUSH_OPENED');
    await widget.onOpenTrip?.call(payload);
  }

  void _showArrivalAlert(
    EmployeeRealtimeEvent event,
    ({String title, String body, String dedupKey}) banner,
  ) {
    final messenger = widget.scaffoldMessengerKey.currentState;
    if (messenger == null) return;
    final payload =
        event.event == 'NEW_NOTIFICATION' && event.payload['data'] is Map
            ? Map<String, dynamic>.from(event.payload['data'] as Map)
            : event.payload;
    _arrivalAlertActive = true;
    _arrivalAcknowledged = false;
    messenger.hideCurrentSnackBar();
    final controller = messenger.showSnackBar(
      SnackBar(
        duration: const Duration(days: 1),
        behavior: SnackBarBehavior.floating,
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              banner.title,
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
            if (banner.body.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(banner.body),
              ),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                TextButton(
                  onPressed: _acknowledgeArrival,
                  child: const Text('Dismiss'),
                ),
                TextButton(
                  onPressed: () {
                    _acknowledgeArrival();
                    unawaited(widget.onOpenTrip?.call(payload));
                  },
                  child: const Text('Open trip'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
    unawaited(_playArrivalSound());
    unawaited(
      controller.closed.then((_) {
        _arrivalAlertActive = false;
        _arrivalAcknowledged = true;
        return _stopArrivalSound();
      }),
    );
  }

  void _acknowledgeArrival() {
    _arrivalAcknowledged = true;
    _arrivalAlertActive = false;
    unawaited(_stopArrivalSound());
    widget.scaffoldMessengerKey.currentState?.hideCurrentSnackBar();
  }

  Future<void> _playArrivalSound() async {
    if (isFlutterTestEnv) return;
    try {
      final player = _arrivalPlayer ??= AudioPlayer();
      await player.setReleaseMode(ReleaseMode.loop);
      await player.play(AssetSource('audio/alert.wav'));
    } catch (error) {
      debugPrint(
        '[NotificationRealtimeListener] Arrival alert sound failed: $error',
      );
    }
  }

  Future<void> _stopArrivalSound() async {
    try {
      await _arrivalPlayer?.stop();
    } catch (error) {
      debugPrint(
        '[NotificationRealtimeListener] Stopping arrival alert failed: $error',
      );
    }
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
