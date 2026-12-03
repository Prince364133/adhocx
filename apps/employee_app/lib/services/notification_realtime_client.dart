import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

/// One realtime event emitted by `GET /notifications/events`.
///
/// The API sends no `event:` line; every `data:` frame carries
/// `{channel, event, payload, timestamp}`.
class EmployeeRealtimeEvent {
  const EmployeeRealtimeEvent({
    required this.channel,
    required this.event,
    required this.payload,
    this.timestamp,
  });

  final String channel;
  final String event;
  final Map<String, dynamic> payload;
  final String? timestamp;
}

EmployeeRealtimeEvent? _parseSseFrame(String frame) {
  final data = StringBuffer();
  for (final line in frame.split('\n')) {
    if (line.startsWith('data:')) {
      if (data.isNotEmpty) data.write('\n');
      data.write(line.substring(5).trim());
    }
  }
  if (data.isEmpty) return null;
  try {
    final decoded = jsonDecode(data.toString());
    if (decoded is! Map) return null;
    final map = decoded.map((k, v) => MapEntry(k.toString(), v));
    if (map['event'] is! String) return null;
    final rawPayload = map['payload'];
    final payload = rawPayload is Map
        ? rawPayload.map((k, v) => MapEntry(k.toString(), v))
        : const <String, dynamic>{};
    return EmployeeRealtimeEvent(
      channel: map['channel']?.toString() ?? '',
      event: map['event'] as String,
      payload: payload,
      timestamp: map['timestamp']?.toString(),
    );
  } catch (_) {
    return null;
  }
}

/// SSE subscription to the employee's personal `user:<id>` notification
/// channel with reconnect back-off. [tokenProvider] is invoked on every
/// (re)connect so a refreshed access token is picked up automatically.
class EmployeeRealtimeClient {
  EmployeeRealtimeClient({
    required this.onEvent,
    this.onConnected,
  });

  final void Function(EmployeeRealtimeEvent event) onEvent;
  final VoidCallback? onConnected;

  http.Client? _client;
  StreamSubscription<String>? _sub;
  Timer? _retry;
  bool _active = false;
  int _attempts = 0;
  String? _baseUrl;
  String? _channel;
  Future<String?> Function()? _tokenProvider;

  bool get isActive => _active;

  /// [channel] may be null/empty to subscribe to the caller's default
  /// personal channel (`user:<id>` resolved server-side from the JWT).
  void connect({
    required String baseUrl,
    required Future<String?> Function() tokenProvider,
    String? channel,
  }) {
    if (_active && _channel == channel && _baseUrl == baseUrl) return;
    disconnect();
    _baseUrl = baseUrl;
    _channel = channel;
    _tokenProvider = tokenProvider;
    _active = true;
    _attempts = 0;
    _open();
  }

  Future<void> _open() async {
    if (!_active) return;
    _retry?.cancel();
    await _sub?.cancel();
    _client?.close();
    final token = await _tokenProvider?.call();
    if (!_active) return;
    if (token == null || token.isEmpty) {
      _scheduleRetry();
      return;
    }
    var uri = Uri.parse('$_baseUrl/notifications/events');
    if (_channel != null && _channel!.isNotEmpty) {
      uri = uri.replace(queryParameters: {'channel': _channel});
    }
    try {
      _client = http.Client();
      final req = http.Request('GET', uri)
        ..headers['Authorization'] = 'Bearer $token'
        ..headers['Accept'] = 'text/event-stream'
        ..headers['Cache-Control'] = 'no-cache';
      final res = await _client!.send(req);
      if (!_active) return;
      if (res.statusCode != 200) {
        _scheduleRetry();
        return;
      }
      _attempts = 0;
      onConnected?.call();
      var buffer = '';
      _sub = res.stream.transform(utf8.decoder).listen(
        (chunk) {
          buffer += chunk.replaceAll('\r\n', '\n');
          while (buffer.contains('\n\n')) {
            final i = buffer.indexOf('\n\n');
            final frame = buffer.substring(0, i);
            buffer = buffer.substring(i + 2);
            final evt = _parseSseFrame(frame);
            if (evt != null) onEvent(evt);
          }
        },
        onError: (_) => _scheduleRetry(),
        onDone: _scheduleRetry,
        cancelOnError: true,
      );
    } catch (e) {
      debugPrint('[NotificationRealtime] connect failed: $e');
      _scheduleRetry();
    }
  }

  void _scheduleRetry() {
    if (!_active) return;
    _attempts++;
    final seconds = (3 * _attempts).clamp(3, 30);
    _retry?.cancel();
    _retry = Timer(Duration(seconds: seconds), _open);
  }

  void disconnect() {
    _active = false;
    _retry?.cancel();
    _retry = null;
    _sub?.cancel();
    _sub = null;
    _client?.close();
    _client = null;
  }

  void dispose() {
    disconnect();
  }
}
