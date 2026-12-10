import 'dart:async';

import 'package:flutter/material.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:adhocx_employee/shared/components/components.dart';
import 'package:adhocx_employee/shared/components/trip/trip_widgets.dart';
import 'package:adhocx_employee/state/employee_permission_provider.dart';
import 'package:adhocx_employee/theme/app_colors.dart';
import 'package:adhocx_employee/theme/app_radius.dart';
import 'package:adhocx_employee/theme/app_spacing.dart';
import 'package:adhocx_employee/theme/app_typography.dart';
import 'package:adhocx_employee/theme/employee_palette.dart';

class NotificationPreferencesScreen extends StatefulWidget {
  const NotificationPreferencesScreen({super.key});

  static const String keyTripUpdates = 'adhocx_notif_trip_updates';
  static const String keyScheduleChanges = 'adhocx_notif_schedule_changes';
  static const String keySupportComplaints = 'adhocx_notif_support_complaints';
  static const String keyPromotional = 'adhocx_notif_promotional';

  @override
  State<NotificationPreferencesScreen> createState() =>
      _NotificationPreferencesScreenState();
}

class _NotificationPreferencesScreenState
    extends State<NotificationPreferencesScreen> with WidgetsBindingObserver {
  bool _tripUpdates = true;
  bool _scheduleChanges = true;
  bool _supportComplaints = true;
  bool _promotional = false;
  bool _loading = true;
  bool _deviceNotificationsEnabled = true;
  String? _loadError;
  String? _settingsError;
  final Set<String> _saving = {};
  final Set<String> _updated = {};
  final Map<String, String> _errors = {};
  final Map<String, bool> _retryValues = {};
  Timer? _updatedTimer;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _loadPreferences();
    _refreshDeviceNotificationStatus();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _updatedTimer?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _refreshDeviceNotificationStatus();
    }
  }

  bool _valueFor(String key) {
    switch (key) {
      case NotificationPreferencesScreen.keyTripUpdates:
        return _tripUpdates;
      case NotificationPreferencesScreen.keyScheduleChanges:
        return _scheduleChanges;
      case NotificationPreferencesScreen.keySupportComplaints:
        return _supportComplaints;
      case NotificationPreferencesScreen.keyPromotional:
        return _promotional;
      default:
        throw ArgumentError.value(key, 'key', 'Unknown notification setting');
    }
  }

  void _applyValue(String key, bool value) {
    switch (key) {
      case NotificationPreferencesScreen.keyTripUpdates:
        _tripUpdates = value;
      case NotificationPreferencesScreen.keyScheduleChanges:
        _scheduleChanges = value;
      case NotificationPreferencesScreen.keySupportComplaints:
        _supportComplaints = value;
      case NotificationPreferencesScreen.keyPromotional:
        _promotional = value;
    }
  }

  Future<void> _loadPreferences() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    Object? loadError;

    try {
      final prefs = await SharedPreferences.getInstance();
      if (!mounted) return;
      setState(() {
        _tripUpdates =
            prefs.getBool(NotificationPreferencesScreen.keyTripUpdates) ?? true;
        _scheduleChanges =
            prefs.getBool(NotificationPreferencesScreen.keyScheduleChanges) ??
                true;
        _supportComplaints =
            prefs.getBool(NotificationPreferencesScreen.keySupportComplaints) ??
                true;
        _promotional =
            prefs.getBool(NotificationPreferencesScreen.keyPromotional) ??
                false;
      });
    } catch (error) {
      loadError = error;
      debugPrint('[NotificationPreferences] Local preferences error: $error');
    }

    try {
      final data = maybeEmployeeData(context);
      if (data != null) {
        final remote = await data.repository.getNotificationPreferences();
        if (!mounted) return;
        setState(() {
          void adopt(String key, String localKey) {
            final value = remote[key];
            if (value is bool) _applyValue(localKey, value);
          }

          adopt('tripUpdates', NotificationPreferencesScreen.keyTripUpdates);
          adopt(
            'scheduleChanges',
            NotificationPreferencesScreen.keyScheduleChanges,
          );
          adopt(
            'supportComplaints',
            NotificationPreferencesScreen.keySupportComplaints,
          );
          adopt('promotional', NotificationPreferencesScreen.keyPromotional);
        });

        final prefs = await SharedPreferences.getInstance();
        await prefs.setBool(
          NotificationPreferencesScreen.keyTripUpdates,
          _tripUpdates,
        );
        await prefs.setBool(
          NotificationPreferencesScreen.keyScheduleChanges,
          _scheduleChanges,
        );
        await prefs.setBool(
          NotificationPreferencesScreen.keySupportComplaints,
          _supportComplaints,
        );
        await prefs.setBool(
          NotificationPreferencesScreen.keyPromotional,
          _promotional,
        );
      }
    } catch (error) {
      loadError ??= error;
      debugPrint('[NotificationPreferences] Remote preferences error: $error');
    }

    if (!mounted) return;
    setState(() {
      _loading = false;
      if (loadError != null) {
        _loadError = 'Could not refresh preferences. Showing saved settings.';
      }
    });
  }

  Future<void> _refreshDeviceNotificationStatus() async {
    final permissions =
        Provider.of<EmployeePermissionProvider?>(context, listen: false);
    if (permissions == null) return;

    final enabled = await permissions.refreshNotificationPermission();
    if (!mounted) return;
    setState(() {
      _deviceNotificationsEnabled = enabled;
      if (enabled) _settingsError = null;
    });
  }

  Future<void> _openDeviceSettings() async {
    try {
      final opened = await openAppSettings();
      if (!mounted) return;
      setState(() {
        _settingsError = opened
            ? null
            : 'Could not open settings. Enable notifications in your device settings.';
      });
    } catch (error) {
      debugPrint('[NotificationPreferences] Open settings error: $error');
      if (!mounted) return;
      setState(() {
        _settingsError =
            'Could not open settings. Enable notifications in your device settings.';
      });
    }
  }

  Future<void> _updatePreference(String key, bool value) async {
    if (_saving.contains(key) || _valueFor(key) == value) return;
    final previousValue = _valueFor(key);
    final data = maybeEmployeeData(context);
    setState(() {
      _applyValue(key, value);
      _saving.add(key);
      _updated.remove(key);
      _errors.remove(key);
      _retryValues.remove(key);
    });

    try {
      final prefs = await SharedPreferences.getInstance();
      final saved = await prefs.setBool(key, value);
      if (!saved) throw StateError('Local preference was not saved.');

      if (!mounted) return;
      if (data != null) {
        await data.repository.updateNotificationPreferences({
          'tripUpdates': _tripUpdates,
          'scheduleChanges': _scheduleChanges,
          'supportComplaints': _supportComplaints,
          'safetySos': true,
          'promotional': _promotional,
        });
      }

      if (!mounted) return;
      setState(() {
        _saving.remove(key);
        _updated.add(key);
      });
      _updatedTimer?.cancel();
      _updatedTimer = Timer(const Duration(seconds: 3), () {
        if (!mounted) return;
        setState(_updated.clear);
      });
    } catch (error) {
      debugPrint('[NotificationPreferences] Update error for $key: $error');
      try {
        final prefs = await SharedPreferences.getInstance();
        await prefs.setBool(key, previousValue);
      } catch (rollbackError) {
        debugPrint(
          '[NotificationPreferences] Preference rollback error for $key: '
          '$rollbackError',
        );
      }
      if (!mounted) return;
      setState(() {
        _applyValue(key, previousValue);
        _saving.remove(key);
        _errors[key] = 'Could not update this preference. Try again.';
        _retryValues[key] = value;
      });
    }
  }

  Widget _feedbackFor(String key) {
    if (_saving.contains(key)) {
      return Row(
        children: [
          const SizedBox(
            width: 14,
            height: 14,
            child: CircularProgressIndicator(
              strokeWidth: 2,
              color: AppColors.employeeHeader,
            ),
          ),
          const SizedBox(width: AppSpacing.sm),
          Text(
            'Saving…',
            style: AppTypography.caption(color: AppColors.employeeHeader),
          ),
        ],
      );
    }
    if (_errors.containsKey(key)) {
      return Row(
        children: [
          const Icon(
            Icons.error_outline_rounded,
            size: 15,
            color: AppColors.errorText,
          ),
          const SizedBox(width: AppSpacing.xs),
          Expanded(
            child: Text(
              _errors[key]!,
              style: AppTypography.caption(color: AppColors.errorText),
            ),
          ),
          TextButton(
            onPressed: () => _updatePreference(key, _retryValues[key]!),
            child: const Text('Retry'),
          ),
        ],
      );
    }
    if (_updated.contains(key)) {
      return Row(
        children: [
          const Icon(
            Icons.check_circle_rounded,
            size: 15,
            color: AppColors.successText,
          ),
          const SizedBox(width: AppSpacing.xs),
          Text(
            'Preference updated',
            style: AppTypography.caption(color: AppColors.successText),
          ),
        ],
      );
    }
    return const SizedBox.shrink();
  }

  Widget _preferenceRow({
    required String key,
    required String title,
    required String description,
    required bool value,
    bool alwaysOn = false,
  }) {
    final p = EmployeePalette.of(context);
    final isSaving = _saving.contains(key);
    final hasFeedback =
        isSaving || _updated.contains(key) || _errors.containsKey(key);

    return Container(
      color: alwaysOn ? AppColors.employeeBackground : null,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.lg,
              vertical: AppSpacing.md,
            ),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        style: AppTypography.bodyMedium(
                          color: p.textPrimary,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: AppSpacing.xs),
                      Text(
                        description,
                        style: AppTypography.caption(color: p.textSecondary),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                if (alwaysOn)
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: AppSpacing.sm,
                      vertical: AppSpacing.xs,
                    ),
                    decoration: BoxDecoration(
                      color: AppColors.employeeTint,
                      borderRadius: AppRadius.borderPill,
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(
                          Icons.lock_rounded,
                          size: 13,
                          color: AppColors.employeeHeader,
                        ),
                        const SizedBox(width: AppSpacing.xs),
                        Text(
                          'Always on',
                          style: AppTypography.caption(
                            color: AppColors.employeeHeader,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ],
                    ),
                  )
                else
                  Semantics(
                    label: 'Enable $title notifications',
                    child: Switch.adaptive(
                      key: Key('notification-switch-$key'),
                      value: value,
                      onChanged: isSaving
                          ? null
                          : (nextValue) => _updatePreference(key, nextValue),
                      activeTrackColor: AppColors.employeeHeader,
                      activeThumbColor: Colors.white,
                      inactiveTrackColor: AppColors.employeeBorder,
                      inactiveThumbColor: Colors.white,
                    ),
                  ),
              ],
            ),
          ),
          if (hasFeedback)
            Padding(
              padding: const EdgeInsets.only(
                left: AppSpacing.lg,
                right: AppSpacing.lg,
                bottom: AppSpacing.md,
              ),
              child: _feedbackFor(key),
            ),
        ],
      ),
    );
  }

  Widget _skeletonRow(int index, Color color) {
    return Container(
      key: Key('notification-preferences-skeleton-row-$index'),
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.lg,
        vertical: AppSpacing.lg,
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  width: index.isEven ? 142 : 164,
                  height: 13,
                  decoration: BoxDecoration(
                    color: color,
                    borderRadius: AppRadius.borderPill,
                  ),
                ),
                const SizedBox(height: AppSpacing.md),
                Container(
                  width: index.isEven ? 204 : 176,
                  height: 10,
                  decoration: BoxDecoration(
                    color: color,
                    borderRadius: AppRadius.borderPill,
                  ),
                ),
              ],
            ),
          ),
          Container(
            width: 48,
            height: 26,
            decoration: BoxDecoration(
              color: color,
              borderRadius: AppRadius.borderPill,
            ),
          ),
        ],
      ),
    );
  }

  Widget _loadingCard(Color color) {
    return FeatureSectionCard(
      padding: EdgeInsets.zero,
      borderColor: AppColors.employeeBorder,
      borderRadius: AppRadius.borderXxl,
      borderWidth: 1,
      child: Column(
        children: List.generate(5, (index) {
          return Column(
            children: [
              _skeletonRow(index, color),
              if (index != 4)
                const Divider(height: 1, color: AppColors.employeeBorder),
            ],
          );
        }),
      ),
    );
  }

  Widget _preferenceCard() {
    Widget divider() => const Divider(
          height: 1,
          color: AppColors.employeeBorder,
        );

    return FeatureSectionCard(
      padding: EdgeInsets.zero,
      borderColor: AppColors.employeeBorder,
      borderRadius: AppRadius.borderXxl,
      borderWidth: 1,
      child: Column(
        children: [
          _preferenceRow(
            key: NotificationPreferencesScreen.keyTripUpdates,
            title: 'Trip updates',
            description: 'Cab assignment, arrival time and trip status.',
            value: _tripUpdates,
          ),
          divider(),
          _preferenceRow(
            key: NotificationPreferencesScreen.keyScheduleChanges,
            title: 'Schedule changes',
            description: 'Changes to your trip time, route or schedule.',
            value: _scheduleChanges,
          ),
          divider(),
          _preferenceRow(
            key: NotificationPreferencesScreen.keySupportComplaints,
            title: 'Support updates',
            description: 'Replies and updates to your support requests.',
            value: _supportComplaints,
          ),
          divider(),
          _preferenceRow(
            key: 'safetySos',
            title: 'Safety & SOS',
            description: 'Essential safety and emergency alerts.',
            value: true,
            alwaysOn: true,
          ),
          divider(),
          _preferenceRow(
            key: NotificationPreferencesScreen.keyPromotional,
            title: 'Product updates',
            description: 'New features and app announcements.',
            value: _promotional,
          ),
        ],
      ),
    );
  }

  Widget _deviceNotificationsBanner() {
    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: AppColors.warningContainer,
        borderRadius: AppRadius.borderLg,
        border: Border.all(color: AppColors.warning.withAlpha(75)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Icon(
                Icons.notifications_off_rounded,
                color: AppColors.warningText,
                size: 21,
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Device notifications are off',
                      style: AppTypography.bodyMedium(
                        color: AppColors.warningText,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    Text(
                      'Turn them on in your device settings to receive alerts.',
                      style: AppTypography.caption(
                        color: AppColors.warningText,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          Align(
            alignment: Alignment.centerRight,
            child: OutlinedButton.icon(
              onPressed: _openDeviceSettings,
              icon: const Icon(Icons.settings_rounded, size: 16),
              label: const Text('Open settings'),
              style: OutlinedButton.styleFrom(
                foregroundColor: AppColors.employeeHeader,
                backgroundColor: Colors.white,
                side: const BorderSide(color: AppColors.employeeBorder),
                visualDensity: VisualDensity.compact,
              ),
            ),
          ),
          if (_settingsError != null) ...[
            const SizedBox(height: AppSpacing.xs),
            Text(
              _settingsError!,
              style: AppTypography.caption(color: AppColors.errorText),
            ),
          ],
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = EmployeePalette.of(context);

    return Scaffold(
      backgroundColor: p.background,
      appBar: const EmployeeBrandedAppBar(title: 'Notification Preferences'),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.lg,
            AppSpacing.lg,
            AppSpacing.lg,
            AppSpacing.xl,
          ),
          children: [
            Text(
              'Choose what you want to be notified about',
              style: AppTypography.h4(
                color: p.textPrimary,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: AppSpacing.xs),
            Text(
              'Manage the updates you receive from AdhocX.',
              style: AppTypography.body(color: p.textSecondary),
            ),
            const SizedBox(height: AppSpacing.lg),
            if (!_deviceNotificationsEnabled && !_loading) ...[
              _deviceNotificationsBanner(),
              const SizedBox(height: AppSpacing.md),
            ],
            if (_loadError != null && !_loading) ...[
              _LoadErrorNotice(
                message: _loadError!,
                onRetry: _loadPreferences,
              ),
              const SizedBox(height: AppSpacing.md),
            ],
            if (_loading)
              _loadingCard(p.border.withAlpha(110))
            else
              _preferenceCard(),
            const SizedBox(height: AppSpacing.md),
            Text(
              'Safety & SOS alerts are always on to help keep you safe.',
              style: AppTypography.caption(color: p.textSecondary),
            ),
          ],
        ),
      ),
    );
  }
}

class _LoadErrorNotice extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;

  const _LoadErrorNotice({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: AppSpacing.sm,
      ),
      decoration: BoxDecoration(
        color: AppColors.infoContainer,
        borderRadius: AppRadius.borderLg,
      ),
      child: Row(
        children: [
          Expanded(
            child: Text(
              message,
              style: AppTypography.caption(color: AppColors.infoText),
            ),
          ),
          TextButton(onPressed: onRetry, child: const Text('Retry')),
        ],
      ),
    );
  }
}
