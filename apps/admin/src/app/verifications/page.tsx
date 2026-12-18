"use client";

import React, { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Bell, Clock, Landmark, ShieldCheck } from "lucide-react";
import { Button, FeedbackBanner, PageHeader } from "../../components/common";
import { VerificationStatsHeader } from "../../components/verifications/VerificationStatsHeader";
import { VerificationFilterBar } from "../../components/verifications/VerificationFilterBar";
import { VerificationCard } from "../../components/verifications/VerificationCard";
import { VerificationDetailModal } from "../../components/verifications/VerificationDetailModal";
import { VerificationReviewModal } from "../../components/verifications/VerificationReviewModal";
import { useVerificationCenter } from "../../hooks/useVerificationCenter";
import { useVerificationActions } from "../../hooks/useVerificationActions";

const CONTEXT_TITLES: Record<string, string> = {
  driver: "Verification Center · Driver",
  vehicle: "Verification Center · Vehicle",
  bank: "Verification Center · Bank",
  fleet: "Fleet · Verification Center",
  vendor: "Vendors · Verification Center",
  corporate: "Corporate · Verification Center",
};

const CONTEXT_SUBTITLES: Record<string, string> = {
  driver: "Review, authenticate, and manage driver KYC, licenses, and onboarding submissions",
  vehicle: "Review, authenticate, and approve fleet vehicles submitted from the Fleet Panel",
  bank: "Verify Driver and Fleet payout bank accounts via Digio penny-drop or manual review",
};

