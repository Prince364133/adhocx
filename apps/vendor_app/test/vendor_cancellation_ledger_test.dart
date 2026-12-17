import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

import 'package:adhocx_vendor/core/config/feature_flags.dart';
import 'package:adhocx_vendor/services/auth_service.dart';
import 'package:adhocx_vendor/user/payments/user_payments_screen.dart';

class _StubHttpClient extends http.BaseClient {
  final Future<http.Response> Function(http.BaseRequest request) handler;

  _StubHttpClient(this.handler);

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    final response = await handler(request);
    return http.StreamedResponse(
      Stream<List<int>>.value(utf8.encode(response.body)),
      response.statusCode,
      headers: response.headers,
      request: request,
    );
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUpAll(() {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(
      const MethodChannel('plugins.it_nomads.com/flutter_secure_storage'),
      (MethodCall call) async => null,
    );
  });

  setUp(() {
    SharedPreferences.setMockInitialValues(<String, Object>{});
    FeatureFlags.setVendorWalletEnabledForTesting(false);
    AuthService.instance.setCurrentUser(
      UserModel(
        id: 'vendor-1',
        phone: '+919876543210',
        fullName: 'Acme Corp',
        role: 'VENDOR',
        hasPassword: true,
        isOnboarded: true,
        vendorProfile: const {'verificationStatus': 'VERIFIED'},
      ),
    );
  });

  tearDown(() {
    FeatureFlags.setVendorWalletEnabledForTesting(false);
    AuthService.instance.setCurrentUser(null);
  });

  testWidgets('wallet-disabled vendor sees only trip-linked cancellation entries',
      (WidgetTester tester) async {
    final requestedPaths = <String>[];
    final client = _StubHttpClient((request) async {
      requestedPaths.add(request.url.path);
      if (request.url.path.endsWith('/payments/wallet/cancellation-ledger')) {
        return http.Response(
          jsonEncode([
            {
              'id': 'fine-1',
              'tripId': 'trip-123',
              'entryType': 'DEBIT',
              'amount': 100,
              'description': 'Cancellation charge',
              'status': 'COMPLETED',
              'createdAt': '2026-12-09T10:00:00.000Z',
            },
            {
              'id': 'refund-1',
              'tripId': 'trip-123',
              'entryType': 'CREDIT',
              'amount': 400,
              'description': 'Post-OTP cancellation refund',
              'status': 'COMPLETED',
              'createdAt': '2026-12-09T10:00:00.000Z',
            },
          ]),
          200,
          headers: {'content-type': 'application/json'},
        );
      }
      return http.Response('[]', 200, headers: {'content-type': 'application/json'});
    });

    await http.runWithClient(() async {
      await tester.pumpWidget(
        const MaterialApp(home: UserPaymentsScreen(openTopUpOnLoad: true)),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 250));
      await tester.pump();

      expect(find.text('Cancellation History'), findsOneWidget);
      expect(find.text('Cancellation charge'), findsOneWidget);
      expect(find.text('Cancellation refund'), findsOneWidget);
      expect(find.text('Trip: trip-123'), findsNWidgets(2));
      expect(find.textContaining('Top Up'), findsNothing);
      expect(find.textContaining('Available AdhocX Balance'), findsNothing);
      expect(
        requestedPaths.any((path) => path.endsWith('/payments/wallet/cancellation-ledger')),
        isTrue,
      );
      expect(
        requestedPaths.any((path) => path.endsWith('/payments/wallet')),
        isFalse,
      );
      expect(
        requestedPaths.any((path) => path.contains('/wallet/top-up/')),
        isFalse,
      );
    }, () => client);
  });
}
