"use client";

import React, { useEffect, useState, useMemo } from "react";
import {
  Star,
  Mail,
  Phone,
  Car,
  ShieldCheck,
  Edit3,
  ArrowLeft,
  Trash2,
  Download,
  Search,
  RotateCcw,
  CheckSquare,
  FileText,
  Calendar,
  UserCheck,
  Users,
  CheckCircle2,
  Clock,
  XCircle,
  User,
  Building2,
} from "lucide-react";
import {
  adminApi,
  resolveDocumentUrl,
  complianceBlockersFromError,
  OVERRIDE_REASON_MIN_LENGTH,
} from "../../lib/api/client";
import { DriverRouteTracking } from "../../components/drivers/DriverRouteTracking";
import {
  DriverKpiSection,
  TimeframePreset,
} from "../../components/drivers/DriverKpiSection";
import {
  DriverVehicleDrawer,
  DriverTrustFeedbackDrawer,
} from "../../components/drivers/DriverProfileDrawers";
import {
  DriverListItem,
  DriverDetail,
  DriverSummaryStats,
  VehicleCategory,
} from "../../lib/api/types";
import {
  PageHeader,
  DataTable,
  Column,
  StatusBadge,
  Button,
  FeedbackBanner,
  ConfirmDialog,
  Drawer,
  MetricCard,
} from "../../components/common";
import { DriverComplianceDocumentsDrawer } from "../../components/drivers/DriverComplianceDocumentsDrawer";

const STATUS_TABS = [
  { id: "ALL", label: "All Drivers" },
  { id: "VERIFIED", label: "Approved" },
  { id: "UNDER_REVIEW", label: "Under Review" },
  { id: "PENDING", label: "Incomplete" },
  { id: "REJECTED", label: "Declined" },
  { id: "SUSPENDED", label: "Suspended" },
];

/** Driver is paused from new offers by the anti-cherry-picking cooldown. */
const isCoolingDown = (drv: { cooldownUntil?: string | null }) =>
  !!drv.cooldownUntil && new Date(drv.cooldownUntil).getTime() > Date.now();

const formatTime = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

