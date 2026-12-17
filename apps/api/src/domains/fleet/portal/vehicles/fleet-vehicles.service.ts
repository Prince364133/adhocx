import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import * as path from 'path';
import {
  CreateFleetVehicleDto,
  PresignFleetVehicleDocumentDto,
  UpdateFleetVehicleDto,
  VerificationStatus,
} from '@adhocx/contracts';
import { DatabaseService } from '../../../../database/database.service';
import { StorageService } from '../../../../common/storage/storage.service';
import { getVehiclePlateVariants } from '../../../../common/utils/uniqueness.util';
import {
  VEHICLE_DOC_SLOTS,
  signJsonDocuments,
} from '../../../../modules/admin/admin-documents.helper';
import { FleetRequestContext } from '../guards/fleet.decorators';

const ALLOWED_DOC_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const VALID_VEHICLE_DOC_TYPES = new Set([
  'RC_FRONT',
  'RC_BACK',
  'COMMERCIAL_PERMIT',
  'INSURANCE',
  'FITNESS_CERTIFICATE',
  'PUC',
  'VEHICLE_PHOTO',
  'OTHER',
]);

export function normalizePlate(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s\-_.]+/g, '');
}

@Injectable()
export class FleetVehiclesService {
  constructor(
    private readonly db: DatabaseService,
    @Optional() private readonly storage?: StorageService,
  ) {}

  private async signDocUrl(raw?: string | null): Promise<string> {
    if (!raw || typeof raw !== 'string' || !raw.trim()) return '';
    if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
    if (this.storage?.getDocumentAccessUrl) {
      try {
        return await this.storage.getDocumentAccessUrl(raw);
      } catch {
        return raw;
      }
    }
    return raw;
  }

