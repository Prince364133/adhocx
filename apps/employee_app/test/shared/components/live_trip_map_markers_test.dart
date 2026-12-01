import 'package:adhocx_employee/shared/components/map/employee_map_canvas.dart';
import 'package:adhocx_employee/shared/components/trip/trip_widgets.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('liveTripMapMarkers', () {
    test('builds pickup and driver markers from real API coordinates', () {
      final markers = liveTripMapMarkers({
        'nextTrip': {
          'hasActiveTrip': true,
          'pickupLocation': {
            'latitude': 17.385,
            'longitude': 78.486,
            'addressText': 'Madhapur Hub',
          },
        },
        'tracking': {
          'driverLocation': {
            'latitude': 17.390,
            'longitude': 78.490,
            'updatedAt': '2026-01-01T10:00:00Z',
          },
        },
      });

      expect(markers, hasLength(2));
      final pickup = markers.firstWhere((m) => m.id == 'pickup');
      expect(pickup.latitude, 17.385);
      expect(pickup.longitude, 78.486);
      expect(pickup.kind, EmployeeMapMarkerKind.pickup);
      expect(pickup.snippet, 'Madhapur Hub');

      final driver = markers.firstWhere((m) => m.id == 'driver');
      expect(driver.latitude, 17.390);
      expect(driver.longitude, 78.490);
      expect(driver.kind, EmployeeMapMarkerKind.driver);
    });

    test('skips points with missing or invalid coordinates', () {
      final markers = liveTripMapMarkers({
        'nextTrip': {
          'hasActiveTrip': true,
          'pickupLocation': {'addressText': 'No coords'},
        },
        'tracking': {
          'driverLocation': {'latitude': 0, 'longitude': 0},
        },
      });

      expect(markers, isEmpty);
    });

    test('rejects out-of-range and non-numeric coordinates', () {
      final markers = liveTripMapMarkers({
        'nextTrip': {
          'pickupLocation': {'latitude': 200, 'longitude': 78.4},
        },
        'tracking': {
          'driverLocation': {
            'latitude': '17.3',
            'longitude': 78.4,
          },
        },
      });

      expect(markers, isEmpty);
    });

    test('returns an empty list for an empty snapshot', () {
      expect(liveTripMapMarkers(const {}), isEmpty);
    });

    test('does not invent a drop marker when drop coordinates are absent',
        () {
      final markers = liveTripMapMarkers({
        'nextTrip': {
          'hasActiveTrip': true,
          'pickupLocation': {
            'latitude': 17.385,
            'longitude': 78.486,
          },
          'officeDestination': {'name': 'HQ', 'addressText': 'Office'},
        },
      });

      expect(markers.map((m) => m.id), isNot(contains('drop')));
      expect(markers.map((m) => m.id), contains('pickup'));
    });
  });
}
