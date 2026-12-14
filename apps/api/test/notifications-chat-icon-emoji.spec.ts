import { NotificationType } from '@adhocx/contracts';

const sendEachForMulticast = jest.fn().mockResolvedValue({
  successCount: 1,
  failureCount: 0,
  responses: [{ success: true }],
});

jest.mock('firebase-admin/app', () => ({
  getApps: () => [{}],
  initializeApp: jest.fn(),
  cert: jest.fn(),
}));
jest.mock('firebase-admin/messaging', () => ({
  getMessaging: () => ({ sendEachForMulticast }),
}));

import { NotificationsService } from '../src/modules/notifications/notifications.service';

describe('Phase 7: Chat push, Android ic_stat_adhocx icon & zero emojis', () => {
  beforeEach(() => {
    sendEachForMulticast.mockClear();
  });

  it('uses ic_stat_adhocx on FCM Android payloads and delivers TRIP_CHAT_MESSAGE even when tripAlerts=false', async () => {
    const db: any = {
      notificationPreference: {
        findUnique: jest.fn().mockResolvedValue({
          pushEnabled: true,
          tripAlerts: false,
          promotional: false,
          marketingPromos: false,
          supportComplaints: true,
        }),
      },
      notification: {
        create: jest.fn().mockResolvedValue({ id: 'notif-1' }),
      },
      deviceToken: {
        findMany: jest.fn().mockResolvedValue([{ token: 'real-fcm-device-token-1' }]),
      },
    };

    const svc = new NotificationsService(
      { get: jest.fn() } as any,
      db,
    );
    (svc as any).fcmInitialized = true;

    const res = await svc.sendPushToUser('usr-drv-1', {
      title: 'New message from Nanda',
      body: 'Waiting at the office porch',
      type: NotificationType.TRIP_STATUS,
      data: { type: 'TRIP_CHAT_MESSAGE', tripId: 'trip-1', route: '/trips/trip-1/chat' },
      saveInApp: true,
    });

    expect(res.successCount).toBe(1);
    expect(sendEachForMulticast).toHaveBeenCalledTimes(1);
    const fcmPayload = sendEachForMulticast.mock.calls[0][0];
    expect(fcmPayload.android.notification.icon).toBe('ic_stat_adhocx');
    expect(fcmPayload.android.notification.icon).not.toBe('adhocx_notification_mark');
    expect(fcmPayload.data.type).toBe('TRIP_CHAT_MESSAGE');
  });

  it('sends KYC and Welcome notifications without emojis', async () => {
    const svc = new NotificationsService({ get: jest.fn() } as any);
    const pushSpy = jest.spyOn(svc, 'sendPushToUser').mockResolvedValue({
      success: true,
      totalTokens: 1,
      successCount: 1,
      failureCount: 0,
    });
    const emailSpy = jest.spyOn(svc as any, 'sendEmail').mockResolvedValue('msg-1');

    await svc.sendKycStatusNotification({
      userId: 'u-1',
      email: 'a@b.com',
      fullName: 'Prince',
      status: 'VERIFIED',
    });
    await svc.sendWelcomeNotification({
      userId: 'u-1',
      email: 'a@b.com',
      fullName: 'Prince',
      role: 'DRIVER',
    });

    const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    for (const call of pushSpy.mock.calls) {
      expect(emojiRegex.test(call[1].title)).toBe(false);
      expect(emojiRegex.test(call[1].body)).toBe(false);
    }
    for (const call of emailSpy.mock.calls) {
      expect(emojiRegex.test(String(call[1]))).toBe(false);
    }
  });
});
