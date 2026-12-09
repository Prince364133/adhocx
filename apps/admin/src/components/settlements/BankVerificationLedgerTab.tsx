"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Clock, Landmark, RefreshCw } from "lucide-react";
import { adminApi } from "../../lib/api/client";
import type { FinanceEnterpriseSummary } from "../../lib/api/types";
import {
  Button,
  DataTable,
  FeedbackBanner,
  FilterBar,
  KpiStrip,
  StatusBadge,
  type Column,
} from "../common";

type BankAccountRow = FinanceEnterpriseSummary["bankLedger"]["accounts"][number];

export const BankVerificationLedgerTab: React.FC = () => {
  const [ownerFilter, setOwnerFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [summary, setSummary] = useState<FinanceEnterpriseSummary["bankLedger"] | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLedger = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getFinanceEnterpriseSummary();
      setSummary(res.bankLedger);
    } catch (err: any) {
      setError(err?.message || "Failed to load unified bank verification ledger.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLedger();
  }, [loadLedger]);

  const filtered = useMemo(() => {
    const rows = summary?.accounts || [];
    const q = search.trim().toLowerCase();
    return rows.filter((b) => {
      if (ownerFilter !== "ALL" && b.ownerType !== ownerFilter) return false;
      if (!q) return true;
      return (
        b.ownerName.toLowerCase().includes(q) ||
        b.accountHolderName.toLowerCase().includes(q) ||
        b.ifsc.toLowerCase().includes(q) ||
        b.bankName.toLowerCase().includes(q)
      );
    });
  }, [summary, ownerFilter, search]);

  const columns: Column<BankAccountRow>[] = [
    {
      key: "ownerName",
      header: "BENEFICIARY / HOLDER",
      sortable: true,
      sortValue: (r) => r.ownerName,
      render: (r) => (
        <div>
          <div className="font-semibold text-primary text-xs">{r.ownerName}</div>
          <div className="text-xs text-muted">
            Holder: {r.accountHolderName} ({r.ownerType})
          </div>
        </div>
      ),
    },
    {
      key: "maskedAccountNumber",
      header: "ACCOUNT & IFSC",
      render: (r) => (
        <div>
          <div className="text-mono font-semibold text-primary text-xs">
            {r.maskedAccountNumber}
          </div>
          <div className="text-mono text-xs text-brand">
            {r.ifsc} · {r.bankName}
          </div>
        </div>
      ),
    },
    {
      key: "source",
      header: "VERIFICATION SOURCE",
      sortable: true,
      sortValue: (r) => r.source,
      render: (r) => <span className="text-xs text-secondary">{r.source}</span>,
    },
    {
      key: "verificationStatus",
      header: "STATUS",
      sortable: true,
      sortValue: (r) => r.verificationStatus,
      render: (r) => <StatusBadge status={r.verificationStatus} size="sm" />,
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <FeedbackBanner
          type="error"
          message={error}
          onDismiss={() => setError(null)}
          action={
            <Button variant="outline" size="sm" onClick={() => void loadLedger()}>
              Retry
            </Button>
          }
        />
      )}

      <KpiStrip
        columns={3}
        items={[
          {
            id: "total",
            label: "Beneficiary Bank Accounts",
            value: summary?.totalAccounts ?? 0,
            subtext: "Unique Driver & Fleet payout profiles",
            icon: <Landmark size={16} color="var(--text-brand)" />,
            tone: "primary",
          },
          {
            id: "verified",
            label: "Verified Accounts",
            value: summary?.verifiedCount ?? 0,
            subtext: "Cleared via Digio penny-drop or admin",
            icon: <CheckCircle2 size={16} color="var(--color-success)" />,
            tone: "success",
          },
          {
            id: "pending",
            label: "Pending / Unverified",
            value: summary?.pendingCount ?? 0,
            subtext: "Require verification before settlement",
            icon: <Clock size={16} color="var(--color-warning)" />,
            tone: "warning",
          },
        ]}
      />

      <FilterBar
        tabs={[
          { id: "ALL", label: "All Accounts" },
          { id: "DRIVER", label: "Drivers" },
          { id: "FLEET", label: "Fleets" },
        ]}
        activeTab={ownerFilter}
        onTabChange={setOwnerFilter}
        searchQuery={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search holder name, IFSC, or bank..."
        rightSlot={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadLedger()}
            leftIcon={<RefreshCw size={13} />}
          >
            Refresh
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={filtered}
        keyExtractor={(r) => r.id}
        loading={loading}
        emptyTitle="No bank accounts logged"
        emptySubtitle="Driver and Fleet payout bank verification records appear here."
      />
    </div>
  );
};
