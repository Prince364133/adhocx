import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service';
import { AuditService } from '../../../modules/audit/audit.service';

export interface EmployeeEmergencyContactDto {
  name?: string;
  phone?: string;
  relationship?: string | null;
}

export interface SafetyContactDto {
  name?: string;
  phone?: string;
  category?: string;
  sortOrder?: number;
  isActive?: boolean;
}

const MAX_NAME_LENGTH = 128;
const MAX_PHONE_LENGTH = 32;
const EMERGENCY_CONTACT_RELATIONSHIPS = new Set([
  'Parent',
  'Partner',
  'Friend',
  'Other',
]);
const SAFETY_CONTACT_CATEGORIES = new Set([
  'COMPANY',
  'SECURITY',
  'POLICE',
  'MEDICAL',
  'FIRE',
  'OTHER',
]);

const cleanPhone = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/[^\d+]/g, '');
  const digitCount = digits.replace(/\+/g, '').length;
  if (digitCount < 7 || digitCount > 15 || digits.length > MAX_PHONE_LENGTH) {
    throw new BadRequestException('phone must be a valid phone number (7-15 digits)');
  }
  return trimmed;
};

const cleanName = (value: unknown, required: boolean): string | null => {
  if (value === undefined || value === null) {
    if (required) throw new BadRequestException('name is required');
    return null;
  }
  const trimmed = String(value).trim();
  if (!trimmed) {
    if (required) throw new BadRequestException('name is required');
    return null;
  }
  if (trimmed.length > MAX_NAME_LENGTH) {
    throw new BadRequestException(`name must be at most ${MAX_NAME_LENGTH} characters`);
  }
  return trimmed;
};

const cleanRelationship = (value: unknown): string | null => {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') {
    throw new BadRequestException('relationship must be text');
  }
  const relationship = value.trim();
  if (!EMERGENCY_CONTACT_RELATIONSHIPS.has(relationship)) {
    throw new BadRequestException(
      'relationship must be Parent, Partner, Friend, or Other',
    );
  }
  return relationship;
};

/**
 * Emergency contacts for corporate employees.
 *
 * Personal contacts (CorporateEmployeeEmergencyContact) are owned by the
 * employee and synced across devices. Organization safety contacts
 * (CorporateSafetyContact) are tenant-level helplines readable by employees
 * and writable only by authorized corporate roles via the tenant endpoints.
 */
