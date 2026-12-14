import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:adhocx/presentation/corporate_ets/data/corporate_ets_api.dart';
import 'package:adhocx/presentation/corporate_ets/data/corporate_models.dart';
import 'package:adhocx/presentation/corporate_ets/logic/corporate_device.dart';
import 'package:adhocx/presentation/corporate_ets/logic/corporate_ets_coordinator.dart';
import 'package:adhocx/presentation/corporate_ets/logic/corporate_telemetry_scheduler.dart';
import 'package:adhocx/presentation/corporate_ets/widgets/stop_boarding_panel.dart';

class _FakeEtsApi implements CorporateEtsApi {
  String? recordedNoShowReason;
  String? recordedNoShowStopId;

  @override
  Future<dynamic> markNoShow(
    String routeId,
    String stopId, {
    required String reason,
    double? lat,
    double? lng,
  }) async {
    recordedNoShowStopId = stopId;
    recordedNoShowReason = reason;
    return {'status': 'NO_SHOW'};
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => Future<dynamic>.value(<String, dynamic>{});
}

class _FakeDevice implements CorporateDevice {
  @override
  Future<CorporateFix?> currentFix() async => CorporateFix(
        latitude: 17.42,
        longitude: 78.36,
        recordedAt: DateTime.now(),
        accuracyM: 8,
      );

  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

class _FakeTelemetry extends CorporateTelemetryScheduler {
  _FakeTelemetry(CorporateEtsApi api) : super(api: api, source: _NoopSource());
}

class _NoopSource implements CorporateTelemetrySource {
  @override
  Future<void> start() async {}

  @override
  Future<CorporateFix?> latestFix({required Duration maxAge}) async => null;

  @override
  Future<int?> batteryPct() async => null;

  @override
  Future<void> stop() async {}
}

void main() {
  testWidgets('automatically opens CorporateNoShowBottomSheet when 5-min wait timer expires and submits driver reason', (tester) async {
    final now = DateTime.utc(2026, 12, 20, 3, 0, 0);
    final api = _FakeEtsApi();
    final coordinator = CorporateEtsCoordinator(
      api: api,
      telemetry: _FakeTelemetry(api),
      clock: () => now,
    );
    String? updatedMsg;

    final stop = CorporateStop(
      stopId: 'stop-2',
      sequence: 2,
      stopType: 'PICKUP',
      status: CorporateStopStatus.arrived,
      rawStatus: 'ARRIVED',
      employeeName: 'Ananya Sharma',
      actualArrivalTime: now.subtract(const Duration(seconds: 305)), // > 5 mins elapsed
      dwellBufferSeconds: 300,
    );

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: SingleChildScrollView(
            child: StopBoardingPanel(
              routeId: 'route-login-1',
              stop: stop,
              coordinator: coordinator,
              device: _FakeDevice(),
              onStopUpdated: (msg) async {
                updatedMsg = msg;
              },
            ),
          ),
        ),
      ),
    );

    // Post-frame callback should open the bottom sheet automatically!
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('corporate-noshow-bottom-sheet')), findsOneWidget);
    expect(find.text('5-Min Waiting Time Over'), findsOneWidget);

    // Choose 'Other', type custom reason, and submit
    await tester.tap(find.byKey(const Key('corporate-noshow-reason-Other')));
    await tester.pumpAndSettle();

    await tester.enterText(
      find.byKey(const Key('corporate-noshow-other')),
      'Employee unreachable at gate',
    );
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const Key('corporate-noshow-confirm')));
    await tester.pumpAndSettle();

    expect(api.recordedNoShowStopId, 'stop-2');
    expect(api.recordedNoShowReason, 'Employee unreachable at gate');
    expect(updatedMsg, contains('No-show recorded'));
  });
}
