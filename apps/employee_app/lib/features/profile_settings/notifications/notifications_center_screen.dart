import 'dart:async';

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:adhocx_employee/routes/app_routes.dart';
import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

/// Notifications Center backed by GET /corporate/me/notifications.
class NotificationsCenterScreen extends StatefulWidget {
  const NotificationsCenterScreen({super.key});

  @override
  State<NotificationsCenterScreen> createState() =>
      _NotificationsCenterScreenState();
}

class _NotificationsCenterScreenState extends State<NotificationsCenterScreen> {
  static const _filters = ['All', 'Trips', 'Updates', 'Support'];
  int _selectedFilter = 0;
  bool _initialized = false;
  bool _markingAllRead = false;
  bool _clearingAll = false;
  Timer? _refreshTimer;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _load(force: true);
      _refreshTimer = Timer.periodic(
        const Duration(seconds: 15),
        (_) => _load(force: true),
      );
    });
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    super.dispose();
  }

  Future<void> _load({bool force = false}) async {
    EmployeeDataProvider? data;
    try {
      data = context.read<EmployeeDataProvider>();
    } catch (_) {
      data = null;
    }
    if (data != null) {
      await data.loadNotifications(force: force);
    }
    if (mounted) setState(() => _initialized = true);
  }

  Future<void> _markAllRead(EmployeeDataProvider? data) async {
    if (data == null || _markingAllRead || data.unreadNotificationsCount == 0) {
      return;
    }
    setState(() => _markingAllRead = true);
    try {
      await data.markAllNotificationsRead();
      _showActionMessage('All notifications marked as read.');
    } catch (_) {
      _showActionMessage('Could not mark notifications as read. Please retry.');
    } finally {
      if (mounted) setState(() => _markingAllRead = false);
    }
  }

  Future<void> _clearAll(EmployeeDataProvider? data) async {
    if (data == null || _clearingAll || data.notifications.isEmpty) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Clear all notifications?'),
        content: const Text(
          'This will permanently remove your notification history.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            style: TextButton.styleFrom(foregroundColor: AppColors.error),
            child: const Text('Clear all'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    setState(() => _clearingAll = true);
    try {
      await data.clearAllNotifications();
      _showActionMessage('Notifications cleared.');
    } catch (_) {
      _showActionMessage('Could not clear notifications. Please retry.');
    } finally {
      if (mounted) setState(() => _clearingAll = false);
    }
  }

  void _showActionMessage(String message) {
    if (!mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    messenger
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  bool _matches(Map<String, dynamic> n) {
    if (_selectedFilter == 0) return true;
    final type = (n['type'] ?? '').toString().toUpperCase();
    final metadata = n['metadata'];
    final category =
        metadata is Map ? metadata['category']?.toString().toUpperCase() : null;
    final isSupportNotification = category == 'SUPPORT';
    switch (_selectedFilter) {
      case 1:
        return type.contains('TRIP') ||
            type.contains('ROUTE') ||
            type.contains('CAB') ||
            type.contains('DRIVER') ||
            type.contains('BOARD') ||
            category == 'TRIP';
      case 2:
        return type.contains('UPDATE') ||
            type.contains('SCHEDULE') ||
            type.contains('ROSTER') ||
            type.contains('GENERAL');
      case 3:
        return type.contains('SUPPORT') ||
            type.contains('TICKET') ||
            type.contains('SOS') ||
            type.contains('SAFE') ||
            isSupportNotification;
      default:
        return true;
    }
  }

  ({String route, Object? extra})? _destinationFor(
    Map<String, dynamic> notification,
  ) {
    final metadata = notification['metadata'];
    final data = notification['data'];
    final fields = <String, dynamic>{
      if (metadata is Map) ...metadata,
      if (data is Map) ...data,
    };
    final explicitRoute = (notification['actionUrl'] ??
            notification['route'] ??
            fields['actionUrl'] ??
            fields['route'])
        ?.toString()
        .trim();
    final routeAliases = <String, String>{
      '/home': AppRoutes.homeUpcomingPickup,
      '/trips': AppRoutes.tripDetails,
      '/trip-history': AppRoutes.historyOverview,
      '/notifications': AppRoutes.notificationsCenter,
      '/profile': AppRoutes.profileOverview,
      '/support': AppRoutes.myRequestsTickets,
      '/tickets': AppRoutes.myRequestsTickets,
      '/employee-support': AppRoutes.safetyRequestDetails,
      '/safety': AppRoutes.safetyOverview,
      '/sos': AppRoutes.safetySos,
      '/address-requests': AppRoutes.addressRequestStatus,
      '/no-shows': AppRoutes.myNoShows,
      '/no-shows/reactivation-requests': AppRoutes.noShowReactivationRequests,
    };
    if (explicitRoute != null &&
        explicitRoute.isNotEmpty &&
        explicitRoute != AppRoutes.notificationsCenter) {
      final normalized = explicitRoute.startsWith('/')
          ? explicitRoute.split('?').first
          : '/$explicitRoute';
      final knownRoute = routeAliases[normalized];
      if (knownRoute != null) {
        final query = Uri.tryParse(explicitRoute)?.queryParameters;
        final extra = query?['ticket'] ??
            query?['requestId'] ??
            fields['ticketId'] ??
            fields['requestId'];
        return (route: knownRoute, extra: extra);
      }
      if (normalized.startsWith('/home/') ||
          normalized.startsWith('/trips/') ||
          normalized.startsWith('/schedule/') ||
          normalized.startsWith('/safety/') ||
          normalized.startsWith('/history/') ||
          normalized.startsWith('/profile/') ||
          normalized.startsWith('/settings/')) {
        return (route: normalized, extra: null);
      }
    }

    final category = fields['category']
            ?.toString()
            .trim()
            .toUpperCase()
            .replaceAll('-', '_') ??
        '';
    final kind =
        fields['kind']?.toString().trim().toUpperCase().replaceAll('-', '_') ??
            '';
    final event = (fields['event'] ?? notification['type'])
            ?.toString()
            .trim()
            .toUpperCase()
            .replaceAll('-', '_') ??
        '';
    if (category == 'SUPPORT' ||
        event.contains('TICKET') ||
        event.contains('SUPPORT')) {
      return (
        route: fields['ticketId'] != null
            ? AppRoutes.safetyRequestDetails
            : AppRoutes.myRequestsTickets,
        extra: fields['ticketId'],
      );
    }
    if (category == 'SAFETY' ||
        event.contains('SOS') ||
        event.contains('SAFE')) {
      return (route: AppRoutes.safetyOverview, extra: null);
    }
    if (category == 'ADDRESS' ||
        category == 'ADDRESS_REQUEST' ||
        kind == 'ADDRESS_REQUEST' ||
        event.contains('ADDRESS_REQUEST')) {
      return (
        route: AppRoutes.addressRequestStatus,
        extra: fields['requestId'],
      );
    }
    if (category == 'TRIP' ||
        event.contains('TRIP') ||
        event.contains('CAB') ||
        event.contains('ROUTE') ||
        event.contains('DRIVER') ||
        event.contains('BOARD')) {
      return (route: AppRoutes.tripDetails, extra: null);
    }
    return null;
  }

  void _openNotification(
    EmployeeDataProvider data,
    Map<String, dynamic> notification,
  ) async {
    final id = notification['id']?.toString();
    if (id != null && id.isNotEmpty) {
      unawaited(data.markNotificationRead(id));
    }
    if (!mounted) return;
    final destination = _destinationFor(notification);
    if (destination != null) {
      context.push(destination.route, extra: destination.extra);
    }
  }

  static (IconData, Color) _style(
    String type, {
    bool isSupport = false,
    bool isTrip = false,
  }) {
    final upper = type.toUpperCase();
    if (isTrip ||
        upper.contains('TRIP') ||
        upper.contains('CAB') ||
        upper.contains('ROUTE') ||
        upper.contains('DRIVER')) {
      return (Icons.directions_car_filled_rounded, AppColors.primary);
    }
    if (isSupport || upper.contains('SUPPORT') || upper.contains('TICKET')) {
      return (Icons.headset_mic_rounded, AppColors.success);
    }
    if (upper.contains('SOS') || upper.contains('SAFE')) {
      return (Icons.shield_rounded, AppColors.error);
    }
    return (Icons.notifications_rounded, AppColors.brandOrange);
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    EmployeeDataProvider? data;
    try {
      data = context.watch<EmployeeDataProvider>();
    } catch (_) {}

    if (!_initialized && (data?.loadingNotifications ?? false)) {
      return const EmployeeLoadingScaffold(
        appBar: EmployeeAppBar(title: 'Notifications'),
        skeletonLayout: SkeletonLayout.notifications,
      );
    }

    final items = (data?.notifications ?? const <Map<String, dynamic>>[])
        .where(_matches)
        .toList();
    final notificationCount = data?.notifications.length ?? 0;
    final canMarkAllRead = (data?.unreadNotificationsCount ?? 0) > 0 &&
        !_markingAllRead &&
        !_clearingAll;
    final canClearAll =
        notificationCount > 0 && !_markingAllRead && !_clearingAll;

    return Scaffold(
      backgroundColor: p.background,
      appBar: EmployeeAppBar(
        title: 'Notifications',
        actions: [
          IconButton(
            tooltip: 'Notification preferences',
            icon: Icon(Icons.settings_outlined, color: p.textPrimary),
            onPressed: () => context.push(AppRoutes.notificationPreferences),
          ),
        ],
      ),
      body: SafeArea(
        child: Column(
          children: [
            EmployeeUnderlineFilter(
              options: _filters,
              selectedIndex: _selectedFilter,
              onSelected: (i) => setState(() => _selectedFilter = i),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: AppSpacing.pageHorizontal,
                vertical: AppSpacing.xs,
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      '$notificationCount ${notificationCount == 1 ? 'notification' : 'notifications'}',
                      style: AppTypography.small(color: p.textSecondary),
                    ),
                  ),
                  _NotificationAction(
                    icon: Icons.done_all_rounded,
                    label: 'Mark All Read',
                    onTap: canMarkAllRead ? () => _markAllRead(data) : null,
                    busy: _markingAllRead,
                  ),
                  const SizedBox(width: AppSpacing.xs),
                  _NotificationAction(
                    icon: Icons.delete_sweep_outlined,
                    label: 'Clear All',
                    color: AppColors.error,
                    onTap: canClearAll ? () => _clearAll(data) : null,
                    busy: _clearingAll,
                  ),
                ],
              ),
            ),
            Expanded(
              child: RefreshIndicator(
                onRefresh: () => _load(force: true),
                child: items.isEmpty
                    ? ListView(
                        physics: const AlwaysScrollableScrollPhysics(),
                        children: const [
                          SizedBox(height: AppSpacing.xxxl),
                          EmployeeEmptyState(
                            icon: Icons.notifications_off_outlined,
                            title: 'No Notifications',
                            description:
                                'You are all caught up on your commute updates!',
                          ),
                        ],
                      )
                    : ListView.separated(
                        padding: const EdgeInsets.all(AppSpacing.xl),
                        itemCount: items.length,
                        separatorBuilder: (_, __) =>
                            const SizedBox(height: AppSpacing.md),
                        itemBuilder: (context, index) {
                          final n = items[index];
                          final metadata = n['metadata'];
                          final isSupport = metadata is Map &&
                              metadata['category']?.toString().toUpperCase() ==
                                  'SUPPORT';
                          final isTrip = metadata is Map &&
                              metadata['category']?.toString().toUpperCase() ==
                                  'TRIP';
                          final (icon, color) = _style(
                            (n['type'] ?? '').toString(),
                            isSupport: isSupport,
                            isTrip: isTrip,
                          );
                          final ts = EmployeeDataProvider.formatDisplayTime(
                            n['timestamp']?.toString() ??
                                n['createdAt']?.toString(),
                          );
                          final body = n['message']?.toString() ??
                              n['body']?.toString() ??
                              '';

                          final provider = data;
                          return AppCard(
                            onTap: provider == null
                                ? null
                                : () => _openNotification(provider, n),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Container(
                                  padding:
                                      const EdgeInsets.all(AppSpacing.sm + 2),
                                  decoration: BoxDecoration(
                                    color: color.withAlpha(p.isDark ? 46 : 31),
                                    shape: BoxShape.circle,
                                  ),
                                  child: Icon(icon, color: color, size: 20),
                                ),
                                const SizedBox(width: AppSpacing.md + 2),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Row(
                                        children: [
                                          Expanded(
                                            child: Text(
                                              '${n['title'] ?? ''}',
                                              style: AppTypography.bodyMedium(
                                                color: p.textPrimary,
                                                fontWeight: FontWeight.w700,
                                              ),
                                            ),
                                          ),
                                          if (ts.isNotEmpty) ...[
                                            const SizedBox(
                                                width: AppSpacing.sm),
                                            Text(
                                              ts,
                                              style: AppTypography.micro(
                                                color: p.textMuted,
                                              ),
                                            ),
                                          ],
                                        ],
                                      ),
                                      if (body.isNotEmpty) ...[
                                        const SizedBox(height: AppSpacing.xs),
                                        Text(
                                          body,
                                          style: AppTypography.small(
                                            color: p.textSecondary,
                                          ),
                                        ),
                                      ],
                                    ],
                                  ),
                                ),
                              ],
                            ),
                          );
                        },
                      ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _NotificationAction extends StatelessWidget {
  final IconData icon;
  final String label;
  final VoidCallback? onTap;
  final Color? color;
  final bool busy;

  const _NotificationAction({
    required this.icon,
    required this.label,
    required this.onTap,
    this.color,
    this.busy = false,
  });

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);
    final actionColor = onTap == null ? p.textMuted : color ?? p.accent;

    return Semantics(
      button: true,
      enabled: onTap != null,
      label: label,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(8),
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: AppSpacing.xs,
            vertical: AppSpacing.sm,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (busy)
                SizedBox(
                  width: 14,
                  height: 14,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: actionColor,
                  ),
                )
              else
                Icon(icon, size: 15, color: actionColor),
              const SizedBox(width: 3),
              Text(
                label,
                style: AppTypography.caption(
                  color: actionColor,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
