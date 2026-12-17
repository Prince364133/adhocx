import 'dart:async';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../../core/networking/api_client.dart';
import '../../services/auth_service.dart';
import '../../services/global_dispatch_overlay_service.dart';
import './floating_requirement_history_button.dart';
import './user_app_navigation.dart';

class UserAppScaffold extends StatefulWidget {
  final StatefulNavigationShell navigationShell;
  const UserAppScaffold({required this.navigationShell, super.key});

  @override
  State<UserAppScaffold> createState() => _UserAppScaffoldState();
}

class _UserAppScaffoldState extends State<UserAppScaffold> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(_ensureVendorRealtimeConnected());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      unawaited(_ensureVendorRealtimeConnected());
    }
  }

  Future<void> _ensureVendorRealtimeConnected() async {
    try {
      final token = await ApiClient.instance.getToken();
      final user = AuthService.instance.currentUser;
      if (token != null && user != null) {
        GlobalDispatchOverlayService.instance.startRealtimeListener(
          apiBaseUrl: ApiClient.instance.baseUrl,
          authToken: token,
          channel: 'user:${user.id}',
        );
      }
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final isOnHome = widget.navigationShell.currentIndex == 0;
    final isOnRequirements = widget.navigationShell.currentIndex == 1;

    return PopScope(
      canPop: isOnHome,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && !isOnHome) {
          widget.navigationShell.goBranch(0);
        }
      },
      child: Scaffold(
        body: Stack(
          children: [
            SafeArea(
              bottom: false,
              child: widget.navigationShell,
            ),
            if (!isOnRequirements)
              FloatingRequirementHistoryButton(
                onTap: () => widget.navigationShell.goBranch(1),
              ),
          ],
        ),
        bottomNavigationBar: UserAppNavigation(
          navigationShell: widget.navigationShell,
        ),
      ),
    );
  }
}
