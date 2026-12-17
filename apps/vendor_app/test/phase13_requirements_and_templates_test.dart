import 'package:adhocx_vendor/user/requirements/models/cab_cart_item.dart';
import 'package:adhocx_vendor/user/requirements/models/fleet_template_model.dart';
import 'package:adhocx_vendor/user/requirements/requirement_draft_provider.dart';
import 'package:adhocx_vendor/user/requirements/user_requirements_list_screen.dart';
import 'package:adhocx_vendor/user/requirements/widgets/saved_templates_modal.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

void main() {
  group('Phase 13: Requirements Card Mapping & Run Today 1-Click Schedule', () {
    testWidgets(
      'renders 1 Cabs Batch, 1x SEDAN, Progress: 0/1 Fulfilled even for legacy cancelled 0-quantity rows',
      (tester) async {
        await tester.pumpWidget(
          const MaterialApp(
            home: UserRequirementsListScreen(
              initialRawRequirements: [
                {
                  'id': 'req-legacy-cancel',
                  'vehicleType': 'SEDAN',
                  'quantity': 0,
                  'assignedQuantity': 0,
                  'status': 'CANCELLED',
                  'pickupAddress': 'Office Hub, Madhapur',
                  'dropAddress': 'Airport Terminal 1',
                  'totalAmount': 900,
                  'notes':
                      '[Batch: BATCH_1 | Group: Corporate Fleet Manifest | Cab: 1/1] | Pickup: Office | Passengers: 2',
                },
              ],
            ),
          ),
        );
        await tester.pump();

        expect(find.text('0 Cabs Batch'), findsNothing);
        expect(find.textContaining('0x SEDAN'), findsNothing);
        expect(find.text('Progress: 0/0 Fulfilled'), findsNothing);

        expect(find.text('1 Cabs Batch'), findsOneWidget);
        expect(find.text('1x SEDAN'), findsOneWidget);
        expect(find.text('Progress: 0/1 Fulfilled'), findsOneWidget);
      },
    );

    testWidgets(
      'SavedTemplatesModal Run Today deploys immediately and navigates straight to live Trip Details',
      (tester) async {
        FleetTemplate? deployedTemplate;
        Map<String, dynamic>? navigatedExtra;

        final template = FleetTemplate(
          id: 'tmpl-1',
          name: 'Morning Office Shift',
          createdAt: DateTime(2026, 12, 11, 9, 0),
          cabs: [
            CabCartItem(
              id: 'cab-1',
              vehicleType: 'SEDAN',
              vehicleLabel: 'Sedan',
              passengers: 2,
              pickupAddress: 'Office Hub',
              pickupLat: 17.44,
              pickupLng: 78.38,
              dropAddress: 'HiTech City',
              dropLat: 17.45,
              dropLng: 78.39,
              tripType: 'One Way',
              pickupDate: '2026-12-11',
              pickupTime: '11:30 AM',
              reportingDateTime: DateTime(2026, 12, 11, 11, 30),
              estimatedFare: 900,
            ),
          ],
        );

        await tester.pumpWidget(
          MultiProvider(
            providers: [
              ChangeNotifierProvider(create: (_) => RequirementDraftProvider()),
            ],
            child: MaterialApp(
              home: Builder(
                builder: (context) => Scaffold(
                  body: ElevatedButton(
                    onPressed: () {
                      showModalBottomSheet(
                        context: context,
                        builder: (_) => SavedTemplatesModal(
                          initialTemplates: [template],
                          onDeployTemplate: (tmpl) async {
                            deployedTemplate = tmpl;
                            return [
                              {
                                'id': 'req-live-999',
                                'status': 'DISPATCHING',
                                'vehicleType': 'SEDAN',
                              },
                            ];
                          },
                          onNavigateToDetails: (ctx, extra) {
                            navigatedExtra = extra;
                          },
                        ),
                      );
                    },
                    child: const Text('Open Saved Templates'),
                  ),
                ),
              ),
            ),
          ),
        );

        await tester.tap(find.text('Open Saved Templates'));
        await tester.pumpAndSettle();

        expect(find.text('Morning Office Shift'), findsOneWidget);
        expect(find.text('1 Cabs Batch'), findsOneWidget);

        await tester.tap(find.text('Run Today (1-Click Schedule)'));
        await tester.pumpAndSettle();

        expect(deployedTemplate?.id, 'tmpl-1');
        expect(navigatedExtra, isNotNull);
        expect(navigatedExtra!['requirementId'], 'req-live-999');
        expect(navigatedExtra!['groupName'], 'Morning Office Shift');
      },
    );

    testWidgets(
      'SavedTemplatesModal multi-cab Run Today includes isBatch=true, totalCabs, and all batchItems',
      (tester) async {
        Map<String, dynamic>? navigatedExtra;

        final template = FleetTemplate(
          id: 'tmpl-multi',
          name: 'Evening Campus Shuttle',
          createdAt: DateTime(2026, 12, 11, 18, 0),
          cabs: [
            CabCartItem(
              id: 'cab-a',
              vehicleType: 'SEDAN',
              vehicleLabel: 'Sedan',
              passengers: 3,
              pickupAddress: 'Tower A',
              pickupLat: 17.44,
              pickupLng: 78.38,
              dropAddress: 'Kukatpally',
              dropLat: 17.49,
              dropLng: 78.40,
              tripType: 'One Way',
              pickupDate: '2026-12-11',
              pickupTime: '06:30 PM',
              reportingDateTime: DateTime(2026, 12, 11, 18, 30),
              estimatedFare: 850,
            ),
            CabCartItem(
              id: 'cab-b',
              vehicleType: 'SUV',
              vehicleLabel: 'SUV',
              passengers: 5,
              pickupAddress: 'Tower B',
              pickupLat: 17.44,
              pickupLng: 78.38,
              dropAddress: 'Gachibowli',
              dropLat: 17.43,
              dropLng: 78.34,
              tripType: 'One Way',
              pickupDate: '2026-12-11',
              pickupTime: '06:30 PM',
              reportingDateTime: DateTime(2026, 12, 11, 18, 30),
              estimatedFare: 1250,
            ),
          ],
        );

        await tester.pumpWidget(
          MultiProvider(
            providers: [
              ChangeNotifierProvider(create: (_) => RequirementDraftProvider()),
            ],
            child: MaterialApp(
              home: Builder(
                builder: (context) => Scaffold(
                  body: ElevatedButton(
                    onPressed: () {
                      showModalBottomSheet(
                        context: context,
                        builder: (_) => SavedTemplatesModal(
                          initialTemplates: [template],
                          onDeployTemplate: (_) async => [
                            {'id': 'req-multi-1', 'vehicleType': 'SEDAN', 'status': 'DISPATCHING'},
                            {'id': 'req-multi-2', 'vehicleType': 'SUV', 'status': 'DISPATCHING'},
                          ],
                          onNavigateToDetails: (ctx, extra) {
                            navigatedExtra = extra;
                          },
                        ),
                      );
                    },
                    child: const Text('Open Multi Templates'),
                  ),
                ),
              ),
            ),
          ),
        );

        await tester.tap(find.text('Open Multi Templates'));
        await tester.pumpAndSettle();

        expect(find.text('2 Cabs Batch'), findsOneWidget);
        await tester.tap(find.text('Run Today (1-Click Schedule)'));
        await tester.pumpAndSettle();

        expect(navigatedExtra, isNotNull);
        expect(navigatedExtra!['isBatch'], isTrue);
        expect(navigatedExtra!['totalCabs'], 2);
        expect(navigatedExtra!['batchItems'], isList);
        expect((navigatedExtra!['batchItems'] as List).length, 2);
      },
    );
  });
}
