import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { StorageService } from '../../common/storage/storage.service';

export interface UploadedFilePayload {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

export interface DocumentSlotDefinition {
  urlKey: string;
  canonicalType: string;
  title: string;
  aliases?: string[];
}

export interface SignedDocumentItem {
  id: string;
  documentType: string;
  title: string;
  fileUrl: string;
  verified: boolean;
  uploadedAt: string;
  notes?: string;
}

export const ADMIN_UPLOAD_ALLOWED_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
];

export const ADMIN_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;

export const VENDOR_DOC_SLOTS: DocumentSlotDefinition[] = [
  { urlKey: 'companyLogoUrl', canonicalType: 'COMPANY_LOGO', title: 'Company Logo', aliases: ['LOGO', 'PROFILE_PHOTO'] },
  { urlKey: 'gstCertificateUrl', canonicalType: 'GST_CERTIFICATE', title: 'GST Certificate', aliases: ['GST'] },
  { urlKey: 'panCardUrl', canonicalType: 'PAN_CARD', title: 'Company PAN Card', aliases: ['PAN'] },
  { urlKey: 'incorporationUrl', canonicalType: 'COMPANY_REGISTRATION', title: 'Incorporation / Registration Certificate', aliases: ['INCORPORATION_CERTIFICATE', 'CIN'] },
  { urlKey: 'businessLicenseUrl', canonicalType: 'TRADE_LICENSE', title: 'Trade / Business License', aliases: ['BUSINESS_LICENSE'] },
  { urlKey: 'ownerIdFrontUrl', canonicalType: 'OWNER_ID_FRONT', title: 'Authorized Signatory ID (Front)', aliases: ['ID_PROOF'] },
  { urlKey: 'ownerIdBackUrl', canonicalType: 'OWNER_ID_BACK', title: 'Authorized Signatory ID (Back)' },
  { urlKey: 'addressProofUrl', canonicalType: 'ADDRESS_PROOF', title: 'Business Address Proof' },
  { urlKey: 'otherDocUrl', canonicalType: 'OTHER', title: 'Other Business Document', aliases: ['DOCUMENT'] },
];

export const FLEET_DOC_SLOTS: DocumentSlotDefinition[] = [
  { urlKey: 'fleetLogoUrl', canonicalType: 'FLEET_LOGO', title: 'Fleet Logo / Branding', aliases: ['LOGO'] },
  { urlKey: 'gstCertificateUrl', canonicalType: 'GST_CERTIFICATE', title: 'Fleet GST Certificate', aliases: ['GST'] },
  { urlKey: 'panCardUrl', canonicalType: 'PAN_CARD', title: 'Fleet / Owner PAN Card', aliases: ['PAN'] },
  { urlKey: 'ownerIdFrontUrl', canonicalType: 'OWNER_ID_FRONT', title: 'Fleet Owner ID Proof (Front)', aliases: ['ID_PROOF'] },
  { urlKey: 'ownerIdBackUrl', canonicalType: 'OWNER_ID_BACK', title: 'Fleet Owner ID Proof (Back)' },
  { urlKey: 'fleetAgreementUrl', canonicalType: 'FLEET_AGREEMENT', title: 'Signed Fleet Partner Agreement', aliases: ['AGREEMENT', 'MSA'] },
  { urlKey: 'tradeLicenseUrl', canonicalType: 'TRADE_LICENSE', title: 'Transport / Trade License', aliases: ['BUSINESS_LICENSE'] },
  { urlKey: 'bankProofUrl', canonicalType: 'CANCELLED_CHEQUE', title: 'Cancelled Cheque / Bank Proof', aliases: ['BANK_PASSBOOK', 'BANK_PROOF'] },
  { urlKey: 'otherDocUrl', canonicalType: 'OTHER', title: 'Other Fleet Document', aliases: ['DOCUMENT'] },
];

