import 'package:flutter/foundation.dart';

class AuthRouteRefreshNotifier extends ChangeNotifier {
  AuthRouteRefreshNotifier._();

  static final AuthRouteRefreshNotifier instance = AuthRouteRefreshNotifier._();

  void refresh() => notifyListeners();
}
