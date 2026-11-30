import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'app.dart';
import 'repositories/http_employee_auth_repository.dart';
import 'repositories/http_employee_rider_repository.dart';
import 'services/employee_api_client.dart';
import 'state/employee_auth_provider.dart';
import 'state/employee_data_provider.dart';
import 'state/employee_permission_provider.dart';
import 'theme/theme_provider.dart';
import 'state/employee_feature_provider.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();

  final apiClient = EmployeeApiClient();
  final authRepository = HttpEmployeeAuthRepository(client: apiClient);
  final riderRepository = HttpEmployeeRiderRepository(client: apiClient);

  runApp(
    MultiProvider(
      providers: [
        Provider<EmployeeApiClient>.value(value: apiClient),
        Provider<HttpEmployeeRiderRepository>.value(value: riderRepository),
        ChangeNotifierProvider(
          create: (_) => EmployeeAuthProvider(repository: authRepository),
        ),
        ChangeNotifierProvider(
          create: (_) => EmployeeDataProvider(repository: riderRepository),
        ),
        ChangeNotifierProvider(
          create: (_) => EmployeePermissionProvider(),
        ),
        ChangeNotifierProxyProvider2<EmployeeAuthProvider,
            EmployeeDataProvider, EmployeeFeatureProvider>(
          create: (_) => EmployeeFeatureProvider(),
          update: (_, auth, data, features) {
            final state = features ?? EmployeeFeatureProvider();
            if (auth.isAuthenticated) {
              data.loadNoShows().then((_) {
                final count = data.noShowCount;
                if (count != null) {
                  state.syncNoShowSnapshotFromServer(
                    count: count,
                    history: data.noShowHistory,
                  );
                }
              });
            } else {
              if (data.noShowCount != null) data.clear();
              if (state.noShowCount != 0 || state.noShowHistory.isNotEmpty) {
                state.syncNoShowSnapshotFromServer(
                  count: 0,
                  history: const [],
                );
              }
            }
            return state;
          },
        ),
        ChangeNotifierProvider(create: (_) => ThemeProvider()),
      ],
      child: const EmployeeApp(),
    ),
  );
}