export const CORPORATE_DOC_SLOTS: DocumentSlotDefinition[] = [
  { urlKey: 'gstCertificateUrl', canonicalType: 'GST_CERTIFICATE', title: 'Corporate GST Certificate', aliases: ['GST'] },
  { urlKey: 'cinCertificateUrl', canonicalType: 'INCORPORATION_CERTIFICATE', title: 'CIN / Incorporation Certificate', aliases: ['COMPANY_REGISTRATION', 'CIN'] },
  { urlKey: 'panCardUrl', canonicalType: 'PAN_CARD', title: 'Corporate PAN Card', aliases: ['PAN'] },
  { urlKey: 'signedMsaUrl', canonicalType: 'SIGNED_MSA', title: 'Signed Master Service Agreement (MSA)', aliases: ['AGREEMENT', 'NDA', 'CONTRACT'] },
  { urlKey: 'authorizedSignatoryIdUrl', canonicalType: 'OWNER_ID_FRONT', title: 'Authorized Signatory ID Proof', aliases: ['ID_PROOF'] },
  { urlKey: 'addressProofUrl', canonicalType: 'ADDRESS_PROOF', title: 'Registered Office Address Proof' },
  { urlKey: 'otherDocUrl', canonicalType: 'OTHER', title: 'Other Corporate Document', aliases: ['DOCUMENT'] },
];

export const VEHICLE_DOC_SLOTS: DocumentSlotDefinition[] = [
  { urlKey: 'rcFrontUrl', canonicalType: 'RC_FRONT', title: 'Vehicle RC Book (Front)', aliases: ['RC_BOOK', 'RC'] },
  { urlKey: 'rcBackUrl', canonicalType: 'RC_BACK', title: 'Vehicle RC Book (Back)' },
  { urlKey: 'commercialPermitUrl', canonicalType: 'COMMERCIAL_PERMIT', title: 'Commercial / State Permit', aliases: ['PERMIT'] },
  { urlKey: 'insuranceUrl', canonicalType: 'INSURANCE', title: 'Commercial Vehicle Insurance' },
  { urlKey: 'fitnessCertUrl', canonicalType: 'FITNESS_CERTIFICATE', title: 'Fitness Certificate (FC)', aliases: ['FITNESS_CERT', 'FC'] },
  { urlKey: 'pucUrl', canonicalType: 'PUC', title: 'Pollution Under Control (PUC)' },
  { urlKey: 'vehiclePhotoUrl', canonicalType: 'VEHICLE_PHOTO', title: 'Vehicle Exterior Photo' },
  { urlKey: 'otherDocUrl', canonicalType: 'OTHER', title: 'Other Vehicle Document', aliases: ['DOCUMENT'] },
];

export function inferMimeFromFilename(filename?: string, provided?: string): string {
  const clean = (provided || '').trim().toLowerCase();
  if (clean && clean !== 'application/octet-stream') return clean;
  const lower = (filename || '').toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  return 'image/jpeg';
}

export async function sanitizeAndStoreAdminFile(
  storage: StorageService | undefined,
  file: UploadedFilePayload | undefined,
  fallbackBaseName: string,
) {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw new BadRequestException('A valid file (JPG, PNG, WEBP, or PDF, max 10MB) is required.');
  }
  if (!storage) {
    throw new ServiceUnavailableException('Document storage service is unavailable.');
  }
  const originalname = file.originalname || `${fallbackBaseName}_${Date.now()}.jpg`;
  const mimetype = inferMimeFromFilename(originalname, file.mimetype);
  return storage.saveFile(
    {
      buffer: file.buffer,
      originalname,
      mimetype,
      size: file.size || file.buffer.length,
    },
    {
      allowedMimeTypes: ADMIN_UPLOAD_ALLOWED_MIMES,
      maxSizeBytes: ADMIN_UPLOAD_MAX_BYTES,
      minSizeBytes: 1,
    },
  );
}

export function resolveSlotDefinition(
  slots: DocumentSlotDefinition[],
  docTypeRaw: string,
): DocumentSlotDefinition {
  const normalized = (docTypeRaw || '').toUpperCase().trim();
  if (!normalized) {
    throw new BadRequestException('documentType is required.');
  }
  const match = slots.find(
    (s) =>
      s.canonicalType === normalized ||
      (Array.isArray(s.aliases) && s.aliases.includes(normalized)),
  );
  if (!match) {
    throw new BadRequestException(
      `Unsupported documentType "${docTypeRaw}". Allowed: ${slots.map((s) => s.canonicalType).join(', ')}`,
    );
  }
  return match;
}

