import 'package:adhocx_employee/features/home/no_shows_screen.dart';
import 'package:adhocx_employee/repositories/http_employee_rider_repository.dart';
import 'package:adhocx_employee/services/employee_api_client.dart';
import 'package:adhocx_employee/state/employee_data_provider.dart';
import 'package:adhocx_employee/state/employee_feature_provider.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  testWidgets(
    'shows Request Manager at three no-shows and submits a non-empty request',
    (tester) async {
      SharedPreferences.setMockInitialValues({});
      final preferences = await SharedPreferences.getInstance();
      final features = EmployeeFeatureProvider(preferences: preferences);
      final apiClient = EmployeeApiClient(
        baseUrl: 'http://localhost:7001/api/v1',
        httpClient: MockClient((request) async {
          if (request.method == 'POST') {
            expect(
              request.url.path,
              endsWith('/corporate/me/no-shows/reactivation-request'),
            );
            expect(
              request.body,
              contains('I have arranged reliable transport.'),
            );
            return http.Response(
              '{"data":{"id":"request-1","status":"PENDING","explanation":"I have arranged reliable transport.","submittedAt":"2026-11-30T10:00:00.000Z","reviewedAt":null,"managerNotes":null}}',
              201,
              headers: {'content-type': 'application/json'},
            );
          }
          expect(request.url.path, endsWith('/corporate/me/no-shows'));
          return http.Response(
            '{"data":{"employeeId":"emp-1","count":3,"limit":3,"blocked":true,"history":[{"id":"stop-3","number":3,"date":"2026-11-24","time":"2026-11-24T12:48:00.000Z","tripType":"Evening Logout","tripReference":"route-3","status":"Confirmed"},{"id":"stop-2","number":2,"date":"2026-11-18","time":"2026-11-18T02:40:00.000Z","tripType":"Morning Pickup","tripReference":"route-2","status":"Confirmed"}],"reactivationRequest":null}}',
            200,
            headers: {'content-type': 'application/json'},
          );
        }),
      );
      final data = EmployeeDataProvider(
        repository: HttpEmployeeRiderRepository(client: apiClient),
      );
      await tester.runAsync(() async {
        while (features.isLoading) {
          await Future<void>.delayed(const Duration(milliseconds: 1));
        }
      });
      await tester.pumpWidget(
        MultiProvider(
          providers: [
            ChangeNotifierProvider.value(value: features),
            ChangeNotifierProvider.value(value: data),
          ],
          child: const MaterialApp(home: MyNoShowsScreen()),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));

      expect(find.text('3 of 3'), findsOneWidget);
      expect(find.text('Request Manager'), findsOneWidget);
      expect(find.textContaining('route-3'), findsOneWidget);
      await tester.tap(find.text('Request Manager'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));

      expect(find.text('Request Transportation Reactivation'), findsOneWidget);
      expect(find.text('Explanation'), findsOneWidget);
      await tester.tap(find.text('Submit Request'));
      await tester.pump();
      expect(
        find.text('Please enter an explanation before submitting.'),
        findsOneWidget,
      );

      await tester.enterText(
        find.byType(TextField),
        'I have arranged reliable transport.',
      );
      await tester.tap(find.text('Submit Request'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 400));

      expect(
        find.text(
          'Your reactivation request has been submitted successfully and is awaiting manager approval.',
        ),
        findsOneWidget,
      );
      expect(find.text('Pending Manager Approval'), findsOneWidget);
      expect(find.text('Request Manager'), findsNothing);
      expect(find.text('Approve'), findsNothing);
      expect(find.text('Reject'), findsNothing);
    },
  );
}