  private parseOptionalDate(value?: string | null, fieldName = 'date'): Date | null | undefined {
    if (value === undefined) return undefined;
    if (value === null || !value.trim()) return null;
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException({
        errorCode: 'INVALID_VEHICLE_DATE',
        message: `Invalid date format provided for ${fieldName}.`,
      });
    }
    return parsed;
  }

  private extractDocInputs(
    dto: Partial<CreateFleetVehicleDto | UpdateFleetVehicleDto>,
    existingKyc?: Record<string, any> | null,
  ): Record<string, any> {
    const base =
      existingKyc && typeof existingKyc === 'object' && !Array.isArray(existingKyc)
        ? { ...existingKyc }
        : {};
    const fields: Array<keyof CreateFleetVehicleDto> = [
      'rcFrontUrl',
      'rcBackUrl',
      'insuranceUrl',
      'commercialPermitUrl',
      'fitnessCertUrl',
      'pucUrl',
      'vehiclePhotoUrl',
    ];
    for (const key of fields) {
      const val = (dto as Record<string, any>)[key];
      if (typeof val === 'string') {
        const trimmed = val.trim();
        if (trimmed) {
          base[key] = trimmed;
        } else {
          delete base[key];
        }
      }
    }
    return base;
  }

  private hasMinimumSubmissionDocs(kyc: Record<string, any>): boolean {
    return Boolean(kyc.rcFrontUrl && kyc.rcBackUrl && kyc.insuranceUrl);
  }

  private async ensurePlateAvailable(plate: string, excludeVehicleId?: string) {
    const variants = getVehiclePlateVariants(plate);
    const conflict = await this.db.vehicle.findFirst({
      where: {
        ...(excludeVehicleId ? { id: { not: excludeVehicleId } } : {}),
        registrationNumber: { in: variants.length ? variants : [plate] },
        OR: [
          { fleetId: { not: null } },
          { verificationStatus: { not: VerificationStatus.REJECTED as any } },
        ],
      },
      select: { id: true, fleetId: true, driverId: true, registrationNumber: true },
    });
    if (conflict) {
      throw new ConflictException({
        errorCode: 'VEHICLE_PLATE_ALREADY_REGISTERED',
        message: `Registration number ${plate} is already registered to another active vehicle.`,
      });
    }
  }

  private async formatVehicle(vehicle: any, shiftCounts?: { active: number; upcoming: number }) {
    const signed = await signJsonDocuments(
      vehicle.id,
      vehicle.kycDocuments,
      VEHICLE_DOC_SLOTS,
      vehicle.verificationStatus === 'VERIFIED',
      vehicle.updatedAt || vehicle.createdAt || new Date(),
      (raw) => this.signDocUrl(raw),
    );

    const kyc =
      vehicle.kycDocuments && typeof vehicle.kycDocuments === 'object' && !Array.isArray(vehicle.kycDocuments)
        ? (vehicle.kycDocuments as Record<string, any>)
        : {};
    const rawDocs: Record<string, string> = {};
    for (const slot of VEHICLE_DOC_SLOTS) {
      const val = kyc[slot.urlKey];
      if (typeof val === 'string' && val.trim()) {
        rawDocs[slot.urlKey] = val.trim();
      }
    }

    return {
      id: vehicle.id,
      fleetId: vehicle.fleetId,
      vehicleType: vehicle.vehicleType,
      make: vehicle.make || undefined,
      model: vehicle.model,
      color: vehicle.color || undefined,
      registrationNumber: vehicle.registrationNumber,
      verificationStatus: vehicle.verificationStatus,
      rejectionReason: vehicle.rejectionReason || undefined,
      rejectedItems: Array.isArray(vehicle.rejectedItems) ? vehicle.rejectedItems : undefined,
      submittedAt: vehicle.submittedAt ? new Date(vehicle.submittedAt).toISOString() : undefined,
      verifiedAt: vehicle.verifiedAt ? new Date(vehicle.verifiedAt).toISOString() : undefined,
      rcNumber: vehicle.rcNumber || undefined,
      insuranceExpiry: vehicle.insuranceExpiry
        ? new Date(vehicle.insuranceExpiry).toISOString()
        : undefined,
      permitExpiry: vehicle.permitExpiry ? new Date(vehicle.permitExpiry).toISOString() : undefined,
      fitnessExpiry: vehicle.fitnessExpiry ? new Date(vehicle.fitnessExpiry).toISOString() : undefined,
      pucExpiry: vehicle.pucExpiry ? new Date(vehicle.pucExpiry).toISOString() : undefined,
      seatCapacity: vehicle.seatCapacity ?? undefined,
      fuelType: vehicle.fuelType || undefined,
      modelYear: vehicle.modelYear ?? undefined,
      rawDocumentKeys: rawDocs,
      documents: signed.documents,
      activeShiftCount: shiftCounts?.active ?? 0,
      upcomingShiftCount: shiftCounts?.upcoming ?? 0,
      createdAt:
        vehicle.createdAt instanceof Date
          ? vehicle.createdAt.toISOString()
          : String(vehicle.createdAt),
      updatedAt:
        vehicle.updatedAt instanceof Date
          ? vehicle.updatedAt.toISOString()
          : String(vehicle.updatedAt),
    };
  }

  async listVehicleCategories() {
    const tiers = await this.db.vehiclePricingTier.findMany({
      where: { isActive: true },
      orderBy: [{ vehicleType: 'asc' }],
      select: {
        vehicleType: true,
        categoryLabel: true,
        seatingCapacity: true,
        description: true,
      },
    });
    return {
      categories: tiers.map((t) => ({
        vehicleType: t.vehicleType,
        displayName: t.categoryLabel,
        seatingCapacity: t.seatingCapacity,
        description: t.description,
      })),
    };
  }

  async presignDocument(ctx: FleetRequestContext, dto: PresignFleetVehicleDocumentDto) {
    const docType = dto.documentType.trim().toUpperCase();
    if (!VALID_VEHICLE_DOC_TYPES.has(docType)) {
      throw new BadRequestException({
        errorCode: 'INVALID_VEHICLE_DOCUMENT_TYPE',
        message: 'Unsupported vehicle document slot.',
      });
    }
    const mime = dto.contentType.trim().toLowerCase();
    if (!ALLOWED_DOC_MIMES.has(mime)) {
      throw new BadRequestException({
        errorCode: 'UNSUPPORTED_DOCUMENT_TYPE',
        message: 'Supported files are JPEG, PNG, WEBP, and PDF.',
      });
    }

    const baseName = path.basename(dto.fileName).replace(/[^a-zA-Z0-9._-]/g, '_') || 'vehicle-doc';
    const key = `documents/fleet-vehicles/${ctx.fleetId}/${docType.toLowerCase()}-${randomUUID()}-${baseName}`;
    const presignedUrl = this.storage?.getPresignedUploadUrl
      ? await this.storage.getPresignedUploadUrl(key, mime, 300)
      : null;

    if (presignedUrl) {
      return {
        key,
        uploadUrl: presignedUrl,
        method: 'PUT',
        uploadMode: 'S3_PRESIGNED',
        expiresInSeconds: 300,
      };
    }

    return {
      key,
      uploadUrl: '/api/v1/fleet/vehicles/documents/upload',
      method: 'POST',
      uploadMode: 'MULTIPART_FALLBACK',
      expiresInSeconds: 300,
    };
  }

  async uploadDocumentFallback(
    _ctx: FleetRequestContext,
    file?: { buffer: Buffer; originalname?: string; mimetype?: string; size?: number },
  ) {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException({
        errorCode: 'FILE_REQUIRED',
        message: 'Please attach a valid non-empty vehicle document.',
      });
    }
    if (!this.storage?.saveFile) {
      throw new BadRequestException({
        errorCode: 'STORAGE_UNAVAILABLE',
        message: 'Document storage service is unavailable.',
      });
    }

    const stored = await this.storage.saveFile(file, {
      allowedMimeTypes: Array.from(ALLOWED_DOC_MIMES),
      maxSizeBytes: 10 * 1024 * 1024,
    });
    const key =
      stored.storageProvider === 'r2'
        ? `documents/${stored.filename}`
        : `/uploads/${stored.filename}`;
    const previewUrl = await this.signDocUrl(key);

    return {
      key,
      fileName: stored.originalName || stored.filename,
      mimeType: stored.mimeType,
      previewUrl,
    };
  }

  async listVehicles(
    fleetId: string,
    query: { status?: string; vehicleType?: string; search?: string; page?: number; limit?: number },
  ) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 25));
    const skip = (page - 1) * limit;

    const where: any = { fleetId };
    if (query.status && query.status !== 'ALL') {
      where.verificationStatus = query.status;
    }
    if (query.vehicleType && query.vehicleType !== 'ALL') {
      where.vehicleType = query.vehicleType.trim().toUpperCase();
    }
    if (query.search?.trim()) {
      const s = query.search.trim();
      where.OR = [
        { registrationNumber: { contains: s, mode: 'insensitive' } },
        { model: { contains: s, mode: 'insensitive' } },
        { make: { contains: s, mode: 'insensitive' } },
      ];
    }

    const now = new Date();
    const [rows, total, allCounts, shiftRows] = await Promise.all([
      this.db.vehicle.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.db.vehicle.count({ where }),
      this.db.vehicle.groupBy({
        by: ['verificationStatus'],
        where: { fleetId },
        _count: { _all: true },
      }),
      this.db.fleetShift.findMany({
        where: {
          fleetId,
          vehicleId: { not: null },
          status: { in: ['SCHEDULED', 'ACTIVE'] as any },
          shiftEnd: { gt: now },
        },
        select: { vehicleId: true, status: true, shiftStart: true, shiftEnd: true },
      }),
    ]);

    const shiftCountMap = new Map<string, { active: number; upcoming: number }>();
    for (const s of shiftRows) {
      if (!s.vehicleId) continue;
      const entry = shiftCountMap.get(s.vehicleId) || { active: 0, upcoming: 0 };
      if (s.status === 'ACTIVE' || (s.shiftStart <= now && s.shiftEnd > now)) {
        entry.active += 1;
      } else {
        entry.upcoming += 1;
      }
      shiftCountMap.set(s.vehicleId, entry);
    }

    const counts = {
      TOTAL: 0,
      VERIFIED: 0,
      UNDER_REVIEW: 0,
      PENDING: 0,
      REJECTED: 0,
    };
    for (const g of allCounts) {
      const c = g._count._all;
      counts.TOTAL += c;
      if (g.verificationStatus in counts) {
        (counts as any)[g.verificationStatus] = c;
      }
    }

    const items = await Promise.all(
      rows.map((v) => this.formatVehicle(v, shiftCountMap.get(v.id))),
    );

    return { items, total, page, limit, counts };
  }

  async getVehicle(fleetId: string, vehicleId: string) {
    const vehicle = await this.db.vehicle.findFirst({
      where: { id: vehicleId, fleetId },
    });
    if (!vehicle) {
      throw new NotFoundException({
        errorCode: 'FLEET_VEHICLE_NOT_FOUND',
        message: 'Vehicle does not belong to your fleet.',
      });
    }

    const now = new Date();
    const upcomingShifts = await this.db.fleetShift.findMany({
      where: {
        fleetId,
        vehicleId,
        status: { in: ['SCHEDULED', 'ACTIVE'] as any },
        shiftEnd: { gte: now },
      },
      include: {
        driver: { select: { id: true, fullName: true, phone: true, verificationStatus: true } },
      },
      orderBy: { shiftStart: 'asc' },
      take: 25,
    });

    const formatted = await this.formatVehicle(vehicle);
    return {
      ...formatted,
      upcomingShifts: upcomingShifts.map((s) => ({
        id: s.id,
        title: s.title,
        shiftStart: s.shiftStart.toISOString(),
        shiftEnd: s.shiftEnd.toISOString(),
        status: s.status,
        driverId: s.driverId,
        driverName: s.driver?.fullName,
        driverPhone: s.driver?.phone,
      })),
    };
  }

  async createVehicle(ctx: FleetRequestContext, dto: CreateFleetVehicleDto) {
    const plate = normalizePlate(dto.registrationNumber);
    if (!plate || plate.length < 6) {
      throw new BadRequestException({
        errorCode: 'INVALID_REGISTRATION_NUMBER',
        message: 'Enter a valid vehicle registration number (e.g. KA01AB1234).',
      });
    }

    await this.ensurePlateAvailable(plate);

    const kycDocuments = this.extractDocInputs(dto);
    const submitNow = dto.submitForVerification !== false;
    if (submitNow && !this.hasMinimumSubmissionDocs(kycDocuments)) {
      throw new BadRequestException({
        errorCode: 'MISSING_VEHICLE_DOCUMENTS',
        message: 'RC Front, RC Back, and Commercial Insurance documents are required to submit a vehicle for verification.',
      });
    }

    const now = new Date();
    const status = submitNow ? VerificationStatus.UNDER_REVIEW : VerificationStatus.PENDING;

    const created = await this.db.vehicle.create({
      data: {
        fleetId: ctx.fleetId,
        submittedByFleetAdminId: ctx.userId,
        vehicleType: dto.vehicleType.trim().toUpperCase(),
        make: dto.make?.trim() || null,
        model: dto.model.trim(),
        color: dto.color?.trim() || null,
        registrationNumber: plate,
        rcNumber: (dto.rcNumber?.trim() || plate).toUpperCase(),
        modelYear: dto.modelYear ?? null,
        fuelType: dto.fuelType?.trim().toUpperCase() || null,
        seatCapacity: dto.seatCapacity ?? null,
        insuranceExpiry: this.parseOptionalDate(dto.insuranceExpiry, 'insuranceExpiry') ?? null,
        permitExpiry: this.parseOptionalDate(dto.permitExpiry, 'permitExpiry') ?? null,
        fitnessExpiry: this.parseOptionalDate(dto.fitnessExpiry, 'fitnessExpiry') ?? null,
        pucExpiry: this.parseOptionalDate(dto.pucExpiry, 'pucExpiry') ?? null,
        kycDocuments,
        verificationStatus: status as any,
        submittedAt: submitNow ? now : null,
      },
    });

    if (submitNow) {
      await (this.db as any).fleetNotification
        ?.create({
          data: {
            fleetId: ctx.fleetId,
            eventType: 'VEHICLE_SUBMITTED',
            title: 'Vehicle Submitted for Admin Verification',
            message: `${plate} (${created.make ? `${created.make} ` : ''}${created.model}) was submitted by ${ctx.fullName} for Admin review.`,
            entityType: 'VEHICLE',
            entityId: created.id,
            actionUrl: '/vehicles',
          },
        })
        .catch(() => null);
    }

    return this.formatVehicle(created);
  }

  async updateVehicle(ctx: FleetRequestContext, vehicleId: string, dto: UpdateFleetVehicleDto) {
    const existing = await this.db.vehicle.findFirst({
      where: { id: vehicleId, fleetId: ctx.fleetId },
    });
    if (!existing) {
      throw new NotFoundException({
        errorCode: 'FLEET_VEHICLE_NOT_FOUND',
        message: 'Vehicle does not belong to your fleet.',
      });
    }

    let nextPlate = existing.registrationNumber;
    const plateChanged =
      typeof dto.registrationNumber === 'string' &&
      normalizePlate(dto.registrationNumber) !== existing.registrationNumber;
    if (typeof dto.registrationNumber === 'string') {
      nextPlate = normalizePlate(dto.registrationNumber);
      if (nextPlate.length < 6) {
        throw new BadRequestException({
          errorCode: 'INVALID_REGISTRATION_NUMBER',
          message: 'Enter a valid vehicle registration number.',
        });
      }
      if (plateChanged) {
        await this.ensurePlateAvailable(nextPlate, existing.id);
      }
    }

    const prevKyc =
      existing.kycDocuments && typeof existing.kycDocuments === 'object' && !Array.isArray(existing.kycDocuments)
        ? (existing.kycDocuments as Record<string, any>)
        : {};
    const mergedKyc = this.extractDocInputs(dto, prevKyc);

    const docChanged =
      dto.rcFrontUrl !== undefined ||
      dto.rcBackUrl !== undefined ||
      dto.insuranceUrl !== undefined ||
      dto.commercialPermitUrl !== undefined ||
      dto.fitnessCertUrl !== undefined ||
      dto.pucUrl !== undefined ||
      dto.vehiclePhotoUrl !== undefined;

    let nextStatus = existing.verificationStatus as VerificationStatus;
    let clearRejection = false;
    let submittedAt = existing.submittedAt;

    if (
      dto.resubmitForVerification === true ||
      (existing.verificationStatus === VerificationStatus.VERIFIED && (plateChanged || docChanged))
    ) {
      if (!this.hasMinimumSubmissionDocs(mergedKyc)) {
        throw new BadRequestException({
          errorCode: 'MISSING_VEHICLE_DOCUMENTS',
          message: 'RC Front, RC Back, and Commercial Insurance documents are required before submitting for verification.',
        });
      }
      nextStatus = VerificationStatus.UNDER_REVIEW;
      clearRejection = true;
      submittedAt = new Date();
    }

    const updated = await this.db.vehicle.update({
      where: { id: vehicleId },
      data: {
        ...(dto.vehicleType ? { vehicleType: dto.vehicleType.trim().toUpperCase() } : {}),
        ...(dto.make !== undefined ? { make: dto.make?.trim() || null } : {}),
        ...(dto.model ? { model: dto.model.trim() } : {}),
        ...(dto.color !== undefined ? { color: dto.color?.trim() || null } : {}),
        registrationNumber: nextPlate,
        ...(dto.rcNumber !== undefined ? { rcNumber: dto.rcNumber?.trim().toUpperCase() || null } : {}),
        ...(dto.modelYear !== undefined ? { modelYear: dto.modelYear ?? null } : {}),
        ...(dto.fuelType !== undefined ? { fuelType: dto.fuelType?.trim().toUpperCase() || null } : {}),
        ...(dto.seatCapacity !== undefined ? { seatCapacity: dto.seatCapacity ?? null } : {}),
        ...(dto.insuranceExpiry !== undefined
          ? { insuranceExpiry: this.parseOptionalDate(dto.insuranceExpiry, 'insuranceExpiry') }
          : {}),
        ...(dto.permitExpiry !== undefined
          ? { permitExpiry: this.parseOptionalDate(dto.permitExpiry, 'permitExpiry') }
          : {}),
        ...(dto.fitnessExpiry !== undefined
          ? { fitnessExpiry: this.parseOptionalDate(dto.fitnessExpiry, 'fitnessExpiry') }
          : {}),
        ...(dto.pucExpiry !== undefined
          ? { pucExpiry: this.parseOptionalDate(dto.pucExpiry, 'pucExpiry') }
          : {}),
        kycDocuments: mergedKyc,
        verificationStatus: nextStatus as any,
        submittedAt,
        submittedByFleetAdminId: ctx.userId,
        ...(clearRejection
          ? {
              rejectionReason: null,
              rejectedItems: null as any,
              verifiedAt: null,
              verifiedByAdminId: null,
            }
          : {}),
      },
    });

    if (nextStatus === VerificationStatus.UNDER_REVIEW && clearRejection) {
      await (this.db as any).fleetNotification
        ?.create({
          data: {
            fleetId: ctx.fleetId,
            eventType: 'VEHICLE_SUBMITTED',
            title: 'Vehicle Resubmitted for Admin Verification',
            message: `${updated.registrationNumber} was submitted for Admin review.`,
            entityType: 'VEHICLE',
            entityId: updated.id,
            actionUrl: '/vehicles',
          },
        })
        .catch(() => null);
    }

    return this.formatVehicle(updated);
  }

  async deleteVehicle(ctx: FleetRequestContext, vehicleId: string) {
    const vehicle = await this.db.vehicle.findFirst({
      where: { id: vehicleId, fleetId: ctx.fleetId },
    });
    if (!vehicle) {
      throw new NotFoundException({
        errorCode: 'FLEET_VEHICLE_NOT_FOUND',
        message: 'Vehicle does not belong to your fleet.',
      });
    }

    const now = new Date();
    const [activeShiftCount, activeTripCount] = await Promise.all([
      this.db.fleetShift.count({
        where: {
          vehicleId,
          status: { in: ['SCHEDULED', 'ACTIVE'] as any },
          shiftEnd: { gt: now },
        },
      }),
      this.db.trip.count({
        where: {
          vehicleId,
          status: { in: ['ASSIGNED', 'ARRIVED', 'IN_PROGRESS'] as any },
        },
      }),
    ]);

    if (activeShiftCount > 0 || activeTripCount > 0) {
      throw new BadRequestException({
        errorCode: 'VEHICLE_HAS_ACTIVE_ALLOCATIONS',
        message: 'Cancel active or upcoming shifts and finish any active trips on this vehicle before removing it.',
      });
    }

    await this.db.vehicle.delete({ where: { id: vehicleId } });
    return { deleted: true, id: vehicleId };
  }
}
