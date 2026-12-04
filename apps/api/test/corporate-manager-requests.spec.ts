import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { CorporateManagerRequestsService } from '../src/domains/corporate/tenants/corporate-manager-requests.service';

describe('CorporateManagerRequestsService address change reason', () => {
  let service: CorporateManagerRequestsService;
  let db: any;
  let audit: any;

  beforeEach(() => {
    db = {
      corporateEmployee: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'employee-1',
          tenantId: 'tenant-1',
          isActive: true,
        }),
      },
      corporateManagerRequest: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'request-1' }),
      },
    };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    service = new CorporateManagerRequestsService(db, audit, {} as any);
  });

  it('accepts a 100-character reason', async () => {
    const reason = 'r'.repeat(100);

    await service.submitAddressChangeRequest(
      'user-1',
      'New employee address',
      reason,
    );

    expect(db.corporateManagerRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ reason }),
      }),
    );
  });

  it('rejects a reason longer than 100 characters', async () => {
    await expect(
      service.submitAddressChangeRequest(
        'user-1',
        'New employee address',
        'r'.repeat(101),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(db.corporateEmployee.findFirst).not.toHaveBeenCalled();
  });
});
