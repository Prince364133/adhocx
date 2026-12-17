import 'dart:async';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:adhocx_vendor/presentation/edge_cases/network_offline_widget.dart';
import 'package:adhocx_vendor/services/connectivity_service.dart';
import 'package:adhocx_vendor/services/edge_case_manager.dart';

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
      EdgeCaseManager.instance
        ..setNetworkOnline(true)
        ..setNetworkChecking(false);
    });

    test('marks offline immediately when connectivity emits none', () async {
      expect(service.isOnline, isTrue);

      controller.add([ConnectivityResult.none]);
      // Allow the broadcast stream event to be delivered.
      await Future<void>.delayed(Duration.zero);
      await Future<void>.delayed(const Duration(milliseconds: 10));

      expect(service.isOnline, isFalse);
    });

    test('stays offline until the initial reachability check succeeds',
        () async {
      service.dispose();
      final probeStarted = Completer<void>();
      final probeResultCompleter = Completer<bool>();
      service = ConnectivityService(
        connectivityStream: controller.stream,
        connectivityCheck: () async => [ConnectivityResult.wifi],
        reachabilityProbe: () {
          if (!probeStarted.isCompleted) probeStarted.complete();
          return probeResultCompleter.future;
        },
        autoStart: false,
      );

      expect(service.isOnline, isFalse);
      expect(service.hasCompletedFirstCheck, isFalse);

      final recheck = service.recheckNow();
      await probeStarted.future;
      expect(service.isOnline, isFalse);
      expect(service.isChecking, isTrue);

      probeResultCompleter.complete(true);
      await recheck;
      expect(service.isOnline, isTrue);
      expect(service.hasCompletedFirstCheck, isTrue);
    });

    test('a stale online probe cannot overwrite a newer interface-down event',
        () async {
      service.dispose();
      final probeStarted = Completer<void>();
      final probeResultCompleter = Completer<bool>();
      service = ConnectivityService(
        connectivityStream: controller.stream,
        connectivityCheck: () async => [ConnectivityResult.wifi],
        reachabilityProbe: () {
          if (!probeStarted.isCompleted) probeStarted.complete();
          return probeResultCompleter.future;
        },
      );

      await probeStarted.future;
      controller.add([ConnectivityResult.none]);
      await Future<void>.delayed(Duration.zero);
      expect(service.isOnline, isFalse);

      probeResultCompleter.complete(true);
      await Future<void>.delayed(const Duration(milliseconds: 10));
      expect(service.isOnline, isFalse);
      expect(service.hasCompletedFirstCheck, isTrue);
    });

    test('a timed-out reachability probe resolves to offline', () async {
      service.dispose();
      service = ConnectivityService(
        connectivityStream: controller.stream,
        connectivityCheck: () async => [ConnectivityResult.wifi],
        reachabilityProbe: () => Completer<bool>().future,
        probeTimeout: const Duration(milliseconds: 10),
        autoStart: false,
      );

      await service.recheckNow();

      expect(service.isOnline, isFalse);
      expect(service.isChecking, isFalse);
      expect(service.hasCompletedFirstCheck, isTrue);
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

    test(
        'transport failures probe offline and an HTTP response restores online',
        () async {
      probeResult = false;
      service.reportTransportFailure();
      await Future<void>.delayed(const Duration(milliseconds: 20));
      expect(service.isOnline, isFalse);

      service.reportHttpResponse();
      expect(service.isOnline, isTrue);
      expect(service.hasCompletedFirstCheck, isTrue);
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

    testWidgets('root offline gate shows checking state during initial probe',
        (tester) async {
      EdgeCaseManager.instance
        ..setNetworkOnline(false)
        ..setNetworkChecking(true);

      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: NetworkOfflineWidget(isBannerOnly: false),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('Checking your connection'), findsOneWidget);
      expect(find.text('You are offline'), findsNothing);
    });
  });
}
