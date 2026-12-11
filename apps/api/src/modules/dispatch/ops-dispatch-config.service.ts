import { Injectable, Logger } from '@nestjs/common';
import {
  AuthUserDto,
  ManualQueueReason,
  OpsDispatchConfigDto,
  RequirementDispatchPolicy,
  RequirementStatus,
  UpdateOpsDispatchConfigDto,
} from '@adhocx/contracts';
import { DatabaseService } from '../../database/database.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuditService } from '../audit/audit.service';

const CONFIG_KEY = 'global';
const OPS_DISPATCH_CHANNEL = 'ops:manual-dispatch';
const OPEN_REQUIREMENT_STATUSES: RequirementStatus[] = [
  RequirementStatus.POSTED,
  RequirementStatus.DISPATCHING,
  RequirementStatus.PARTIALLY_FULFILLED,
  RequirementStatus.NO_DRIVER_AVAILABLE,
];

@Injectable()
export class OpsDispatchConfigService {
  private readonly logger = new Logger(OpsDispatchConfigService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  private effectivePolicy(automationEnabled: boolean, manualAssignmentEnabled: boolean): RequirementDispatchPolicy {
    if (automationEnabled && manualAssignmentEnabled) return RequirementDispatchPolicy.AUTOMATIC_THEN_MANUAL;
    if (automationEnabled) return RequirementDispatchPolicy.AUTOMATIC;
    if (manualAssignmentEnabled) return RequirementDispatchPolicy.MANUAL;
    return RequirementDispatchPolicy.PAUSED;
  }

  private toDto(row: any): OpsDispatchConfigDto {
    return {
      key: row.key,
      automationEnabled: Boolean(row.automationEnabled),
      manualAssignmentEnabled: Boolean(row.manualAssignmentEnabled),
      manualOfferTtlSeconds: Number(row.manualOfferTtlSeconds ?? 120),
      effectivePolicy: this.effectivePolicy(Boolean(row.automationEnabled), Boolean(row.manualAssignmentEnabled)),
      updatedByUserId: row.updatedByUserId ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async getConfig(): Promise<OpsDispatchConfigDto> {
    let row = await this.db.opsDispatchConfig.findUnique({ where: { key: CONFIG_KEY } });
    if (!row) {
      row = await this.db.opsDispatchConfig.create({
        data: {
          key: CONFIG_KEY,
          automationEnabled: true,
          manualAssignmentEnabled: false,
          manualOfferTtlSeconds: 120,
        },
      });
    }
    return this.toDto(row);
  }

  /** Policy snapshot used when a new requirement is created. */
  async policyForNewRequirement(): Promise<RequirementDispatchPolicy> {
    return (await this.getConfig()).effectivePolicy;
  }

  async updateConfig(dto: UpdateOpsDispatchConfigDto, user?: AuthUserDto): Promise<OpsDispatchConfigDto> {
    const before = await this.getConfig();
    const data: Record<string, unknown> = {};
    if (dto.automationEnabled !== undefined) data.automationEnabled = dto.automationEnabled;
    if (dto.manualAssignmentEnabled !== undefined) data.manualAssignmentEnabled = dto.manualAssignmentEnabled;
    if (dto.manualOfferTtlSeconds !== undefined) data.manualOfferTtlSeconds = dto.manualOfferTtlSeconds;
    data.updatedByUserId = user?.id ?? null;

    const row = await this.db.opsDispatchConfig.upsert({
      where: { key: CONFIG_KEY },
      create: {
        key: CONFIG_KEY,
        automationEnabled: dto.automationEnabled ?? before.automationEnabled,
        manualAssignmentEnabled: dto.manualAssignmentEnabled ?? before.manualAssignmentEnabled,
        manualOfferTtlSeconds: dto.manualOfferTtlSeconds ?? before.manualOfferTtlSeconds,
        updatedByUserId: user?.id ?? null,
      },
      update: data,
    });
    const after = this.toDto(row);

    await this.audit.log({
      userId: user?.id,
      actorRole: user?.role,
      action: 'OPS_DISPATCH_CONFIG_UPDATED',
      entityType: 'OPS_DISPATCH_CONFIG',
      entityId: CONFIG_KEY,
      metadata: {
        reason: dto.reason,
        before,
        after,
        migrateOpenRequirements: Boolean(dto.migrateOpenRequirements),
      },
      beforeState: before as unknown as Record<string, unknown>,
      afterState: after as unknown as Record<string, unknown>,
    });

    this.notifications.emitEvent(OPS_DISPATCH_CHANNEL, 'DISPATCH_CONFIG_CHANGED', {
      ...after,
      reason: dto.reason,
      updatedByUserId: user?.id ?? null,
    });

    if (dto.migrateOpenRequirements) {
      await this.migrateOpenRequirements(after.effectivePolicy);
    }

    return after;
  }

  private async migrateOpenRequirements(policy: RequirementDispatchPolicy): Promise<void> {
    const where = { status: { in: OPEN_REQUIREMENT_STATUSES } };
    try {
      if (policy === RequirementDispatchPolicy.MANUAL) {
        await this.db.requirement.updateMany({ where, data: { dispatchPolicy: policy } });
        // Legacy exhausted requirements get their own reason so ops can tell migrated
        // NO_DRIVER_AVAILABLE rows apart from requirements queued by policy.
        await this.db.requirement.updateMany({
          where: { ...where, status: RequirementStatus.NO_DRIVER_AVAILABLE, manualQueueAt: null },
          data: { manualQueueAt: new Date(), manualQueueReason: ManualQueueReason.LEGACY_NO_DRIVER },
        });
        await this.db.requirement.updateMany({
          where: { ...where, status: { not: RequirementStatus.NO_DRIVER_AVAILABLE }, manualQueueAt: null },
          data: { manualQueueAt: new Date(), manualQueueReason: ManualQueueReason.MANUAL_MODE },
        });
        return;
      }
      if (policy === RequirementDispatchPolicy.PAUSED || policy === RequirementDispatchPolicy.AUTOMATIC) {
        await this.db.requirement.updateMany({
          where,
          data: { dispatchPolicy: policy, manualQueueAt: null, manualQueueReason: null },
        });
        return;
      }
      await this.db.requirement.updateMany({ where, data: { dispatchPolicy: policy } });
    } catch (err: any) {
      this.logger.warn(`Open-requirement dispatch-policy migration failed: ${err?.message ?? err}`);
    }
  }
}
