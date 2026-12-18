'use client';

import { useState, useCallback } from 'react';
import { adminApi, complianceBlockersFromError } from '../lib/api/client';
import {
  DigioComplianceAlert,
  VerificationItem,
  VerificationRejectionItem,
} from '../lib/api/types';
import { ReviewModalMode } from '../components/verifications/VerificationReviewModal';

export function useVerificationActions(
  onStatusUpdated?: (
    id: string,
    status: 'VERIFIED' | 'REJECTED',
    reason?: string,
    rejectedItems?: VerificationRejectionItem[],
  ) => void,
) {
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  /** Issues the API returned with a 400 COMPLIANCE_BLOCKERS on the last approval attempt. */
  const [approvalBlockers, setApprovalBlockers] = useState<{ itemId: string; issues: DigioComplianceAlert[] } | null>(null);

  // Unified review checklist modal state (used for both Approve and Reject)
  const [isReviewModalOpen, setIsReviewModalOpen] = useState<boolean>(false);
  const [reviewModalMode, setReviewModalMode] = useState<ReviewModalMode>('APPROVE');
  const [reviewTarget, setReviewTarget] = useState<VerificationItem | null>(null);
  const [reviewOverrideReason, setReviewOverrideReason] = useState<string>('');

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  }, []);

  const openApproveReview = useCallback((item: VerificationItem, overrideReason?: string) => {
    setReviewTarget(item);
    setReviewModalMode('APPROVE');
    setReviewOverrideReason(overrideReason || '');
    setIsReviewModalOpen(true);
  }, []);

  const openDeclineDialog = useCallback((item: VerificationItem) => {
    setReviewTarget(item);
    setReviewModalMode('REJECT');
    setReviewOverrideReason('');
    setIsReviewModalOpen(true);
  }, []);

  const closeReviewModal = useCallback(() => {
    setIsReviewModalOpen(false);
    setReviewTarget(null);
    setReviewOverrideReason('');
  }, []);

  const approveApplication = useCallback(
    async (
      item: VerificationItem,
      notes?: string,
      overrideReason?: string,
      verifiedChecklist?: string[],
    ) => {
      setIsProcessing(true);
      setActionError(null);

      try {
        if (item.entityType === 'DRIVER') {
          await adminApi.verifyDriver(
            item.id,
            notes || 'Verified and approved by Super Admin',
            overrideReason || 'Approved by admin override',
            verifiedChecklist,
          );
        } else if (item.entityType === 'VEHICLE') {
          await adminApi.verifyVehicle(
            item.id,
            notes || 'Vehicle compliance verified and approved by Admin',
            verifiedChecklist,
          );
        } else if (item.entityType === 'VENDOR') {
          await adminApi.verifyVendor(
            item.id,
            notes || 'Verified and approved by Super Admin',
            verifiedChecklist,
          );
        } else if (item.entityType === 'BANK') {
          const targetId = item.entityId || item.id;
          if (item.bankOwnerType === 'FLEET') {
            await adminApi.verifyFleetBankAccount(item.fleetId || targetId, {
              action: 'APPROVE',
              notes: notes || 'Verified via Verification Center',
            });
          } else {
            await adminApi.reviewDriverBank(targetId, {
              status: 'VERIFIED',
              notes: notes || 'Verified via Verification Center',
            });
          }
        } else if (item.entityType === 'FLEET') {
          await adminApi.updateFleetStatus(item.id, 'ACTIVE', notes || 'Approved via Verification Center');
        } else if (item.entityType === 'CORPORATE') {
          await adminApi.updateCorporateTenant(item.id, { status: 'ACTIVE' });
        } else {
          showToast(`Unsupported entity type for approval: ${item.entityType}`);
          return false;
        }

        onStatusUpdated?.(item.id, 'VERIFIED');
        setApprovalBlockers(null);
        closeReviewModal();
        showToast(`Successfully approved ${item.name} (${item.entityType})`);
        return true;
      } catch (err: any) {
        const blockers = complianceBlockersFromError(err);
        if (blockers) {
          setApprovalBlockers({ itemId: item.id, issues: blockers });
          setActionError(err.message || 'Compliance blockers must be resolved or overridden with a reason');
          showToast(`${item.name} has compliance blockers: add an override reason to approve.`);
          return false;
        }
        setActionError(err.message || 'Verification update failed');
        showToast(`Failed to approve ${item.name}: ${err.message || 'Server error'}`);
        return false;
      } finally {
        setIsProcessing(false);
      }
    },
    [onStatusUpdated, showToast, closeReviewModal],
  );

  const rejectApplication = useCallback(
    async (
      item: VerificationItem,
      reason: string,
      rejectedItems: VerificationRejectionItem[],
    ) => {
      const cleanReason =
        reason.trim() ||
        'Application details do not meet platform verification standards.';

      setIsProcessing(true);
      setActionError(null);

      try {
        if (item.entityType === 'DRIVER') {
          await adminApi.rejectDriver(item.id, cleanReason, rejectedItems);
        } else if (item.entityType === 'VEHICLE') {
          await adminApi.rejectVehicle(item.id, cleanReason, rejectedItems);
        } else if (item.entityType === 'BANK') {
          const targetId = item.entityId || item.id;
          if (item.bankOwnerType === 'FLEET') {
            await adminApi.verifyFleetBankAccount(item.fleetId || targetId, {
              action: 'REJECT',
              rejectionReason: cleanReason,
            });
          } else {
            await adminApi.reviewDriverBank(targetId, {
              status: 'REJECTED',
              reason: cleanReason,
            });
          }
        } else if (item.entityType === 'FLEET') {
          await adminApi.updateFleetStatus(item.id, 'INACTIVE', cleanReason);
        } else if (item.entityType === 'CORPORATE') {
          await adminApi.updateCorporateTenant(item.id, { status: 'SUSPENDED' });
        } else {
          await adminApi.rejectVendor(item.id, cleanReason, rejectedItems);
        }

        onStatusUpdated?.(item.id, 'REJECTED', cleanReason, rejectedItems);
        showToast(`Declined application for ${item.name}. Feedback sent to user.`);
        closeReviewModal();
        return true;
      } catch (err: any) {
        setActionError(err.message || 'Decline update failed');
        showToast(`Failed to decline ${item.name}: ${err.message || 'Server error'}`);
        closeReviewModal();
        return false;
      } finally {
        setIsProcessing(false);
      }
    },
    [onStatusUpdated, showToast, closeReviewModal],
  );

  return {
    isProcessing,
    actionError,
    toastMessage,
    isReviewModalOpen,
    reviewModalMode,
    setReviewModalMode,
    reviewTarget,
    reviewOverrideReason,
    approvalBlockers,
    openApproveReview,
    openDeclineDialog,
    closeReviewModal,
    approveApplication,
    rejectApplication,
  };
}
