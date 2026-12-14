import 'reflect-metadata';
import {
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { CorporateEmergencyContactService } from '../src/domains/corporate/emergency-contacts/corporate-emergency-contact.service';

describe('CorporateEmergencyContactService (Task 3 emergency contacts)', () => {
  let service: CorporateEmergencyContactService;
  let db: any;
  let audit: any;

  const employee = { id: 'emp-1', tenantId: 'tenant-1', userId: 'user-emp-1' };

  const contact = {
    id: 'contact-1',
    tenantId: 'tenant-1',
    employeeId: 'emp-1',
    name: 'Casey Example',
    phone: '+1 555 123 4567',
    relationship: 'Friend',
    createdAt: new Date('2026-11-30T10:00:00Z'),
    updatedAt: new Date('2026-11-30T10:00:00Z'),
  };

  const safetyContact = {
    id: 'safe-1',
    tenantId: 'tenant-1',
    name: 'Acme Safety Desk',
    phone: '1800-419-7000',
    category: 'COMPANY',
    sortOrder: 0,
    isActive: true,
    createdAt: new Date('2026-11-30T10:00:00Z'),
    updatedAt: new Date('2026-11-30T10:00:00Z'),
  };

  beforeEach(() => {
    db = {
      corporateEmployee: { findFirst: jest.fn() },
      corporateEmployeeEmergencyContact: {
        findMany: jest.fn(),
        create: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        deleteMany: jest.fn(),
      },
      corporateSafetyContact: {
        findMany: jest.fn(),
        create: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        deleteMany: jest.fn(),
      },
    };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    service = new CorporateEmergencyContactService(db, audit);
  });

  describe('employee personal contacts', () => {
    it('lists only the authenticated employee\'s contacts', async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(employee);
      db.corporateEmployeeEmergencyContact.findMany.mockResolvedValue([contact]);

      const result = await service.listMyContacts('user-emp-1');

      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('Casey Example');
      expect(db.corporateEmployee.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ userId: 'user-emp-1' }) }),
      );
      expect(db.corporateEmployeeEmergencyContact.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { employeeId: 'emp-1', tenantId: 'tenant-1' },
        }),
      );
    });

    it('creates a contact bound to the employee and tenant', async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(employee);
      db.corporateEmployeeEmergencyContact.create.mockImplementation(async ({ data }: any) => ({
        id: 'contact-new',
        ...data,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      const result = await service.createContact('user-emp-1', {
        name: '  Casey Example  ',
        phone: '+91 98765 43210',
        relationship: 'Partner',
      });

      const createData = db.corporateEmployeeEmergencyContact.create.mock.calls[0][0].data;
      expect(createData.employeeId).toBe('emp-1');
      expect(createData.tenantId).toBe('tenant-1');
      expect(createData.name).toBe('Casey Example');
      expect(createData.relationship).toBe('Partner');
      expect(result.id).toBe('contact-new');
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'CORPORATE_EMERGENCY_CONTACT_CREATED' }),
      );
    });

    it('rejects invalid phone numbers', async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(employee);
      await expect(
        service.createContact('user-emp-1', { name: 'X', phone: '12' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(db.corporateEmployeeEmergencyContact.create).not.toHaveBeenCalled();
    });

    it('rejects unsupported relationship values', async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(employee);
      await expect(
        service.createContact('user-emp-1', {
          name: 'Casey Example',
          phone: '+91 98765 43210',
          relationship: 'Colleague',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(db.corporateEmployeeEmergencyContact.create).not.toHaveBeenCalled();
    });

    it('rejects missing name or phone', async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(employee);
      await expect(
        service.createContact('user-emp-1', { name: '', phone: '+919876543210' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.createContact('user-emp-1', { name: 'X' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('returns 404 when updating a contact owned by another employee', async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(employee);
      // findFirst scoped by employeeId returns null for someone else's contact
      db.corporateEmployeeEmergencyContact.findFirst.mockResolvedValue(null);

      await expect(
        service.updateContact('user-emp-1', 'contact-other', { name: 'New' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(db.corporateEmployeeEmergencyContact.update).not.toHaveBeenCalled();
    });

    it('updates an owned contact', async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(employee);
      db.corporateEmployeeEmergencyContact.findFirst.mockResolvedValue(contact);
      db.corporateEmployeeEmergencyContact.update.mockResolvedValue({
        ...contact,
        name: 'Casey Updated',
        relationship: 'Partner',
      });

      const result = await service.updateContact('user-emp-1', 'contact-1', {
        name: 'Casey Updated',
        relationship: 'Partner',
      });

      expect(result.name).toBe('Casey Updated');
      expect(result.relationship).toBe('Partner');
      expect(db.corporateEmployeeEmergencyContact.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'contact-1' },
          data: { name: 'Casey Updated', relationship: 'Partner' },
        }),
      );
    });

    it('deletes only owned contacts (cross-employee delete returns 404)', async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(employee);
      db.corporateEmployeeEmergencyContact.deleteMany.mockResolvedValue({ count: 0 });

      await expect(
        service.deleteContact('user-emp-1', 'contact-other'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('deletes an owned contact', async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(employee);
      db.corporateEmployeeEmergencyContact.deleteMany.mockResolvedValue({ count: 1 });

      const result = await service.deleteContact('user-emp-1', 'contact-1');
      expect(result.deleted).toBe(true);
      expect(db.corporateEmployeeEmergencyContact.deleteMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'contact-1', employeeId: 'emp-1', tenantId: 'tenant-1' },
        }),
      );
    });

    it('returns an empty list when the employee has no contacts', async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(employee);
      db.corporateEmployeeEmergencyContact.findMany.mockResolvedValue([]);
      const result = await service.listMyContacts('user-emp-1');
      expect(result).toEqual([]);
    });

    it('throws 404 when the user has no employee profile', async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(null);
      await expect(service.listMyContacts('user-x')).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('organization safety contacts', () => {
    it('lists only active safety contacts for the employee\'s tenant', async () => {
      db.corporateEmployee.findFirst.mockResolvedValue(employee);
      db.corporateSafetyContact.findMany.mockResolvedValue([safetyContact]);

      const result = await service.listMySafetyContacts('user-emp-1');

      expect(result).toHaveLength(1);
      expect(result[0].phone).toBe('1800-419-7000');
      expect(db.corporateSafetyContact.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tenantId: 'tenant-1', isActive: true },
        }),
      );
    });

    it('creates a tenant safety contact with validation', async () => {
      db.corporateSafetyContact.create.mockImplementation(async ({ data }: any) => ({
        id: 'safe-new',
        ...data,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      const result = await service.createSafetyContact(
        'tenant-1',
        { name: 'Acme Safety Desk', phone: '1800-419-7000', category: 'company', sortOrder: 1 },
        'admin-1',
      );

      const createData = db.corporateSafetyContact.create.mock.calls[0][0].data;
      expect(createData.tenantId).toBe('tenant-1');
      expect(createData.category).toBe('COMPANY');
      expect(result.id).toBe('safe-new');
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'CORPORATE_SAFETY_CONTACT_CREATED' }),
      );
    });

    it('rejects an invalid safety contact category', async () => {
      await expect(
        service.createSafetyContact('tenant-1', {
          name: 'X',
          phone: '18004197000',
          category: 'NOT_A_CATEGORY',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(db.corporateSafetyContact.create).not.toHaveBeenCalled();
    });

    it('lists tenant safety contacts including inactive when requested', async () => {
      db.corporateSafetyContact.findMany.mockResolvedValue([safetyContact]);
      await service.listTenantSafetyContacts('tenant-1', true);
      expect(db.corporateSafetyContact.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { tenantId: 'tenant-1' } }),
      );
    });

    it('updates a tenant safety contact', async () => {
      db.corporateSafetyContact.findFirst.mockResolvedValue(safetyContact);
      db.corporateSafetyContact.update.mockResolvedValue({ ...safetyContact, isActive: false });

      const result = await service.updateSafetyContact(
        'tenant-1',
        'safe-1',
        { isActive: false },
        'admin-1',
      );

      expect(result.isActive).toBe(false);
      expect(db.corporateSafetyContact.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'safe-1' }, data: { isActive: false } }),
      );
    });

    it('returns 404 when updating a safety contact from another tenant', async () => {
      db.corporateSafetyContact.findFirst.mockResolvedValue(null);
      await expect(
        service.updateSafetyContact('tenant-2', 'safe-1', { name: 'X' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('deletes a tenant safety contact scoped to the tenant', async () => {
      db.corporateSafetyContact.deleteMany.mockResolvedValue({ count: 1 });
      const result = await service.deleteSafetyContact('tenant-1', 'safe-1', 'admin-1');
      expect(result.deleted).toBe(true);
      expect(db.corporateSafetyContact.deleteMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'safe-1', tenantId: 'tenant-1' } }),
      );
    });
  });
});
