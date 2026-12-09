import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:adhocx/services/auth_service.dart';
import 'package:adhocx/shared/widgets/app_profile_avatar.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUpAll(() {
    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(
      const MethodChannel('plugins.it_nomads.com/flutter_secure_storage'),
      (MethodCall call) async => null,
    );
  });

  setUp(() {
    SharedPreferences.setMockInitialValues(<String, Object>{});
    AuthService.instance.resetForTesting();
  });

  test('Fleet driver updateCurrentUserProfilePhoto updates effectivePhotoUrl and authStateListenable', () {
    final fleetUser = UserModel(
      id: 'usr-fleet-1',
      phone: '+919876543210',
      fullName: 'Fleet Driver',
      role: 'DRIVER',
      isOnboarded: true,
      driverProfile: const {
        'id': 'drv-1',
        'isFleetDriver': true,
        'fleetId': 'fleet-1',
        'verificationStatus': 'VERIFIED',
      },
    );

    AuthService.instance.setCurrentUser(fleetUser);
    expect(AuthService.instance.currentUser?.isFleetDriver, isTrue);
    expect(AuthService.instance.currentUser?.effectivePhotoUrl, isNull);

    const signedUrl = 'https://api.adhocx.com/uploads/avatar.jpg?exp=1999999999&sig=abc123';
    AuthService.instance.updateCurrentUserProfilePhoto(signedUrl);

    expect(AuthService.instance.currentUser?.effectivePhotoUrl, signedUrl);
    expect(AuthService.instance.currentUser?.driverProfile?['profilePhotoUrl'], signedUrl);
    expect(AuthService.instance.authStateListenable.value?.effectivePhotoUrl, signedUrl);
  });

  test('AppProfileAvatar.resolveDocumentUrl preserves signed URLs and resolves relative paths', () {
    const signedUrl = 'https://api.adhocx.com/uploads/avatar.jpg?exp=1999999999&sig=abc123';
    expect(AppProfileAvatar.resolveDocumentUrl(signedUrl), signedUrl);

    expect(
      AppProfileAvatar.resolveDocumentUrl('/uploads/avatar.jpg?exp=199&sig=xyz'),
      'https://api.adhocx.com/uploads/avatar.jpg?exp=199&sig=xyz',
    );
    expect(AppProfileAvatar.resolveDocumentUrl('null'), '');
    expect(AppProfileAvatar.resolveDocumentUrl('undefined'), '');

    expect(
      AppProfileAvatar.resolveDocumentUrl(
        'https://api.adhocx.com/uploads/local.jpg?exp=199&sig=xyz',
        baseUrlOverride: 'http://localhost:7001/api/v1',
      ),
      'http://localhost:7001/uploads/local.jpg?exp=199&sig=xyz',
    );
    expect(
      AppProfileAvatar.resolveDocumentUrl(
        'https://api.adhocx.com/uploads/prod.jpg?exp=199&sig=xyz',
        baseUrlOverride: 'https://api.adhocx.com/api/v1',
      ),
      'https://api.adhocx.com/uploads/prod.jpg?exp=199&sig=xyz',
    );
  });

  testWidgets('AppProfileAvatar reacts to AuthService profile photo updates', (tester) async {
    AuthService.instance.setCurrentUser(
      UserModel(
        id: 'usr-fleet-2',
        fullName: 'Suresh',
        role: 'DRIVER',
        driverProfile: const {'isFleetDriver': true, 'fleetId': 'fleet-1'},
      ),
    );

    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: AppProfileAvatar(radius: 36, name: 'Suresh', isDark: false),
        ),
      ),
    );
    expect(find.text('S'), findsOneWidget);
    expect(find.byType(Image), findsNothing);

    const signedUrl = 'https://api.adhocx.com/uploads/new-avatar.jpg?exp=1999999999&sig=sig1';
    AuthService.instance.updateCurrentUserProfilePhoto(signedUrl);
    await tester.pump();

    final image = tester.widget<Image>(find.byType(Image));
    expect((image.image as NetworkImage).url, signedUrl);
  });
}