function VerificationCenterContent() {
  const searchParams = useSearchParams();
  const contextParam = (searchParams.get("context") || "driver").toLowerCase();

  const {
    items,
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
    refreshQueue,
    updateItemStatus,
  } = useVerificationCenter(contextParam);

  const {
    isProcessing,
    toastMessage,
    isReviewModalOpen,
    reviewModalMode,
    setReviewModalMode,
    reviewTarget,
    reviewOverrideReason,
    approveApplication,
    rejectApplication,
    approvalBlockers,
    openApproveReview,
    openDeclineDialog,
    closeReviewModal,
  } = useVerificationActions(updateItemStatus);

  return (
    <main className="admin-page">
      <PageHeader
        title={CONTEXT_TITLES[contextParam] || "Verification Center"}
        subtitle={
          CONTEXT_SUBTITLES[contextParam] ||
          "Review, authenticate, and manage KYC submissions and enterprise applications"
        }
        liveStatus="KYC Pipeline Active"
      />

      <div className="flex flex-col gap-4">
        {/* Toast Feedback Notification */}
        {toastMessage && (
          <div
            className="animate-toast-in bg-surface text-primary font-semibold flex items-center fixed text-body-lg"
            style={{
              top: "20px",
              right: "20px",
              border: "1px solid var(--border-focus)",
              padding: "0.75rem 1.15rem",
              borderRadius: "10px",
              boxShadow: "var(--shadow-lg)",
              zIndex: 200,
              gap: "0.625rem",
            }}
          >
            <Bell size={16} color="var(--text-brand)" />
            <span>{toastMessage}</span>
          </div>
        )}

        {/* 1. Metric Counter Cards */}
        <VerificationStatsHeader stats={stats} scopedContext={contextParam} />

        {/* 2. Multi-Filter & Search Bar */}
        <VerificationFilterBar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          entityFilter={entityFilter}
          onEntityFilterChange={setEntityFilter}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          bankOwnerFilter={bankOwnerFilter}
          onBankOwnerFilterChange={setBankOwnerFilter}
          onRefresh={refreshQueue}
          isLoading={isLoading}
          totalCount={items.length}
          bankPendingCount={stats.bankPending}
          scopedContext={contextParam}
        />

        {/* Bank Details Verification Queue Callout for Drivers */}
        {stats.bankPending > 0 &&
          entityFilter === "DRIVER" &&
          statusFilter !== "BANK_PENDING" && (
            <div
              className="bg-surface border flex items-center justify-between gap-3 flex-wrap"
              style={{
                padding: "0.75rem 1rem",
                borderRadius: "10px",
                borderColor: "rgba(245, 158, 11, 0.4)",
                background: "rgba(245, 158, 11, 0.08)",
              }}
            >
              <div className="flex items-center gap-2.5 text-sm font-medium text-primary">
                <Landmark size={16} color="#d97706" />
                <span>
                  <strong>{stats.bankPending}</strong> driver
                  {stats.bankPending === 1 ? " has" : "s have"} submitted bank
                  details awaiting verification (including already-verified
                  drivers who updated payout details).
                </span>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setStatusFilter("BANK_PENDING");
                }}
              >
                Review Pending Bank Details ({stats.bankPending})
              </Button>
            </div>
          )}

        {/* 3. Verification Card Grid */}
        {error && <FeedbackBanner type="error" message={error} />}

        {isLoading ? (
          <div
            className="flex flex-col items-center justify-center gap-3 text-muted bg-surface border text-body-lg"
            style={{ padding: "3.25rem 1.5rem", borderRadius: "12px" }}
          >
            <Clock size={26} color="var(--text-brand)" />
            <div>Loading verification queue from secure storage...</div>
          </div>
        ) : items.length === 0 ? (
          <div
            className="bg-surface border py-12 px-6 text-center flex flex-col items-center gap-relaxed"
            style={{ borderRadius: "12px" }}
          >
            <div
              className="rounded-full bg-brand-subtle flex items-center justify-center text-brand"
              style={{ width: "52px", height: "52px" }}
            >
              <ShieldCheck size={20} />
            </div>
            <div>
              <h3
                className="font-bold text-primary m-0"
                style={{ fontSize: "1.06rem" }}
              >
                No Submissions in This Filter
              </h3>
              <p className="text-base text-muted mt-1">
                {contextParam === "vehicle"
                  ? "All vehicles submitted from the Fleet Panel have been reviewed or match no filter."
                  : contextParam === "bank"
                    ? "All submitted driver and fleet bank accounts have been reviewed or match no filter."
                    : "All submitted driver KYC applications have been reviewed or match no search query."}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSearchQuery("");
                setBankOwnerFilter("ALL");
                setStatusFilter("ALL");
              }}
            >
              Reset Filters
            </Button>
          </div>
        ) : (
          <div
            className="verification-card-grid grid gap-4"
          >
            {items.map((item) => (
              <VerificationCard
                key={item.id}
                item={item}
                onSelect={(selected) => setSelectedItem(selected)}
                onApproveQuick={(target) => openApproveReview(target)}
                onDeclineQuick={(target) => openDeclineDialog(target)}
              />
            ))}
          </div>
        )}
      </div>

      {/* 4. Slide-Over Detailed Inspector */}
      <VerificationDetailModal
        item={selectedItem}
        onClose={() => setSelectedItem(null)}
        onApprove={(target, overrideReason) =>
          openApproveReview(target, overrideReason)
        }
        onDecline={(target) => openDeclineDialog(target)}
        isProcessing={isProcessing}
        onRefreshQueue={refreshQueue}
        approvalBlockers={
          approvalBlockers &&
          selectedItem &&
          approvalBlockers.itemId === selectedItem.id
            ? approvalBlockers.issues
            : undefined
        }
      />

      {/* 5. Review Checklist Modal (Approve & Reject) */}
      <VerificationReviewModal
        isOpen={isReviewModalOpen}
        mode={reviewModalMode}
        target={reviewTarget}
        isProcessing={isProcessing}
        initialOverrideReason={reviewOverrideReason}
        approvalBlockers={
          approvalBlockers &&
          reviewTarget &&
          approvalBlockers.itemId === reviewTarget.id
            ? approvalBlockers.issues
            : undefined
        }
        onModeChange={setReviewModalMode}
        onConfirmApprove={({ item, notes, overrideReason, verifiedChecklist }) =>
          approveApplication(item, notes, overrideReason, verifiedChecklist)
        }
        onConfirmReject={({ item, reason, rejectedItems }) =>
          rejectApplication(item, reason, rejectedItems)
        }
        onClose={closeReviewModal}
      />
    </main>
  );
}

export default function VerificationCenterPage() {
  return (
    <Suspense
      fallback={
        <main className="admin-page">
          <div className="text-muted text-body-lg p-6">Loading Verification Center...</div>
        </main>
      }
    >
      <VerificationCenterContent />
    </Suspense>
  );
}
