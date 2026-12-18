import 'package:adhocx_vendor/core/utils/app_toast.dart';
import 'package:adhocx_vendor/core/utils/location_address_utils.dart';
import 'package:adhocx_vendor/services/user_service.dart';
import 'package:adhocx_vendor/user/requirements/models/cab_cart_item.dart';
import 'package:adhocx_vendor/user/requirements/models/fleet_template_model.dart';
import 'package:adhocx_vendor/user/requirements/requirement_draft_provider.dart';
import 'package:adhocx_vendor/user/requirements/user_requirements_list_screen.dart';
import 'package:adhocx_vendor/user/requirements/widgets/add_cab_modal_bottom_sheet.dart';
import 'package:adhocx_vendor/user/requirements/widgets/batch_requirement_details_modal.dart';
import 'package:adhocx_vendor/user/requirements/widgets/saved_templates_modal.dart';
import 'package:adhocx_vendor/user/requirements/widgets/select_route_sub_bottom_sheet.dart';
import 'package:adhocx_vendor/utils/geofence_utils.dart';
import 'package:adhocx_vendor/utils/vehicle_utils.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

void main() {
  group('LocationAddressUtils', () {
    test('extractAddress reads nested pickupLocation/dropLocation DTO addresses', () {
      final item = {
        'id': 'req-1',
        'pickupLocation': {
          'latitude': 17.4401,
          'longitude': 78.3489,
          'address': 'Gachibowli, Hyderabad, Telangana 500032',
        },
        'dropLocation': {
          'latitude': 17.2403,
          'longitude': 78.4294,
          'address': 'RGIA Airport Terminal, Shamshabad',
        },
      };

      expect(
        LocationAddressUtils.extractAddress(item, isPickup: true),
        'Gachibowli, Hyderabad, Telangana 500032',
      );
      expect(
        LocationAddressUtils.extractAddress(item, isPickup: false),
        'RGIA Airport Terminal, Shamshabad',
      );
    });

    test('summarizeBatchAddresses preserves distinct addresses and counts extras', () {
      final items = [
        {
          'pickupLocation': {'address': 'Gachibowli Circle, Hyderabad'},
          'dropLocation': {'address': 'Madhapur HITEC City, Hyderabad'},
        },
        {
          'pickupLocation': {'address': 'Gachibowli Circle, Hyderabad'},
          'dropLocation': {'address': 'Jubilee Hills Checkpost, Hyderabad'},
        },
        {
          'pickupLocation': {'address': 'Gachibowli Circle, Hyderabad'},
          'dropLocation': {'address': 'Banjara Hills Road 12, Hyderabad'},
        },
      ];

      expect(
        LocationAddressUtils.summarizeBatchAddresses(items, isPickup: true),
        'Gachibowli Circle, Hyderabad',
      );
      expect(
        LocationAddressUtils.summarizeBatchAddresses(items, isPickup: false),
        'Madhapur HITEC City, Hyderabad • Jubilee Hills Checkpost, Hyderabad • Banjara Hills Road 12, Hyderabad',
      );
    });
  });

  group('FleetTemplate & RequirementDraftProvider template editing', () {
    CabCartItem makeCab({
      required String id,
      required String pickup,
      required String drop,
    }) {
      return CabCartItem(
        id: id,
        vehicleType: 'SEDAN',
        vehicleLabel: 'Sedan',
        passengers: 3,
        pickupAddress: pickup,
        pickupLat: 17.44,
        pickupLng: 78.38,
        dropAddress: drop,
        dropLat: 17.45,
        dropLng: 78.39,
        tripType: 'One Way',
        pickupDate: '2026-12-18',
        pickupTime: '09:00 AM',
        reportingDateTime: DateTime(2026, 12, 18, 9, 0),
        estimatedFare: 700,
      );
    }

    test('FleetTemplate computes real pickupSummary and dropSummary', () {
      final template = FleetTemplate(
        id: 'tmpl-real',
        name: 'Tech Park Shuttle',
        createdAt: DateTime(2026, 12, 18),
        cabs: [
          makeCab(
            id: 'c1',
            pickup: 'Gachibowli Phase 2, Hyderabad',
            drop: 'Kondapur Botanical Garden, Hyderabad',
          ),
          makeCab(
            id: 'c2',
            pickup: 'Gachibowli Phase 2, Hyderabad',
            drop: 'Financial District, Hyderabad',
          ),
        ],
      );

      expect(template.pickupSummary, 'Gachibowli Phase 2, Hyderabad');
      expect(
        template.dropSummary,
        'Kondapur Botanical Garden, Hyderabad • Financial District, Hyderabad',
      );
      expect(
        template.routeSummary,
        'Gachibowli Phase 2, Hyderabad → Kondapur Botanical Garden, Hyderabad • Financial District, Hyderabad',
      );
    });

    test('RequirementDraftProvider.loadTemplateForEditing sets and clears editing metadata', () {
      final provider = RequirementDraftProvider();
      final createdAt = DateTime(2026, 12, 10, 8, 30);
      final lastRunAt = DateTime(2026, 12, 17, 14, 45);
      final template = FleetTemplate(
        id: 'tmpl-edit-1',
        name: 'Morning Run',
        createdAt: createdAt,
        lastRunAt: lastRunAt,
        notes: 'Original notes',
        cabs: [
          makeCab(
            id: 'c1',
            pickup: 'Waverock SEZ, Nanakramguda',
            drop: 'Miyapur Metro Station',
          ),
        ],
      );

      provider.loadTemplateForEditing(template);

      expect(provider.isEditingTemplate, isTrue);
      expect(provider.editingTemplateId, 'tmpl-edit-1');
      expect(provider.editingTemplateCreatedAt, createdAt);
      expect(provider.editingTemplateLastRunAt, lastRunAt);
      expect(provider.editingTemplateNotes, 'Original notes');
      expect(provider.cartName, 'Morning Run');
      expect(provider.cabs.length, 1);

      provider.clearEditingTemplate();
      expect(provider.isEditingTemplate, isFalse);
      expect(provider.editingTemplateId, isNull);
    });
  });

  group('Vendor real pickup/drop display & SavedTemplatesModal Edit option', () {
    testWidgets('UserRequirementsListScreen renders real pickupLocation and dropLocation addresses', (tester) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: UserRequirementsListScreen(
            initialRawRequirements: [
              {
                'id': 'req-dto-1',
                'vehicleType': 'SEDAN',
                'quantity': 1,
                'assignedQuantity': 0,
                'status': 'POSTED',
                'pickupLocation': {
                  'latitude': 17.44,
                  'longitude': 78.35,
                  'address': 'Mindspace Raheja IT Park, Madhapur',
                },
                'dropLocation': {
                  'latitude': 17.42,
                  'longitude': 78.41,
                  'address': 'Banjara Hills Road No 1, Hyderabad',
                },
                'totalAmount': 700,
                'notes': '[Batch: BATCH_REAL_1 | Group: Corporate Fleet Manifest | Cab: 1/1]',
              },
            ],
          ),
        ),
      );
      await tester.pump();

      expect(find.text('Office Hub'), findsNothing);
      expect(
        find.textContaining('Pickup: Mindspace Raheja IT Park, Madhapur', findRichText: true),
        findsOneWidget,
      );
      expect(
        find.textContaining('Drop: Banjara Hills Road No 1, Hyderabad', findRichText: true),
        findsOneWidget,
      );
    });

    testWidgets('BatchRequirementDetailsModal renders real addresses with Pickup and Drop labels', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: BatchRequirementDetailsModal(
              groupName: 'Corporate Fleet Manifest',
              batchId: 'BATCH_REAL_2',
              items: const [
                {
                  'id': 'req-cab-1',
                  'vehicleType': 'SEDAN',
                  'status': 'DISPATCHING',
                  'ratePerVehicle': 700,
                  'pickupLocation': {'address': 'DLF Cyber City, Gachibowli'},
                  'dropLocation': {'address': 'Secunderabad Railway Station'},
                  'notes': '[Batch: BATCH_REAL_2 | Cab: 1/1]',
                },
              ],
              onRefreshNeeded: () {},
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('Pickup location'), findsNothing);
      expect(find.text('Drop location'), findsNothing);
      expect(
        find.textContaining('Pickup: DLF Cyber City, Gachibowli', findRichText: true),
        findsOneWidget,
      );
      expect(
        find.textContaining('Drop: Secunderabad Railway Station', findRichText: true),
        findsOneWidget,
      );
    });

    testWidgets('SavedTemplatesModal shows real Pickup/Drop labels and exposes Edit menu action', (tester) async {
      FleetTemplate? editedTemplate;
      final provider = RequirementDraftProvider();
      final template = FleetTemplate(
        id: 'tmpl-ui-edit',
        name: 'Evening Campus Manifest',
        createdAt: DateTime(2026, 12, 18, 17, 0),
        cabs: [
          CabCartItem(
            id: 'cab-edit-1',
            vehicleType: 'SEDAN',
            vehicleLabel: 'Sedan',
            passengers: 2,
            pickupAddress: 'T-Hub Phase 2, Raidurgam',
            pickupLat: 17.43,
            pickupLng: 78.37,
            dropAddress: 'KPHB Colony Phase 1, Kukatpally',
            dropLat: 17.49,
            dropLng: 78.40,
            tripType: 'One Way',
            pickupDate: '2026-12-18',
            pickupTime: '06:00 PM',
            reportingDateTime: DateTime(2026, 12, 18, 18, 0),
            estimatedFare: 750,
          ),
        ],
      );

      await tester.pumpWidget(
        ChangeNotifierProvider.value(
          value: provider,
          child: MaterialApp(
            home: Builder(
              builder: (context) => Scaffold(
                body: ElevatedButton(
                  onPressed: () {
                    showModalBottomSheet(
                      context: context,
                      isScrollControlled: true,
                      builder: (_) => SavedTemplatesModal(
                        initialTemplates: [template],
                        onEditTemplate: (tmpl) {
                          editedTemplate = tmpl;
                        },
                      ),
                    );
                  },
                  child: const Text('Open Templates'),
                ),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Open Templates'));
      await tester.pumpAndSettle();

      expect(
        find.textContaining('Pickup: T-Hub Phase 2, Raidurgam', findRichText: true),
        findsOneWidget,
      );
      expect(
        find.textContaining('Drop: KPHB Colony Phase 1, Kukatpally', findRichText: true),
        findsOneWidget,
      );
      expect(find.textContaining('destinations'), findsNothing);

      await tester.tap(find.byIcon(Icons.more_vert));
      await tester.pumpAndSettle();

      expect(find.text('Edit'), findsOneWidget);
      expect(find.text('Rename'), findsOneWidget);
      expect(find.text('Delete'), findsOneWidget);

      await tester.tap(find.text('Edit'));
      await tester.pumpAndSettle();

      expect(editedTemplate?.id, 'tmpl-ui-edit');
      expect(provider.isEditingTemplate, isTrue);
      expect(provider.editingTemplateId, 'tmpl-ui-edit');
      expect(provider.cartName, 'Evening Campus Manifest');
    });
  });

  group('Multi-drop stops support across models, services, and UI', () {
    test('StopLocation and CabCartItem preserve stopWaypoints across JSON serialization & routeSummary', () {
      const stop1 = StopLocation(
        address: 'Mindspace Gate 1, Madhapur',
        latitude: 17.442,
        longitude: 78.381,
      );
      const stop2 = StopLocation(
        address: 'Jubilee Hills Checkpost, Hyderabad',
        latitude: 17.429,
        longitude: 78.409,
      );

      final cab = CabCartItem(
        id: 'cab-multi-1',
        vehicleType: 'SEDAN',
        vehicleLabel: 'Sedan',
        passengers: 3,
        pickupAddress: 'Gachibowli Circle, Hyderabad',
        pickupLat: 17.440,
        pickupLng: 78.348,
        dropAddress: 'RGIA Airport Terminal, Shamshabad',
        dropLat: 17.240,
        dropLng: 78.429,
        pickupDate: '2026-12-18',
        pickupTime: '09:00 AM',
        reportingDateTime: DateTime(2026, 12, 18, 9, 0),
        stopWaypoints: const [stop1, stop2],
        additionalStops: const ['Mindspace Gate 1, Madhapur', 'Jubilee Hills Checkpost, Hyderabad'],
        estimatedFare: 1200,
      );

      expect(cab.routeSummary, 'Gachibowli Circle → 2 stops → RGIA Airport Terminal');

      final roundTripped = CabCartItem.fromJson(cab.toJson());
      expect(roundTripped.stopWaypoints.length, 2);
      expect(roundTripped.stopWaypoints[0].address, 'Mindspace Gate 1, Madhapur');
      expect(roundTripped.stopWaypoints[1].latitude, 17.429);
      expect(roundTripped.effectiveStopAddresses, [
        'Mindspace Gate 1, Madhapur',
        'Jubilee Hills Checkpost, Hyderabad',
      ]);
      expect(cab.buildFormattedNotes(), contains('Intermediate Stops: Mindspace Gate 1, Madhapur -> Jubilee Hills Checkpost, Hyderabad'));
    });

    test('UserService payloads include ordered waypoints for quotes and requirements', () {
      final waypoints = [
        {'address': 'HITEC City Hub', 'latitude': 17.445, 'longitude': 78.377},
        {'address': 'Banjara Hills Road 12', 'latitude': 17.412, 'longitude': 78.435},
      ];

      final quoteBody = UserService.buildDistanceTripQuoteBody(
        pickupLat: 17.44,
        pickupLng: 78.35,
        pickupAddress: 'Gachibowli',
        dropLat: 17.24,
        dropLng: 78.43,
        dropAddress: 'RGIA Airport',
        vehicleCategory: 'SEDAN',
        waypoints: waypoints,
      );
      expect(quoteBody['waypoints'], waypoints);

      final reqBody = UserService.buildCreateRequirementBody(
        vehicleType: 'SEDAN',
        quantity: 1,
        pickupAddress: 'Gachibowli',
        pickupLat: 17.44,
        pickupLng: 78.35,
        dropAddress: 'RGIA Airport',
        dropLat: 17.24,
        dropLng: 78.43,
        reportingTime: DateTime(2026, 12, 18, 10, 0),
        waypoints: waypoints,
      );
      expect(reqBody['waypoints'], waypoints);
    });

    test('LocationAddressUtils.extractIntermediateStops parses waypoints, customRouteStops, and notes', () {
      expect(
        LocationAddressUtils.extractIntermediateStops({
          'waypoints': [
            {'address': 'Stop One', 'latitude': 17.1, 'longitude': 78.1},
            {'address': 'Stop Two', 'latitude': 17.2, 'longitude': 78.2},
          ],
        }),
        ['Stop One', 'Stop Two'],
      );

      expect(
        LocationAddressUtils.extractIntermediateStops({
          'dropLocation': {'address': 'Airport Terminal'},
          'customRouteStops': [
            {'address': 'Stop Alpha'},
            {'address': 'Stop Beta'},
            {'address': 'Airport Terminal'},
          ],
        }),
        ['Stop Alpha', 'Stop Beta'],
      );

      expect(
        LocationAddressUtils.extractIntermediateStops({
          'notes': 'Passengers: 3 | Intermediate Stops: Madhapur -> Kondapur | Notes: Wait at gate',
        }),
        ['Madhapur', 'Kondapur'],
      );
    });

    testWidgets('SelectRouteSubBottomSheet renders initial multi-drop stops, allows reordering and removal', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SelectRouteSubBottomSheet(
              initialPickupAddress: 'Gachibowli Circle',
              initialPickupLat: 17.44,
              initialPickupLng: 78.35,
              initialDropAddress: 'RGIA Airport',
              initialDropLat: 17.24,
              initialDropLng: 78.43,
              initialStops: const [
                StopLocation(address: 'Madhapur Cyber Towers', latitude: 17.45, longitude: 78.38),
                StopLocation(address: 'Jubilee Hills Checkpost', latitude: 17.43, longitude: 78.41),
              ],
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('PICKUP'), findsOneWidget);
      expect(find.text('STOP 1'), findsOneWidget);
      expect(find.text('STOP 2'), findsOneWidget);
      expect(find.text('FINAL DROP'), findsOneWidget);
      expect(find.text('Add Another Stop (2/10)'), findsOneWidget);

      await tester.tap(find.byTooltip('Remove stop').first);
      await tester.pump();

      expect(find.text('STOP 1'), findsOneWidget);
      expect(find.text('STOP 2'), findsNothing);
      expect(find.text('Jubilee Hills Checkpost'), findsOneWidget);
      expect(find.text('Add Another Stop (1/10)'), findsOneWidget);
    });

    testWidgets('BatchRequirementDetailsModal renders ordered intermediate Stop rows before Final Drop', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: BatchRequirementDetailsModal(
              groupName: 'Multi-Drop Shuttle',
              batchId: 'BATCH_MD_1',
              items: const [
                {
                  'id': 'req-md-1',
                  'vehicleType': 'SUV',
                  'status': 'DISPATCHING',
                  'ratePerVehicle': 1400,
                  'pickupLocation': {'address': 'Waverock SEZ, Nanakramguda'},
                  'dropLocation': {'address': 'RGIA Airport Terminal'},
                  'waypoints': [
                    {'address': 'Mindspace Gate 1, Madhapur', 'latitude': 17.44, 'longitude': 78.38},
                    {'address': 'Ameerpet Metro Station', 'latitude': 17.43, 'longitude': 78.44},
                  ],
                },
              ],
              onRefreshNeeded: () {},
            ),
          ),
        ),
      );
      await tester.pump();

      expect(
        find.textContaining('Pickup: Waverock SEZ, Nanakramguda', findRichText: true),
        findsOneWidget,
      );
      expect(
        find.textContaining('Stop 1: Mindspace Gate 1, Madhapur', findRichText: true),
        findsOneWidget,
      );
      expect(
        find.textContaining('Stop 2: Ameerpet Metro Station', findRichText: true),
        findsOneWidget,
      );
      expect(
        find.textContaining('Final Drop: RGIA Airport Terminal', findRichText: true),
        findsOneWidget,
      );
    });

    test('TripGeofenceHelper.stopStatuses detects <=100m proximity and preserves reachedAt', () {
      final trip = {
        'customRouteStops': [
          {
            'address': 'Stop 1 - Madhapur',
            'latitude': 17.4450,
            'longitude': 78.3820,
            'reachedAt': '2026-12-18T10:05:00Z',
          },
          {
            'address': 'Stop 2 - Jubilee Hills',
            'latitude': 17.4300,
            'longitude': 78.4100,
          },
          {
            'address': 'RGIA Airport',
            'latitude': 17.2400,
            'longitude': 78.4300,
          },
        ],
      };

      // Driver is right next to Stop 2 (~33m north)
      final statuses = TripGeofenceHelper.stopStatuses(
        trip,
        liveLat: 17.4303,
        liveLng: 78.4100,
      );

      expect(statuses.length, 3);
      expect(statuses[0]['reachedAt'], '2026-12-18T10:05:00Z');
      expect(statuses[0]['withinRadius'], isTrue);
      expect(statuses[1]['withinRadius'], isTrue);
      expect((statuses[1]['distanceMeters'] as int), lessThanOrEqualTo(100));
      expect(statuses[2]['withinRadius'], isFalse);
      expect(statuses[2]['isFinalDrop'], isTrue);
    });

    test('Sedans always support at least 4 passengers', () {
      expect(
        AddCabModalBottomSheet.resolveCategoryMaxSeats({
          'vehicleType': 'SEDAN',
          'seatingCapacity': '3',
          'maxSeats': 3,
        }),
        4,
      );
      expect(
        AddCabModalBottomSheet.resolveCategoryMaxSeats({
          'vehicleType': 'SUV',
          'seatingCapacity': '6',
          'maxSeats': 6,
        }),
        6,
      );
      expect(VehicleUtils.getMaxSeats('SEDAN', 3), 4);
      expect(VehicleUtils.getMaxSeats('SEDAN'), 4);
    });

    testWidgets('UserRequirementsListScreen no longer shows a FloatingActionButton', (tester) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: UserRequirementsListScreen(),
        ),
      );
      await tester.pump();
      expect(find.byType(FloatingActionButton), findsNothing);
    });

    testWidgets('AddCabModalBottomSheet shows calculating state and renders modal errors above bottom sheet', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) => ElevatedButton(
                onPressed: () {
                  showModalBottomSheet<void>(
                    context: context,
                    isScrollControlled: true,
                    builder: (_) => AddCabModalBottomSheet(
                      cabNumber: 1,
                      existingItem: CabCartItem(
                        id: 'cab-calc-1',
                        vehicleType: 'SEDAN',
                        vehicleLabel: 'Sedan',
                        passengers: 4,
                        pickupAddress: 'Mindspace Gate 1, Hyderabad',
                        pickupLat: 17.4435,
                        pickupLng: 78.3772,
                        dropAddress: 'RGIA Airport, Hyderabad',
                        dropLat: 17.2403,
                        dropLng: 78.4294,
                        pickupDate: '2026-12-18',
                        pickupTime: 'Now (ASAP)',
                        reportingDateTime: DateTime(2026, 12, 18, 17, 0),
                        estimatedFare: 800,
                      ),
                    ),
                  );
                },
                child: const Text('Open Sheet'),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Open Sheet'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 350));

      // Scroll to Ride Now and trigger live fare calculation immediately
      await tester.ensureVisible(find.text('Ride Now'));
      await tester.tap(find.text('Ride Now'));
      await tester.pump();

      expect(find.text('Calculating cab fare…'), findsOneWidget);
      expect(find.text('Calculating Fare…'), findsOneWidget);

      // Verify AppToast.showError on a modal sheet renders in rootOverlay above the bottom sheet (not SnackBar behind it)
      final sheetContext = tester.element(find.byType(AddCabModalBottomSheet));
      AppToast.showError(
        'We are not currently operating in this service area. Our services are currently available for routes up to 60 km.',
        context: sheetContext,
      );
      await tester.pump();

      expect(find.byType(SnackBar), findsNothing);
      expect(
        find.text('We are not currently operating in this service area. Our services are currently available for routes up to 60 km.'),
        findsOneWidget,
      );
    });
  });
}
