class DriverRatingTrip {
  final String stopId;
  final String routeId;
  final String routeStatus;
  final String stopStatus;
  final String shiftDate;
  final String shiftTime;
  final String direction;
  final String pickupAddress;
  final String destinationAddress;
  final double? pickupLatitude;
  final double? pickupLongitude;
  final double? dropoffLatitude;
  final double? dropoffLongitude;
  final String driverId;
  final String driverName;
  final double? driverRating;
  final String? driverPhotoUrl;
  final String vehicleModel;
  final String vehiclePlate;
  final bool hasFeedback;
  final int? feedbackRating;

  const DriverRatingTrip({
    required this.stopId,
    required this.routeId,
    required this.routeStatus,
    required this.stopStatus,
    required this.shiftDate,
    required this.shiftTime,
    required this.direction,
    required this.pickupAddress,
    required this.destinationAddress,
    this.pickupLatitude,
    this.pickupLongitude,
    this.dropoffLatitude,
    this.dropoffLongitude,
    required this.driverId,
    required this.driverName,
    required this.driverRating,
    required this.driverPhotoUrl,
    required this.vehicleModel,
    required this.vehiclePlate,
    required this.hasFeedback,
    required this.feedbackRating,
  });

  static DriverRatingTrip? tryParse(dynamic value) {
    if (value is! Map) return null;

    final map = Map<String, dynamic>.from(value);
    final driver = map['driver'] is Map
        ? Map<String, dynamic>.from(map['driver'] as Map)
        : <String, dynamic>{};
    final vehicle = map['vehicle'] is Map
        ? Map<String, dynamic>.from(map['vehicle'] as Map)
        : <String, dynamic>{};
    final stopId = map['stopId']?.toString() ?? '';
    final routeId = map['routeId']?.toString() ?? '';

    if (stopId.isEmpty || routeId.isEmpty) return null;

    final ratingValue = driver['rating'];
    final feedbackRatingValue = map['feedbackRating'];
    final pickupPoint = map['pickupPoint'] is Map
        ? Map<String, dynamic>.from(map['pickupPoint'] as Map)
        : <String, dynamic>{};
    final dropoffPoint = map['dropoffPoint'] is Map
        ? Map<String, dynamic>.from(map['dropoffPoint'] as Map)
        : <String, dynamic>{};

    return DriverRatingTrip(
      stopId: stopId,
      routeId: routeId,
      routeStatus: map['routeStatus']?.toString() ?? '',
      stopStatus: map['status']?.toString() ?? '',
      shiftDate: map['shiftDate']?.toString() ?? '',
      shiftTime: map['shiftTime']?.toString() ?? '',
      direction: map['direction']?.toString() ?? '',
      pickupAddress: map['pickupAddress']?.toString() ?? '',
      destinationAddress: map['destinationAddress']?.toString() ?? '',
      pickupLatitude: _coordinate(pickupPoint['latitude']),
      pickupLongitude: _coordinate(pickupPoint['longitude']),
      dropoffLatitude: _coordinate(dropoffPoint['latitude']),
      dropoffLongitude: _coordinate(dropoffPoint['longitude']),
      driverId: driver['id']?.toString() ?? map['driverId']?.toString() ?? '',
      driverName: driver['fullName']?.toString() ?? '',
      driverRating: ratingValue is num ? ratingValue.toDouble() : null,
      driverPhotoUrl: driver['photoUrl']?.toString(),
      vehicleModel: vehicle['model']?.toString() ?? '',
      vehiclePlate: vehicle['plateNumber']?.toString() ?? '',
      hasFeedback: map['hasFeedback'] == true,
      feedbackRating:
          feedbackRatingValue is num ? feedbackRatingValue.toInt() : null,
    );
  }

  static double? _coordinate(dynamic value) {
    if (value is! num) return null;
    final coordinate = value.toDouble();
    return coordinate.isFinite ? coordinate : null;
  }

  bool get isCompleted => routeStatus.toUpperCase() == 'COMPLETED';

  bool get isNoShowStop => stopStatus.trim().toUpperCase() == 'NO_SHOW';

  bool get isCancelledStop {
    final normalized = stopStatus.trim().toUpperCase();
    return normalized == 'CANCELLED' || normalized == 'CANCELED';
  }

  bool get canRate =>
      isCompleted &&
      !isNoShowStop &&
      !isCancelledStop &&
      !hasFeedback &&
      stopId.isNotEmpty &&
      driverId.isNotEmpty;

  String? get ratingUnavailableReason {
    if (canRate || hasFeedback) return null;
    if (isNoShowStop) {
      return 'Rating is unavailable because this trip was marked as a No-Show.';
    }
    if (isCancelledStop) {
      return 'Rating is unavailable for cancelled trips.';
    }
    if (!isCompleted) {
      return 'Driver rating opens once this trip is completed.';
    }
    if (driverId.isEmpty) {
      return 'Driver details are unavailable for this trip.';
    }
    return null;
  }

  bool get isDrop => direction.toUpperCase() == 'LOGOUT';

  String get title => isDrop ? 'Logout Trip' : 'Login Trip';

  String get displayStatus {
    if (isNoShowStop) return 'No-Show';
    if (isCancelledStop) return 'Cancelled';
    switch (routeStatus.toUpperCase()) {
      case 'COMPLETED':
        return 'Completed';
      case 'CANCELLED':
      case 'CANCELED':
        return 'Cancelled';
      case 'IN_TRANSIT':
        return 'In Progress';
      case 'DISPATCHING':
        return 'Dispatching';
      case 'ASSIGNED':
        return 'Assigned';
      case 'PLANNED':
        return 'Scheduled';
      default:
        final value = routeStatus.replaceAll('_', ' ').toLowerCase();
        if (value.isEmpty) return stopStatus;
        return value[0].toUpperCase() + value.substring(1);
    }
  }

  String get displayDate {
    final date = DateTime.tryParse(shiftDate);
    if (date == null) return shiftDate;
    const months = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    return '${date.day} ${months[date.month - 1]} ${date.year}';
  }

  Map<String, dynamic> toJson() => {
        'stopId': stopId,
        'routeId': routeId,
        'routeStatus': routeStatus,
        'isCompleted': isCompleted,
        'status': stopStatus,
        'shiftDate': shiftDate,
        'shiftTime': shiftTime,
        'direction': direction,
        'pickupAddress': pickupAddress,
        'destinationAddress': destinationAddress,
        'pickupPoint': pickupLatitude == null || pickupLongitude == null
            ? null
            : {
                'latitude': pickupLatitude,
                'longitude': pickupLongitude,
              },
        'dropoffPoint': dropoffLatitude == null || dropoffLongitude == null
            ? null
            : {
                'latitude': dropoffLatitude,
                'longitude': dropoffLongitude,
              },
        'driverId': driverId,
        'driver': {
          'id': driverId,
          'fullName': driverName,
          'rating': driverRating,
          'photoUrl': driverPhotoUrl,
        },
        'vehicle': {
          'model': vehicleModel,
          'plateNumber': vehiclePlate,
        },
        'hasFeedback': hasFeedback,
        'feedbackRating': feedbackRating,
      };
}
