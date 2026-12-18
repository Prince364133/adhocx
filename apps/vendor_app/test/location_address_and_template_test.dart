import 'package:adhocx_vendor/core/utils/location_address_utils.dart';
import 'package:adhocx_vendor/user/requirements/models/cab_cart_item.dart';
import 'package:adhocx_vendor/user/requirements/models/fleet_template_model.dart';
import 'package:adhocx_vendor/user/requirements/requirement_draft_provider.dart';
import 'package:adhocx_vendor/user/requirements/user_requirements_list_screen.dart';
import 'package:adhocx_vendor/user/requirements/widgets/batch_requirement_details_modal.dart';
import 'package:adhocx_vendor/user/requirements/widgets/saved_templates_modal.dart';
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
}
