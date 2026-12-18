"use client";

import React, { useEffect, useState, useMemo, useCallback, useRef } from "react";
import Link from "next/link";
import {
  Truck,
  Plus,
  Copy,
  Check,
  Phone,
  Mail,
  MapPin,
  Users,
  Eye,
  EyeOff,
  KeyRound,
  Edit2,
  Power,
  RotateCcw,
  CheckCircle2,
  XCircle,
  Shield,
  Star,
  ExternalLink,
  Trash2,
} from "lucide-react";
import { FleetPortalAccessTab } from "../../components/fleet/FleetPortalAccessTab";
import { FleetShortfallsTab } from "../../components/fleet/FleetShortfallsTab";
import { FleetIntelligenceTab } from "../../components/fleet/FleetIntelligenceTab";
import { EntityDocumentsSection } from "../../components/verifications/EntityDocumentsSection";
import { adminApi } from "../../lib/api/client";
import {
  FleetListItem,
  FleetDetail,
  FleetMetrics,
} from "../../lib/api/types";
import {
  PageHeader,
  FilterBar,
  DataTable,
  Column,
  StatusBadge,
  Button,
  KpiStrip,
  Drawer,
  FeedbackBanner,
  ConfirmDialog,
  TableLoadingSkeleton,
  EmptyState,
  ErrorState,
} from "../../components/common";

const STATUS_TABS = [
  { id: "ALL", label: "All Fleets" },
  { id: "ACTIVE", label: "Active Fleets" },
  { id: "INACTIVE", label: "Inactive Fleets" },
];

