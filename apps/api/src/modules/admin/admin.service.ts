import { StorageService } from '../../common/storage/storage.service';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Logger,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  AdminDriverQueryDto,
  AdminDriverDateRangeQueryDto,
  AdminDriverAnalyticsQueryDto,
  AdminDriverTripsQueryDto,
  AdminVendorQueryDto,
  CreateVendorDto,
  VerifyDriverKycDto,
  RejectDriverKycDto,
  ReviewDriverBankDto,
  SuspendDriverDto,
  ReactivateDriverDto,
  VerifyVendorDto,
  RejectVendorDto,
  VerificationStatus,
  DriverAvailability,
  NotificationType,
  UserRole,
  validateVerificationTransition,
} from '@adhocx/contracts';
import { UserStatus as PrismaUserStatus } from '@prisma/client';
import { DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { assertPhoneAvailable, assertVehiclePlateAvailable, sanitizeRealName } from '../../common';
import { hashPassword } from '../../common/utils/password.util';
import { RedisService } from '../../redis/redis.service';
import { DigioService } from '../digio/digio.service';
import { GoogleRoutesV2Adapter } from '../../domains/corporate/routing/google-routes-v2.adapter';
import { runSafeTelemetry, recordDriverAvailabilityChange } from '../../common/utils/telemetry-safe.util';
import { buildBusinessDashboard, type BusinessDashboardResponse } from './dashboard-business.helper';
import {
  listTripsWithLifecycle,
  getTripLifecycleDetail,
  getRequirementsOverview,
  getFrequencyCohortReport,
} from './trip-lifecycle.helper';
import {
  getCorporateIntelligence,
  getVendorIntelligence,
} from './ecosystem-intelligence.helper';
import { getFinanceEnterpriseSummary } from './finance-enterprise.helper';
import {
  buildDriverAnalytics,
  buildDriverAvailabilityLogs,
  buildDriverKpiAndClients,
  buildDriverReviews,
  buildDriverUnifiedTrips,
  parseDriverDateRange,
} from './driver-analytics.helper';
import {
  applyJsonDocumentSlot,
  CORPORATE_DOC_SLOTS,
  DocumentSlotDefinition,
  FLEET_DOC_SLOTS,
  sanitizeAndStoreAdminFile,
  signJsonDocuments,
  UploadedFilePayload,
  VEHICLE_DOC_SLOTS,
  VENDOR_DOC_SLOTS,
} from './admin-documents.helper';
import {
  getUser360Telemetry,
  listAppVersionConfigs,
  upsertAppVersionConfig,
  listTripSosAlerts,
  acknowledgeTripSosAlert,
  resolveTripSosAlert,
} from './platform-telemetry.helper';

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly storage?: StorageService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly digio?: DigioService,
    @Optional() private readonly routesAdapter?: GoogleRoutesV2Adapter,
  ) { }

  /** Identity documents go out as expiring signed links (60m TTL for Admin review sessions). */
  private async documentUrl(raw?: string | null): Promise<string> {
    if (!raw) return '';
    return this.storage ? this.storage.getDocumentAccessUrl(raw, 60 * 60) : this.resolveAssetUrl(raw);
  }

  /** All document fields of a driver row, signed. `kyc` is the (possibly masked) kycDocuments copy. */
  private async signDriverDocuments(d: any, kyc: Record<string, any>) {
    if (Array.isArray(kyc.documents)) {
      kyc.documents = await Promise.all(
        kyc.documents.map(async (doc: any) => ({ ...doc, fileUrl: await this.documentUrl(doc.fileUrl || doc.url) })),
      );
    }
    if (kyc.profilePhotoUrl) kyc.profilePhotoUrl = await this.documentUrl(kyc.profilePhotoUrl);
    const opt = async (v?: string | null) => (v ? this.documentUrl(v) : undefined);
    const signedExtraKeys = [
      'rcFrontUrl',
      'rcBackUrl',
      'commercialPermitUrl',
      'fitnessCertUrl',
      'pucUrl',
      'cancelledChequeUrl',
      'policeVerificationUrl',
      'otherDocUrl',
    ];
    for (const k of signedExtraKeys) {
      if (typeof kyc[k] === 'string' && kyc[k]) {
        kyc[k] = await this.documentUrl(kyc[k]);
      }
    }
    return {
      dlFrontUrl: await opt(d.dlFrontUrl || kyc.dlFrontUrl),
      dlBackUrl: await opt(d.dlBackUrl || kyc.dlBackUrl),
      rcDocUrl: kyc.rcFrontUrl || (await opt(d.rcDocUrl || kyc.rcDocUrl)),
      rcFrontUrl: kyc.rcFrontUrl || (await opt(d.rcDocUrl)),
      rcBackUrl: kyc.rcBackUrl || undefined,
      commercialPermitUrl: kyc.commercialPermitUrl || undefined,
      fitnessCertUrl: kyc.fitnessCertUrl || undefined,
      pucUrl: kyc.pucUrl || undefined,
      cancelledChequeUrl: kyc.cancelledChequeUrl || undefined,
      policeVerificationUrl: kyc.policeVerificationUrl || undefined,
      otherDocUrl: kyc.otherDocUrl || undefined,
      insuranceDocUrl: await opt(d.insuranceDocUrl || kyc.insuranceDocUrl),
      vehiclePhotoUrl: await opt(d.vehiclePhotoUrl || kyc.vehiclePhotoUrl),
      aadharFrontUrl: await opt(d.aadharFrontUrl || kyc.aadharFrontUrl),
      aadharBackUrl: await opt(d.aadharBackUrl || kyc.aadharBackUrl),
      panDocUrl: await opt(d.panDocUrl || kyc.panDocUrl),
    };
  }

  /** Builds a unified signed documents array for a Driver combining `kyc.documents` and flat document columns. */
  private buildSignedDriverDocumentsArray(
    d: any,
    kyc: Record<string, any>,
    signedFields: Record<string, string | undefined>,
  ) {
    const verified = d.verificationStatus === VerificationStatus.VERIFIED;
    const defaultAt = d.updatedAt instanceof Date ? d.updatedAt.toISOString() : String(d.updatedAt || d.createdAt || new Date().toISOString());
    const fromArray: any[] = Array.isArray(kyc.documents)
      ? kyc.documents
        .filter((doc: any) => Boolean(doc?.fileUrl || doc?.url))
        .map((doc: any, idx: number) => ({
          id: doc.id || `${d.id}_doc_${idx}`,
          documentType: String(doc.documentType || doc.type || 'DOCUMENT').toUpperCase(),
          title: doc.title || String(doc.documentType || 'Document').replace(/_/g, ' '),
          fileUrl: doc.fileUrl || doc.url,
          verified: doc.verified === true || verified,
          uploadedAt: doc.uploadedAt || defaultAt,
        }))
      : [];

    const fallbackSlots: Array<[string | undefined, string, string, string[]]> = [
      [kyc.profilePhotoUrl, 'PROFILE_PHOTO', 'Driver Profile Photo', ['SELFIE']],
      [signedFields.dlFrontUrl, 'DRIVING_LICENSE_FRONT', 'Driving License (Front)', ['DRIVING_LICENSE', 'DL_FRONT']],
      [signedFields.dlBackUrl, 'DRIVING_LICENSE_BACK', 'Driving License (Back)', ['DL_BACK']],
      [signedFields.rcFrontUrl || signedFields.rcDocUrl, 'RC_BOOK', 'Vehicle RC Book (Front)', ['RC_FRONT', 'RC']],
      [signedFields.rcBackUrl, 'RC_BACK', 'Commercial Permit / RC (Back)', []],
      [signedFields.commercialPermitUrl, 'COMMERCIAL_PERMIT', 'Commercial / State Permit', ['PERMIT']],
      [signedFields.insuranceDocUrl, 'INSURANCE', 'Vehicle Insurance', []],
      [signedFields.fitnessCertUrl, 'FITNESS_CERTIFICATE', 'Fitness Certificate (FC)', ['FITNESS_CERT', 'FC']],
      [signedFields.pucUrl, 'PUC', 'Pollution Under Control (PUC)', []],
      [signedFields.vehiclePhotoUrl, 'VEHICLE_PHOTO', 'Vehicle Photo', []],
      [signedFields.aadharFrontUrl, 'AADHAR_FRONT', 'Aadhaar Card (Front)', ['AADHAAR_FRONT', 'AADHAR', 'AADHAAR']],
      [signedFields.aadharBackUrl, 'AADHAR_BACK', 'Aadhaar Card (Back)', ['AADHAAR_BACK']],
      [signedFields.panDocUrl, 'PAN_CARD', 'PAN Card', ['PAN']],
      [signedFields.cancelledChequeUrl, 'CANCELLED_CHEQUE', 'Cancelled Cheque / Bank Passbook', ['BANK_PASSBOOK']],
      [signedFields.policeVerificationUrl, 'POLICE_VERIFICATION', 'Police Verification Certificate', []],
      [signedFields.otherDocUrl, 'OTHER', 'Other KYC Document', []],
    ];

    const seen = new Set(fromArray.map((doc) => doc.documentType));
    for (const [url, type, title, aliases] of fallbackSlots) {
      if (!url) continue;
      if (seen.has(type) || aliases.some((a) => seen.has(a))) continue;
      fromArray.push({
        id: `${d.id}_${type.toLowerCase()}`,
        documentType: type,
        title,
        fileUrl: url,
        verified,
        uploadedAt: defaultAt,
      });
      seen.add(type);
    }
    return fromArray;
  }

  /** Sign all stored Vendor KYC & company logo document URLs for Admin Portal viewing. */
  private async signVendorDocuments(v: any) {
    const rawKyc = v?.kycDocuments;
    const verified = v?.verificationStatus === VerificationStatus.VERIFIED;
    const defaultDate = v?.updatedAt || v?.createdAt || new Date();
    const { documents, kycDocuments } = await signJsonDocuments(
      v.id,
      rawKyc,
      VENDOR_DOC_SLOTS,
      verified,
      defaultDate,
      (raw) => this.documentUrl(raw),
    );
    const rawLogo =
      kycDocuments.companyDetails?.logoUrl ||
      kycDocuments.logoUrl ||
      kycDocuments.companyLogoUrl;
    const companyLogoUrl = (rawLogo ? await this.documentUrl(rawLogo) : '') || null;
    if (companyLogoUrl) {
      if (kycDocuments.logoUrl) kycDocuments.logoUrl = companyLogoUrl;
      if (kycDocuments.companyLogoUrl) kycDocuments.companyLogoUrl = companyLogoUrl;
      if (kycDocuments.companyDetails?.logoUrl) {
        kycDocuments.companyDetails = { ...kycDocuments.companyDetails, logoUrl: companyLogoUrl };
      }
    }
    return {
      companyLogoUrl,
      documents,
      kycDocuments,
    };
  }

  /**
   * Authoritative aggregate counts of registered drivers across KYC statuses,
   * fleet vs independent role, recent 3-day signups, and draft uploads.
   */
  async getDriverSummary() {
    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    const hasUploadedDocsWhere = {
      verificationStatus: VerificationStatus.PENDING,
      OR: [
        { dlFrontUrl: { not: null } },
        { rcDocUrl: { not: null } },
        { aadharFrontUrl: { not: null } },
        { panDocUrl: { not: null } },
        { insuranceDocUrl: { not: null } },
        { vehiclePhotoUrl: { not: null } },
      ],
    };

    const [grouped, pendingWithDocs, registeredLast3Days, submittedLast3Days] = await Promise.all([
      this.db.driver.groupBy({
        by: ['verificationStatus', 'fleetId'],
        _count: { _all: true },
      }),
      this.db.driver.count({ where: hasUploadedDocsWhere }),
      this.db.driver.count({ where: { createdAt: { gte: threeDaysAgo } } }),
      this.db.driver.count({
        where: {
          updatedAt: { gte: threeDaysAgo },
          verificationStatus: {
            in: [
              VerificationStatus.UNDER_REVIEW,
              VerificationStatus.VERIFIED,
              VerificationStatus.REJECTED,
            ],
          },
        },
      }),
    ]);

    const emptyBucket = () => ({
      total: 0,
      verified: 0,
      underReview: 0,
      pending: 0,
      rejected: 0,
      suspended: 0,
    });

    const fleet = emptyBucket();
    const independent = emptyBucket();

    for (const row of grouped) {
      const count = row._count?._all ?? 0;
      const bucket = row.fleetId ? fleet : independent;
      bucket.total += count;
      switch (row.verificationStatus) {
        case VerificationStatus.VERIFIED:
          bucket.verified += count;
          break;
        case VerificationStatus.UNDER_REVIEW:
          bucket.underReview += count;
          break;
        case VerificationStatus.PENDING:
          bucket.pending += count;
          break;
        case VerificationStatus.REJECTED:
          bucket.rejected += count;
          break;
        case VerificationStatus.SUSPENDED:
          bucket.suspended += count;
          break;
      }
    }

    return {
      total: fleet.total + independent.total,
      registeredLast3Days,
      submittedLast3Days,
      verified: fleet.verified + independent.verified,
      underReview: fleet.underReview + independent.underReview,
      pending: fleet.pending + independent.pending,
      pendingWithDocs,
      rejected: fleet.rejected + independent.rejected,
      suspended: fleet.suspended + independent.suspended,
      fleetDrivers: fleet.total,
      independentDrivers: independent.total,
      fleet,
      independent,
    };
  }

  /**
   * List drivers with filtering and pagination for admin review.
   */
  async listDrivers(query: AdminDriverQueryDto) {
    const page = query.page || 1;
    const limit = query.limit || 50;
    const skip = (page - 1) * limit;

    const where: any = {};
    if (query.verificationStatus && (query.verificationStatus as any) !== 'ALL') {
      where.verificationStatus = query.verificationStatus;
    }
    if (query.availabilityStatus && (query.availabilityStatus as any) !== 'ALL') {
      where.availabilityStatus = query.availabilityStatus;
    }
    if (query.fleetId === 'INDEPENDENT') {
      where.fleetId = null;
    } else if (query.fleetId === 'FLEET') {
      where.fleetId = { not: null };
    } else if (query.fleetId && query.fleetId !== 'ALL') {
      where.fleetId = query.fleetId;
    }
    if (query.search && query.search.trim().length > 0) {
      const q = query.search.trim();
      where.OR = [
        { fullName: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q } },
        { vehiclePlate: { contains: q, mode: 'insensitive' } },
        { user: { email: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const orderBy =
      query.verificationStatus === VerificationStatus.UNDER_REVIEW
        ? [{ updatedAt: 'desc' as const }, { createdAt: 'desc' as const }]
        : { createdAt: 'desc' as const };

    const [items, total] = await Promise.all([
      this.db.driver.findMany({
        where,
        skip,
        take: limit,
        include: {
          user: true,
          fleet: { select: { id: true, name: true, code: true, status: true } },
        },
        orderBy,
      }),
      this.db.driver.count({ where }),
    ]);

    const driverIds = items.map((d: any) => d.id).filter(Boolean);
    const approvalByDriverId = new Map<string, any>();

    if (driverIds.length > 0) {
      const client = this.db as any;
      const [kycRows, auditRows] = await Promise.all([
        client.kycReviewHistory?.findMany
          ? client.kycReviewHistory
            .findMany({
              where: { driverId: { in: driverIds } },
              orderBy: { createdAt: 'desc' },
              take: driverIds.length * 3,
            })
            .catch(() => [])
          : Promise.resolve([]),
        this.db.auditLog?.findMany
          ? this.db.auditLog
            .findMany({
              where: {
                entityName: 'DRIVER',
                entityId: { in: driverIds },
                action: {
                  in: [
                    'ADMIN_DRIVER_VERIFIED',
                    'ADMIN_DRIVER_REJECTED',
                    'ADMIN_DRIVER_SUSPENDED',
                    'ADMIN_DRIVER_REACTIVATED',
                    'OPS_DRIVER_SUSPENDED',
                    'OPS_DRIVER_REACTIVATED',
                  ],
                },
              },
              include: {
                actor: { select: { id: true, fullName: true, phone: true, role: true } },
              },
              orderBy: { createdAt: 'desc' },
              take: driverIds.length * 3,
            })
            .catch(() => [])
          : Promise.resolve([]),
      ]);

      for (const row of kycRows || []) {
        if (!row?.driverId || approvalByDriverId.has(row.driverId)) continue;
        approvalByDriverId.set(row.driverId, {
          action: row.action,
          reviewedByName: row.reviewerName || 'AdhocX Administrator',
          reviewedByRole: 'ADMIN',
          reviewedAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
          reason: row.reason || undefined,
        });
      }

      for (const log of auditRows || []) {
        if (!log?.entityId || approvalByDriverId.has(log.entityId)) continue;
        const meta = log.payload && typeof log.payload === 'object' ? (log.payload as Record<string, any>) : {};
        approvalByDriverId.set(log.entityId, {
          action: log.action,
          reviewedByName:
            log.actor?.fullName ||
            log.actor?.phone ||
            (log.actorRole ? `AdhocX ${log.actorRole}` : 'AdhocX Administrator'),
          reviewedByRole: log.actor?.role || log.actorRole || 'ADMIN',
          reviewedAt: log.createdAt instanceof Date ? log.createdAt.toISOString() : String(log.createdAt),
          reason: meta.reason || meta.complianceOverride?.reason || undefined,
        });
      }
    }

    const mappedItems = await Promise.all(items.map(async (d: any) => {
      const kyc = d.kycDocuments && typeof d.kycDocuments === 'object' ? { ...d.kycDocuments } : {};
      const docs = await this.signDriverDocuments(d, kyc);
      const bankSummary = this.extractDriverBankSummary(kyc, d.fullName || d.user?.fullName);
      return {
        ...d,
        phone: d.phone || d.user?.phone || '',
        email: d.user?.email || kyc.email || undefined,
        accountStatus: d.user?.status || 'ACTIVE',
        disabledAt:
          d.user?.disabledAt instanceof Date
            ? d.user.disabledAt.toISOString()
            : d.user?.disabledAt || null,
        fullName: sanitizeRealName(d.fullName) || sanitizeRealName(d.user?.fullName) || d.phone || 'Driver Applicant',
        profilePhotoUrl: await this.documentUrl(d.profilePhotoUrl || kyc.profilePhotoUrl),
        ...docs,
        ...bankSummary,
        kycDocuments: kyc,
        joinedAt: d.createdAt instanceof Date ? d.createdAt.toISOString() : d.createdAt,
        latestApproval: approvalByDriverId.get(d.id) || null,
        rejectedItems:
          d.verificationStatus === VerificationStatus.REJECTED &&
            Array.isArray(kyc?.verificationRejection?.items)
            ? kyc.verificationRejection.items
            : undefined,
      };
    }));

    return {
      items: mappedItems,
      total,
      page,
      pageSize: limit,
      totalPages: Math.ceil(total / limit),
      hasNextPage: page * limit < total,
      hasPrevPage: page > 1,
    };
  }

  /**
   * Resolves relative paths (/uploads/...) to fully qualified, reachable URLs
   */
  public resolveAssetUrl(rawUrl?: string | null): string {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return '';
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('data:')) {
      return trimmed;
    }
    const clean = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    const base = (process.env.APP_URL || 'https://api.adhocx.com').replace(/\/+$/, '');
    return `${base}${clean}`;
  }

  private extractDriverBankSummary(kyc: Record<string, any>, fallbackName?: string | null) {
    const bankAccountNumber =
      typeof kyc.bankAccountNumber === 'string' && kyc.bankAccountNumber.trim()
        ? kyc.bankAccountNumber.trim()
        : undefined;
    const bankIfsc =
      typeof kyc.bankIfsc === 'string' && kyc.bankIfsc.trim()
        ? kyc.bankIfsc.trim().toUpperCase()
        : undefined;
    const bankAccountName =
      typeof kyc.bankAccountName === 'string' && kyc.bankAccountName.trim()
        ? kyc.bankAccountName.trim()
        : bankAccountNumber && fallbackName
          ? fallbackName
          : undefined;
    const bankName =
      typeof kyc.bankName === 'string' && kyc.bankName.trim()
        ? kyc.bankName.trim()
        : bankIfsc
          ? this.inferBankName(bankIfsc)
          : undefined;
    const upiId =
      typeof kyc.upiId === 'string' && kyc.upiId.trim()
        ? kyc.upiId.trim()
        : undefined;
    const rawStatus =
      typeof kyc.bankVerificationStatus === 'string'
        ? kyc.bankVerificationStatus.toUpperCase()
        : '';
    const bankVerificationStatus: 'NOT_SUBMITTED' | 'PENDING' | 'VERIFIED' | 'REJECTED' =
      rawStatus === 'VERIFIED' || rawStatus === 'REJECTED' || rawStatus === 'PENDING'
        ? (rawStatus as 'VERIFIED' | 'REJECTED' | 'PENDING')
        : kyc.bankVerified === true
          ? 'VERIFIED'
          : bankAccountNumber && bankIfsc
            ? 'PENDING'
            : 'NOT_SUBMITTED';

    return {
      bankAccountName,
      bankAccountNumber,
      bankIfsc,
      bankName,
      upiId,
      bankVerificationStatus,
      bankVerificationReason:
        typeof kyc.bankVerificationReason === 'string' && kyc.bankVerificationReason.trim()
          ? kyc.bankVerificationReason.trim()
          : undefined,
      bankVerificationSubmittedAt:
        typeof kyc.bankVerificationSubmittedAt === 'string'
          ? kyc.bankVerificationSubmittedAt
          : undefined,
      bankVerificationUpdatedAt:
        typeof kyc.bankVerificationUpdatedAt === 'string'
          ? kyc.bankVerificationUpdatedAt
          : undefined,
    };
  }

  /**
   * Mask sensitive PII (Aadhaar, PAN, Bank account numbers) per UIDAI & RBI guidelines
   */
  private maskSensitivePii(data: any): any {
    if (!data) return data;
    if (typeof data !== 'object') return data;

    if (Array.isArray(data)) {
      return data.map((item) => this.maskSensitivePii(item));
    }

    const copy = { ...data };
    for (const [key, value] of Object.entries(copy)) {
      if (typeof value === 'string') {
        const lowerKey = key.toLowerCase();
        // NEVER mask URLs or file paths!
        if (lowerKey.includes('url') || value.startsWith('http://') || value.startsWith('https://') || value.startsWith('/')) {
          continue;
        }
        if (lowerKey.includes('aadhar') || lowerKey.includes('aadhaar')) {
          // Mask Aadhaar to XXXX-XXXX-1234
          copy[key] = value.replace(/\d(?=\d{4})/g, 'X');
        } else if (
          lowerKey === 'bankaccountnumber' ||
          lowerKey === 'accountnumber' ||
          lowerKey === 'accnum' ||
          lowerKey.endsWith('accountnumber')
        ) {
          // Mask Bank account number to XXXXXXXX1234 (never mask IFSC, bankName, timestamps, or status)
          copy[key] = value.replace(/\d(?=\d{4})/g, 'X');
        } else if ((lowerKey === 'pannumber' || lowerKey === 'pan') && value.length >= 10) {
          // Mask PAN to XXXXX1234X
          copy[key] = 'XXXXX' + value.substring(5, 9) + value.slice(-1);
        }
      } else if (typeof value === 'object' && value !== null) {
        copy[key] = this.maskSensitivePii(value);
      }
    }
    return copy;
  }

  /**
   * Get complete driver details including vehicles for verification review.
   * Redacts sensitive PII (Aadhaar/Bank) for non-superadmin/finance support staff.
   */
  async getDriverDetails(
    id: string,
    actorRole?: string,
    query?: AdminDriverDateRangeQueryDto,
  ) {
    const range = parseDriverDateRange(query?.startDate, query?.endDate);
    const driver = await this.db.driver.findUnique({
      where: { id },
      include: {
        user: true,
        fleet: { select: { id: true, name: true, code: true, city: true } },
        vehicles: true,
        trips: {
          take: 100,
          orderBy: { createdAt: 'desc' },
          include: {
            requirement: {
              include: {
                vendor: true,
              },
            },
            vendor: true,
            events: {
              take: 50,
              orderBy: { createdAt: 'asc' },
            },
          },
        },
        corporateRoutes: {
          take: 50,
          orderBy: { createdAt: 'desc' },
          include: {
            stops: {
              orderBy: { stopSequence: 'asc' },
            },
            tenant: true,
            office: true,
          },
        },
      },
    });

    if (!driver) {
      throw new NotFoundException('Driver not found');
    }

    const isFinanceOrSuperAdmin =
      actorRole === 'ADMIN' ||
      actorRole === 'FINANCE_ADMIN' ||
      actorRole === 'SUPER_ADMIN';
    const processedKyc = isFinanceOrSuperAdmin ? driver.kycDocuments : this.maskSensitivePii(driver.kycDocuments);
    const kyc = processedKyc && typeof processedKyc === 'object' ? { ...processedKyc } : {};
    const bankSummary = this.extractDriverBankSummary(kyc, driver.fullName || driver.user?.fullName);
    const docs = await this.signDriverDocuments(driver, kyc);

    const client = this.db as any;
    const [
      kycAuditLogs,
      kycReviewRows,
      { kpiSummary, clientsSummary },
      { reviews, safetySummary },
    ] = await Promise.all([
      this.db.auditLog?.findMany
        ? this.db.auditLog
          .findMany({
            where: {
              entityName: 'DRIVER',
              entityId: id,
            },
            include: {
              actor: { select: { id: true, fullName: true, phone: true, role: true } },
            },
            orderBy: { createdAt: 'desc' },
            take: 30,
          })
          .catch(() => [])
        : Promise.resolve([]),
      client.kycReviewHistory?.findMany
        ? client.kycReviewHistory
          .findMany({
            where: { driverId: id },
            orderBy: { createdAt: 'desc' },
            take: 30,
          })
          .catch(() => [])
        : Promise.resolve([]),
      buildDriverKpiAndClients(this.db, id, range),
      buildDriverReviews(this.db, id),
    ]);

    const mappedAuditHistory = (kycAuditLogs || []).map((log: any) => {
      const meta = log.payload && typeof log.payload === 'object' ? (log.payload as Record<string, any>) : {};
      return {
        id: log.id,
        action: log.action,
        previousStatus: meta.previousStatus || undefined,
        nextStatus: meta.nextStatus || meta.status || undefined,
        reason: meta.reason || meta.complianceOverride?.reason || undefined,
        notes: meta.notes || undefined,
        documentType: meta.documentType || undefined,
        reviewedById: log.actorId || undefined,
        reviewedByName:
          log.actor?.fullName ||
          log.actor?.phone ||
          (log.actorRole ? `AdhocX ${log.actorRole}` : 'AdhocX Administrator'),
        reviewedByRole: log.actor?.role || log.actorRole || 'ADMIN',
        reviewedAt: log.createdAt instanceof Date ? log.createdAt.toISOString() : String(log.createdAt),
      };
    });

    const mappedKycRows = (kycReviewRows || []).map((row: any) => ({
      id: `kyc-${row.id}`,
      action: row.action,
      previousStatus: row.previousStatus || undefined,
      nextStatus: row.newStatus || row.nextStatus || undefined,
      reason: row.reason || undefined,
      notes: row.metadata?.notes || undefined,
      documentType: row.documentType || undefined,
      reviewedById: row.reviewerUserId || undefined,
      reviewedByName: row.reviewerName || 'AdhocX Administrator',
      reviewedByRole: 'ADMIN',
      reviewedAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    }));

    const seenKeys = new Set<string>();
    const reviewHistory = [...mappedKycRows, ...mappedAuditHistory]
      .sort((a, b) => new Date(b.reviewedAt).getTime() - new Date(a.reviewedAt).getTime())
      .filter((item) => {
        const bucket = item.reviewedAt.slice(0, 16);
        const key = `${item.action}:${bucket}:${item.documentType || ''}`;
        if (seenKeys.has(key)) return false;
        seenKeys.add(key);
        return true;
      });

    const latestApproval =
      reviewHistory.find((entry: any) =>
        ['ADMIN_DRIVER_VERIFIED', 'ADMIN_DRIVER_REJECTED', 'ADMIN_DRIVER_SUSPENDED', 'ADMIN_DRIVER_REACTIVATED', 'OPS_DRIVER_SUSPENDED', 'OPS_DRIVER_REACTIVATED'].includes(
          entry.action,
        ),
      ) || null;

    const signedVehicles = await Promise.all(
      (driver.vehicles || []).map(async (veh: any) => {
        const signedVeh = await signJsonDocuments(
          veh.id,
          veh.kycDocuments,
          VEHICLE_DOC_SLOTS,
          veh.verificationStatus === VerificationStatus.VERIFIED,
          veh.updatedAt || veh.createdAt || new Date(),
          (raw) => this.documentUrl(raw),
        );
        return {
          ...veh,
          kycDocuments: signedVeh.kycDocuments,
          documents: signedVeh.documents,
        };
      }),
    );

    const signedDriverDocsList = this.buildSignedDriverDocumentsArray(driver, kyc, docs);

    return {
      ...driver,
      vehicles: signedVehicles,
      ...docs,
      ...bankSummary,
      documents: signedDriverDocsList,
      kycDocuments: { ...kyc, documents: signedDriverDocsList },
      profilePhotoUrl: await this.documentUrl((driver.kycDocuments as any)?.profilePhotoUrl),
      phone: driver.phone || driver.user?.phone || '',
      email: driver.user?.email || (driver.kycDocuments as any)?.email || undefined,
      accountStatus: driver.user?.status || 'ACTIVE',
      disabledAt:
        driver.user?.disabledAt instanceof Date
          ? driver.user.disabledAt.toISOString()
          : driver.user?.disabledAt || null,
      fullName: sanitizeRealName(driver.fullName) || sanitizeRealName(driver.user?.fullName) || driver.phone || 'Driver Applicant',
      rejectedItems:
        driver.verificationStatus === VerificationStatus.REJECTED &&
          Array.isArray((driver.kycDocuments as any)?.verificationRejection?.items)
          ? (driver.kycDocuments as any).verificationRejection.items
          : undefined,
      reviewHistory,
      latestApproval,
      joinedAt:
        driver.createdAt instanceof Date
          ? driver.createdAt.toISOString()
          : String(driver.createdAt),
      kpiSummary,
      clientsSummary,
      reviews,
      safetySummary,
    };
  }

  async getDriverAnalytics(id: string, query: AdminDriverAnalyticsQueryDto) {
    const driver = await this.db.driver.findUnique({ where: { id }, select: { id: true } });
    if (!driver) {
      throw new NotFoundException('Driver not found');
    }
    const granularity =
      query?.granularity === 'day' || query?.granularity === 'year'
        ? query.granularity
        : 'month';
    const range = parseDriverDateRange(query?.startDate, query?.endDate);
    return buildDriverAnalytics(this.db, id, granularity, range);
  }

  async getDriverAvailabilityLogs(id: string, query: AdminDriverDateRangeQueryDto) {
    const driver = await this.db.driver.findUnique({ where: { id }, select: { id: true } });
    if (!driver) {
      throw new NotFoundException('Driver not found');
    }
    const range = parseDriverDateRange(query?.startDate, query?.endDate);
    return buildDriverAvailabilityLogs(this.db, id, range);
  }

  async getDriverUnifiedTrips(id: string, query: AdminDriverTripsQueryDto) {
    const driver = await this.db.driver.findUnique({ where: { id }, select: { id: true } });
    if (!driver) {
      throw new NotFoundException('Driver not found');
    }
    const range = parseDriverDateRange(query?.startDate, query?.endDate);
    return buildDriverUnifiedTrips(this.db, id, {
      range,
      status: query?.status,
      page: query?.page,
      limit: query?.limit,
    });
  }

  async getTripRouteGeometry(tripId: string) {
    const trip = await this.db.trip.findUnique({
      where: { id: tripId },
      select: {
        id: true,
        status: true,
        pickupAddress: true,
        dropAddress: true,
        pickupLat: true,
        pickupLng: true,
        dropLat: true,
        dropLng: true,
        actualDistanceM: true,
        selectedRouteDistanceM: true,
        actualDurationSeconds: true,
        startedAt: true,
      },
    });
    if (!trip) {
      throw new NotFoundException('Trip not found');
    }

    const cacheKey = `admin:trip:geom:${tripId}`;
    if (this.redis?.get) {
      const rawCached = await this.redis.get(cacheKey).catch(() => null);
      if (rawCached) {
        try {
          return JSON.parse(rawCached);
        } catch {
          // ignore malformed cache entry
        }
      }
    }

    const client = this.db as any;
    const positions = client.tripPosition?.findMany
      ? await client.tripPosition
        .findMany({
          where: { tripId },
          orderBy: { recordedAt: 'asc' },
          select: {
            latitude: true,
            longitude: true,
            speedKph: true,
            recordedAt: true,
          },
          take: 1000,
        })
        .catch(() => [])
      : [];

    const pickupLat = trip.pickupLat !== null && trip.pickupLat !== undefined ? Number(trip.pickupLat) : null;
    const pickupLng = trip.pickupLng !== null && trip.pickupLng !== undefined ? Number(trip.pickupLng) : null;
    const dropLat = trip.dropLat !== null && trip.dropLat !== undefined ? Number(trip.dropLat) : null;
    const dropLng = trip.dropLng !== null && trip.dropLng !== undefined ? Number(trip.dropLng) : null;

    const pickup =
      pickupLat !== null && pickupLng !== null
        ? { lat: pickupLat, lng: pickupLng, address: trip.pickupAddress }
        : null;
    const drop =
      dropLat !== null && dropLng !== null
        ? { lat: dropLat, lng: dropLng, address: trip.dropAddress }
        : null;

    let encodedPolyline: string | null = null;
    let decodedPath: Array<[number, number]> = [];
    let isRealRoad = false;
    let distanceMeters = Number(trip.actualDistanceM ?? trip.selectedRouteDistanceM ?? 0);
    let durationSeconds = Number(trip.actualDurationSeconds ?? 0);

    if (pickup && drop && this.routesAdapter) {
      try {
        const computed = await this.routesAdapter.computeRoute(
          { lat: pickup.lat, lng: pickup.lng },
          [],
          { lat: drop.lat, lng: drop.lng },
          trip.startedAt || new Date(),
        );
        encodedPolyline = computed.encodedPolyline || null;
        decodedPath = computed.decodedPath || [];
        isRealRoad = computed.isRealRoad;
        if (!distanceMeters) distanceMeters = computed.distanceMeters;
        if (!durationSeconds) durationSeconds = computed.durationSeconds;
      } catch {
        decodedPath = [
          [pickup.lat, pickup.lng],
          [drop.lat, drop.lng],
        ];
      }
    } else if (pickup && drop) {
      decodedPath = [
        [pickup.lat, pickup.lng],
        [drop.lat, drop.lng],
      ];
    }

    const payload = {
      tripId: trip.id,
      pickup,
      drop,
      encodedPolyline,
      decodedPath,
      recordedPath: (positions || []).map((p: any) => ({
        lat: Number(p.latitude),
        lng: Number(p.longitude),
        speedKph: p.speedKph !== null && p.speedKph !== undefined ? Number(p.speedKph) : null,
        recordedAt: new Date(p.recordedAt).toISOString(),
      })),
      isRealRoad,
      distanceMeters,
      durationSeconds,
    };

    if (this.redis?.set) {
      const ttl = trip.status === 'COMPLETED' ? 86400 : 120;
      await this.redis.set(cacheKey, JSON.stringify(payload), ttl).catch(() => undefined);
    }

    return payload;
  }

  async updateDriverAvailability(
    id: string,
    adminId: string,
    availabilityStatus: 'AVAILABLE' | 'OFFLINE',
  ) {
    if (availabilityStatus !== 'AVAILABLE' && availabilityStatus !== 'OFFLINE') {
      throw new BadRequestException('availabilityStatus must be AVAILABLE or OFFLINE');
    }

    const driver = await this.db.driver.findUnique({
      where: { id },
      select: { id: true, availabilityStatus: true },
    });
    if (!driver) {
      throw new NotFoundException('Driver not found');
    }

    const previousStatus = driver.availabilityStatus;
    const updated = await this.db.driver.update({
      where: { id },
      data: { availabilityStatus },
      select: { id: true, availabilityStatus: true },
    });

    await recordDriverAvailabilityChange(this.db, this.logger, {
      driverId: id,
      previousStatus,
      newStatus: availabilityStatus,
      source: 'ADMIN_PORTAL',
    });

    await this.audit.log({
      userId: adminId,
      actorRole: UserRole.ADMIN,
      action: 'ADMIN_DRIVER_AVAILABILITY_UPDATED',
      entityType: 'DRIVER',
      entityId: id,
      metadata: { previousStatus, newStatus: availabilityStatus },
    });

    return updated;
  }

  /**
   * Verify driver KYC.
   * State Transition: UNDER_REVIEW -> VERIFIED per docs/12_STATE_MACHINES.md.
   */
  async verifyDriver(id: string, adminId: string, dto: VerifyDriverKycDto) {
    const driver = await this.db.driver.findUnique({ where: { id } });
    if (!driver) {
      throw new NotFoundException('Driver not found');
    }

    validateVerificationTransition(
      driver.verificationStatus as VerificationStatus,
      VerificationStatus.VERIFIED,
    );

    // Record any Digio compliance blockers in the audit log, while allowing
    // admins to approve the driver directly even when compliance issues exist.
    let blockers: Array<{ severity: string; code: string; message: string }> = [];
    if (this.digio) {
      try {
        blockers = (await this.digio.getDriverComplianceAlerts(id)).filter(
          (a) => a.severity === 'BLOCKER',
        );
      } catch (err: any) {
        this.logger.warn(
          `Compliance alert lookup skipped during admin approval for driver ${id}: ${err?.message || err}`,
        );
      }
    }
    const overrideReason =
      dto.overrideReason?.trim() ||
      dto.notes?.trim() ||
      (blockers.length ? 'Approved by admin override' : '');

    const existingKyc =
      driver.kycDocuments && typeof driver.kycDocuments === 'object' && !Array.isArray(driver.kycDocuments)
        ? { ...(driver.kycDocuments as Record<string, any>) }
        : undefined;
    if (existingKyc && 'verificationRejection' in existingKyc) {
      delete existingKyc.verificationRejection;
    }
    if (
      existingKyc &&
      Array.isArray(dto.verifiedChecklist) &&
      dto.verifiedChecklist.includes('BANK_DETAILS') &&
      existingKyc.bankAccountNumber &&
      existingKyc.bankIfsc &&
      existingKyc.bankVerificationStatus !== 'VERIFIED'
    ) {
      existingKyc.bankVerificationStatus = 'VERIFIED';
      existingKyc.bankVerificationReason = null;
      existingKyc.bankVerificationUpdatedAt = new Date().toISOString();
      existingKyc.bankVerified = true;
      existingKyc.bankVerifiedByAdminId = adminId;
    }

    const wasDocumentUpdate =
      (driver as any).verificationType === 'DOCUMENT_UPDATE_VERIFICATION';
    const updated = await this.db.driver.update({
      where: { id },
      data: {
        verificationStatus: VerificationStatus.VERIFIED,
        verificationType: 'ONBOARDING_VERIFICATION' as any,
        pendingDocumentChanges: null,
        rejectionReason: null,
        ...(existingKyc ? { kycDocuments: existingKyc } : {}),
      } as any,
    });

    let digioChecksSummary: Record<string, any> | undefined;
    try {
      if ((this.db as any).digioVerification?.findMany) {
        const digioRows = await (this.db as any).digioVerification.findMany({
          where: { OR: [{ driverId: id }, { userId: driver.userId }] },
          orderBy: { createdAt: 'desc' },
          take: 25,
        });
        const map: Record<string, any> = {};
        for (const row of digioRows) {
          if (!map[row.verificationType]) {
            map[row.verificationType] = {
              verified: row.verified,
              complianceOk: row.complianceOk,
              status: row.status,
              matchScore: row.matchScore,
            };
          }
        }
        digioChecksSummary = map;
      }
    } catch (_) { }

    await this.audit.log({
      userId: adminId,
      action: 'ADMIN_DRIVER_VERIFIED',
      entityType: 'DRIVER',
      entityId: id,
      metadata: {
        previousStatus: driver.verificationStatus,
        nextStatus: VerificationStatus.VERIFIED,
        verificationType: wasDocumentUpdate ? 'DOCUMENT_UPDATE_VERIFICATION' : 'ONBOARDING_VERIFICATION',
        notes: dto.notes,
        ...(Array.isArray(dto.verifiedChecklist) && dto.verifiedChecklist.length > 0
          ? { verifiedChecklist: dto.verifiedChecklist }
          : {}),
        ...(digioChecksSummary ? { digioChecksSummary } : {}),
        ...(blockers.length ? { complianceOverride: { reason: overrideReason, blockers } } : {}),
      },
    });
    await this.recordKycHistory({
      driverId: id,
      reviewerUserId: adminId,
      action: 'APPROVED',
      previousStatus: driver.verificationStatus as VerificationStatus,
      newStatus: VerificationStatus.VERIFIED,
      reason: overrideReason || dto.notes || undefined,
      ...(Array.isArray(dto.verifiedChecklist) && dto.verifiedChecklist.length > 0
        ? { metadata: { verifiedChecklist: dto.verifiedChecklist } }
        : {}),
    });

    if (this.notifications) {
      this.notifications
        .sendKycStatusNotification({
          userId: driver.userId,
          phone: driver.phone || undefined,
          fullName: driver.fullName,
          status: 'VERIFIED',
        })
        .catch((err) => this.logger.warn(`Driver KYC approval notification notice: ${err.message}`));
    }

    // Unlock driver referral if this driver was referred by another driver partner
    try {
      const referral = await (this.db as any).driverReferral?.findUnique({
        where: { refereeDriverId: id },
      });
      if (referral && (referral.status as string) === 'PENDING_VERIFICATION') {
        await (this.db as any).driverReferral?.update({
          where: { id: referral.id },
          data: {
            status: 'UNLOCKED_READY_TO_CLAIM' as any,
            refereeVerifiedAt: new Date(),
          },
        });
        this.logger.log(`Unlocked referral ${referral.id} for referee driver ${id}`);
      }
    } catch (refErr: any) {
      this.logger.warn(`Failed to update referral status on driver verification: ${refErr?.message || refErr}`);
    }

    await this.notifyFleetDriverVerificationChanged(driver, VerificationStatus.VERIFIED);

    this.logger.log(`Driver ${id} verified by admin ${adminId}`);
    return updated;
  }

  private async recordKycHistory(params: {
    driverId: string;
    reviewerUserId?: string;
    action: string;
    previousStatus?: VerificationStatus;
    newStatus?: VerificationStatus;
    documentType?: string;
    reason?: string;
    metadata?: Record<string, any>;
  }): Promise<void> {
    await runSafeTelemetry(this.logger, `KycReviewHistory(${params.driverId})`, async () => {
      const client = this.db as any;
      if (!client.kycReviewHistory) return;
      const reviewer = params.reviewerUserId
        ? await this.db.user
          .findUnique({ where: { id: params.reviewerUserId }, select: { fullName: true } })
          .catch(() => null)
        : null;
      await client.kycReviewHistory.create({
        data: {
          driverId: params.driverId,
          ...(params.reviewerUserId ? { reviewerUserId: params.reviewerUserId } : {}),
          reviewerName: reviewer?.fullName || 'AdhocX Admin',
          action: params.action,
          ...(params.previousStatus ? { previousStatus: params.previousStatus } : {}),
          ...(params.newStatus ? { newStatus: params.newStatus } : {}),
          ...(params.documentType ? { documentType: params.documentType } : {}),
          ...(params.reason ? { reason: params.reason } : {}),
          ...(params.metadata ? { metadata: params.metadata } : {}),
        },
      });
    });
  }

  private async notifyFleetDriverVerificationChanged(
    driver: { id: string; fullName?: string | null; fleetId?: string | null },
    nextStatus: VerificationStatus,
    reason?: string,
  ): Promise<void> {
    if (!driver?.fleetId || !(this.db as any).fleetNotification?.create) return;
    await (this.db as any).fleetNotification
      .create({
        data: {
          fleetId: driver.fleetId,
          eventType: 'DRIVER_VERIFICATION_CHANGED',
          title: 'Driver Verification Updated',
          message: `${driver.fullName || 'Fleet driver'} status changed to ${nextStatus}${reason ? `: ${reason}` : '.'}`,
          entityType: 'DRIVER',
          entityId: driver.id,
          actionUrl: '/drivers',
        },
      })
      .catch(() => null);
  }

  /**
   * Reject driver KYC.
   * State Transition: UNDER_REVIEW -> REJECTED per docs/12_STATE_MACHINES.md.
   */
  async rejectDriver(id: string, adminId: string, dto: RejectDriverKycDto) {
    const driver = await this.db.driver.findUnique({ where: { id } });
    if (!driver) {
      throw new NotFoundException('Driver not found');
    }

    validateVerificationTransition(
      driver.verificationStatus as VerificationStatus,
      VerificationStatus.REJECTED,
    );

    const existingKyc =
      driver.kycDocuments && typeof driver.kycDocuments === 'object' && !Array.isArray(driver.kycDocuments)
        ? { ...(driver.kycDocuments as Record<string, any>) }
        : {};
    const rejectedItems = Array.isArray(dto.rejectedItems)
      ? dto.rejectedItems.map((it) => ({
        key: it.key,
        label: it.label,
        category: it.category,
        ...(it.note ? { note: it.note } : {}),
      }))
      : [];
    const rejectedBankItem = rejectedItems.find((it) => it.key === 'BANK_DETAILS');
    const updatedKyc: Record<string, any> = {
      ...existingKyc,
      ...(rejectedBankItem
        ? {
            bankVerificationStatus: 'REJECTED',
            bankVerificationReason: rejectedBankItem.note || dto.reason,
            bankVerificationUpdatedAt: new Date().toISOString(),
            bankVerified: false,
          }
        : {}),
      verificationRejection: {
        reason: dto.reason,
        items: rejectedItems,
        rejectedAt: new Date().toISOString(),
        rejectedBy: adminId,
      },
    };

    const updated = await this.db.driver.update({
      where: { id },
      data: {
        verificationStatus: VerificationStatus.REJECTED,
        rejectionReason: dto.reason,
        kycDocuments: updatedKyc,
      },
    });

    await this.audit.log({
      userId: adminId,
      action: 'ADMIN_DRIVER_REJECTED',
      entityType: 'DRIVER',
      entityId: id,
      metadata: {
        previousStatus: driver.verificationStatus,
        nextStatus: VerificationStatus.REJECTED,
        reason: dto.reason,
        ...(rejectedItems.length > 0 ? { rejectedItems } : {}),
      },
    });
    await this.recordKycHistory({
      driverId: id,
      reviewerUserId: adminId,
      action: 'REJECTED',
      previousStatus: driver.verificationStatus as VerificationStatus,
      newStatus: VerificationStatus.REJECTED,
      reason: dto.reason,
      ...(rejectedItems.length > 0 ? { metadata: { rejectedItems } } : {}),
    });

    if (this.notifications) {
      this.notifications
        .sendKycStatusNotification({
          userId: driver.userId,
          phone: driver.phone || undefined,
          fullName: driver.fullName,
          status: 'REJECTED',
          reason: dto.reason,
        })
        .catch((err) => this.logger.warn(`Driver KYC rejection notification notice: ${err.message}`));
    }

    // Keep KYC-rejected drivers signed in so they can view the rejection reason and re-apply.
    // Session revocation is reserved for account suspensions.

    await this.notifyFleetDriverVerificationChanged(driver, VerificationStatus.REJECTED, dto.reason);

    this.logger.log(`Driver ${id} rejected by admin ${adminId}: ${dto.reason}`);
    return updated;
  }

  /**
   * Approve or reject a driver's submitted bank account details directly from the Verification Center
   * without requiring a pending settlement record.
   */
  async reviewDriverBank(id: string, adminId: string, dto: ReviewDriverBankDto) {
    const driver = await this.db.driver.findUnique({ where: { id } });
    if (!driver) {
      throw new NotFoundException('Driver not found');
    }

    const currentKyc =
      driver.kycDocuments && typeof driver.kycDocuments === 'object' && !Array.isArray(driver.kycDocuments)
        ? { ...(driver.kycDocuments as Record<string, any>) }
        : {};

    const accountNumber =
      typeof currentKyc.bankAccountNumber === 'string' ? currentKyc.bankAccountNumber.trim() : '';
    const ifsc =
      typeof currentKyc.bankIfsc === 'string' ? currentKyc.bankIfsc.trim().toUpperCase() : '';

    if (!accountNumber || !ifsc) {
      throw new BadRequestException(
        'This driver has not submitted bank account number and IFSC details yet.',
      );
    }

    if (dto.status === 'REJECTED' && !dto.reason?.trim()) {
      throw new BadRequestException('A rejection reason is required when rejecting bank details.');
    }

    const nowIso = new Date().toISOString();
    const verificationReason = dto.status === 'REJECTED' ? dto.reason!.trim() : null;
    const verificationNotes = dto.notes?.trim() || null;

    const updatedKyc: Record<string, any> = {
      ...currentKyc,
      bankVerificationStatus: dto.status,
      bankVerificationReason: verificationReason,
      bankVerificationUpdatedAt: nowIso,
      bankVerified: dto.status === 'VERIFIED',
      bankVerifiedByAdminId: adminId,
      ...(verificationNotes ? { bankVerificationNotes: verificationNotes } : {}),
    };

    await this.db.driver.update({
      where: { id },
      data: {
        kycDocuments: updatedKyc,
      },
    });

    await this.audit.log({
      userId: adminId,
      action: dto.status === 'VERIFIED' ? 'ADMIN_DRIVER_BANK_VERIFIED' : 'ADMIN_DRIVER_BANK_REJECTED',
      entityType: 'DRIVER',
      entityId: id,
      metadata: {
        bankVerificationStatus: dto.status,
        bankIfsc: ifsc,
        maskedAccountNumber: `••••${accountNumber.slice(-4)}`,
        reason: verificationReason,
        notes: verificationNotes,
      },
    });

    await this.recordKycHistory({
      driverId: id,
      reviewerUserId: adminId,
      action: dto.status === 'VERIFIED' ? 'BANK_VERIFIED' : 'BANK_REJECTED',
      documentType: 'BANK_ACCOUNT',
      reason: verificationReason || verificationNotes || undefined,
      metadata: {
        bankIfsc: ifsc,
        maskedAccountNumber: `••••${accountNumber.slice(-4)}`,
        ...(verificationNotes ? { notes: verificationNotes } : {}),
      },
    });

    if (this.notifications && driver.userId) {
      this.notifications
        .sendPushToUser(driver.userId, {
          title: dto.status === 'VERIFIED' ? 'Bank account verified' : 'Bank details need an update',
          body:
            dto.status === 'VERIFIED'
              ? 'Your bank account has been verified. You can receive payouts.'
              : `Your bank details were not approved. ${verificationReason}`,
          type: NotificationType.SYSTEM,
          data: {
            driverId: id,
            bankVerificationStatus: dto.status,
            reason: verificationReason,
          },
          saveInApp: true,
        })
        .catch((err) =>
          this.logger.warn(`Driver bank review notification failed for driver ${id}: ${err.message}`),
        );
    }

    const summary = this.extractDriverBankSummary(updatedKyc, driver.fullName);
    return {
      driverId: id,
      ...summary,
    };
  }

  /**
   * Suspend verified driver.
   * State Transition: VERIFIED -> SUSPENDED per docs/12_STATE_MACHINES.md.
   */
  async suspendDriver(
    id: string,
    adminId: string,
    dto: SuspendDriverDto,
    actorRole: 'ADMIN' | 'OPS' = 'ADMIN',
    requireDistributedSessionSync = false,
  ) {
    const driver = await this.db.driver.findUnique({ where: { id } });
    if (!driver) {
      throw new NotFoundException('Driver not found');
    }

    if (requireDistributedSessionSync && driver.verificationStatus === VerificationStatus.SUSPENDED) {
      const sessionSyncFailure = await this.synchronizeDriverSessions(id, driver.userId, true, true);
      if (sessionSyncFailure) throw sessionSyncFailure;
      return driver;
    }

    validateVerificationTransition(
      driver.verificationStatus as VerificationStatus,
      VerificationStatus.SUSPENDED,
    );

    const updated = await this.db.driver.update({
      where: { id },
      data: {
        verificationStatus: VerificationStatus.SUSPENDED,
      },
    });

    const sessionSyncFailure = await this.synchronizeDriverSessions(
      id,
      driver.userId,
      true,
      requireDistributedSessionSync,
    );

    await this.audit.log({
      userId: adminId,
      action: `${actorRole}_DRIVER_SUSPENDED`,
      entityType: 'DRIVER',
      entityId: id,
      metadata: {
        previousStatus: driver.verificationStatus,
        nextStatus: VerificationStatus.SUSPENDED,
        reason: dto.reason,
      },
    });
    await this.recordKycHistory({
      driverId: id,
      reviewerUserId: adminId,
      action: `${actorRole}_DRIVER_SUSPENDED`,
      previousStatus: driver.verificationStatus as VerificationStatus,
      newStatus: VerificationStatus.SUSPENDED,
      reason: dto.reason,
    });

    await this.notifyFleetDriverVerificationChanged(driver, VerificationStatus.SUSPENDED, dto.reason);

    this.logger.log(`Driver ${id} suspended by ${actorRole.toLowerCase()} ${adminId}: ${dto.reason}`);
    if (sessionSyncFailure) throw sessionSyncFailure;
    return updated;
  }

  /**
   * Reactivate suspended driver.
   * State Transition: SUSPENDED -> VERIFIED per docs/12_STATE_MACHINES.md.
   */
  async reactivateDriver(
    id: string,
    adminId: string,
    dto: ReactivateDriverDto,
    actorRole: 'ADMIN' | 'OPS' = 'ADMIN',
    requireDistributedSessionSync = false,
  ) {
    const driver = await this.db.driver.findUnique({ where: { id } });
    if (!driver) {
      throw new NotFoundException('Driver not found');
    }

    if (requireDistributedSessionSync && driver.verificationStatus === VerificationStatus.VERIFIED) {
      const sessionSyncFailure = await this.synchronizeDriverSessions(id, driver.userId, false, true);
      if (sessionSyncFailure) throw sessionSyncFailure;
      return driver;
    }

    validateVerificationTransition(
      driver.verificationStatus as VerificationStatus,
      VerificationStatus.VERIFIED,
    );

    const updated = await this.db.driver.update({
      where: { id },
      data: {
        verificationStatus: VerificationStatus.VERIFIED,
      },
    });

    const sessionSyncFailure = await this.synchronizeDriverSessions(
      id,
      driver.userId,
      false,
      requireDistributedSessionSync,
    );

    await this.audit.log({
      userId: adminId,
      action: `${actorRole}_DRIVER_REACTIVATED`,
      entityType: 'DRIVER',
      entityId: id,
      metadata: {
        previousStatus: driver.verificationStatus,
        nextStatus: VerificationStatus.VERIFIED,
        notes: dto.notes,
      },
    });
    await this.recordKycHistory({
      driverId: id,
      reviewerUserId: adminId,
      action: `${actorRole}_DRIVER_REACTIVATED`,
      previousStatus: driver.verificationStatus as VerificationStatus,
      newStatus: VerificationStatus.VERIFIED,
      metadata: { notes: dto.notes },
    });

    await this.notifyFleetDriverVerificationChanged(driver, VerificationStatus.VERIFIED, dto.notes);

    this.logger.log(`Driver ${id} reactivated by ${actorRole.toLowerCase()} ${adminId}`);
    if (sessionSyncFailure) throw sessionSyncFailure;
    return updated;
  }

  private async synchronizeDriverSessions(
    driverId: string,
    userId: string | null | undefined,
    revoke: boolean,
    requireDistributedStore: boolean,
  ): Promise<ServiceUnavailableException | undefined> {
    if (!userId) return undefined;
    if (!this.redis) {
      if (!requireDistributedStore) return undefined;
      return new ServiceUnavailableException(
        `Driver ${driverId} status changed, but distributed session synchronization is unavailable. Retry the action later.`,
      );
    }
    try {
      if (revoke) {
        if (requireDistributedStore) await this.redis.revokeUserSessions(userId, true);
        else await this.redis.revokeUserSessions(userId);
      } else if (requireDistributedStore) {
        await this.redis.unrevokeUser(userId, true);
      } else {
        await this.redis.unrevokeUser(userId);
      }
      return undefined;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Failed to ${revoke ? 'revoke' : 'restore'} sessions for driver ${driverId}: ${message}`,
      );
      if (!requireDistributedStore) return undefined;
      return new ServiceUnavailableException(
        `Driver ${driverId} status changed, but distributed session ${revoke ? 'revocation' : 'restoration'} failed. Retry the action to reconcile sessions.`,
      );
    }
  }

  /**
   * Lift an anti-cherry-picking dispatch cooldown early and reset the decline streak.
   */
  async clearDriverCooldown(id: string, adminId: string) {
    const driver = await this.db.driver.findUnique({ where: { id } });
    if (!driver) {
      throw new NotFoundException('Driver not found');
    }

    const updated = await this.db.driver.update({
      where: { id },
      data: { cooldownUntil: null, consecutiveDeclines: 0 },
    });

    this.notifications?.emitEvent(`driver:${id}`, 'DRIVER_COOLDOWN_CLEARED', {
      message: 'Your cooldown has been lifted. You can receive new offers again.',
    });

    await this.audit.log({
      userId: adminId,
      action: 'ADMIN_DRIVER_COOLDOWN_CLEARED',
      entityType: 'DRIVER',
      entityId: id,
      metadata: {
        previousCooldownUntil: driver.cooldownUntil?.toISOString() ?? null,
        previousConsecutiveDeclines: driver.consecutiveDeclines,
      },
    });

    this.logger.log(`Driver ${id} cooldown cleared by admin ${adminId}`);
    return updated;
  }

  /**
   * Maps a normalized KYC documentType onto Driver's typed column + kycDocuments JSON.
   */
  private applyDriverDocumentSlot(
    docTypeRaw: string,
    storedUrl: string | null,
    kyc: Record<string, any>,
  ) {
    const docType = (docTypeRaw || '').toUpperCase().trim();
    const updatedKyc: Record<string, any> = { ...kyc };
    const updateData: Record<string, any> = {};

    const syncDocsArray = (canonicalType: string, aliases: string[] = []) => {
      const existing = Array.isArray(updatedKyc.documents) ? updatedKyc.documents : [];
      const matchSet = new Set([canonicalType, ...aliases]);
      const filtered = existing.filter(
        (item: any) => !matchSet.has(String(item?.documentType || item?.type || '').toUpperCase()),
      );
      if (storedUrl === null) {
        updatedKyc.documents = filtered;
      } else {
        const nextEntry = {
          id: `admin_${canonicalType.toLowerCase()}`,
          documentType: canonicalType,
          title: canonicalType.replace(/_/g, ' '),
          fileUrl: storedUrl,
          uploadedAt: new Date().toISOString(),
        };
        updatedKyc.documents = [...filtered, nextEntry];
      }
    };

    if (docType === 'PROFILE_PHOTO' || docType === 'SELFIE' || docType.includes('PROFILE')) {
      updatedKyc.profilePhotoUrl = storedUrl ?? undefined;
      syncDocsArray('PROFILE_PHOTO', ['SELFIE']);
    } else if (docType === 'DL_BACK' || docType === 'DRIVING_LICENSE_BACK') {
      updateData.dlBackUrl = storedUrl;
      updatedKyc.dlBackUrl = storedUrl ?? undefined;
      syncDocsArray('DRIVING_LICENSE_BACK', ['DL_BACK']);
    } else if (docType === 'DRIVING_LICENSE' || docType === 'DRIVING_LICENSE_FRONT' || docType === 'DL_FRONT' || docType.includes('DL')) {
      updateData.dlFrontUrl = storedUrl;
      updatedKyc.dlFrontUrl = storedUrl ?? undefined;
      syncDocsArray('DRIVING_LICENSE_FRONT', ['DRIVING_LICENSE', 'DL_FRONT']);
    } else if (docType === 'COMMERCIAL_PERMIT' || docType === 'PERMIT') {
      updatedKyc.commercialPermitUrl = storedUrl ?? undefined;
      syncDocsArray('COMMERCIAL_PERMIT', ['PERMIT']);
    } else if (docType === 'FITNESS_CERTIFICATE' || docType === 'FITNESS_CERT' || docType === 'FC') {
      updatedKyc.fitnessCertUrl = storedUrl ?? undefined;
      syncDocsArray('FITNESS_CERTIFICATE', ['FITNESS_CERT', 'FC']);
    } else if (docType === 'PUC') {
      updatedKyc.pucUrl = storedUrl ?? undefined;
      syncDocsArray('PUC');
    } else if (docType === 'CANCELLED_CHEQUE' || docType === 'BANK_PASSBOOK' || docType === 'BANK_PROOF') {
      updatedKyc.cancelledChequeUrl = storedUrl ?? undefined;
      syncDocsArray('CANCELLED_CHEQUE', ['BANK_PASSBOOK', 'BANK_PROOF']);
    } else if (docType === 'POLICE_VERIFICATION') {
      updatedKyc.policeVerificationUrl = storedUrl ?? undefined;
      syncDocsArray('POLICE_VERIFICATION');
    } else if (docType === 'RC_BACK' || docType.includes('PERMIT')) {
      updatedKyc.rcBackUrl = storedUrl ?? undefined;
      syncDocsArray('RC_BACK');
    } else if (docType === 'RC_BOOK' || docType === 'RC_FRONT' || docType.includes('RC')) {
      updateData.rcDocUrl = storedUrl;
      updatedKyc.rcDocUrl = storedUrl ?? undefined;
      updatedKyc.rcFrontUrl = storedUrl ?? undefined;
      syncDocsArray('RC_BOOK', ['RC_FRONT', 'RC']);
    } else if (docType === 'INSURANCE' || docType.includes('INSUR')) {
      updateData.insuranceDocUrl = storedUrl;
      updatedKyc.insuranceDocUrl = storedUrl ?? undefined;
      syncDocsArray('INSURANCE');
    } else if (docType === 'VEHICLE_PHOTO' || docType.includes('VEHICLE')) {
      updateData.vehiclePhotoUrl = storedUrl;
      updatedKyc.vehiclePhotoUrl = storedUrl ?? undefined;
      syncDocsArray('VEHICLE_PHOTO');
    } else if (docType === 'AADHAR_BACK' || docType === 'AADHAAR_BACK') {
      updateData.aadharBackUrl = storedUrl;
      updatedKyc.aadharBackUrl = storedUrl ?? undefined;
      syncDocsArray('AADHAR_BACK', ['AADHAAR_BACK']);
    } else if (docType === 'AADHAR_FRONT' || docType === 'AADHAAR_FRONT' || docType === 'AADHAR' || docType === 'AADHAAR' || docType.includes('AADHA')) {
      updateData.aadharFrontUrl = storedUrl;
      updatedKyc.aadharFrontUrl = storedUrl ?? undefined;
      syncDocsArray('AADHAR_FRONT', ['AADHAAR_FRONT', 'AADHAR', 'AADHAAR']);
    } else if (docType === 'PAN_CARD' || docType === 'PAN' || docType.includes('PAN')) {
      updateData.panDocUrl = storedUrl;
      updatedKyc.panDocUrl = storedUrl ?? undefined;
      syncDocsArray('PAN_CARD', ['PAN']);
    } else if (docType === 'OTHER' || docType === 'DOCUMENT') {
      updatedKyc.otherDocUrl = storedUrl ?? undefined;
      syncDocsArray('OTHER', ['DOCUMENT']);
    } else {
      throw new BadRequestException(`Unsupported KYC document type: "${docTypeRaw}"`);
    }

    updateData.kycDocuments = updatedKyc;
    return { normalizedType: docType, updateData };
  }

  /**
   * Admin manually uploads or replaces a driver KYC document via Cloudflare R2.
   */
  async uploadDriverDocument(
    driverId: string,
    adminId: string,
    documentType: string,
    file?: { buffer: Buffer; originalname: string; mimetype: string; size: number },
    notes?: string,
  ) {
    const driver = await this.db.driver.findUnique({ where: { id: driverId } });
    if (!driver) {
      throw new NotFoundException(`Driver not found with ID ${driverId}`);
    }
    if (!documentType?.trim()) {
      throw new BadRequestException('documentType is required.');
    }
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('A valid document file (JPG, PNG, WEBP, or PDF, max 10MB) is required.');
    }
    if (!this.storage) {
      throw new ServiceUnavailableException('Document storage service is unavailable.');
    }

    const stored = await this.storage.saveFile(
      {
        buffer: file.buffer,
        originalname: file.originalname || `${documentType.toLowerCase()}_${Date.now()}.jpg`,
        mimetype: file.mimetype || 'image/jpeg',
        size: file.size || file.buffer.length,
      },
      {
        allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
        maxSizeBytes: 10 * 1024 * 1024,
        minSizeBytes: 1,
      },
    );

    const kyc = driver.kycDocuments && typeof driver.kycDocuments === 'object' ? { ...(driver.kycDocuments as Record<string, any>) } : {};
    const { normalizedType, updateData } = this.applyDriverDocumentSlot(documentType, stored.url, kyc);

    await this.db.driver.update({
      where: { id: driverId },
      data: updateData,
    });

    await this.audit.log({
      userId: adminId,
      action: 'ADMIN_DRIVER_DOCUMENT_UPLOADED',
      entityType: 'DRIVER',
      entityId: driverId,
      metadata: {
        documentType: normalizedType,
        originalName: stored.originalName,
        mimeType: stored.mimeType,
        size: stored.size,
        notes: notes?.trim() || undefined,
      },
    });
    await this.recordKycHistory({
      driverId,
      reviewerUserId: adminId,
      action: 'DOCUMENT_UPLOADED',
      documentType: normalizedType,
      reason: notes?.trim() || stored.originalName,
    });

    const signedUrl = await this.documentUrl(stored.url);
    return {
      success: true,
      documentType: normalizedType,
      fileName: stored.originalName,
      url: signedUrl,
      rawUrl: stored.url,
    };
  }

  /**
   * Admin removes a driver KYC document slot.
   */
  async removeDriverDocument(driverId: string, adminId: string, documentType: string) {
    const driver = await this.db.driver.findUnique({ where: { id: driverId } });
    if (!driver) {
      throw new NotFoundException(`Driver not found with ID ${driverId}`);
    }
    const kyc = driver.kycDocuments && typeof driver.kycDocuments === 'object' ? { ...(driver.kycDocuments as Record<string, any>) } : {};
    const { normalizedType, updateData } = this.applyDriverDocumentSlot(documentType, null, kyc);

    await this.db.driver.update({
      where: { id: driverId },
      data: updateData,
    });

    await this.audit.log({
      userId: adminId,
      action: 'ADMIN_DRIVER_DOCUMENT_REMOVED',
      entityType: 'DRIVER',
      entityId: driverId,
      metadata: {
        documentType: normalizedType,
      },
    });
    await this.recordKycHistory({
      driverId,
      reviewerUserId: adminId,
      action: 'DOCUMENT_REMOVED',
      documentType: normalizedType,
    });

    return {
      success: true,
      documentType: normalizedType,
      message: `${normalizedType.replace(/_/g, ' ')} removed cleanly.`,
    };
  }

  private getEntityDocConfig(entityType: 'VENDOR' | 'FLEET' | 'CORPORATE' | 'VEHICLE'): {
    slots: DocumentSlotDefinition[];
    label: string;
    find: (id: string) => Promise<any>;
    saveKyc: (id: string, kyc: Record<string, any>) => Promise<any>;
    isVerified: (row: any) => boolean;
  } {
    switch (entityType) {
      case 'VENDOR':
        return {
          slots: VENDOR_DOC_SLOTS,
          label: 'Vendor',
          find: (id) => this.db.vendor.findUnique({ where: { id } }),
          saveKyc: (id, kycDocuments) => this.db.vendor.update({ where: { id }, data: { kycDocuments } }),
          isVerified: (r) => r.verificationStatus === VerificationStatus.VERIFIED,
        };
      case 'FLEET':
        return {
          slots: FLEET_DOC_SLOTS,
          label: 'Fleet',
          find: (id) => this.db.fleet.findUnique({ where: { id } }),
          saveKyc: (id, kycDocuments) => this.db.fleet.update({ where: { id }, data: { kycDocuments } }),
          isVerified: (r) => r.status === 'ACTIVE',
        };
      case 'CORPORATE':
        return {
          slots: CORPORATE_DOC_SLOTS,
          label: 'Corporate tenant',
          find: (id) => this.db.corporateTenant.findUnique({ where: { id } }),
          saveKyc: (id, kycDocuments) => this.db.corporateTenant.update({ where: { id }, data: { kycDocuments } }),
          isVerified: (r) => r.status === 'ACTIVE',
        };
      case 'VEHICLE':
        return {
          slots: VEHICLE_DOC_SLOTS,
          label: 'Vehicle',
          find: (id) => this.db.vehicle.findUnique({ where: { id } }),
          saveKyc: (id, kycDocuments) => this.db.vehicle.update({ where: { id }, data: { kycDocuments } }),
          isVerified: (r) => r.verificationStatus === VerificationStatus.VERIFIED,
        };
    }
  }

  /** Return signed KYC/compliance documents list for Vendor, Fleet, Corporate Tenant, or Vehicle. */
  async getEntityDocuments(
    entityType: 'VENDOR' | 'FLEET' | 'CORPORATE' | 'VEHICLE',
    entityId: string,
  ) {
    const cfg = this.getEntityDocConfig(entityType);
    const row = await cfg.find(entityId);
    if (!row) {
      throw new NotFoundException(`${cfg.label} not found with ID ${entityId}`);
    }
    return signJsonDocuments(
      row.id,
      row.kycDocuments,
      cfg.slots,
      cfg.isVerified(row),
      row.updatedAt || row.createdAt || new Date(),
      (raw) => this.documentUrl(raw),
    );
  }

  /** Admin manually uploads or replaces a document slot for Vendor, Fleet, Corporate Tenant, or Vehicle. */
  async uploadEntityDocument(
    entityType: 'VENDOR' | 'FLEET' | 'CORPORATE' | 'VEHICLE',
    entityId: string,
    adminId: string,
    documentType: string,
    file?: UploadedFilePayload,
    notes?: string,
  ) {
    const cfg = this.getEntityDocConfig(entityType);
    const row = await cfg.find(entityId);
    if (!row) {
      throw new NotFoundException(`${cfg.label} not found with ID ${entityId}`);
    }
    const stored = await sanitizeAndStoreAdminFile(
      this.storage,
      file,
      `${entityType.toLowerCase()}_${documentType || 'doc'}`,
    );
    const { slot, kycDocuments } = applyJsonDocumentSlot(
      row.kycDocuments,
      cfg.slots,
      documentType,
      stored.url,
      notes,
    );
    await cfg.saveKyc(entityId, kycDocuments);
    const signedUrl = await this.documentUrl(stored.url);

    await this.audit.log({
      userId: adminId,
      action: `ADMIN_${entityType}_DOCUMENT_UPLOADED`,
      entityType,
      entityId,
      metadata: {
        documentType: slot.canonicalType,
        originalName: stored.originalName,
        mimeType: stored.mimeType,
        size: stored.size,
        notes: notes?.trim() || undefined,
      },
    });

    return {
      success: true,
      entityType,
      entityId,
      documentType: slot.canonicalType,
      fileName: stored.originalName,
      url: signedUrl,
      rawUrl: stored.url,
    };
  }

  /** Admin removes a manually uploaded document slot for Vendor, Fleet, Corporate Tenant, or Vehicle. */
  async removeEntityDocument(
    entityType: 'VENDOR' | 'FLEET' | 'CORPORATE' | 'VEHICLE',
    entityId: string,
    adminId: string,
    documentType: string,
  ) {
    const cfg = this.getEntityDocConfig(entityType);
    const row = await cfg.find(entityId);
    if (!row) {
      throw new NotFoundException(`${cfg.label} not found with ID ${entityId}`);
    }
    const { slot, kycDocuments } = applyJsonDocumentSlot(
      row.kycDocuments,
      cfg.slots,
      documentType,
      null,
    );
    await cfg.saveKyc(entityId, kycDocuments);

    await this.audit.log({
      userId: adminId,
      action: `ADMIN_${entityType}_DOCUMENT_REMOVED`,
      entityType,
      entityId,
      metadata: { documentType: slot.canonicalType },
    });

    return {
      success: true,
      entityType,
      entityId,
      documentType: slot.canonicalType,
      message: `${slot.title} removed cleanly.`,
    };
  }

  /** General-purpose Admin media upload for Blog cover images, Notification banners & Support attachments. */
  async uploadGeneralMedia(
    adminId: string,
    file?: UploadedFilePayload,
    purpose?: string,
  ) {
    const stored = await sanitizeAndStoreAdminFile(
      this.storage,
      file,
      purpose || 'admin_media',
    );
    if (purpose === 'notification_banner' && !stored.mimeType.startsWith('image/')) {
      throw new BadRequestException('Notification banner must be an image (JPG, PNG, or WEBP).');
    }
    const signedUrl =
      purpose === 'notification_banner' && this.storage
        ? await this.storage.getDocumentAccessUrl(stored.url, 7 * 24 * 60 * 60)
        : await this.documentUrl(stored.url);
    await this.audit.log({
      userId: adminId,
      action: 'ADMIN_MEDIA_UPLOADED',
      entityType: 'MEDIA',
      entityId: adminId,
      metadata: {
        purpose: purpose || 'general',
        originalName: stored.originalName,
        mimeType: stored.mimeType,
        size: stored.size,
      },
    });
    return {
      success: true,
      url: stored.url,
      signedUrl,
      fileName: stored.originalName,
      mimeType: stored.mimeType,
      size: stored.size,
    };
  }

  /**
   * Authoritative Admin manual Vendor wallet credit/debit adjustment (e.g. NEFT/UPI/IMPS settlement
   * or gateway fallback top-up) with atomic escrowBalance update & LedgerEntry + AuditLog trail.
   */
  async adjustVendorWallet(
    vendorId: string,
    adminId: string,
    dto: { amount: number; entryType: 'CREDIT' | 'DEBIT'; referenceRef?: string; notes: string },
  ) {
    const amount = Number(dto?.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) {
      throw new BadRequestException('Amount must be between ₹1 and ₹1,00,00,000.');
    }
    const entryType = dto?.entryType === 'DEBIT' ? 'DEBIT' : 'CREDIT';
    const notes = (dto?.notes || '').trim();
    if (notes.length < 3) {
      throw new BadRequestException('Audit notes (minimum 3 characters) are required.');
    }
    const referenceId = (dto?.referenceRef || '').trim() || `admin_adj_${Date.now()}`;
    const referenceType = entryType === 'CREDIT' ? 'ADMIN_MANUAL_TOPUP' : 'ADMIN_MANUAL_ADJUSTMENT';

    const updated = await this.db.$transaction(async (tx) => {
      const vendor = await tx.vendor.findUnique({ where: { id: vendorId } });
      if (!vendor) {
        throw new NotFoundException(`Vendor not found with ID ${vendorId}`);
      }
      const currentBal = Number(vendor.escrowBalance || 0);
      if (entryType === 'DEBIT' && currentBal < amount) {
        throw new BadRequestException(
          `Cannot debit ₹${amount.toFixed(2)}: current vendor balance is ₹${currentBal.toFixed(2)}.`,
        );
      }

      const nextVendor = await tx.vendor.update({
        where: { id: vendorId },
        data: {
          escrowBalance:
            entryType === 'CREDIT' ? { increment: amount } : { decrement: amount },
        },
      });

      const ledgerEntry = await tx.ledgerEntry.create({
        data: {
          accountType: 'VENDOR',
          accountId: vendorId,
          entryType,
          amount,
          balanceAfter: nextVendor.escrowBalance,
          referenceType,
          referenceId,
          description: `Admin ${entryType === 'CREDIT' ? 'Manual Top-up' : 'Adjustment'}: ${notes}`,
        },
      });

      return { nextVendor, ledgerEntry };
    });

    await this.audit.log({
      userId: adminId,
      action: entryType === 'CREDIT' ? 'ADMIN_VENDOR_WALLET_CREDITED' : 'ADMIN_VENDOR_WALLET_DEBITED',
      entityType: 'VENDOR_WALLET',
      entityId: vendorId,
      metadata: {
        amount,
        entryType,
        referenceId,
        notes,
        newBalance: Number(updated.nextVendor.escrowBalance),
      },
    });

    return {
      success: true,
      vendorId,
      entryType,
      amount,
      newBalance: Number(updated.nextVendor.escrowBalance),
      ledgerEntryId: updated.ledgerEntry.id,
      referenceId,
    };
  }

  /**
   * List vendors with filtering and pagination for admin review.
   */
  async listVendors(query: AdminVendorQueryDto) {
    const page = query.page || 1;
    const limit = query.limit || 50;
    const skip = (page - 1) * limit;

    const where: any = {};
    if (query.verificationStatus && (query.verificationStatus as any) !== 'ALL') {
      where.verificationStatus = query.verificationStatus;
    }
    if (query.search && query.search.trim().length > 0) {
      const q = query.search.trim();
      where.OR = [
        { organizationName: { contains: q, mode: 'insensitive' } },
        { fullName: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q } },
        { user: { email: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const [items, total] = await Promise.all([
      this.db.vendor.findMany({
        where,
        skip,
        take: limit,
        include: {
          user: true,
          requirements: { select: { id: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.db.vendor.count({ where }),
    ]);

    const mapped = await Promise.all(
      items.map(async (v: any) => {
        const signed = await this.signVendorDocuments(v);
        return {
          id: v.id,
          userId: v.userId,
          organizationName: v.organizationName,
          companyName: v.organizationName,
          fullName: sanitizeRealName(v.fullName) || sanitizeRealName(v.user?.fullName) || v.organizationName || 'Vendor Partner',
          contactPerson: sanitizeRealName(v.fullName) || sanitizeRealName(v.user?.fullName) || v.organizationName || 'Vendor Partner',
          phone: v.phone || v.user?.phone || '',
          email: v.user?.email || (v.kycDocuments as any)?.email || undefined,
          gstNumber: v.gstNumber,
          address: v.address,
          companyLogoUrl: signed.companyLogoUrl,
          verificationStatus: v.verificationStatus,
          verificationType: v.verificationType || 'ONBOARDING_VERIFICATION',
          pendingDocumentChanges: v.pendingDocumentChanges || undefined,
          accountStatus: v.user?.status || 'ACTIVE',
          disabledAt: v.user?.disabledAt?.toISOString?.() || undefined,
          kycDocuments: signed.kycDocuments,
          documents: signed.documents,
          rejectionReason: v.rejectionReason || undefined,
          rejectedItems:
            v.verificationStatus === VerificationStatus.REJECTED &&
              Array.isArray((v.kycDocuments as any)?.verificationRejection?.items)
              ? (v.kycDocuments as any).verificationRejection.items
              : undefined,
          requirementsCount: v.requirements?.length || 0,
          createdAt: v.createdAt.toISOString(),
          updatedAt: v.updatedAt.toISOString(),
        };
      }),
    );

    return {
      items: mapped,
      total,
      page,
      pageSize: limit,
      totalPages: Math.ceil(total / limit),
      hasNextPage: page * limit < total,
      hasPrevPage: page > 1,
    };
  }

  /**
   * Manually onboard and create a new Vendor account from the Admin portal.
   */
  async createVendor(adminId: string, dto: CreateVendorDto) {
    const rawPhone = dto.phone ? dto.phone.trim() : '';
    const digits = rawPhone.replace(/\D/g, '');
    let clean10 = '';
    if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
      clean10 = digits;
    } else if (digits.length === 12 && digits.startsWith('91') && /^91[6-9]\d{9}$/.test(digits)) {
      clean10 = digits.substring(2);
    } else if (digits.length === 11 && digits.startsWith('0') && /^0[6-9]\d{9}$/.test(digits)) {
      clean10 = digits.substring(1);
    }

    if (!clean10) {
      throw new BadRequestException('A valid 10-digit Indian phone number is required.');
    }
    const phoneE164 = `+91${clean10}`;
    await assertPhoneAvailable(this.db, phoneE164);

    let effectiveEmail: string | undefined = undefined;
    if (dto.email && dto.email.trim()) {
      const emailLower = dto.email.trim().toLowerCase();
      const existingEmail = await this.db.user.findFirst({
        where: { email: { equals: emailLower, mode: 'insensitive' } },
      });
      if (existingEmail) {
        throw new ConflictException(`Email ${emailLower} is already registered under role ${existingEmail.role}.`);
      }
      effectiveEmail = emailLower;
    }

    const verificationStatus = dto.verificationStatus || VerificationStatus.VERIFIED;
    const rawPassword = dto.password?.trim() || '';
    if (rawPassword && rawPassword.length < 6) {
      throw new BadRequestException('Vendor password must be at least 6 characters.');
    }
    const passwordHash = rawPassword ? await hashPassword(rawPassword) : undefined;
    const now = new Date();

    const result = await this.db.$transaction(
      async (tx) => {
        // 1. Create User with role VENDOR
        const user = await tx.user.create({
          data: {
            phone: phoneE164,
            email: effectiveEmail,
            fullName: dto.fullName.trim(),
            role: UserRole.VENDOR as any,
            status: 'ACTIVE',
            ...(passwordHash ? { passwordHash, mustChangePassword: false } : {}),
          },
        });

        // 2. Create Vendor Profile
        const vendor = await tx.vendor.create({
          data: {
            userId: user.id,
            organizationName: dto.organizationName.trim(),
            fullName: dto.fullName.trim(),
            phone: phoneE164,
            gstNumber: dto.gstNumber?.trim() || undefined,
            address: dto.address?.trim() || (dto.city ? dto.city.trim() : undefined),
            verificationStatus: verificationStatus as any,
            approvedAt: verificationStatus === VerificationStatus.VERIFIED ? now : undefined,
          },
          include: { user: true },
        });

        return vendor;
      },
      { timeout: 30000, maxWait: 10000 },
    );

    await this.audit.log({
      userId: adminId,
      action: 'ADMIN_VENDOR_CREATED',
      entityType: 'VENDOR',
      entityId: result.id,
      metadata: {
        organizationName: dto.organizationName,
        phone: phoneE164,
        email: effectiveEmail,
        verificationStatus,
        passwordConfigured: Boolean(passwordHash),
      },
    });

    this.logger.log(`Admin ${adminId} manually onboarded vendor ${result.organizationName} (${result.id})`);
    return result;
  }

  /**
   * Get full corporate vendor details including metrics, analytics, orders, and activity.
   */
  async getVendorDetails(id: string) {
    const vendor = await this.db.vendor.findUnique({
      where: { id },
      include: {
        user: true,
      },
    });

    if (!vendor) {
      throw new NotFoundException('Vendor not found');
    }

    const [reqStats, payAggregate, requirements, payments, auditLogs] = await Promise.all([
      this.db.requirement.groupBy({
        by: ['status'],
        where: { vendorId: id },
        _count: { id: true },
        _sum: { totalAmount: true },
      }),
      this.db.payment.aggregate({
        where: { vendorId: id, status: 'CAPTURED' },
        _sum: { amount: true },
        _count: { id: true },
      }),
      this.db.requirement.findMany({
        where: { vendorId: id },
        take: 100,
        orderBy: { createdAt: 'desc' },
        include: {
          assignments: { include: { driver: true } },
          trips: { include: { driver: true } },
          payments: true,
        },
      }),
      this.db.payment.findMany({
        where: { vendorId: id },
        take: 20,
        orderBy: { createdAt: 'desc' },
      }),
      this.db.auditLog.findMany({
        where: {
          OR: [{ entityId: id }, { actorId: vendor.userId }],
        },
        take: 20,
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    let totalOrdersReceived = 0;
    let completedOrders = 0;
    let pendingOrders = 0;
    let cancelledOrders = 0;

    for (const stat of reqStats) {
      const c = stat._count.id;
      totalOrdersReceived += c;
      if (stat.status === 'COMPLETED' || stat.status === 'FULFILLED') {
        completedOrders += c;
      } else if (stat.status === 'POSTED' || stat.status === 'DISPATCHING' || stat.status === 'PARTIALLY_FULFILLED') {
        pendingOrders += c;
      } else if (stat.status === 'CANCELLED' || stat.status === 'NO_DRIVER_AVAILABLE') {
        cancelledOrders += c;
      }
    }

    const totalRevenue = Number(payAggregate._sum?.amount || 0);

    // Parse city and state from address or KYC documents
    const kycDoc = (vendor.kycDocuments as any) || {};
    const companyDetails = kycDoc.companyDetails || {};
    let city = companyDetails.city || 'Not Available';
    let state = 'Not Available';
    if (vendor.address) {
      const parts = vendor.address.split(',').map((p: string) => p.trim());
      if (parts.length >= 2) {
        city = parts[parts.length - 2] || parts[0];
        state = parts[parts.length - 1];
      } else if (parts.length === 1) {
        city = parts[0];
      }
    }

    // Map vendor orders
    const orders = requirements.map((req: any) => {
      const assignedDriver =
        req.trips?.[0]?.driver?.fullName ||
        req.assignments?.[0]?.driver?.fullName ||
        'Not Assigned';
      const driverPhone =
        req.trips?.[0]?.driver?.phone ||
        req.assignments?.[0]?.driver?.phone ||
        null;
      const paymentStatus =
        req.payments?.[0]?.status || (req.status === 'COMPLETED' ? 'CAPTURED' : 'PENDING');

      return {
        id: req.id,
        orderId: `ORD-${req.id.slice(0, 8).toUpperCase()}`,
        orderDate: req.createdAt.toISOString(),
        customerName: vendor.organizationName || vendor.fullName || 'Corporate Client',
        customerContact: vendor.phone || vendor.user?.phone || 'Not Available',
        serviceRequirement: `${req.vehicleType || 'Standard Vehicle'} (${req.quantity} Unit${req.quantity > 1 ? 's' : ''})`,
        vehicleType: req.vehicleType,
        pickupLocation: req.pickupAddress || 'Not Available',
        deliveryLocation: req.dropAddress || 'Not Available',
        assignedDriver,
        driverPhone,
        orderAmount: Number(req.totalAmount || req.ratePerVehicle || 0),
        paymentStatus,
        orderStatus: req.status,
      };
    });

    // Month-by-month analytics (last 6 months)
    const monthMap: Record<string, { month: string; monthKey: string; revenue: number; completedOrders: number; totalOrders: number; activeDays: Set<string> }> = {};
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const monthName = d.toLocaleString('en-US', { month: 'short', year: 'numeric' });
      monthMap[key] = {
        month: monthName,
        monthKey: key,
        revenue: 0,
        completedOrders: 0,
        totalOrders: 0,
        activeDays: new Set<string>(),
      };
    }

    for (const req of requirements) {
      const d = new Date(req.createdAt);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const dayKey = `${key}-${String(d.getDate()).padStart(2, '0')}`;
      if (monthMap[key]) {
        monthMap[key].totalOrders++;
        monthMap[key].activeDays.add(dayKey);
        if (req.status === 'COMPLETED' || req.status === 'FULFILLED') {
          monthMap[key].completedOrders++;
          monthMap[key].revenue += Number(req.totalAmount || 0);
        }
      }
    }

    for (const pay of payments) {
      if (pay.status === 'CAPTURED') {
        const d = new Date(pay.createdAt);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        if (monthMap[key] && monthMap[key].revenue === 0) {
          monthMap[key].revenue += Number(pay.amount || 0);
        }
      }
    }

    const performanceAnalytics = Object.values(monthMap).map((m) => ({
      month: m.month,
      monthKey: m.monthKey,
      revenue: m.revenue,
      completedOrders: m.completedOrders,
      totalOrders: m.totalOrders,
      activeDays: m.activeDays.size,
      fulfillmentRate: m.totalOrders > 0 ? Math.round((m.completedOrders / m.totalOrders) * 100) : 100,
    }));

    const recentActivities = [
      ...payments.map((p: any) => ({
        id: p.id,
        type: 'PAYMENT',
        title: `Payment ${p.status}: ₹${Number(p.amount || 0).toLocaleString('en-IN')}`,
        description: `Reference: ${p.transactionRef || p.id.slice(0, 8)}`,
        status: p.status,
        timestamp: p.createdAt.toISOString(),
      })),
      ...auditLogs.map((a: any) => ({
        id: a.id,
        type: 'AUDIT',
        title: a.action.replace(/_/g, ' '),
        description: a.entityName || 'System Activity',
        status: 'INFO',
        timestamp: a.createdAt.toISOString(),
      })),
    ].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()).slice(0, 15);

    const signedVendorDocs = await this.signVendorDocuments(vendor);

    return {
      ...vendor,
      id: vendor.id,
      userId: vendor.userId,
      companyName: vendor.organizationName || 'Vendor Partner',
      organizationName: vendor.organizationName || 'Vendor Partner',
      companyLogoUrl: signedVendorDocs.companyLogoUrl,
      kycDocuments: signedVendorDocs.kycDocuments,
      documents: signedVendorDocs.documents,
      contactPerson: sanitizeRealName(vendor.fullName) || sanitizeRealName(vendor.user?.fullName) || vendor.organizationName || 'Vendor Partner',
      fullName: sanitizeRealName(vendor.fullName) || sanitizeRealName(vendor.user?.fullName) || vendor.organizationName || 'Vendor Partner',
      phone: vendor.phone || vendor.user?.phone || 'Not Available',
      email: vendor.user?.email || companyDetails.email || kycDoc.email || 'Not Available',
      companyAddress: vendor.address || 'Not Available',
      city,
      state,
      gstNumber: vendor.gstNumber || companyDetails.gstin || null,
      businessType: companyDetails.businessType || 'Logistics & Transportation',
      verificationStatus: vendor.verificationStatus,
      verificationType: (vendor as any).verificationType || 'ONBOARDING_VERIFICATION',
      pendingDocumentChanges: (vendor as any).pendingDocumentChanges || undefined,
      accountStatus: vendor.user?.status || 'ACTIVE',
      disabledAt: vendor.user?.disabledAt?.toISOString?.() || undefined,
      escrowBalance: Number(vendor.escrowBalance || 0),
      createdAt: vendor.createdAt.toISOString(),
      updatedAt: vendor.updatedAt.toISOString(),
      totalOrdersReceived,
      completedOrders,
      pendingOrders,
      cancelledOrders,
      totalRevenue,
      requirementsCount: totalOrdersReceived,
      orders,
      performanceAnalytics,
      recentActivities,
    };
  }

  async getVendorFulfillment(id: string) {
    const vendor = await this.db.vendor.findUnique({
      where: { id },
      select: {
        id: true,
        organizationName: true,
        fullName: true,
        phone: true,
        address: true,
      },
    });

    if (!vendor) {
      throw new NotFoundException('Vendor not found');
    }

    const requirements = await this.db.requirement.findMany({
      where: { vendorId: id },
      orderBy: [{ reportingTime: 'desc' }, { createdAt: 'desc' }],
      select: {
        id: true,
        quantity: true,
        createdAt: true,
        reportingTime: true,
        status: true,
        vehicleType: true,
        pickupAddress: true,
        dropAddress: true,
        assignments: {
          orderBy: { assignedAt: 'asc' },
          select: {
            id: true,
            driverId: true,
            status: true,
            assignedAt: true,
            driver: {
              select: {
                fullName: true,
                phone: true,
                vehicleType: true,
                vehicleModel: true,
                vehiclePlate: true,
                user: { select: { fullName: true, phone: true } },
              },
            },
            vehicle: {
              select: {
                vehicleType: true,
                make: true,
                model: true,
                registrationNumber: true,
                verificationStatus: true,
              },
            },
            trip: {
              select: {
                id: true,
                status: true,
                startedAt: true,
                completedAt: true,
                cancelledAt: true,
                vehicle: {
                  select: {
                    vehicleType: true,
                    make: true,
                    model: true,
                    registrationNumber: true,
                    verificationStatus: true,
                  },
                },
                events: {
                  where: { eventType: 'DRIVER_ARRIVED' },
                  orderBy: { createdAt: 'asc' },
                  take: 1,
                  select: { createdAt: true },
                },
              },
            },
          },
        },
      },
    });

    const fulfillmentRequirements = requirements.map((requirement: any) => {
      const drivers = requirement.assignments.map((assignment: any) => {
        const trip = assignment.trip;
        const hasArrived =
          Boolean(trip?.events?.length) ||
          ['ARRIVED', 'IN_PROGRESS', 'COMPLETED', 'NO_SHOW'].includes(
            trip?.status,
          );
        const isCancelled =
          requirement.status === 'CANCELLED' ||
          trip?.status === 'CANCELLED' ||
          assignment.status === 'CANCELLED';
        const attendanceStatus = isCancelled
          ? 'CANCELLED'
          : hasArrived
            ? trip?.status && trip.status !== 'ASSIGNED'
              ? trip.status
              : 'ARRIVED'
            : 'PENDING';

        return {
          assignmentId: assignment.id,
          tripId: trip?.id || null,
          driverId: assignment.driverId,
          name:
            assignment.driver.fullName ||
            assignment.driver.user?.fullName ||
            null,
          phone:
            assignment.driver.phone ||
            assignment.driver.user?.phone ||
            null,
          vehicleType:
            trip?.vehicle?.vehicleType ||
            assignment.vehicle?.vehicleType ||
            assignment.driver.vehicleType ||
            requirement.vehicleType,
          vehicleMake:
            trip?.vehicle?.make || assignment.vehicle?.make || null,
          vehicleModel:
            trip?.vehicle?.model ||
            assignment.vehicle?.model ||
            assignment.driver.vehicleModel ||
            null,
          vehicleRegistration:
            trip?.vehicle?.registrationNumber ||
            assignment.vehicle?.registrationNumber ||
            assignment.driver.vehiclePlate ||
            null,
          vehicleVerificationStatus:
            trip?.vehicle?.verificationStatus ||
            assignment.vehicle?.verificationStatus ||
            null,
          arrivalAt: trip?.events?.[0]?.createdAt?.toISOString() || null,
          assignedAt: assignment.assignedAt.toISOString(),
          tripStatus: trip?.status || null,
          tripStartedAt: trip?.startedAt?.toISOString() || null,
          tripCompletedAt: trip?.completedAt?.toISOString() || null,
          tripCancelledAt: trip?.cancelledAt?.toISOString() || null,
          assignmentStatus: assignment.status,
          attendanceStatus,
          hasArrived,
        };
      });
      const cancelledDrivers = drivers.filter(
        (driver: any) => driver.attendanceStatus === 'CANCELLED',
      ).length;
      const activeAssignedDriverIds = new Set(
        drivers
          .filter((driver: any) => driver.attendanceStatus !== 'CANCELLED')
          .map((driver: any) => driver.driverId),
      );
      const arrivedDriverIds = new Set(
        drivers
          .filter(
            (driver: any) =>
              driver.hasArrived && driver.attendanceStatus !== 'CANCELLED',
          )
          .map((driver: any) => driver.driverId),
      );
      const isActiveRequirement = !['DRAFT', 'CANCELLED'].includes(requirement.status);
      const arrivedDrivers = arrivedDriverIds.size;
      const pendingDrivers = drivers.filter(
        (driver: any) =>
          driver.attendanceStatus !== 'CANCELLED' && !driver.hasArrived,
      ).length;
      const notAssignedDrivers = isActiveRequirement
        ? Math.max(0, requirement.quantity - activeAssignedDriverIds.size)
        : 0;

      return {
        id: requirement.id,
        status: requirement.status,
        vehicleType: requirement.vehicleType,
        pickupAddress: requirement.pickupAddress,
        dropAddress: requirement.dropAddress,
        createdAt: requirement.createdAt.toISOString(),
        reportingTime: requirement.reportingTime.toISOString(),
        requiredDrivers: requirement.quantity,
        arrivedDrivers,
        pendingDrivers,
        cancelledDrivers,
        notAssignedDrivers,
        drivers,
      };
    });

    const activeRequirements = fulfillmentRequirements.filter(
      (requirement) => !['DRAFT', 'CANCELLED'].includes(requirement.status),
    );
    const requiredDrivers = activeRequirements.reduce(
      (total, requirement) => total + requirement.requiredDrivers,
      0,
    );
    const arrivedDrivers = activeRequirements.reduce(
      (total, requirement) => total + requirement.arrivedDrivers,
      0,
    );
    const pendingDrivers = activeRequirements.reduce(
      (total, requirement) => total + requirement.pendingDrivers,
      0,
    );
    const cancelledDrivers = fulfillmentRequirements.reduce(
      (total, requirement) => total + requirement.cancelledDrivers,
      0,
    );
    const notAssignedDrivers = activeRequirements.reduce(
      (total, requirement) => total + requirement.notAssignedDrivers,
      0,
    );

    return {
      vendorId: vendor.id,
      vendorName: vendor.organizationName || vendor.fullName,
      vendorContactName: vendor.fullName,
      vendorPhone: vendor.phone,
      vendorAddress: vendor.address,
      summary: {
        requiredDrivers,
        arrivedDrivers,
        pendingDrivers,
        cancelledDrivers,
        notAssignedDrivers,
      },
      requirements: fulfillmentRequirements,
    };
  }

  /**
   * List platform users with role, status, search, and pagination.
   */
  async listUsers(query: { page?: number; limit?: number; status?: string; role?: string; search?: string }) {
    const page = query.page || 1;
    const limit = query.limit || 50;
    const skip = (page - 1) * limit;

    const where: any = {};
    if (query.status && query.status !== 'ALL') {
      where.status = query.status;
    }
    if (query.role && query.role !== 'ALL') {
      if (query.role === 'EMPLOYEE_APP') {
        where.role = { in: ['EMPLOYEE', 'CORPORATE_ADMIN', 'CORPORATE_MANAGER'] };
      } else if (query.role === 'DRIVER_APP') {
        where.role = 'DRIVER';
      } else if (query.role === 'VENDOR_APP') {
        where.role = 'VENDOR';
      } else {
        where.role = query.role;
      }
    }
    if (query.search && query.search.trim().length > 0) {
      const q = query.search.trim();
      where.OR = [
        { fullName: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q } },
      ];
    }

    const [items, total] = await Promise.all([
      this.db.user.findMany({
        where,
        skip,
        take: limit,
        include: {
          vendor: { select: { id: true, organizationName: true, address: true } },
          corporateEmployee: {
            include: {
              office: true,
              locations: true,
            },
          },
          corporateTenant: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.db.user.count({ where }),
    ]);

    const vendorIds = items.map((u: any) => u.vendor?.id).filter(Boolean);
    const reqCounts = vendorIds.length > 0
      ? await this.db.requirement.groupBy({
        by: ['vendorId'],
        where: { vendorId: { in: vendorIds } },
        _count: { id: true },
      })
      : [];
    const countMap = new Map<string, number>();
    reqCounts.forEach((rc: any) => countMap.set(rc.vendorId, rc._count.id));

    const mapped = items.map((u: any) => {
      const address =
        u.corporateEmployee?.locations?.[0]?.addressText ||
        u.vendor?.address ||
        u.corporateEmployee?.office?.addressText ||
        'Not Available';
      const city =
        u.corporateEmployee?.office?.name ||
        (address !== 'Not Available' ? address.split(',')[0] : 'Not Available');

      return {
        id: u.id,
        fullName: u.fullName || u.vendor?.organizationName || 'User Account',
        phone: u.phone || 'Not Available',
        email: u.email || 'Not Available',
        role: u.role,
        status: u.status,
        companyName: u.corporateTenant?.name || u.vendor?.organizationName || 'Platform User',
        address,
        city,
        totalOrders: u.vendor ? (countMap.get(u.vendor.id) || 0) : 0,
        createdAt: u.createdAt.toISOString(),
        updatedAt: u.updatedAt.toISOString(),
      };
    });

    return {
      items: mapped,
      total,
      page,
      pageSize: limit,
      totalPages: Math.ceil(total / limit),
      hasNextPage: page * limit < total,
      hasPrevPage: page > 1,
    };
  }

  /**
   * Get full user details including profile, summary cards, order history, location, and activity history.
   */
  async getUserDetails(id: string) {
    const user = await this.db.user.findUnique({
      where: { id },
      include: {
        vendor: {
          include: {
            requirements: {
              take: 50,
              orderBy: { createdAt: 'desc' },
              include: {
                assignments: { include: { driver: true } },
                trips: { include: { driver: true } },
                payments: true,
              },
            },
          },
        },
        corporateEmployee: {
          include: {
            office: true,
            locations: true,
          },
        },
        corporateTenant: true,
        auditLogs: {
          take: 20,
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!user) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }

    const requirements = user.vendor?.requirements || [];
    const totalOrders = requirements.length;
    let completedOrders = 0;
    let pendingOrders = 0;
    let cancelledOrders = 0;
    let totalAmountSpent = 0;

    const orders = requirements.map((req: any) => {
      const assignedDriver =
        req.trips?.[0]?.driver?.fullName ||
        req.assignments?.[0]?.driver?.fullName ||
        'Not Assigned';
      const driverPhone =
        req.trips?.[0]?.driver?.phone ||
        req.assignments?.[0]?.driver?.phone ||
        null;
      const paymentStatus =
        req.payments?.[0]?.status || (req.status === 'COMPLETED' ? 'CAPTURED' : 'PENDING');
      const orderAmount = Number(req.totalAmount || req.ratePerVehicle || 0);

      if (req.status === 'COMPLETED' || req.status === 'FULFILLED') {
        completedOrders++;
        totalAmountSpent += orderAmount;
      } else if (req.status === 'POSTED' || req.status === 'DISPATCHING' || req.status === 'PARTIALLY_FULFILLED') {
        pendingOrders++;
      } else if (req.status === 'CANCELLED' || req.status === 'NO_DRIVER_AVAILABLE') {
        cancelledOrders++;
      }

      return {
        id: req.id,
        orderId: `ORD-${req.id.slice(0, 8).toUpperCase()}`,
        orderDate: req.createdAt.toISOString(),
        serviceDetails: `${req.vehicleType || 'Standard'} (${req.quantity} Unit${req.quantity > 1 ? 's' : ''})`,
        vehicleType: req.vehicleType,
        assignedVendor: user.vendor?.organizationName || 'AdhocX Direct',
        assignedDriver,
        driverPhone,
        pickupLocation: req.pickupAddress || 'Not Available',
        deliveryLocation: req.dropAddress || 'Not Available',
        orderAmount,
        paymentStatus,
        orderStatus: req.status,
      };
    });

    const primaryLocation = user.corporateEmployee?.locations?.[0];
    const office = user.corporateEmployee?.office;
    const address =
      primaryLocation?.addressText ||
      user.vendor?.address ||
      office?.addressText ||
      'Not Available';

    let city = 'Not Available';
    let state = 'Not Available';
    if (office?.name) {
      city = office.name;
    } else if (address !== 'Not Available') {
      const parts = address.split(',').map((p: string) => p.trim());
      if (parts.length >= 2) {
        city = parts[parts.length - 2] || parts[0];
        state = parts[parts.length - 1];
      } else {
        city = parts[0];
      }
    }

    const latitude = primaryLocation?.latitude ? Number(primaryLocation.latitude) : office?.latitude ? Number(office.latitude) : null;
    const longitude = primaryLocation?.longitude ? Number(primaryLocation.longitude) : office?.longitude ? Number(office.longitude) : null;

    const activityLogs = (user.auditLogs || []).map((a: any) => ({
      id: a.id,
      action: a.action.replace(/_/g, ' '),
      entityName: a.entityName || 'ACCOUNT',
      details: a.payload ? (typeof a.payload === 'object' ? JSON.stringify(a.payload) : String(a.payload)) : 'Activity recorded',
      timestamp: a.createdAt.toISOString(),
    }));

    const telemetry360 = await getUser360Telemetry(this.db, id);

    return {
      id: user.id,
      fullName: user.fullName || user.vendor?.organizationName || 'User Account',
      email: user.email || 'Not Available',
      phone: user.phone || 'Not Available',
      role: user.role,
      status: user.status,
      mustChangePassword: Boolean((user as any).mustChangePassword),
      lastLoginAt: (user as any).lastLoginAt
        ? new Date((user as any).lastLoginAt).toISOString()
        : null,
      lastActiveAt: (user as any).lastActiveAt
        ? new Date((user as any).lastActiveAt).toISOString()
        : null,
      phoneVerifiedAt: (user as any).phoneVerifiedAt
        ? new Date((user as any).phoneVerifiedAt).toISOString()
        : null,
      emailVerifiedAt: (user as any).emailVerifiedAt
        ? new Date((user as any).emailVerifiedAt).toISOString()
        : null,
      acquisitionChannel: (user as any).acquisitionChannel || null,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
      profilePhotoUrl: null,
      address,
      city,
      state,
      latitude,
      longitude,
      corporateTenantName: user.corporateTenant?.name || null,
      corporateOfficeName: office?.name || null,
      totalOrders,
      completedOrders,
      pendingOrders,
      cancelledOrders,
      totalAmountSpent,
      orders,
      activityLogs,
      ...telemetry360,
    };
  }

  /**
   * Update user details (fullName, phone, email, status, address).
   */
  async updateUser(id: string, adminId: string, data: { fullName?: string; phone?: string; email?: string; status?: any; address?: string }) {
    const user = await this.db.user.findUnique({
      where: { id },
      include: { vendor: true, corporateEmployee: { include: { locations: true } } },
    });
    if (!user) throw new NotFoundException('User not found');

    const cleanPhone = data.phone ? data.phone.trim().replace(/\s+/g, '') : undefined;
    const cleanEmail = data.email ? data.email.trim().toLowerCase() : undefined;

    const updatedUser = await this.db.user.update({
      where: { id },
      data: {
        ...(data.fullName ? { fullName: data.fullName } : {}),
        ...(cleanPhone ? { phone: cleanPhone } : {}),
        ...(cleanEmail ? { email: cleanEmail } : {}),
        ...(data.status ? { status: data.status } : {}),
      },
    });

    if (data.address) {
      if (user.vendor) {
        await this.db.vendor.update({
          where: { id: user.vendor.id },
          data: { address: data.address },
        });
      }
      if (user.corporateEmployee?.locations?.[0]) {
        await this.db.corporateEmployeeLocation.update({
          where: { id: user.corporateEmployee.locations[0].id },
          data: { addressText: data.address },
        });
      }
    }

    await this.audit.log({
      userId: adminId,
      action: 'ADMIN_USER_UPDATED',
      entityType: 'USER',
      entityId: id,
      metadata: { modifiedFields: Object.keys(data) },
    });

    return updatedUser;
  }

  /**
   * Update user account status (ACTIVE, SUSPENDED, DEACTIVATED).
   */
  async updateUserStatus(
    id: string,
    adminId: string,
    status: PrismaUserStatus,
    reason?: string,
    actorRole: 'ADMIN' | 'OPS' = 'ADMIN',
    expectedCurrentStatus?: PrismaUserStatus,
  ) {
    let previousStatus: PrismaUserStatus;
    let updated: Awaited<ReturnType<DatabaseService['user']['findUnique']>>;
    if (expectedCurrentStatus) {
      const transition = await this.db.user.updateMany({
        where: { id, status: expectedCurrentStatus },
        data: { status },
      });
      if (transition.count !== 1) {
        const current = await this.db.user.findUnique({ where: { id }, select: { status: true } });
        if (!current) throw new NotFoundException('User not found');
        throw new BadRequestException(
          `User status changed concurrently; expected ${expectedCurrentStatus}, found ${current.status}`,
        );
      }
      previousStatus = expectedCurrentStatus;
      updated = await this.db.user.findUnique({ where: { id } });
      if (!updated) throw new NotFoundException('User not found after status update');
    } else {
      const user = await this.db.user.findUnique({ where: { id } });
      if (!user) throw new NotFoundException('User not found');
      previousStatus = user.status;
      updated = await this.db.user.update({
        where: { id },
        data: { status },
      });
    }

    await this.audit.log({
      userId: adminId,
      action: `${actorRole}_USER_STATUS_${status}`,
      entityType: 'USER',
      entityId: id,
      metadata: { previousStatus, newStatus: status, reason },
    });

    return updated;
  }

  /**
   * Update vendor status (verification status or user status).
   */
  async updateVendorStatus(id: string, adminId: string, status: string, reason?: string) {
    const vendor = await this.db.vendor.findUnique({ where: { id }, include: { user: true } });
    if (!vendor) throw new NotFoundException('Vendor not found');

    let updatedVendor = vendor;
    if (['VERIFIED', 'UNDER_REVIEW', 'PENDING', 'REJECTED', 'SUSPENDED'].includes(status)) {
      updatedVendor = await this.db.vendor.update({
        where: { id },
        data: {
          verificationStatus: status as any,
          ...(reason ? { rejectionReason: reason } : {}),
          ...(status === 'VERIFIED' ? { approvedAt: new Date(), rejectionReason: null } : {}),
        },
        include: { user: true },
      });
    }

    if (['ACTIVE', 'SUSPENDED', 'DEACTIVATED'].includes(status)) {
      await this.db.user.update({
        where: { id: vendor.userId },
        data: { status: status as any },
      });
    }

    await this.audit.log({
      userId: adminId,
      action: `ADMIN_VENDOR_STATUS_${status}`,
      entityType: 'VENDOR',
      entityId: id,
      metadata: { status, reason },
    });

    return updatedVendor;
  }

  /**
   * Admin direct update for Driver profile information (phone, name, vehicle details).
   */
  async updateDriver(id: string, adminId: string, data: { fullName?: string; phone?: string; vehiclePlate?: string; vehicleModel?: string; vehicleType?: string }) {
    const driver = await this.db.driver.findUnique({
      where: { id },
      include: { user: true },
    });
    if (!driver) throw new NotFoundException('Driver not found');

    const cleanPhone = data.phone ? data.phone.trim().replace(/\s+/g, '') : undefined;
    const cleanName = sanitizeRealName(data.fullName);
    const rawPlate = data.vehiclePlate?.trim().toUpperCase();
    const vehicleType = data.vehicleType?.trim().toUpperCase();
    if (vehicleType && this.db.vehiclePricingTier) {
      const category = await this.db.vehiclePricingTier.findUnique({
        where: { vehicleType },
      });
      if (!category || !category.isActive) {
        throw new BadRequestException(
          `Vehicle category "${vehicleType}" is not active in the pricing catalogue.`,
        );
      }
    }
    const vehicleTypeForVehicle = vehicleType || driver.vehicleType?.toUpperCase();
    if (rawPlate && !vehicleTypeForVehicle) {
      throw new BadRequestException('Select an active vehicle category before saving vehicle registration details.');
    }
    if (rawPlate && !vehicleType && vehicleTypeForVehicle && this.db.vehiclePricingTier) {
      const category = await this.db.vehiclePricingTier.findUnique({
        where: { vehicleType: vehicleTypeForVehicle },
      });
      if (!category || !category.isActive) {
        throw new BadRequestException(
          `Vehicle category "${vehicleTypeForVehicle}" is not active in the pricing catalogue.`,
        );
      }
    }

    if (cleanPhone && cleanPhone !== driver.phone && cleanPhone !== driver.user?.phone) {
      await assertPhoneAvailable(this.db, cleanPhone, {
        excludeUserId: driver.userId,
        excludeDriverId: driver.id,
      });
    }

    if (rawPlate && rawPlate !== driver.vehiclePlate?.toUpperCase()) {
      await assertVehiclePlateAvailable(this.db, rawPlate, {
        excludeUserId: driver.userId,
        excludeDriverId: driver.id,
      });
    }

    if (cleanPhone || cleanName) {
      await this.db.user.update({
        where: { id: driver.userId },
        data: {
          ...(cleanPhone ? { phone: cleanPhone } : {}),
          ...(cleanName ? { fullName: cleanName } : {}),
        },
      });
    }

    const updatedDriver = await this.db.driver.update({
      where: { id },
      data: {
        ...(cleanName ? { fullName: cleanName } : {}),
        ...(cleanPhone ? { phone: cleanPhone } : {}),
        ...(rawPlate ? { vehiclePlate: rawPlate } : {}),
        ...(data.vehicleModel ? { vehicleModel: data.vehicleModel } : {}),
        ...(vehicleType ? { vehicleType } : {}),
      },
      include: { user: true },
    });

    if (rawPlate) {
      const vType = vehicleTypeForVehicle;
      if (!vType) {
        throw new BadRequestException('Select an active vehicle category before saving vehicle registration details.');
      }
      const vModel = data.vehicleModel || driver.vehicleModel || 'Commercial Fleet';
      const veh = await this.db.vehicle.findFirst({ where: { driverId: driver.id } });
      if (veh) {
        await this.db.vehicle.update({
          where: { id: veh.id },
          data: {
            registrationNumber: rawPlate,
            model: vModel,
            vehicleType: vType,
          },
        });
      } else {
        await this.db.vehicle.create({
          data: {
            driverId: driver.id,
            registrationNumber: rawPlate,
            model: vModel,
            vehicleType: vType,
            verificationStatus: driver.verificationStatus,
          },
        });
      }
    }

    await this.audit.log({
      userId: adminId,
      action: 'ADMIN_DRIVER_UPDATED',
      entityType: 'DRIVER',
      entityId: id,
      metadata: { modifiedFields: Object.keys(data) },
    });

    return {
      ...updatedDriver,
      phone: updatedDriver.phone || updatedDriver.user?.phone || '',
      fullName: updatedDriver.fullName || updatedDriver.user?.fullName || 'Driver Applicant',
    };
  }

  /**
   * Admin direct update for Vendor profile information (phone, org name, contact).
   */
  async updateVendor(id: string, adminId: string, data: { organizationName?: string; fullName?: string; phone?: string; gstNumber?: string; address?: string }) {
    const vendor = await this.db.vendor.findUnique({
      where: { id },
      include: { user: true },
    });
    if (!vendor) throw new NotFoundException('Vendor not found');

    const cleanPhone = data.phone ? data.phone.trim().replace(/\s+/g, '') : undefined;
    const cleanName = sanitizeRealName(data.fullName);

    if (cleanPhone && cleanPhone !== vendor.phone && cleanPhone !== vendor.user?.phone) {
      await assertPhoneAvailable(this.db, cleanPhone, {
        excludeUserId: vendor.userId,
        excludeVendorId: vendor.id,
      });
    }

    if (cleanPhone || cleanName) {
      await this.db.user.update({
        where: { id: vendor.userId },
        data: {
          ...(cleanPhone ? { phone: cleanPhone } : {}),
          ...(cleanName ? { fullName: cleanName } : {}),
        },
      });
    }

    const updatedVendor = await this.db.vendor.update({
      where: { id },
      data: {
        ...(data.organizationName ? { organizationName: data.organizationName } : {}),
        ...(cleanName ? { fullName: cleanName } : {}),
        ...(cleanPhone ? { phone: cleanPhone } : {}),
        ...(data.gstNumber !== undefined ? { gstNumber: data.gstNumber } : {}),
        ...(data.address !== undefined ? { address: data.address } : {}),
      },
      include: { user: true },
    });

    await this.audit.log({
      userId: adminId,
      action: 'ADMIN_VENDOR_UPDATED',
      entityType: 'VENDOR',
      entityId: id,
      metadata: { modifiedFields: Object.keys(data) },
    });

    return {
      ...updatedVendor,
      phone: updatedVendor.phone || updatedVendor.user?.phone || '',
      fullName: updatedVendor.fullName || updatedVendor.user?.fullName || 'Vendor Partner',
    };
  }

  /**
   * Verify / Approve vendor organization.
   * State Transition: UNDER_REVIEW/PENDING -> VERIFIED per docs/12_STATE_MACHINES.md.
   */
  async verifyVendor(id: string, adminId: string, dto: VerifyVendorDto) {
    const vendor = await this.db.vendor.findUnique({ where: { id } });
    if (!vendor) {
      throw new NotFoundException('Vendor not found');
    }

    validateVerificationTransition(
      vendor.verificationStatus as VerificationStatus,
      VerificationStatus.VERIFIED,
    );

    const existingKyc =
      vendor.kycDocuments && typeof vendor.kycDocuments === 'object' && !Array.isArray(vendor.kycDocuments)
        ? { ...(vendor.kycDocuments as Record<string, any>) }
        : undefined;
    if (existingKyc && 'verificationRejection' in existingKyc) {
      delete existingKyc.verificationRejection;
    }

    const wasDocumentUpdate =
      (vendor as any).verificationType === 'DOCUMENT_UPDATE_VERIFICATION';
    const updated = await this.db.vendor.update({
      where: { id },
      data: {
        verificationStatus: VerificationStatus.VERIFIED,
        verificationType: 'ONBOARDING_VERIFICATION' as any,
        pendingDocumentChanges: null,
        rejectionReason: null,
        approvedAt: new Date(),
        ...(existingKyc ? { kycDocuments: existingKyc } : {}),
      } as any,
    });

    await this.audit.log({
      userId: adminId,
      action: 'ADMIN_VENDOR_VERIFIED',
      entityType: 'VENDOR',
      entityId: id,
      metadata: {
        previousStatus: vendor.verificationStatus,
        nextStatus: VerificationStatus.VERIFIED,
        verificationType: wasDocumentUpdate ? 'DOCUMENT_UPDATE_VERIFICATION' : 'ONBOARDING_VERIFICATION',
        notes: dto.notes,
        ...(Array.isArray(dto.verifiedChecklist) && dto.verifiedChecklist.length > 0
          ? { verifiedChecklist: dto.verifiedChecklist }
          : {}),
      },
    });

    if (this.notifications) {
      this.notifications
        .sendKycStatusNotification({
          userId: vendor.userId,
          phone: vendor.phone || undefined,
          fullName: vendor.organizationName || vendor.fullName,
          status: 'VERIFIED',
        })
        .catch((err) => this.logger.warn(`Vendor KYC approval notification notice: ${err.message}`));
    }

    this.logger.log(`Vendor ${id} verified by admin ${adminId}`);
    return updated;
  }

  /**
   * Reject vendor organization.
   */
  async rejectVendor(id: string, adminId: string, dto: RejectVendorDto) {
    const vendor = await this.db.vendor.findUnique({ where: { id } });
    if (!vendor) {
      throw new NotFoundException('Vendor not found');
    }

    const existingKyc =
      vendor.kycDocuments && typeof vendor.kycDocuments === 'object' && !Array.isArray(vendor.kycDocuments)
        ? { ...(vendor.kycDocuments as Record<string, any>) }
        : {};
    const rejectedItems = Array.isArray(dto.rejectedItems)
      ? dto.rejectedItems.map((it) => ({
        key: it.key,
        label: it.label,
        category: it.category,
        ...(it.note ? { note: it.note } : {}),
      }))
      : [];
    const rejectedBankItem = rejectedItems.find((it) => it.key === 'BANK_DETAILS');
    const updatedKyc: Record<string, any> = {
      ...existingKyc,
      ...(rejectedBankItem
        ? {
            bankVerificationStatus: 'REJECTED',
            bankVerificationReason: rejectedBankItem.note || dto.reason,
            bankVerificationUpdatedAt: new Date().toISOString(),
            bankVerified: false,
          }
        : {}),
      verificationRejection: {
        reason: dto.reason,
        items: rejectedItems,
        rejectedAt: new Date().toISOString(),
        rejectedBy: adminId,
      },
    };

    const updated = await this.db.vendor.update({
      where: { id },
      data: {
        verificationStatus: VerificationStatus.REJECTED,
        rejectionReason: dto.reason,
        kycDocuments: updatedKyc,
      },
    });

    await this.audit.log({
      userId: adminId,
      action: 'ADMIN_VENDOR_REJECTED',
      entityType: 'VENDOR',
      entityId: id,
      metadata: {
        previousStatus: vendor.verificationStatus,
        nextStatus: VerificationStatus.REJECTED,
        reason: dto.reason,
        ...(rejectedItems.length > 0 ? { rejectedItems } : {}),
      },
    });

    if (this.notifications) {
      this.notifications
        .sendKycStatusNotification({
          userId: vendor.userId,
          phone: vendor.phone || undefined,
          fullName: vendor.organizationName || vendor.fullName,
          status: 'REJECTED',
          reason: dto.reason,
        })
        .catch((err) => this.logger.warn(`Vendor KYC rejection notification notice: ${err.message}`));
    }

    // Keep KYC-rejected vendors signed in so they can view the rejection reason and re-apply.
    // Session revocation is reserved for account suspensions.

    this.logger.log(`Vendor ${id} rejected by admin ${adminId}: ${dto.reason}`);
    return updated;
  }


  /**
   * Get operational KPI metrics across the platform.
   */
  async getOperationalMetrics() {
    try {
      const [
        totalDrivers,
        verifiedDrivers,
        pendingDriversKyc,
        totalVendors,
        verifiedVendors,
        totalUsers,
        activeRequirements,
        activeTrips,
        completedTrips,
        pendingSettlements,
      ] = await Promise.all([
        this.db.driver.count(),
        this.db.driver.count({ where: { verificationStatus: VerificationStatus.VERIFIED } }),
        this.db.driver.count({ where: { verificationStatus: VerificationStatus.UNDER_REVIEW } }),
        this.db.vendor.count(),
        this.db.vendor.count({ where: { verificationStatus: VerificationStatus.VERIFIED } }),
        this.db.user.count(),
        this.db.requirement.count({
          where: { status: { in: ['POSTED', 'DISPATCHING', 'PARTIALLY_FULFILLED', 'FULFILLED', 'IN_PROGRESS'] } },
        }),
        this.db.trip.count({
          where: { status: { in: ['ASSIGNED', 'ARRIVED', 'IN_PROGRESS'] } },
        }),
        this.db.trip.count({ where: { status: 'COMPLETED' } }),
        this.db.settlement.count({ where: { status: 'PENDING' } }),
      ]);

      return {
        totalDrivers,
        verifiedDrivers,
        pendingDriversKyc,
        totalVendors,
        verifiedVendors,
        totalUsers,
        activeRequirements,
        activeTrips,
        completedTrips,
        pendingSettlements,
      };
    } catch (err: any) {
      this.logger.error(`Operational metrics aggregation failed: ${err?.message || err}`);
      throw err;
    }
  }

  /**
   * Authoritative 6-Section Document 1 Business Dashboard Aggregation.
   * Never swallows database failures into zero metrics.
   */
  async getBusinessDashboard(
    range?: string,
    startDate?: string,
    endDate?: string,
  ): Promise<BusinessDashboardResponse> {
    return buildBusinessDashboard(this.db, { range, startDate, endDate });
  }

  async listTripsLifecycle(query?: {
    status?: string;
    search?: string;
    fromDate?: string;
    toDate?: string;
    page?: number;
    limit?: number;
  }) {
    return listTripsWithLifecycle(this.db, query);
  }

  async getTripLifecycleDetail(tripId: string) {
    return getTripLifecycleDetail(this.db, tripId);
  }

  async getRequirementsOverview(query?: {
    status?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) {
    return getRequirementsOverview(this.db, query);
  }

  async getFrequencyCohorts() {
    return getFrequencyCohortReport(this.db);
  }

  async getCorporateIntelligence(tenantId: string) {
    return getCorporateIntelligence(this.db, tenantId);
  }

  async getVendorIntelligence(vendorId: string) {
    return getVendorIntelligence(this.db, vendorId);
  }

  async getFinanceEnterpriseSummary() {
    return getFinanceEnterpriseSummary(this.db);
  }

  /**
   * Get recent platform audit logs with optional filtering & diff snapshots.
   */
  async getAuditLogs(
    limitOrFilter:
      | number
      | {
        limit?: number;
        entityName?: string;
        actorRole?: string;
        from?: string;
        to?: string;
        search?: string;
      } = 50,
  ) {
    const opts =
      typeof limitOrFilter === 'number'
        ? { limit: limitOrFilter }
        : limitOrFilter || {};
    const take = Math.min(Math.max(Number(opts.limit || 50), 1), 500);
    const where: any = {};

    if (opts.entityName && opts.entityName !== 'ALL') {
      where.entityName = opts.entityName;
    }
    if (opts.actorRole && opts.actorRole !== 'ALL') {
      where.actorRole = opts.actorRole;
    }
    if (opts.from || opts.to) {
      where.createdAt = {};
      if (opts.from) {
        const dFrom = new Date(opts.from);
        if (!Number.isNaN(dFrom.getTime())) where.createdAt.gte = dFrom;
      }
      if (opts.to) {
        const dTo = new Date(opts.to);
        if (!Number.isNaN(dTo.getTime())) {
          dTo.setHours(23, 59, 59, 999);
          where.createdAt.lte = dTo;
        }
      }
    }
    if (opts.search?.trim()) {
      const q = opts.search.trim();
      where.OR = [
        { action: { contains: q, mode: 'insensitive' } },
        { entityName: { contains: q, mode: 'insensitive' } },
        { entityId: { contains: q, mode: 'insensitive' } },
      ];
    }

    try {
      const logs = await this.db.auditLog.findMany({
        where,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          actor: { select: { id: true, phone: true, role: true } },
        },
      });

      return logs.map((log: any) => ({
        id: log.id,
        actorId: log.actorId,
        actorPhone: log.actor?.phone,
        actorRole: log.actor?.role || log.actorRole,
        action: log.action,
        entityName: log.entityName,
        entityId: log.entityId,
        payload: log.payload,
        beforeState: log.beforeState ?? null,
        afterState: log.afterState ?? null,
        tenantId: log.tenantId ?? null,
        correlationId: log.correlationId ?? null,
        ipAddress: log.ipAddress,
        userAgent: log.userAgent ?? null,
        createdAt: log.createdAt.toISOString(),
      }));
    } catch (_) {
      return [];
    }
  }

  async listAppVersionConfigs() {
    return listAppVersionConfigs(this.db);
  }

  async listTripSosAlerts(status?: string, limit?: number) {
    return listTripSosAlerts(this.db, status, limit);
  }

  async acknowledgeTripSosAlert(id: string, adminId: string, notes?: string) {
    return acknowledgeTripSosAlert(this.db, this.audit, id, adminId, notes);
  }

  async resolveTripSosAlert(
    id: string,
    adminId: string,
    notes?: string,
    outcome?: 'RESOLVED' | 'FALSE_ALARM',
  ) {
    return resolveTripSosAlert(this.db, this.audit, id, adminId, notes, outcome);
  }

  async upsertAppVersionConfig(
    adminId: string,
    dto: {
      platform: string;
      latestVersionName: string;
      latestVersionCode: number;
      minSupportedVersionCode: number;
      forceUpdate?: boolean;
      releaseNotes?: string[];
      apkUrl?: string;
      playStoreUrl?: string;
      isActive?: boolean;
    },
  ) {
    return upsertAppVersionConfig(this.db, this.audit, adminId, dto);
  }

  /**
   * Get corridor demand density and route analytics.
   */
  async getCorridorAnalytics(_range?: string) {
    const requirements = await this.db.requirement.findMany({
      include: {
        trips: true,
      },
    });

    const routeMap = new Map<string, {
      route: string;
      vehicleClass: string;
      demands: number;
      fulfilled: number;
      totalFare: number;
    }>();

    for (const req of requirements) {
      const pickup = req.pickupAddress.split(',')[0].trim();
      const drop = req.dropAddress.split(',')[0].trim();
      const routeKey = `${pickup} ⇄ ${drop}`;

      const existing = routeMap.get(routeKey) || {
        route: routeKey,
        vehicleClass: req.vehicleType,
        demands: 0,
        fulfilled: 0,
        totalFare: 0,
      };

      existing.demands += req.quantity;
      existing.fulfilled += req.assignedQuantity;
      existing.totalFare += Number(req.totalAmount || 0);

      routeMap.set(routeKey, existing);
    }

    if (routeMap.size === 0) {
      return [];
    }

    return Array.from(routeMap.values()).map((c) => ({
      route: c.route,
      vehicleClass: c.vehicleClass,
      demands: c.demands,
      fulfilled: c.fulfilled,
      avgFare: c.demands > 0 ? Math.round(c.totalFare / c.demands) : 0,
      fulfillmentRate: c.demands > 0 ? Math.round((c.fulfilled / c.demands) * 1000) / 10 : 100,
    }));
  }

  /**
   * Get operational SLA telemetry and platform performance report.
   */
  async getOperationalReports() {
    try {
      const tripFrequencyStart = new Date();
      tripFrequencyStart.setUTCDate(tripFrequencyStart.getUTCDate() - 29);
      tripFrequencyStart.setUTCHours(0, 0, 0, 0);

      const [
        totalRequirements,
        fulfilledRequirements,
        totalTrips,
        completedTrips,
        activeDrivers,
        activeVendors,
        recentTripDates,
      ] = await Promise.all([
        this.db.requirement.count(),
        this.db.requirement.count({ where: { status: { in: ['FULFILLED', 'IN_PROGRESS', 'COMPLETED'] } } }),
        this.db.trip.count(),
        this.db.trip.count({ where: { status: 'COMPLETED' } }),
        this.db.driver.count({ where: { verificationStatus: 'VERIFIED' } }),
        this.db.vendor.count({ where: { verificationStatus: 'VERIFIED' } }),
        this.db.trip.findMany({
          where: { createdAt: { gte: tripFrequencyStart } },
          select: { createdAt: true },
        }),
      ]);
      const tripFrequencyByDate = new Map<string, number>();
      for (const trip of recentTripDates) {
        const date = trip.createdAt.toISOString().slice(0, 10);
        tripFrequencyByDate.set(date, (tripFrequencyByDate.get(date) ?? 0) + 1);
      }
      const tripFrequency = Array.from({ length: 30 }, (_, index) => {
        const date = new Date(tripFrequencyStart);
        date.setUTCDate(date.getUTCDate() + index);
        const dateKey = date.toISOString().slice(0, 10);
        return { date: dateKey, count: tripFrequencyByDate.get(dateKey) ?? 0 };
      });

      const fulfillmentRatePercent =
        totalRequirements > 0 ? Math.round((fulfilledRequirements / totalRequirements) * 1000) / 10 : 0;
      const fulfillmentRate = `${fulfillmentRatePercent}%`;

      const completed = await this.db.trip.findMany({
        where: { status: 'COMPLETED' },
        select: { totalDriverEarnings: true, driverRate: true },
      });

      const driverPayouts = completed.reduce((acc, t) => acc + (Number(t.totalDriverEarnings || t.driverRate) || 0), 0);

      // Compute live average driver response time from assignments
      const acceptedAssignments = await this.db.assignment.findMany({
        where: { status: 'CONFIRMED' },
        select: { createdAt: true, updatedAt: true },
        take: 20,
      });
      let avgDriverResponse = '0s';
      if (acceptedAssignments.length > 0) {
        const totalSecs = acceptedAssignments.reduce((acc, a) => {
          const diff = Math.max(1, Math.round((a.updatedAt.getTime() - a.createdAt.getTime()) / 1000));
          return acc + diff;
        }, 0);
        const avgSec = Math.round(totalSecs / acceptedAssignments.length);
        avgDriverResponse = avgSec >= 60 ? `${Math.round(avgSec / 60)}m` : `${avgSec}s`;
      }

      const tripCancellationRate =
        totalTrips > 0 ? `${Math.round(((totalTrips - completedTrips) / totalTrips) * 1000) / 10}%` : '0.0%';

      // Live category breakdown from requirements
      const reqGroup = await this.db.requirement.groupBy({
        by: ['vehicleType'],
        _count: { id: true },
      });
      const fulfilledReqGroup = await this.db.requirement.groupBy({
        by: ['vehicleType'],
        where: { status: { in: ['FULFILLED', 'IN_PROGRESS', 'COMPLETED'] } },
        _count: { id: true },
      });
      const fulfilledMap = new Map<string, number>();
      fulfilledReqGroup.forEach((g) => fulfilledMap.set(g.vehicleType, g._count.id));

      const categoryBreakdown = reqGroup.map((g) => {
        const demands = g._count.id;
        const fulfilled = fulfilledMap.get(g.vehicleType) || 0;
        const rate = demands > 0 ? Math.round((fulfilled / demands) * 100) : 0;
        return {
          category: g.vehicleType,
          rate,
          demands,
        };
      });

      // Live SLA telemetry calculations
      const approvedDrivers = await this.db.driver.findMany({
        where: { verificationStatus: 'VERIFIED' },
        select: { createdAt: true, updatedAt: true },
        take: 20,
      });
      let kycTurnaround = '0.0 Hours';
      if (approvedDrivers.length > 0) {
        const totalHours = approvedDrivers.reduce((acc, d) => {
          const diff = (d.updatedAt.getTime() - d.createdAt.getTime()) / (1000 * 60 * 60);
          return acc + Math.max(0.1, diff);
        }, 0);
        kycTurnaround = `${(totalHours / approvedDrivers.length).toFixed(1)} Hours`;
      }

      const settledPayouts = await this.db.settlement.findMany({
        where: { status: 'SETTLED' },
        select: { createdAt: true, updatedAt: true },
        take: 20,
      });
      let settlementTurnaround = '0.0 Hours';
      if (settledPayouts.length > 0) {
        const totalHours = settledPayouts.reduce((acc, s) => {
          const diff = (s.updatedAt.getTime() - s.createdAt.getTime()) / (1000 * 60 * 60);
          return acc + Math.max(0.1, diff);
        }, 0);
        settlementTurnaround = `${(totalHours / settledPayouts.length).toFixed(1)} Hours`;
      }

      const completedTripsList = await this.db.trip.findMany({
        where: { status: 'COMPLETED' },
        select: { startedAt: true, reportingTime: true },
        take: 50,
      });
      let onTimePickupRate = totalTrips > 0 ? '100.0%' : '100.0%';
      if (completedTripsList.length > 0) {
        const onTimeCount = completedTripsList.filter((t) => {
          if (!t.reportingTime || !t.startedAt) return true;
          const diffMins = (t.startedAt.getTime() - t.reportingTime.getTime()) / (1000 * 60);
          return diffMins <= 10;
        }).length;
        onTimePickupRate = `${((onTimeCount / completedTripsList.length) * 100).toFixed(1)}%`;
      }

      const cancelledNoShowTrips = await this.db.trip.count({
        where: { status: 'CANCELLED' },
      });
      const driverNoShowRate = totalTrips > 0 ? `${((cancelledNoShowTrips / totalTrips) * 100).toFixed(1)}%` : '0.0%';

      const corridorAnalytics = await this.getCorridorAnalytics().catch(() => []);

      return {
        totalRequirements,
        fulfilledRequirements,
        fulfillmentRatePercent,
        fulfillmentRate,
        totalDriverPayouts: driverPayouts,
        activeDrivers,
        activeVendors,
        averageTripRating: 5.0,
        avgDriverResponse,
        tripFrequency,
        tripCancellationRate,
        categoryBreakdown,
        slaHealth: [
          {
            metric: 'On-Time Pickup Reliability',
            value: onTimePickupRate,
            sla: 'Threshold: 92.0%',
            status: 'HEALTHY',
            desc: 'Vehicle arrives within ±10 mins of scheduled time',
          },
          {
            metric: 'Driver No-Show Guarantee',
            value: driverNoShowRate,
            sla: 'Threshold: < 1.5%',
            status: 'HEALTHY',
            desc: 'Cases where backup driver reassignment was auto-triggered',
          },
          {
            metric: 'KYC Document Verification SLA',
            value: kycTurnaround,
            sla: 'Threshold: < 6.0 Hours',
            status: 'HEALTHY',
            desc: 'Average turnaround from driver doc upload to approval',
          },
          {
            metric: 'Bank Settlement Payout Cycle',
            value: settlementTurnaround,
            sla: 'Threshold: < 24.0 Hours',
            status: 'HEALTHY',
            desc: 'Average time from withdrawal request to UTR dispatch',
          },
        ],
        corridors: corridorAnalytics,
      };
    } catch (err: any) {
      this.logger.warn(`Operational reports aggregation fallback: ${err.message}`);
      return {
        totalRequirements: 0,
        fulfilledRequirements: 0,
        fulfillmentRatePercent: 0,
        fulfillmentRate: '0.0%',
        totalDriverPayouts: 0,
        activeDrivers: 0,
        activeVendors: 0,
        averageTripRating: 5.0,
        avgDriverResponse: '0s',
        tripFrequency: [],
        tripCancellationRate: '0.0%',
        categoryBreakdown: [],
        slaHealth: [],
        corridors: [],
      };
    }
  }

  // ==========================================
  // FINANCE & ACCOUNTING CONTROL CORE
  // ==========================================

  private inferBankName(ifsc?: string | null): string {
    if (!ifsc || ifsc.length < 4) return 'Bank Account';
    const prefix = ifsc.substring(0, 4).toUpperCase();
    const bankMap: Record<string, string> = {
      HDFC: 'HDFC Bank',
      SBIN: 'State Bank of India',
      ICIC: 'ICICI Bank',
      UTIB: 'Axis Bank',
      KKBK: 'Kotak Mahindra Bank',
      PUNB: 'Punjab National Bank',
      BARB: 'Bank of Baroda',
      CNRB: 'Canara Bank',
      UBIN: 'Union Bank of India',
      BKID: 'Bank of India',
      IBKL: 'IDBI Bank',
      YESB: 'Yes Bank',
      INDB: 'IndusInd Bank',
    };
    return bankMap[prefix] || `${prefix} Bank`;
  }

  /**
   * Helper to build robust daily/weekly/monthly/quarterly/yearly buckets from actual records.
   */
  private buildRevenueTimeSeries(
    trips: any[],
    payments: any[],
    startDate: Date,
    endDate: Date,
  ) {
    const events: Array<{ date: Date; revenue: number; driverEarnings: number }> = [];

    for (const t of trips) {
      const d = t.completedAt ? new Date(t.completedAt) : new Date(t.createdAt);
      const snapshot = t.pricingSnapshot;
      const reqAmount = t.requirement?.totalAmount ? Number(t.requirement.totalAmount) : 0;
      const driverRate = Number(t.driverRate || 0);
      const toll = Number(t.tollCharges || 0);
      const parking = Number(t.parkingCharges || 0);

      let rev: number;
      let earn: number;

      if (snapshot) {
        rev = (snapshot.vendorPricePaise || 0) / 100;
        earn = (snapshot.driverPayoutPaise || 0) / 100;
      } else {
        const orderAmount = reqAmount > 0 ? reqAmount : driverRate;
        const payout = driverRate > 0 ? driverRate : reqAmount;
        earn = payout + toll + parking;
        rev = orderAmount + toll + parking;
      }
      if (t.totalDriverEarnings && Number(t.totalDriverEarnings) > 0) {
        earn = Number(t.totalDriverEarnings);
      }
      events.push({ date: d, revenue: rev, driverEarnings: earn });
    }

    for (const p of payments) {
      if (p.status === 'CAPTURED') {
        const d = new Date(p.createdAt);
        const amt = Number(p.amount || 0);
        events.push({ date: d, revenue: amt, driverEarnings: 0 });
      }
    }

    // 1. Daily Series (up to 30 days or day-by-day in range)
    const dailyMap = new Map<string, { label: string; revenue: number; driverEarnings: number; transactions: number }>();
    const daySpan = Math.min(30, Math.max(7, Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24))));

    for (let i = daySpan - 1; i >= 0; i--) {
      const dayDate = new Date(endDate.getTime() - i * 24 * 60 * 60 * 1000);
      const key = dayDate.toISOString().slice(0, 10);
      const label = dayDate.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
      dailyMap.set(key, { label, revenue: 0, driverEarnings: 0, transactions: 0 });
    }

    for (const ev of events) {
      const key = ev.date.toISOString().slice(0, 10);
      if (dailyMap.has(key)) {
        const item = dailyMap.get(key)!;
        item.revenue += ev.revenue;
        item.driverEarnings += ev.driverEarnings;
        item.transactions += 1;
      }
    }

    const daily = Array.from(dailyMap.entries()).map(([date, val]) => ({
      date,
      label: val.label,
      revenue: Math.round(val.revenue * 100) / 100,
      driverEarnings: Math.round(val.driverEarnings * 100) / 100,
      transactions: val.transactions,
    }));

    // 2. Weekly Series (Last 4-8 weeks)
    const weekly: any[] = [];
    for (let w = 4; w >= 1; w--) {
      const wLabel = `Week ${5 - w}`;
      const wStart = new Date(endDate.getTime() - w * 7 * 24 * 60 * 60 * 1000);
      const wEnd = new Date(endDate.getTime() - (w - 1) * 7 * 24 * 60 * 60 * 1000);
      let wRev = 0, wEarn = 0, wCount = 0;
      for (const ev of events) {
        if (ev.date >= wStart && ev.date <= wEnd) {
          wRev += ev.revenue;
          wEarn += ev.driverEarnings;
          wCount += 1;
        }
      }
      weekly.push({
        period: wLabel,
        label: `${wStart.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} - ${wEnd.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`,
        revenue: Math.round(wRev * 100) / 100,
        driverEarnings: Math.round(wEarn * 100) / 100,
        transactions: wCount,
      });
    }

    // 3. Monthly Series (Past 6 months)
    const monthly: any[] = [];
    const now = new Date();
    for (let m = 5; m >= 0; m--) {
      const mDate = new Date(now.getFullYear(), now.getMonth() - m, 1);
      const nextMDate = new Date(now.getFullYear(), now.getMonth() - m + 1, 1);
      const mLabel = mDate.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
      let mRev = 0, mEarn = 0, mCount = 0;
      for (const ev of events) {
        if (ev.date >= mDate && ev.date < nextMDate) {
          mRev += ev.revenue;
          mEarn += ev.driverEarnings;
          mCount += 1;
        }
      }
      monthly.push({
        month: mLabel,
        label: mLabel,
        revenue: Math.round(mRev * 100) / 100,
        driverEarnings: Math.round(mEarn * 100) / 100,
        transactions: mCount,
      });
    }

    // 4. Quarterly Series (Q1-Q4 current & past)
    const quarters = ['Q1 (Jan-Mar)', 'Q2 (Apr-Jun)', 'Q3 (Jul-Sep)', 'Q4 (Oct-Dec)'];
    const quarterly = quarters.map((qLabel, qIdx) => {
      const qStart = new Date(now.getFullYear(), qIdx * 3, 1);
      const qEnd = new Date(now.getFullYear(), (qIdx + 1) * 3, 0, 23, 59, 59);
      let qRev = 0, qEarn = 0, qCount = 0;
      for (const ev of events) {
        if (ev.date >= qStart && ev.date <= qEnd) {
          qRev += ev.revenue;
          qEarn += ev.driverEarnings;
          qCount += 1;
        }
      }
      return {
        quarter: qLabel,
        label: `${qLabel} ${now.getFullYear()}`,
        revenue: Math.round(qRev * 100) / 100,
        driverEarnings: Math.round(qEarn * 100) / 100,
        transactions: qCount,
      };
    });

    // 5. Yearly Series (Current and past 2 years)
    const yearly = [now.getFullYear() - 1, now.getFullYear()].map((yr) => {
      const yStart = new Date(yr, 0, 1);
      const yEnd = new Date(yr, 11, 31, 23, 59, 59);
      let yRev = 0, yEarn = 0, yCount = 0;
      for (const ev of events) {
        if (ev.date >= yStart && ev.date <= yEnd) {
          yRev += ev.revenue;
          yEarn += ev.driverEarnings;
          yCount += 1;
        }
      }
      return {
        year: String(yr),
        label: `FY ${yr}`,
        revenue: Math.round(yRev * 100) / 100,
        driverEarnings: Math.round(yEarn * 100) / 100,
        transactions: yCount,
      };
    });

    return { daily, weekly, monthly, quarterly, yearly };
  }

  async getTripFrequencyReport(yearInput?: string, monthInput?: string, dayInput?: string) {
    const now = new Date();
    const year = yearInput === undefined ? now.getUTCFullYear() : Number(yearInput);
    const month = monthInput === undefined ? now.getUTCMonth() + 1 : Number(monthInput);

    if (
      (yearInput !== undefined && !/^\d{1,4}$/.test(yearInput)) ||
      !Number.isInteger(year) ||
      year < 1 ||
      year > 9999 ||
      (monthInput !== undefined && !/^\d{1,2}$/.test(monthInput)) ||
      !Number.isInteger(month) ||
      month < 1 ||
      month > 12
    ) {
      throw new BadRequestException('A valid year and month are required.');
    }

    const indiaOffsetMs = 5.5 * 60 * 60 * 1000;
    const calendarMonthStart = new Date(0);
    calendarMonthStart.setUTCFullYear(year, month - 1, 1);
    calendarMonthStart.setUTCHours(0, 0, 0, 0);
    const calendarMonthEnd = new Date(calendarMonthStart);
    calendarMonthEnd.setUTCMonth(calendarMonthEnd.getUTCMonth() + 1);
    const monthStart = new Date(calendarMonthStart.getTime() - indiaOffsetMs);
    const monthEnd = new Date(calendarMonthEnd.getTime() - indiaOffsetMs);
    const monthWhere = { createdAt: { gte: monthStart, lt: monthEnd } };

    let selectedDay: string | null = null;
    let selectedDayWhere: { createdAt: { gte: Date; lt: Date } } | undefined;
    if (dayInput !== undefined) {
      const day = Number(dayInput);
      const daysInMonth = new Date(calendarMonthEnd.getTime() - 24 * 60 * 60 * 1000).getUTCDate();
      if (!/^\d{1,2}$/.test(dayInput) || !Number.isInteger(day) || day < 1 || day > daysInMonth) {
        throw new BadRequestException('The selected day is not valid for this month.');
      }
      const dayStart = new Date(calendarMonthStart);
      dayStart.setUTCDate(day);
      dayStart.setTime(dayStart.getTime() - indiaOffsetMs);
      const dayEnd = new Date(dayStart);
      dayEnd.setUTCDate(dayEnd.getUTCDate() + 1);
      selectedDay = `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day
        .toString()
        .padStart(2, '0')}`;
      selectedDayWhere = { createdAt: { gte: dayStart, lt: dayEnd } };
    }

    const [tripsInMonth, statuses, selectedDayTotal, selectedDayTrips] = await Promise.all([
      this.db.trip.findMany({
        where: monthWhere,
        select: { createdAt: true },
      }),
      this.db.trip.groupBy({
        by: ['status'],
        where: monthWhere,
        _count: { _all: true },
      }),
      selectedDayWhere ? this.db.trip.count({ where: selectedDayWhere }) : Promise.resolve(null),
      selectedDayWhere
        ? this.db.trip.findMany({
          where: selectedDayWhere,
          select: {
            id: true,
            status: true,
            createdAt: true,
            vehicleType: true,
            pickupAddress: true,
            dropAddress: true,
            driver: { select: { fullName: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 100,
        })
        : Promise.resolve(null),
    ]);

    const countsByDate = new Map<string, number>();
    for (const trip of tripsInMonth) {
      const date = new Date(trip.createdAt.getTime() + indiaOffsetMs).toISOString().slice(0, 10);
      countsByDate.set(date, (countsByDate.get(date) ?? 0) + 1);
    }

    const daysInMonth = new Date(calendarMonthEnd.getTime() - 24 * 60 * 60 * 1000).getUTCDate();
    const dailyTrips = Array.from({ length: daysInMonth }, (_, index) => {
      const date = new Date(calendarMonthStart);
      date.setUTCDate(index + 1);
      const dateKey = date.toISOString().slice(0, 10);
      return { date: dateKey, count: countsByDate.get(dateKey) ?? 0 };
    });

    return {
      year,
      month,
      totalTrips: tripsInMonth.length,
      dailyTrips,
      statusBreakdown: statuses.map((item) => ({ status: item.status, count: item._count._all })),
      selectedDay,
      selectedDayTotal,
      selectedDayTrips:
        selectedDayTrips?.map((trip) => ({
          ...trip,
          createdAt: trip.createdAt.toISOString(),
        })) ?? null,
    };
  }

  async getWeeklyTripFrequencyReport(weekStartInput: string, dayInput?: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStartInput)) {
      throw new BadRequestException('A valid Monday week-start date is required.');
    }

    const [year, month, day] = weekStartInput.split('-').map(Number);
    const weekStart = new Date(0);
    weekStart.setUTCFullYear(year, month - 1, day);
    weekStart.setUTCHours(0, 0, 0, 0);
    if (
      weekStart.getUTCFullYear() !== year ||
      weekStart.getUTCMonth() !== month - 1 ||
      weekStart.getUTCDate() !== day ||
      weekStart.getUTCDay() !== 1
    ) {
      throw new BadRequestException('The week-start date must be a valid Monday.');
    }
    const weekEnd = new Date(weekStart);
    weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);
    const weekWhere = { createdAt: { gte: weekStart, lt: weekEnd } };

    let selectedDay: string | null = null;
    let selectedDayWhere: { createdAt: { gte: Date; lt: Date } } | undefined;
    if (dayInput !== undefined) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dayInput)) {
        throw new BadRequestException('The selected date must be a valid date in the selected week.');
      }
      const [dayYear, dayMonth, dayOfMonth] = dayInput.split('-').map(Number);
      const dayStart = new Date(0);
      dayStart.setUTCFullYear(dayYear, dayMonth - 1, dayOfMonth);
      dayStart.setUTCHours(0, 0, 0, 0);
      if (
        dayStart.getUTCFullYear() !== dayYear ||
        dayStart.getUTCMonth() !== dayMonth - 1 ||
        dayStart.getUTCDate() !== dayOfMonth ||
        dayStart < weekStart ||
        dayStart >= weekEnd
      ) {
        throw new BadRequestException('The selected date must be a valid date in the selected week.');
      }
      const dayEnd = new Date(dayStart);
      dayEnd.setUTCDate(dayEnd.getUTCDate() + 1);
      selectedDay = dayInput;
      selectedDayWhere = { createdAt: { gte: dayStart, lt: dayEnd } };
    }

    const [tripsInWeek, statuses, selectedDayTotal, selectedDayTrips] = await Promise.all([
      this.db.trip.findMany({
        where: weekWhere,
        select: { createdAt: true },
      }),
      this.db.trip.groupBy({
        by: ['status'],
        where: weekWhere,
        _count: { _all: true },
      }),
      selectedDayWhere ? this.db.trip.count({ where: selectedDayWhere }) : Promise.resolve(null),
      selectedDayWhere
        ? this.db.trip.findMany({
          where: selectedDayWhere,
          select: {
            id: true,
            status: true,
            createdAt: true,
            vehicleType: true,
            pickupAddress: true,
            dropAddress: true,
            driver: { select: { fullName: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 100,
        })
        : Promise.resolve(null),
    ]);

    const countsByDate = new Map<string, number>();
    for (const trip of tripsInWeek) {
      const date = trip.createdAt.toISOString().slice(0, 10);
      countsByDate.set(date, (countsByDate.get(date) ?? 0) + 1);
    }
    const dailyTrips = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(weekStart);
      date.setUTCDate(date.getUTCDate() + index);
      const dateKey = date.toISOString().slice(0, 10);
      return { date: dateKey, count: countsByDate.get(dateKey) ?? 0 };
    });

    return {
      year,
      month,
      weekStart: weekStart.toISOString().slice(0, 10),
      weekEnd: new Date(weekEnd.getTime() - 1).toISOString().slice(0, 10),
      totalTrips: tripsInWeek.length,
      dailyTrips,
      statusBreakdown: statuses.map((item) => ({ status: item.status, count: item._count._all })),
      selectedDay,
      selectedDayTotal,
      selectedDayTrips:
        selectedDayTrips?.map((trip) => ({
          ...trip,
          createdAt: trip.createdAt.toISOString(),
        })) ?? null,
    };
  }

  private parseCompanyFilter(
    companyId?: string,
    companyType?: string,
  ): { entityId: string; companyType?: 'VENDOR' | 'CORPORATE_TENANT' } | null {
    const rawId = companyId?.trim();
    if (!rawId || rawId.toUpperCase() === 'ALL') {
      return null;
    }

    if (rawId.startsWith('VENDOR:')) {
      const entityId = rawId.slice('VENDOR:'.length).trim();
      return entityId ? { entityId, companyType: 'VENDOR' } : null;
    }

    if (rawId.startsWith('CORPORATE_TENANT:')) {
      const entityId = rawId.slice('CORPORATE_TENANT:'.length).trim();
      return entityId ? { entityId, companyType: 'CORPORATE_TENANT' } : null;
    }

    const normalizedType = companyType?.trim().toUpperCase();
    if (normalizedType === 'VENDOR' || normalizedType === 'CORPORATE_TENANT') {
      return { entityId: rawId, companyType: normalizedType };
    }

    return { entityId: rawId };
  }

  async getFinancialCompanies() {
    const [vendors, corporateTenants] = await Promise.all([
      this.db.vendor.findMany({
        select: { id: true, organizationName: true, fullName: true },
      }),
      this.db.corporateTenant?.findMany
        ? this.db.corporateTenant.findMany({
          select: { id: true, name: true, legalEntityName: true, code: true },
        })
        : Promise.resolve([]),
    ]);

    const vendorItems = (vendors || [])
      .map((vendor: any) => {
        const name = (
          vendor.organizationName?.trim() ||
          sanitizeRealName(vendor.fullName) ||
          vendor.fullName?.trim() ||
          ''
        ).trim();
        if (!name) return null;
        return {
          id: `VENDOR:${vendor.id}`,
          entityId: vendor.id,
          companyType: 'VENDOR' as const,
          name,
          code: null,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    const tenantItems = (corporateTenants || [])
      .map((tenant: any) => {
        const name = (tenant.name?.trim() || tenant.legalEntityName?.trim() || '').trim();
        if (!name) return null;
        return {
          id: `CORPORATE_TENANT:${tenant.id}`,
          entityId: tenant.id,
          companyType: 'CORPORATE_TENANT' as const,
          name,
          code: tenant.code ?? null,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    return [...vendorItems, ...tenantItems].sort((a, b) =>
      a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }),
    );
  }

  private formatDailyFinancialReport(params: {
    date: string;
    grossBookingValue: number;
    expenditure: number;
    activeEscrowHoldValue: number;
    capturedPaymentCount: number;
    settledPayoutCount: number;
    activeEscrowHoldCount: number;
  }) {
    const roundMoney = (val: number) => Math.round(val * 100) / 100;
    const grossBookingValue = roundMoney(params.grossBookingValue);
    const expenditure = roundMoney(params.expenditure);
    const activeEscrowHoldValue = roundMoney(params.activeEscrowHoldValue);

    return {
      date: params.date,
      currency: 'INR',
      grossBookingValue,
      expenditure,
      activeEscrowHoldValue,
      capturedPaymentCount: params.capturedPaymentCount,
      settledPayoutCount: params.settledPayoutCount,
      activeEscrowHoldCount: params.activeEscrowHoldCount,
    };
  }

  async getDailyFinancialReport(dateInput: string, companyId?: string, companyType?: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
      throw new BadRequestException('A valid report date is required.');
    }

    const [year, month, day] = dateInput.split('-').map(Number);
    const utcDate = new Date(0);
    utcDate.setUTCFullYear(year, month - 1, day);
    utcDate.setUTCHours(0, 0, 0, 0);
    if (
      year < 1 ||
      utcDate.getUTCFullYear() !== year ||
      utcDate.getUTCMonth() !== month - 1 ||
      utcDate.getUTCDate() !== day
    ) {
      throw new BadRequestException('A valid report date is required.');
    }

    const indiaOffsetMinutes = 5 * 60 + 30;
    const dayStart = new Date(utcDate.getTime() - indiaOffsetMinutes * 60 * 1000);
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

    const parsedCompany = this.parseCompanyFilter(companyId, companyType);
    let resolvedCompanyType = parsedCompany?.companyType;

    if (parsedCompany && !resolvedCompanyType) {
      const [vendorMatch, tenantMatch] = await Promise.all([
        this.db.vendor.findUnique({ where: { id: parsedCompany.entityId }, select: { id: true } }),
        this.db.corporateTenant?.findUnique
          ? this.db.corporateTenant.findUnique({ where: { id: parsedCompany.entityId }, select: { id: true } })
          : Promise.resolve(null),
      ]);
      if (vendorMatch) {
        resolvedCompanyType = 'VENDOR';
      } else if (tenantMatch) {
        resolvedCompanyType = 'CORPORATE_TENANT';
      } else {
        throw new NotFoundException('Selected company not found.');
      }
    }

    if (parsedCompany && resolvedCompanyType === 'CORPORATE_TENANT') {
      const tenantId = parsedCompany.entityId;
      const [paidInvoices, tenantEarnings] = await Promise.all([
        this.db.corporateInvoice?.findMany
          ? this.db.corporateInvoice.findMany({
            where: {
              tenantId,
              status: 'PAID',
              updatedAt: { gte: dayStart, lt: dayEnd },
            },
            select: { totalAmountPaise: true },
          })
          : Promise.resolve([]),
        this.db.corporateDriverEarning?.findMany
          ? this.db.corporateDriverEarning.findMany({
            where: {
              route: { tenantId },
              payoutStatus: 'PAID',
            },
            select: { id: true, totalEarnedPaise: true },
          })
          : Promise.resolve([]),
      ]);

      const tenantEarningMap = new Map<string, number>(
        tenantEarnings.map((entry: any) => [entry.id, Number(entry.totalEarnedPaise || 0)]),
      );
      const tenantEarningIds = [...tenantEarningMap.keys()];

      const paidCorporatePayouts =
        tenantEarningIds.length > 0 && this.db.corporatePayout?.findMany
          ? await this.db.corporatePayout.findMany({
            where: {
              status: 'PAID',
              kind: 'PAYOUT',
              paidAt: { gte: dayStart, lt: dayEnd },
              earningIds: { hasSome: tenantEarningIds },
            },
            select: { netPaise: true, grossPaise: true, earningIds: true },
          })
          : [];

      const grossBookingValue = paidInvoices.reduce(
        (total: number, inv: any) => total + Number(inv.totalAmountPaise || 0) / 100,
        0,
      );
      const expenditure = paidCorporatePayouts.reduce((total: number, payout: any) => {
        const earningIds: string[] = Array.isArray(payout.earningIds) ? payout.earningIds : [];
        const netRupees = Number(payout.netPaise || 0) / 100;
        if (earningIds.length === 0 || earningIds.every((id) => tenantEarningMap.has(id))) {
          return total + netRupees;
        }
        const grossPaise = Number(payout.grossPaise || 0);
        if (grossPaise <= 0) {
          return total + netRupees;
        }
        const tenantGrossPaise = earningIds.reduce(
          (sum, id) => sum + (tenantEarningMap.get(id) ?? 0),
          0,
        );
        return total + netRupees * (tenantGrossPaise / grossPaise);
      }, 0);

      return this.formatDailyFinancialReport({
        date: dateInput,
        grossBookingValue,
        expenditure,
        activeEscrowHoldValue: 0,
        capturedPaymentCount: paidInvoices.length,
        settledPayoutCount: paidCorporatePayouts.length,
        activeEscrowHoldCount: 0,
      });
    }

    if (parsedCompany && resolvedCompanyType === 'VENDOR') {
      const vendorId = parsedCompany.entityId;
      const [capturedPayments, vendorTripDrivers, activeEscrowHolds] = await Promise.all([
        this.db.payment.findMany({
          where: { vendorId, status: 'CAPTURED', updatedAt: { gte: dayStart, lt: dayEnd } },
          select: { amount: true },
        }),
        this.db.trip.findMany({
          where: { vendorId },
          distinct: ['driverId'],
          select: { driverId: true },
        }),
        this.db.payment.findMany({
          where: {
            vendorId,
            status: { in: ['AUTHORIZED', 'PENDING'] },
            createdAt: { gte: dayStart, lt: dayEnd },
          },
          select: { amount: true },
        }),
      ]);

      const vendorDriverIds = [
        ...new Set(vendorTripDrivers.map((row: any) => row.driverId).filter(Boolean)),
      ];
      const settledPayouts =
        vendorDriverIds.length > 0
          ? await this.db.settlement.findMany({
            where: {
              status: 'SETTLED',
              driverId: { in: vendorDriverIds },
              processedAt: { gte: dayStart, lt: dayEnd },
            },
            select: { amount: true },
          })
          : [];

      return this.formatDailyFinancialReport({
        date: dateInput,
        grossBookingValue: capturedPayments.reduce((total: number, payment: any) => total + Number(payment.amount), 0),
        expenditure: settledPayouts.reduce((total: number, payout: any) => total + Number(payout.amount), 0),
        activeEscrowHoldValue: activeEscrowHolds.reduce((total: number, payment: any) => total + Number(payment.amount), 0),
        capturedPaymentCount: capturedPayments.length,
        settledPayoutCount: settledPayouts.length,
        activeEscrowHoldCount: activeEscrowHolds.length,
      });
    }

    const [
      capturedPayments,
      settledPayouts,
      activeEscrowHolds,
      paidCorporateInvoices,
      paidCorporatePayouts,
    ] = await Promise.all([
      this.db.payment.findMany({
        where: { status: 'CAPTURED', updatedAt: { gte: dayStart, lt: dayEnd } },
        select: { amount: true },
      }),
      this.db.settlement.findMany({
        where: { status: 'SETTLED', processedAt: { gte: dayStart, lt: dayEnd } },
        select: { amount: true },
      }),
      this.db.payment.findMany({
        where: {
          status: { in: ['AUTHORIZED', 'PENDING'] },
          createdAt: { gte: dayStart, lt: dayEnd },
        },
        select: { amount: true },
      }),
      this.db.corporateInvoice?.findMany
        ? this.db.corporateInvoice.findMany({
          where: {
            status: 'PAID',
            updatedAt: { gte: dayStart, lt: dayEnd },
          },
          select: { totalAmountPaise: true },
        })
        : Promise.resolve([]),
      this.db.corporatePayout?.findMany
        ? this.db.corporatePayout.findMany({
          where: {
            status: 'PAID',
            kind: 'PAYOUT',
            paidAt: { gte: dayStart, lt: dayEnd },
          },
          select: { netPaise: true },
        })
        : Promise.resolve([]),
    ]);

    return this.formatDailyFinancialReport({
      date: dateInput,
      grossBookingValue:
        capturedPayments.reduce((total: number, payment: any) => total + Number(payment.amount), 0) +
        paidCorporateInvoices.reduce(
          (total: number, inv: any) => total + Number(inv.totalAmountPaise || 0) / 100,
          0,
        ),
      expenditure:
        settledPayouts.reduce((total: number, payout: any) => total + Number(payout.amount), 0) +
        paidCorporatePayouts.reduce(
          (total: number, payout: any) => total + Number(payout.netPaise || 0) / 100,
          0,
        ),
      activeEscrowHoldValue: activeEscrowHolds.reduce((total: number, payment: any) => total + Number(payment.amount), 0),
      capturedPaymentCount: capturedPayments.length + paidCorporateInvoices.length,
      settledPayoutCount: settledPayouts.length + paidCorporatePayouts.length,
      activeEscrowHoldCount: activeEscrowHolds.length,
    });
  }

  private parseIstBoundary(dateInput: string, endOfDay: boolean): Date {
    const trimmed = dateInput.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const [y, m, d] = trimmed.split('-').map(Number);
      const indiaOffsetMs = 5.5 * 60 * 60 * 1000;
      const utcMs = Date.UTC(
        y,
        (m || 1) - 1,
        d || 1,
        endOfDay ? 23 : 0,
        endOfDay ? 59 : 0,
        endOfDay ? 59 : 0,
        endOfDay ? 999 : 0,
      );
      return new Date(utcMs - indiaOffsetMs);
    }
    return new Date(trimmed);
  }

  /**
   * Main Finance Dashboard Aggregator.
   * Pulls actual live data from Postgres DB: trips, payments, settlements, drivers, requirements, policy.
   */
  async getFinanceDashboard(range = '30D', customStart?: string, customEnd?: string) {
    const now = new Date();
    let startDate: Date;
    let endDate = now;

    if (range === '7D') {
      startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    } else if (range === '30D') {
      startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    } else if (range === 'THIS_MONTH') {
      startDate = new Date(now.getFullYear(), now.getMonth(), 1);
    } else if (range === 'LAST_MONTH') {
      startDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      endDate = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    } else if (range === '90D') {
      startDate = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    } else if (range === '1Y') {
      startDate = new Date(now.getFullYear(), 0, 1);
    } else if (range === 'CUSTOM' && customStart) {
      startDate = this.parseIstBoundary(customStart, false);
      if (customEnd) endDate = this.parseIstBoundary(customEnd, true);
    } else {
      startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    }

    try {
      // 1. Fetch completed trips in date range
      const completedTrips = await this.db.trip.findMany({
        where: {
          status: 'COMPLETED',
          completedAt: {
            gte: startDate,
            lte: endDate,
          },
        },
        include: {
          requirement: {
            include: {
              vendor: {
                include: { user: true },
              },
            },
          },
          driver: {
            include: { user: true },
          },
          pricingSnapshot: true,
        },
        orderBy: { completedAt: 'desc' },
      });

      // 2. Fetch customer payments in date range
      const payments = await this.db.payment.findMany({
        where: {
          createdAt: {
            gte: startDate,
            lte: endDate,
          },
        },
        include: {
          vendor: true,
          requirement: true,
        },
        orderBy: { createdAt: 'desc' },
      });

      // 3. Fetch settlements in date range
      const settlements = await this.db.settlement.findMany({
        where: {
          createdAt: {
            gte: startDate,
            lte: endDate,
          },
        },
        include: {
          driver: {
            include: { user: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      });
      const outstandingSettlementRequests = await this.db.settlement.aggregate({
        where: { status: { in: ['PENDING', 'PROCESSING'] } },
        _sum: { amount: true },
      });

      // 4. Fetch all drivers with completed trips and settlements
      const allDrivers = await this.db.driver.findMany({
        include: {
          user: true,
          trips: {
            where: { status: 'COMPLETED' },
            select: {
              id: true,
              totalDriverEarnings: true,
              driverRate: true,
              completedAt: true,
              tollCharges: true,
              parkingCharges: true,
              pricingSnapshot: true,
            },
          },
          settlements: {
            select: {
              id: true,
              amount: true,
              status: true,
              processedAt: true,
              createdAt: true,
            },
          },
        },
      });

      // 5. Aggregate trip transactions
      let totalTripRevenue = 0;
      let totalTripDriverEarnings = 0;

      const unifiedTransactions: any[] = [];
      const vehicleBreakdownMap: Record<string, { revenue: number; count: number }> = {};

      for (const t of completedTrips) {
        const pricingSnapshot = t.pricingSnapshot;
        const reqAmount = t.requirement?.totalAmount ? Number(t.requirement.totalAmount) : 0;
        const driverRate = Number(t.driverRate || 0);
        const toll = Number(t.tollCharges || 0);
        const parking = Number(t.parkingCharges || 0);

        let orderAmount = 0;
        let driverEarnings = 0;

        if (pricingSnapshot) {
          orderAmount = (pricingSnapshot.vendorPricePaise || 0) / 100;
          driverEarnings = (pricingSnapshot.driverPayoutPaise || 0) / 100;
        } else {
          const orderFare = reqAmount > 0 ? reqAmount : driverRate;
          const driverPayout = driverRate > 0 ? driverRate : reqAmount;
          driverEarnings = driverPayout + toll + parking;
          orderAmount = orderFare + toll + parking;
        }

        if (t.totalDriverEarnings && Number(t.totalDriverEarnings) > 0) {
          driverEarnings = Number(t.totalDriverEarnings);
        }

        totalTripRevenue += orderAmount;
        totalTripDriverEarnings += driverEarnings;

        const vType = t.vehicleType || '';
        if (!vehicleBreakdownMap[vType]) {
          vehicleBreakdownMap[vType] = { revenue: 0, count: 0 };
        }
        vehicleBreakdownMap[vType].revenue += orderAmount;
        vehicleBreakdownMap[vType].count += 1;

        const customerName =
          t.requirement?.vendor?.organizationName || t.requirement?.vendor?.fullName || 'Enterprise Client';
        const driverName = t.driver?.fullName || t.driver?.user?.fullName || 'Driver';

        unifiedTransactions.push({
          id: t.id,
          transactionId: `TXN-${t.id.slice(0, 8).toUpperCase()}`,
          orderId: t.requirementId
            ? `ORD-${t.requirementId.slice(0, 8).toUpperCase()}`
            : `TRP-${t.id.slice(0, 8).toUpperCase()}`,
          tripId: t.id,
          driverId: t.driverId,
          driverName,
          driverPhone: t.driver?.phone || t.driver?.user?.phone || '—',
          customerName,
          customerId: t.vendorId,
          totalOrderAmount: Math.round(orderAmount * 100) / 100,
          driverEarnings: Math.round(driverEarnings * 100) / 100,
          paymentStatus: 'PAID',
          paymentMethod: 'ESCROW',
          transactionDate: (t.completedAt || t.createdAt).toISOString(),
          vehicleType: t.vehicleType,
          pickupCity: t.pickupAddress?.split(',').pop()?.trim() || '—',
          dropCity: t.dropAddress?.split(',').pop()?.trim() || '—',
        });
      }

      // 6. Aggregate payment records
      let totalPaymentVolume = 0;
      let totalRefunds = 0;
      for (const p of payments) {
        const amt = Number(p.amount || 0);
        if (p.status === 'REFUNDED') {
          totalRefunds += amt;
        } else if (p.status === 'CAPTURED') {
          totalPaymentVolume += amt;
        }
      }

      // 7. Aggregate settlements
      let totalAmountPaidToDrivers = 0;
      let pendingSettlementVolume = 0;
      const formattedSettlements: any[] = [];

      for (const s of settlements) {
        const amt = Number(s.amount || 0);
        if (s.status === 'SETTLED') {
          totalAmountPaidToDrivers += amt;
        } else if (s.status === 'PENDING' || s.status === 'PROCESSING') {
          pendingSettlementVolume += amt;
        }

        const kyc = (s.driver?.kycDocuments as any) || {};
        formattedSettlements.push({
          id: s.id,
          settlementId: `SET-${s.id.slice(0, 8).toUpperCase()}`,
          driverId: s.driverId,
          driverName: s.driver?.fullName || s.driver?.user?.fullName || 'Driver',
          amount: amt,
          status: s.status,
          bankAccountName: s.bankAccountName || kyc.bankAccountName || s.driver?.fullName || '—',
          bankAccountNumber: s.bankAccountNumber
            ? `••••${s.bankAccountNumber.slice(-4)}`
            : kyc.bankAccountNumber
              ? `••••${kyc.bankAccountNumber.slice(-4)}`
              : '—',
          bankIfsc: s.bankIfsc || kyc.bankIfsc || '—',
          bankName: this.inferBankName(s.bankIfsc || kyc.bankIfsc),
          transactionRef: s.transactionRef || '—',
          requestedDate: s.createdAt.toISOString(),
          processedDate: s.processedAt ? s.processedAt.toISOString() : undefined,
        });
      }

      // 8. Driver Roster Aggregations
      let totalDriverWalletBalances = 0;
      const driverList: any[] = [];

      for (const d of allDrivers) {
        const dWallet = Math.max(0, Number(d.walletBalance || 0));
        totalDriverWalletBalances += dWallet;

        let dTotalEarned = 0;

        for (const dt of d.trips) {
          const dtEarn = Number(dt.totalDriverEarnings || 0);
          const dtRate = Number(dt.driverRate || 0);
          const earned = dtEarn > 0 ? dtEarn : dtRate;
          dTotalEarned += earned;
        }

        let dAmountPaid = 0;
        for (const ds of d.settlements) {
          if (ds.status === 'SETTLED') {
            dAmountPaid += Number(ds.amount || 0);
          }
        }

        const kyc = (d.kycDocuments as any) || {};
        driverList.push({
          driverId: d.id,
          driverName: d.fullName || d.user?.fullName || 'Driver',
          driverPhone: d.phone || d.user?.phone || '—',
          vehicleType: d.vehicleType || '',
          vehiclePlate: d.vehiclePlate || '—',
          tripsCompleted: d.trips.length,
          totalEarnings: Math.round(dTotalEarned * 100) / 100,
          amountPaid: Math.round(dAmountPaid * 100) / 100,
          pendingBalance: Math.round(dWallet * 100) / 100,
          bankAccountName: kyc.bankAccountName || d.fullName || '—',
          bankAccountNumber: kyc.bankAccountNumber ? `••••${kyc.bankAccountNumber.slice(-4)}` : '—',
          bankIfsc: kyc.bankIfsc || '—',
        });
      }

      driverList.sort((a, b) => b.totalEarnings - a.totalEarnings);

      const pendingDriverPayments = pendingSettlementVolume + totalDriverWalletBalances;
      const totalTransactions = completedTrips.length + payments.filter((p) => p.status === 'CAPTURED').length;
      const totalRevenue = totalTripRevenue > 0 ? totalTripRevenue : totalPaymentVolume;

      const revenueAnalytics = this.buildRevenueTimeSeries(completedTrips, payments, startDate, endDate);

      const revenueBreakdown = Object.entries(vehicleBreakdownMap).map(([category, info]) => ({
        category,
        revenue: Math.round(info.revenue * 100) / 100,
        count: info.count,
        percentage: totalRevenue > 0 ? Math.round((info.revenue / totalRevenue) * 100) : 0,
      }));

      const refundsList: any[] = payments
        .filter((p) => p.status === 'REFUNDED')
        .map((p) => ({
          id: p.id,
          transactionRef: p.transactionRef || `REF-${p.id.slice(0, 8).toUpperCase()}`,
          orderId: p.requirementId
            ? `ORD-${p.requirementId.slice(0, 8).toUpperCase()}`
            : `PAY-${p.id.slice(0, 8).toUpperCase()}`,
          customerName: p.vendor?.organizationName || p.vendor?.fullName || 'Enterprise Client',
          amount: Number(p.amount || 0),
          reason: 'Client Cancellation / SLA Adjustment',
          status: 'REFUNDED',
          date: p.createdAt.toISOString(),
        }));

      return {
        isEmpty: totalTransactions === 0,
        range,
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        metrics: {
          totalRevenue: Math.round(totalRevenue * 100) / 100,
          totalPaidToDrivers: Math.round(totalAmountPaidToDrivers * 100) / 100,
          pendingDriverPayments: Math.round(pendingDriverPayments * 100) / 100,
          pendingSettlementRequests: Number(outstandingSettlementRequests._sum.amount || 0),
          totalTransactions,
          totalRefunds: Math.round(totalRefunds * 100) / 100,
        },
        revenueAnalytics,
        driverSummary: {
          totalDriverEarnings: Math.round(totalTripDriverEarnings * 100) / 100,
          amountPaidToDrivers: Math.round(totalAmountPaidToDrivers * 100) / 100,
          pendingDriverPayments: Math.round(pendingDriverPayments * 100) / 100,
          drivers: driverList,
        },
        transactions: unifiedTransactions,
        settlements: formattedSettlements,
        refunds: refundsList,
        revenueBreakdown,
      };
    } catch (err: unknown) {
      this.logger.warn(
        `Finance dashboard aggregation failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw err;
    }
  }

  /**
   * Cancellation charge analytics: per-trip breakdown of what was charged to the vendor,
   * the driver/fleet share, refunds, and the AdhocX platform profit.
   */
  async getCancellationCharges(range = '30D', customStart?: string, customEnd?: string) {
    const now = new Date();
    let startDate: Date;
    let endDate = now;

    if (range === '7D') {
      startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    } else if (range === 'THIS_MONTH') {
      startDate = new Date(now.getFullYear(), now.getMonth(), 1);
    } else if (range === 'LAST_MONTH') {
      startDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      endDate = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    } else if (range === '90D') {
      startDate = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    } else if (range === '1Y') {
      startDate = new Date(now.getFullYear(), 0, 1);
    } else if (range === 'CUSTOM' && customStart) {
      startDate = this.parseIstBoundary(customStart, false);
      if (customEnd) endDate = this.parseIstBoundary(customEnd, true);
    } else {
      startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    }

    const cancelledTrips = await this.db.trip.findMany({
      where: {
        status: 'CANCELLED',
        cancelledAt: { gte: startDate, lte: endDate },
      },
      include: {
        requirement: { include: { vendor: { include: { user: true } } } },
        driver: { include: { user: true } },
      },
      orderBy: { cancelledAt: 'desc' },
      take: 200,
    });
    const tripIds = cancelledTrips.map((trip: any) => trip.id);
    const [events, compensationEntries] = await Promise.all([
      tripIds.length
        ? this.db.tripEvent.findMany({
          where: { eventType: 'TRIP_CANCELLED', tripId: { in: tripIds } },
          orderBy: { createdAt: 'desc' },
        })
        : Promise.resolve([]),
      tripIds.length
        ? this.db.ledgerEntry.findMany({
          where: {
            accountType: { in: ['DRIVER', 'FLEET'] },
            referenceType: 'DRIVER_CANCEL_COMPENSATION',
            referenceId: { in: tripIds },
          },
        })
        : Promise.resolve([]),
    ]);

    const eventByTrip = new Map<string, any>();
    for (const event of events as any[]) {
      if (!eventByTrip.has(event.tripId)) eventByTrip.set(event.tripId, event);
    }
    const shareByTrip = new Map<string, number>();
    for (const entry of compensationEntries as any[]) {
      shareByTrip.set(
        entry.referenceId,
        (shareByTrip.get(entry.referenceId) || 0) + Number(entry.amount || 0),
      );
    }

    const trips = cancelledTrips.map((trip: any) => {
      const event = eventByTrip.get(trip.id);
      const meta = (event?.metadata ?? {}) as Record<string, any>;
      const fine = Number(trip.cancellationFineAmount ?? meta.fineAmountInr ?? 0) || 0;
      const refund = Number(trip.cancellationRefundAmount ?? meta.refundAmountInr ?? 0) || 0;
      const driverShare =
        Number(shareByTrip.get(trip.id) ?? meta.driverShareInr ?? meta.driverCompensationInr ?? 0) || 0;
      const platformShare = Number(meta.platformShareInr ?? Math.max(0, fine - driverShare)) || 0;
      const vendorCharge = Number(meta.vendorChargeInr ?? fine + refund) || 0;
      return {
        tripId: trip.id,
        cancelledAt: (trip.cancelledAt ?? event?.createdAt ?? trip.updatedAt ?? trip.createdAt).toISOString(),
        cancelledByRole: trip.cancelledByRole ?? meta.cancelledByRole ?? null,
        cancellationReason: trip.cancellationReason ?? meta.reason ?? null,
        vendorId: trip.vendorId ?? trip.requirement?.vendorId ?? null,
        vendorName:
          trip.requirement?.vendor?.organizationName ??
          trip.requirement?.vendor?.fullName ??
          trip.requirement?.vendor?.user?.fullName ??
          null,
        driverId: trip.driverId ?? null,
        driverName: trip.driver?.fullName ?? trip.driver?.user?.fullName ?? null,
        driverFleetId: trip.driver?.fleetId ?? null,
        vendorChargeInr: vendorCharge,
        fineInr: fine,
        refundInr: refund,
        driverShareInr: driverShare,
        platformShareInr: platformShare,
      };
    });

    const totals = trips.reduce(
      (acc, t) => {
        acc.totalCancellations += 1;
        acc.totalChargedToVendors += t.vendorChargeInr;
        acc.totalRefundedToVendors += t.refundInr;
        acc.totalCancellationFees += t.fineInr;
        acc.totalDriverShare += t.driverShareInr;
        acc.totalPlatformProfit += t.platformShareInr;
        return acc;
      },
      {
        totalCancellations: 0,
        totalChargedToVendors: 0,
        totalRefundedToVendors: 0,
        totalCancellationFees: 0,
        totalDriverShare: 0,
        totalPlatformProfit: 0,
      },
    );

    const round2 = (n: number) => Number(n.toFixed(2));
    for (const k of Object.keys(totals) as Array<keyof typeof totals>) {
      totals[k] = round2(totals[k]);
    }

    return {
      range,
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      totals,
      trips,
    };
  }

  /**
   * Get production-ready business analytics and trends data for selected date filter.
   */
  async getAnalyticsTrends(range = '30D', customStart?: string, customEnd?: string) {
    const indiaOffsetMs = 5.5 * 60 * 60 * 1000;
    const nowUtc = new Date();
    const nowIndia = new Date(nowUtc.getTime() + indiaOffsetMs);

    let startDate: Date;
    let endDate: Date;

    if (range === '7D') {
      const startIndia = new Date(nowIndia);
      startIndia.setUTCDate(startIndia.getUTCDate() - 6);
      startIndia.setUTCHours(0, 0, 0, 0);
      startDate = new Date(startIndia.getTime() - indiaOffsetMs);

      const endIndia = new Date(nowIndia);
      endIndia.setUTCHours(23, 59, 59, 999);
      endDate = new Date(endIndia.getTime() - indiaOffsetMs);
    } else if (range === '30D') {
      const startIndia = new Date(nowIndia);
      startIndia.setUTCDate(startIndia.getUTCDate() - 29);
      startIndia.setUTCHours(0, 0, 0, 0);
      startDate = new Date(startIndia.getTime() - indiaOffsetMs);

      const endIndia = new Date(nowIndia);
      endIndia.setUTCHours(23, 59, 59, 999);
      endDate = new Date(endIndia.getTime() - indiaOffsetMs);
    } else if (range === 'THIS_MONTH') {
      const startIndia = new Date(Date.UTC(nowIndia.getUTCFullYear(), nowIndia.getUTCMonth(), 1, 0, 0, 0, 0));
      startDate = new Date(startIndia.getTime() - indiaOffsetMs);

      const endIndia = new Date(nowIndia);
      endIndia.setUTCHours(23, 59, 59, 999);
      endDate = new Date(endIndia.getTime() - indiaOffsetMs);
    } else if (range === 'CUSTOM' && customStart) {
      const [sYear, sMonth, sDay] = customStart.split('-').map(Number);
      const startIndia = new Date(Date.UTC(sYear, (sMonth || 1) - 1, sDay || 1, 0, 0, 0, 0));
      startDate = new Date(startIndia.getTime() - indiaOffsetMs);

      if (customEnd) {
        const [eYear, eMonth, eDay] = customEnd.split('-').map(Number);
        const endIndia = new Date(Date.UTC(eYear, (eMonth || 1) - 1, eDay || 1, 23, 59, 59, 999));
        endDate = new Date(endIndia.getTime() - indiaOffsetMs);
      } else {
        const endIndia = new Date(nowIndia);
        endIndia.setUTCHours(23, 59, 59, 999);
        endDate = new Date(endIndia.getTime() - indiaOffsetMs);
      }
    } else {
      const startIndia = new Date(nowIndia);
      startIndia.setUTCDate(startIndia.getUTCDate() - 29);
      startIndia.setUTCHours(0, 0, 0, 0);
      startDate = new Date(startIndia.getTime() - indiaOffsetMs);

      const endIndia = new Date(nowIndia);
      endIndia.setUTCHours(23, 59, 59, 999);
      endDate = new Date(endIndia.getTime() - indiaOffsetMs);
    }

    try {
      const sixMonthsAgoIndia = new Date(Date.UTC(nowIndia.getUTCFullYear(), nowIndia.getUTCMonth() - 5, 1, 0, 0, 0, 0));
      const sixMonthsAgoUtc = new Date(sixMonthsAgoIndia.getTime() - indiaOffsetMs);
      const queryStartDate = startDate < sixMonthsAgoUtc ? startDate : sixMonthsAgoUtc;

      const [tripsQuery, paymentsQuery, reqs, activeReqs] = await Promise.all([
        this.db.trip.findMany({
          where: { createdAt: { gte: queryStartDate, lte: endDate } },
          include: { requirement: { include: { vendor: true } }, pricingSnapshot: true },
          orderBy: { createdAt: 'asc' },
        }),
        this.db.payment.findMany({
          where: { createdAt: { gte: queryStartDate, lte: endDate }, status: 'CAPTURED' },
          orderBy: { createdAt: 'asc' },
        }),
        this.db.requirement.findMany({
          where: { createdAt: { gte: startDate, lte: endDate } },
          orderBy: { createdAt: 'asc' },
        }),
        this.db.requirement.findMany({
          where: {
            status: { in: ['POSTED', 'DISPATCHING', 'PARTIALLY_FULFILLED', 'IN_PROGRESS'] },
          },
          orderBy: { createdAt: 'desc' },
        }),
      ]);

      const allTrips = tripsQuery.filter((t) => t.createdAt >= startDate && t.createdAt <= endDate);
      const completedTrips = tripsQuery.filter(
        (t) =>
          t.status === 'COMPLETED' &&
          (t.completedAt ? t.completedAt >= startDate && t.completedAt <= endDate : t.createdAt >= startDate && t.createdAt <= endDate),
      );
      const periodPayments = paymentsQuery.filter((p) => p.createdAt >= startDate && p.createdAt <= endDate);

      const toIndiaDateKey = (date: Date) =>
        new Date(date.getTime() + indiaOffsetMs).toISOString().slice(0, 10);

      const formatIndiaDateLabel = (dateKey: string) => {
        const [y, m, d] = dateKey.split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d));
        return dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
      };

      const dailyMap = new Map<string, {
        date: string;
        label: string;
        count: number;
        completedCount: number;
        cancelledCount: number;
        revenue: number;
        driverPayouts: number;
        margin: number;
        marginPercentage: number;
      }>();

      const startKey = toIndiaDateKey(startDate);
      const endKey = toIndiaDateKey(endDate);
      const [sY, sM, sD] = startKey.split('-').map(Number);
      const curIter = new Date(Date.UTC(sY, sM - 1, sD));

      while (true) {
        const key = curIter.toISOString().slice(0, 10);
        dailyMap.set(key, {
          date: key,
          label: formatIndiaDateLabel(key),
          count: 0,
          completedCount: 0,
          cancelledCount: 0,
          revenue: 0,
          driverPayouts: 0,
          margin: 0,
          marginPercentage: 0,
        });
        if (key >= endKey) break;
        curIter.setUTCDate(curIter.getUTCDate() + 1);
      }

      for (const t of allTrips) {
        const key = toIndiaDateKey(t.createdAt);
        const slot = dailyMap.get(key);
        if (slot) {
          slot.count += 1;
          if (t.status === 'COMPLETED') slot.completedCount += 1;
          if (t.status === 'CANCELLED') slot.cancelledCount += 1;
        }
      }

      const tripReqIdsWithTrip = new Set<string>();

      for (const t of completedTrips) {
        if (t.requirementId) tripReqIdsWithTrip.add(t.requirementId);
        const dateKey = toIndiaDateKey(t.completedAt || t.createdAt);
        const slot = dailyMap.get(dateKey);
        const snapshot = t.pricingSnapshot;
        const reqAmount = t.requirement?.totalAmount ? Number(t.requirement.totalAmount) : 0;
        const driverRate = Number(t.driverRate || 0);
        const toll = Number(t.tollCharges || 0);
        const parking = Number(t.parkingCharges || 0);

        let rev = 0;
        let earn = 0;
        if (snapshot) {
          rev = (snapshot.vendorPricePaise || 0) / 100;
          earn = (snapshot.driverPayoutPaise || 0) / 100;
        } else {
          const orderAmount = reqAmount > 0 ? reqAmount : driverRate;
          const payout = driverRate > 0 ? driverRate : reqAmount;
          earn = payout + toll + parking;
          rev = orderAmount + toll + parking;
        }
        if (t.totalDriverEarnings && Number(t.totalDriverEarnings) > 0) {
          earn = Number(t.totalDriverEarnings);
        }

        if (slot) {
          slot.revenue += rev;
          slot.driverPayouts += earn;
          slot.margin = slot.revenue - slot.driverPayouts;
          slot.marginPercentage = slot.revenue > 0 ? Math.round((slot.margin / slot.revenue) * 1000) / 10 : 0;
        }
      }

      for (const p of periodPayments) {
        if (!p.requirementId || !tripReqIdsWithTrip.has(p.requirementId)) {
          const dateKey = toIndiaDateKey(p.createdAt);
          const slot = dailyMap.get(dateKey);
          if (slot) {
            const amt = Number(p.amount || 0);
            slot.revenue += amt;
            slot.margin = slot.revenue - slot.driverPayouts;
            slot.marginPercentage = slot.revenue > 0 ? Math.round((slot.margin / slot.revenue) * 1000) / 10 : 0;
          }
        }
      }

      const dailyList = Array.from(dailyMap.values());

      const weeklyBuckets: Array<{
        weekStart: string;
        label: string;
        count: number;
        completedCount: number;
        cancelledCount: number;
        revenue: number;
        driverPayouts: number;
        margin: number;
        marginPercentage: number;
      }> = [];

      for (let i = 0; i < dailyList.length; i += 7) {
        const chunk = dailyList.slice(i, i + 7);
        const first = chunk[0];
        const last = chunk[chunk.length - 1];
        const cCount = chunk.reduce((s, c) => s + c.count, 0);
        const cCompleted = chunk.reduce((s, c) => s + c.completedCount, 0);
        const cCancelled = chunk.reduce((s, c) => s + c.cancelledCount, 0);
        const cRev = chunk.reduce((s, c) => s + c.revenue, 0);
        const cPayout = chunk.reduce((s, c) => s + c.driverPayouts, 0);
        const cMargin = cRev - cPayout;
        weeklyBuckets.push({
          weekStart: first.date,
          label: first.date === last.date ? first.label : `${first.label} - ${last.label}`,
          count: cCount,
          completedCount: cCompleted,
          cancelledCount: cCancelled,
          revenue: Math.round(cRev * 100) / 100,
          driverPayouts: Math.round(cPayout * 100) / 100,
          margin: Math.round(cMargin * 100) / 100,
          marginPercentage: cRev > 0 ? Math.round((cMargin / cRev) * 1000) / 10 : 0,
        });
      }

      const monthlyBuckets: Array<{
        month: string;
        label: string;
        count: number;
        completedCount: number;
        cancelledCount: number;
        revenue: number;
        driverPayouts: number;
        margin: number;
        marginPercentage: number;
      }> = [];

      for (let m = 5; m >= 0; m--) {
        const mStartIndia = new Date(Date.UTC(nowIndia.getUTCFullYear(), nowIndia.getUTCMonth() - m, 1, 0, 0, 0, 0));
        const mEndIndia = new Date(Date.UTC(nowIndia.getUTCFullYear(), nowIndia.getUTCMonth() - m + 1, 0, 23, 59, 59, 999));
        const mStartUtc = new Date(mStartIndia.getTime() - indiaOffsetMs);
        const mEndUtc = new Date(mEndIndia.getTime() - indiaOffsetMs);

        const monthKey = `${mStartIndia.getUTCFullYear()}-${String(mStartIndia.getUTCMonth() + 1).padStart(2, '0')}`;
        const monthLabel = mStartIndia.toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' });

        let mCount = 0;
        let mCompleted = 0;
        let mCancelled = 0;
        let mRev = 0;
        let mEarn = 0;

        const mTripReqIds = new Set<string>();

        for (const t of tripsQuery) {
          if (t.createdAt >= mStartUtc && t.createdAt <= mEndUtc) {
            mCount += 1;
            if (t.status === 'COMPLETED') mCompleted += 1;
            if (t.status === 'CANCELLED') mCancelled += 1;
          }
          if (t.status === 'COMPLETED') {
            const d = t.completedAt || t.createdAt;
            if (d >= mStartUtc && d <= mEndUtc) {
              if (t.requirementId) mTripReqIds.add(t.requirementId);
              const snapshot = t.pricingSnapshot;
              const reqAmount = t.requirement?.totalAmount ? Number(t.requirement.totalAmount) : 0;
              const driverRate = Number(t.driverRate || 0);
              const toll = Number(t.tollCharges || 0);
              const parking = Number(t.parkingCharges || 0);

              let rev = 0;
              let earn = 0;
              if (snapshot) {
                rev = (snapshot.vendorPricePaise || 0) / 100;
                earn = (snapshot.driverPayoutPaise || 0) / 100;
              } else {
                const orderAmount = reqAmount > 0 ? reqAmount : driverRate;
                const payout = driverRate > 0 ? driverRate : reqAmount;
                earn = payout + toll + parking;
                rev = orderAmount + toll + parking;
              }
              if (t.totalDriverEarnings && Number(t.totalDriverEarnings) > 0) {
                earn = Number(t.totalDriverEarnings);
              }
              mRev += rev;
              mEarn += earn;
            }
          }
        }

        for (const p of paymentsQuery) {
          if (p.createdAt >= mStartUtc && p.createdAt <= mEndUtc) {
            if (!p.requirementId || !mTripReqIds.has(p.requirementId)) {
              mRev += Number(p.amount || 0);
            }
          }
        }

        const mMargin = mRev - mEarn;
        monthlyBuckets.push({
          month: monthKey,
          label: monthLabel,
          count: mCount,
          completedCount: mCompleted,
          cancelledCount: mCancelled,
          revenue: Math.round(mRev * 100) / 100,
          driverPayouts: Math.round(mEarn * 100) / 100,
          margin: Math.round(mMargin * 100) / 100,
          marginPercentage: mRev > 0 ? Math.round((mMargin / mRev) * 1000) / 10 : 0,
        });
      }

      const statusCounts = new Map<string, number>();
      for (const t of allTrips) {
        statusCounts.set(t.status, (statusCounts.get(t.status) ?? 0) + 1);
      }
      const statusColorMap: Record<string, string> = {
        COMPLETED: 'var(--color-success)',
        IN_PROGRESS: 'var(--color-info)',
        ASSIGNED: 'var(--text-brand)',
        ARRIVED: 'var(--brand-secondary)',
        CANCELLED: 'var(--color-danger, #ef4444)',
        NO_SHOW: 'var(--color-warning)',
      };
      const bookingStatusDistribution = Array.from(statusCounts.entries()).map(([status, count]) => ({
        status,
        label: status.replace(/_/g, ' '),
        count,
        percentage: allTrips.length > 0 ? Math.round((count / allTrips.length) * 1000) / 10 : 0,
        color: statusColorMap[status] || 'var(--text-secondary)',
      }));

      const activeStatusCounts = new Map<string, number>();
      for (const r of activeReqs) {
        activeStatusCounts.set(r.status, (activeStatusCounts.get(r.status) ?? 0) + 1);
      }
      const activeRequirementsByStatus = Array.from(activeStatusCounts.entries()).map(([status, count]) => ({
        status,
        label: status.replace(/_/g, ' '),
        count,
        percentage: activeReqs.length > 0 ? Math.round((count / activeReqs.length) * 1000) / 10 : 0,
      }));

      const allReqStatusCounts = new Map<string, number>();
      for (const r of reqs) {
        allReqStatusCounts.set(r.status, (allReqStatusCounts.get(r.status) ?? 0) + 1);
      }
      const allRequirementsByStatus = Array.from(allReqStatusCounts.entries()).map(([status, count]) => ({
        status,
        label: status.replace(/_/g, ' '),
        count,
        percentage: reqs.length > 0 ? Math.round((count / reqs.length) * 1000) / 10 : 0,
      }));

      const sixMonthsAgo = new Date(Date.UTC(nowIndia.getUTCFullYear(), nowIndia.getUTCMonth() - 5, 1));
      const [drivers, vendors, tenants, users, corporateEmployees] = await Promise.all([
        this.db.driver.findMany({ where: { createdAt: { gte: sixMonthsAgo } }, select: { createdAt: true } }),
        this.db.vendor.findMany({ where: { createdAt: { gte: sixMonthsAgo } }, select: { createdAt: true } }),
        this.db.corporateTenant.findMany({ where: { createdAt: { gte: sixMonthsAgo } }, select: { createdAt: true } }),
        this.db.user.findMany({ where: { createdAt: { gte: sixMonthsAgo }, role: 'EMPLOYEE' }, select: { createdAt: true } }),
        this.db.corporateEmployee.findMany({ where: { createdAt: { gte: sixMonthsAgo } }, select: { createdAt: true } }),
      ]);

      const growthMonths = Array.from({ length: 6 }, (_, index) => {
        const d = new Date(Date.UTC(nowIndia.getUTCFullYear(), nowIndia.getUTCMonth() - (5 - index), 1));
        const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
        return {
          key,
          label: d.toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' }),
        };
      });

      const countByMonth = (records: Array<{ createdAt: Date }>) => {
        const counts = new Map(growthMonths.map((m) => [m.key, 0]));
        for (const r of records) {
          const k = `${r.createdAt.getFullYear()}-${String(r.createdAt.getMonth() + 1).padStart(2, '0')}`;
          if (counts.has(k)) counts.set(k, counts.get(k)! + 1);
        }
        return growthMonths.map((m) => counts.get(m.key) ?? 0);
      };

      const employeeRecords = [...users, ...corporateEmployees];

      const userSeries = [
        {
          name: 'Corporate clients',
          key: 'corporate',
          color: 'var(--brand-secondary)',
          values: countByMonth(tenants),
        },
        {
          name: 'Vendors',
          key: 'vendor',
          color: 'var(--color-info)',
          values: countByMonth(vendors),
        },
        {
          name: 'Drivers',
          key: 'driver',
          color: 'var(--color-success)',
          values: countByMonth(drivers),
        },
        {
          name: 'Employees',
          key: 'employee',
          color: 'var(--text-brand)',
          values: countByMonth(employeeRecords),
        },
      ].map((series) => {
        const current = series.values.at(-1) ?? 0;
        const previous = series.values.at(-2) ?? 0;
        const growthRate = previous > 0 ? Math.round(((current - previous) / previous) * 1000) / 10 : null;
        return {
          ...series,
          current,
          previous,
          growthRate,
        };
      });

      const totalRevenue = dailyList.reduce((s, d) => s + d.revenue, 0);
      const totalDriverPayouts = dailyList.reduce((s, d) => s + d.driverPayouts, 0);
      const totalPlatformMargin = totalRevenue - totalDriverPayouts;
      const marginPercentage = totalRevenue > 0 ? Math.round((totalPlatformMargin / totalRevenue) * 1000) / 10 : 0;

      return {
        range,
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        totals: {
          totalBookings: allTrips.length,
          completedBookings: completedTrips.length,
          cancelledBookings: allTrips.filter((t) => t.status === 'CANCELLED').length,
          totalRevenue: Math.round(totalRevenue * 100) / 100,
          totalDriverPayouts: Math.round(totalDriverPayouts * 100) / 100,
          totalPlatformMargin: Math.round(totalPlatformMargin * 100) / 100,
          marginPercentage,
          totalActiveRequirements: activeReqs.length,
          totalRequirements: reqs.length,
        },
        bookingTrends: {
          daily: dailyList.map((d) => ({
            date: d.date,
            label: d.label,
            count: d.count,
            completedCount: d.completedCount,
            cancelledCount: d.cancelledCount,
          })),
          weekly: weeklyBuckets,
          monthly: monthlyBuckets,
        },
        financialTrends: {
          daily: dailyList.map((d) => ({
            date: d.date,
            label: d.label,
            revenue: d.revenue,
            driverPayouts: d.driverPayouts,
            margin: d.margin,
            marginPercentage: d.marginPercentage,
          })),
          weekly: weeklyBuckets.map((w) => ({
            weekStart: w.weekStart,
            label: w.label,
            revenue: w.revenue,
            driverPayouts: w.driverPayouts,
            margin: w.margin,
            marginPercentage: w.marginPercentage,
          })),
          monthly: monthlyBuckets.map((m) => ({
            month: m.month,
            label: m.label,
            revenue: m.revenue,
            driverPayouts: m.driverPayouts,
            margin: m.margin,
            marginPercentage: m.marginPercentage,
          })),
        },
        bookingStatusDistribution,
        activeRequirementsByStatus,
        allRequirementsByStatus,
        userGrowth: {
          months: growthMonths,
          series: userSeries,
        },
      };
    } catch (err: any) {
      this.logger.error(`Analytics trends aggregation error: ${err.message}`, err.stack);
      throw err;
    }
  }

  /**
   * Get unified transactions with search, pagination and date range filter.
   */
  async getFinanceTransactions(query: {
    page?: number;
    limit?: number;
    status?: string;
    search?: string;
    range?: string;
    startDate?: string;
    endDate?: string;
  }) {
    const dashboard = await this.getFinanceDashboard(query.range || '30D', query.startDate, query.endDate);
    let items = dashboard.transactions || [];

    if (query.status && query.status !== 'ALL') {
      items = items.filter((t) => t.paymentStatus.toUpperCase() === query.status!.toUpperCase());
    }

    if (query.search && query.search.trim().length > 0) {
      const q = query.search.toLowerCase().trim();
      items = items.filter(
        (t) =>
          t.transactionId.toLowerCase().includes(q) ||
          t.orderId.toLowerCase().includes(q) ||
          t.driverName.toLowerCase().includes(q) ||
          t.customerName.toLowerCase().includes(q),
      );
    }

    const page = query.page && query.page > 0 ? query.page : 1;
    const limit = query.limit && query.limit > 0 ? query.limit : 50;
    const offset = (page - 1) * limit;

    return {
      items: items.slice(offset, offset + limit),
      total: items.length,
      page,
      limit,
    };
  }

  /**
   * Get single driver financial history: earnings, trips, bank settlements, and ledger breakdown.
   */
  async getDriverFinancialHistory(driverId: string) {
    try {
      const driver = await this.db.driver.findUnique({
        where: { id: driverId },
        include: {
          user: true,
          trips: {
            where: { status: 'COMPLETED' },
            include: { requirement: true, pricingSnapshot: true },
            orderBy: { completedAt: 'desc' },
          },
          settlements: {
            orderBy: { createdAt: 'desc' },
          },
        },
      });

      if (!driver) {
        throw new NotFoundException(`Driver not found with ID ${driverId}`);
      }

      const client = this.db as any;
      const [ledgerEntries, corporateEarnings, corporatePayouts] = await Promise.all([
        this.db.ledgerEntry
          .findMany({
            where: {
              accountType: 'DRIVER',
              accountId: driverId,
            },
            orderBy: { createdAt: 'desc' },
            take: 50,
          })
          .catch(() => []),
        client.corporateDriverEarning?.findMany
          ? client.corporateDriverEarning
            .findMany({
              where: { driverId },
              include: {
                route: {
                  select: {
                    id: true,
                    shiftDate: true,
                    tenant: { select: { name: true } },
                  },
                },
              },
              orderBy: { createdAt: 'desc' },
              take: 100,
            })
            .catch(() => [])
          : Promise.resolve([]),
        client.corporatePayout?.findMany
          ? client.corporatePayout
            .findMany({
              where: { driverId },
              orderBy: { createdAt: 'desc' },
              take: 50,
            })
            .catch(() => [])
          : Promise.resolve([]),
      ]);

      const totalSettledAmount = driver.settlements
        .filter((s) => s.status === 'SETTLED')
        .reduce((sum, s) => sum + Number(s.amount || 0), 0);
      const totalPendingAmount = driver.settlements
        .filter((s) => s.status === 'PENDING' || s.status === 'PROCESSING')
        .reduce((sum, s) => sum + Number(s.amount || 0), 0);

      // Reconcile settled/pending buckets chronologically (oldest completed trips settled first)
      const chronologicalTrips = [...driver.trips].reverse();
      let remainingSettled = totalSettledAmount;
      let remainingPending = totalPendingAmount;
      const statusByTripId = new Map<string, 'SETTLED' | 'PENDING_PAYOUT' | 'IN_WALLET'>();

      for (const t of chronologicalTrips) {
        const earning = Number(t.totalDriverEarnings || t.driverRate || 0);
        if (remainingSettled >= earning && earning > 0) {
          remainingSettled -= earning;
          statusByTripId.set(t.id, 'SETTLED');
        } else if (remainingPending >= earning && earning > 0) {
          remainingPending -= earning;
          statusByTripId.set(t.id, 'PENDING_PAYOUT');
        } else {
          statusByTripId.set(t.id, 'IN_WALLET');
        }
      }

      return {
        lastSyncAt: new Date().toISOString(),
        driver: {
          id: driver.id,
          fullName: driver.fullName || driver.user?.fullName || 'Driver',
          phone: driver.phone || driver.user?.phone || '—',
          walletBalance: Math.max(0, Number(driver.walletBalance || 0)),
          vehicleType: driver.vehicleType || '',
          vehiclePlate: driver.vehiclePlate || '—',
          kycDocuments: driver.kycDocuments,
        },
        trips: driver.trips.map((t, index) => ({
          id: t.id,
          tripLabel: `Trip ${driver.trips.length - index}`,
          orderId: t.requirementId
            ? `ORD-${t.requirementId.slice(0, 8).toUpperCase()}`
            : `TRP-${t.id.slice(0, 8).toUpperCase()}`,
          pickupAddress: t.pickupAddress,
          dropAddress: t.dropAddress,
          completedAt: t.completedAt?.toISOString(),
          fare: Number(t.driverRate || 0),
          totalEarnings: Number(t.totalDriverEarnings || t.driverRate || 0),
          toll: Number(t.tollCharges || 0),
          parking: Number(t.parkingCharges || 0),
          paymentStatus: statusByTripId.get(t.id) || 'IN_WALLET',
        })),
        settlements: driver.settlements.map((s) => ({
          id: s.id,
          amount: Number(s.amount || 0),
          status: s.status,
          bankAccountName: s.bankAccountName || '—',
          bankAccountNumber: s.bankAccountNumber ? `••••${s.bankAccountNumber.slice(-4)}` : '—',
          bankIfsc: s.bankIfsc || '—',
          transactionRef: s.transactionRef || '—',
          requestedAt: s.createdAt.toISOString(),
          processedAt: s.processedAt?.toISOString(),
        })),
        ledger: ledgerEntries.map((l) => ({
          id: l.id,
          entryType: l.entryType,
          amount: Number(l.amount || 0),
          balanceAfter: Number(l.balanceAfter || 0),
          description: l.description,
          referenceType: l.referenceType,
          createdAt: l.createdAt.toISOString(),
        })),
        corporateEarnings: (corporateEarnings || []).map((e: any) => ({
          id: e.id,
          routeId: e.routeId,
          tenantName: e.route?.tenant?.name || 'Corporate Client',
          shiftDate: e.route?.shiftDate ? new Date(e.route.shiftDate).toISOString() : null,
          routeFare: Number(e.routeFarePaise || 0) / 100,
          approachBonus: Number(e.approachBonusPaise || 0) / 100,
          tollReimbursement: Number(e.tollReimbursementPaise || 0) / 100,
          totalEarned: Number(e.totalEarnedPaise || 0) / 100,
          payoutStatus: e.payoutStatus,
          voidedAt: e.voidedAt ? new Date(e.voidedAt).toISOString() : null,
          createdAt: new Date(e.createdAt).toISOString(),
        })),
        corporatePayouts: (corporatePayouts || []).map((p: any) => ({
          id: p.id,
          batchId: p.batchId,
          kind: p.kind,
          status: p.status,
          grossAmount: Number(p.grossPaise || 0) / 100,
          tdsAmount: Number(p.tdsPaise || 0) / 100,
          netAmount: Number(p.netPaise || 0) / 100,
          providerReference: p.providerReference || null,
          paidAt: p.paidAt ? new Date(p.paidAt).toISOString() : null,
          createdAt: new Date(p.createdAt).toISOString(),
        })),
      };
    } catch (err: any) {
      this.logger.error(`Error retrieving driver financial history: ${err.message}`);
      throw err;
    }
  }

  /**
   * Authoritative Sync Status & Failed Financial Transactions monitor (Doc 2 §5).
   */
  async getFinanceSyncStatus() {
    const now = new Date();
    const [failedSettlements, failedPayments, failedCorpPayouts, unmatchedEvents, retryLogs] =
      await Promise.all([
        this.db.settlement
          .findMany({
            where: { status: 'FAILED' },
            include: { driver: { select: { id: true, fullName: true, phone: true } } },
            orderBy: { updatedAt: 'desc' },
            take: 25,
          })
          .catch(() => []),
        this.db.payment
          .findMany({
            where: { status: 'FAILED' },
            include: { vendor: { select: { id: true, organizationName: true, fullName: true } } },
            orderBy: { updatedAt: 'desc' },
            take: 25,
          })
          .catch(() => []),
        (this.db as any).corporatePayout?.findMany
          ? (this.db as any).corporatePayout
            .findMany({
              where: { status: 'FAILED' },
              include: { driver: { select: { id: true, fullName: true, phone: true } } },
              orderBy: { updatedAt: 'desc' },
              take: 25,
            })
            .catch(() => [])
          : Promise.resolve([]),
        (this.db as any).corporatePayoutProviderEvent?.findMany
          ? (this.db as any).corporatePayoutProviderEvent
            .findMany({
              where: { outcome: { in: ['ILLEGAL_TRANSITION', 'AMOUNT_MISMATCH', 'UNMATCHED'] } },
              orderBy: { receivedAt: 'desc' },
              take: 25,
            })
            .catch(() => [])
          : Promise.resolve([]),
        this.db.auditLog?.findMany
          ? this.db.auditLog
            .findMany({
              where: { action: 'ADMIN_TRANSACTION_RETRY' },
              include: { actor: { select: { id: true, fullName: true, phone: true } } },
              orderBy: { createdAt: 'desc' },
              take: 30,
            })
            .catch(() => [])
          : Promise.resolve([]),
      ]);

    const failedItems = [
      ...failedSettlements.map((s: any) => ({
        id: s.id,
        type: 'SETTLEMENT' as const,
        reference: s.transactionRef || `STL-${s.id.slice(0, 8).toUpperCase()}`,
        partyName: s.driver?.fullName || s.bankAccountName || 'Driver Withdrawal',
        partyPhone: s.driver?.phone || '',
        amount: Number(s.amount || 0),
        status: s.status,
        reason: 'Driver bank payout failed and wallet was refunded',
        canRetry: true,
        failedAt: (s.updatedAt || s.createdAt)?.toISOString?.() || now.toISOString(),
      })),
      ...failedPayments.map((p: any) => ({
        id: p.id,
        type: 'PAYMENT' as const,
        reference: p.transactionRef || `PAY-${p.id.slice(0, 8).toUpperCase()}`,
        partyName: p.vendor?.organizationName || p.vendor?.fullName || 'Vendor Payment',
        partyPhone: '',
        amount: Number(p.amount || 0),
        status: p.status,
        reason: `Gateway collection failed (${p.paymentMethod || 'Unknown'})`,
        canRetry: true,
        failedAt: (p.updatedAt || p.createdAt)?.toISOString?.() || now.toISOString(),
      })),
      ...failedCorpPayouts.map((cp: any) => ({
        id: cp.id,
        type: 'CORPORATE_PAYOUT' as const,
        reference: cp.providerReference || cp.providerPayoutId || `CPY-${cp.id.slice(0, 8).toUpperCase()}`,
        partyName: cp.driver?.fullName || 'Corporate Payout Driver',
        partyPhone: cp.driver?.phone || '',
        amount: Math.round(Number(cp.netPaise || 0) / 100),
        status: cp.status,
        reason: cp.failureReason || 'Corporate payout disbursement failed',
        canRetry: true,
        failedAt: (cp.failedAt || cp.updatedAt || cp.createdAt)?.toISOString?.() || now.toISOString(),
      })),
      ...unmatchedEvents.map((ev: any) => ({
        id: ev.id,
        type: 'PROVIDER_EVENT' as const,
        reference: ev.providerReference || ev.eventId || `EVT-${ev.id.slice(0, 8).toUpperCase()}`,
        partyName: ev.provider || 'Webhook Provider',
        partyPhone: '',
        amount: ev.amountPaise ? Math.round(Number(ev.amountPaise) / 100) : 0,
        status: ev.outcome,
        reason: `Webhook outcome: ${ev.outcome}`,
        canRetry: true,
        failedAt: (ev.receivedAt || ev.occurredAt)?.toISOString?.() || now.toISOString(),
      })),
    ].sort((a, b) => new Date(b.failedAt).getTime() - new Date(a.failedAt).getTime());

    const retryHistory = (retryLogs || []).map((log: any) => {
      const meta = log.payload && typeof log.payload === 'object' ? (log.payload as Record<string, any>) : {};
      return {
        id: log.id,
        targetType: meta.targetType || 'UNKNOWN',
        targetId: log.entityId,
        reference: meta.reference || log.entityId,
        outcome: meta.outcome || 'RECORDED',
        message: meta.message || '',
        retriedByName: log.actor?.fullName || log.actor?.phone || 'AdhocX Admin',
        retriedAt: log.createdAt instanceof Date ? log.createdAt.toISOString() : String(log.createdAt),
      };
    });

    return {
      lastSyncAt: now.toISOString(),
      totalFailedCount: failedItems.length,
      failedItems,
      retryHistory,
    };
  }

  /**
   * Retry or re-reconcile a failed transaction and persist retry outcome to AuditLog.
   */
  async retryFailedTransaction(type: string, id: string, adminId: string) {
    const normalizedType = (type || '').toUpperCase().trim();
    let outcome: 'REQUEUED' | 'ACKNOWLEDGED' | 'FAILED' = 'FAILED';
    let message = '';
    let reference = id;

    if (normalizedType === 'SETTLEMENT') {
      const settlement = await this.db.settlement.findUnique({
        where: { id },
        include: { driver: true },
      });
      if (!settlement) throw new NotFoundException('Settlement not found');
      reference = settlement.transactionRef || `STL-${settlement.id.slice(0, 8).toUpperCase()}`;

      if (settlement.status !== 'FAILED') {
        outcome = 'FAILED';
        message = `Settlement is currently ${settlement.status}; only FAILED settlements can be retried.`;
      } else if (Number(settlement.driver?.walletBalance || 0) < Number(settlement.amount)) {
        outcome = 'FAILED';
        message = `Insufficient driver wallet balance (₹${Number(settlement.driver?.walletBalance || 0)}) to re-queue ₹${Number(settlement.amount)} withdrawal.`;
      } else {
        await this.db.$transaction(async (tx) => {
          const newBalance = Number(settlement.driver.walletBalance) - Number(settlement.amount);
          await tx.driver.update({
            where: { id: settlement.driverId },
            data: { walletBalance: newBalance },
          });
          await tx.settlement.update({
            where: { id: settlement.id },
            data: { status: 'PENDING', processedAt: null },
          });
          await tx.ledgerEntry.create({
            data: {
              accountType: 'DRIVER',
              accountId: settlement.driverId,
              entryType: 'DEBIT',
              amount: settlement.amount,
              balanceAfter: newBalance,
              referenceType: 'SETTLEMENT_RETRY',
              referenceId: settlement.id,
              description: `Admin retried failed withdrawal (${reference})`,
            },
          });
        });
        outcome = 'REQUEUED';
        message = `Settlement ${reference} re-queued as PENDING and deducted from wallet.`;
      }
    } else if (normalizedType === 'CORPORATE_PAYOUT') {
      const payout = await (this.db as any).corporatePayout?.findUnique({ where: { id } });
      if (!payout) throw new NotFoundException('Corporate payout not found');
      reference = payout.providerReference || payout.id;
      if (payout.status !== 'FAILED') {
        outcome = 'FAILED';
        message = `Payout is currently ${payout.status}; cannot retry.`;
      } else {
        await (this.db as any).corporatePayout.update({
          where: { id },
          data: {
            status: 'PENDING',
            failureReason: null,
            failedAt: null,
            attemptCount: Number(payout.attemptCount || 0) + 1,
          },
        });
        outcome = 'REQUEUED';
        message = `Corporate payout ${reference} reset to PENDING for retry.`;
      }
    } else if (normalizedType === 'PAYMENT') {
      const payment = await this.db.payment.findUnique({ where: { id } });
      if (!payment) throw new NotFoundException('Payment record not found');
      reference = payment.transactionRef || payment.id;
      await this.db.payment.update({
        where: { id },
        data: { status: 'PENDING' },
      });
      outcome = 'REQUEUED';
      message = `Payment ${reference} moved back to PENDING verification queue.`;
    } else if (normalizedType === 'PROVIDER_EVENT') {
      const ev = await (this.db as any).corporatePayoutProviderEvent?.findUnique({ where: { id } });
      if (!ev) throw new NotFoundException('Provider webhook event not found');
      reference = ev.providerReference || ev.eventId || ev.id;
      await (this.db as any).corporatePayoutProviderEvent.update({
        where: { id },
        data: { outcome: 'APPLIED' },
      });
      outcome = 'ACKNOWLEDGED';
      message = `Webhook event ${reference} reconciled as APPLIED.`;
    } else {
      throw new BadRequestException(`Unsupported retry transaction type: ${type}`);
    }

    await this.audit.log({
      userId: adminId,
      action: 'ADMIN_TRANSACTION_RETRY',
      entityType: normalizedType,
      entityId: id,
      metadata: {
        targetType: normalizedType,
        reference,
        outcome,
        message,
      },
    });

    await runSafeTelemetry(this.logger, `SyncJobLog(${normalizedType}:${id})`, async () => {
      const client = this.db as any;
      if (!client.syncJobLog) return;
      const adminUser = await this.db.user
        .findUnique({ where: { id: adminId }, select: { fullName: true } })
        .catch(() => null);
      const existing = await client.syncJobLog.findFirst({
        where: { targetType: normalizedType, targetId: id },
        orderBy: { createdAt: 'desc' },
      });
      if (existing) {
        await client.syncJobLog.update({
          where: { id: existing.id },
          data: {
            status: outcome === 'FAILED' ? 'FAILED' : 'RESOLVED',
            errorMessage: outcome === 'FAILED' ? message : null,
            attemptCount: { increment: 1 },
            retriedByUserId: adminId,
            retriedByName: adminUser?.fullName || 'AdhocX Admin',
            lastAttemptAt: new Date(),
            resolvedAt: outcome === 'FAILED' ? null : new Date(),
          },
        });
      } else {
        await client.syncJobLog.create({
          data: {
            jobType: normalizedType,
            targetType: normalizedType,
            targetId: id,
            reference,
            status: outcome === 'FAILED' ? 'FAILED' : 'RESOLVED',
            ...(outcome === 'FAILED' ? { errorMessage: message } : { resolvedAt: new Date() }),
            attemptCount: 1,
            retriedByUserId: adminId,
            retriedByName: adminUser?.fullName || 'AdhocX Admin',
          },
        });
      }
    });

    return {
      success: outcome !== 'FAILED',
      outcome,
      reference,
      message,
      retriedAt: new Date().toISOString(),
    };
  }

  /**
   * Get support helpdesk and operational dispute tickets.
   */
  async getSupportTickets(status?: string, search?: string, category?: string) {
    const where: any = {};
    if (status && status !== 'ALL') {
      where.status = status;
    }
    if (category && category !== 'ALL') {
      where.reason = { contains: category, mode: 'insensitive' };
    }
    if (search && search.trim().length > 0) {
      const q = search.trim();
      where.OR = [
        { id: { contains: q, mode: 'insensitive' } },
        { reason: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
        { reporter: { fullName: { contains: q, mode: 'insensitive' } } },
        { reporter: { phone: { contains: q } } },
      ];
    }

    const disputes = await this.db.dispute.findMany({
      where,
      include: {
        reporter: true,
        accused: true,
        trip: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    const disputeItems = disputes.map((d: any) => ({
      id: d.id,
      reporterName: d.reporter?.fullName || d.reporter?.phone || 'Requester',
      reporterRole: (d.reporter?.role || 'VENDOR') as 'DRIVER' | 'VENDOR' | 'USER',
      reporterPhone: d.reporter?.phone || '',
      relatedTripId: d.tripId,
      category: d.reason || 'GENERAL',
      issueType: d.reason,
      description: d.description || '',
      status: (d.status === 'OPEN' ? 'PENDING' : d.status) as 'PENDING' | 'UNDER_REVIEW' | 'RESOLVED',
      operatorNotes: d.resolutionText || undefined,
      slaMinutes: d.slaMinutes ?? null,
      assignedToUserId: d.assignedToUserId ?? null,
      assignedToName: d.assignedToName ?? null,
      lastUpdatedByName: d.lastUpdatedByName ?? null,
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt?.toISOString(),
    }));

    // Also include general app support inquiries from leadCapture
    const leadWhere: any = { type: 'SUPPORT_TICKET' };
    if (status && status !== 'ALL') {
      if (status === 'PENDING') {
        leadWhere.status = { in: ['NEW', 'PENDING'] };
      } else {
        leadWhere.status = status;
      }
    }
    if (category && category !== 'ALL') {
      leadWhere.fleetRequirements = { contains: category, mode: 'insensitive' };
    }
    if (search && search.trim().length > 0) {
      const q = search.trim();
      leadWhere.OR = [
        { id: { contains: q, mode: 'insensitive' } },
        { contactName: { contains: q, mode: 'insensitive' } },
        { companyName: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q } },
        { fleetRequirements: { contains: q, mode: 'insensitive' } },
        { notes: { contains: q, mode: 'insensitive' } },
      ];
    }

    const leadTickets = await this.db.leadCapture.findMany({
      where: leadWhere,
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    const generalTicketItems = leadTickets.map((t) => {
      const raw = t.notes || '';
      let subject = t.fleetRequirements || 'General Inquiry';
      let desc = raw;
      let operatorNotes: string | undefined;

      if (raw.startsWith('Subject: ')) {
        const parts = raw.split('\n\n');
        const header = parts[0].split('\n')[0];
        subject = header.replace('Subject: ', '').trim();
        desc = parts.slice(1).join('\n\n');
      }

      if (desc.includes('[ADMIN RESOLUTION NOTE')) {
        const splitRes = desc.split('[ADMIN RESOLUTION NOTE');
        desc = splitRes[0].trim();
        operatorNotes = ('[ADMIN RESOLUTION NOTE' + splitRes[1]).replace(/\[ADMIN RESOLUTION NOTE \([^)]+\)\]:\s*/, '').trim();
      }

      const reporterLabel = t.contactName
        ? (t.companyName ? `${t.contactName} (${t.companyName})` : t.contactName)
        : (t.companyName || 'Corporate Client');

      const mappedStatus = (t.status === 'NEW' ? 'PENDING' : t.status) as 'PENDING' | 'UNDER_REVIEW' | 'RESOLVED';

      const isDriver =
        (t.companyName && t.companyName.toLowerCase().includes('driver')) ||
        (t.contactName && t.contactName.toLowerCase().includes('driver')) ||
        (t.notes && t.notes.toLowerCase().includes('driver'));

      return {
        id: t.id,
        reporterName: reporterLabel,
        reporterRole: (isDriver ? 'DRIVER' : 'VENDOR') as 'DRIVER' | 'VENDOR',
        reporterPhone: t.phone || '',
        relatedTripId: undefined,
        category: t.fleetRequirements || 'GENERAL',
        issueType: t.fleetRequirements ? `[${t.fleetRequirements}] ${subject}` : subject,
        description: desc || t.notes || '',
        status: mappedStatus,
        operatorNotes,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt?.toISOString(),
      };
    });

    // Also include CorporateSupportTicket records
    const corpWhere: any = {};
    if (status && status !== 'ALL') {
      if (status === 'PENDING') {
        corpWhere.status = 'OPEN';
      } else if (status === 'UNDER_REVIEW') {
        corpWhere.status = 'IN_PROGRESS';
      } else if (status === 'RESOLVED') {
        corpWhere.status = { in: ['RESOLVED', 'CLOSED'] };
      }
    }
    if (category && category !== 'ALL') {
      corpWhere.category = category;
    }
    if (search && search.trim().length > 0) {
      const q = search.trim();
      corpWhere.OR = [
        { id: { contains: q, mode: 'insensitive' } },
        { ticketNumber: { contains: q, mode: 'insensitive' } },
        { subject: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
        { tenant: { name: { contains: q, mode: 'insensitive' } } },
        { employee: { fullName: { contains: q, mode: 'insensitive' } } },
        { employee: { phoneNumber: { contains: q } } },
      ];
    }

    const corpTickets = await this.db.corporateSupportTicket.findMany({
      where: corpWhere,
      include: {
        tenant: true,
        employee: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    const assigneeUserIds = Array.from(
      new Set(corpTickets.map((t) => t.assignedToUserId).filter(Boolean) as string[]),
    );
    const assignedUsers =
      assigneeUserIds.length > 0
        ? await this.db.user
          .findMany({
            where: { id: { in: assigneeUserIds } },
            select: { id: true, fullName: true, phone: true },
          })
          .catch(() => [])
        : [];
    const assigneeMap = new Map(assignedUsers.map((u) => [u.id, u.fullName || u.phone || 'Support Agent']));

    const corpTicketItems = corpTickets.map((t) => ({
      id: t.id,
      ticketNumber: t.ticketNumber,
      reporterName: t.employee?.fullName
        ? `${t.employee.fullName} (${t.tenant?.name || 'Corporate'})`
        : (t.tenant?.name || 'Corporate Client'),
      reporterRole: 'VENDOR' as const,
      reporterPhone: t.employee?.phoneNumber || '',
      relatedTripId: t.routeId || undefined,
      category: t.category,
      issueType: `[${t.category}] ${t.subject}`,
      description: t.description || '',
      status: (t.status === 'OPEN' ? 'PENDING' : t.status === 'IN_PROGRESS' ? 'UNDER_REVIEW' : 'RESOLVED') as 'PENDING' | 'UNDER_REVIEW' | 'RESOLVED',
      operatorNotes: t.resolutionNotes || t.adminNotes || undefined,
      assignedToUserId: t.assignedToUserId || undefined,
      assignedToName: t.assignedToUserId ? assigneeMap.get(t.assignedToUserId) || 'Assigned Agent' : undefined,
      assignedTeam: t.assignedTeam || undefined,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt?.toISOString(),
    }));

    const allTickets = [...corpTicketItems, ...disputeItems, ...generalTicketItems];
    allTickets.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const sliced = allTickets.slice(0, 50);

    // Enrich on-demand assignment & last handler metadata from AuditLog
    const ticketIds = sliced.map((item) => item.id);
    const supportAudits =
      ticketIds.length > 0 && this.db.auditLog?.findMany
        ? await this.db.auditLog
          .findMany({
            where: {
              entityId: { in: ticketIds },
              action: {
                in: [
                  'ADMIN_SUPPORT_ASSIGNED',
                  'SUPPORT_TICKET_RESOLVED',
                  'CORPORATE_SUPPORT_TICKET_RESOLVED',
                ],
              },
            },
            include: { actor: { select: { id: true, fullName: true, phone: true } } },
            orderBy: { createdAt: 'desc' },
          })
          .catch(() => [])
        : [];

    const assignMap = new Map<string, { id?: string; name: string }>();
    const updateMap = new Map<string, { name: string; at: string }>();
    for (const log of supportAudits as any[]) {
      const meta = log.payload && typeof log.payload === 'object' ? (log.payload as Record<string, any>) : {};
      if (!updateMap.has(log.entityId)) {
        updateMap.set(log.entityId, {
          name: log.actor?.fullName || log.actor?.phone || 'AdhocX Support',
          at: log.createdAt instanceof Date ? log.createdAt.toISOString() : String(log.createdAt),
        });
      }
      if (log.action === 'ADMIN_SUPPORT_ASSIGNED' && !assignMap.has(log.entityId)) {
        assignMap.set(log.entityId, {
          id: meta.assigneeId || log.actorId || undefined,
          name: meta.assigneeName || log.actor?.fullName || log.actor?.phone || 'Support Handler',
        });
      }
    }

    return sliced.map((item: any) => {
      const assigned = assignMap.get(item.id);
      const lastUpdate = updateMap.get(item.id);
      return {
        ...item,
        assignedToUserId: item.assignedToUserId || assigned?.id,
        assignedToName: item.assignedToName || assigned?.name,
        lastUpdatedByName: lastUpdate?.name,
        lastUpdatedAt: lastUpdate?.at || item.updatedAt,
      };
    });
  }

  /**
   * Assign a support ticket across On-Demand, Corporate ETS, or Fleet Support desks.
   */
  async assignSupportTicket(
    id: string,
    adminId: string,
    dto: { desk?: 'ondemand' | 'corporate' | 'fleet'; assigneeId?: string; assigneeName?: string },
  ) {
    const adminUser = await this.db.user
      .findUnique({ where: { id: adminId }, select: { id: true, fullName: true, phone: true } })
      .catch(() => null);
    const assigneeId = dto?.assigneeId || adminId;
    const assigneeName =
      dto?.assigneeName?.trim() || adminUser?.fullName || adminUser?.phone || 'AdhocX Support';

    const corp = await this.db.corporateSupportTicket
      .findUnique({
        where: { id },
        include: { employee: { select: { userId: true } } },
      } as any)
      .catch(() => null);
    let ticketOwnerUserId: string | null;
    if (corp) {
      await this.db.corporateSupportTicket.update({
        where: { id },
        data: { assignedToUserId: assigneeId },
      });
      ticketOwnerUserId =
        (corp as any).raisedByUserId ||
        (corp as any).employee?.userId ||
        null;
    } else if (dto?.desk === 'fleet') {
      const fleetTicket = await (this.db as any).fleetSupportTicket
        ?.findUnique({ where: { id }, include: { createdBy: true } })
        .catch(() => null);
      if (!fleetTicket) throw new NotFoundException('Fleet support ticket not found');
      await runSafeTelemetry(this.logger, `FleetSupportTicket.assign(${id})`, () =>
        (this.db as any).fleetSupportTicket.update({
          where: { id },
          data: { assignedToUserId: assigneeId, assignedToName: assigneeName, assignedAt: new Date() },
        }),
      );
      ticketOwnerUserId =
        fleetTicket.userId ??
        (await this.resolveLeadCaptureOwnerUserId({
          email: fleetTicket.createdBy?.email,
          phone: fleetTicket.createdBy?.phone,
        }));
    } else {
      const dispute = await this.db.dispute.findUnique({ where: { id } }).catch(() => null);
      const lead = !dispute ? await this.db.leadCapture.findUnique({ where: { id } }).catch(() => null) : null;
      if (dispute) {
        await runSafeTelemetry(this.logger, `Dispute.assign(${id})`, () =>
          (this.db.dispute as any).update({
            where: { id },
            data: { assignedToUserId: assigneeId, assignedToName: assigneeName, assignedAt: new Date() },
          }),
        );
        ticketOwnerUserId = dispute.reporterId ?? null;
      } else if (!lead) {
        const fleetFallback = await (this.db as any).fleetSupportTicket
          ?.findUnique({ where: { id }, include: { createdBy: true } })
          .catch(() => null);
        if (!fleetFallback) throw new NotFoundException('Support ticket not found');
        await runSafeTelemetry(this.logger, `FleetSupportTicket.assign(${id})`, () =>
          (this.db as any).fleetSupportTicket.update({
            where: { id },
            data: { assignedToUserId: assigneeId, assignedToName: assigneeName, assignedAt: new Date() },
          }),
        );
        ticketOwnerUserId =
          fleetFallback.userId ??
          (await this.resolveLeadCaptureOwnerUserId({
            email: fleetFallback.createdBy?.email,
            phone: fleetFallback.createdBy?.phone,
          }));
      } else {
        ticketOwnerUserId = await this.resolveLeadCaptureOwnerUserId(lead);
      }
    }

    await this.notifySupportTicketUpdate(
      ticketOwnerUserId,
      id,
      'IN_PROGRESS',
      `Your support ticket has been assigned to ${assigneeName}.`,
    );

    await this.audit.log({
      userId: adminId,
      action: 'ADMIN_SUPPORT_ASSIGNED',
      entityType: 'SUPPORT_TICKET',
      entityId: id,
      metadata: {
        desk: dto?.desk || (corp ? 'corporate' : 'ondemand'),
        assigneeId,
        assigneeName,
      },
    });

    return {
      success: true,
      id,
      assignedToUserId: assigneeId,
      assignedToName: assigneeName,
      assignedAt: new Date().toISOString(),
    };
  }

  /**
   * Resolve or update support helpdesk ticket.
   */
  async resolveSupportTicket(id: string, adminId: string, dto: { status: 'PENDING' | 'UNDER_REVIEW' | 'RESOLVED'; notes?: string }) {
    const corpTicket = await this.db.corporateSupportTicket.findUnique({ where: { id } });
    if (corpTicket) {
      const mappedStatus = dto.status === 'PENDING' ? 'OPEN' : dto.status === 'UNDER_REVIEW' ? 'IN_PROGRESS' : 'RESOLVED';
      const now = new Date();
      const updated = await this.db.corporateSupportTicket.update({
        where: { id },
        data: {
          status: mappedStatus as any,
          resolutionNotes: dto.notes,
          adminNotes: dto.notes,
          resolvedAt: mappedStatus === 'RESOLVED' ? now : null,
          resolvedByUserId: mappedStatus === 'RESOLVED' ? adminId : null,
        },
      });

      await this.audit.log({
        userId: adminId,
        action: 'CORPORATE_SUPPORT_TICKET_RESOLVED',
        entityType: 'CORPORATE_SUPPORT_TICKET',
        entityId: id,
        metadata: { status: mappedStatus, notes: dto.notes },
      });

      const corpOwnerId =
        (corpTicket as any).raisedByUserId ||
        (corpTicket as any).createdByUserId ||
        (corpTicket.employeeId
          ? (
            await this.db.corporateEmployee
              .findUnique({ where: { id: corpTicket.employeeId }, select: { userId: true } })
              .catch(() => null)
          )?.userId
          : null);
      await this.notifySupportTicketUpdate(corpOwnerId, updated.id, mappedStatus, dto.notes);

      return {
        id: updated.id,
        status: dto.status,
        resolutionText: dto.notes,
      };
    }
    const dispute = await this.db.dispute.findUnique({ where: { id } });
    if (dispute) {
      const mappedDisputeStatus = dto.status === 'PENDING' ? 'OPEN' : dto.status;
      const updated = await this.db.dispute.update({
        where: { id },
        data: {
          status: mappedDisputeStatus as any,
          resolutionText: dto.notes,
        },
      });

      await this.audit.log({
        userId: adminId,
        action: 'SUPPORT_TICKET_RESOLVED',
        entityType: 'SUPPORT_TICKET',
        entityId: id,
        metadata: { status: dto.status, notes: dto.notes },
      });

      await this.notifySupportTicketUpdate(dispute.reporterId, id, mappedDisputeStatus, dto.notes);

      return updated;
    }

    const lead = await this.db.leadCapture.findUnique({ where: { id } });
    if (lead) {
      const leadStatus = dto.status === 'PENDING' ? 'NEW' : dto.status;
      let cleanNotes = lead.notes || '';
      if (cleanNotes.includes('[ADMIN RESOLUTION NOTE')) {
        cleanNotes = cleanNotes.split('[ADMIN RESOLUTION NOTE')[0].trim();
      }
      const updatedNotes = dto.notes
        ? `${cleanNotes}\n\n[ADMIN RESOLUTION NOTE (${new Date().toLocaleDateString()})]: ${dto.notes}`
        : cleanNotes;

      const updated = await this.db.leadCapture.update({
        where: { id },
        data: {
          status: leadStatus,
          notes: updatedNotes,
        },
      });

      await this.audit.log({
        userId: adminId,
        action: 'SUPPORT_TICKET_RESOLVED',
        entityType: 'SUPPORT_TICKET',
        entityId: id,
        metadata: { status: dto.status, notes: dto.notes },
      });

      const leadOwnerId = await this.resolveLeadCaptureOwnerUserId(lead);
      await this.notifySupportTicketUpdate(leadOwnerId, updated.id, dto.status, dto.notes);

      return {
        id: updated.id,
        status: dto.status,
        resolutionText: dto.notes,
      };
    }

    throw new NotFoundException('Support ticket not found');
  }

  private async resolveLeadCaptureOwnerUserId(lead: { email?: string | null; phone?: string | null }): Promise<string | null> {
    if (!this.db?.user?.findFirst) return null;
    const orCond: Array<{ email?: string; phone?: string }> = [];
    if (lead.email && !lead.email.endsWith('@adhocx.com')) {
      orCond.push({ email: lead.email });
    }
    if (lead.phone && lead.phone.trim().length > 0) {
      orCond.push({ phone: lead.phone.trim() });
    }
    if (orCond.length === 0) return null;
    const owner = await this.db.user
      .findFirst({ where: { OR: orCond }, select: { id: true } })
      .catch(() => null);
    return owner?.id ?? null;
  }

  private async notifySupportTicketUpdate(
    userId: string | null | undefined,
    ticketId: string,
    status: string,
    notes?: string,
  ): Promise<void> {
    if (!userId || !this.notifications) return;
    const normalized = String(status).toUpperCase();
    const label =
      normalized === 'RESOLVED' || normalized === 'CLOSED'
        ? 'Resolved'
        : normalized === 'UNDER_REVIEW' || normalized === 'IN_PROGRESS'
          ? 'In Progress'
          : 'Updated';
    const shortId = ticketId.length > 8 ? ticketId.substring(0, 8).toUpperCase() : ticketId.toUpperCase();
    const title = `Support Ticket ${label}`;
    const body = notes?.trim()
      ? `Ticket #${shortId} is now ${label}: ${notes.trim()}`
      : `Your support ticket #${shortId} status is now ${label}.`;

    this.notifications.emitEvent(`user:${userId}`, 'TICKET_STATUS_UPDATED', {
      ticketId,
      status: normalized,
      resolutionText: notes ?? '',
    });

    await this.notifications
      .sendPushToUser(userId, {
        title,
        body,
        type: NotificationType.SUPPORT,
        data: {
          type: 'TICKET_STATUS_UPDATED',
          ticketId,
          status: normalized,
          resolutionText: notes ?? '',
          route: `/support/tickets/${ticketId}`,
        },
        actionUrl: `/support/tickets/${ticketId}`,
        saveInApp: true,
      })
      .catch((err) => this.logger.warn(`Support ticket push failed for ${userId}: ${err?.message ?? err}`));
  }

  /**
   * Permanently delete a vendor/corporate account and all associated records.
   */
  async deleteVendor(id: string, adminId: string) {
    let vendor = await this.db.vendor.findUnique({
      where: { id },
      include: { user: true },
    });

    if (!vendor) {
      vendor = await this.db.vendor.findFirst({
        where: { userId: id },
        include: { user: true },
      });
    }

    if (!vendor) {
      throw new NotFoundException(`Vendor not found with ID ${id}`);
    }

    if (vendor.user?.role === 'ADMIN') {
      throw new BadRequestException('Cannot delete an administrator account');
    }

    const userId = vendor.userId;
    const organizationName = vendor.organizationName;

    await this.db.user.delete({
      where: { id: userId },
    });

    await this.audit.log({
      userId: adminId,
      action: 'ADMIN_VENDOR_DELETED',
      entityType: 'VENDOR',
      entityId: id,
      metadata: { organizationName, userId },
    });

    if (userId && this.redis) {
      await this.redis.revokeUserSessions(userId).catch((err) =>
        this.logger.warn(`Failed to revoke sessions for deleted vendor user ${userId}: ${err.message}`),
      );
    }

    this.logger.log(`Vendor ${id} (${organizationName}) permanently deleted by admin ${adminId}`);
    return { success: true, message: `Account "${organizationName}" permanently deleted.` };
  }

  /**
   * Clear non-cascading foreign key references to a Driver record before deletion.
   */
  private async cleanupDriverRelations(tx: any, driverId: string) {
    if (tx.corporatePayout?.count) {
      const payoutCount = await tx.corporatePayout.count({ where: { driverId } });
      if (payoutCount > 0) {
        throw new ConflictException(
          'Cannot permanently delete account with immutable corporate payout history. Suspend or deactivate it instead.',
        );
      }
    }
    await tx.corporateDriverOffer.deleteMany({ where: { driverId } });
    await tx.corporateDriverEarning.deleteMany({ where: { driverId } });
    await tx.corporateRoute.updateMany({
      where: { driverId },
      data: { driverId: null },
    });
    await tx.driver.updateMany({
      where: { referredById: driverId },
      data: { referredById: null },
    });
  }

  /**
   * Permanently delete any user account from the database.
   */
  async deleteUser(id: string, adminId: string) {
    const user = await this.db.user.findUnique({
      where: { id },
      include: { vendor: true, driver: true },
    });

    if (!user) {
      throw new NotFoundException(`User not found with ID ${id}`);
    }

    if (user.role === 'ADMIN') {
      throw new BadRequestException('Cannot delete an administrator account');
    }

    const phone = user.phone;
    const fullName = user.fullName || 'User';

    await this.db.$transaction(async (tx) => {
      if (user.driver) {
        await this.cleanupDriverRelations(tx, user.driver.id);
      }
      await tx.user.delete({
        where: { id },
      });
    });

    await this.audit.log({
      userId: adminId,
      action: 'ADMIN_USER_DELETED',
      entityType: 'USER',
      entityId: id,
      metadata: { phone, fullName, role: user.role },
    });

    if (this.redis) {
      await this.redis.revokeUserSessions(id).catch((err) =>
        this.logger.warn(`Failed to revoke sessions for deleted user ${id}: ${err.message}`),
      );
    }

    this.logger.log(`User ${id} (${fullName}, ${phone}) permanently deleted by admin ${adminId}`);
    return { success: true, message: `User "${fullName}" permanently deleted.` };
  }

  /**
   * Permanently delete a driver and their associated user account from the database.
   */
  async deleteDriver(driverId: string, adminId: string) {
    const driver = await this.db.driver.findUnique({
      where: { id: driverId },
      include: { user: true },
    });

    if (!driver) {
      throw new NotFoundException(`Driver not found with ID ${driverId}`);
    }

    if (driver.user?.role === 'ADMIN') {
      throw new BadRequestException('Cannot delete an administrator account');
    }

    const phone = driver.phone || driver.user?.phone || '';
    const fullName = driver.fullName || driver.user?.fullName || 'Driver';
    const userId = driver.userId;

    await this.db.$transaction(async (tx) => {
      await this.cleanupDriverRelations(tx, driverId);
      if (userId) {
        await tx.user.delete({
          where: { id: userId },
        });
      } else {
        await tx.driver.delete({
          where: { id: driverId },
        });
      }
    });

    await this.audit.log({
      userId: adminId,
      action: 'ADMIN_DRIVER_DELETED',
      entityType: 'DRIVER',
      entityId: driverId,
      metadata: { userId, phone, fullName },
    });

    if (userId && this.redis) {
      await this.redis.revokeUserSessions(userId).catch((err) =>
        this.logger.warn(`Failed to revoke sessions for deleted driver user ${userId}: ${err.message}`),
      );
    }

    this.logger.log(`Driver ${driverId} (${fullName}, ${phone}) permanently deleted by admin ${adminId}`);
    return { success: true, message: `Driver "${fullName}" permanently deleted.` };
  }

  /**
   * Permanently delete multiple drivers and their associated user accounts.
   */
  async bulkDeleteDrivers(driverIds: string[], adminId: string) {
    const uniqueIds = Array.from(
      new Set((driverIds || []).map((id) => String(id || '').trim()).filter(Boolean)),
    );
    if (uniqueIds.length === 0) {
      throw new BadRequestException('At least one driverId is required for bulk delete.');
    }

    const deletedIds: string[] = [];
    const failed: Array<{ id: string; reason: string }> = [];

    for (const id of uniqueIds) {
      try {
        await this.deleteDriver(id, adminId);
        deletedIds.push(id);
      } catch (err: any) {
        failed.push({
          id,
          reason: err?.message || 'Unable to delete driver',
        });
      }
    }

    return {
      success: deletedIds.length > 0 || failed.length === 0,
      deletedCount: deletedIds.length,
      deletedIds,
      failed,
    };
  }

  // --- Vehicle Verification Workflows ---

  async listVehicles(query: {
    status?: string;
    fleetId?: string;
    scope?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 50));
    const skip = (page - 1) * limit;

    const where: any = {};
    if (query.fleetId?.trim()) {
      where.fleetId = query.fleetId.trim();
    } else if ((query.scope || 'fleet').toLowerCase() === 'fleet') {
      where.fleetId = { not: null };
    }
    if (query.status && query.status !== 'ALL') {
      where.verificationStatus = query.status.trim().toUpperCase();
    }
    if (query.search?.trim()) {
      const s = query.search.trim();
      where.OR = [
        { registrationNumber: { contains: s, mode: 'insensitive' } },
        { model: { contains: s, mode: 'insensitive' } },
        { make: { contains: s, mode: 'insensitive' } },
        { fleet: { name: { contains: s, mode: 'insensitive' } } },
        { fleet: { code: { contains: s, mode: 'insensitive' } } },
      ];
    }

    const baseScopeWhere: any = query.fleetId?.trim()
      ? { fleetId: query.fleetId.trim() }
      : (query.scope || 'fleet').toLowerCase() === 'fleet'
        ? { fleetId: { not: null } }
        : {};

    const [rows, total, statusGroups] = await Promise.all([
      this.db.vehicle.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        include: {
          fleet: {
            select: {
              id: true,
              name: true,
              code: true,
              ownerName: true,
              phone: true,
              city: true,
              status: true,
            },
          },
          driver: {
            select: {
              id: true,
              fullName: true,
              phone: true,
              verificationStatus: true,
            },
          },
        },
      }),
      this.db.vehicle.count({ where }),
      this.db.vehicle.groupBy({
        by: ['verificationStatus'],
        where: baseScopeWhere,
        _count: { _all: true },
      }),
    ]);

    const submitterIds = Array.from(
      new Set(
        rows
          .map((r: any) => r.submittedByFleetAdminId)
          .filter((v): v is string => typeof v === 'string' && v.length > 0),
      ),
    );
    const submitterRows = submitterIds.length
      ? await this.db.fleetAdminUser
          .findMany({
            where: { id: { in: submitterIds } },
            select: { id: true, fullName: true, phone: true, role: true },
          })
          .catch(() => [])
      : [];
    const submitterMap = new Map(submitterRows.map((u) => [u.id, u]));

    const items = await Promise.all(
      rows.map(async (v: any) => {
        const signed = await signJsonDocuments(
          v.id,
          v.kycDocuments,
          VEHICLE_DOC_SLOTS,
          v.verificationStatus === VerificationStatus.VERIFIED,
          v.updatedAt || v.createdAt || new Date(),
          (raw) => this.documentUrl(raw),
        );
        const submitter = v.submittedByFleetAdminId
          ? submitterMap.get(v.submittedByFleetAdminId) || null
          : null;
        return {
          ...v,
          submittedByAdmin: submitter,
          documents: signed.documents,
          kycDocuments: signed.kycDocuments,
          rejectedItems: Array.isArray(v.rejectedItems) ? v.rejectedItems : undefined,
        };
      }),
    );

    const counts: Record<string, number> = {
      ALL: 0,
      PENDING: 0,
      UNDER_REVIEW: 0,
      VERIFIED: 0,
      REJECTED: 0,
    };
    for (const g of statusGroups) {
      counts.ALL += g._count._all;
      counts[g.verificationStatus] = g._count._all;
    }

    return { items, total, page, limit, counts };
  }

  async getVehicleDetails(id: string) {
    const vehicle = await this.db.vehicle.findUnique({
      where: { id },
      include: {
        fleet: {
          select: {
            id: true,
            name: true,
            code: true,
            ownerName: true,
            phone: true,
            email: true,
            city: true,
            status: true,
          },
        },
        driver: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            verificationStatus: true,
          },
        },
      },
    });
    if (!vehicle) {
      throw new NotFoundException(`Vehicle not found with ID ${id}`);
    }

    const [signed, submittedByAdmin, upcomingShifts, auditLogs] = await Promise.all([
      signJsonDocuments(
        vehicle.id,
        vehicle.kycDocuments,
        VEHICLE_DOC_SLOTS,
        vehicle.verificationStatus === VerificationStatus.VERIFIED,
        vehicle.updatedAt || vehicle.createdAt || new Date(),
        (raw) => this.documentUrl(raw),
      ),
      (vehicle as any).submittedByFleetAdminId
        ? this.db.fleetAdminUser
            .findUnique({
              where: { id: (vehicle as any).submittedByFleetAdminId },
              select: { id: true, fullName: true, phone: true, role: true },
            })
            .catch(() => null)
        : Promise.resolve(null),
      this.db.fleetShift.findMany({
        where: { vehicleId: id, status: { in: ['SCHEDULED', 'ACTIVE'] as any } },
        orderBy: { shiftStart: 'asc' },
        take: 10,
        include: {
          driver: { select: { id: true, fullName: true, phone: true } },
        },
      }),
      this.db.auditLog
        .findMany({
          where: { entityName: 'VEHICLE', entityId: id },
          orderBy: { createdAt: 'desc' },
          take: 20,
        })
        .catch(() => []),
    ]);

    return {
      ...vehicle,
      submittedByAdmin,
      documents: signed.documents,
      kycDocuments: signed.kycDocuments,
      rejectedItems: Array.isArray((vehicle as any).rejectedItems)
        ? (vehicle as any).rejectedItems
        : undefined,
      upcomingShifts: upcomingShifts.map((s) => ({
        id: s.id,
        title: s.title,
        shiftStart: s.shiftStart.toISOString(),
        shiftEnd: s.shiftEnd.toISOString(),
        status: s.status,
        driverName: s.driver?.fullName,
      })),
      reviewHistory: auditLogs,
    };
  }

  async verifyVehicle(
    id: string,
    adminId: string,
    dto?: { notes?: string; verifiedChecklist?: string[] },
  ) {
    const vehicle = await this.db.vehicle.findUnique({
      where: { id },
      include: { fleet: { select: { id: true, name: true } } },
    });
    if (!vehicle) {
      throw new NotFoundException(`Vehicle not found with ID ${id}`);
    }

    if (vehicle.verificationStatus === VerificationStatus.VERIFIED) {
      return vehicle;
    }

    const updated = await this.db.vehicle.update({
      where: { id },
      data: {
        verificationStatus: VerificationStatus.VERIFIED as any,
        verifiedAt: new Date(),
        verifiedByAdminId: adminId,
        rejectionReason: null,
        rejectedItems: null as any,
      },
    });

    await this.audit.log({
      userId: adminId,
      action: 'ADMIN_VEHICLE_VERIFIED',
      entityType: 'VEHICLE',
      entityId: id,
      metadata: {
        previousStatus: vehicle.verificationStatus,
        nextStatus: VerificationStatus.VERIFIED,
        registrationNumber: vehicle.registrationNumber,
        fleetId: vehicle.fleetId,
        notes: dto?.notes,
        ...(Array.isArray(dto?.verifiedChecklist) && dto!.verifiedChecklist!.length > 0
          ? { verifiedChecklist: dto!.verifiedChecklist }
          : {}),
      },
    });

    if (vehicle.fleetId && (this.db as any).fleetNotification?.create) {
      await (this.db as any).fleetNotification
        .create({
          data: {
            fleetId: vehicle.fleetId,
            eventType: 'VEHICLE_VERIFICATION_CHANGED',
            title: 'Vehicle Verified',
            message: `${vehicle.registrationNumber} (${vehicle.make ? `${vehicle.make} ` : ''}${vehicle.model}) is now verified and ready for shift scheduling.`,
            entityType: 'VEHICLE',
            entityId: vehicle.id,
            actionUrl: '/vehicles',
          },
        })
        .catch(() => null);
    }

    this.logger.log(`Vehicle ${id} (${vehicle.registrationNumber}) verified by admin ${adminId}`);
    return updated;
  }

  async rejectVehicle(
    id: string,
    adminId: string,
    dto: {
      reason: string;
      rejectedItems?: Array<{ key: string; label: string; category: string; note?: string }>;
    },
  ) {
    const vehicle = await this.db.vehicle.findUnique({ where: { id } });
    if (!vehicle) {
      throw new NotFoundException(`Vehicle not found with ID ${id}`);
    }
    const reason = (dto?.reason || '').trim();
    if (!reason) {
      throw new BadRequestException('Rejection reason is required when declining a vehicle.');
    }

    const rejectedItems = Array.isArray(dto.rejectedItems)
      ? dto.rejectedItems.map((it) => ({
          key: it.key,
          label: it.label,
          category: it.category,
          ...(it.note ? { note: it.note } : {}),
        }))
      : [];

    const updated = await this.db.$transaction(async (tx) => {
      const saved = await tx.vehicle.update({
        where: { id },
        data: {
          verificationStatus: VerificationStatus.REJECTED as any,
          rejectionReason: reason,
          rejectedItems: rejectedItems.length ? (rejectedItems as any) : null,
          verifiedAt: null,
          verifiedByAdminId: null,
        },
      });

      // Cancel scheduled & idle active shifts on this rejected vehicle so unverified cabs cannot operate.
      const affectedActiveShifts = await tx.fleetShift.findMany({
        where: { vehicleId: id, status: 'ACTIVE' as any },
        select: { id: true, driverId: true },
      });

      await tx.fleetShift.updateMany({
        where: {
          vehicleId: id,
          status: { in: ['SCHEDULED', 'ACTIVE'] as any },
        },
        data: {
          status: 'CANCELLED' as any,
          actualEndedAt: new Date(),
          endedReason: 'VEHICLE_REJECTED_BY_ADMIN',
        },
      });

      for (const s of affectedActiveShifts) {
        const activeTrips = await tx.trip.count({
          where: {
            driverId: s.driverId,
            status: { in: ['ASSIGNED', 'ARRIVED', 'IN_PROGRESS'] as any },
          },
        });
        if (activeTrips === 0) {
          await tx.driver.updateMany({
            where: { id: s.driverId, availabilityStatus: DriverAvailability.AVAILABLE },
            data: { availabilityStatus: DriverAvailability.OFFLINE },
          });
        }
      }

      return saved;
    });

    await this.audit.log({
      userId: adminId,
      action: 'ADMIN_VEHICLE_REJECTED',
      entityType: 'VEHICLE',
      entityId: id,
      metadata: {
        previousStatus: vehicle.verificationStatus,
        nextStatus: VerificationStatus.REJECTED,
        registrationNumber: vehicle.registrationNumber,
        fleetId: vehicle.fleetId,
        reason,
        ...(rejectedItems.length > 0 ? { rejectedItems } : {}),
      },
    });

    if (vehicle.fleetId && (this.db as any).fleetNotification?.create) {
      await (this.db as any).fleetNotification
        .create({
          data: {
            fleetId: vehicle.fleetId,
            eventType: 'VEHICLE_VERIFICATION_CHANGED',
            title: 'Vehicle Verification Declined',
            message: `${vehicle.registrationNumber} was declined: ${reason}`,
            entityType: 'VEHICLE',
            entityId: vehicle.id,
            actionUrl: '/vehicles',
          },
        })
        .catch(() => null);
    }

    this.logger.log(`Vehicle ${id} (${vehicle.registrationNumber}) rejected by admin ${adminId}`);
    return updated;
  }
}