export function applyJsonDocumentSlot(
  rawKyc: unknown,
  slots: DocumentSlotDefinition[],
  docTypeRaw: string,
  storedUrl: string | null,
  notes?: string,
): { slot: DocumentSlotDefinition; kycDocuments: Record<string, any> } {
  const slot = resolveSlotDefinition(slots, docTypeRaw);
  const kyc: Record<string, any> =
    rawKyc && typeof rawKyc === 'object' && !Array.isArray(rawKyc)
      ? { ...(rawKyc as Record<string, any>) }
      : {};

  const existingDocs = Array.isArray(kyc.documents)
    ? [...kyc.documents]
    : Array.isArray(rawKyc)
      ? [...rawKyc]
      : [];

  const matchTypes = new Set([slot.canonicalType, ...(slot.aliases || [])]);
  const filteredDocs = existingDocs.filter(
    (item: any) => !matchTypes.has(String(item?.documentType || item?.type || '').toUpperCase()),
  );

  if (storedUrl === null) {
    delete kyc[slot.urlKey];
    kyc.documents = filteredDocs;
  } else {
    kyc[slot.urlKey] = storedUrl;
    kyc.documents = [
      ...filteredDocs,
      {
        id: `admin_${slot.canonicalType.toLowerCase()}`,
        documentType: slot.canonicalType,
        title: slot.title,
        fileUrl: storedUrl,
        notes: notes?.trim() || undefined,
        uploadedAt: new Date().toISOString(),
      },
    ];
  }

  return { slot, kycDocuments: kyc };
}

export async function signJsonDocuments(
  entityId: string,
  rawKyc: unknown,
  slots: DocumentSlotDefinition[],
  verified: boolean,
  defaultUploadedAt: Date | string,
  signFn: (raw?: string | null) => Promise<string>,
): Promise<{
  documents: SignedDocumentItem[];
  kycDocuments: Record<string, any>;
}> {
  const defaultIso =
    defaultUploadedAt instanceof Date ? defaultUploadedAt.toISOString() : String(defaultUploadedAt || new Date().toISOString());
  const isArray = Array.isArray(rawKyc);
  const clonedObj: Record<string, any> =
    !isArray && rawKyc && typeof rawKyc === 'object' ? { ...(rawKyc as Record<string, any>) } : {};

  for (const s of slots) {
    if (typeof clonedObj[s.urlKey] === 'string' && clonedObj[s.urlKey]) {
      clonedObj[s.urlKey] = await signFn(clonedObj[s.urlKey]);
    }
  }

  const rawDocsList = isArray
    ? rawKyc
    : Array.isArray(clonedObj.documents)
      ? clonedObj.documents
      : [];

  const signedList: SignedDocumentItem[] = await Promise.all(
    rawDocsList.map(async (doc: any, idx: number) => ({
      id: doc?.id || `${entityId}_doc_${idx}`,
      documentType: String(doc?.documentType || doc?.type || 'DOCUMENT').toUpperCase(),
      title: doc?.title || doc?.documentType || `Document ${idx + 1}`,
      fileUrl: await signFn(doc?.fileUrl || doc?.url),
      verified: doc?.verified === true || verified,
      uploadedAt: doc?.uploadedAt || defaultIso,
      ...(doc?.notes ? { notes: doc.notes } : {}),
    })),
  );

  const seenTypes = new Set(signedList.map((d) => d.documentType));
  for (const s of slots) {
    const signedUrl = clonedObj[s.urlKey];
    if (typeof signedUrl === 'string' && signedUrl && !seenTypes.has(s.canonicalType)) {
      signedList.push({
        id: `${entityId}_${s.canonicalType.toLowerCase()}`,
        documentType: s.canonicalType,
        title: s.title,
        fileUrl: signedUrl,
        verified,
        uploadedAt: defaultIso,
      });
      seenTypes.add(s.canonicalType);
    }
  }

  clonedObj.documents = signedList;
  return { documents: signedList, kycDocuments: clonedObj };
}
