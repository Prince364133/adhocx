import 'dart:async';
import 'package:http/http.dart' as http;
import '../services/employee_api_client.dart';

const _tripHistoryStatuses = {'COMPLETED', 'CANCELLED', 'NO_SHOW'};

bool _isTripHistoryItem(Map<String, dynamic> trip) {
  return [trip['routeStatus'], trip['status'], trip['stopStatus']].any(
    (value) => _tripHistoryStatuses.contains(value?.toString().toUpperCase()),
  );
}

class HttpEmployeeRiderRepository {
  final EmployeeApiClient _client;

  HttpEmployeeRiderRepository({EmployeeApiClient? client})
      : _client = client ?? EmployeeApiClient();

  /// Fetches commuter profile and organization details
  Future<Map<String, dynamic>> getProfile() async {
    final res = await _client.get('/corporate/me');
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Fetches the authenticated employee's no-show status and manager requests.
  Future<Map<String, dynamic>> getManagerRequestSummary() async {
    final res = await _client.get('/corporate/me/requests');
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Requests transportation access reactivation after the no-show block.
  Future<Map<String, dynamic>> requestIdUnblock() async {
    final res = await _client.post('/corporate/me/requests/id-unblock');
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Submits a proposed address for manager review.
  Future<Map<String, dynamic>> requestAddressChange({
    required String requestedAddress,
    String? reason,
  }) async {
    final res = await _client.post(
      '/corporate/me/requests/address-change',
      body: {
        'requestedAddress': requestedAddress,
        if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
      },
    );
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Looks up editable address fields for a point selected on the map.
  Future<Map<String, dynamic>> reverseGeocodeAddress({
    required double latitude,
    required double longitude,
  }) async {
    final res = await _client.post(
      '/corporate/me/requests/address-reverse-geocode',
      body: {'latitude': latitude, 'longitude': longitude},
    );
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Finds map coordinates for a partially or fully entered address.
  Future<Map<String, dynamic>> geocodeAddress({
    required String address,
  }) async {
    final res = await _client.post(
      '/corporate/me/requests/address-geocode',
      body: {'address': address},
    );
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  Future<List<Map<String, dynamic>>> autocompleteAddress({
    required String input,
  }) async {
    final res = await _client.post(
      '/corporate/me/requests/address-autocomplete',
      body: {'input': input},
    );
    final payload = res['data'] ?? res;
    if (payload is List) {
      return payload.whereType<Map>().map((e) =>
          Map<String, dynamic>.from(e)).toList();
    }
    return const [];
  }

  Future<Map<String, dynamic>> addressPlaceDetails({
    required String placeId,
  }) async {
    final res = await _client.post(
      '/corporate/me/requests/address-place-details',
      body: {'placeId': placeId},
    );
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Submits a manual trip request for manager review.
  Future<Map<String, dynamic>> requestManualTrip({
    required String pickupAddress,
    required String dropoffAddress,
    required String scheduledDate,
    required String scheduledTime,
    required String reason,
  }) async {
    final res = await _client.post(
      '/corporate/me/requests/manual-trip',
      body: {
        'pickupAddress': pickupAddress,
        'dropoffAddress': dropoffAddress,
        'scheduledDate': scheduledDate,
        'scheduledTime': scheduledTime,
        'reason': reason,
      },
    );
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Fetches all registered pickup/drop locations for the authenticated employee
  Future<Map<String, dynamic>> getEmployeeLocations() async {
    final res = await _client.get('/corporate/me/locations');
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Updates commuter profile details and default pickup location
  Future<Map<String, dynamic>> updateProfile({
    String? fullName,
    String? email,
    String? homeAddress,
    String? landmark,
    double? latitude,
    double? longitude,
  }) async {
    final body = <String, dynamic>{};
    if (fullName != null) body['fullName'] = fullName;
    if (email != null) body['email'] = email;
    if (homeAddress != null) body['homeAddress'] = homeAddress;
    if (landmark != null) body['landmark'] = landmark;
    if (latitude != null) body['latitude'] = latitude;
    if (longitude != null) body['longitude'] = longitude;
    final res = await _client.patch('/corporate/me', body: body);
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Submits an address-change request for manager approval.
  /// The registered address is only updated after a manager approves it.
  Future<Map<String, dynamic>> submitAddressRequest({
    required String addressText,
    String? landmark,
    double? latitude,
    double? longitude,
    String? reason,
  }) async {
    final res = await _client.post(
      '/corporate/me/address-requests',
      body: {
        'addressText': addressText,
        if (landmark != null && landmark.trim().isNotEmpty)
          'landmark': landmark.trim(),
        if (latitude != null) 'latitude': latitude,
        if (longitude != null) 'longitude': longitude,
        if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
      },
    );
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Lists the authenticated employee's address-change request history
  Future<List<dynamic>> getAddressRequests() async {
    final res = await _client.get('/corporate/me/address-requests');
    final data = res['data'] ?? res;
    if (data is List) return data;
    if (data is Map && data['items'] is List) {
      return data['items'] as List<dynamic>;
    }
    return [];
  }

  /// Lists the authenticated employee's personal emergency contacts
  Future<List<dynamic>> getEmergencyContacts() async {
    final res = await _client.get('/corporate/me/emergency-contacts');
    final data = res['data'] ?? res;
    if (data is List) return data;
    if (data is Map && data['items'] is List) {
      return data['items'] as List<dynamic>;
    }
    return [];
  }

  /// Adds a personal emergency contact for the authenticated employee
  Future<Map<String, dynamic>> createEmergencyContact({
    required String name,
    required String phone,
    String? relationship,
  }) async {
    final res = await _client.post(
      '/corporate/me/emergency-contacts',
      body: {
        'name': name.trim(),
        'phone': phone.trim(),
        if (relationship != null) 'relationship': relationship,
      },
    );
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Updates one of the authenticated employee's emergency contacts
  Future<Map<String, dynamic>> updateEmergencyContact(
    String contactId, {
    String? name,
    String? phone,
    String? relationship,
  }) async {
    final body = <String, dynamic>{};
    if (name != null) body['name'] = name.trim();
    if (phone != null) body['phone'] = phone.trim();
    if (relationship != null) body['relationship'] = relationship;
    final res = await _client.patch(
      '/corporate/me/emergency-contacts/$contactId',
      body: body,
    );
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Deletes one of the authenticated employee's emergency contacts
  Future<void> deleteEmergencyContact(String contactId) async {
    await _client.delete('/corporate/me/emergency-contacts/$contactId');
  }

  /// Lists active organization safety contacts for the caller's tenant
  Future<List<dynamic>> getSafetyContacts() async {
    final res = await _client.get('/corporate/me/safety-contacts');
    final data = res['data'] ?? res;
    if (data is List) return data;
    if (data is Map && data['items'] is List) {
      return data['items'] as List<dynamic>;
    }
    return [];
  }

  /// Fetches the authenticated employee's monthly no-show status and history
  Future<Map<String, dynamic>> getNoShowStatus() async {
    final res = await _client.get('/corporate/me/no-shows');
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Submits a manager reactivation request while transportation is blocked
  Future<Map<String, dynamic>> submitNoShowReactivation({
    required String reason,
  }) async {
    final res = await _client.post(
      '/corporate/me/no-show-reactivation',
      body: {'reason': reason.trim()},
    );
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Fetches upcoming 7-day shift rides schedule
  Future<Map<String, dynamic>> getSchedule({
    String? startDate,
    String? endDate,
  }) async {
    final params = <String, String>{};
    if (startDate != null) params['startDate'] = startDate;
    if (endDate != null) params['endDate'] = endDate;

    final res =
        await _client.get('/corporate/me/schedule', queryParams: params);
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Fetches the next active or upcoming trip with driver, vehicle, and boarding OTP
  Future<Map<String, dynamic>> getNextTrip() async {
    final res = await _client.get('/corporate/me/trips/next');
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Fetches past commute trip history
  Future<List<dynamic>> getTripsHistory(
      {int limit = 20, int offset = 0}) async {
    final res = await _client.get(
      '/corporate/me/trips',
      queryParams: {'limit': limit.toString(), 'offset': offset.toString()},
    );
    final data = res['data'] ?? res;
    if (data is! List) return [];
    return data
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .where(_isTripHistoryItem)
        .toList();
  }

  /// Fetches the authenticated employee's database-backed no-show count/history.
  Future<Map<String, dynamic>> getNoShows({
    int? limit,
    int? offset,
  }) async {
    final queryParams = <String, String>{
      if (limit != null) 'limit': limit.toString(),
      if (offset != null) 'offset': offset.toString(),
    };
    final res = await _client.get(
      '/corporate/me/no-shows',
      queryParams: queryParams.isEmpty ? null : queryParams,
    );
    final data = res['data'] ?? res;
    if (data is! Map<String, dynamic>) {
      throw const FormatException('Invalid no-show history response');
    }
    return data;
  }

  /// Sends an employee's reactivation explanation to the manager review queue.
  Future<Map<String, dynamic>> submitNoShowReactivationRequest(
    String explanation,
  ) async {
    final res = await _client.post(
      '/corporate/me/no-shows/reactivation-request',
      body: {'explanation': explanation},
    );
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Real-time live trip tracking with GPS, ETA, and dynamic QR token
  Future<Map<String, dynamic>> getTripTracking(String tripId) async {
    final res = await _client.get('/corporate/me/trips/$tripId/tracking');
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Confirms safe residence entry for late-night commuters
  Future<Map<String, dynamic>> submitSafeReach(
    String stopId, {
    required bool confirmed,
    String? notes,
  }) async {
    final res = await _client.post(
      '/corporate/me/trips/$stopId/safe-reach',
      body: {
        'confirmedResidenceEntry': confirmed,
        if (notes != null) 'notes': notes,
      },
    );
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Submits 1-5 star rating and feedback for completed ride
  Future<Map<String, dynamic>> submitFeedback(
    String stopId, {
    required int rating,
    bool? feltSafe,
    String? comment,
    List<String>? tags,
  }) async {
    final res = await _client.post(
      '/corporate/me/trips/$stopId/feedback',
      body: {
        'rating': rating,
        if (feltSafe != null) 'feltSafe': feltSafe,
        if (comment != null) 'comment': comment,
        if (tags != null) 'tags': tags,
      },
    );
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Submits commuter support ticket.
  ///
  /// Without [attachments] this posts JSON to `/corporate/me/tickets` (unchanged
  /// legacy behaviour). With attachments it posts multipart to
  /// `/corporate/support/tickets` — the endpoint that accepts the `attachments`
  /// file parts, stores them, and links them to the created ticket.
  Future<Map<String, dynamic>> createTicket({
    required String category,
    required String subject,
    required String description,
    String priority = 'MEDIUM',
    List<http.MultipartFile> attachments = const [],
  }) async {
    if (attachments.isEmpty) {
      final res = await _client.post(
        '/corporate/me/tickets',
        body: {
          'category': category,
          'subject': subject,
          'description': description,
          'priority': priority,
        },
      );
      return (res['data'] ?? res) as Map<String, dynamic>;
    }
    final res = await _client.postMultipart(
      '/corporate/support/tickets',
      fields: {
        'category': category,
        'subject': subject,
        'description': description,
        'priority': priority,
      },
      files: attachments,
    );
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Lists commuter support tickets
  Future<List<dynamic>> getTickets() async {
    final res = await _client.get('/corporate/me/tickets');
    final data = res['data'] ?? res;
    return data is List ? data : [];
  }

  /// Lists commuter notification events
  Future<List<dynamic>> getNotifications() async {
    final res = await _client.get('/corporate/me/notifications');
    final data = res['data'] ?? res;
    return data is List ? data : [];
  }

  /// Marks an in-app notification as read on the backend
  Future<void> markNotificationRead(String notificationId) async {
    await _client.patch('/notifications/in-app/$notificationId/read');
  }

  /// Marks all in-app notifications as read on the backend in a single request
  Future<void> markAllNotificationsRead() async {
    await _client.markAllNotificationsRead();
  }

  /// Deletes all in-app notifications for the current user.
  Future<void> clearAllNotifications() async {
    final response = await _client.delete('/notifications/in-app');
    final data = response['data'] ?? response;
    if (data is Map && data['success'] == false) {
      throw StateError('Could not clear notifications.');
    }
  }

  /// Fetches the current user's notification preferences from the backend
  Future<Map<String, dynamic>> getNotificationPreferences() async {
    final res = await _client.get('/notifications/preferences');
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Persists notification channel preferences on the backend
  Future<Map<String, dynamic>> updateNotificationPreferences(
    Map<String, dynamic> preferences,
  ) async {
    final res = await _client.patch(
      '/notifications/preferences',
      body: preferences,
    );
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Fetches rider-safe route details and ordered stops
  Future<Map<String, dynamic>> getRouteDetails(String routeId) async {
    final res = await _client.get('/corporate/routes/$routeId');
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Cancels an upcoming commuter route stop
  Future<Map<String, dynamic>> cancelStop(
    String stopId, {
    String? reason,
  }) async {
    final res = await _client.post(
      '/corporate/me/trips/$stopId/cancel',
      body: {
        if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim(),
      },
    );
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Reschedules a scheduled transport request
  Future<Map<String, dynamic>> rescheduleRequest(
    String requestId,
    Map<String, dynamic> body,
  ) async {
    final res = await _client.post(
      '/corporate/trips/requests/$requestId/reschedule',
      body: body,
    );
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Triggers an emergency SOS alert for an active route
  Future<Map<String, dynamic>> triggerSos({
    required String routeId,
    required double latitude,
    required double longitude,
    String? reason,
  }) async {
    final res = await _client.post(
      '/corporate/safety/sos',
      body: {
        'routeId': routeId,
        'latitude': latitude,
        'longitude': longitude,
        if (reason != null && reason.trim().isNotEmpty)
          'triggerReason': reason.trim(),
      },
    );
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Fetches details of a specific support ticket
  Future<Map<String, dynamic>> getTicketDetails(String ticketId) async {
    final res = await _client.get('/corporate/support/tickets/$ticketId');
    return (res['data'] ?? res) as Map<String, dynamic>;
  }

  /// Lists conversation messages for a support ticket
  Future<List<dynamic>> getTicketMessages(String ticketId) async {
    final res =
        await _client.get('/corporate/support/tickets/$ticketId/messages');
    final data = res['data'] ?? res;
    if (data is List) return data;
    if (data is Map && data['messages'] is List) {
      return data['messages'] as List<dynamic>;
    }
    return [];
  }

  /// Marks the ticket's visible messages as read for the employee audience
  Future<void> markTicketMessagesRead(String ticketId) async {
    await _client.post('/corporate/support/tickets/$ticketId/messages/read');
  }

  /// Posts a message on a support ticket conversation
  Future<Map<String, dynamic>> sendTicketMessage(
    String ticketId,
    String message,
  ) async {
    final res = await _client.post(
      '/corporate/support/tickets/$ticketId/messages',
      body: {'message': message},
    );
    return (res['data'] ?? res) as Map<String, dynamic>;
  }
}
