import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../services/employee_api_client.dart';
import '../../services/notification_realtime_client.dart';
import '../../state/employee_auth_provider.dart';
import '../../state/employee_data_provider.dart';

/// Keeps a Server-Sent Events subscription to the signed-in employee's
/// personal `user:<id>` channel alive and surfaces every `NEW_NOTIFICATION`
/// event as a global SnackBar popup while refreshing the notifications feed.
///
/// Must be placed under the provider tree and receive the app's
/// [scaffoldMessengerKey] so popups render above whichever route is active.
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
      _NotificationRealtimeListenerState();
}

class _NotificationRealtimeListenerState
    extends State<NotificationRealtimeListener> {
  late final EmployeeRealtimeClient _client;
  EmployeeAuthProvider? _auth;

  @override
  void initState() {
    super.initState();
    _client = EmployeeRealtimeClient(
      onEvent: _handleEvent,
      onConnected: _refreshNotifications,
    );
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
    // No explicit channel: the API resolves `user:<id>` from the JWT, which
    // is the auth user id (EmployeeUser.id is the corporate employee id).
    _client.connect(
      baseUrl: api.baseUrl,
      tokenProvider: api.getAccessToken,
    );
  }

  void _refreshNotifications() {
    if (!mounted) return;
    try {
      context.read<EmployeeDataProvider>().loadNotifications(force: true);
    } catch (_) {}
  }

  void _handleEvent(EmployeeRealtimeEvent event) {
    if (event.event != 'NEW_NOTIFICATION') return;
    _refreshNotifications();
    if (!mounted) return;
    final messenger = widget.scaffoldMessengerKey.currentState;
    if (messenger == null) return;
    final title = event.payload['title']?.toString() ?? 'Notification';
    final body = event.payload['body']?.toString() ?? '';
    messenger.showSnackBar(
      SnackBar(
        content: Column(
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
        behavior: SnackBarBehavior.floating,
        duration: const Duration(seconds: 5),
      ),
    );
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
