import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:adhocx_vendor/presentation/profile_screen/modals/about_modal.dart';
import 'package:adhocx_vendor/presentation/profile_screen/modals/privacy_modal.dart';
import 'package:adhocx_vendor/presentation/profile_screen/modals/terms_modal.dart';

void main() {
  group('Vendor Legal Content', () {
    Future<void> pump(WidgetTester tester, Widget child) => tester.pumpWidget(
          MaterialApp(
            home: Scaffold(body: SingleChildScrollView(child: child)),
          ),
        );

    testWidgets('vendor terms are booking terms, not driver terms',
        (tester) async {
      await pump(tester, const TermsModal(forVendor: true));
      expect(find.text('Bookings & Fares'), findsOneWidget);
      expect(find.text('Exact Pickup & Drop Points'), findsOneWidget);
      expect(find.text('Vehicle Compliance'), findsNothing);
      expect(find.text('Driver Conduct'), findsNothing);
      expect(find.text(kAdhocxOperatorStatement), findsOneWidget);
    });

    testWidgets('vendor privacy does not describe driver GPS tracking',
        (tester) async {
      await pump(tester, const PrivacyModal(forVendor: true));
      expect(find.text('What We Collect'), findsOneWidget);
      expect(find.textContaining('While you are online'), findsNothing);
    });

    testWidgets('about modal carries the exact operator statement',
        (tester) async {
      await pump(tester, const AboutModal());
      expect(
        kAdhocxOperatorStatement,
        'AdhocX is operated by Estemporaneo Technologies Private Limited.',
      );
      expect(find.text(kAdhocxOperatorStatement), findsWidgets);
    });
  });
}
