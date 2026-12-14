import 'package:adhocx/presentation/notifications_screen/notifications_feed_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('Phase 8 NotificationsFeedScreen UI/UX', () {
    test('stripEmojis removes emoji glyphs cleanly', () {
      expect(
        NotificationsFeedScreen.stripEmojis('🚕 New Trip Offer Available!'),
        'New Trip Offer Available!',
      );
      expect(
        NotificationsFeedScreen.stripEmojis('✅ Ride Assignment Confirmed!'),
        'Ride Assignment Confirmed!',
      );
    });

    testWidgets('removes inline delete buttons, strips emojis, and deletes via swipe-left', (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: NotificationsFeedScreen(
            initialNotifications: [
              const NotificationItem(
                id: 'n-1',
                title: '✅ Ride Assignment Confirmed!',
                body: 'Proceed to pickup.',
                timestamp: '2m ago',
                icon: Icons.route_rounded,
                color: Colors.purple,
                routeTarget: '/trips/t1',
              ),
              const NotificationItem(
                id: 'n-2',
                title: 'New message from Nanda',
                body: 'Waiting at the gate',
                timestamp: 'Just now',
                icon: Icons.chat_bubble_outline_rounded,
                color: Colors.purple,
                routeTarget: '/trips/t1/chat',
              ),
            ],
          ),
        ),
      );
      await tester.pump();

      // Inline delete button removed; only header "Clear All" sweep icon exists
      expect(find.byTooltip('Delete notification'), findsNothing);
      expect(find.text('Ride Assignment Confirmed!'), findsOneWidget);
      expect(find.text('New message from Nanda'), findsOneWidget);

      // Swipe left on first notification removes it
      await tester.drag(find.text('Ride Assignment Confirmed!'), const Offset(-400, 0));
      await tester.pumpAndSettle();

      expect(find.text('Ride Assignment Confirmed!'), findsNothing);
      expect(find.text('New message from Nanda'), findsOneWidget);
    });
  });
}
