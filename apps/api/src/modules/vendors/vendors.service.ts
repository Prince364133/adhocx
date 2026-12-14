import { Injectable, NotFoundException, ForbiddenException, BadRequestException, ConflictException, Optional } from '@nestjs/common';
import {
  CreateVendorProfileDto,
  VendorProfileDto,
  VerificationStatus,
  VerificationType,
  SubmitDocumentUpdateDto,
  validateVerificationTransition,
} from '@adhocx/contracts';
import { DatabaseService } from '../../database/database.service';
import { assertPhoneAvailable, getPhoneVariants, isPlaceholderName } from '../../common';
import { StorageService } from '../../common/storage/storage.service';
import { NotificationsService } from '../notifications/notifications.service';

@Injectable()
export class VendorsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  private async signAssetUrl(raw?: string | null): Promise<string | undefined> {
    if (!raw || !String(raw).trim()) return undefined;
    const trimmed = String(raw).trim();
    if (typeof this.storage?.getDocumentAccessUrl === 'function') {
      return (await this.storage.getDocumentAccessUrl(trimmed)) || trimmed;
    }
    return trimmed;
  }

  async createProfile(userId: string, dto: CreateVendorProfileDto, phone: string): Promise<VendorProfileDto> {
    let user: any = null;
    try {
      if (this.db.user?.findUnique) {
        user = await this.db.user.findUnique({ where: { id: userId } });
      }
    } catch (_) {}

    if (user && user.role !== 'VENDOR' && user.role !== 'ADMIN' && (user.role as any) !== 'USER') {
      throw new ForbiddenException(
        `This account is registered as a ${user.role}. Under AdhocX's 1-account-1-role policy, a driver account cannot create or switch to a vendor profile.`
      );
    }

    const rawPhone = dto.phone || phone || user?.phone || '';
    const effectivePhone = rawPhone.trim().replace(/\s+/g, '');
    const cleanName = dto.fullName ? dto.fullName.trim() : undefined;

    // Check existing vendor to exclude self from phone collision check
    let existingVendor: any = null;
    try {
      existingVendor = await this.db.vendor.findUnique({ where: { userId } });
    } catch (_) {}

    const userPhoneVariants = getPhoneVariants(user?.phone);
    const vendorPhoneVariants = getPhoneVariants(existingVendor?.phone);
    const isOwnedPhone =
      userPhoneVariants.includes(effectivePhone) ||
      vendorPhoneVariants.includes(effectivePhone);

    const existingRealName =
      (existingVendor?.fullName && !isPlaceholderName(existingVendor.fullName)
        ? existingVendor.fullName.trim()
        : undefined) ||
      (user?.fullName && !isPlaceholderName(user.fullName)
        ? user.fullName.trim()
        : undefined);
    if (
      cleanName &&
      existingRealName &&
      !isPlaceholderName(cleanName) &&
      cleanName.toLowerCase() !== existingRealName.toLowerCase()
    ) {
      throw new BadRequestException(
        'Full name is locked and cannot be changed once set.',
      );
    }

    const existingKycObj =
      existingVendor?.kycDocuments && typeof existingVendor.kycDocuments === 'object'
        ? (existingVendor.kycDocuments as Record<string, any>)
        : {};
    const existingComp = existingKycObj.companyDetails || {};
    const anyDto = dto as any;
    const existingDob = existingComp.dateOfBirth?.toString().trim();
    if (
      anyDto.dateOfBirth !== undefined &&
      existingDob &&
      String(anyDto.dateOfBirth).trim() &&
      String(anyDto.dateOfBirth).trim() !== existingDob
    ) {
      throw new BadRequestException(
        'Date of birth is locked and cannot be changed once set.',
      );
    }
    const existingGender = existingComp.gender?.toString().trim();
    if (
      anyDto.gender !== undefined &&
      existingGender &&
      String(anyDto.gender).trim() &&
      String(anyDto.gender).trim().toLowerCase() !== existingGender.toLowerCase()
    ) {
      throw new BadRequestException(
        'Gender is locked and cannot be changed once set.',
      );
    }

    if (effectivePhone && !isOwnedPhone) {
      if (user?.phone || existingVendor?.phone) {
        throw new BadRequestException(
          'Phone number can only be updated after OTP verification.',
        );
      }
      await assertPhoneAvailable(this.db, effectivePhone, {
        excludeUserId: userId,
        excludeVendorId: existingVendor?.id,
      });

      try {
        await this.db.user.update({
          where: { id: userId },
          data: {
            phone: effectivePhone,
            ...(cleanName ? { fullName: cleanName } : {}),
          },
        });
      } catch (_) {}
      try {
        await this.db.user.update({
          where: { id: userId },
          data: { fullName: cleanName },
        });
      } catch (_) {}
    }

    const effectiveEmail = (dto.email || anyDto.billingEmail)?.trim();
    if (effectiveEmail && effectiveEmail.toLowerCase() !== user?.email?.toLowerCase()) {
      if (user?.email) {
        throw new BadRequestException(
          'Email address can only be updated after OTP verification.',
        );
      }
      const emailOwner = await this.db.user
        .findFirst({ where: { email: { equals: effectiveEmail, mode: 'insensitive' } } })
        .catch(() => null);
      if (emailOwner && emailOwner.id !== userId) {
        throw new ConflictException('This email address is already in use by another account');
      }
      try {
        await this.db.user.update({
          where: { id: userId },
          data: { email: effectiveEmail.toLowerCase() },
        });
      } catch (_) {}
    }

    // Extract extra company and contact metadata
    const extraDetails: Record<string, any> = {};
    const extraKeys = [
      'brandName', 'panNumber', 'businessType', 'website', 'city', 'state', 'pincode',
      'billingAddress', 'isBillingAddressSame', 'billingEmail', 'email', 'monthlyTrips',
      'spocDesignation', 'alternatePhone', 'alternateEmail',
      'emergencyContactName', 'emergencyContactPhone', 'operationalCampus',
      'dateOfBirth', 'gender'
    ];
    for (const k of extraKeys) {
      if (anyDto[k] !== undefined) {
        extraDetails[k] = anyDto[k];
      }
    }

    // Preserve existing kycDocuments if any
    let existingKyc: any = {};
    if (existingVendor?.kycDocuments && typeof existingVendor.kycDocuments === 'object') {
      existingKyc = existingVendor.kycDocuments;
    }

    const { verificationRejection: _clearedRejection, ...preservedKyc } = existingKyc;
    const updatedKyc = {
      ...preservedKyc,
      companyDetails: {
        ...(preservedKyc.companyDetails || {}),
        ...extraDetails,
      },
    };

    // Preserve VERIFIED or UNDER_REVIEW status on routine profile updates;
    // reject illegal state transitions (e.g. SUSPENDED -> UNDER_REVIEW).
    const preservedStatus =
      existingVendor?.verificationStatus === VerificationStatus.VERIFIED
        ? VerificationStatus.VERIFIED
        : existingVendor?.verificationStatus === VerificationStatus.UNDER_REVIEW
          ? VerificationStatus.UNDER_REVIEW
          : VerificationStatus.UNDER_REVIEW;

    if (existingVendor && existingVendor.verificationStatus !== preservedStatus) {
      validateVerificationTransition(
        existingVendor.verificationStatus as VerificationStatus,
        preservedStatus,
      );
    }

    const vendor = await this.db.vendor.upsert({
      where: { userId },
      create: {
        userId,
        organizationName: dto.organizationName || user?.fullName || 'Business Booker',
        fullName: cleanName || user?.fullName || 'Business Booker',
        phone: effectivePhone,
        gstNumber: dto.gstNumber,
        address: dto.address,
        kycDocuments: updatedKyc,
        verificationStatus: VerificationStatus.UNDER_REVIEW,
      },
      update: {
        ...(dto.organizationName ? { organizationName: dto.organizationName } : {}),
        ...(cleanName && !existingRealName ? { fullName: cleanName } : {}),
        ...(effectivePhone && !existingVendor?.phone ? { phone: effectivePhone } : {}),
        gstNumber: dto.gstNumber,
        address: dto.address,
        kycDocuments: updatedKyc,
        verificationStatus: preservedStatus,
        ...(preservedStatus === VerificationStatus.UNDER_REVIEW ? { rejectionReason: null } : {}),
      },
    });

    return {
      id: vendor.id,
      userId: vendor.userId,
      organizationName: vendor.organizationName,
      fullName: vendor.fullName,
      phone: vendor.phone,
      verificationStatus: vendor.verificationStatus as VerificationStatus,
      gstNumber: vendor.gstNumber || undefined,
      address: vendor.address || undefined,
      createdAt: vendor.createdAt.toISOString(),
      updatedAt: vendor.updatedAt.toISOString(),
      ...extraDetails,
    } as any;
  }

  async updateProfile(userId: string, dto: any): Promise<VendorProfileDto> {
    return this.createProfile(userId, dto, dto.phone || '');
  }

  async uploadProfilePhoto(
    userId: string,
    dto: { contentBase64?: string; filename?: string; mimeType?: string },
    file?: { buffer: Buffer; originalname: string; mimetype: string; size: number },
  ): Promise<{ url: string; photoUrl: string }> {
    let buffer: Buffer;
    let filename: string;
    let mimeType: string;

    if (file && file.buffer && file.buffer.length > 0) {
      buffer = file.buffer;
      filename = file.originalname || `vendor_profile_${Date.now()}.jpg`;
      mimeType = file.mimetype || 'image/jpeg';
    } else if (dto?.contentBase64 && dto.contentBase64.trim().length > 0) {
      const cleanedBase64 = dto.contentBase64.includes(',')
        ? dto.contentBase64.split(',').pop()!.trim()
        : dto.contentBase64.trim();
      buffer = Buffer.from(cleanedBase64, 'base64');
      filename = dto.filename || `vendor_profile_${Date.now()}.jpg`;
      mimeType = dto.mimeType || 'image/jpeg';
    } else {
      throw new BadRequestException('No valid profile image buffer or base64 content was provided.');
    }

    const stored = await this.storage.saveFile({
      buffer,
      originalname: filename,
      mimetype: mimeType,
      size: buffer.length,
    });

    const user = await this.db.user.findUnique({ where: { id: userId } });
    const existingVendor = await this.db.vendor.findUnique({ where: { userId } });
    const existingKyc =
      existingVendor?.kycDocuments && typeof existingVendor.kycDocuments === 'object'
        ? (existingVendor.kycDocuments as Record<string, any>)
        : {};

    const updatedKyc = {
      ...existingKyc,
      logoUrl: stored.url,
      profilePhotoUrl: stored.url,
      companyDetails: {
        ...(existingKyc.companyDetails || {}),
        logoUrl: stored.url,
      },
    };

    if (existingVendor) {
      await this.db.vendor.update({
        where: { userId },
        data: { kycDocuments: updatedKyc },
      });
    } else {
      await this.db.vendor.create({
        data: {
          userId,
          organizationName: user?.fullName || 'Business Booker',
          fullName: user?.fullName || 'Business Booker',
          phone: user?.phone || '',
          kycDocuments: updatedKyc,
          verificationStatus: VerificationStatus.PENDING,
        },
      });
    }

    const accessUrl = (await this.signAssetUrl(stored.url)) || stored.url;
    return {
      url: accessUrl,
      photoUrl: accessUrl,
    };
  }

  private static readonly DOC_KEY_MAP: Record<string, { field: string; title: string }> = {
    GST_CERTIFICATE: { field: 'gstCertificateUrl', title: 'GST Certificate' },
    PAN_CARD: { field: 'panCardUrl', title: 'Company PAN Card' },
    COMPANY_REGISTRATION: { field: 'incorporationUrl', title: 'Incorporation / Trade License' },
    TRADE_LICENSE: { field: 'incorporationUrl', title: 'Incorporation / Trade License' },
    OWNER_ID_FRONT: { field: 'ownerIdFrontUrl', title: 'Authorized Signatory ID (Front)' },
    OWNER_ID_BACK: { field: 'ownerIdBackUrl', title: 'Authorized Signatory ID (Back)' },
    OTHER: { field: 'otherDocUrl', title: 'Business Document' },
  };

  async uploadDocument(
    userId: string,
    dto: { documentType?: string; contentBase64?: string; filename?: string; mimeType?: string },
    file?: { buffer: Buffer; originalname: string; mimetype: string; size: number },
  ): Promise<{ url: string; fileUrl: string; documentType: string }> {
    const rawDocType = String(dto?.documentType || 'OTHER').trim().toUpperCase();
    const docMeta = VendorsService.DOC_KEY_MAP[rawDocType] ?? {
      field: `${rawDocType.toLowerCase()}Url`,
      title: rawDocType.replace(/_/g, ' '),
    };

    let buffer: Buffer;
    let filename: string;
    let mimeType: string;

    if (file && file.buffer && file.buffer.length > 0) {
      buffer = file.buffer;
      filename = file.originalname || `vendor_${rawDocType.toLowerCase()}_${Date.now()}.jpg`;
      mimeType = file.mimetype || 'image/jpeg';
    } else if (dto?.contentBase64 && dto.contentBase64.trim().length > 0) {
      const cleanedBase64 = dto.contentBase64.includes(',')
        ? dto.contentBase64.split(',').pop()!.trim()
        : dto.contentBase64.trim();
      buffer = Buffer.from(cleanedBase64, 'base64');
      filename = dto.filename || `vendor_${rawDocType.toLowerCase()}_${Date.now()}.jpg`;
      mimeType = dto.mimeType || 'image/jpeg';
    } else {
      throw new BadRequestException('No valid document file or base64 content was provided.');
    }

    const stored = await this.storage.saveFile({
      buffer,
      originalname: filename,
      mimetype: mimeType,
      size: buffer.length,
    });

    const user = await this.db.user.findUnique({ where: { id: userId } });
    const existingVendor = await this.db.vendor.findUnique({ where: { userId } });
    const existingKyc =
      existingVendor?.kycDocuments && typeof existingVendor.kycDocuments === 'object'
        ? { ...(existingVendor.kycDocuments as Record<string, any>) }
        : {};

    const existingDocs: any[] = Array.isArray(existingKyc.documents)
      ? [...existingKyc.documents]
      : [];
    const filteredDocs = existingDocs.filter(
      (d: any) => String(d?.documentType ?? '').toUpperCase() !== rawDocType,
    );
    filteredDocs.push({
      documentType: rawDocType,
      title: docMeta.title,
      fileUrl: stored.url,
      uploadedAt: new Date().toISOString(),
    });

    const updatedKyc = {
      ...existingKyc,
      [docMeta.field]: stored.url,
      documents: filteredDocs,
    };

    const existingPending =
      (existingVendor as any)?.pendingDocumentChanges &&
      typeof (existingVendor as any).pendingDocumentChanges === 'object'
        ? { ...((existingVendor as any).pendingDocumentChanges as Record<string, any>) }
        : {};
    const prevStaged: string[] = Array.isArray(existingPending.stagedDocTypes)
      ? existingPending.stagedDocTypes
      : [];
    const stagedDocTypes = Array.from(new Set([...prevStaged, rawDocType]));

    if (existingVendor) {
      await this.db.vendor.update({
        where: { userId },
        data: {
          kycDocuments: updatedKyc,
          pendingDocumentChanges: {
            ...existingPending,
            stagedDocTypes,
            lastStagedAt: new Date().toISOString(),
          },
        } as any,
      });
    } else {
      await this.db.vendor.create({
        data: {
          userId,
          organizationName: user?.fullName || 'Business Booker',
          fullName: user?.fullName || 'Business Booker',
          phone: user?.phone || '',
          kycDocuments: updatedKyc,
          verificationStatus: VerificationStatus.PENDING,
        },
      });
    }

    const accessUrl = (await this.signAssetUrl(stored.url)) || stored.url;
    return {
      url: accessUrl,
      fileUrl: accessUrl,
      documentType: rawDocType,
    };
  }

  async submitDocumentUpdate(
    userId: string,
    dto: SubmitDocumentUpdateDto,
  ): Promise<VendorProfileDto> {
    const vendor = await this.db.vendor.findUnique({ where: { userId } });
    if (!vendor) {
      throw new NotFoundException('Vendor profile not found');
    }

    const updatedDocTypes = Array.from(
      new Set(
        (dto?.updatedDocTypes || [])
          .map((t) => String(t).trim().toUpperCase())
          .filter((t) => t.length > 0 && t !== 'PROFILE_PHOTO'),
      ),
    );

    await this.db.vendor.update({
      where: { id: vendor.id },
      data: {
        verificationStatus: VerificationStatus.UNDER_REVIEW,
        verificationType: VerificationType.DOCUMENT_UPDATE_VERIFICATION as any,
        rejectionReason: null,
        pendingDocumentChanges: {
          updatedDocTypes,
          reason: dto?.reason?.trim() || 'Vendor submitted updated documents for review',
          submittedAt: new Date().toISOString(),
        },
      } as any,
    });

    this.notifications?.emitEvent('admin:verifications', 'DOCUMENT_UPDATE_SUBMITTED', {
      entityType: 'VENDOR',
      entityId: vendor.id,
      userId,
      verificationType: VerificationType.DOCUMENT_UPDATE_VERIFICATION,
      updatedDocTypes,
    });

    return this.getProfile(userId);
  }

  async getProfile(userId: string): Promise<VendorProfileDto> {
    const vendor = await this.db.vendor.findUnique({
      where: { userId },
      include: { user: true },
    });

    if (!vendor) {
      let user: any = null;
      try {
        if (this.db.user?.findUnique) {
          user = await this.db.user.findUnique({ where: { id: userId } });
        }
      } catch (_) {}

      if (!user) {
        throw new NotFoundException('Vendor profile not found');
      }
      return {
        id: `vnd_${userId}`,
        userId,
        organizationName: user.fullName || 'Corporate Partner',
        fullName: user.fullName || 'Business Requester',
        phone: user.phone,
        email: user.email,
        verificationStatus: VerificationStatus.PENDING,
        createdAt: user.createdAt.toISOString(),
        updatedAt: user.updatedAt.toISOString(),
      } as any;
    }

    const kycDoc = (vendor.kycDocuments as any) || {};
    const savedCompanyDetails = kycDoc.companyDetails || {};
    const rawPhotoUrl = kycDoc.logoUrl || kycDoc.profilePhotoUrl || savedCompanyDetails.logoUrl || undefined;
    const photoUrl = await this.signAssetUrl(rawPhotoUrl);
    const rawDocs: any[] = Array.isArray(kycDoc.documents) ? kycDoc.documents : [];
    const signedDocs = await Promise.all(
      rawDocs
        .filter((d) => String(d?.documentType ?? '').toUpperCase() !== 'PROFILE_PHOTO')
        .map(async (d) => ({
          ...d,
          fileUrl: (await this.signAssetUrl(d.fileUrl || d.url)) || d.fileUrl || d.url,
        })),
    );
    const signedKyc: Record<string, any> = {
      ...kycDoc,
      documents: signedDocs,
    };
    for (const meta of Object.values(VendorsService.DOC_KEY_MAP)) {
      if (signedKyc[meta.field]) {
        signedKyc[meta.field] =
          (await this.signAssetUrl(signedKyc[meta.field])) || signedKyc[meta.field];
      }
    }

    return {
      id: vendor.id,
      userId: vendor.userId,
      organizationName: vendor.organizationName,
      fullName: vendor.fullName || vendor.user?.fullName,
      phone: vendor.phone || vendor.user?.phone,
      email: vendor.user?.email || undefined,
      verificationStatus: vendor.verificationStatus as VerificationStatus,
      verificationType: ((vendor as any).verificationType || VerificationType.ONBOARDING_VERIFICATION) as VerificationType,
      pendingDocumentChanges: (vendor as any).pendingDocumentChanges || undefined,
      gstNumber: vendor.gstNumber || undefined,
      address: vendor.address || undefined,
      logoUrl: photoUrl,
      photoUrl,
      documents: signedDocs,
      kycDocuments: signedKyc,
      createdAt: vendor.createdAt.toISOString(),
      updatedAt: vendor.updatedAt.toISOString(),
      ...savedCompanyDetails,
    } as any;
  }
}