const DriverAvatar: React.FC<{
  photoUrl?: string | null;
  name?: string | null;
  phone?: string | null;
  size?: number;
}> = ({ photoUrl, name, phone, size = 36 }) => {
  const [imgError, setImgError] = useState(false);
  const rawName = (name || "").trim();
  const isPhoneAsName =
    !rawName ||
    rawName === (phone || "").trim() ||
    /^\+?\d[\d\s-]{6,}$/.test(rawName);
  const words = rawName.split(/\s+/).filter(Boolean);
  const initials = isPhoneAsName
    ? null
    : words.length >= 2
      ? `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase()
      : rawName.slice(0, 2).toUpperCase();
  const resolved = photoUrl ? resolveDocumentUrl(photoUrl) : "";

  if (resolved && !imgError) {
    return (
      <img
        src={resolved}
        alt={rawName || "Driver"}
        onError={() => setImgError(true)}
        className="rounded-full object-cover flex-shrink-0 border"
        style={{
          width: `${size}px`,
          height: `${size}px`,
          borderColor: "rgba(var(--brand-primary-rgb), 0.25)",
        }}
      />
    );
  }

  return (
    <div
      className="rounded-full bg-brand-subtle flex items-center justify-center font-bold text-brand flex-shrink-0 text-xs"
      style={{
        width: `${size}px`,
        height: `${size}px`,
        border: "1px solid rgba(var(--brand-primary-rgb), 0.2)",
      }}
    >
      {initials || <User size={Math.max(14, Math.round(size * 0.42))} />}
    </div>
  );
};



export default function DriversPage() {
  const [activeTab, setActiveTab] = useState("ALL");
  const [search, setSearch] = useState("");
  const [drivers, setDrivers] = useState<DriverListItem[]>([]);
  const [vehicleCategories, setVehicleCategories] = useState<VehicleCategory[]>(
    [],
  );
  const [vehicleCategoriesLoading, setVehicleCategoriesLoading] =
    useState(true);
  const [loading, setLoading] = useState(true);
  const [selectedDriver, setSelectedDriver] = useState<DriverDetail | null>(
    null,
  );
  const [actionLoading, setActionLoading] = useState(false);
  const [reason, setReason] = useState("");
  const [actionType, setActionType] = useState<
    "VERIFY" | "REJECT" | "SUSPEND" | "REACTIVATE" | null
  >(null);
  const [alert, setAlert] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);


  // Edit Modal State
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDocsDrawerOpen, setIsDocsDrawerOpen] = useState(false);
  const [isVehicleDrawerOpen, setIsVehicleDrawerOpen] = useState(false);
  const [isTrustDrawerOpen, setIsTrustDrawerOpen] = useState(false);
  const [timeframePreset, setTimeframePreset] =
    useState<TimeframePreset>("LIFETIME");
  const [dateRange, setDateRange] = useState<{
    startDate?: string;
    endDate?: string;
  }>({});
  const [kpiLoading, setKpiLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    name: string;
    phone?: string;
  } | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedDriverIds, setSelectedDriverIds] = useState<string[]>([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleteLoading, setBulkDeleteLoading] = useState(false);
  const [editFormData, setEditFormData] = useState({
    fullName: "",
    phone: "",
    vehiclePlate: "",
    vehicleModel: "",
    vehicleType: "",
  });
  const [fleetFilter, setFleetFilter] = useState<string>("ALL");
  const [fleetsList, setFleetsList] = useState<Array<{ id: string; name: string; code: string; status: string }>>([]);
  const [driverSummary, setDriverSummary] = useState<DriverSummaryStats | null>(null);
  const [onlyPendingWithDocs, setOnlyPendingWithDocs] = useState(false);
  const [selectedFleetToAssign, setSelectedFleetToAssign] = useState<string>("");
  const [fleetAssigning, setFleetAssigning] = useState(false);
  const [showFleetAssignConfirm, setShowFleetAssignConfirm] = useState(false);

  useEffect(() => {
    loadDrivers(activeTab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  useEffect(() => {
    adminApi
      .listFleets({ limit: 100 })
      .then((res) => setFleetsList(res.items || []))
      .catch(() => null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    adminApi
      .getPricingTiers()
      .then((categories) => {
        if (!cancelled)
          setVehicleCategories(
            categories.filter((category) => category.isActive),
          );
      })
      .catch((error) => {
        if (!cancelled) {
          setAlert({
            type: "error",
            message: `Could not load active vehicle categories: ${error instanceof Error ? error.message : String(error)}`,
          });
        }
      })
      .finally(() => {
        if (!cancelled) setVehicleCategoriesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const computeFallbackSummary = (allDrivers: DriverListItem[]): DriverSummaryStats => {
    const emptyBucket = () => ({ total: 0, verified: 0, underReview: 0, pending: 0, rejected: 0, suspended: 0 });
    const fleet = emptyBucket();
    const independent = emptyBucket();
    const cutoff = Date.now() - 3 * 24 * 60 * 60 * 1000;
    let registeredLast3Days = 0;
    let submittedLast3Days = 0;
    let pendingWithDocs = 0;
    for (const d of allDrivers as any[]) {
      const bucket = d.fleetId ? fleet : independent;
      bucket.total += 1;
      if (d.verificationStatus === "VERIFIED") bucket.verified += 1;
      else if (d.verificationStatus === "UNDER_REVIEW") bucket.underReview += 1;
      else if (d.verificationStatus === "PENDING") {
        bucket.pending += 1;
        if (d.dlFrontUrl || d.rcDocUrl || d.aadharFrontUrl || d.panDocUrl || d.insuranceDocUrl || d.vehiclePhotoUrl) {
          pendingWithDocs += 1;
        }
      } else if (d.verificationStatus === "REJECTED") bucket.rejected += 1;
      else if (d.verificationStatus === "SUSPENDED") bucket.suspended += 1;

      const createdMs = d.createdAt ? new Date(d.createdAt).getTime() : 0;
      const updatedMs = d.updatedAt ? new Date(d.updatedAt).getTime() : createdMs;
      if (createdMs >= cutoff) registeredLast3Days += 1;
      if (updatedMs >= cutoff && ["UNDER_REVIEW", "VERIFIED", "REJECTED"].includes(d.verificationStatus)) {
        submittedLast3Days += 1;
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
  };

  async function loadDrivers(status: string) {
    setLoading(true);
    try {
      const [data, summaryData] = await Promise.all([
        adminApi.getDrivers(status).catch(() => [] as DriverListItem[]),
        adminApi.getDriverSummary().catch(() => null),
      ]);
      const list = Array.isArray(data) ? data : (data as any)?.items || [];
      setDrivers(list);
      setSelectedDriverIds((prev) =>
        prev.filter((id) => list.some((d: DriverListItem) => d.id === id)),
      );
      if (summaryData) {
        setDriverSummary(summaryData);
      } else if (status === "ALL") {
        setDriverSummary(computeFallbackSummary(list));
      }
    } finally {
      setLoading(false);
    }
  }

  const hasAnyUploadedDoc = (d: any) =>
    Boolean(
      d.dlFrontUrl ||
        d.dlBackUrl ||
        d.rcDocUrl ||
        d.rcFrontUrl ||
        d.rcBackUrl ||
        d.insuranceDocUrl ||
        d.vehiclePhotoUrl ||
        d.aadharFrontUrl ||
        d.aadharBackUrl ||
        d.panDocUrl,
    );

  const [settlementFilter, setSettlementFilter] = useState("ALL");
  const [availabilityFilter, setAvailabilityFilter] = useState("ALL");
  const [settlementStatusByDriver, setSettlementStatusByDriver] = useState<
    Record<string, string>
  >({});

  useEffect(() => {
    adminApi
      .getSettlements()
      .then((list) => {
        const map: Record<string, string> = {};
        for (const s of list || []) {
          if (s.driverId && !map[s.driverId]) map[s.driverId] = s.status;
        }
        setSettlementStatusByDriver(map);
      })
      .catch(() => {});

    // Restore driver detail view if ?driverId= is present in URL
    if (typeof window !== "undefined") {
      const driverIdParam = new URLSearchParams(window.location.search).get(
        "driverId",
      );
      if (driverIdParam) {
        handleOpenDetails({ id: driverIdParam } as DriverListItem);
      }
    }
  }, []);

  const filteredDrivers = useMemo(() => {
    return drivers.filter((d: any) => {
      if (settlementFilter !== "ALL") {
        const st = settlementStatusByDriver[d.id];
        if (settlementFilter === "NONE" ? st !== undefined : st !== settlementFilter) {
          return false;
        }
      }
      if (fleetFilter === "INDEPENDENT" && d.fleetId) return false;
      if (fleetFilter === "FLEET" && !d.fleetId) return false;
      if (
        fleetFilter !== "ALL" &&
        fleetFilter !== "INDEPENDENT" &&
        fleetFilter !== "FLEET" &&
        d.fleetId !== fleetFilter
      ) {
        return false;
      }
      if (onlyPendingWithDocs && !(d.verificationStatus === "PENDING" && hasAnyUploadedDoc(d))) {
        return false;
      }
      if (availabilityFilter !== "ALL") {
        const isOnlineRow =
          d.availabilityStatus === "AVAILABLE" ||
          d.availabilityStatus === "ONLINE" ||
          d.availabilityStatus === "BUSY";
        if (availabilityFilter === "ONLINE" && !isOnlineRow) return false;
        if (availabilityFilter === "OFFLINE" && isOnlineRow) return false;
      }
      if (!search) return true;
      const q = search.toLowerCase();
      return (
        d.fullName.toLowerCase().includes(q) ||
        d.phone.toLowerCase().includes(q) ||
        (d.email && d.email.toLowerCase().includes(q)) ||
        (d.vehiclePlate && d.vehiclePlate.toLowerCase().includes(q)) ||
        (d.vehicleModel && d.vehicleModel.toLowerCase().includes(q))
      );
    });
  }, [drivers, search, fleetFilter, availabilityFilter, onlyPendingWithDocs, settlementFilter, settlementStatusByDriver]);

  const handleExportCsv = () => {
    const header = [
      "ID",
      "Full Name",
      "Phone",
      "Email",
      "Vehicle Plate",
      "Vehicle Model",
      "Vehicle Type",
      "KYC Status",
      "Availability Status",
      "Fleet",
      "Trust Score",
      "Rating",
      "Rating Count",
      "Total Trips",
      "Acceptance Rate",
      "Wallet Balance",
      "Created At",
    ];
    const lines = filteredDrivers.map((d) =>
      [
        d.id,
        `"${(d.fullName || "").replace(/"/g, '""')}"`,
        `"${(d.phone || "").replace(/"/g, '""')}"`,
        `"${(d.email || "").replace(/"/g, '""')}"`,
        `"${(d.vehiclePlate || "").replace(/"/g, '""')}"`,
        `"${(d.vehicleModel || "").replace(/"/g, '""')}"`,
        `"${(d.vehicleType || "").replace(/"/g, '""')}"`,
        d.verificationStatus,
        d.availabilityStatus,
        (d as any).fleet ? `"${(d as any).fleet.name} (${(d as any).fleet.code})"` : d.fleetId ? "Fleet Linked" : "Independent",
        (d.trustScore ?? 100).toFixed(1),
        (d.averageRating ?? 5.0).toFixed(1),
        d.ratingCount ?? 0,
        d.totalTrips ?? 0,
        (d.acceptanceRate ?? 100).toFixed(0),
        d.walletBalance ?? 0,
        d.createdAt || "",
      ].join(","),
    );
    const csv = [header.join(","), ...lines].join("\n");
    // Add UTF-8 BOM for Excel compatibility
    const bom = "\uFEFF";
    const blob = new Blob([bom + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `adhocx-drivers-${activeTab.toLowerCase()}-${new Date().toISOString().split("T")[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const statusTabsWithCounts = useMemo(
    () =>
      STATUS_TABS.map((tab) => {
        if (!driverSummary) return tab;
        const countMap: Record<string, number> = {
          ALL: driverSummary.total,
          UNDER_REVIEW: driverSummary.underReview,
          PENDING: driverSummary.pending,
          VERIFIED: driverSummary.verified,
          REJECTED: driverSummary.rejected,
          SUSPENDED: driverSummary.suspended,
        };
        return { ...tab, count: countMap[tab.id] };
      }),
    [driverSummary],
  );

  async function handleOpenDetails(
    driver: DriverListItem,
    rangeOverride?: { startDate?: string; endDate?: string },
    options?: { keepDocsDrawerOpen?: boolean },
  ) {
    const activeRange = rangeOverride !== undefined ? rangeOverride : dateRange;
    try {
      const detail: any = await adminApi
        .getDriverDetails(driver.id, activeRange)
        .catch(
          () =>
            ({
              ...driver,
              documents: [],
            }) as unknown as DriverDetail,
        );

      let docs: any[] = [];
      const profilePhoto =
        detail.profilePhotoUrl || detail.kycDocuments?.profilePhotoUrl;
      const kycDocsArray = Array.isArray(detail.kycDocuments?.documents)
        ? detail.kycDocuments.documents
        : Array.isArray(detail.kycDocuments)
          ? detail.kycDocuments
          : [];

      if (Array.isArray(detail.documents) && detail.documents.length > 0) {
        docs = detail.documents.map((doc: any) => ({
          ...doc,
          fileUrl: resolveDocumentUrl(doc.fileUrl || doc.url),
        }));
      } else if (kycDocsArray.length > 0) {
        docs = kycDocsArray.map((doc: any, idx: number) => ({
          id: doc.id || `${detail.id}_doc_${idx}`,
          documentType: doc.type || doc.documentType || "DOCUMENT",
          title:
            doc.title ||
            (doc.type || doc.documentType)?.replace(/_/g, " ") ||
            `Document ${idx + 1}`,
          fileUrl: resolveDocumentUrl(doc.url || doc.fileUrl),
          verified: detail.verificationStatus === "VERIFIED",
          createdAt: doc.uploadedAt || detail.updatedAt || detail.createdAt,
        }));
      } else {
        docs = [
          ...(profilePhoto
            ? [
                {
                  id: `${detail.id}_profile_photo`,
                  documentType: "PROFILE_PHOTO",
                  title: "Profile Photo / Selfie",
                  fileUrl: resolveDocumentUrl(profilePhoto),
                  verified: detail.verificationStatus === "VERIFIED",
                  createdAt: detail.createdAt,
                },
              ]
            : []),
          ...(detail.dlFrontUrl
            ? [
                {
                  id: `${detail.id}_dl_front`,
                  documentType: "DRIVING_LICENSE_FRONT",
                  title: "Driving License (Front)",
                  fileUrl: resolveDocumentUrl(detail.dlFrontUrl),
                  verified: detail.verificationStatus === "VERIFIED",
                  createdAt: detail.createdAt,
                },
              ]
            : []),
          ...(detail.dlBackUrl
            ? [
                {
                  id: `${detail.id}_dl_back`,
                  documentType: "DRIVING_LICENSE_BACK",
                  title: "Driving License (Back)",
                  fileUrl: resolveDocumentUrl(detail.dlBackUrl),
                  verified: detail.verificationStatus === "VERIFIED",
                  createdAt: detail.createdAt,
                },
              ]
            : []),
          ...(detail.rcFrontUrl
            ? [
                {
                  id: `${detail.id}_rc_front`,
                  documentType: "RC_FRONT",
                  title: "Vehicle RC (Front)",
                  fileUrl: resolveDocumentUrl(detail.rcFrontUrl),
                  verified: detail.verificationStatus === "VERIFIED",
                  createdAt: detail.createdAt,
                },
              ]
            : detail.rcDocUrl
              ? [
                  {
                    id: `${detail.id}_rc`,
                    documentType: "RC_BOOK",
                    title: "Vehicle RC Book",
                    fileUrl: resolveDocumentUrl(detail.rcDocUrl),
                    verified: detail.verificationStatus === "VERIFIED",
                    createdAt: detail.createdAt,
                  },
                ]
              : []),
          ...(detail.rcBackUrl
            ? [
                {
                  id: `${detail.id}_rc_back`,
                  documentType: "RC_BACK",
                  title: "Commercial Vehicle Permit",
                  fileUrl: resolveDocumentUrl(detail.rcBackUrl),
                  verified: detail.verificationStatus === "VERIFIED",
                  createdAt: detail.createdAt,
                },
              ]
            : []),
          ...(detail.insuranceDocUrl
            ? [
                {
                  id: `${detail.id}_ins`,
                  documentType: "INSURANCE",
                  title: "Vehicle Insurance",
                  fileUrl: resolveDocumentUrl(detail.insuranceDocUrl),
                  verified: detail.verificationStatus === "VERIFIED",
                  createdAt: detail.createdAt,
                },
              ]
            : []),
          ...(detail.vehiclePhotoUrl
            ? [
                {
                  id: `${detail.id}_veh`,
                  documentType: "VEHICLE_PHOTO",
                  title: "Vehicle Photo",
                  fileUrl: resolveDocumentUrl(detail.vehiclePhotoUrl),
                  verified: detail.verificationStatus === "VERIFIED",
                  createdAt: detail.createdAt,
                },
              ]
            : []),
          ...(detail.aadharFrontUrl
            ? [
                {
                  id: `${detail.id}_aadhar_front`,
                  documentType: "AADHAR_FRONT",
                  title: "Aadhar Card (Front)",
                  fileUrl: resolveDocumentUrl(detail.aadharFrontUrl),
                  verified: detail.verificationStatus === "VERIFIED",
                  createdAt: detail.createdAt,
                },
              ]
            : []),
          ...(detail.aadharBackUrl
            ? [
                {
                  id: `${detail.id}_aadhar_back`,
                  documentType: "AADHAR_BACK",
                  title: "Aadhar Card (Back)",
                  fileUrl: resolveDocumentUrl(detail.aadharBackUrl),
                  verified: detail.verificationStatus === "VERIFIED",
                  createdAt: detail.createdAt,
                },
              ]
            : []),
          ...(detail.panDocUrl
            ? [
                {
                  id: `${detail.id}_pan`,
                  documentType: "PAN_CARD",
                  title: "PAN Card",
                  fileUrl: resolveDocumentUrl(detail.panDocUrl),
                  verified: detail.verificationStatus === "VERIFIED",
                  createdAt: detail.createdAt,
                },
              ]
            : []),
        ];
      }

      if (
        profilePhoto &&
        !docs.some((d: any) => d.documentType === "PROFILE_PHOTO")
      ) {
        docs.unshift({
          id: `${detail.id}_profile_photo`,
          documentType: "PROFILE_PHOTO",
          title: "Profile Photo / Selfie",
          fileUrl: resolveDocumentUrl(profilePhoto),
          verified: detail.verificationStatus === "VERIFIED",
          createdAt: detail.createdAt,
        });
      }

      const fullDetail: DriverDetail = {
        ...detail,
        documents: docs,
      };

      setSelectedDriver(fullDetail);
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.set("driverId", fullDetail.id);
        window.history.replaceState({}, "", url.toString());
      }
      setReason("");
      setActionType(null);
      setIsEditModalOpen(false);
      if (!options?.keepDocsDrawerOpen) {
        setIsDocsDrawerOpen(false);
      }
    } catch {
      setAlert({
        type: "error",
        message: "Failed to load detailed driver information.",
      });
    }
  }

  function handleTriggerEditFromDetails() {
    if (!selectedDriver) return;
    setEditFormData({
      fullName: selectedDriver.fullName || "",
      phone: selectedDriver.phone || "",
      vehiclePlate: selectedDriver.vehiclePlate || "",
      vehicleModel: selectedDriver.vehicleModel || "",
      vehicleType: vehicleCategories.some(
        (category) => category.vehicleType === selectedDriver.vehicleType,
      )
        ? selectedDriver.vehicleType || ""
        : "",
    });
    setIsEditModalOpen(true);
  }

  async function handleSaveEditDriver() {
    if (!selectedDriver) return;
    if (
      !vehicleCategories.some(
        (category) => category.vehicleType === editFormData.vehicleType,
      )
    ) {
      setAlert({
        type: "error",
        message:
          "Select an active vehicle category from Pricing before saving.",
      });
      return;
    }
    setActionLoading(true);
    try {
      await adminApi.updateDriver(selectedDriver.id, {
        fullName: editFormData.fullName,
        phone: editFormData.phone,
        vehiclePlate: editFormData.vehiclePlate,
        vehicleModel: editFormData.vehicleModel,
        vehicleType: editFormData.vehicleType,
      });

      // Update current selected driver
      setSelectedDriver((prev) =>
        prev
          ? {
              ...prev,
              fullName: editFormData.fullName,
              phone: editFormData.phone,
              vehiclePlate: editFormData.vehiclePlate,
              vehicleModel: editFormData.vehicleModel,
              vehicleType: editFormData.vehicleType,
            }
          : null,
      );

      // Update in drivers list
      setDrivers((prev) =>
        prev.map((d) =>
          d.id === selectedDriver.id
            ? {
                ...d,
                fullName: editFormData.fullName,
                phone: editFormData.phone,
                vehiclePlate: editFormData.vehiclePlate,
                vehicleModel: editFormData.vehicleModel,
                vehicleType: editFormData.vehicleType,
              }
            : d,
        ),
      );

      setIsEditModalOpen(false);
      setAlert({
        type: "success",
        message: `Driver ${editFormData.fullName} updated successfully.`,
      });
    } catch (err: unknown) {
      setAlert({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Failed to update driver details.",
      });
    } finally {
      setActionLoading(false);
    }
  }

  async function handleExecuteAction() {
    if (!selectedDriver || !actionType) return;
    if (
      (actionType === "REJECT" || actionType === "SUSPEND") &&
      !reason.trim()
    ) {
      setAlert({
        type: "error",
        message: `Please provide a reason for ${actionType.toLowerCase()}.`,
      });
      return;
    }

    setActionLoading(true);
    try {
      if (actionType === "VERIFY") {
        const trimmed = reason.trim();
        await adminApi.verifyDriver(
          selectedDriver.id,
          trimmed || undefined,
          trimmed || "Approved by admin override",
        );
      } else if (actionType === "REJECT") {
        await adminApi.rejectDriver(selectedDriver.id, reason);
      } else if (actionType === "SUSPEND") {
        await adminApi.suspendDriver(selectedDriver.id, reason);
      } else if (actionType === "REACTIVATE") {
        await adminApi.reactivateDriver(selectedDriver.id);
      }

      setAlert({
        type: "success",
        message: `Driver ${selectedDriver.fullName} status updated to ${actionType}.`,
      });
      setActionType(null);
      setReason("");
      // Reload driver details and list
      await handleOpenDetails(selectedDriver);
      loadDrivers(activeTab);
    } catch (err: unknown) {
      const blockers = complianceBlockersFromError(err);
      setAlert({
        type: "error",
        message: blockers
          ? `Cannot approve: ${blockers.map((b) => `${b.code.replace(/_/g, " ")}${b.message ? ` (${b.message})` : ""}`).join("; ")}. ` +
            `Enter an override reason of at least ${OVERRIDE_REASON_MIN_LENGTH} characters to approve anyway.`
          : err instanceof Error
            ? err.message
            : "Action execution failed.",
      });
    } finally {
      setActionLoading(false);
    }
  }

  async function handleExecuteDelete() {
    if (!deleteTarget) return;
    setDeleteLoading(true);
    try {
      await adminApi.deleteDriver(deleteTarget.id);
      setAlert({
        type: "success",
        message: `Driver "${deleteTarget.name}" permanently deleted from database.`,
      });
      if (selectedDriver?.id === deleteTarget.id) {
        setSelectedDriver(null);
        setActionType(null);
        setIsEditModalOpen(false);
        setIsDocsDrawerOpen(false);
      }
      setDeleteTarget(null);
      await loadDrivers(activeTab);
    } catch (err: unknown) {
      setAlert({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Failed to delete driver from database.",
      });
    } finally {
      setDeleteLoading(false);
    }
  }

  async function handleClearCooldown() {
    if (!selectedDriver) return;
    setActionLoading(true);
    try {
      await adminApi.clearDriverCooldown(selectedDriver.id);
      setAlert({
        type: "success",
        message: `Cooldown lifted for ${selectedDriver.fullName}. Offers resumed.`,
      });
      await handleOpenDetails(selectedDriver);
      loadDrivers(activeTab);
    } catch (err: unknown) {
      setAlert({
        type: "error",
        message:
          err instanceof Error ? err.message : "Failed to clear cooldown.",
      });
    } finally {
      setActionLoading(false);
    }
  }


  // Main Fleet Management Table Columns
  async function handleExecuteBulkDelete() {
    if (selectedDriverIds.length === 0) return;
    setBulkDeleteLoading(true);
    try {
      const res = await adminApi.bulkDeleteDrivers(selectedDriverIds);
      setAlert({
        type: res.failed.length > 0 && res.deletedCount === 0 ? "error" : "success",
        message:
          res.failed.length > 0
            ? `Deleted ${res.deletedCount} driver(s). ${res.failed.length} could not be deleted.`
            : `Permanently deleted ${res.deletedCount} driver(s) from the database.`,
      });
      setSelectedDriverIds([]);
      setSelectionMode(false);
      setBulkDeleteOpen(false);
      await loadDrivers(activeTab);
    } catch (err: unknown) {
      setAlert({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Failed to bulk delete selected drivers.",
      });
    } finally {
      setBulkDeleteLoading(false);
    }
  }

  const allFilteredSelected =
    filteredDrivers.length > 0 &&
    filteredDrivers.every((d) => selectedDriverIds.includes(d.id));

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredDrivers.map((d) => d.id));
      setSelectedDriverIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      const merged = new Set([
        ...selectedDriverIds,
        ...filteredDrivers.map((d) => d.id),
      ]);
      setSelectedDriverIds(Array.from(merged));
    }
  };

  const toggleSelectDriver = (driverId: string) => {
    setSelectedDriverIds((prev) =>
      prev.includes(driverId)
        ? prev.filter((id) => id !== driverId)
        : [...prev, driverId],
    );
  };

  const columns: Column<DriverListItem>[] = [
    ...(selectionMode
      ? [
          {
            key: "select",
            width: "44px",
            align: "center" as const,
            label: (
              <input
                type="checkbox"
                checked={allFilteredSelected}
                onChange={toggleSelectAllFiltered}
                onClick={(e) => e.stopPropagation()}
                aria-label="Select all visible drivers"
                style={{ width: "15px", height: "15px", cursor: "pointer" }}
              />
            ),
            render: (drv: DriverListItem) => (
              <div onClick={(e) => e.stopPropagation()}>
                <input
                  type="checkbox"
                  checked={selectedDriverIds.includes(drv.id)}
                  onChange={() => toggleSelectDriver(drv.id)}
                  aria-label={`Select driver ${drv.fullName}`}
                  style={{ width: "15px", height: "15px", cursor: "pointer" }}
                />
              </div>
            ),
          },
        ]
      : []),
    {
      key: "fullName",
      label: "Driver Name & Contact",
      width: "26%",
      sortable: true,
      render: (drv) => {
        const rawName = (drv.fullName || "").trim();
        const phoneStr = (drv.phone || "").trim();
        const isPhoneAsName =
          !rawName ||
          rawName === phoneStr ||
          /^\+?\d[\d\s-]{6,}$/.test(rawName);
        const displayName = isPhoneAsName ? (phoneStr || "Driver") : rawName;
        const showPhoneSubline = Boolean(phoneStr) && !isPhoneAsName;
        return (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.75rem",
              minWidth: "200px",
              maxWidth: "300px",
            }}
          >
            <DriverAvatar
              photoUrl={(drv as any).profilePhotoUrl}
              name={isPhoneAsName ? "" : rawName}
              phone={drv.phone}
              size={36}
            />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                className="font-semibold text-primary"
                style={{
                  fontSize: "0.84rem",
                  lineHeight: 1.3,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
                title={displayName}
              >
                {displayName}
              </div>
              {(showPhoneSubline || drv.email) && (
                <div
                  className="text-muted"
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "0.1rem",
                    marginTop: "0.15rem",
                    fontSize: "0.73rem",
                    lineHeight: 1.3,
                  }}
                >
                  {showPhoneSubline && (
                    <span
                      className="tabular-nums"
                      style={{
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {phoneStr}
                    </span>
                  )}
                  {drv.email && (
                    <span
                      style={{
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                      title={drv.email}
                    >
                      {drv.email}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      },
    },
    {
      key: "vehiclePlate",
      label: "Vehicle Assigned",
      width: "20%",
      render: (drv) => {
        const hasVehicle = Boolean(drv.vehiclePlate || drv.vehicleModel);
        if (!hasVehicle) {
          return (
            <span
              className="text-muted font-medium"
              style={{ fontSize: "0.78rem", whiteSpace: "nowrap" }}
            >
              Not Assigned
            </span>
          );
        }
        const subText = [drv.vehicleModel, drv.vehicleType || "Standard"]
          .filter(Boolean)
          .join(" • ");
        return (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-start",
              gap: "0.15rem",
              minWidth: "130px",
              maxWidth: "220px",
            }}
          >
            <span
              className="font-semibold text-primary"
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: "0.78rem",
                letterSpacing: "0.02em",
                whiteSpace: "nowrap",
              }}
            >
              {drv.vehiclePlate || "Not Assigned"}
            </span>
            <span
              className="text-muted"
              style={{
                fontSize: "0.72rem",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                maxWidth: "100%",
              }}
              title={subText}
            >
              {subText}
            </span>
          </div>
        );
      },
    },
    {
      key: "verificationStatus",
      label: "KYC Status",
      width: "14%",
      sortable: true,
      render: (drv: any) => {
        const status = (drv.verificationStatus || "PENDING").toUpperCase();
        const badgeConfig: Record<
          string,
          { label: string; bg: string; color: string; border: string }
        > = {
          VERIFIED: {
            label: "Verified",
            bg: "var(--color-success-bg)",
            color: "var(--color-success)",
            border: "var(--color-success-border)",
          },
          UNDER_REVIEW: {
            label: "Under Review",
            bg: "var(--color-warning-bg)",
            color: "var(--color-warning)",
            border: "var(--color-warning-border, rgba(217, 119, 6, 0.28))",
          },
          REJECTED: {
            label: "Rejected",
            bg: "var(--color-danger-bg)",
            color: "var(--color-danger)",
            border: "var(--color-danger-border, rgba(220, 38, 38, 0.25))",
          },
          SUSPENDED: {
            label: "Rejected",
            bg: "var(--color-danger-bg)",
            color: "var(--color-danger)",
            border: "var(--color-danger-border, rgba(220, 38, 38, 0.25))",
          },
          PENDING: {
            label: "Pending",
            bg: "var(--bg-surface-elevated)",
            color: "var(--text-secondary)",
            border: "var(--border)",
          },
        };
        const cfg = badgeConfig[status] || badgeConfig.PENDING;
        return (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "0.2rem 0.65rem",
              borderRadius: "9999px",
              fontSize: "0.72rem",
              fontWeight: 600,
              lineHeight: 1.2,
              whiteSpace: "nowrap",
              background: cfg.bg,
              color: cfg.color,
              border: `1px solid ${cfg.border}`,
            }}
          >
            {cfg.label}
          </span>
        );
      },
    },
    {
      key: "approvalStatus",
      label: "Approval / Rejection",
      width: "16%",
      render: (drv: any) => {
        const status = (drv.verificationStatus || "").toUpperCase();
        const approvalText =
          status === "VERIFIED"
            ? "Approved"
            : status === "REJECTED" || status === "SUSPENDED"
              ? "Rejected"
              : "Pending Review";
        const textColor =
          status === "VERIFIED"
            ? "var(--color-success)"
            : status === "REJECTED" || status === "SUSPENDED"
              ? "var(--color-danger)"
              : "var(--color-warning)";
        return (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-start",
              gap: "0.15rem",
              minWidth: "120px",
              maxWidth: "190px",
            }}
          >
            <span
              style={{
                fontSize: "0.78rem",
                fontWeight: 600,
                color: textColor,
                whiteSpace: "nowrap",
              }}
            >
              {approvalText}
            </span>
            {drv.latestApproval?.reviewedByName && (
              <span
                className="text-muted"
                style={{
                  fontSize: "0.71rem",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  maxWidth: "100%",
                }}
                title={`by ${drv.latestApproval.reviewedByName}`}
              >
                by {drv.latestApproval.reviewedByName}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: "availabilityStatus",
      label: "Availability",
      width: "14%",
      render: (drv: any) => {
        const isOnlineRow =
          drv.availabilityStatus === "AVAILABLE" ||
          drv.availabilityStatus === "ONLINE" ||
          drv.availabilityStatus === "BUSY";
        const fleetText = drv.fleet
          ? `${drv.fleet.name} (${drv.fleet.code})`
          : drv.fleetId
            ? "Fleet Linked"
            : "Independent";

        return (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-start",
              gap: "0.15rem",
              minWidth: "95px",
              maxWidth: "160px",
            }}
          >
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.375rem",
                fontSize: "0.76rem",
                fontWeight: 600,
                whiteSpace: "nowrap",
                color: isOnlineRow
                  ? "var(--color-success)"
                  : "var(--text-muted)",
              }}
            >
              <span
                style={{
                  width: "7px",
                  height: "7px",
                  borderRadius: "9999px",
                  flexShrink: 0,
                  background: isOnlineRow
                    ? "var(--color-success)"
                    : "var(--text-muted)",
                }}
              />
              {isOnlineRow ? "ONLINE" : "OFFLINE"}
            </span>
            <span
              className="text-muted"
              style={{
                fontSize: "0.71rem",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                maxWidth: "100%",
              }}
              title={fleetText}
            >
              {fleetText}
            </span>
          </div>
        );
      },
    },
    {
      key: "walletBalance",
      label: "Balance",
      width: "10%",
      sortable: true,
      align: "right",
      render: (drv) => (
        <span
          className="font-semibold text-primary tabular-nums"
          style={{ fontSize: "0.84rem", whiteSpace: "nowrap" }}
        >
          ₹{Number(drv.walletBalance || 0).toLocaleString("en-IN")}
        </span>
      ),
    },
  ];

  const deleteConfirmDialog = (
    <ConfirmDialog
      isOpen={Boolean(deleteTarget)}
      onClose={() => {
        if (!deleteLoading) setDeleteTarget(null);
      }}
      onConfirm={handleExecuteDelete}
      variant="danger"
      title={deleteTarget ? "Permanently Delete Driver?" : "Permanently Delete Record?"}
      subtitle="Irreversible database removal"
      description={
        deleteTarget ? (
          <>
            Are you sure you want to permanently delete{" "}
            <strong className="text-primary">
              {deleteTarget.name}
              {deleteTarget.phone ? ` (${deleteTarget.phone})` : ""}
            </strong>{" "}
            from the AdhocX database? Their user account, driver profile,
            compliance documents, and authentication sessions will be
            permanently purged.
          </>
        ) : (
          ""
        )
      }
      confirmLabel="Permanently Delete"
      isLoading={deleteLoading}
    />
  );

  // =========================================================================
  // VIEW: FULL-PAGE DRIVER DETAILS
  // =========================================================================
  if (selectedDriver) {

    const ratingVal = selectedDriver.averageRating ?? 5.0;
    const trustScoreVal = selectedDriver.trustScore ?? 100.0;
    const isOnline =
      selectedDriver.availabilityStatus === "ONLINE" ||
      selectedDriver.availabilityStatus === "AVAILABLE";

    return (
      <main className="admin-page">
        {/* Top Navigation Bar with Back Button and Quick Actions */}
        <div
          className="module-bar mb-0 justify-between mt-snug"
          style={{ padding: "0.68rem 1rem" }}
        >
          <div className="flex items-center gap-3 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSelectedDriver(null);
                setActionType(null);
                setIsEditModalOpen(false);
                setIsDocsDrawerOpen(false);
                setIsVehicleDrawerOpen(false);
                setIsTrustDrawerOpen(false);
                setTimeframePreset("LIFETIME");
                setDateRange({});
                if (typeof window !== "undefined") {
                  const url = new URL(window.location.href);
                  url.searchParams.delete("driverId");
                  window.history.replaceState({}, "", url.toString());
                }
              }}
              leftIcon={<ArrowLeft size={15} />}
            >
              Back to Drivers Directory
            </Button>
            <div className="flex items-center text-base text-muted gap-compact">
              <span>Drivers</span>
              <span>/</span>
              <span className="font-bold text-primary">
                {selectedDriver.fullName}
              </span>
              {(selectedDriver as any).fleet && (
                <span className="ml-2 px-2 py-0.5 rounded bg-card-elevated border border-subtle text-xs font-semibold text-brand">
                  Fleet: {(selectedDriver as any).fleet.name} ({(selectedDriver as any).fleet.code})
                </span>
              )}
              {(selectedDriver as any).accountStatus === "DISABLED" && (
                <span className="ml-2 px-2 py-0.5 rounded text-xs font-bold uppercase bg-red-500/15 text-red-400 border border-red-500/30">
                  Account Disabled
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsDocsDrawerOpen(true)}
              leftIcon={<FileText size={14} />}
            >
              View Documents
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleTriggerEditFromDetails}
              leftIcon={<Edit3 size={14} />}
            >
              Edit Profile
            </Button>

            {(selectedDriver as any).fleetId ? (
              <Button
                variant="outline"
                size="sm"
                isLoading={fleetAssigning}
                onClick={async () => {
                  setFleetAssigning(true);
                  try {
                    await adminApi.removeDriverFromFleet(
                      selectedDriver.id,
                      "Removed from fleet by Admin in Drivers Directory",
                    );
                    setAlert({ type: "success", message: "Driver removed from fleet and converted to Independent." });
                    await loadDrivers(activeTab);
                    await handleOpenDetails(selectedDriver);
                  } catch (err: any) {
                    setAlert({ type: "error", message: err?.message || "Failed to remove driver from fleet." });
                  } finally {
                    setFleetAssigning(false);
                  }
                }}
              >
                Remove from Fleet
              </Button>
            ) : (
              <div className="flex items-center gap-1.5">
                <select
                  value={selectedFleetToAssign}
                  onChange={(e) => setSelectedFleetToAssign(e.target.value)}
                  className="form-input text-xs"
                  style={{ maxWidth: "170px" }}
                >
                  <option value="">Assign to Fleet...</option>
                  {fleetsList
                    .filter((f) => f.status === "ACTIVE")
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} ({f.code})
                      </option>
                    ))}
                </select>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!selectedFleetToAssign || fleetAssigning}
                  onClick={() => setShowFleetAssignConfirm(true)}
                >
                  Convert to Fleet
                </Button>
              </div>
            )}

            {selectedDriver.verificationStatus === "UNDER_REVIEW" && (
              <>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setActionType("REJECT")}
                >
                  Reject KYC
                </Button>
                <Button
                  variant="success"
                  size="sm"
                  onClick={() => setActionType("VERIFY")}
                >
                  Approve KYC
                </Button>
              </>
            )}
            {selectedDriver.verificationStatus === "VERIFIED" && (
              <Button
                variant="danger"
                size="sm"
                onClick={() => setActionType("SUSPEND")}
              >
                Suspend Driver
              </Button>
            )}
            {selectedDriver.verificationStatus === "SUSPENDED" && (
              <Button
                variant="success"
                size="sm"
                onClick={() => setActionType("REACTIVATE")}
              >
                Reactivate Driver
              </Button>
            )}
            {isCoolingDown(selectedDriver) && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleClearCooldown}
                isLoading={actionLoading}
              >
                Clear Cooldown ({formatTime(selectedDriver.cooldownUntil)})
              </Button>
            )}
            {selectedDriver.verificationStatus === "SUSPENDED" && (
              <Button
                variant="danger"
                size="sm"
                onClick={() =>
                  setDeleteTarget({
                    id: selectedDriver.id,
                    name: selectedDriver.fullName,
                    phone: selectedDriver.phone,
                  })
                }
                leftIcon={<Trash2 size={14} />}
                title="Permanently Delete Driver from Database"
              >
                Delete Permanently
              </Button>
            )}
          </div>
        </div>

        {/* Confirm Driver Status Transition Dialog */}
        <ConfirmDialog
          isOpen={Boolean(actionType)}
          onClose={() => {
            if (!actionLoading) {
              setActionType(null);
              setReason("");
            }
          }}
          onConfirm={() => handleExecuteAction()}
          variant={
            actionType === "VERIFY" || actionType === "REACTIVATE"
              ? "confirm"
              : "danger"
          }
          title={
            actionType === "VERIFY"
              ? "Approve Driver KYC"
              : actionType === "REJECT"
                ? "Reject Driver KYC"
                : actionType === "SUSPEND"
                  ? "Suspend Driver Account"
                  : "Reactivate Driver Account"
          }
          subtitle={`${selectedDriver.fullName}${selectedDriver.vehiclePlate ? ` · ${selectedDriver.vehiclePlate}` : ""}`}
          description={
            actionType === "REJECT"
              ? "Declining KYC will block this driver from accepting dispatches. Provide a clear rejection reason."
              : actionType === "SUSPEND"
                ? "Suspending this driver immediately halts active dispatches. Specify the audit reason."
                : actionType === "VERIFY"
                  ? "Mark this driver KYC package as verified and unlock live trip assignments."
                  : "Restore this suspended driver account back to verified active status."
          }
          requireReason={actionType === "REJECT" || actionType === "SUSPEND"}
          reasonLabel={
            actionType === "REJECT"
              ? "Mandatory Reason for Rejection"
              : "Mandatory Reason for Suspension"
          }
          reasonPlaceholder="e.g. Expired commercial driving permit or unverified vehicle registration"
          reasonValue={reason}
          onReasonChange={setReason}
          details={
            actionType === "VERIFY" || actionType === "REACTIVATE" ? (
              <div className="flex flex-col" style={{ gap: "0.65rem" }}>
                {alert?.type === "error" && (
                  <FeedbackBanner type="error" message={alert.message} />
                )}
                <div>
                  <label className="form-label">
                    {actionType === "VERIFY"
                      ? "Approval Notes / Compliance Override Reason (optional unless blockers exist)"
                      : "Optional Reactivation Notes"}
                  </label>
                  <textarea
                    className="form-textarea"
                    rows={3}
                    placeholder="Add operational or override notes for the audit trail..."
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    disabled={actionLoading}
                  />
                </div>
              </div>
            ) : alert?.type === "error" ? (
              <FeedbackBanner type="error" message={alert.message} />
            ) : undefined
          }
          confirmLabel={actionType ? `Execute ${actionType}` : "Confirm"}
          isLoading={actionLoading}
        />

        {/* Global Toast / Alert */}
        {alert && !actionType && (
          <FeedbackBanner
            type={alert.type}
            message={alert.message}
            onDismiss={() => setAlert(null)}
          />
        )}

        {/* SECTION 2: Top Profile Details Header Card */}
        <div className="driver-profile-header">
          {/* Driver identity */}
          <div
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: "1rem",
              flex: "1 1 480px",
              minWidth: 0,
            }}
          >
            <DriverAvatar
              photoUrl={(selectedDriver as any).profilePhotoUrl}
              name={selectedDriver.fullName}
              phone={selectedDriver.phone}
              size={56}
            />

            <div style={{ flex: 1, minWidth: 0 }}>
              {/* Row 1: Name + Status Badges */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "0.5rem",
                }}
              >
                <h1
                  className="font-bold text-primary m-0"
                  style={{
                    fontSize: "1.25rem",
                    lineHeight: 1.25,
                    letterSpacing: "-0.02em",
                  }}
                >
                  {selectedDriver.fullName}
                </h1>
                <StatusBadge
                  status={selectedDriver.verificationStatus}
                  size="sm"
                />
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.375rem",
                    padding: "0.18rem 0.6rem",
                    borderRadius: "9999px",
                    fontSize: "0.75rem",
                    fontWeight: 700,
                    background: isOnline
                      ? "var(--color-success-bg)"
                      : "var(--bg-surface-elevated)",
                    border: `1px solid ${isOnline ? "var(--color-success-border)" : "var(--border)"}`,
                    color: isOnline
                      ? "var(--color-success)"
                      : "var(--text-muted)",
                  }}
                >
                  <span
                    style={{
                      width: "7px",
                      height: "7px",
                      borderRadius: "9999px",
                      background: isOnline
                        ? "var(--color-success)"
                        : "var(--text-muted)",
                    }}
                  />
                  {isOnline ? "ONLINE" : "OFFLINE"}
                </span>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.3rem",
                    padding: "0.18rem 0.6rem",
                    borderRadius: "9999px",
                    fontSize: "0.75rem",
                    fontWeight: 600,
                    background: "var(--support-blue-soft, #eff6ff)",
                    border: "1px solid var(--support-accent-border, #dbeafe)",
                    color: "#1d4ed8",
                  }}
                >
                  {(selectedDriver as any).fleet ? (
                    <>
                      <Building2 size={12} />
                      <span>
                        Fleet: {(selectedDriver as any).fleet.name} (
                        {(selectedDriver as any).fleet.code})
                      </span>
                    </>
                  ) : (
                    <>
                      <User size={12} />
                      <span>Independent</span>
                    </>
                  )}
                </span>
                {(selectedDriver as any).subscriptionStatus && (
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      padding: "0.18rem 0.6rem",
                      borderRadius: "9999px",
                      fontSize: "0.75rem",
                      fontWeight: 600,
                      background: "var(--bg-surface-elevated)",
                      border: "1px solid var(--border)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    Sub:{" "}
                    {String((selectedDriver as any).subscriptionStatus).replace(
                      /_/g,
                      " ",
                    )}
                  </span>
                )}
              </div>

              {/* Row 2: Contact & Vehicle Info */}
              <div
                className="text-secondary"
                style={{
                  display: "flex",
                  alignItems: "center",
                  flexWrap: "wrap",
                  columnGap: "1.25rem",
                  rowGap: "0.375rem",
                  marginTop: "0.6rem",
                  fontSize: "0.8125rem",
                }}
              >
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.375rem",
                  }}
                >
                  <Phone size={13} color="#2563eb" />
                  <span className="tabular-nums font-medium">
                    {selectedDriver.phone || "No phone recorded"}
                  </span>
                </div>
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.375rem",
                  }}
                >
                  <Mail size={13} color="#2563eb" />
                  <span>{selectedDriver.email || "No email registered"}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsVehicleDrawerOpen(true)}
                  className="hover:underline text-left bg-transparent border-0 p-0 cursor-pointer"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.375rem",
                    fontSize: "0.8125rem",
                  }}
                  title="View Vehicle & Compliance Details"
                >
                  <Car size={13} color="#2563eb" />
                  <span className="font-semibold text-primary">
                    {selectedDriver.vehiclePlate || "No Plate"}{" "}
                    <span className="text-muted font-normal">
                      (
                      {selectedDriver.vehicleModel
                        ? `${selectedDriver.vehicleModel} • `
                        : ""}
                      {selectedDriver.vehicleType || "Standard"})
                    </span>
                  </span>
                </button>
              </div>

              {/* Row 3: Joining & Approval Metadata */}
              <div
                className="text-muted"
                style={{
                  display: "flex",
                  alignItems: "center",
                  flexWrap: "wrap",
                  columnGap: "1.25rem",
                  rowGap: "0.375rem",
                  marginTop: "0.7rem",
                  paddingTop: "0.65rem",
                  borderTop: "1px solid var(--border)",
                  fontSize: "0.75rem",
                }}
              >
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.375rem",
                  }}
                >
                  <Calendar size={12} color="#2563eb" />
                  <span>
                    Joined Date:{" "}
                    <strong className="text-secondary">
                      {selectedDriver.joinedAt || selectedDriver.createdAt
                        ? new Date(
                            selectedDriver.joinedAt || selectedDriver.createdAt,
                          ).toLocaleDateString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })
                        : "—"}
                    </strong>
                  </span>
                </div>
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.375rem",
                  }}
                >
                  <UserCheck size={12} color="var(--color-success)" />
                  <span>
                    Approved By:{" "}
                    <strong className="text-secondary">
                      {selectedDriver.latestApproval?.reviewedByName || "—"}
                    </strong>
                  </span>
                </div>
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.375rem",
                  }}
                >
                  <Clock size={12} color="#2563eb" />
                  <span>
                    Approved Date:{" "}
                    <strong className="text-secondary">
                      {selectedDriver.latestApproval?.reviewedAt
                        ? new Date(
                            selectedDriver.latestApproval.reviewedAt,
                          ).toLocaleString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "—"}
                    </strong>
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Clickable Trust Score & Star Rating */}
          <div className="driver-profile-metrics">
            {/* Trust Score */}
            <button
              type="button"
              onClick={() => setIsTrustDrawerOpen(true)}
              className="text-left bg-transparent border-0 rounded-lg hover:bg-surface-elevated cursor-pointer transition-colors"
              style={{ padding: "0.35rem 0.5rem" }}
              title="Click to inspect Trust Score & Offer Acceptance"
            >
              <div
                className="text-muted uppercase font-bold"
                style={{ fontSize: "0.6875rem", letterSpacing: "0.06em" }}
              >
                Trust Score
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.375rem",
                  marginTop: "0.25rem",
                  fontSize: "1.25rem",
                  fontWeight: 800,
                  lineHeight: 1.2,
                  color:
                    trustScoreVal >= 90
                      ? "var(--color-success)"
                      : trustScoreVal >= 75
                        ? "var(--color-warning)"
                        : "var(--color-danger)",
                }}
              >
                <ShieldCheck size={18} />
                <span className="tabular-nums">{trustScoreVal.toFixed(1)}%</span>
              </div>
              <div
                className="text-muted"
                style={{ fontSize: "0.75rem", marginTop: "0.2rem" }}
              >
                {(selectedDriver.acceptanceRate ?? 100).toFixed(0)}% acceptance
              </div>
            </button>

            {/* Star Rating */}
            <button
              type="button"
              onClick={() => setIsTrustDrawerOpen(true)}
              className="text-left bg-transparent border-0 rounded-lg hover:bg-surface-elevated cursor-pointer transition-colors"
              style={{ padding: "0.35rem 0.5rem" }}
              title="Click to inspect Passenger & Corporate Reviews"
            >
              <div
                className="text-muted uppercase font-bold"
                style={{ fontSize: "0.6875rem", letterSpacing: "0.06em" }}
              >
                Driver Rating
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.2rem",
                  marginTop: "0.25rem",
                }}
              >
                {[1, 2, 3, 4, 5].map((starIdx) => (
                  <Star
                    key={starIdx}
                    size={15}
                    fill={
                      starIdx <= Math.round(ratingVal)
                        ? "#F59E0B"
                        : "transparent"
                    }
                    color={
                      starIdx <= Math.round(ratingVal)
                        ? "#F59E0B"
                        : "var(--border-light)"
                    }
                  />
                ))}
                <span
                  className="font-extrabold text-primary tabular-nums"
                  style={{ fontSize: "1.125rem", marginLeft: "0.35rem", lineHeight: 1.2 }}
                >
                  {ratingVal.toFixed(1)}
                </span>
              </div>
              <div
                className="text-muted"
                style={{ fontSize: "0.75rem", marginTop: "0.2rem" }}
              >
                {selectedDriver.ratingCount ?? 0} passenger reviews
              </div>
            </button>
          </div>
        </div>

        {/* SECTION 3: Performance Period & Clickable KPIs */}
        <div className="mt-4 mb-4">
          <DriverKpiSection
            driver={selectedDriver}
            preset={timeframePreset}
            dateRange={dateRange}
            loading={kpiLoading}
            onTimeframeChange={async (nextPreset, nextRange) => {
              setTimeframePreset(nextPreset);
              setDateRange(nextRange);
              setKpiLoading(true);
              await handleOpenDetails(selectedDriver, nextRange);
              setKpiLoading(false);
            }}
          />
        </div>

        {/* SECTION 4: Route & Earnings Tracking */}
        <DriverRouteTracking driver={selectedDriver} dateRange={dateRange} />

        {/* VEHICLE & COMPLIANCE DRAWER */}
        <DriverVehicleDrawer
          isOpen={isVehicleDrawerOpen}
          onClose={() => setIsVehicleDrawerOpen(false)}
          driver={selectedDriver}
        />

        {/* TRUST SCORE & REVIEWS DRAWER */}
        <DriverTrustFeedbackDrawer
          isOpen={isTrustDrawerOpen}
          onClose={() => setIsTrustDrawerOpen(false)}
          driver={selectedDriver}
        />

        {/* COMPLIANCE DOCUMENTS DRAWER */}
        <DriverComplianceDocumentsDrawer
          isOpen={isDocsDrawerOpen}
          onClose={() => setIsDocsDrawerOpen(false)}
          driver={selectedDriver}
          onDocumentUpdated={() =>
            handleOpenDetails(selectedDriver, undefined, {
              keepDocsDrawerOpen: true,
            })
          }
        />

        {deleteConfirmDialog}

        {/* EDIT PROFILE DRAWER */}
        <Drawer
          isOpen={isEditModalOpen}
          onClose={() => {
            if (!actionLoading) setIsEditModalOpen(false);
          }}
          width="min(92vw, 480px)"
          title="Edit Driver Profile"
          subtitle={`Update administrative details for ${selectedDriver.fullName}`}
          icon={<Edit3 size={17} />}
          footer={
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsEditModalOpen(false)}
                disabled={actionLoading}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleSaveEditDriver}
                isLoading={actionLoading}
              >
                Save Changes
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <div>
              <label className="form-label">Full Legal Name</label>
              <input
                type="text"
                className="form-input"
                value={editFormData.fullName}
                onChange={(e) =>
                  setEditFormData({ ...editFormData, fullName: e.target.value })
                }
              />
            </div>

            <div>
              <label className="form-label">Phone Number (Mobile)</label>
              <input
                type="text"
                className="form-input"
                value={editFormData.phone}
                onChange={(e) =>
                  setEditFormData({ ...editFormData, phone: e.target.value })
                }
              />
            </div>

            <div
              className="grid gap-3"
              style={{ gridTemplateColumns: "1fr 1fr" }}
            >
              <div>
                <label className="form-label">Vehicle Plate Number</label>
                <input
                  type="text"
                  className="form-input uppercase"
                  placeholder="e.g. TS07KA2864"
                  value={editFormData.vehiclePlate}
                  onChange={(e) =>
                    setEditFormData({
                      ...editFormData,
                      vehiclePlate: e.target.value,
                    })
                  }
                />
              </div>

              <div>
                <label className="form-label">Vehicle Model</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. Maruti Dzire"
                  value={editFormData.vehicleModel}
                  onChange={(e) =>
                    setEditFormData({
                      ...editFormData,
                      vehicleModel: e.target.value,
                    })
                  }
                />
              </div>
            </div>

            <div>
              <label className="form-label">Vehicle Category / Type</label>
              <select
                className="form-select"
                value={editFormData.vehicleType}
                disabled={
                  vehicleCategoriesLoading || vehicleCategories.length === 0
                }
                onChange={(e) =>
                  setEditFormData({
                    ...editFormData,
                    vehicleType: e.target.value,
                  })
                }
              >
                <option value="">Select an active category</option>
                {vehicleCategories.map((category) => (
                  <option
                    key={category.vehicleType}
                    value={category.vehicleType}
                  >
                    {category.categoryLabel}
                  </option>
                ))}
              </select>
              {vehicleCategories.length === 0 && !vehicleCategoriesLoading && (
                <small className="form-hint">
                  Add an active category in Pricing before editing vehicle
                  types.
                </small>
              )}
            </div>

            <div className="pt-3 border-t flex items-center justify-between gap-3 flex-wrap">
              <div className="text-xs text-muted">
                Received driver KYC, RC, Permit, or Insurance photos on WhatsApp?
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<FileText size={13} />}
                onClick={() => {
                  setIsEditModalOpen(false);
                  setIsDocsDrawerOpen(true);
                }}
              >
                Upload / Manage KYC Documents
              </Button>
            </div>
          </div>
        </Drawer>

        <ConfirmDialog
          isOpen={showFleetAssignConfirm}
          onClose={() => !fleetAssigning && setShowFleetAssignConfirm(false)}
          title="Convert Driver to Fleet Role?"
          description="Assigning this driver to a Fleet hides all wallet, payout, rate card, and fare screens in their Driver App and routes all future trip payouts to the Fleet Owner."
          confirmLabel="Assign to Fleet"
          variant="warning"
          isLoading={fleetAssigning}
          onConfirm={async () => {
            if (!selectedFleetToAssign) return;
            setFleetAssigning(true);
            try {
              await adminApi.assignDriverToFleet(
                selectedDriver.id,
                selectedFleetToAssign,
                "Converted to fleet driver via Admin Drivers Directory",
              );
              setShowFleetAssignConfirm(false);
              setSelectedFleetToAssign("");
              setAlert({ type: "success", message: "Driver converted to Fleet Driver." });
              await loadDrivers(activeTab);
              await handleOpenDetails(selectedDriver);
            } catch (err: any) {
              setAlert({ type: "error", message: err?.message || "Failed to assign driver to fleet." });
            } finally {
              setFleetAssigning(false);
            }
          }}
        />
      </main>
    );
  }

  // =========================================================================
  // VIEW: FLEET MANAGEMENT LIST TABLE (DEFAULT)
  // =========================================================================
  return (
    <main className="admin-page">
      <PageHeader
        title="Drivers Directory"
        subtitle="Operational oversight of commercial drivers, compliance documents, fleet associations, and availability"
        liveStatus={driverSummary ? `${driverSummary.total.toLocaleString("en-IN")} Registered Drivers` : "Directory Active"}
      />

      {alert && (
        <FeedbackBanner
          type={alert.type}
          message={alert.message}
          onDismiss={() => setAlert(null)}
        />
      )}

      {driverSummary ? (
        <div className="drivers-kpi-grid mb-4">
          {[
            {
              id: "total-drivers",
              label: "Total Registered Drivers",
              value: driverSummary.total.toLocaleString("en-IN"),
              subtext: `+${driverSummary.registeredLast3Days} in 3d • ${driverSummary.independentDrivers} Ind / ${driverSummary.fleetDrivers} Fleet`,
              icon: <Users size={14} />,
              accentColor: "#0284c7",
              active: activeTab === "ALL" && fleetFilter === "ALL" && !onlyPendingWithDocs,
              onClick: () => {
                setOnlyPendingWithDocs(false);
                setFleetFilter("ALL");
                setActiveTab("ALL");
              },
            },
            {
              id: "verified-drivers",
              label: "Accepted / Verified Drivers",
              value: driverSummary.verified.toLocaleString("en-IN"),
              subtext: `Ind: ${driverSummary.independent.verified} • Fleet: ${driverSummary.fleet.verified}`,
              icon: <CheckCircle2 size={14} />,
              accentColor: "var(--color-success)",
              active: activeTab === "VERIFIED",
              onClick: () => {
                setOnlyPendingWithDocs(false);
                setActiveTab("VERIFIED");
              },
            },
            {
              id: "rejected-suspended-drivers",
              label: "Rejected / Suspended Drivers",
              value: (driverSummary.rejected + driverSummary.suspended).toLocaleString("en-IN"),
              subtext: `${driverSummary.rejected} Rejected • ${driverSummary.suspended} Suspended`,
              icon: <XCircle size={14} />,
              accentColor: "var(--color-danger)",
              active: activeTab === "REJECTED" || activeTab === "SUSPENDED",
              onClick: () => {
                setOnlyPendingWithDocs(false);
                setActiveTab((prev) => (prev === "REJECTED" ? "SUSPENDED" : "REJECTED"));
              },
            },
            {
              id: "under-review-drivers",
              label: "Pending Verification",
              value: driverSummary.underReview.toLocaleString("en-IN"),
              subtext: `${driverSummary.submittedLast3Days} KYC reviewed (3d)`,
              icon: <Clock size={14} />,
              accentColor: "var(--color-warning)",
              active: activeTab === "UNDER_REVIEW",
              onClick: () => {
                setOnlyPendingWithDocs(false);
                setActiveTab("UNDER_REVIEW");
              },
            },
            {
              id: "normal-driver-role",
              label: "Independent Drivers",
              value: driverSummary.independent.total.toLocaleString("en-IN"),
              subtext: `Acc: ${driverSummary.independent.verified} • Rev: ${driverSummary.independent.underReview} • Rej: ${driverSummary.independent.rejected}`,
              icon: <User size={14} />,
              accentColor: "var(--text-brand)",
              active: fleetFilter === "INDEPENDENT",
              onClick: () =>
                setFleetFilter((prev) => (prev === "INDEPENDENT" ? "ALL" : "INDEPENDENT")),
            },
            {
              id: "fleet-driver-role",
              label: "Fleet Drivers",
              value: driverSummary.fleet.total.toLocaleString("en-IN"),
              subtext: `Acc: ${driverSummary.fleet.verified} • Rev: ${driverSummary.fleet.underReview} • Rej: ${driverSummary.fleet.rejected}`,
              icon: <Building2 size={14} />,
              accentColor: "var(--brand-violet-text)",
              active: fleetFilter === "FLEET",
              onClick: () =>
                setFleetFilter((prev) => (prev === "FLEET" ? "ALL" : "FLEET")),
            },
          ].map((card) => (
            <MetricCard
              key={card.id}
              label={card.label}
              value={card.value}
              subtext={card.subtext}
              icon={card.icon}
              accentColor={card.accentColor}
              active={card.active}
              onClick={card.onClick}
              style={{ height: "100%" }}
            />
          ))}
        </div>
      ) : (
        <div className="drivers-kpi-grid mb-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-lg border border-subtle bg-surface p-3.5 h-[92px] animate-pulse flex flex-col justify-between"
            >
              <div className="h-3 w-28 bg-surface-elevated rounded" />
              <div className="h-5 w-14 bg-surface-elevated rounded" />
              <div className="h-2.5 w-40 bg-surface-elevated rounded" />
            </div>
          ))}
        </div>
      )}

      {/* Search, Category & Filter Action Bar */}
      <div
        style={{
          background: "var(--bg-card, #ffffff)",
          border: "1px solid var(--border, #e2e8f0)",
          borderRadius: "12px",
          padding: "0.75rem 1rem",
          boxShadow: "var(--shadow-xs)",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.75rem",
          marginBottom: "0.875rem",
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "0.55rem",
            flex: "1 1 560px",
            minWidth: 0,
          }}
        >
          <div className="relative" style={{ flex: "1 1 210px", maxWidth: "280px" }}>
            <Search
              size={14}
              style={{
                position: "absolute",
                left: "0.75rem",
                top: "50%",
                transform: "translateY(-50%)",
                color: "var(--text-muted)",
                pointerEvents: "none",
              }}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, email, plate..."
              aria-label="Search drivers"
              className="form-input text-xs"
              style={{ paddingLeft: "2.15rem", height: "36px", borderRadius: "8px" }}
            />
          </div>

          <select
            value={fleetFilter}
            aria-label="Filter by Driver Category"
            onChange={(e) => setFleetFilter(e.target.value)}
            className="form-select text-xs"
            style={{ width: "auto", minWidth: "155px", height: "36px", borderRadius: "8px" }}
          >
            <option value="ALL">All Driver Categories</option>
            <option value="INDEPENDENT">Independent Drivers</option>
            <option value="FLEET">All Fleet Drivers</option>
            {fleetsList.map((f) => (
              <option key={f.id} value={f.id}>
                Fleet: {f.name} ({f.code})
              </option>
            ))}
          </select>

          <select
            value={activeTab}
            aria-label="Filter by KYC Status"
            onChange={(e) => {
              setOnlyPendingWithDocs(false);
              setActiveTab(e.target.value);
            }}
            className="form-select text-xs"
            style={{ width: "auto", minWidth: "150px", height: "36px", borderRadius: "8px" }}
          >
            {statusTabsWithCounts.map((tab) => (
              <option key={tab.id} value={tab.id}>
                {tab.label}
                {"count" in tab && typeof tab.count === "number"
                  ? ` (${tab.count.toLocaleString("en-IN")})`
                  : ""}
              </option>
            ))}
          </select>

          <select
            value={availabilityFilter}
            aria-label="Filter by Availability"
            onChange={(e) => setAvailabilityFilter(e.target.value)}
            className="form-select text-xs"
            style={{ width: "auto", minWidth: "135px", height: "36px", borderRadius: "8px" }}
          >
            <option value="ALL">All Availability</option>
            <option value="ONLINE">Online</option>
            <option value="OFFLINE">Offline</option>
          </select>

          <select
            value={settlementFilter}
            aria-label="Filter by Settlement & Payout status"
            onChange={(e) => setSettlementFilter(e.target.value)}
            className="form-select text-xs"
            style={{ width: "auto", minWidth: "165px", height: "36px", borderRadius: "8px" }}
          >
            <option value="ALL">All Settlement & Payout</option>
            <option value="PENDING">Settlement: Pending</option>
            <option value="PROCESSING">Settlement: Processing</option>
            <option value="SETTLED">Settlement: Settled</option>
            <option value="FAILED">Settlement: Failed</option>
            <option value="NONE">No Settlement Record</option>
          </select>

          {(search ||
            activeTab !== "ALL" ||
            fleetFilter !== "ALL" ||
            availabilityFilter !== "ALL" ||
            settlementFilter !== "ALL" ||
            onlyPendingWithDocs) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearch("");
                setActiveTab("ALL");
                setFleetFilter("ALL");
                setAvailabilityFilter("ALL");
                setSettlementFilter("ALL");
                setOnlyPendingWithDocs(false);
              }}
              leftIcon={<RotateCcw size={13} />}
              title="Clear all driver filters"
            >
              Reset
            </Button>
          )}
        </div>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "0.6rem",
          }}
        >
          <span
            className="text-secondary whitespace-nowrap"
            style={{ fontSize: "0.75rem", fontWeight: 500, marginRight: "0.25rem" }}
          >
            Showing <strong>{filteredDrivers.length.toLocaleString("en-IN")}</strong> of{" "}
            <strong>{drivers.length.toLocaleString("en-IN")}</strong>
            {driverSummary ? ` (${driverSummary.total.toLocaleString("en-IN")} total)` : ""}
          </span>

          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            leftIcon={<Download size={14} />}
            disabled={loading || filteredDrivers.length === 0}
          >
            Export
          </Button>

          {!selectionMode ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setSelectionMode(true);
                setSelectedDriverIds([]);
              }}
              leftIcon={<CheckSquare size={14} />}
              title="Select drivers for bulk action"
            >
              Select
            </Button>
          ) : (
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <Button
                type="button"
                variant="danger"
                size="sm"
                disabled={selectedDriverIds.length === 0}
                onClick={() => setBulkDeleteOpen(true)}
                leftIcon={<Trash2 size={14} />}
              >
                Delete Selected ({selectedDriverIds.length})
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSelectionMode(false);
                  setSelectedDriverIds([]);
                }}
              >
                Cancel
              </Button>
            </div>
          )}
        </div>
      </div>

      <DataTable
        columns={columns}
        data={filteredDrivers}
        keyExtractor={(d) => d.id}
        loading={loading}
        onRowClick={(d) => handleOpenDetails(d)}
        emptyTitle="No drivers found"
        emptySubtitle={`No drivers currently match the filter criteria: "${activeTab}".`}
      />

      {deleteConfirmDialog}

      <ConfirmDialog
        isOpen={bulkDeleteOpen}
        onClose={() => {
          if (!bulkDeleteLoading) setBulkDeleteOpen(false);
        }}
        onConfirm={handleExecuteBulkDelete}
        variant="danger"
        title={`Permanently Delete ${selectedDriverIds.length} Selected Driver${selectedDriverIds.length === 1 ? "" : "s"}?`}
        subtitle="Irreversible bulk database removal"
        description={`Are you sure you want to permanently delete ${selectedDriverIds.length} selected driver account(s), their compliance documents, and active sessions from the AdhocX database?`}
        confirmLabel={`Delete ${selectedDriverIds.length} Driver${selectedDriverIds.length === 1 ? "" : "s"}`}
        isLoading={bulkDeleteLoading}
      />
    </main>
  );
}
