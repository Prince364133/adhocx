import 'dart:async';

import 'package:adhocx_employee/services/connectivity_service.dart';
import 'package:adhocx_employee/shared/components/feedback/network_offline_overlay.dart';
import 'package:adhocx_employee/theme/app_theme.dart';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('ConnectivityService', () {
    late StreamController<List<ConnectivityResult>> controller;
    late bool probeResult;
    late ConnectivityService service;

    ConnectivityService buildService({Duration debounce = Duration.zero}) {
      return ConnectivityService(
        connectivityStream: controller.stream,
        connectivityCheck: () async => [ConnectivityResult.wifi],
        reachabilityProbe: () async => probeResult,
        debounce: debounce,
      );
    }

    setUp(() async {
      controller = StreamController<List<ConnectivityResult>>.broadcast();
      probeResult = true;
      service = buildService();
      await Future<void>.delayed(const Duration(milliseconds: 20));
    });

    tearDown(() async {
      service.dispose();
      await controller.close();
    });

    test('detects offline immediately on none and recovers on reconnect',
        () async {
      expect(service.isOnline, isTrue);

      controller.add([ConnectivityResult.none]);
      await Future<void>.delayed(Duration.zero);
      await Future<void>.delayed(const Duration(milliseconds: 10));
      expect(service.isOnline, isFalse);

      // Interface returns — probe verifies real connectivity.
      probeResult = true;
      controller.add([ConnectivityResult.wifi]);
      await Future<void>.delayed(const Duration(milliseconds: 50));
      expect(service.isOnline, isTrue);
    });

    testWidgets('NetworkOfflineOverlay renders and retries connection',
        (tester) async {
      probeResult = false;
      service.dispose();
      service = buildService(debounce: const Duration(milliseconds: 5));
      ConnectivityService.instance = service;
      await tester.pump(const Duration(milliseconds: 50));
      expect(service.isOnline, isFalse);

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          home: const Scaffold(body: NetworkOfflineOverlay()),
        ),
      );
      await tester.pump();

      expect(find.text('You are offline'), findsOneWidget);
      expect(find.text('RETRY CONNECTION'), findsOneWidget);

      // Link restored — tapping retry re-probes and flips back online.
      probeResult = true;
      await tester.tap(find.text('RETRY CONNECTION'));
      await tester.pump(const Duration(milliseconds: 100));

      expect(service.isOnline, isTrue);
    });
  });
}
