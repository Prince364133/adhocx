'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { adminApi, resolveDocumentUrl } from '../lib/api/client';
import {
  AdminFleetBankAccountSubmission,
  DriverListItem,
  VendorListItem,
  VerificationItem,
  VerificationRejectionItem,
} from '../lib/api/types';

export type EntityFilter = 'ALL' | 'DRIVER' | 'VEHICLE' | 'BANK' | 'FLEET' | 'VENDOR' | 'CORPORATE';
export type StatusFilter = 'ALL' | 'UNDER_REVIEW' | 'BANK_PENDING' | 'PENDING' | 'VERIFIED' | 'REJECTED';
export type BankOwnerFilter = 'ALL' | 'DRIVER' | 'FLEET';

function mapContextToEntityFilter(context?: string | null): EntityFilter {
  switch (context?.toLowerCase()) {
    case 'vehicle':
      return 'VEHICLE';
    case 'bank':
      return 'BANK';
    case 'fleet':
      return 'FLEET';
    case 'vendor':
      return 'VENDOR';
    case 'corporate':
      return 'CORPORATE';
    case 'all':
      return 'ALL';
    case 'driver':
    default:
      return 'DRIVER';
  }
}

export function useVerificationCenter(initialContext?: string | null) {
  const [items, setItems] = useState<VerificationItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [entityFilter, setEntityFilter] = useState<EntityFilter>(() =>
    mapContextToEntityFilter(initialContext),
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('UNDER_REVIEW');
  const [bankOwnerFilter, setBankOwnerFilter] = useState<BankOwnerFilter>('ALL');
  const [selectedItem, setSelectedItem] = useState<VerificationItem | null>(null);

  useEffect(() => {
    setEntityFilter(mapContextToEntityFilter(initialContext));
    setStatusFilter('UNDER_REVIEW');
    setBankOwnerFilter('ALL');
    setSelectedItem(null);
  }, [initialContext]);

  const loadVerifications = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      const [drivers, vendors, fleetsRes, corpRes, vehiclesRes, fleetBanksRes] = await Promise.all([
        adminApi.getDrivers().catch((err) => {
          console.warn('[VerificationCenter] Failed to fetch drivers:', err?.message || err);
          return [] as DriverListItem[];
        }),
        adminApi.getVendors().catch((err) => {
          console.warn('[VerificationCenter] Failed to fetch vendors:', err?.message || err);
          return [] as VendorListItem[];
        }),
        adminApi.listFleets({ limit: 100 }).catch(() => ({ items: [] as any[] })),
        adminApi.getCorporateTenants({ limit: 100 }).catch(() => ({ items: [] as any[] })),
        adminApi.listVehiclesForVerification({ scope: 'fleet', limit: 100 }).catch(() => ({ items: [] as any[] })),
        adminApi.listFleetBankAccounts().catch((err) => {
          console.warn('[VerificationCenter] Failed to fetch fleet bank accounts:', err?.message || err);
          return { items: [] as AdminFleetBankAccountSubmission[], counts: {} as Record<string, number> };
        }),
      ]);

      const normalizedDrivers: VerificationItem[] = (drivers || []).map((d: any) => {
        let docs: any[];
        const kycDocsObj = d.kycDocuments && typeof d.kycDocuments === 'object' ? d.kycDocuments : null;

        if (Array.isArray(kycDocsObj?.documents) && kycDocsObj.documents.length > 0) {
          docs = kycDocsObj.documents.map((doc: any, idx: number) => ({
            id: doc.id || `${d.id}_doc_${idx}`,
            documentType: doc.documentType || doc.type || 'DOCUMENT',
            title: doc.title || doc.documentType || `Document ${idx + 1}`,
            fileUrl: resolveDocumentUrl(doc.fileUrl || doc.url),
            verified: doc.verified === true || d.verificationStatus === 'VERIFIED',
            uploadedAt: doc.uploadedAt || d.updatedAt || d.createdAt,
          }));
        } else if (Array.isArray(d.kycDocuments) && d.kycDocuments.length > 0) {
          docs = d.kycDocuments.map((doc: any, idx: number) => ({
            id: `${d.id}_doc_${idx}`,
            documentType: doc.type || 'DOCUMENT',
            title: doc.title || doc.type || `Document ${idx + 1}`,
            fileUrl: resolveDocumentUrl(doc.url || doc.fileUrl),
            verified: d.verificationStatus === 'VERIFIED',
            uploadedAt: d.updatedAt || d.createdAt,
          }));
        } else if (Array.isArray(d.documents) && d.documents.length > 0) {
          docs = d.documents.map((doc: any) => ({
            ...doc,
            fileUrl: resolveDocumentUrl(doc.fileUrl || doc.url),
          }));
        } else {
          const profilePhoto = d.profilePhotoUrl || kycDocsObj?.profilePhotoUrl;
          docs = [
            ...(profilePhoto ? [{ id: `${d.id}_profile`, documentType: 'PROFILE_PHOTO', title: 'Driver Profile Photo', fileUrl: resolveDocumentUrl(profilePhoto), verified: d.verificationStatus === 'VERIFIED', uploadedAt: d.createdAt }] : []),
            ...(d.dlFrontUrl ? [{ id: `${d.id}_dl_front`, documentType: 'DRIVING_LICENSE_FRONT', title: 'Driving License (Front)', fileUrl: resolveDocumentUrl(d.dlFrontUrl), verified: d.verificationStatus === 'VERIFIED', uploadedAt: d.createdAt }] : []),
            ...(d.dlBackUrl ? [{ id: `${d.id}_dl_back`, documentType: 'DRIVING_LICENSE_BACK', title: 'Driving License (Back)', fileUrl: resolveDocumentUrl(d.dlBackUrl), verified: d.verificationStatus === 'VERIFIED', uploadedAt: d.createdAt }] : []),
            ...(d.rcFrontUrl ? [{ id: `${d.id}_rc_front`, documentType: 'RC_FRONT', title: 'Vehicle RC (Front)', fileUrl: resolveDocumentUrl(d.rcFrontUrl), verified: d.verificationStatus === 'VERIFIED', uploadedAt: d.createdAt }] : (d.rcDocUrl ? [{ id: `${d.id}_rc`, documentType: 'RC_BOOK', title: 'Vehicle RC Book', fileUrl: resolveDocumentUrl(d.rcDocUrl), verified: d.verificationStatus === 'VERIFIED', uploadedAt: d.createdAt }] : [])),
            ...(d.rcBackUrl ? [{ id: `${d.id}_rc_back`, documentType: 'RC_BACK', title: 'Commercial Vehicle Permit', fileUrl: resolveDocumentUrl(d.rcBackUrl), verified: d.verificationStatus === 'VERIFIED', uploadedAt: d.createdAt }] : []),
            ...(d.insuranceDocUrl ? [{ id: `${d.id}_ins`, documentType: 'INSURANCE', title: 'Vehicle Insurance', fileUrl: resolveDocumentUrl(d.insuranceDocUrl), verified: d.verificationStatus === 'VERIFIED', uploadedAt: d.createdAt }] : []),
            ...(d.vehiclePhotoUrl ? [{ id: `${d.id}_veh`, documentType: 'VEHICLE_PHOTO', title: 'Vehicle Photo', fileUrl: resolveDocumentUrl(d.vehiclePhotoUrl), verified: d.verificationStatus === 'VERIFIED', uploadedAt: d.createdAt }] : []),
            ...(d.aadharFrontUrl ? [{ id: `${d.id}_aadhar_front`, documentType: 'AADHAR_FRONT', title: 'Aadhar Card (Front)', fileUrl: resolveDocumentUrl(d.aadharFrontUrl), verified: d.verificationStatus === 'VERIFIED', uploadedAt: d.createdAt }] : []),
            ...(d.aadharBackUrl ? [{ id: `${d.id}_aadhar_back`, documentType: 'AADHAR_BACK', title: 'Aadhar Card (Back)', fileUrl: resolveDocumentUrl(d.aadharBackUrl), verified: d.verificationStatus === 'VERIFIED', uploadedAt: d.createdAt }] : []),
            ...(d.panDocUrl ? [{ id: `${d.id}_pan`, documentType: 'PAN_CARD', title: 'PAN Card', fileUrl: resolveDocumentUrl(d.panDocUrl), verified: d.verificationStatus === 'VERIFIED', uploadedAt: d.createdAt }] : []),
            ...((d.bankProofUrl || kycDocsObj?.bankProofUrl || kycDocsObj?.cancelledChequeUrl) ? [{ id: `${d.id}_bank_proof`, documentType: 'CANCELLED_CHEQUE', title: 'Cancelled Cheque / Bank Passbook', fileUrl: resolveDocumentUrl(d.bankProofUrl || kycDocsObj?.bankProofUrl || kycDocsObj?.cancelledChequeUrl), verified: d.verificationStatus === 'VERIFIED', uploadedAt: d.createdAt }] : []),
          ];
        }

        const rawBankNumber = d.bankAccountNumber || kycDocsObj?.bankAccountNumber || '';
        const rawBankIfsc = d.bankIfsc || kycDocsObj?.bankIfsc || '';
        const rawBankStatus = String(d.bankVerificationStatus || kycDocsObj?.bankVerificationStatus || '').toUpperCase();
        const bankVerificationStatus: VerificationItem['bankVerificationStatus'] =
          rawBankStatus === 'VERIFIED' || rawBankStatus === 'REJECTED' || rawBankStatus === 'PENDING'
            ? (rawBankStatus as VerificationItem['bankVerificationStatus'])
            : kycDocsObj?.bankVerified === true
              ? 'VERIFIED'
              : rawBankNumber && rawBankIfsc
                ? 'PENDING'
                : 'NOT_SUBMITTED';

        return {
          id: d.id,
          entityType: 'DRIVER',
          name: d.fullName || d.user?.fullName || 'Driver Applicant',
          phone: d.phone || d.user?.phone || '',
          email: d.email || d.user?.email || '',
          verificationStatus: d.verificationStatus || 'PENDING',
          verificationType: d.verificationType || 'ONBOARDING_VERIFICATION',
          pendingDocumentChanges: d.pendingDocumentChanges || null,
          rejectionReason: d.rejectionReason,
          rejectedItems: Array.isArray(d.rejectedItems) ? d.rejectedItems : undefined,
          isFleetDriver: Boolean(d.fleetId),
          fleetId: d.fleetId || undefined,
          fleetName: d.fleet?.name || undefined,
          fleetCode: d.fleet?.code || undefined,
          vehiclePlate: d.vehiclePlate || d.rcNumber || kycDocsObj?.rcNumber || '',
          vehicleType: d.vehicleType || '',
          vehicleModel: d.vehicleModel || '',
          vehicleColor: d.vehicleColor || kycDocsObj?.vehicleColor || '',
          modelYear: d.modelYear || kycDocsObj?.modelYear || '',
          dlNumber: d.dlNumber || kycDocsObj?.dlNumber || '',
          panNumber: d.panNumber || kycDocsObj?.panNumber || '',
          dateOfBirth: kycDocsObj?.dateOfBirth || '',
          gender: kycDocsObj?.gender || '',
          address: kycDocsObj?.address || '',
          emergencyContactName: kycDocsObj?.emergencyContactName || '',
          emergencyContactPhone: kycDocsObj?.emergencyContactPhone || '',
          bankAccountName: d.bankAccountName || kycDocsObj?.bankAccountName || '',
          bankAccountNumber: rawBankNumber,
          bankIfsc: rawBankIfsc ? String(rawBankIfsc).toUpperCase() : '',
          bankName: d.bankName || kycDocsObj?.bankName || '',
          upiId: d.upiId || kycDocsObj?.upiId || '',
          bankVerificationStatus,
          bankVerificationReason: d.bankVerificationReason || kycDocsObj?.bankVerificationReason || '',
          bankVerificationSubmittedAt: d.bankVerificationSubmittedAt || kycDocsObj?.bankVerificationSubmittedAt || '',
          bankVerificationUpdatedAt: d.bankVerificationUpdatedAt || kycDocsObj?.bankVerificationUpdatedAt || '',
          location: d.currentLocationAddress ? {
            latitude: d.currentLat || 0,
            longitude: d.currentLng || 0,
            address: d.currentLocationAddress,
          } : (kycDocsObj?.address ? {
            latitude: 0,
            longitude: 0,
            address: kycDocsObj.address,
          } : undefined),
          documents: docs,
          submittedAt: d.createdAt || new Date().toISOString(),
          updatedAt: d.updatedAt,
          latestApproval: d.latestApproval || null,
        };
      });

      const normalizedVendors: VerificationItem[] = (vendors || []).map((v: any) => {
        let rawVDocs: any[] = [];
        if (Array.isArray(v.documents) && v.documents.length > 0) {
          rawVDocs = v.documents;
        } else if (Array.isArray(v.kycDocuments?.documents) && v.kycDocuments.documents.length > 0) {
          rawVDocs = v.kycDocuments.documents;
        } else if (Array.isArray(v.kycDocuments) && v.kycDocuments.length > 0) {
          rawVDocs = v.kycDocuments;
        }
        const vDocs = rawVDocs.map((doc: any, idx: number) => ({
          id: doc.id || `${v.id}_vdoc_${idx}`,
          documentType: doc.documentType || doc.type || 'DOCUMENT',
          title: doc.title || doc.documentType || `Vendor Document ${idx + 1}`,
          fileUrl: resolveDocumentUrl(doc.fileUrl || doc.url),
          verified: doc.verified === true || v.verificationStatus === 'VERIFIED',
          uploadedAt: doc.uploadedAt || v.updatedAt || v.createdAt,
        }));

        return {
          id: v.id,
          entityType: 'VENDOR',
          name: v.fullName || v.contactPerson || v.user?.fullName || 'Vendor Partner',
          organizationName: v.organizationName || v.companyName || '',
          phone: v.phone || v.user?.phone || '',
          email: v.email || v.user?.email || '',
          verificationStatus: v.verificationStatus || 'PENDING',
          verificationType: v.verificationType || 'ONBOARDING_VERIFICATION',
          pendingDocumentChanges: v.pendingDocumentChanges || null,
          rejectionReason: v.rejectionReason,
          rejectedItems: Array.isArray(v.rejectedItems) ? v.rejectedItems : undefined,
          gstNumber: v.gstNumber || '',
          address: v.address || '',
          location: v.address ? {
            latitude: 0,
            longitude: 0,
            address: v.address,
          } : undefined,
          documents: vDocs,
          submittedAt: v.createdAt || new Date().toISOString(),
          updatedAt: v.updatedAt,
        };
      });

      const normalizeDocs = (entityId: string, rawKyc: any, existingDocs: any, isVerified: boolean, fallbackTs: string) => {
        const list = Array.isArray(existingDocs) && existingDocs.length > 0
          ? existingDocs
          : Array.isArray(rawKyc?.documents) && rawKyc.documents.length > 0
            ? rawKyc.documents
            : Array.isArray(rawKyc) && rawKyc.length > 0
              ? rawKyc
              : [];
        return list.map((doc: any, idx: number) => ({
          id: doc.id || `${entityId}_doc_${idx}`,
          documentType: doc.documentType || doc.type || 'DOCUMENT',
          title: doc.title || doc.documentType || `Document ${idx + 1}`,
          fileUrl: resolveDocumentUrl(doc.fileUrl || doc.url),
          verified: doc.verified === true || isVerified,
          uploadedAt: doc.uploadedAt || fallbackTs,
        }));
      };

      const normalizedFleets: VerificationItem[] = (fleetsRes?.items || []).map((f: any) => ({
        id: f.id,
        entityType: 'FLEET',
        name: f.ownerName || f.name || 'Fleet Partner',
        organizationName: f.name || '',
        phone: f.phone || '',
        email: f.email || '',
        verificationStatus: f.status === 'ACTIVE' ? 'VERIFIED' : 'UNDER_REVIEW',
        address: f.city || '',
        documents: normalizeDocs(f.id, f.kycDocuments, f.documents, f.status === 'ACTIVE', f.updatedAt || f.createdAt),
        submittedAt: f.createdAt || new Date().toISOString(),
        updatedAt: f.updatedAt,
      }));

      const normalizedCorporates: VerificationItem[] = (corpRes?.items || []).map((c: any) => ({
        id: c.id,
        entityType: 'CORPORATE',
        name: c.name || 'Corporate Client',
        organizationName: c.name || '',
        phone: c.primaryContactPhone || c.contactPhone || '',
        email: c.primaryContactEmail || c.contactEmail || '',
        verificationStatus: c.status === 'ACTIVE' || c.isActive ? 'VERIFIED' : c.status === 'SUSPENDED' ? 'REJECTED' : 'UNDER_REVIEW',
        documents: normalizeDocs(c.id, c.kycDocuments, c.documents, c.status === 'ACTIVE' || Boolean(c.isActive), c.updatedAt || c.createdAt),
        submittedAt: c.createdAt || new Date().toISOString(),
        updatedAt: c.updatedAt,
      }));

      const sortedDrivers = [...normalizedDrivers].sort((a, b) => {
        const aTime = new Date(a.updatedAt || a.submittedAt).getTime() || 0;
        const bTime = new Date(b.updatedAt || b.submittedAt).getTime() || 0;
        return bTime - aTime;
      });

      const normalizedVehicles: VerificationItem[] = (vehiclesRes?.items || []).map((v: any) => ({
        id: v.id,
        entityType: 'VEHICLE',
        name: v.registrationNumber || 'Fleet Vehicle',
        organizationName: v.fleet ? `${v.fleet.name} (${v.fleet.code})` : undefined,
        phone: v.submittedByAdmin?.phone || v.fleet?.phone || '',
        email: undefined,
        verificationStatus: v.verificationStatus || 'PENDING',
        rejectionReason: v.rejectionReason || undefined,
        rejectedItems: Array.isArray(v.rejectedItems) ? v.rejectedItems : undefined,
        fleetId: v.fleetId || v.fleet?.id || undefined,
        fleetName: v.fleet?.name || undefined,
        fleetCode: v.fleet?.code || undefined,
        submittedByName: v.submittedByAdmin?.fullName || v.fleet?.ownerName || undefined,
        submittedByPhone: v.submittedByAdmin?.phone || v.fleet?.phone || undefined,
        vehiclePlate: v.registrationNumber,
        vehicleType: v.vehicleType,
        vehicleModel: [v.make, v.model].filter(Boolean).join(' '),
        vehicleColor: v.color || undefined,
        modelYear: v.modelYear ? String(v.modelYear) : undefined,
        fuelType: v.fuelType || undefined,
        seatCapacity: v.seatCapacity ?? undefined,
        insuranceExpiry: v.insuranceExpiry || undefined,
        permitExpiry: v.permitExpiry || undefined,
        fitnessExpiry: v.fitnessExpiry || undefined,
        pucExpiry: v.pucExpiry || undefined,
        documents: (Array.isArray(v.documents) ? v.documents : []).map((doc: any, idx: number) => ({
          id: doc.id || `${v.id}_vdoc_${idx}`,
          documentType: doc.documentType || 'DOCUMENT',
          title: doc.title || doc.documentType || `Document ${idx + 1}`,
          fileUrl: resolveDocumentUrl(doc.fileUrl || doc.url),
          verified: doc.verified === true || v.verificationStatus === 'VERIFIED',
          uploadedAt: doc.uploadedAt || v.updatedAt || v.createdAt,
        })),
        submittedAt: v.submittedAt || v.createdAt || new Date().toISOString(),
        updatedAt: v.updatedAt,
      }));

      const normalizedDriverBanks: VerificationItem[] = sortedDrivers
        .filter((d) => Boolean(d.bankAccountNumber && d.bankIfsc))
        .map((d) => {
          const bankStatus = d.bankVerificationStatus || 'PENDING';
          const mappedStatus: VerificationItem['verificationStatus'] =
            bankStatus === 'VERIFIED'
              ? 'VERIFIED'
              : bankStatus === 'REJECTED'
                ? 'REJECTED'
                : 'UNDER_REVIEW';
          const bankProofDocs = (d.documents || []).filter((doc) => {
            const dt = String(doc.documentType || '').toUpperCase();
            return dt === 'CANCELLED_CHEQUE' || dt === 'BANK_PASSBOOK' || dt === 'BANK_PROOF';
          });
          return {
            id: `bank_driver_${d.id}`,
            entityId: d.id,
            entityType: 'BANK' as const,
            bankOwnerType: 'DRIVER' as const,
            name: d.bankAccountName || d.name || 'Driver Account',
            organizationName: `Driver · ${d.name}${d.fleetName ? ` (${d.fleetName})` : ''}`,
            phone: d.phone,
            email: d.email,
            verificationStatus: mappedStatus,
            rejectionReason: bankStatus === 'REJECTED' ? d.bankVerificationReason : undefined,
            isFleetDriver: d.isFleetDriver,
            fleetId: d.fleetId,
            fleetName: d.fleetName,
            fleetCode: d.fleetCode,
            bankAccountName: d.bankAccountName,
            bankAccountNumber: d.bankAccountNumber,
            bankIfsc: d.bankIfsc,
            bankName: d.bankName,
            upiId: d.upiId,
            bankVerificationStatus: bankStatus,
            bankVerificationReason: d.bankVerificationReason,
            bankVerificationSubmittedAt: d.bankVerificationSubmittedAt,
            bankVerificationUpdatedAt: d.bankVerificationUpdatedAt,
            documents: bankProofDocs,
            submittedAt: d.bankVerificationSubmittedAt || d.submittedAt,
            updatedAt: d.bankVerificationUpdatedAt || d.bankVerificationSubmittedAt || d.updatedAt,
          };
        });

      const normalizedFleetBanks: VerificationItem[] = (fleetBanksRes?.items || []).map((fb) => {
        const mappedStatus: VerificationItem['verificationStatus'] =
          fb.status === 'VERIFIED'
            ? 'VERIFIED'
            : fb.status === 'REJECTED'
              ? 'REJECTED'
              : 'UNDER_REVIEW';
        return {
          id: `bank_fleet_${fb.fleetId}`,
          entityId: fb.fleetId,
          entityType: 'BANK' as const,
          bankOwnerType: 'FLEET' as const,
          name: fb.accountHolderName || fb.fleetName || fb.ownerName || 'Fleet Account',
          organizationName: `Fleet · ${fb.fleetName}${fb.fleetCode ? ` (${fb.fleetCode})` : ''}`,
          phone: fb.phone || '',
          email: fb.email || undefined,
          verificationStatus: mappedStatus,
          rejectionReason: fb.status === 'REJECTED' ? fb.rejectionReason : undefined,
          fleetId: fb.fleetId,
          fleetName: fb.fleetName,
          fleetCode: fb.fleetCode,
          submittedByName: fb.ownerName,
          submittedByPhone: fb.phone,
          address: fb.city || undefined,
          bankAccountName: fb.accountHolderName,
          bankAccountNumber: fb.accountNumber,
          bankIfsc: fb.ifsc,
          bankName: fb.bankName,
          branchName: fb.branchName || undefined,
          upiId: fb.upiId || undefined,
          bankVerificationStatus: fb.status,
          bankVerificationReason: fb.rejectionReason,
          bankVerificationSubmittedAt: fb.submittedAt,
          bankVerificationUpdatedAt: fb.verifiedAt,
          documents: [],
          submittedAt: fb.submittedAt,
          updatedAt: fb.verifiedAt || fb.submittedAt,
        };
      });

      const sortedBanks = [...normalizedDriverBanks, ...normalizedFleetBanks].sort((a, b) => {
        const rank = (s: VerificationItem['verificationStatus']) =>
          s === 'UNDER_REVIEW' ? 0 : s === 'REJECTED' ? 1 : 2;
        const rDiff = rank(a.verificationStatus) - rank(b.verificationStatus);
        if (rDiff !== 0) return rDiff;
        const aTime = new Date(a.updatedAt || a.submittedAt).getTime() || 0;
        const bTime = new Date(b.updatedAt || b.submittedAt).getTime() || 0;
        return bTime - aTime;
      });

      const combined = [
        ...sortedDrivers,
        ...normalizedVehicles,
        ...sortedBanks,
        ...normalizedFleets,
        ...normalizedVendors,
        ...normalizedCorporates,
      ];
      setItems(combined);
      setSelectedItem((prev) => {
        if (!prev) return null;
        return combined.find((entry) => entry.id === prev.id && entry.entityType === prev.entityType) || prev;
      });
    } catch (e: any) {
      setError(e.message || 'Failed to load verification queue');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadVerifications();
  }, [loadVerifications]);

  // Filtered Items Computation
  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      // Entity filter
      if (entityFilter !== 'ALL' && item.entityType !== entityFilter) {
        return false;
      }

      if (entityFilter === 'BANK' && bankOwnerFilter !== 'ALL') {
        if (item.bankOwnerType !== bankOwnerFilter) {
          return false;
        }
      }

      // Status filter
      if (statusFilter === 'BANK_PENDING') {
        if (
          !(
            (item.entityType === 'DRIVER' || item.entityType === 'BANK') &&
            item.bankVerificationStatus === 'PENDING'
          )
        ) {
          return false;
        }
      } else if (statusFilter !== 'ALL') {
        if (item.verificationStatus !== statusFilter) {
          return false;
        }
      }

      // Search query
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase().trim();
        const matchesName = item.name.toLowerCase().includes(query);
        const matchesOrg = item.organizationName?.toLowerCase().includes(query) || false;
        const matchesPhone = item.phone.includes(query);
        const matchesEmail = item.email?.toLowerCase().includes(query) || false;
        const matchesPlate = item.vehiclePlate?.toLowerCase().includes(query) || false;
        const matchesFleet =
          (item.fleetName?.toLowerCase().includes(query) || false) ||
          (item.fleetCode?.toLowerCase().includes(query) || false);
        const matchesGst = item.gstNumber?.toLowerCase().includes(query) || false;
        const matchesBankHolder = item.bankAccountName?.toLowerCase().includes(query) || false;
        const matchesBankNumber = item.bankAccountNumber?.toLowerCase().includes(query) || false;
        const matchesIfsc = item.bankIfsc?.toLowerCase().includes(query) || false;
        const matchesBankName = item.bankName?.toLowerCase().includes(query) || false;
        const matchesBranch = item.branchName?.toLowerCase().includes(query) || false;

        return (
          matchesName ||
          matchesOrg ||
          matchesPhone ||
          matchesEmail ||
          matchesPlate ||
          matchesFleet ||
          matchesGst ||
          matchesBankHolder ||
          matchesBankNumber ||
          matchesIfsc ||
          matchesBankName ||
          matchesBranch
        );
      }

      return true;
    });
  }, [items, entityFilter, bankOwnerFilter, statusFilter, searchQuery]);

  // Summary Metrics Computation (scoped to active entityFilter when contextualized)
  const stats = useMemo(() => {
    const scopedItems =
      entityFilter === 'ALL'
        ? items
        : items.filter((i) => i.entityType === entityFilter);
    const underReview = scopedItems.filter(
      (i) => i.verificationStatus === 'UNDER_REVIEW',
    ).length;
    const incompleteDrafts = scopedItems.filter(
      (i) => i.verificationStatus === 'PENDING',
    ).length;
    const driversPending = scopedItems.filter(
      (i) => i.entityType === 'DRIVER' && i.verificationStatus === 'UNDER_REVIEW',
    ).length;
    const bankPending = scopedItems.filter(
      (i) =>
        (i.entityType === 'DRIVER' || i.entityType === 'BANK') &&
        i.bankVerificationStatus === 'PENDING',
    ).length;
    const driverBankTotal = scopedItems.filter(
      (i) => i.entityType === 'BANK' && i.bankOwnerType === 'DRIVER',
    ).length;
    const fleetBankTotal = scopedItems.filter(
      (i) => i.entityType === 'BANK' && i.bankOwnerType === 'FLEET',
    ).length;
    const driverBankPending = scopedItems.filter(
      (i) =>
        i.entityType === 'BANK' &&
        i.bankOwnerType === 'DRIVER' &&
        i.verificationStatus === 'UNDER_REVIEW',
    ).length;
    const fleetBankPending = scopedItems.filter(
      (i) =>
        i.entityType === 'BANK' &&
        i.bankOwnerType === 'FLEET' &&
        i.verificationStatus === 'UNDER_REVIEW',
    ).length;
    const vendorsPending = scopedItems.filter(
      (i) => i.entityType === 'VENDOR' && i.verificationStatus === 'UNDER_REVIEW',
    ).length;
    const vehiclesPending = scopedItems.filter(
      (i) => i.entityType === 'VEHICLE' && i.verificationStatus === 'UNDER_REVIEW',
    ).length;
    const verifiedTotal = scopedItems.filter((i) => i.verificationStatus === 'VERIFIED').length;
    const rejectedTotal = scopedItems.filter((i) => i.verificationStatus === 'REJECTED').length;

    return {
      underReview,
      incompleteDrafts,
      driversPending,
      bankPending,
      driverBankTotal,
      fleetBankTotal,
      driverBankPending,
      fleetBankPending,
      vehiclesPending,
      vendorsPending,
      verifiedTotal,
      rejectedTotal,
      totalQueue: scopedItems.length,
    };
  }, [items, entityFilter]);

  const updateItemStatus = useCallback(
    (
      id: string,
      status: 'VERIFIED' | 'REJECTED',
      reason?: string,
      rejectedItems?: VerificationRejectionItem[],
    ) => {
      setItems((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                verificationStatus: status,
                ...(item.entityType === 'BANK'
                  ? {
                      bankVerificationStatus: status,
                      bankVerificationReason: status === 'REJECTED' ? reason : undefined,
                      bankVerificationUpdatedAt: new Date().toISOString(),
                    }
                  : {}),
                rejectionReason: status === 'VERIFIED' ? undefined : reason,
                rejectedItems: status === 'REJECTED' ? rejectedItems : undefined,
                updatedAt: new Date().toISOString(),
              }
            : item,
        ),
      );

      if (selectedItem && selectedItem.id === id) {
        setSelectedItem((prev) =>
          prev
            ? {
                ...prev,
                verificationStatus: status,
                ...(prev.entityType === 'BANK'
                  ? {
                      bankVerificationStatus: status,
                      bankVerificationReason: status === 'REJECTED' ? reason : undefined,
                      bankVerificationUpdatedAt: new Date().toISOString(),
                    }
                  : {}),
                rejectionReason: status === 'VERIFIED' ? undefined : reason,
                rejectedItems: status === 'REJECTED' ? rejectedItems : undefined,
                updatedAt: new Date().toISOString(),
              }
            : null,
        );
      }
    },
    [selectedItem],
  );

  return {
    items: filteredItems,
    allItems: items,
    stats,
    isLoading,
    error,
    searchQuery,
    setSearchQuery,
    entityFilter,
    setEntityFilter,
    statusFilter,
    setStatusFilter,
    bankOwnerFilter,
    setBankOwnerFilter,
    selectedItem,
    setSelectedItem,
    refreshQueue: loadVerifications,
    updateItemStatus,
  };
}
