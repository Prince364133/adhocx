import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../services/employee_api_client.dart';
import '../../services/notification_realtime_client.dart';
import '../../state/employee_auth_provider.dart';
import '../../state/employee_data_provider.dart';

/// Keeps a Server-Sent Events subscription to the signed-in employee's
/// personal `user:<id>` notification & rider lifecycle channel alive,
/// automatically refreshing active trip, OTP, tracking, schedule, and
/// notifications while surfacing real-time alerts via [scaffoldMessengerKey].
class NotificationRealtimeListener extends StatefulWidget {
  const NotificationRealtimeListener({
    super.key,
    required this.child,
    required this.scaffoldMessengerKey,
  });

  final Widget child;
  final GlobalKey<ScaffoldMessengerState> scaffoldMessengerKey;

  @override
  State<NotificationRealtimeListener> createState() =>
      NotificationRealtimeListenerState();
}

class NotificationRealtimeListenerState
    extends State<NotificationRealtimeListener>
    with WidgetsBindingObserver {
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
  DateTime? _lastBannerAt;
  String? _lastBannerKey;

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
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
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
    super.dispose();
  }

  void _syncSubscription() {
    final auth = _auth;
    if (auth == null || !auth.isAuthenticated || auth.currentUser == null) {
      _client.disconnect();
      return;
    }
    final api = context.read<EmployeeApiClient>();
    _client.connect(
      baseUrl: api.baseUrl,
      tokenProvider: api.getAccessToken,
    );
  }

  void _refreshAllOnConnect() {
    if (!mounted) return;
    _refreshRiderState('CONNECTED');
  }

  void _refreshRiderState(String eventName) {
    if (!mounted) return;
    try {
      final data = context.read<EmployeeDataProvider>();
      data.loadNotifications(force: true);
      data.loadNextTrip(force: true);
      final now = DateTime.now();
      final today = DateTime(now.year, now.month, now.day);
      data.loadSchedule(
        startDate: today,
        endDate: today.add(const Duration(days: 7)),
        force: true,
      );
      if (data.activeStopId != null || data.activeRouteId != null) {
        data.loadTracking(force: true);
      }
      if (eventName == 'CONNECTED' ||
          eventName == 'RESUMED' ||
          eventName == 'NEW_NOTIFICATION' ||
          eventName == 'RIDE_NO_SHOW' ||
          eventName == 'LOGOUT_AUTO_CANCELLED_ON_NO_SHOW') {
        data.loadNoShows(force: true);
        data.loadNoShowStatus(force: true);
      }
    } catch (_) {}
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
      final actionKey =
          p['data'] is Map ? (p['data']['action']?.toString() ?? '') : '';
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
          title: 'Driver Arrived at Pickup',
          body: otp.isNotEmpty
              ? 'Share PIN $otp when boarding (5-minute waiting window started).'
              : 'Please board within 5 minutes.',
          dedupKey: 'CAB_ARRIVED_AT_STOP',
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

  @override
  Widget build(BuildContext context) => widget.child;
}
