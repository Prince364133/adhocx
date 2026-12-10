import { ForbiddenException } from '@nestjs/common';
import { NotificationsController } from '../src/modules/notifications/notifications.controller';

describe('NotificationsController manager channels', () => {
  const service = {
    getEventStream: jest.fn().mockReturnValue('event-stream'),
  };
  const controller = new NotificationsController(service as any);
  const manager = {
    id: 'manager-1',
    role: 'CORP_MANAGER',
    corporateTenantId: 'tenant-1',
  } as any;

  beforeEach(() => {
    service.getEventStream.mockClear();
  });

  it('does not let managers subscribe to tenant-wide employee events', () => {
    expect(() => controller.streamEvents(manager, 'corporate:tenant-1')).toThrow(ForbiddenException);
    expect(service.getEventStream).not.toHaveBeenCalled();
  });

  it('allows managers to subscribe to only their own notification channel', () => {
    expect(controller.streamEvents(manager, 'user:manager-1')).toBe('event-stream');
    expect(service.getEventStream).toHaveBeenCalledWith('user:manager-1');
  });
});
