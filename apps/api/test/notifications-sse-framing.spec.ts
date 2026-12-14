import { firstValueFrom, take, toArray } from 'rxjs';
import { NotificationsService } from '../src/modules/notifications/notifications.service';

describe('NotificationsService SSE event framing', () => {
  it('sets NestJS MessageEvent.type on getEventStream so SSE emits event: lines', async () => {
    const svc = new NotificationsService({ get: jest.fn() } as any);

    const stream$ = svc.getEventStream('user:usr-1');
    const collectedPromise = firstValueFrom(stream$.pipe(take(2), toArray()));

    svc.emitEvent('user:usr-1', 'TRIP_CHAT_MESSAGE', {
      tripId: 'trip-1',
      text: 'At pickup gate',
    });
    svc.emitEvent('user:usr-1', 'OFFER_RECEIVED', {
      offerId: 'offer-1',
      isFleetDriver: true,
    });

    const events = await collectedPromise;
    expect(events[0]).toMatchObject({
      type: 'TRIP_CHAT_MESSAGE',
      data: expect.objectContaining({
        channel: 'user:usr-1',
        event: 'TRIP_CHAT_MESSAGE',
        payload: expect.objectContaining({ tripId: 'trip-1', text: 'At pickup gate' }),
      }),
    });
    expect(events[1]).toMatchObject({
      type: 'OFFER_RECEIVED',
      data: expect.objectContaining({
        channel: 'user:usr-1',
        event: 'OFFER_RECEIVED',
        payload: expect.objectContaining({ offerId: 'offer-1', isFleetDriver: true }),
      }),
    });
  });

  it('resolveAliasChannels + getEventStream bridges driver:* events to user:* without duplicating mirrored events', async () => {
    const dbMock = {
      driver: { findUnique: jest.fn().mockResolvedValue({ id: 'drv-42' }) },
      vendor: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const svc = new NotificationsService({ get: jest.fn() } as any, dbMock as any);

    const aliases = await svc.resolveAliasChannels('usr-42', 'user:usr-42');
    expect(aliases).toEqual(['driver:drv-42']);

    const stream$ = svc.getEventStream('user:usr-42', aliases);
    const collectedPromise = firstValueFrom(stream$.pipe(take(2), toArray()));

    // Emitted to driver:* only (previously missed on user:* SSE subscription)
    svc.emitEvent('driver:drv-42', 'SETTLEMENT_SETTLED', { settlementId: 'stl-1', amount: 1200 });
    // Mirrored pair emitted to both driver:* and user:* -> delivered only once
    svc.emitEvent('driver:drv-42', 'OFFER_RECEIVED', { offerId: 'off-99' });
    svc.emitEvent('user:usr-42', 'OFFER_RECEIVED', { offerId: 'off-99' });
    // Distinct subsequent event
    svc.emitEvent('driver:drv-42', 'DRIVER_COOLDOWN_CLEARED', { id: 'cd-1', message: 'Resumed' });

    const received = await collectedPromise;
    expect(received.map((e) => e.type)).toEqual(['SETTLEMENT_SETTLED', 'OFFER_RECEIVED']);
  });
});