@Injectable()
export class CorporateEmergencyContactService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------------------
  // EMPLOYEE SELF-SERVICE (/corporate/me/emergency-contacts, /corporate/me/safety-contacts)
  // ---------------------------------------------------------------------------

  private async resolveEmployee(userId: string) {
    const employee = await this.db.corporateEmployee.findFirst({
      where: {
        userId,
        isActive: true,
        tenant: { status: 'ACTIVE' },
      },
      select: { id: true, tenantId: true },
    });
    if (!employee) {
      throw new NotFoundException(`Employee profile not found for user ${userId}`);
    }
    return employee;
  }

  private serializeContact(contact: any) {
    return {
      id: contact.id,
      name: contact.name,
      phone: contact.phone,
      relationship: contact.relationship ?? null,
      createdAt: contact.createdAt,
      updatedAt: contact.updatedAt,
    };
  }

  private serializeSafetyContact(contact: any) {
    return {
      id: contact.id,
      tenantId: contact.tenantId,
      name: contact.name,
      phone: contact.phone,
      category: contact.category,
      sortOrder: contact.sortOrder,
      isActive: contact.isActive,
      createdAt: contact.createdAt,
      updatedAt: contact.updatedAt,
    };
  }

  /** GET /corporate/me/emergency-contacts — the employee's own contacts. */
  async listMyContacts(userId: string) {
    const emp = await this.resolveEmployee(userId);
    const items = await this.db.corporateEmployeeEmergencyContact.findMany({
      where: { employeeId: emp.id, tenantId: emp.tenantId },
      orderBy: { createdAt: 'asc' },
    });
    return items.map((c: any) => this.serializeContact(c));
  }

  /** POST /corporate/me/emergency-contacts */
  async createContact(userId: string, dto: EmployeeEmergencyContactDto) {
    const emp = await this.resolveEmployee(userId);
    const name = cleanName(dto?.name, true);
    const phone = cleanPhone(dto?.phone);
    if (!phone) throw new BadRequestException('phone is required');

    const created = await this.db.corporateEmployeeEmergencyContact.create({
      data: {
        tenantId: emp.tenantId,
        employeeId: emp.id,
        name: name!,
        phone,
        relationship: cleanRelationship(dto?.relationship),
      },
    });

    await this.audit.log({
      action: 'CORPORATE_EMERGENCY_CONTACT_CREATED',
      userId,
      entityId: created.id,
      entityType: 'CORPORATE_EMPLOYEE_EMERGENCY_CONTACT',
      metadata: { employeeId: emp.id, tenantId: emp.tenantId },
    });

    return this.serializeContact(created);
  }

  /** PATCH /corporate/me/emergency-contacts/:contactId — own contacts only. */
  async updateContact(userId: string, contactId: string, dto: EmployeeEmergencyContactDto) {
    const emp = await this.resolveEmployee(userId);
    const existing = await this.db.corporateEmployeeEmergencyContact.findFirst({
      where: { id: contactId, employeeId: emp.id, tenantId: emp.tenantId },
    });
    if (!existing) {
      throw new NotFoundException(`Emergency contact ${contactId} not found`);
    }

    const data: Record<string, any> = {};
    if (dto?.name !== undefined) data.name = cleanName(dto.name, true);
    if (dto?.phone !== undefined) {
      const phone = cleanPhone(dto.phone);
      if (!phone) throw new BadRequestException('phone cannot be empty');
      data.phone = phone;
    }
    if (dto?.relationship !== undefined) {
      data.relationship = cleanRelationship(dto.relationship);
    }
    if (Object.keys(data).length === 0) {
      throw new BadRequestException('No updatable fields provided');
    }

    const updated = await this.db.corporateEmployeeEmergencyContact.update({
      where: { id: existing.id },
      data,
    });

    await this.audit.log({
      action: 'CORPORATE_EMERGENCY_CONTACT_UPDATED',
      userId,
      entityId: existing.id,
      entityType: 'CORPORATE_EMPLOYEE_EMERGENCY_CONTACT',
      metadata: { employeeId: emp.id, tenantId: emp.tenantId, fields: Object.keys(data) },
    });

    return this.serializeContact(updated);
  }

  /** DELETE /corporate/me/emergency-contacts/:contactId — own contacts only. */
  async deleteContact(userId: string, contactId: string) {
    const emp = await this.resolveEmployee(userId);
    const deleted = await this.db.corporateEmployeeEmergencyContact.deleteMany({
      where: { id: contactId, employeeId: emp.id, tenantId: emp.tenantId },
    });
    if (deleted.count === 0) {
      throw new NotFoundException(`Emergency contact ${contactId} not found`);
    }

    await this.audit.log({
      action: 'CORPORATE_EMERGENCY_CONTACT_DELETED',
      userId,
      entityId: contactId,
      entityType: 'CORPORATE_EMPLOYEE_EMERGENCY_CONTACT',
      metadata: { employeeId: emp.id, tenantId: emp.tenantId },
    });

    return { id: contactId, deleted: true };
  }

  /**
   * GET /corporate/me/safety-contacts
   * Active organization safety contacts for the caller's tenant.
   */
  async listMySafetyContacts(userId: string) {
    const emp = await this.resolveEmployee(userId);
    const items = await this.db.corporateSafetyContact.findMany({
      where: { tenantId: emp.tenantId, isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    return items.map((c: any) => this.serializeSafetyContact(c));
  }

  // ---------------------------------------------------------------------------
  // TENANT MANAGEMENT (/corporate/tenants/:id/safety-contacts)
  // ---------------------------------------------------------------------------

  private validateSafetyContactInput(dto: SafetyContactDto, partial: boolean) {
    const data: Record<string, any> = {};
    if (dto?.name !== undefined || !partial) {
      data.name = cleanName(dto?.name, true);
    }
    if (dto?.phone !== undefined || !partial) {
      const phone = cleanPhone(dto?.phone);
      if (!phone) throw new BadRequestException('phone is required');
      data.phone = phone;
    }
    if (dto?.category !== undefined) {
      const category = String(dto.category).trim().toUpperCase();
      if (!SAFETY_CONTACT_CATEGORIES.has(category)) {
        throw new BadRequestException(
          `category must be one of ${[...SAFETY_CONTACT_CATEGORIES].join(', ')}`,
        );
      }
      data.category = category;
    }
    if (dto?.sortOrder !== undefined) {
      const sortOrder = Number(dto.sortOrder);
      if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 9999) {
        throw new BadRequestException('sortOrder must be an integer between 0 and 9999');
      }
      data.sortOrder = sortOrder;
    }
    if (dto?.isActive !== undefined) {
      if (typeof dto.isActive !== 'boolean') {
        throw new BadRequestException('isActive must be a boolean');
      }
      data.isActive = dto.isActive;
    }
    return data;
  }

  /** GET /corporate/tenants/:id/safety-contacts */
  async listTenantSafetyContacts(tenantId: string, includeInactive = false) {
    const items = await this.db.corporateSafetyContact.findMany({
      where: { tenantId, ...(includeInactive ? {} : { isActive: true }) },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    return items.map((c: any) => this.serializeSafetyContact(c));
  }

  /** POST /corporate/tenants/:id/safety-contacts */
  async createSafetyContact(tenantId: string, dto: SafetyContactDto, actorUserId?: string) {
    const data = this.validateSafetyContactInput(dto, false);
    const created = await this.db.corporateSafetyContact.create({
      data: { tenantId, ...(data as any) },
    });

    await this.audit.log({
      action: 'CORPORATE_SAFETY_CONTACT_CREATED',
      userId: actorUserId,
      entityId: created.id,
      entityType: 'CORPORATE_SAFETY_CONTACT',
      metadata: { tenantId, category: created.category },
    });

    return this.serializeSafetyContact(created);
  }

  /** PATCH /corporate/tenants/:id/safety-contacts/:contactId */
  async updateSafetyContact(
    tenantId: string,
    contactId: string,
    dto: SafetyContactDto,
    actorUserId?: string,
  ) {
    const existing = await this.db.corporateSafetyContact.findFirst({
      where: { id: contactId, tenantId },
    });
    if (!existing) {
      throw new NotFoundException(`Safety contact ${contactId} not found under tenant ${tenantId}`);
    }
    const data = this.validateSafetyContactInput(dto, true);
    if (Object.keys(data).length === 0) {
      throw new BadRequestException('No updatable fields provided');
    }

    const updated = await this.db.corporateSafetyContact.update({
      where: { id: existing.id },
      data,
    });

    await this.audit.log({
      action: 'CORPORATE_SAFETY_CONTACT_UPDATED',
      userId: actorUserId,
      entityId: existing.id,
      entityType: 'CORPORATE_SAFETY_CONTACT',
      metadata: { tenantId, fields: Object.keys(data) },
    });

    return this.serializeSafetyContact(updated);
  }

  /** DELETE /corporate/tenants/:id/safety-contacts/:contactId */
  async deleteSafetyContact(tenantId: string, contactId: string, actorUserId?: string) {
    const deleted = await this.db.corporateSafetyContact.deleteMany({
      where: { id: contactId, tenantId },
    });
    if (deleted.count === 0) {
      throw new NotFoundException(`Safety contact ${contactId} not found under tenant ${tenantId}`);
    }

    await this.audit.log({
      action: 'CORPORATE_SAFETY_CONTACT_DELETED',
      userId: actorUserId,
      entityId: contactId,
      entityType: 'CORPORATE_SAFETY_CONTACT',
      metadata: { tenantId },
    });

    return { id: contactId, deleted: true };
  }
}
