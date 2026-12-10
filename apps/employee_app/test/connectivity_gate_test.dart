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

    testWidgets('shows checking state during the initial reachability probe',
        (tester) async {
      service.dispose();
      final probeResultCompleter = Completer<bool>();
      service = ConnectivityService(
        connectivityStream: controller.stream,
        connectivityCheck: () async => [ConnectivityResult.wifi],
        reachabilityProbe: () => probeResultCompleter.future,
        autoStart: false,
      );
      ConnectivityService.instance = service;
      final recheck = service.recheckNow();

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.lightTheme,
          darkTheme: AppTheme.darkTheme,
          home: const Scaffold(body: NetworkOfflineOverlay()),
        ),
      );
      await tester.pump();

      expect(find.text('Checking your connection'), findsOneWidget);
      expect(find.text('You are offline'), findsNothing);

      probeResultCompleter.complete(false);
      await recheck;
      await tester.pump();
      expect(find.text('You are offline'), findsOneWidget);
    });
  });
}
