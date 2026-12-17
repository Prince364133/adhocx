import 'package:flutter/material.dart';
import 'package:flutter/foundation.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:provider/provider.dart';
import 'app.dart';
import 'repositories/http_employee_auth_repository.dart';
import 'repositories/http_employee_rider_repository.dart';
import 'services/connectivity_service.dart';
import 'services/employee_api_client.dart';
import 'services/employee_push_notification_service.dart';
import 'state/employee_auth_provider.dart';
import 'state/employee_data_provider.dart';
import 'state/employee_permission_provider.dart';
import 'theme/theme_provider.dart';
import 'state/employee_feature_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();

  if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
    try {
      await Firebase.initializeApp();
    } catch (e) {
      debugPrint('[EmployeeApp] Firebase initialization notice: $e');
    }
  }

  // Warm the connectivity singleton so monitoring starts before first frame.
  ConnectivityService.instance;

  final apiClient = EmployeeApiClient();
  final pushNotificationService =
      EmployeePushNotificationService(apiClient: apiClient);
  final authRepository = HttpEmployeeAuthRepository(client: apiClient);
  final riderRepository = HttpEmployeeRiderRepository(client: apiClient);
  final prefs = await SharedPreferences.getInstance();

  final dataProvider = EmployeeDataProvider(
    repository: riderRepository,
    preferences: prefs,
  );
  final authProvider = EmployeeAuthProvider(repository: authRepository);
  final featureProvider = EmployeeFeatureProvider(
    preferences: prefs,
    dataProvider: dataProvider,
    authProvider: authProvider,
  );

  // Clear only employee-specific cached state when the session ends —
  // device preferences such as theme and language are preserved.
  void clearEmployeeState() {
    dataProvider.clear();
    featureProvider.clearUserData();
  }

  // A definitively rejected session (refresh refused / fresh token still
  // 401) resets auth state; the router's refreshListenable then redirects
  // protected routes to the public login flow.
  apiClient.onSessionInvalidated = () {
    authProvider.handleSessionExpired();
    clearEmployeeState();
  };
  authProvider.onSessionCleared = clearEmployeeState;
  authProvider.onBeforeSessionCleared =
      pushNotificationService.unregisterDeviceToken;

  runApp(
    MultiProvider(
      providers: [
        Provider<EmployeeApiClient>.value(value: apiClient),
        Provider<EmployeePushNotificationService>.value(
          value: pushNotificationService,
        ),
        Provider<HttpEmployeeRiderRepository>.value(value: riderRepository),
        Provider<SharedPreferences>.value(value: prefs),
        ChangeNotifierProvider<EmployeeDataProvider>.value(
          value: dataProvider,
        ),
        ChangeNotifierProvider<EmployeeAuthProvider>.value(value: authProvider),
        ChangeNotifierProvider(
          create: (_) => EmployeePermissionProvider(),
        ),
        ChangeNotifierProvider<EmployeeFeatureProvider>.value(
          value: featureProvider,
        ),
        ChangeNotifierProvider(create: (_) => ThemeProvider()),
      ],
      child: const EmployeeApp(),
    ),
  );
}