export default function FleetListPage() {
  const [fleets, setFleets] = useState<FleetListItem[]>([]);
  const [metrics, setMetrics] = useState<FleetMetrics>({
    totalFleets: 0,
    activeFleets: 0,
    inactiveFleets: 0,
    totalFleetDrivers: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // Filters & Pagination
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [payoutStatusFilter, setPayoutStatusFilter] = useState("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Copy feedback
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Drawer & Modals state
  const [selectedFleetId, setSelectedFleetId] = useState<string | null>(null);
  const [fleetDetail, setFleetDetail] = useState<FleetDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [activeDetailTab, setActiveDetailTab] = useState<
    "overview" | "drivers" | "activity" | "history" | "financials" | "portal" | "shortfalls" | "intelligence"
  >("overview");
  const [assignDriverIdInput, setAssignDriverIdInput] = useState("");
  const [driverActionSubmitting, setDriverActionSubmitting] = useState(false);

  const handleSubTabNotify = useCallback(
    (type: "success" | "error", message: string) => {
      setFeedback({ type, message });
    },
    [],
  );

  // Create Fleet Side Drawer
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [showPortalPassword, setShowPortalPassword] = useState(false);
  const [profilePhotoFile, setProfilePhotoFile] = useState<File | null>(null);
  const profilePhotoInputRef = useRef<HTMLInputElement>(null);
  const [createForm, setCreateForm] = useState({
    name: "",
    code: "",
    ownerName: "",
    phone: "",
    email: "",
    city: "",
    address: "",
    gstin: "",
    notes: "",
    portalPassword: "",
    confirmPortalPassword: "",
  });

  // Edit Fleet Modal
  const [editingFleet, setEditingFleet] = useState<FleetListItem | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editForm, setEditForm] = useState({
    name: "",
    ownerName: "",
    phone: "",
    email: "",
    city: "",
    address: "",
    gstin: "",
    notes: "",
  });

  // Status Change Dialog
  const [statusTargetFleet, setStatusTargetFleet] = useState<FleetListItem | null>(null);
  const [statusSubmitting, setStatusSubmitting] = useState(false);

  // Regenerate Code Dialog
  const [regenTargetFleet, setRegenTargetFleet] = useState<FleetListItem | null>(null);
  const [regenSubmitting, setRegenSubmitting] = useState(false);

  // Delete Fleet Dialog
  const [deleteTargetFleet, setDeleteTargetFleet] = useState<FleetListItem | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [transferTargetByDriver, setTransferTargetByDriver] = useState<Record<string, string>>({});

  const fetchFleets = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    setError(null);
    try {
      const res = await adminApi.listFleets({
        search: searchQuery.trim() || undefined,
        status: statusFilter,
        payoutStatus: payoutStatusFilter,
        page: currentPage,
        limit: 15,
      });
      setFleets(res.items || []);
      setTotalPages(res.totalPages || 1);
      setTotalCount(res.total || 0);
      if (res.metrics) {
        setMetrics(res.metrics);
      }
    } catch (err: any) {
      console.error("Failed to load fleets:", err);
      setError(err?.message || "Failed to load platform fleets.");
    } finally {
      if (!isSilent) setLoading(false);
    }
  }, [searchQuery, statusFilter, payoutStatusFilter, currentPage]);

  useEffect(() => {
    void fetchFleets();
  }, [fetchFleets]);

  // Load detailed fleet when selected
  useEffect(() => {
    if (!selectedFleetId) {
      setFleetDetail(null);
      return;
    }
    let isMounted = true;
    setDetailLoading(true);
    adminApi
      .getFleetDetails(selectedFleetId)
      .then((data) => {
        if (isMounted) setFleetDetail(data);
      })
      .catch((err) => {
        if (isMounted) {
          setFeedback({ type: "error", message: `Failed to load fleet details: ${err.message}` });
        }
      })
      .finally(() => {
        if (isMounted) setDetailLoading(false);
      });
    return () => {
      isMounted = false;
    };
  }, [selectedFleetId]);

  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const handleGeneratePortalPassword = () => {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
    let generated = "Flt@";
    for (let i = 0; i < 8; i++) {
      generated += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setCreateForm((prev) => ({
      ...prev,
      portalPassword: generated,
      confirmPortalPassword: generated,
    }));
    setShowPortalPassword(true);
  };

  // Submit Create Fleet
  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createForm.name.trim() || !createForm.ownerName.trim() || !createForm.phone.trim()) {
      setFeedback({ type: "error", message: "Please fill in all required fields (Fleet Name, Owner Name, Phone)." });
      return;
    }
    if (!profilePhotoFile) {
      setFeedback({ type: "error", message: "A fleet profile photo is required." });
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(profilePhotoFile.type)) {
      setFeedback({ type: "error", message: "Upload a JPG, PNG, or WebP fleet profile photo." });
      return;
    }
    if (profilePhotoFile.size > 2 * 1024 * 1024) {
      setFeedback({ type: "error", message: "Fleet profile photo must be 2 MB or smaller." });
      return;
    }
    const pwd = createForm.portalPassword.trim();
    if (pwd && pwd.length < 8) {
      setFeedback({ type: "error", message: "Fleet Portal password must be at least 8 characters." });
      return;
    }
    if (pwd && pwd !== createForm.confirmPortalPassword.trim()) {
      setFeedback({ type: "error", message: "Fleet Portal password and confirm password do not match." });
      return;
    }
    setCreateSubmitting(true);
    try {
      const photo = await adminApi.uploadAdminMedia(profilePhotoFile, "fleet_profile_photo");
      const created = await adminApi.createFleet({
        name: createForm.name.trim(),
        code: createForm.code.trim() || undefined,
        ownerName: createForm.ownerName.trim(),
        phone: createForm.phone.trim(),
        email: createForm.email.trim() || undefined,
        city: createForm.city.trim() || undefined,
        address: createForm.address.trim() || undefined,
        gstin: createForm.gstin.trim() || undefined,
        notes: createForm.notes.trim() || undefined,
        portalPassword: pwd || undefined,
        profilePhotoUrl: photo.url,
      });
      setShowCreateModal(false);
      setShowPortalPassword(false);
      setProfilePhotoFile(null);
      if (profilePhotoInputRef.current) profilePhotoInputRef.current.value = "";
      setCreateForm({
        name: "",
        code: "",
        ownerName: "",
        phone: "",
        email: "",
        city: "",
        address: "",
        gstin: "",
        notes: "",
        portalPassword: "",
        confirmPortalPassword: "",
      });
      setFeedback({
        type: "success",
        message: pwd
          ? `Fleet "${created.name}" (${created.code}) & Portal Owner login created successfully.`
          : `Fleet "${created.name}" (${created.code}) registered successfully.`,
      });
      await fetchFleets(true);
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to register fleet." });
    } finally {
      setCreateSubmitting(false);
    }
  };

  // Open Edit Modal
  const openEditModal = (fleet: FleetListItem) => {
    setEditingFleet(fleet);
    setEditForm({
      name: fleet.name,
      ownerName: fleet.ownerName,
      phone: fleet.phone,
      email: fleet.email || "",
      city: fleet.city || "",
      address: fleet.address || "",
      gstin: fleet.gstin || "",
      notes: fleet.notes || "",
    });
  };

  // Submit Edit Fleet
  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFleet) return;
    setEditSubmitting(true);
    try {
      const updated = await adminApi.updateFleet(editingFleet.id, editForm);
      setEditingFleet(null);
      setFeedback({ type: "success", message: `Fleet "${updated.name}" updated successfully.` });
      await fetchFleets(true);
      if (selectedFleetId === editingFleet.id) {
        const detail = await adminApi.getFleetDetails(editingFleet.id);
        setFleetDetail(detail);
      }
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to update fleet." });
    } finally {
      setEditSubmitting(false);
    }
  };

  // Status Change Confirmation
  const handleConfirmStatusChange = async () => {
    if (!statusTargetFleet) return;
    setStatusSubmitting(true);
    const nextStatus = statusTargetFleet.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    try {
      await adminApi.updateFleetStatus(
        statusTargetFleet.id,
        nextStatus,
        `Toggled by Admin on ${new Date().toLocaleDateString()}`,
      );
      setStatusTargetFleet(null);
      setFeedback({
        type: "success",
        message: `Fleet "${statusTargetFleet.name}" is now marked as ${nextStatus}.`,
      });
      await fetchFleets(true);
      if (selectedFleetId === statusTargetFleet.id) {
        const detail = await adminApi.getFleetDetails(statusTargetFleet.id);
        setFleetDetail(detail);
      }
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to update fleet status." });
    } finally {
      setStatusSubmitting(false);
    }
  };

  // Code Regeneration Confirmation
  const handleConfirmRegenerateCode = async () => {
    if (!regenTargetFleet) return;
    setRegenSubmitting(true);
    try {
      const res = await adminApi.regenerateFleetCode(regenTargetFleet.id);
      setRegenTargetFleet(null);
      setFeedback({
        type: "success",
        message: `Fleet Code for "${res.name}" regenerated. New Code: ${res.code}`,
      });
      await fetchFleets(true);
      if (selectedFleetId === regenTargetFleet.id) {
        const detail = await adminApi.getFleetDetails(regenTargetFleet.id);
        setFleetDetail(detail);
      }
    } catch (err: any) {
      setFeedback({ type: "error", message: err?.message || "Failed to regenerate Fleet Code." });
    } finally {
      setRegenSubmitting(false);
    }
  };

  // Permanent Delete Confirmation
  const handleConfirmDeleteFleet = async () => {
    if (!deleteTargetFleet) return;
    setDeleteSubmitting(true);
    try {
      const target = deleteTargetFleet;
      const res = await adminApi.deleteFleet(target.id);
      setDeleteTargetFleet(null);
      if (selectedFleetId === target.id) {
        setSelectedFleetId(null);
        setFleetDetail(null);
      }
      setFeedback({
        type: "success",
        message:
          res?.message ||
          `Fleet "${target.name}" and its portal accounts were permanently deleted from the database.`,
      });
      await fetchFleets(true);
    } catch (err: any) {
      setFeedback({
        type: "error",
        message: err?.message || "Failed to delete fleet from database.",
      });
    } finally {
      setDeleteSubmitting(false);
    }
  };

  // Table Columns
  const columns: Column<FleetListItem>[] = useMemo(
    () => [
      {
        key: "fleetDetails",
        header: "Fleet Details",
        render: (f) => (
          <div className="admin-static-08a40a3c03">
            <div className="admin-static-a4e017b7b0">
              <span className="admin-static-ab18a20b7f">
                {f.name}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleCopyCode(f.code);
                }}
                title="Click to copy unique Fleet Code"
                className="admin-static-b2cba4849e"
              >
                {copiedCode === f.code ? <Check size={11} /> : <Copy size={11} />}
                {f.code}
              </button>
            </div>
            {f.city && (
              <span className="admin-static-3c6f01caf6">
                <MapPin size={12} /> {f.city}
              </span>
            )}
          </div>
        ),
      },
      {
        key: "fleetOwner",
        header: "Fleet Owner & Contact",
        render: (f) => (
          <div className="admin-static-75b7cae809">
            <span className="admin-static-9a921ee01a">
              {f.ownerName}
            </span>
            <div className="admin-static-c3bbb01ad8">
              <a
                href={`tel:${f.phone}`}
                className="admin-static-1743250e31"
              >
                <Phone size={11} /> {f.phone}
              </a>
              {f.email && (
                <span className="admin-static-3a1f959d87">
                  <Mail size={11} /> {f.email}
                </span>
              )}
            </div>
          </div>
        ),
      },
      {
        key: "status",
        header: "Fleet Status",
        render: (f) => (
          <StatusBadge
            status={f.status}
            label={f.status === "ACTIVE" ? "Active Fleet" : "Inactive Fleet"}
            size="md"
          />
        ),
      },
      {
        key: "createdAt",
        header: "Registration Date",
        render: (f) => (
          <span className="admin-static-084ca12feb">
            {new Date(f.createdAt).toLocaleDateString("en-IN", {
              day: "2-digit",
              month: "short",
              year: "numeric",
            })}
          </span>
        ),
      },
      {
        key: "actions",
        header: "Actions",
        render: (f) => (
          <div className="admin-static-311c619ca0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelectedFleetId(f.id)}
              title="View fleet profile, drivers, activity, and financials"
            >
              <Eye size={13} className="admin-static-1ac2df864b" />
              Details
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => openEditModal(f)}
              title="Edit fleet information"
            >
              <Edit2 size={13} />
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setStatusTargetFleet(f)}
              title={f.status === "ACTIVE" ? "Deactivate this fleet" : "Activate this fleet"}
              style={{
                color: f.status === "ACTIVE" ? "var(--color-danger, #EF4444)" : "var(--color-success, #10B981)",
                borderColor: f.status === "ACTIVE" ? "rgba(239, 68, 68, 0.2)" : "rgba(16, 185, 129, 0.2)",
              }}
            >
              <Power size={13} />
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => setDeleteTargetFleet(f)}
              title="Permanently delete fleet and portal accounts from database"
            >
              <Trash2 size={13} className="admin-static-1ac2df864b" />
              Delete
            </Button>
          </div>
        ),
      },
    ],
    [copiedCode],
  );

  return (
    <main className="admin-page">
      {/* Feedback Banner */}
      {feedback && (
        <div className="admin-static-bf4a218e05">
          <FeedbackBanner
            type={feedback.type}
            message={feedback.message}
            onDismiss={() => setFeedback(null)}
          />
        </div>
      )}

      {/* Page Header */}
      <PageHeader
        title="Fleet List"
        subtitle="Centrally monitor, register, and configure platform commercial fleets and verify fleet-code operations."
        actions={
          <div className="admin-static-250dad817d">
            <Link href="/settlements?context=fleet">
              <Button variant="outline" size="md">
                <ExternalLink size={14} className="admin-static-e89fb59922" />
                Fleet Payouts
              </Button>
            </Link>
            <Link href="/support?context=fleet">
              <Button variant="outline" size="md">
                Fleet Support
              </Button>
            </Link>
            <Link href="/business-insights?context=fleet">
              <Button variant="outline" size="md">
                Fleet Insights
              </Button>
            </Link>
            <Button variant="primary" size="md" onClick={() => setShowCreateModal(true)}>
              <Plus size={15} className="admin-static-7813b6c92c" />
              Register Fleet
            </Button>
          </div>
        }
      />

      {/* KPI Overview Strip */}
      <div className="admin-static-65919919e5">
        <KpiStrip
          items={[
            {
              label: "Total Fleets",
              value: metrics.totalFleets,
              icon: <Truck size={16} />,
              tone: "default",
            },
            {
              label: "Active Fleets",
              value: metrics.activeFleets,
              icon: <CheckCircle2 size={16} />,
              tone: "success",
              subtext: "Operational",
            },
            {
              label: "Inactive Fleets",
              value: metrics.inactiveFleets,
              icon: <XCircle size={16} />,
              tone: metrics.inactiveFleets > 0 ? "warning" : "default",
              subtext: "Suspended / Inactive",
            },
            {
              label: "Total Fleet Drivers",
              value: metrics.totalFleetDrivers,
              icon: <Users size={16} />,
              tone: "info",
              subtext: "Assigned across fleets",
            },
          ]}
        />
      </div>

      {/* Filter Bar with Tabs and Search */}
      <FilterBar
        searchQuery={searchQuery}
        onSearchChange={(val) => {
          setSearchQuery(val);
          setCurrentPage(1);
        }}
        searchPlaceholder="Search fleet name, fleet code, owner name, or phone number..."
        tabs={STATUS_TABS}
        activeTab={statusFilter}
        onTabChange={(tab) => {
          setStatusFilter(tab);
          setCurrentPage(1);
        }}
        tabVariant="segments"
        extraFilters={
          <select
            value={payoutStatusFilter}
            aria-label="Filter by Settlement & Payout status"
            onChange={(e) => {
              setPayoutStatusFilter(e.target.value);
              setCurrentPage(1);
            }}
            className={"admin-static-64c72243ed form-select text-xs"}

          >
            <option value="ALL">All Settlement & Payout</option>
            <option value="REQUESTED">Payout: Requested</option>
            <option value="UNDER_REVIEW">Payout: Under Review</option>
            <option value="APPROVED">Payout: Approved</option>
            <option value="SETTLED">Payout: Settled</option>
            <option value="REJECTED">Payout: Rejected</option>
            <option value="NONE">No Payout Record</option>
          </select>
        }
        onReset={() => {
          setSearchQuery("");
          setStatusFilter("ALL");
          setPayoutStatusFilter("ALL");
          setCurrentPage(1);
        }}
      />

      {/* Main Table / States */}
      {loading ? (
        <TableLoadingSkeleton rows={6} columns={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void fetchFleets()} />
      ) : fleets.length === 0 ? (
        <EmptyState
          title={searchQuery || statusFilter !== "ALL" ? "No matching fleets found" : "No fleets registered yet"}
          description={
            searchQuery || statusFilter !== "ALL"
              ? "No fleet records matched your query. Try clearing or relaxing the search filters."
              : "Register your first commercial fleet to begin organizing drivers and monitoring collective operations."
          }
          icon={<Truck size={32} />}
          action={
            searchQuery || statusFilter !== "ALL"
              ? {
                  label: "Clear Filters",
                  onClick: () => {
                    setSearchQuery("");
                    setStatusFilter("ALL");
                    setCurrentPage(1);
                  },
                }
              : {
                  label: "Register New Fleet",
                  onClick: () => setShowCreateModal(true),
                }
          }
        />
      ) : (
        <div className="admin-static-8b0ebad996">
          <DataTable
            data={fleets}
            columns={columns}
            keyExtractor={(item) => item.id}
          />

          {/* Pagination Controls */}
          {totalPages > 1 && (
            <div
              className="admin-static-4089e1cabe"
            >
              <span>
                Showing page {currentPage} of {totalPages} ({totalCount} total fleets)
              </span>
              <div className="admin-static-9c40389b4a">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Fleet Details Drawer */}
      <Drawer
        isOpen={Boolean(selectedFleetId)}
        onClose={() => setSelectedFleetId(null)}
        title={fleetDetail?.fleet?.name || "Fleet Profile"}
        subtitle="Centralized fleet profile, associated drivers, activity, and financials"
        width="680px"
      >
        {detailLoading ? (
          <div className="admin-static-a859f9d073">
            <TableLoadingSkeleton rows={4} columns={3} />
          </div>
        ) : fleetDetail ? (
          <div className="admin-static-cb29959e19">
            {/* Header Badge Strip */}
            <div
              className="admin-static-dc42060258"
            >
              <div className="admin-static-08a40a3c03">
                <div className="admin-static-6b14b253ef">
                  OFFICIAL FLEET CODE
                </div>
                <div className="admin-static-a4e017b7b0">
                  <span className="admin-static-469a3a69c8">
                    {fleetDetail.fleet.code}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyCode(fleetDetail.fleet.code)}
                    className="admin-static-02d5fcec99"
                  >
                    {copiedCode === fleetDetail.fleet.code ? <Check size={12} /> : <Copy size={12} />}
                    {copiedCode === fleetDetail.fleet.code ? "Copied" : "Copy Code"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRegenTargetFleet(fleetDetail.fleet)}
                    title="Regenerate Fleet Code"
                    className="admin-static-a8d233118d"
                  >
                    <RotateCcw size={12} />
                    Regenerate
                  </button>
                </div>
              </div>
              <div className="admin-static-2938a71e53">
                <div>
                  <div className="admin-static-d170bfe672">
                    OPERATIONAL STATUS
                  </div>
                  <StatusBadge
                    status={fleetDetail.fleet.status}
                    label={fleetDetail.fleet.status === "ACTIVE" ? "Active" : "Inactive"}
                    size="md"
                  />
                </div>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setDeleteTargetFleet(fleetDetail.fleet)}
                  title="Permanently delete this fleet from database"
                >
                  <Trash2 size={13} className="admin-static-1ac2df864b" />
                  Delete Fleet
                </Button>
              </div>
            </div>

            {/* Drawer Sub-tabs */}
            <div
              className="admin-static-af9dd51b82"
            >
              {[
                { id: "overview", label: "Overview" },
                { id: "drivers", label: `Drivers (${fleetDetail.drivers.length})` },
                { id: "activity", label: `Activity (${fleetDetail.activity.recentTrips.length})` },
                { id: "history", label: `History (${fleetDetail.history?.length || 0})` },
                { id: "financials", label: "Financials" },
                { id: "portal", label: "Portal Access" },
                { id: "shortfalls", label: "Shortfall Claims" },
                { id: "intelligence", label: "Shifts & Incentives" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveDetailTab(t.id as any)}
                  className="admin-static-7ae3278f85" style={{fontWeight: activeDetailTab === t.id ? 700 : 500, color: activeDetailTab === t.id ? "var(--text-brand)" : "var(--text-secondary)", borderBottom: activeDetailTab === t.id ? "2px solid var(--text-brand)" : "2px solid transparent"}}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* TAB 1: OVERVIEW */}
            {activeDetailTab === "overview" && (
              <div className="admin-static-8b0ebad996">
                <div
                  className="admin-static-67267191bd"
                >
                  <div>
                    <div className="admin-static-3e06e0631a">OWNER NAME</div>
                    <div className="admin-static-8beb183785">
                      {fleetDetail.fleet.ownerName}
                    </div>
                  </div>
                  <div>
                    <div className="admin-static-3e06e0631a">CONTACT PHONE</div>
                    <div className="admin-static-8beb183785">
                      <a href={`tel:${fleetDetail.fleet.phone}`} className="admin-static-41f027a23c">
                        {fleetDetail.fleet.phone}
                      </a>
                    </div>
                  </div>
                  <div>
                    <div className="admin-static-3e06e0631a">EMAIL ADDRESS</div>
                    <div className="admin-static-4a196a26d3">
                      {fleetDetail.fleet.email || "Not specified"}
                    </div>
                  </div>
                  <div>
                    <div className="admin-static-3e06e0631a">CITY / REGION</div>
                    <div className="admin-static-4a196a26d3">
                      {fleetDetail.fleet.city || "Not specified"}
                    </div>
                  </div>
                  <div>
                    <div className="admin-static-3e06e0631a">GSTIN / TAX ID</div>
                    <div className="admin-static-ab9d4d7d60">
                      {fleetDetail.fleet.gstin || "Not provided"}
                    </div>
                  </div>
                  <div>
                    <div className="admin-static-3e06e0631a">REGISTERED ON</div>
                    <div className="admin-static-4a196a26d3">
                      {new Date(fleetDetail.fleet.createdAt).toLocaleString("en-IN")}
                    </div>
                  </div>
                </div>

                {fleetDetail.fleet.address && (
                  <div className="admin-static-59253f8498">
                    <div className="admin-static-6afbb751ec">
                      BUSINESS ADDRESS
                    </div>
                    <div className="admin-static-4cdf73e90f">{fleetDetail.fleet.address}</div>
                  </div>
                )}

                {fleetDetail.fleet.notes && (
                  <div className="admin-static-59253f8498">
                    <div className="admin-static-6afbb751ec">
                      INTERNAL AUDIT NOTES
                    </div>
                    <div className="admin-static-68955646cf">{fleetDetail.fleet.notes}</div>
                  </div>
                )}

                <div className="admin-static-59253f8498">
                  <EntityDocumentsSection
                    entityType="FLEET"
                    entityId={fleetDetail.fleet.id}
                    entityName={fleetDetail.fleet.name}
                    title="Fleet Partner KYC & Agreements"
                  />
                </div>
              </div>
            )}

            {/* TAB 2: DRIVERS */}
            {activeDetailTab === "drivers" && (
              <div className="admin-static-f0de252a84">
                <div className="admin-static-d1b6f13e05">
                  <span className="admin-static-a0851732d1">
                    {fleetDetail.drivers.length} Associated Drivers
                  </span>
                  <div className="admin-static-d1a8f8bc31">
                    <input
                      type="text"
                      placeholder="Driver UUID to assign..."
                      value={assignDriverIdInput}
                      onChange={(e) => setAssignDriverIdInput(e.target.value)}
                      className={"admin-static-5cf76050f2 form-input"}

                    />
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      isLoading={driverActionSubmitting}
                      disabled={!assignDriverIdInput.trim() || driverActionSubmitting}
                      onClick={async () => {
                        setDriverActionSubmitting(true);
                        try {
                          await adminApi.assignDriverToFleet(
                            assignDriverIdInput.trim(),
                            fleetDetail.fleet.id,
                            "Assigned via Admin Fleet Detail drawer",
                          );
                          setAssignDriverIdInput("");
                          setFeedback({ type: "success", message: "Driver assigned to fleet successfully." });
                          const refreshed = await adminApi.getFleetDetails(fleetDetail.fleet.id);
                          setFleetDetail(refreshed);
                          await fetchFleets(true);
                        } catch (err: any) {
                          setFeedback({ type: "error", message: err?.message || "Failed to assign driver." });
                        } finally {
                          setDriverActionSubmitting(false);
                        }
                      }}
                    >
                      Assign Driver
                    </Button>
                  </div>
                </div>

                {fleetDetail.drivers.length === 0 ? (
                  <div className="admin-static-6f425f3521">
                    No drivers are currently associated with this fleet.
                  </div>
                ) : (
                  <div className="admin-static-0fbf9e859f">
                    {fleetDetail.drivers.map((drv) => (
                      <div
                        key={drv.id}
                        className="admin-static-a8d5d85a5c"
                      >
                        <div>
                          <div className="admin-static-d636ca0586">
                            {drv.fullName}
                          </div>
                          <div className="admin-static-04bbaf154f">
                            {drv.phone || "No phone"} · Plate: {drv.vehiclePlate || "N/A"} ({drv.vehicleModel || "Vehicle"})
                          </div>
                        </div>
                        <div className="admin-static-b4e7d324c7">
                          <span className="admin-static-ad7f821276">
                            <Star size={12} className="admin-static-7d50e0f35b" /> {drv.averageRating?.toFixed(1) || "5.0"}
                          </span>
                          <StatusBadge status={drv.availabilityStatus} size="sm" />
                          {fleets.filter((f) => f.id !== fleetDetail.fleet.id && f.status === "ACTIVE").length > 0 && (
                            <div className="admin-static-0a2ace13a1">
                              <select
                                value={transferTargetByDriver[drv.id] || ""}
                                onChange={(e) =>
                                  setTransferTargetByDriver((prev) => ({ ...prev, [drv.id]: e.target.value }))
                                }
                                className={"admin-static-bfe2440698 form-input"}

                              >
                                <option value="">Transfer to...</option>
                                {fleets
                                  .filter((f) => f.id !== fleetDetail.fleet.id && f.status === "ACTIVE")
                                  .map((f) => (
                                    <option key={f.id} value={f.id}>
                                      {f.name}
                                    </option>
                                  ))}
                              </select>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={!transferTargetByDriver[drv.id] || driverActionSubmitting}
                                onClick={async () => {
                                  const toFleetId = transferTargetByDriver[drv.id];
                                  if (!toFleetId) return;
                                  setDriverActionSubmitting(true);
                                  try {
                                    await adminApi.transferDriverFleet(
                                      drv.id,
                                      toFleetId,
                                      "Transferred via Admin Fleet drawer",
                                    );
                                    setFeedback({ type: "success", message: `Transferred ${drv.fullName} to new fleet.` });
                                    const refreshed = await adminApi.getFleetDetails(fleetDetail.fleet.id);
                                    setFleetDetail(refreshed);
                                    await fetchFleets(true);
                                  } catch (err: any) {
                                    setFeedback({ type: "error", message: err?.message || "Failed to transfer driver." });
                                  } finally {
                                    setDriverActionSubmitting(false);
                                  }
                                }}
                              >
                                Transfer
                              </Button>
                            </div>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={driverActionSubmitting}
                            onClick={async () => {
                              setDriverActionSubmitting(true);
                              try {
                                await adminApi.removeDriverFromFleet(drv.id, "Removed by Admin from Fleet drawer");
                                setFeedback({ type: "success", message: `Removed ${drv.fullName} from fleet.` });
                                const refreshed = await adminApi.getFleetDetails(fleetDetail.fleet.id);
                                setFleetDetail(refreshed);
                                await fetchFleets(true);
                              } catch (err: any) {
                                setFeedback({ type: "error", message: err?.message || "Failed to remove driver." });
                              } finally {
                                setDriverActionSubmitting(false);
                              }
                            }}
                          >
                            Remove
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: ACTIVITY */}
            {activeDetailTab === "activity" && (
              <div className="admin-static-f0de252a84">
                <div className="admin-static-a0851732d1">
                  Recent Trips by Drivers of {fleetDetail.fleet.name}
                </div>
                {fleetDetail.activity.recentTrips.length === 0 ? (
                  <div className="admin-static-6f425f3521">
                    No recent trip activity recorded for drivers associated with this fleet.
                  </div>
                ) : (
                  <div className="admin-static-0fbf9e859f">
                    {fleetDetail.activity.recentTrips.map((tr) => (
                      <div
                        key={tr.id}
                        className="admin-static-a8d5d85a5c"
                      >
                        <div className="admin-static-75b7cae809">
                          <span className="admin-static-911bddc940">
                            Driver: {tr.driver?.fullName || "Assigned Driver"}
                          </span>
                          <span className="admin-static-1f87c943ee">
                            {tr.pickupAddress?.slice(0, 30)} → {tr.dropAddress?.slice(0, 30)}
                          </span>
                        </div>
                        <div className="admin-static-5f326564a5">
                          <StatusBadge status={tr.status} size="sm" />
                          <div className="admin-static-3e1f896582">
                            {new Date(tr.createdAt).toLocaleDateString()}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3.5: DRIVER ASSOCIATION HISTORY */}
            {activeDetailTab === "history" && (
              <div className="admin-static-0fbf9e859f">
                {(fleetDetail.history || []).length === 0 ? (
                  <div className="admin-static-6f425f3521">
                    No driver association history recorded yet.
                  </div>
                ) : (
                  (fleetDetail.history || []).map((h) => (
                    <div
                      key={h.id}
                      className="admin-static-3ce21a46e5"
                    >
                      <div>
                        <div className="admin-static-538fe62910">
                          {h.driver?.fullName || h.driver?.phone || "Driver"} · <StatusBadge status={h.action} size="sm" />
                        </div>
                        {h.notes && (
                          <div className="admin-static-04bbaf154f">
                            {h.notes}
                          </div>
                        )}
                      </div>
                      <div className="admin-static-60ad3f4a4c">
                        {new Date(h.createdAt).toLocaleString("en-IN")}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* TAB 4: FINANCIAL DETAILS */}
            {activeDetailTab === "financials" && (
              <div className="admin-static-8b0ebad996">
                <div
                  className="admin-static-80f5e269f3"
                >
                  <div
                    className="admin-static-3ca7081487"
                  >
                    <div className="admin-static-3e06e0631a">
                      COMPLETED TRIPS
                    </div>
                    <div className="admin-static-66c8cea2bc">
                      {fleetDetail.financials.completedTrips}
                    </div>
                    <div className="admin-static-04bbaf154f">
                      Executed by fleet drivers
                    </div>
                  </div>

                  <div
                    className="admin-static-3ca7081487"
                  >
                    <div className="admin-static-3e06e0631a">
                      ESTIMATED DRIVER EARNINGS
                    </div>
                    <div className="admin-static-ff252378da">
                      ₹{fleetDetail.financials.estimatedEarnings.toLocaleString("en-IN")}
                    </div>
                    <div className="admin-static-04bbaf154f">
                      Gross platform driver payouts
                    </div>
                  </div>
                </div>

                <div
                  className="admin-static-700e47305e"
                >
                  Financial metrics reflect aggregated performance of drivers active in this fleet. Use{" "}
                  <Link href="/settlements?context=fleet" className="admin-static-aac7aae007">
                    Fleet Payouts
                  </Link>{" "}
                  and the <strong>Shortfall Claims</strong> tab to manage disbursals and guaranteed trip compensation.
                </div>
              </div>
            )}

            {/* TAB 5: PORTAL ACCESS */}
            {activeDetailTab === "portal" && (
              <FleetPortalAccessTab
                fleetId={fleetDetail.fleet.id}
                ownerName={fleetDetail.fleet.ownerName}
                ownerPhone={fleetDetail.fleet.phone}
                ownerEmail={fleetDetail.fleet.email || undefined}
                onNotify={handleSubTabNotify}
              />
            )}

            {/* TAB 6: SHORTFALL CLAIMS */}
            {activeDetailTab === "shortfalls" && (
              <FleetShortfallsTab
                fleetId={fleetDetail.fleet.id}
                onNotify={handleSubTabNotify}
              />
            )}

            {/* TAB 7: SHIFTS, INCENTIVE ROI & DRIVER FUNNEL */}
            {activeDetailTab === "intelligence" && (
              <FleetIntelligenceTab fleetId={fleetDetail.fleet.id} />
            )}
          </div>
        ) : null}
      </Drawer>

      {/* Side Drawer: Register New Fleet */}
      <Drawer
        isOpen={showCreateModal}
        onClose={() => {
          setShowCreateModal(false);
          setShowPortalPassword(false);
        }}
        title="Register New Fleet"
        subtitle="Configure commercial fleet identity, Fleet Code, and Fleet Portal login credentials"
        width="600px"
        footer={
          <div className="admin-static-fc6cf3d98b">
            <Button
              variant="outline"
              size="md"
              type="button"
              onClick={() => {
                setShowCreateModal(false);
                setShowPortalPassword(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              type="submit"
              form="register-fleet-form"
              isLoading={createSubmitting}
            >
              Register Fleet
            </Button>
          </div>
        }
      >
        <form
          id="register-fleet-form"
          onSubmit={handleCreateSubmit}
          className="admin-static-022625b12b"
        >
          <p className="admin-static-15e6d48af5">
            Enter official business credentials. A unique Fleet Code will be generated automatically if left blank.
          </p>

          <div>
            <label className="admin-static-53eb3bc4ec">
              Fleet Name <span className="admin-static-f1ff77e5dd">*</span>
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Metro Express Mobility"
              value={createForm.name}
              onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
              className="admin-static-5e39382ef9"
            />
          </div>

          <div>
            <label htmlFor="fleet-profile-photo" className="admin-static-53eb3bc4ec">
              Fleet Profile Photo / Logo <span className="admin-static-f1ff77e5dd">*</span>
            </label>
            <input
              ref={profilePhotoInputRef}
              id="fleet-profile-photo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              required
              onChange={(event) => setProfilePhotoFile(event.target.files?.[0] || null)}
              className="admin-static-1982e1af1f"
            />
            <div className="admin-static-10be54d842">
              JPG, PNG, or WebP; maximum 2 MB.
            </div>
          </div>

          <div>
            <label className="admin-static-53eb3bc4ec">
              Fleet Code (Optional — leave blank to auto-generate)
            </label>
            <input
              type="text"
              placeholder="e.g. FLT-BLR01 (auto-generated if empty)"
              value={createForm.code}
              onChange={(e) => setCreateForm({ ...createForm, code: e.target.value.toUpperCase() })}
              className="admin-static-fc9827d49c"
            />
          </div>

          <div className="admin-static-28fe69c991">
            <div>
              <label className="admin-static-53eb3bc4ec">
                Fleet Owner Name <span className="admin-static-f1ff77e5dd">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="Full Legal Name"
                value={createForm.ownerName}
                onChange={(e) => setCreateForm({ ...createForm, ownerName: e.target.value })}
                className="admin-static-5e39382ef9"
              />
            </div>

            <div>
              <label className="admin-static-53eb3bc4ec">
                Phone Number <span className="admin-static-f1ff77e5dd">*</span>
              </label>
              <input
                type="tel"
                required
                placeholder="+91 98765 43210"
                value={createForm.phone}
                onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                className="admin-static-5e39382ef9"
              />
            </div>
          </div>

          <div className="admin-static-28fe69c991">
            <div>
              <label className="admin-static-53eb3bc4ec">
                Email Address
              </label>
              <input
                type="email"
                placeholder="owner@fleetdomain.com"
                value={createForm.email}
                onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                className="admin-static-5e39382ef9"
              />
            </div>

            <div>
              <label className="admin-static-53eb3bc4ec">
                Operating City
              </label>
              <input
                type="text"
                placeholder="e.g. Bengaluru, Hyderabad"
                value={createForm.city}
                onChange={(e) => setCreateForm({ ...createForm, city: e.target.value })}
                className="admin-static-5e39382ef9"
              />
            </div>
          </div>

          <div>
            <label className="admin-static-53eb3bc4ec">
              GSTIN / Tax ID
            </label>
            <input
              type="text"
              placeholder="e.g. 29ABCDE1234F1Z5"
              value={createForm.gstin}
              onChange={(e) => setCreateForm({ ...createForm, gstin: e.target.value.toUpperCase() })}
              className="admin-static-fc9827d49c"
            />
          </div>

          <div>
            <label className="admin-static-53eb3bc4ec">
              Address
            </label>
            <textarea
              rows={2}
              placeholder="Registered business address..."
              value={createForm.address}
              onChange={(e) => setCreateForm({ ...createForm, address: e.target.value })}
              className="admin-static-1982e1af1f"
            />
          </div>

          <div
            className="admin-static-16edf1ee60"
          >
            <div className="admin-static-d1b6f13e05">
              <div
                className="admin-static-bc68583499"
              >
                <Shield size={14} color="var(--brand-primary)" />
                Fleet Portal Login Password Creation
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleGeneratePortalPassword}
              >
                <KeyRound size={12} className="admin-static-1ac2df864b" />
                Generate Password
              </Button>
            </div>

            <div className="admin-static-9ced33f767">
              Set an initial password (at least 8 characters) to immediately enable signing in on AdhocX Fleet Portal with the owner phone or email above, or leave blank to provision later.
            </div>

            <div className="admin-static-7165868144">
              <div>
                <label className="admin-static-15a8c6bea4">
                  Portal Password
                </label>
                <div className="admin-static-2a9495ecbb">
                  <input
                    type={showPortalPassword ? "text" : "password"}
                    minLength={8}
                    placeholder="Min 8 characters (optional)"
                    value={createForm.portalPassword}
                    onChange={(e) => setCreateForm({ ...createForm, portalPassword: e.target.value })}
                    className="admin-static-d3c7623e94"
                  />
                  <button
                    type="button"
                    aria-label={showPortalPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPortalPassword((prev) => !prev)}
                    className="admin-static-cfed6eb734"
                  >
                    {showPortalPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </div>

              <div>
                <label className="admin-static-15a8c6bea4">
                  Confirm Password
                </label>
                <input
                  type={showPortalPassword ? "text" : "password"}
                  minLength={8}
                  placeholder="Re-enter password"
                  value={createForm.confirmPortalPassword}
                  onChange={(e) => setCreateForm({ ...createForm, confirmPortalPassword: e.target.value })}
                  className="admin-static-da43d23cfc"
                />
              </div>
            </div>

            <div className="admin-static-0ee7f66ad9">
              <label className="admin-static-15a8c6bea4">
                Internal Audit Notes
              </label>
              <textarea
                rows={2}
                placeholder="Optional onboarding remarks or SLA notes..."
                value={createForm.notes}
                onChange={(e) => setCreateForm({ ...createForm, notes: e.target.value })}
                className="admin-static-da43d23cfc"
              />
            </div>
          </div>
        </form>
      </Drawer>

      {/* Side Drawer: Edit Fleet */}
      <Drawer
        isOpen={Boolean(editingFleet)}
        onClose={() => setEditingFleet(null)}
        title={editingFleet ? `Edit Fleet: ${editingFleet.name}` : "Edit Fleet"}
        subtitle="Update registered fleet partner details and internal audit notes"
        width="560px"
        footer={
          <div className="admin-static-fc6cf3d98b">
            <Button variant="outline" size="md" type="button" onClick={() => setEditingFleet(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              type="submit"
              form="edit-fleet-form"
              isLoading={editSubmitting}
            >
              Save Changes
            </Button>
          </div>
        }
      >
        <form id="edit-fleet-form" onSubmit={handleEditSubmit} className="admin-static-022625b12b">
          <div>
            <label className="admin-static-53eb3bc4ec">
              Fleet Name
            </label>
            <input
              type="text"
              required
              value={editForm.name}
              onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
              className="admin-static-5e39382ef9"
            />
          </div>

          <div className="admin-static-28fe69c991">
            <div>
              <label className="admin-static-53eb3bc4ec">
                Owner Name
              </label>
              <input
                type="text"
                required
                value={editForm.ownerName}
                onChange={(e) => setEditForm({ ...editForm, ownerName: e.target.value })}
                className="admin-static-5e39382ef9"
              />
            </div>
            <div>
              <label className="admin-static-53eb3bc4ec">
                Phone Number
              </label>
              <input
                type="tel"
                required
                value={editForm.phone}
                onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                className="admin-static-5e39382ef9"
              />
            </div>
          </div>

          <div className="admin-static-28fe69c991">
            <div>
              <label className="admin-static-53eb3bc4ec">
                Email Address
              </label>
              <input
                type="email"
                value={editForm.email}
                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                className="admin-static-5e39382ef9"
              />
            </div>
            <div>
              <label className="admin-static-53eb3bc4ec">
                City
              </label>
              <input
                type="text"
                value={editForm.city}
                onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
                className="admin-static-5e39382ef9"
              />
            </div>
          </div>

          <div>
            <label className="admin-static-53eb3bc4ec">
              Address
            </label>
            <input
              type="text"
              value={editForm.address}
              onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
              className="admin-static-1982e1af1f"
            />
          </div>

          <div>
            <label className="admin-static-53eb3bc4ec">
              GSTIN / Tax ID
            </label>
            <input
              type="text"
              value={editForm.gstin}
              onChange={(e) => setEditForm({ ...editForm, gstin: e.target.value.toUpperCase() })}
              className="admin-static-3e918b617f"
            />
          </div>

          <div>
            <label className="admin-static-53eb3bc4ec">
              Audit Notes
            </label>
            <textarea
              rows={2}
              value={editForm.notes}
              onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
              className="admin-static-1982e1af1f"
            />
          </div>

        </form>
      </Drawer>

      {/* Dialog: Toggle Fleet Status */}
      <ConfirmDialog
        isOpen={Boolean(statusTargetFleet)}
        onClose={() => setStatusTargetFleet(null)}
        onConfirm={handleConfirmStatusChange}
        title={
          statusTargetFleet?.status === "ACTIVE"
            ? `Deactivate Fleet "${statusTargetFleet?.name}"?`
            : `Activate Fleet "${statusTargetFleet?.name}"?`
        }
        description={
          statusTargetFleet?.status === "ACTIVE"
            ? "Deactivating this fleet will prevent new drivers from being assigned or onboarding under this fleet code. Existing drivers will retain their association but new links will be rejected."
            : "Activating this fleet will allow drivers to be associated, assigned, or transferred under this fleet code."
        }
        confirmLabel={statusTargetFleet?.status === "ACTIVE" ? "Deactivate Fleet" : "Activate Fleet"}
        variant={statusTargetFleet?.status === "ACTIVE" ? "danger" : "confirm"}
        isLoading={statusSubmitting}
      />

      {/* Dialog: Regenerate Fleet Code */}
      <ConfirmDialog
        isOpen={Boolean(regenTargetFleet)}
        onClose={() => setRegenTargetFleet(null)}
        onConfirm={handleConfirmRegenerateCode}
        title={`Regenerate Fleet Code for "${regenTargetFleet?.name}"?`}
        description={`This will invalidate the previous Fleet Code (${regenTargetFleet?.code}) and generate a new secure unique code. Any pending driver onboarding invites referencing the old code will need to use the new code.`}
        confirmLabel="Regenerate Code"
        variant="warning"
        isLoading={regenSubmitting}
      />

      {/* Dialog: Permanently Delete Fleet */}
      <ConfirmDialog
        isOpen={Boolean(deleteTargetFleet)}
        onClose={() => {
          if (!deleteSubmitting) setDeleteTargetFleet(null);
        }}
        onConfirm={handleConfirmDeleteFleet}
        title={`Permanently Delete Fleet "${deleteTargetFleet?.name}"?`}
        subtitle="Irreversible database removal"
        description={`Are you sure you want to permanently delete "${deleteTargetFleet?.name}" (${deleteTargetFleet?.code || ""}) from the database? All associated Fleet Portal login accounts, schedules, incentives, shortfall records, and support tickets will be permanently removed. Linked drivers will return to the independent pool.`}
        confirmLabel="Permanently Delete"
        variant="danger"
        isLoading={deleteSubmitting}
      />
    </main>
  );
}
