import 'package:flutter/foundation.dart' show kIsWeb;

import 'map_env_io.dart' if (dart.library.js_interop) 'map_env_web.dart' as impl;

/// True when running under `flutter test` (platform views such as GoogleMap
/// cannot be hosted there, so map widgets render a placeholder instead).
bool get isFlutterTestEnv => !kIsWeb && impl.isFlutterTestEnv;
