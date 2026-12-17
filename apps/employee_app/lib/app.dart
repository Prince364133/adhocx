import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:sizer/sizer.dart';
import 'routes/app_routes.dart';
import 'services/connectivity_service.dart';
import 'services/employee_push_notification_service.dart';
import 'shared/components/feedback/network_offline_overlay.dart';
import 'shared/components/feedback/employee_no_page_transitions.dart';
import 'state/employee_auth_provider.dart';
import 'state/employee_data_provider.dart';
import 'theme/app_theme.dart';
import 'theme/theme_provider.dart';
import 'widgets/notification_realtime_listener.dart';

class EmployeeApp extends StatefulWidget {
  const EmployeeApp({super.key});

  static const PageTransitionsTheme _transitions = PageTransitionsTheme(
    builders: {
      TargetPlatform.android: EmployeeNoPageTransitionsBuilder(),
      TargetPlatform.iOS: EmployeeNoPageTransitionsBuilder(),
      TargetPlatform.linux: EmployeeNoPageTransitionsBuilder(),
      TargetPlatform.macOS: EmployeeNoPageTransitionsBuilder(),
      TargetPlatform.windows: EmployeeNoPageTransitionsBuilder(),
      TargetPlatform.fuchsia: EmployeeNoPageTransitionsBuilder(),
    },
  );

  @override
  State<EmployeeApp> createState() => _EmployeeAppState();
}

class _EmployeeAppState extends State<EmployeeApp> {
  late final GoRouter _router;
  final GlobalKey<ScaffoldMessengerState> _messengerKey =
      GlobalKey<ScaffoldMessengerState>();

  @override
  void initState() {
    super.initState();
    // The router is bound once to the auth provider; the provider's
    // notifications drive GoRouter redirects on every auth change.
    _router = AppRoutes.createRouter(context.read<EmployeeAuthProvider>());
  }

  @override
  Widget build(BuildContext context) {
    final themeProvider = context.watch<ThemeProvider>();

    return Sizer(
      builder: (context, orientation, deviceType) {
        return NotificationRealtimeListener(
          scaffoldMessengerKey: _messengerKey,
          pushNotificationService:
              context.read<EmployeePushNotificationService>(),
          onOpenTrip: _openTripFromNotification,
          child: MaterialApp.router(
            scaffoldMessengerKey: _messengerKey,
            title: 'AdhocX Employee',
            debugShowCheckedModeBanner: false,
            theme: AppTheme.lightTheme.copyWith(
              pageTransitionsTheme: EmployeeApp._transitions,
            ),
            darkTheme: AppTheme.darkTheme.copyWith(
              pageTransitionsTheme: EmployeeApp._transitions,
            ),
            themeMode: ThemeProvider.darkModeReady
                ? themeProvider.themeMode
                : ThemeMode.light,
            builder: (context, child) {
              return ListenableBuilder(
                listenable: ConnectivityService.instance,
                builder: (context, _) {
                  final online = ConnectivityService.instance.isOnline;
                  return Stack(
                    children: [
                      child ?? const SizedBox.shrink(),
                      if (!online)
                        const Positioned.fill(
                          child: NetworkOfflineOverlay(),
                        ),
                    ],
                  );
                },
              );
            },
            routerConfig: _router,
          ),
        );
      },
    );
  }

  Future<void> _openTripFromNotification(
    Map<String, dynamic> payload,
  ) async {
    final event = (payload['event'] ?? payload['action'] ?? '').toString();
    final type = (payload['type'] ?? '').toString().toUpperCase();
    final rawRoute =
        (payload['actionUrl'] ?? payload['route'] ?? '').toString().trim();

    if (!event.startsWith('CORPORATE_RIDE_') &&
        (type == 'BROADCAST' ||
            type == 'SYSTEM' ||
            type == 'MARKETING_PROMO' ||
            rawRoute == AppRoutes.notificationsCenter ||
            rawRoute.isEmpty)) {
      _router.go(AppRoutes.notificationsCenter);
      return;
    }

    if (rawRoute.startsWith('/') &&
        rawRoute != AppRoutes.notificationsCenter &&
        !event.startsWith('CORPORATE_RIDE_')) {
      _router.go(rawRoute);
      return;
    }

    final data = context.read<EmployeeDataProvider>();
    final trip = await data.loadNextTrip(force: true);
    if (!mounted) return;
    if (trip?['hasActiveTrip'] != true) {
      _router.go(AppRoutes.notificationsCenter);
      return;
    }

    final direction = (trip?['direction'] ?? '').toString().toUpperCase();
    _router.go(
      direction == 'LOGOUT' || direction == 'DROP'
          ? AppRoutes.shiftDetailsOvernight
          : AppRoutes.shiftDetailsLogin,
      extra: trip,
    );
  }
}
