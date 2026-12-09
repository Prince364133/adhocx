/// Stub for platforms without dart:io (web). SocketException is never thrown
/// there; http.ClientException covers transport failures.
class SocketException implements Exception {
  final String message;
  const SocketException([this.message = 'SocketException']);
  @override
  String toString() => message;
}
