import 'dart:async';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:adhocx/presentation/edge_cases/network_offline_widget.dart';
import 'package:adhocx/services/connectivity_service.dart';
import 'package:adhocx/services/edge_case_manager.dart';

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
      // Let the initial recheckNow() prime complete so it cannot race later
      // assertions.
      await Future<void>.delayed(const Duration(milliseconds: 20));
    });

    tearDown(() async {
      service.dispose();
      await controller.close();
      EdgeCaseManager.instance.setNetworkOnline(true);
    });

    test('marks offline immediately when connectivity emits none', () async {
      expect(service.isOnline, isTrue);

      controller.add([ConnectivityResult.none]);
      // Allow the broadcast stream event to be delivered.
      await Future<void>.delayed(Duration.zero);
      await Future<void>.delayed(const Duration(milliseconds: 10));

      expect(service.isOnline, isFalse);
    });

    test('detects dead Wi-Fi via probe failure and recovers on recheckNow',
        () async {
      // Interface is up but the reachability probe fails (dead Wi-Fi /
      // captive portal).
      probeResult = false;
      service.dispose();
      service = buildService(debounce: const Duration(milliseconds: 5));

      controller.add([ConnectivityResult.wifi]);
      await Future<void>.delayed(const Duration(milliseconds: 100));

      expect(service.isOnline, isFalse);

      // Link comes back — probe succeeds again.
      probeResult = true;
      await service.recheckNow();

      expect(service.isOnline, isTrue);
    });

    testWidgets('root offline overlay renders immediately when offline',
        (tester) async {
      EdgeCaseManager.instance.setNetworkOnline(true);

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ListenableBuilder(
              listenable: EdgeCaseManager.instance,
              builder: (context, _) {
                return EdgeCaseManager.instance.isNetworkOnline
                    ? const Center(child: Text('HOME_SCREEN'))
                    : const NetworkOfflineWidget(isBannerOnly: false);
              },
            ),
          ),
        ),
      );
      await tester.pump();
      expect(find.text('HOME_SCREEN'), findsOneWidget);

      // Connectivity drops — overlay must appear on the next frame.
      EdgeCaseManager.instance.setNetworkOnline(false);
      await tester.pump();

      expect(find.text('HOME_SCREEN'), findsNothing);
      expect(find.text('You are offline'), findsOneWidget);
      expect(find.text('RETRY CONNECTION'), findsOneWidget);
    });
  });
}
