"use client";

import React, {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Building2,
  Check,
  FileText,
  Pencil,
  Plus,
  Shield,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { adminApi, resolveDocumentUrl } from "../../../lib/api/client";
import { EntityDocumentsSection } from "../../../components/verifications/EntityDocumentsSection";
import {
  INDIAN_PHONE_PATTERN,
  INDIAN_PHONE_TITLE,
  validateIndianPhone,
} from "../../../lib/validation/phone";
import {
  CorporateCompanyUser,
  CorporateDepartmentInput,
  CorporateDepartmentItem,
  CorporateEmployeeItem,
  CorporateOfficeInput,
  CorporateOfficeItem,
  CorporateTenantProfile,
  CorporateTransportZoneInput,
  CorporateTransportZoneItem,
  InviteCorporateCompanyUserInput,
} from "../../../lib/api/types";
import {
  Button,
  Card,
  ConfirmDialog,
  Drawer,
  Form,
  PageHeader,
  StatusBadge,
} from "../../../components/common";
import { CorporateEtsIntelligenceSection } from "../../../components/corporate/CorporateEtsIntelligenceSection";

type Section =
  "organization" | "legal" | "offices" | "departments" | "zones" | "users" | "employees" | "ets_intelligence";
type Notice = { kind: "success" | "error"; text: string } | null;
type OfficeDraft = CorporateOfficeInput;
type DepartmentDraft = CorporateDepartmentInput;
type ZoneDraft = CorporateTransportZoneInput;
type UserDraft = InviteCorporateCompanyUserInput;

const sectionItems: { id: Section; label: string; icon: React.ReactNode }[] = [
  { id: "organization", label: "Organization", icon: <Building2 size={17} /> },
  { id: "legal", label: "Legal & tax", icon: <FileText size={17} /> },
  { id: "users", label: "Users & managers", icon: <Users size={17} /> },
  { id: "employees", label: "Employees", icon: <UserCheck size={17} /> },
  { id: "ets_intelligence", label: "ETS & Telemetry", icon: <Activity size={17} /> },
];

const roleOptions = [
  { value: "CORP_SUPER_ADMIN", label: "Super Admin" },
  { value: "HR", label: "HR" },
  { value: "TRANSPORT", label: "Transport" },
  { value: "FINANCE", label: "Finance" },
  { value: "SAFETY", label: "Safety" },
  { value: "READ_ONLY", label: "Read only" },
];

const companyStatusOptions = [
  { value: "ACTIVE", label: "Active" },
  { value: "SUSPENDED", label: "Suspended" },
  { value: "TERMINATED", label: "Terminated" },
] as const;

const fieldStyle: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  padding: "0.65rem 0.75rem",
  border: "1px solid var(--border-light)",
  borderRadius: "var(--radius-md)",
  background: "var(--bg-surface)",
  color: "var(--text-primary)",
  font: "inherit",
};

const labelStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "0.4rem",
  color: "var(--text-secondary)",
  fontSize: "0.8125rem",
  fontWeight: 600,
};

const formGridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))",
  gap: "1rem",
};

function Field({
  label,
  value,
  onChange,
  required,
  type = "text",
  step,
  maxLength,
  pattern,
  title,
  placeholder,
  readOnly,
}: {
  label: string;
  value: string;
  onChange?: (value: string) => void;
  required?: boolean;
  type?: string;
  step?: string | number;
  maxLength?: number;
  pattern?: string;
  title?: string;
  placeholder?: string;
  readOnly?: boolean;
}) {
  return (
    <label style={labelStyle}>
      {label}
      <input
        type={type}
        step={step ?? (type === "number" ? "any" : undefined)}
        value={value}
        onChange={(event) => onChange?.(event.target.value)}
        required={required}
        maxLength={maxLength}
        pattern={pattern}
        title={title}
        placeholder={placeholder}
        readOnly={readOnly}
        style={{ ...fieldStyle, ...(readOnly ? { opacity: 0.75 } : {}) }}
      />
    </label>
  );
}

function TextAreaField({
  label,
  value,
  onChange,
  required,
  rows = 3,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  rows?: number;
  placeholder?: string;
}) {
  return (
    <label style={labelStyle}>
      {label}
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        rows={rows}
        placeholder={placeholder}
        style={{ ...fieldStyle, resize: "vertical" }}
      />
    </label>
  );
}

function SectionCard({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card padding="lg" style={{ marginBottom: "1rem" }}>
      <div className="flex justify-between items-start gap-4 mb-5 flex-wrap">
        <div>
          <h2 className="m-0 text-primary text-lg">{title}</h2>
          {description && (
            <p
              className="text-secondary text-base"
              style={{ margin: "0.35rem 0 0" }}
            >
              {description}
            </p>
          )}
        </div>
        {action}
      </div>
      {children}
    </Card>
  );
}

function DataTable({
  headers,
  children,
}: {
  headers: string[];
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-x-auto">
      <table
        className="w-full"
        style={{ borderCollapse: "collapse", minWidth: 680 }}
      >
        <thead>
          <tr>
            {headers.map((header) => (
              <th
                key={header}
                className="text-left text-muted uppercase whitespace-nowrap text-caption"
                style={{
                  padding: "0.7rem 0.75rem",
                  borderBottom: "1px solid var(--border-light)",
                  letterSpacing: "0.04em",
                }}
              >
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function TableCell({ children }: { children: React.ReactNode }) {
  return (
    <td
      className="text-primary text-base"
      style={{
        padding: "0.8rem 0.75rem",
        borderBottom: "1px solid var(--border-light)",
        verticalAlign: "middle",
      }}
    >
      {children}
    </td>
  );
}

function EmptyRow({ colSpan, text }: { colSpan: number; text: string }) {
  return (
    <tr>
      <td colSpan={colSpan} className="text-center p-8 text-muted">
        {text}
      </td>
    </tr>
  );
}

function SearchBox({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <input
      type="search"
      aria-label={label}
      placeholder={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      style={{ ...fieldStyle, maxWidth: 360, marginBottom: "1rem" }}
    />
  );
}

function emptyOffice(): OfficeDraft {
  return {
    code: "",
    name: "",
    addressText: "",
    city: "",
    state: "",
    pinCode: "",
    country: "India",
    contactName: "",
    contactEmail: "",
    contactPhone: "",
    latitude: Number.NaN,
    longitude: Number.NaN,
  };
}

function emptyDepartment(): DepartmentDraft {
  return {
    code: "",
    name: "",
    departmentHead: "",
    officeId: "",
    description: "",
  };
}

function emptyZone(): ZoneDraft {
  return {
    officeId: "",
    code: "",
    name: "",
    description: "",
    serviceArea: "",
    pickupLocations: [],
    dropLocations: [],
  };
}

export default function CompanyProfilePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const companyId = params.id;
  const [section, setSection] = useState<Section>("organization");
  const [company, setCompany] = useState<CorporateTenantProfile | null>(null);
  const [offices, setOffices] = useState<CorporateOfficeItem[]>([]);
  const [departments, setDepartments] = useState<CorporateDepartmentItem[]>([]);
  const [zones, setZones] = useState<CorporateTransportZoneItem[]>([]);
  const [users, setUsers] = useState<CorporateCompanyUser[]>([]);
  const [employees, setEmployees] = useState<CorporateEmployeeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<Notice>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [hqOfficeWarning, setHqOfficeWarning] = useState<string | null>(null);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [search, setSearch] = useState<
    Record<"offices" | "departments" | "zones" | "users" | "employees", string>
  >({
    offices: "",
    departments: "",
    zones: "",
    users: "",
    employees: "",
  });
  const [drawer, setDrawer] = useState<
    "office" | "department" | "zone" | "user" | null
  >(null);
  const [editingId, setEditingId] = useState("");
  const [saving, setSaving] = useState(false);
  const [officeDraft, setOfficeDraft] = useState<OfficeDraft>(emptyOffice);
  const [departmentDraft, setDepartmentDraft] =
    useState<DepartmentDraft>(emptyDepartment);
  const [zoneDraft, setZoneDraft] = useState<ZoneDraft>(emptyZone);
  const [userDraft, setUserDraft] = useState<UserDraft>({
    fullName: "",
    email: "",
    phone: "",
    corporateRole: "READ_ONLY",
    officeIds: [],
    password: "",
  });
  const [organizationEditing, setOrganizationEditing] = useState(false);
  const [legalEditing, setLegalEditing] = useState(false);
  const [organizationDraft, setOrganizationDraft] = useState({
    name: "",
    industry: "",
    website: "",
    registeredAddress: "",
    city: "",
    state: "",
    pinCode: "",
    country: "",
    primaryContactName: "",
    primaryContactEmail: "",
    primaryContactPhone: "",
    status: "ACTIVE",
  });
  const [legalDraft, setLegalDraft] = useState({
    legalEntityName: "",
    gstin: "",
    cin: "",
    billingSameAsRegistered: true,
    billingAddress: "",
  });
  const [deleteCompanyOpen, setDeleteCompanyOpen] = useState(false);
  const [deleteUserTarget, setDeleteUserTarget] = useState<CorporateCompanyUser | null>(null);
  const [deleteEmployeeTarget, setDeleteEmployeeTarget] = useState<CorporateEmployeeItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const [profile, officeItems, departmentItems, zoneItems, userItems, employeeItems] =
        await Promise.all([
          adminApi.getCorporateTenant(companyId),
          adminApi.getCorporateOffices(companyId),
          adminApi.getCorporateDepartments(companyId),
          adminApi.getCorporateTransportZones(companyId),
          adminApi.getCorporateCompanyUsers(companyId),
          adminApi.getCorporateEmployees(companyId).catch(() => [] as CorporateEmployeeItem[]),
        ]);
      setCompany(profile);
      setOffices(officeItems);
      setDepartments(departmentItems);
      setZones(zoneItems);
      setUsers(userItems);
      setEmployees(employeeItems);
     
      setOrganizationDraft({
        name: profile.name || "",
        industry: profile.industry || "",
        website: profile.website || "",
        registeredAddress: profile.registeredAddress || "",
        city: profile.city || "",
        state: profile.state || "",
        pinCode: profile.pinCode || "",
        country: profile.country || "",
        primaryContactName: profile.primaryContactName || "",
        primaryContactEmail: profile.primaryContactEmail || "",
        primaryContactPhone: profile.primaryContactPhone || "",
        status: profile.status || "ACTIVE",
      });
      setLegalDraft({
        legalEntityName: profile.legalEntityName || "",
        gstin: profile.gstin || "",
        cin: profile.cin || "",
        billingSameAsRegistered: profile.billingSameAsRegistered,
        billingAddress: profile.billingAddress || "",
      });
      return true;
    } catch (error) {
      setNotice({
        kind: "error",
        text:
          error instanceof Error
            ? error.message
            : "Could not load company profile.",
      });
      return false;
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const logoUploadFailed = params.get("logoUpload") === "failed";
    const portalAccess = params.get("portalAccess");
    const warning = params.get("hqOfficeWarning");
    if (logoUploadFailed || portalAccess || warning) {
      if (warning) {
        setHqOfficeWarning(warning);
      }
      const baseText = logoUploadFailed
        ? portalAccess === "created"
          ? "Company and Corporate Super Admin account were created, but its logo could not be uploaded. You can try again in Organization details."
          : "Company was created, but its logo could not be uploaded. You can try again in Organization details."
        : portalAccess === "created"
          ? "Company and Corporate Super Admin account created. The primary contact can sign in using SMS OTP."
          : portalAccess
            ? "Company was created, but Corporate portal account creation was not confirmed. Verify the company users before retrying."
            : "";
      if (baseText) {
        setNotice({
          kind: logoUploadFailed
            ? "error"
            : portalAccess === "created"
              ? "success"
              : "error",
          text: baseText,
        });
      }
      router.replace(`/companies/${companyId}`);
    }
  }, [companyId, router]);

  const filteredOffices = useMemo(() => {
    const query = search.offices.trim().toLowerCase();
    return offices.filter(
      (office) =>
        !query ||
        [
          office.code,
          office.name,
          office.city,
          office.state,
          office.addressText,
        ].some((value) => value?.toLowerCase().includes(query)),
    );
  }, [offices, search.offices]);
  const filteredDepartments = useMemo(() => {
    const query = search.departments.trim().toLowerCase();
    return departments.filter(
      (department) =>
        !query ||
        [
          department.code,
          department.name,
          department.departmentHead,
          department.office?.name,
        ].some((value) => value?.toLowerCase().includes(query)),
    );
  }, [departments, search.departments]);
  const filteredZones = useMemo(() => {
    const query = search.zones.trim().toLowerCase();
    return zones.filter(
      (zone) =>
        !query ||
        [zone.code, zone.name, zone.serviceArea, zone.office?.name].some(
          (value) => value?.toLowerCase().includes(query),
        ),
    );
  }, [zones, search.zones]);
  const filteredUsers = useMemo(() => {
    const query = search.users.trim().toLowerCase();
    return users.filter(
      (user) =>
        !query ||
        [user.fullName, user.email, user.phone, user.corporateRole].some(
          (value) => value?.toLowerCase().includes(query),
        ),
    );
  }, [users, search.users]);
  const filteredEmployees = useMemo(() => {
    const query = search.employees.trim().toLowerCase();
    return employees.filter(
      (emp) =>
        !query ||
        [
          emp.fullName,
          emp.employeeCode,
          emp.email,
          emp.phoneNumber,
          emp.department,
          emp.costCenter,
          emp.office?.name,
        ].some((value) => value?.toLowerCase().includes(query)),
    );
  }, [employees, search.employees]);

  function setSearchFor(
    key: "offices" | "departments" | "zones" | "users" | "employees",
    value: string,
  ) {
    setSearch((current) => ({ ...current, [key]: value }));
  }

  function openOffice(office?: CorporateOfficeItem) {
    setDrawerError(null);
    setEditingId(office?.id || "");
    setOfficeDraft(
      office
        ? {
            code: office.code,
            name: office.name,
            addressText: office.addressText,
            city: office.city || "",
            state: office.state || "",
            pinCode: office.pinCode || "",
            country: office.country || "India",
            contactName: office.contactName || "",
            contactEmail: office.contactEmail || "",
            contactPhone: office.contactPhone || "",
            latitude: Number(office.latitude),
            longitude: Number(office.longitude),
            isActive: office.isActive,
          }
        : emptyOffice(),
    );
    setDrawer("office");
  }

  function openDepartment(department?: CorporateDepartmentItem) {
    setDrawerError(null);
    setEditingId(department?.id || "");
    setDepartmentDraft(
      department
        ? {
            code: department.code,
            name: department.name,
            departmentHead: department.departmentHead || "",
            officeId: department.officeId || "",
            description: department.description || "",
            isActive: department.isActive,
          }
        : emptyDepartment(),
    );
    setDrawer("department");
  }

  function openZone(zone?: CorporateTransportZoneItem) {
    setDrawerError(null);
    setEditingId(zone?.id || "");
    setZoneDraft(
      zone
        ? {
            officeId: zone.officeId,
            code: zone.code,
            name: zone.name,
            description: zone.description || "",
            serviceArea: zone.serviceArea,
            pickupLocations: zone.pickupLocations,
            dropLocations: zone.dropLocations,
            isActive: zone.isActive,
          }
        : emptyZone(),
    );
    setDrawer("zone");
  }

  function openUser(user?: CorporateCompanyUser) {
    setDrawerError(null);
    setEditingId(user?.id || "");
    setUserDraft(
      user
        ? {
            fullName: user.fullName,
            email: user.email || "",
            phone: user.phone || "",
            corporateRole: user.corporateRole,
            officeIds: user.corporateOfficeIds || [],
          }
        : {
            fullName: "",
            email: "",
            phone: "",
            corporateRole: "READ_ONLY",
            officeIds: [],
            password: "",
          },
    );
    setDrawer("user");
  }

  function closeDrawer() {
    if (saving) return;
    setDrawer(null);
    setEditingId("");
    setDrawerError(null);
  }

  async function saveOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!company) return;
    if (!company.logoUrl) {
      const msg = "Company logo is required. Please upload a JPG, JPEG, PNG, or WebP image (up to 2 MB).";
      setLogoError(msg);
      setNotice({ kind: "error", text: msg });
      return;
    }
    const phoneError = validateIndianPhone(
      organizationDraft.primaryContactPhone,
      { required: false },
    );
    if (phoneError) {
      setNotice({ kind: "error", text: phoneError });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const updated = await adminApi.updateCorporateTenant(
        companyId,
        organizationDraft,
      );
      setCompany((current) => (current ? { ...current, ...updated } : updated));
      setOrganizationEditing(false);
      setNotice({ kind: "success", text: "Organization details updated." });
    } catch (error) {
      setNotice({
        kind: "error",
        text:
          error instanceof Error
            ? error.message
            : "Could not update organization details.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function updateCompanyStatus(nextStatus: string) {
    if (!company || nextStatus === company.status) return;
    setSaving(true);
    setNotice(null);
    try {
      const updated = await adminApi.updateCorporateTenant(companyId, {
        status: nextStatus,
      });
      setCompany((current) => (current ? { ...current, ...updated } : updated));
      setOrganizationDraft((current) => ({
        ...current,
        status: updated.status || nextStatus,
      }));
      setNotice({
        kind: "success",
        text: `Company status updated to ${updated.status || nextStatus}.`,
      });
    } catch (error) {
      setNotice({
        kind: "error",
        text:
          error instanceof Error
            ? error.message
            : "Could not update company status.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function saveLegal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!company) return;
    setSaving(true);
    setNotice(null);
    try {
      const updated = await adminApi.updateCorporateTenant(
        companyId,
        legalDraft,
      );
      setCompany((current) => (current ? { ...current, ...updated } : updated));
      setLegalEditing(false);
      setNotice({ kind: "success", text: "Legal and tax details updated." });
    } catch (error) {
      setNotice({
        kind: "error",
        text:
          error instanceof Error
            ? error.message
            : "Could not update legal details.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function uploadLogo(file?: File) {
    if (!file) {
      if (!company?.logoUrl) {
        setLogoError("Company logo is required. Please select a JPG, JPEG, PNG, or WebP image.");
      }
      return;
    }
    const allowedMimeTypes = new Set([
      "image/jpeg",
      "image/jpg",
      "image/png",
      "image/webp",
    ]);
    const hasAllowedExt = /\.(jpe?g|png|webp)$/i.test(file.name);
    const hasAllowedMime = file.type ? allowedMimeTypes.has(file.type.toLowerCase()) : true;
    if (!hasAllowedExt || !hasAllowedMime) {
      const msg =
        "Invalid file format. Please upload a JPG, JPEG, PNG, or WebP image only (DOC, DOCX, PDF, and other non-image files are not allowed).";
      setLogoError(msg);
      setNotice({ kind: "error", text: msg });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      const msg = "File size exceeds 2 MB. Please upload a JPG, JPEG, PNG, or WebP image up to 2 MB.";
      setLogoError(msg);
      setNotice({ kind: "error", text: msg });
      return;
    }
    setLogoError(null);
    setSaving(true);
    setNotice(null);
    try {
      const result = await adminApi.uploadCorporateTenantLogo(companyId, file);
      setCompany((current) =>
        current ? { ...current, logoUrl: result.logoUrl } : current,
      );
      setNotice({ kind: "success", text: "Company logo updated." });
    } catch (error) {
      setNotice({
        kind: "error",
        text:
          error instanceof Error
            ? error.message
            : "Could not upload company logo.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function saveOffice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const phoneError = validateIndianPhone(officeDraft.contactPhone, {
      required: true,
    });
    if (phoneError) {
      setDrawerError(phoneError);
      return;
    }
    setSaving(true);
    setNotice(null);
    setDrawerError(null);
    try {
      if (editingId) {
        await adminApi.updateCorporateOffice(companyId, editingId, officeDraft);
      } else {
        await adminApi.createCorporateOffice(companyId, officeDraft);
      }
      setDrawer(null);
      setDrawerError(null);
      if (!(await loadData())) return;
      setNotice({
        kind: "success",
        text: editingId ? "Office updated." : "Office added.",
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not save office.";
      setDrawerError(message);
    } finally {
      setSaving(false);
    }
  }

  async function saveDepartment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setNotice(null);
    setDrawerError(null);
    const trimmedOfficeId = (departmentDraft.officeId ?? "").trim();
    const trimmedDepartmentHead = (departmentDraft.departmentHead ?? "").trim();
    const trimmedDescription = (departmentDraft.description ?? "").trim();
    try {
      if (editingId) {
        await adminApi.updateCorporateDepartment(companyId, editingId, {
          ...departmentDraft,
          officeId: trimmedOfficeId || null,
          departmentHead: trimmedDepartmentHead || null,
          description: trimmedDescription || null,
        });
      } else {
        await adminApi.createCorporateDepartment(companyId, {
          ...departmentDraft,
          officeId: trimmedOfficeId || undefined,
          departmentHead: trimmedDepartmentHead || undefined,
          description: trimmedDescription || undefined,
        });
      }
      setDrawer(null);
      setDrawerError(null);
      if (!(await loadData())) return;
      setNotice({
        kind: "success",
        text: editingId ? "Department updated." : "Department added.",
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not save department.";
      setDrawerError(message);
    } finally {
      setSaving(false);
    }
  }

  async function saveZone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setNotice(null);
    setDrawerError(null);
    const trimmedDescription = (zoneDraft.description ?? "").trim();
    const baseLocations = {
      pickupLocations: zoneDraft.pickupLocations
        .map((item) => item.trim())
        .filter(Boolean),
      dropLocations: zoneDraft.dropLocations
        .map((item) => item.trim())
        .filter(Boolean),
    };
    try {
      if (editingId) {
        await adminApi.updateCorporateTransportZone(companyId, editingId, {
          ...zoneDraft,
          ...baseLocations,
          description: trimmedDescription || null,
        });
      } else {
        await adminApi.createCorporateTransportZone(companyId, {
          ...zoneDraft,
          ...baseLocations,
          description: trimmedDescription || undefined,
        });
      }
      setDrawer(null);
      setDrawerError(null);
      if (!(await loadData())) return;
      setNotice({
        kind: "success",
        text: editingId ? "Transport zone updated." : "Transport zone added.",
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Could not save transport zone.";
      setDrawerError(message);
    } finally {
      setSaving(false);
    }
  }

  async function saveUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedEmail = (userDraft.email ?? "").trim();
    const trimmedPhone = (userDraft.phone ?? "").trim();
    const trimmedPassword = (userDraft.password ?? "").trim();
    const phoneError = validateIndianPhone(trimmedPhone, {
      required: !trimmedEmail,
    });
    if (phoneError) {
      setDrawerError(phoneError);
      return;
    }
    if (!editingId && trimmedPassword.length > 0 && trimmedPassword.length < 8) {
      setDrawerError("Initial password must be at least 8 characters.");
      return;
    }
    setSaving(true);
    setNotice(null);
    setDrawerError(null);
    try {
      if (editingId) {
        const { password: _ignoredPassword, ...updatePayload } = userDraft;
        await adminApi.updateCorporateCompanyUser(companyId, editingId, {
          ...updatePayload,
          email: trimmedEmail || null,
          phone: trimmedPhone || null,
          officeIds: userDraft.officeIds || [],
        });
      } else {
        await adminApi.inviteCorporateCompanyUser(companyId, {
          ...userDraft,
          email: trimmedEmail || undefined,
          phone: trimmedPhone || undefined,
          officeIds: userDraft.officeIds || [],
          password: trimmedPassword || undefined,
        });
      }
      setDrawer(null);
      setDrawerError(null);
      if (!(await loadData())) return;
      setNotice({
        kind: "success",
        text: editingId
          ? "Corporate user profile and access updated."
          : trimmedPassword
            ? "Corporate user account created with initial password and SMS OTP login access."
            : "Corporate user account created. They can sign in through the SMS OTP flow.",
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Could not save corporate user.";
      setDrawerError(message);
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(
    kind: "office" | "department" | "zone" | "user" | "employee",
    id: string,
    isActive: boolean,
  ) {
    const subject =
      kind === "office"
        ? "office"
        : kind === "department"
          ? "department"
          : kind === "zone"
            ? "transport zone"
            : kind === "employee"
              ? "employee"
              : "user";
    const verb = isActive ? "Deactivate" : "Reactivate";
    if (!window.confirm(`${verb} this ${subject}?`)) return;
    setNotice(null);
    try {
      if (kind === "office")
        await adminApi.updateCorporateOffice(companyId, id, {
          isActive: !isActive,
        });
      if (kind === "department")
        await adminApi.updateCorporateDepartment(companyId, id, {
          isActive: !isActive,
        });
      if (kind === "zone")
        await adminApi.updateCorporateTransportZone(companyId, id, {
          isActive: !isActive,
        });
      if (kind === "user")
        await adminApi.updateCorporateCompanyUser(companyId, id, {
          isActive: !isActive,
        });
      if (kind === "employee")
        await adminApi.updateCorporateEmployee(companyId, id, {
          isActive: !isActive,
        });
      if (!(await loadData())) return;
      setNotice({
        kind: "success",
        text: `${subject[0].toUpperCase()}${subject.slice(1)} ${isActive ? "deactivated" : "reactivated"}.`,
      });
    } catch (error) {
      setNotice({
        kind: "error",
        text:
          error instanceof Error
            ? error.message
            : `Could not ${verb.toLowerCase()} ${subject}.`,
      });
    }
  }

  async function confirmDeleteCompany() {
    if (!company) return;
    setDeleting(true);
    setNotice(null);
    try {
      await adminApi.deleteCorporateTenant(company.id);
      setDeleteCompanyOpen(false);
      router.push("/companies");
    } catch (error) {
      setDeleteCompanyOpen(false);
      setNotice({
        kind: "error",
        text:
          error instanceof Error
            ? error.message
            : "Could not delete company from database.",
      });
    } finally {
      setDeleting(false);
    }
  }

  async function confirmDeleteCompanyUser() {
    if (!deleteUserTarget) return;
    setDeleting(true);
    setNotice(null);
    try {
      const target = deleteUserTarget;
      const res = await adminApi.deleteCorporateCompanyUser(companyId, target.id);
      setDeleteUserTarget(null);
      if (!(await loadData())) return;
      setNotice({
        kind: "success",
        text: res?.message || `User "${target.fullName}" deleted from database.`,
      });
    } catch (error) {
      setDeleteUserTarget(null);
      setNotice({
        kind: "error",
        text:
          error instanceof Error
            ? error.message
            : "Could not delete corporate user.",
      });
    } finally {
      setDeleting(false);
    }
  }

  async function confirmDeleteEmployee() {
    if (!deleteEmployeeTarget) return;
    setDeleting(true);
    setNotice(null);
    try {
      const target = deleteEmployeeTarget;
      const res = await adminApi.deleteCorporateEmployee(companyId, target.id, true);
      setDeleteEmployeeTarget(null);
      if (!(await loadData())) return;
      setNotice({
        kind: "success",
        text:
          res?.message ||
          `Employee "${target.fullName}" permanently deleted from database.`,
      });
    } catch (error) {
      setDeleteEmployeeTarget(null);
      setNotice({
        kind: "error",
        text:
          error instanceof Error
            ? error.message
            : "Could not delete employee from database.",
      });
    } finally {
      setDeleting(false);
    }
  }

  function changeOfficeIds(officeId: string, checked: boolean) {
    setUserDraft((current) => ({
      ...current,
      officeIds: checked
        ? Array.from(new Set([...(current.officeIds || []), officeId]))
        : (current.officeIds || []).filter((id) => id !== officeId),
    }));
  }

  if (loading && !company) {
    return (
      <>
        <PageHeader
          title="Company profile"
          breadcrumbs={[
            { label: "Admin" },
            { label: "Companies", href: "/companies" },
            { label: "Profile" },
          ]}
        />
        <Card>
          <p className="text-secondary">Loading company profile…</p>
        </Card>
      </>
    );
  }

  if (!company) {
    return (
      <>
        <PageHeader
          title="Company profile"
          breadcrumbs={[
            { label: "Admin" },
            { label: "Companies", href: "/companies" },
            { label: "Profile" },
          ]}
        />
        {notice && <NoticeBanner notice={notice} />}
        <Button variant="outline" onClick={() => void loadData()}>
          Try again
        </Button>
      </>
    );
  }

  const selectedDepartment =
    drawer === "department" && editingId
      ? departments.find((department) => department.id === editingId)
      : undefined;
  const departmentOfficeOptions = offices.filter(
    (office) =>
      office.isActive ||
      office.id === departmentDraft.officeId ||
      office.id === selectedDepartment?.officeId,
  );
  const selectedZone =
    drawer === "zone" && editingId
      ? zones.find((zone) => zone.id === editingId)
      : undefined;
  const zoneOfficeOptions = offices.filter(
    (office) =>
      office.isActive ||
      office.id === zoneDraft.officeId ||
      office.id === selectedZone?.officeId,
  );
  const selectedUser = editingId
    ? users.find((user) => user.id === editingId)
    : undefined;
  const userOfficeOptions = offices.filter(
    (office) =>
      office.isActive || selectedUser?.corporateOfficeIds.includes(office.id),
  );
  const currentSection = sectionItems.find((item) => item.id === section);
  const resolvedLogoUrl = resolveDocumentUrl(company.logoUrl);

  return (
    <>
      <PageHeader
        title={company.name}
        subtitle={`${company.legalEntityName} · ${company.code}`}
        breadcrumbs={[
          { label: "Admin" },
          { label: "Companies", href: "/companies" },
          { label: company.name },
        ]}
        actions={
          <Link href="/companies" style={{ textDecoration: "none" }}>
            <Button variant="outline" leftIcon={<ArrowLeft size={16} />}>
              Companies
            </Button>
          </Link>
        }
      />

      {notice && <NoticeBanner notice={notice} />}

      {hqOfficeWarning && (
        <div
          role="alert"
          className="flex items-start justify-between mb-4 rounded-md text-base gap-medium"
          style={{
            padding: "0.75rem 0.9rem",
            background: "rgba(245, 158, 11, 0.12)",
            border: "1px solid var(--color-warning)",
            color: "var(--text-primary)",
          }}
        >
          <div className="flex items-start gap-medium">
            <AlertTriangle
              size={16}
              style={{
                flexShrink: 0,
                marginTop: 2,
                color: "var(--color-warning)",
              }}
            />
            <span>{hqOfficeWarning}</span>
          </div>
          <button
            type="button"
            onClick={() => setHqOfficeWarning(null)}
            aria-label="Dismiss HQ office warning"
            className="bg-transparent border-0 text-muted cursor-pointer p-0"
          >
            <X size={15} />
          </button>
        </div>
      )}

      <Card padding="md" style={{ marginBottom: "1rem" }}>
        <div className="flex items-center gap-4 flex-wrap">
          <div
            aria-label={company.name}
            className="flex-shrink-0 rounded-md bg-brand-subtle grid text-brand"
            style={{
              width: 58,
              height: 58,
              border: "1px solid var(--border-light)",
              backgroundImage: resolvedLogoUrl
                ? `url("${resolvedLogoUrl}")`
                : undefined,
              backgroundSize: "cover",
              backgroundPosition: "center",
              placeItems: "center",
            }}
          >
            {!resolvedLogoUrl && <Building2 size={24} />}
          </div>
          <div style={{ flex: "1 1 220px" }}>
            <div className="flex items-center flex-wrap gap-medium">
              <strong className="text-primary text-title-sm">
                {company.name}
              </strong>
              <StatusBadge status={company.status} size="sm" />
            </div>
            <div className="text-secondary text-base" style={{ marginTop: 4 }}>
              {company.industry || "Industry not set"} ·{" "}
              {company.city || "Location not set"}
            </div>
          </div>
          <div className="flex gap-5 flex-wrap">
            <Metric
              label="Offices"
              value={company._count?.offices ?? offices.length}
            />
            <Metric label="Employees" value={company._count?.employees ?? 0} />
            <Metric label="Routes" value={company._count?.routes ?? 0} />
          </div>
        </div>
      </Card>

      <div
        className="grid gap-4"
        style={{
          gridTemplateColumns: "minmax(190px, 230px) minmax(0, 1fr)",
          alignItems: "start",
        }}
      >
        <Card padding="sm">
          <nav aria-label="Company profile sections" className="grid gap-1">
            {sectionItems.map((item) => (
              <button
                type="button"
                key={item.id}
                onClick={() => {
                  setSection(item.id);
                  setNotice(null);
                }}
                aria-current={section === item.id ? "page" : undefined}
                className="flex items-center w-full rounded-md text-left text-base cursor-pointer"
                style={{
                  gap: "0.65rem",
                  padding: "0.7rem 0.75rem",
                  border: 0,
                  color:
                    section === item.id
                      ? "var(--text-brand)"
                      : "var(--text-secondary)",
                  background:
                    section === item.id
                      ? "var(--brand-primary-subtle)"
                      : "transparent",
                  font: "inherit",
                  fontWeight: section === item.id ? 700 : 500,
                }}
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </nav>
        </Card>

        <div aria-live="polite">
          <div
            className="flex items-center gap-2 text-secondary text-body-sm"
            style={{ margin: "0.15rem 0 0.8rem" }}
          >
            {currentSection?.icon}
            <span>{currentSection?.label}</span>
          </div>
          {section === "organization" && (
            <SectionCard
              title="Organization details"
              description="Company identity, registered office, and primary contact."
              action={
                !organizationEditing && (
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<Pencil size={14} />}
                    onClick={() => setOrganizationEditing(true)}
                  >
                    Edit
                  </Button>
                )
              }
            >
              {organizationEditing ? (
                <Form
                  onSubmit={saveOrganization}
                  style={{ display: "grid", gap: "1rem" }}
                >
                  <div style={formGridStyle}>
                    <Field
                      label="Company name"
                      value={organizationDraft.name}
                      required
                      maxLength={120}
                      onChange={(value) =>
                        setOrganizationDraft((current) => ({
                          ...current,
                          name: value,
                        }))
                      }
                    />
                    <Field
                      label="Industry"
                      value={organizationDraft.industry}
                      maxLength={120}
                      onChange={(value) =>
                        setOrganizationDraft((current) => ({
                          ...current,
                          industry: value,
                        }))
                      }
                    />
                    <Field
                      label="Website"
                      value={organizationDraft.website}
                      type="url"
                      maxLength={240}
                      placeholder="https://example.com"
                      onChange={(value) =>
                        setOrganizationDraft((current) => ({
                          ...current,
                          website: value,
                        }))
                      }
                    />
                    <Field
                      label="Primary contact name"
                      value={organizationDraft.primaryContactName}
                      maxLength={120}
                      onChange={(value) =>
                        setOrganizationDraft((current) => ({
                          ...current,
                          primaryContactName: value,
                        }))
                      }
                    />
                    <Field
                      label="Primary contact email"
                      value={organizationDraft.primaryContactEmail}
                      type="email"
                      maxLength={254}
                      onChange={(value) =>
                        setOrganizationDraft((current) => ({
                          ...current,
                          primaryContactEmail: value,
                        }))
                      }
                    />
                    <Field
                      label="Primary contact phone"
                      value={organizationDraft.primaryContactPhone}
                      type="tel"
                      pattern={INDIAN_PHONE_PATTERN}
                      title={INDIAN_PHONE_TITLE}
                      placeholder="+91 98765 43210"
                      maxLength={24}
                      onChange={(value) =>
                        setOrganizationDraft((current) => ({
                          ...current,
                          primaryContactPhone: value,
                        }))
                      }
                    />
                    <label style={labelStyle}>
                      Company status
                      <select
                        aria-label="Company status"
                        value={organizationDraft.status}
                        onChange={(event) =>
                          setOrganizationDraft((current) => ({
                            ...current,
                            status: event.target.value,
                          }))
                        }
                        style={fieldStyle}
                      >
                        {companyStatusOptions.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Field
                      label="City"
                      value={organizationDraft.city}
                      maxLength={100}
                      onChange={(value) =>
                        setOrganizationDraft((current) => ({
                          ...current,
                          city: value,
                        }))
                      }
                    />
                    <Field
                      label="State / province"
                      value={organizationDraft.state}
                      maxLength={100}
                      onChange={(value) =>
                        setOrganizationDraft((current) => ({
                          ...current,
                          state: value,
                        }))
                      }
                    />
                    <Field
                      label="Postal code"
                      value={organizationDraft.pinCode}
                      maxLength={20}
                      onChange={(value) =>
                        setOrganizationDraft((current) => ({
                          ...current,
                          pinCode: value,
                        }))
                      }
                    />
                    <Field
                      label="Country"
                      value={organizationDraft.country}
                      maxLength={100}
                      onChange={(value) =>
                        setOrganizationDraft((current) => ({
                          ...current,
                          country: value,
                        }))
                      }
                    />
                  </div>
                  <TextAreaField
                    label="Registered address"
                    value={organizationDraft.registeredAddress}
                    placeholder="Building, Street, Area (optional)"
                    rows={3}
                    onChange={(value) =>
                      setOrganizationDraft((current) => ({
                        ...current,
                        registeredAddress: value,
                      }))
                    }
                  />
                  <FormActions
                    saving={saving}
                    onCancel={() => setOrganizationEditing(false)}
                  />
                </Form>
              ) : (
                <>
                  <InfoGrid
                    items={[
                      ["Company code", company.code],
                      ["Industry", company.industry],
                      ["Website", company.website],
                      ["Primary contact", company.primaryContactName],
                      ["Contact email", company.primaryContactEmail],
                      ["Contact phone", company.primaryContactPhone],
                      [
                        "Registered address",
                        [
                          company.registeredAddress,
                          company.city,
                          company.state,
                          company.pinCode,
                          company.country,
                        ]
                          .filter(Boolean)
                          .join(", "),
                      ],
                    ]}
                  />
                  <div
                    className="mt-5 pt-4 flex items-start gap-6 flex-wrap"
                    style={{ borderTop: "1px solid var(--border-light)" }}
                  >
                    <div>
                      <label style={{ ...labelStyle, minWidth: 200 }}>
                        Company status
                        <select
                          aria-label="Company status"
                          value={company.status}
                          disabled={saving}
                          onChange={(event) =>
                            void updateCompanyStatus(event.target.value)
                          }
                          style={fieldStyle}
                        >
                          {companyStatusOptions.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <small className="block text-muted mt-tight">
                        Changes take effect immediately across corporate access.
                      </small>
                    </div>
                    <div>
                      <label style={{ ...labelStyle, maxWidth: 320 }}>
                        <span>
                          Company logo{" "}
                          <span
                            aria-hidden="true"
                            style={{ color: "var(--color-danger, #dc2626)", fontWeight: 700 }}
                          >
                            *
                          </span>
                        </span>
                        <input
                          type="file"
                          accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                          required={!company?.logoUrl}
                          aria-required="true"
                          aria-invalid={Boolean(logoError)}
                          disabled={saving}
                          onChange={(event) => {
                            const selected = event.target.files?.[0];
                            void uploadLogo(selected);
                            event.currentTarget.value = "";
                          }}
                          style={{
                            ...fieldStyle,
                            padding: "0.45rem",
                            borderColor: logoError
                              ? "var(--color-danger, #dc2626)"
                              : undefined,
                          }}
                        />
                      </label>
                      <small className="block text-muted mt-tight">
                        JPG, JPEG, PNG, or WebP up to 2 MB.
                      </small>
                      {logoError && (
                        <small
                          role="alert"
                          className="block mt-tight"
                          style={{
                            color: "var(--color-danger, #dc2626)",
                            fontSize: "0.75rem",
                            fontWeight: 600,
                          }}
                        >
                          {logoError}
                        </small>
                      )}
                    </div>
                  </div>
                  <div
                    className="mt-5 pt-4 flex items-center justify-between gap-4 flex-wrap"
                    style={{ borderTop: "1px solid var(--border-light)" }}
                  >
                    <div>
                      <div className="text-body font-bold text-primary">
                        Delete company permanently
                      </div>
                      <small className="block text-muted mt-tight">
                        Permanently remove this company, its offices, employees, routes, and manager accounts from the database.
                      </small>
                    </div>
                    <Button
                      variant="danger"
                      size="sm"
                      leftIcon={<Trash2 size={14} />}
                      disabled={saving || deleting}
                      onClick={() => setDeleteCompanyOpen(true)}
                    >
                      Delete company
                    </Button>
                  </div>
                </>
              )}
            </SectionCard>
          )}

          {section === "legal" && (
            <SectionCard
              title="Legal & tax"
              description="Registered entity identifiers and the company billing address."
              action={
                !legalEditing && (
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<Pencil size={14} />}
                    onClick={() => setLegalEditing(true)}
                  >
                    Edit
                  </Button>
                )
              }
            >
              {legalEditing ? (
                <Form
                  onSubmit={saveLegal}
                  style={{ display: "grid", gap: "1rem" }}
                >
                  <div style={formGridStyle}>
                    <Field
                      label="Legal entity name"
                      value={legalDraft.legalEntityName}
                      required
                      maxLength={180}
                      onChange={(value) =>
                        setLegalDraft((current) => ({
                          ...current,
                          legalEntityName: value,
                        }))
                      }
                    />
                    <Field
                      label="GSTIN"
                      value={legalDraft.gstin}
                      maxLength={15}
                      pattern="[0-9]{2}[A-Za-z]{5}[0-9]{4}[A-Za-z][A-Za-z0-9]Z[A-Za-z0-9]"
                      placeholder="15-character GSTIN"
                      onChange={(value) =>
                        setLegalDraft((current) => ({
                          ...current,
                          gstin: value.toUpperCase(),
                        }))
                      }
                    />
                    <Field
                      label="CIN"
                      value={legalDraft.cin}
                      maxLength={21}
                      pattern="[LUlu][0-9]{5}[A-Za-z]{2}[0-9]{4}[A-Za-z]{3}[0-9]{6}"
                      placeholder="21-character CIN"
                      onChange={(value) =>
                        setLegalDraft((current) => ({
                          ...current,
                          cin: value.toUpperCase(),
                        }))
                      }
                    />
                  </div>
                  <label
                    className="flex items-center text-secondary text-body"
                    style={{ gap: "0.55rem" }}
                  >
                    <input
                      type="checkbox"
                      checked={legalDraft.billingSameAsRegistered}
                      onChange={(event) =>
                        setLegalDraft((current) => ({
                          ...current,
                          billingSameAsRegistered: event.target.checked,
                        }))
                      }
                    />
                    Billing address is the same as the registered address
                  </label>
                  {!legalDraft.billingSameAsRegistered && (
                    <TextAreaField
                      label="Billing address"
                      value={legalDraft.billingAddress}
                      required
                      rows={3}
                      onChange={(value) =>
                        setLegalDraft((current) => ({
                          ...current,
                          billingAddress: value,
                        }))
                      }
                    />
                  )}
                  <FormActions
                    saving={saving}
                    onCancel={() => setLegalEditing(false)}
                  />
                </Form>
              ) : (
                <>
                  <InfoGrid
                    items={[
                      ["Legal entity name", company.legalEntityName],
                      ["GSTIN", company.gstin],
                      ["CIN", company.cin],
                      [
                        "Billing address",
                        company.billingSameAsRegistered
                          ? "Same as registered address"
                          : company.billingAddress,
                      ],
                    ]}
                  />
                  <div
                    className="mt-4 rounded-md text-secondary flex gap-2 text-compact"
                    style={{
                      padding: "0.8rem 0.9rem",
                      background: "var(--bg-surface-subtle, var(--bg-surface))",
                    }}
                  >
                    <Shield size={15} /> Tax and registration identifiers are
                    stored in the company profile.
                  </div>
                </>
              )}

              <div className="mt-5 pt-4" style={{ borderTop: "1px solid var(--border-light)" }}>
                <EntityDocumentsSection
                  entityType="CORPORATE"
                  entityId={companyId}
                  entityName={company.name}
                  title="Corporate Legal & KYC Documents"
                />
              </div>
            </SectionCard>
          )}

          {section === "offices" && (
            <SectionCard
              title="Offices & sites"
              description="Manage company locations and their operational coordinates."
              action={
                <Button
                  leftIcon={<Plus size={15} />}
                  size="sm"
                  onClick={() => openOffice()}
                >
                  Add office
                </Button>
              }
            >
              <SearchBox
                value={search.offices}
                onChange={(value) => setSearchFor("offices", value)}
                label="Search offices"
              />
              <DataTable
                headers={[
                  "Office",
                  "Location",
                  "Contact",
                  "Employees",
                  "Routes",
                  "Status",
                  "",
                ]}
              >
                {filteredOffices.length === 0 ? (
                  <EmptyRow colSpan={7} text="No matching offices." />
                ) : (
                  filteredOffices.map((office) => (
                    <tr key={office.id}>
                      <TableCell>
                        <strong>{office.name}</strong>
                        <div className="text-muted" style={{ marginTop: 3 }}>
                          {office.code}
                        </div>
                      </TableCell>
                      <TableCell>
                        {[office.city, office.state]
                          .filter(Boolean)
                          .join(", ") || office.addressText}
                      </TableCell>
                      <TableCell>
                        {office.contactName || "—"}
                        <div className="text-muted" style={{ marginTop: 3 }}>
                          {office.contactEmail || office.contactPhone || ""}
                        </div>
                      </TableCell>
                      <TableCell>{office._count?.employees ?? 0}</TableCell>
                      <TableCell>{office._count?.routes ?? 0}</TableCell>
                      <TableCell>
                        <StatusBadge
                          status={office.isActive ? "ACTIVE" : "INACTIVE"}
                          size="sm"
                        />
                      </TableCell>
                      <TableCell>
                        <RowActions
                          onEdit={() => openOffice(office)}
                          onToggle={() =>
                            void toggleActive(
                              "office",
                              office.id,
                              office.isActive,
                            )
                          }
                          active={office.isActive}
                        />
                      </TableCell>
                    </tr>
                  ))
                )}
              </DataTable>
            </SectionCard>
          )}

          {section === "departments" && (
            <SectionCard
              title="Departments"
              description="Organize employees by department and optional office."
              action={
                <Button
                  leftIcon={<Plus size={15} />}
                  size="sm"
                  onClick={() => openDepartment()}
                >
                  Add department
                </Button>
              }
            >
              <SearchBox
                value={search.departments}
                onChange={(value) => setSearchFor("departments", value)}
                label="Search departments"
              />
              <DataTable
                headers={[
                  "Department",
                  "Department head",
                  "Office",
                  "Employees",
                  "Status",
                  "",
                ]}
              >
                {filteredDepartments.length === 0 ? (
                  <EmptyRow colSpan={6} text="No matching departments." />
                ) : (
                  filteredDepartments.map((department) => (
                    <tr key={department.id}>
                      <TableCell>
                        <strong>{department.name}</strong>
                        <div className="text-muted" style={{ marginTop: 3 }}>
                          {department.code}
                        </div>
                      </TableCell>
                      <TableCell>{department.departmentHead || "—"}</TableCell>
                      <TableCell>
                        {department.office?.name || "All offices"}
                      </TableCell>
                      <TableCell>{department._count?.employees ?? 0}</TableCell>
                      <TableCell>
                        <StatusBadge
                          status={department.isActive ? "ACTIVE" : "INACTIVE"}
                          size="sm"
                        />
                      </TableCell>
                      <TableCell>
                        <RowActions
                          onEdit={() => openDepartment(department)}
                          onToggle={() =>
                            void toggleActive(
                              "department",
                              department.id,
                              department.isActive,
                            )
                          }
                          active={department.isActive}
                        />
                      </TableCell>
                    </tr>
                  ))
                )}
              </DataTable>
            </SectionCard>
          )}

          {section === "zones" && (
            <SectionCard
              title="Transport zones"
              description="Define service areas and common pickup/drop locations for an office."
              action={
                <Button
                  leftIcon={<Plus size={15} />}
                  size="sm"
                  onClick={() => openZone()}
                >
                  Add zone
                </Button>
              }
            >
              <SearchBox
                value={search.zones}
                onChange={(value) => setSearchFor("zones", value)}
                label="Search transport zones"
              />
              <DataTable
                headers={[
                  "Zone",
                  "Office",
                  "Service area",
                  "Pickup locations",
                  "Drop locations",
                  "Status",
                  "",
                ]}
              >
                {filteredZones.length === 0 ? (
                  <EmptyRow colSpan={7} text="No matching transport zones." />
                ) : (
                  filteredZones.map((zone) => (
                    <tr key={zone.id}>
                      <TableCell>
                        <strong>{zone.name}</strong>
                        <div className="text-muted" style={{ marginTop: 3 }}>
                          {zone.code}
                        </div>
                      </TableCell>
                      <TableCell>{zone.office?.name || "—"}</TableCell>
                      <TableCell>{zone.serviceArea}</TableCell>
                      <TableCell>{zone.pickupLocations.length}</TableCell>
                      <TableCell>{zone.dropLocations.length}</TableCell>
                      <TableCell>
                        <StatusBadge
                          status={zone.isActive ? "ACTIVE" : "INACTIVE"}
                          size="sm"
                        />
                      </TableCell>
                      <TableCell>
                        <RowActions
                          onEdit={() => openZone(zone)}
                          onToggle={() =>
                            void toggleActive("zone", zone.id, zone.isActive)
                          }
                          active={zone.isActive}
                        />
                      </TableCell>
                    </tr>
                  ))
                )}
              </DataTable>
              <p
                className="text-muted text-compact"
                style={{ margin: "0.85rem 0 0" }}
              >
                Zones store a text description of their service area;
                map-boundary drawing is not currently supported.
              </p>
            </SectionCard>
          )}

          {section === "users" && (
            <SectionCard
              title="Manager"
              description="Manage corporate manager accounts, roles, and access."
              action={
                <Button
                  leftIcon={<Plus size={15} />}
                  size="sm"
                  onClick={() => openUser()}
                >
                  Add user
                </Button>
              }
            >
              <SearchBox
                value={search.users}
                onChange={(value) => setSearchFor("users", value)}
                label="Search users"
              />
              <DataTable
                headers={[
                  "User",
                  "Role",
                  "Office access",
                  "Status",
                  "Created",
                  "",
                ]}
              >
                {filteredUsers.length === 0 ? (
                  <EmptyRow colSpan={6} text="No matching users." />
                ) : (
                  filteredUsers.map((user) => (
                    <tr key={user.id}>
                      <TableCell>
                        <strong>{user.fullName}</strong>
                        <div className="text-muted" style={{ marginTop: 3 }}>
                          {user.email || user.phone || "No contact"}
                        </div>
                      </TableCell>
                      <TableCell>{roleLabel(user.corporateRole)}</TableCell>
                      <TableCell>
                        {user.corporateOfficeIds.length
                          ? user.corporateOfficeIds
                              .map(
                                (id) =>
                                  offices.find((office) => office.id === id)
                                    ?.name || "Unknown office",
                              )
                              .join(", ")
                          : "All offices"}
                      </TableCell>
                      <TableCell>
                        <StatusBadge
                          status={
                            user.status === "ACTIVE" ? "ACTIVE" : "INACTIVE"
                          }
                          size="sm"
                        />
                      </TableCell>
                      <TableCell>
                        {new Date(user.createdAt).toLocaleDateString()}
                      </TableCell>
                      <TableCell>
                        <RowActions
                          onEdit={() => openUser(user)}
                          onToggle={() =>
                            void toggleActive(
                              "user",
                              user.id,
                              user.status === "ACTIVE",
                            )
                          }
                          onDelete={() => setDeleteUserTarget(user)}
                          active={user.status === "ACTIVE"}
                        />
                      </TableCell>
                    </tr>
                  ))
                )}
              </DataTable>
              <p
                className="text-muted text-compact"
                style={{ margin: "0.85rem 0 0" }}
              >
                New accounts use the existing OTP sign-in flow. The company
                profile does not send email invitations.
              </p>
            </SectionCard>
          )}

          {section === "employees" && (
            <SectionCard
              title={`Employees (${employees.length})`}
              description="View corporate employees registered under this company and permanently remove employee records from the database."
            >
              <SearchBox
                value={search.employees}
                onChange={(value) => setSearchFor("employees", value)}
                label="Search employees"
              />
              <DataTable
                headers={[
                  "Employee",
                  "Office",
                  "Department",
                  "Status",
                  "Created",
                  "",
                ]}
              >
                {filteredEmployees.length === 0 ? (
                  <EmptyRow colSpan={6} text="No matching employees." />
                ) : (
                  filteredEmployees.map((emp) => (
                    <tr key={emp.id}>
                      <TableCell>
                        <strong>{emp.fullName}</strong>{" "}
                        <span className="text-muted" style={{ fontSize: "0.75rem" }}>
                          ({emp.employeeCode})
                        </span>
                        <div className="text-muted" style={{ marginTop: 3 }}>
                          {emp.phoneNumber || emp.email || "No contact"}
                          {emp.email && emp.phoneNumber ? ` · ${emp.email}` : ""}
                        </div>
                      </TableCell>
                      <TableCell>
                        {emp.office ? `${emp.office.name} (${emp.office.code})` : "—"}
                      </TableCell>
                      <TableCell>
                        {emp.department || "—"}
                        {emp.costCenter ? ` · ${emp.costCenter}` : ""}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1 flex-wrap">
                          <StatusBadge
                            status={emp.isActive ? "ACTIVE" : "INACTIVE"}
                            size="sm"
                          />
                          {emp.noShowAccessBlocked && (
                            <StatusBadge status="SUSPENDED" label="No-Show Blocked" size="sm" />
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        {new Date(emp.createdAt).toLocaleDateString()}
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-compact">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              void toggleActive("employee", emp.id, emp.isActive)
                            }
                            aria-label={emp.isActive ? "Deactivate" : "Reactivate"}
                            title={emp.isActive ? "Deactivate" : "Reactivate"}
                          >
                            {emp.isActive ? <X size={14} /> : <Check size={14} />}
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => setDeleteEmployeeTarget(emp)}
                            aria-label="Delete employee"
                            title="Permanently delete employee and login account from database"
                          >
                            <Trash2 size={14} style={{ marginRight: 4 }} />
                            Delete
                          </Button>
                        </div>
                      </TableCell>
                    </tr>
                  ))
                )}
              </DataTable>
            </SectionCard>
          )}

          {section === "ets_intelligence" && (
            <CorporateEtsIntelligenceSection tenantId={company.id} />
          )}
        </div>
      </div>

      <Drawer
        isOpen={drawer !== null}
        onClose={closeDrawer}
        title={drawerTitle(drawer, Boolean(editingId))}
        subtitle={
          drawer === "user" && !editingId
            ? "Create a corporate user account and set its role and office scope."
            : undefined
        }
        width="640px"
      >
        {drawerError && (
          <div
            role="alert"
            className="flex items-start mb-4 rounded-md text-base gap-medium text-danger bg-danger-subtle"
            style={{
              padding: "0.75rem 0.9rem",
              border: "1px solid var(--color-danger-border)",
            }}
          >
            <X size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{drawerError}</span>
          </div>
        )}
        {drawer === "office" && (
          <Form onSubmit={saveOffice} style={{ display: "grid", gap: "1rem" }}>
            <div style={formGridStyle}>
              <Field
                label="Office name"
                value={officeDraft.name}
                required
                maxLength={120}
                onChange={(value) =>
                  setOfficeDraft((current) => ({ ...current, name: value }))
                }
              />
              <Field
                label="Office code"
                value={officeDraft.code}
                required
                maxLength={32}
                pattern="[A-Za-z0-9_-]+"
                onChange={(value) =>
                  setOfficeDraft((current) => ({ ...current, code: value }))
                }
              />
              <Field
                label="City"
                value={officeDraft.city}
                required
                maxLength={100}
                onChange={(value) =>
                  setOfficeDraft((current) => ({ ...current, city: value }))
                }
              />
              <Field
                label="State / province"
                value={officeDraft.state}
                required
                maxLength={100}
                onChange={(value) =>
                  setOfficeDraft((current) => ({ ...current, state: value }))
                }
              />
              <Field
                label="Postal code"
                value={officeDraft.pinCode}
                required
                maxLength={20}
                onChange={(value) =>
                  setOfficeDraft((current) => ({ ...current, pinCode: value }))
                }
              />
              <Field
                label="Country"
                value={officeDraft.country}
                required
                maxLength={100}
                onChange={(value) =>
                  setOfficeDraft((current) => ({ ...current, country: value }))
                }
              />
              <Field
                label="Contact name"
                value={officeDraft.contactName}
                required
                maxLength={120}
                onChange={(value) =>
                  setOfficeDraft((current) => ({
                    ...current,
                    contactName: value,
                  }))
                }
              />
              <Field
                label="Contact email"
                value={officeDraft.contactEmail}
                required
                type="email"
                maxLength={254}
                onChange={(value) =>
                  setOfficeDraft((current) => ({
                    ...current,
                    contactEmail: value,
                  }))
                }
              />
              <Field
                label="Contact phone"
                value={officeDraft.contactPhone}
                required
                type="tel"
                pattern={INDIAN_PHONE_PATTERN}
                title={INDIAN_PHONE_TITLE}
                placeholder="+91 98765 43210"
                maxLength={24}
                onChange={(value) =>
                  setOfficeDraft((current) => ({
                    ...current,
                    contactPhone: value,
                  }))
                }
              />
              <Field
                label="Latitude"
                value={
                  Number.isFinite(officeDraft.latitude)
                    ? String(officeDraft.latitude)
                    : ""
                }
                required
                type="number"
                step="any"
                onChange={(value) =>
                  setOfficeDraft((current) => ({
                    ...current,
                    latitude: value ? Number(value) : Number.NaN,
                  }))
                }
              />
              <Field
                label="Longitude"
                value={
                  Number.isFinite(officeDraft.longitude)
                    ? String(officeDraft.longitude)
                    : ""
                }
                required
                type="number"
                step="any"
                onChange={(value) =>
                  setOfficeDraft((current) => ({
                    ...current,
                    longitude: value ? Number(value) : Number.NaN,
                  }))
                }
              />
            </div>
            <TextAreaField
              label="Office address"
              value={officeDraft.addressText}
              required
              rows={3}
              onChange={(value) =>
                setOfficeDraft((current) => ({
                  ...current,
                  addressText: value,
                }))
              }
            />
            {editingId && (
              <ActiveCheckbox
                checked={officeDraft.isActive !== false}
                onChange={(checked) =>
                  setOfficeDraft((current) => ({
                    ...current,
                    isActive: checked,
                  }))
                }
              />
            )}
            <FormActions
              saving={saving}
              onCancel={closeDrawer}
              submitLabel={editingId ? "Save office" : "Add office"}
            />
          </Form>
        )}

        {drawer === "department" && (
          <Form
            onSubmit={saveDepartment}
            style={{ display: "grid", gap: "1rem" }}
          >
            <div style={formGridStyle}>
              <Field
                label="Department name"
                value={departmentDraft.name}
                required
                maxLength={120}
                onChange={(value) =>
                  setDepartmentDraft((current) => ({ ...current, name: value }))
                }
              />
              <Field
                label="Department code"
                value={departmentDraft.code}
                required
                maxLength={32}
                pattern="[A-Za-z0-9_-]+"
                onChange={(value) =>
                  setDepartmentDraft((current) => ({ ...current, code: value }))
                }
              />
              <Field
                label="Department head"
                value={departmentDraft.departmentHead || ""}
                maxLength={120}
                onChange={(value) =>
                  setDepartmentDraft((current) => ({
                    ...current,
                    departmentHead: value,
                  }))
                }
              />
            </div>
            <label style={labelStyle}>
              Office
              <select
                value={departmentDraft.officeId || ""}
                onChange={(event) =>
                  setDepartmentDraft((current) => ({
                    ...current,
                    officeId: event.target.value,
                  }))
                }
                style={fieldStyle}
              >
                <option value="">All offices</option>
                {departmentOfficeOptions.map((office) => (
                  <option key={office.id} value={office.id}>
                    {office.name} ({office.code})
                    {office.isActive ? "" : " (Inactive)"}
                  </option>
                ))}
              </select>
            </label>
            <TextAreaField
              label="Description"
              value={departmentDraft.description || ""}
              rows={3}
              onChange={(value) =>
                setDepartmentDraft((current) => ({
                  ...current,
                  description: value,
                }))
              }
            />
            {editingId && (
              <ActiveCheckbox
                checked={departmentDraft.isActive !== false}
                onChange={(checked) =>
                  setDepartmentDraft((current) => ({
                    ...current,
                    isActive: checked,
                  }))
                }
              />
            )}
            <FormActions
              saving={saving}
              onCancel={closeDrawer}
              submitLabel={editingId ? "Save department" : "Add department"}
            />
          </Form>
        )}

        {drawer === "zone" && (
          <Form onSubmit={saveZone} style={{ display: "grid", gap: "1rem" }}>
            <div style={formGridStyle}>
              <Field
                label="Zone name"
                value={zoneDraft.name}
                required
                maxLength={120}
                onChange={(value) =>
                  setZoneDraft((current) => ({ ...current, name: value }))
                }
              />
              <Field
                label="Zone code"
                value={zoneDraft.code}
                required
                maxLength={32}
                pattern="[A-Za-z0-9_-]+"
                onChange={(value) =>
                  setZoneDraft((current) => ({ ...current, code: value }))
                }
              />
            </div>
            <label style={labelStyle}>
              Office
              <select
                required
                value={zoneDraft.officeId}
                onChange={(event) =>
                  setZoneDraft((current) => ({
                    ...current,
                    officeId: event.target.value,
                  }))
                }
                style={fieldStyle}
              >
                <option value="">Select an office</option>
                {zoneOfficeOptions.map((office) => (
                  <option key={office.id} value={office.id}>
                    {office.name} ({office.code})
                    {office.isActive ? "" : " (Inactive)"}
                  </option>
                ))}
              </select>
            </label>
            <TextAreaField
              label="Service area"
              value={zoneDraft.serviceArea}
              required
              rows={3}
              placeholder="Describe the service boundary or covered locations"
              onChange={(value) =>
                setZoneDraft((current) => ({ ...current, serviceArea: value }))
              }
            />
            <TextAreaField
              label="Pickup locations (one per line)"
              value={zoneDraft.pickupLocations.join("\n")}
              rows={3}
              onChange={(value) =>
                setZoneDraft((current) => ({
                  ...current,
                  pickupLocations: value.split(/\r?\n/),
                }))
              }
            />
            <TextAreaField
              label="Drop locations (one per line)"
              value={zoneDraft.dropLocations.join("\n")}
              rows={3}
              onChange={(value) =>
                setZoneDraft((current) => ({
                  ...current,
                  dropLocations: value.split(/\r?\n/),
                }))
              }
            />
            <TextAreaField
              label="Description"
              value={zoneDraft.description || ""}
              rows={2}
              onChange={(value) =>
                setZoneDraft((current) => ({ ...current, description: value }))
              }
            />
            {editingId && (
              <ActiveCheckbox
                checked={zoneDraft.isActive !== false}
                onChange={(checked) =>
                  setZoneDraft((current) => ({ ...current, isActive: checked }))
                }
              />
            )}
            <FormActions
              saving={saving}
              onCancel={closeDrawer}
              submitLabel={editingId ? "Save zone" : "Add zone"}
            />
          </Form>
        )}

        {drawer === "user" && (
          <Form onSubmit={saveUser} style={{ display: "grid", gap: "1rem" }}>
            <div style={formGridStyle}>
              <Field
                label="Full name"
                value={userDraft.fullName}
                required
                maxLength={120}
                onChange={(value) =>
                  setUserDraft((current) => ({ ...current, fullName: value }))
                }
              />
              <Field
                label="Email"
                value={userDraft.email || ""}
                type="email"
                maxLength={254}
                required={!userDraft.phone}
                onChange={(value) =>
                  setUserDraft((current) => ({ ...current, email: value }))
                }
              />
              <Field
                label="Phone"
                value={userDraft.phone || ""}
                type="tel"
                pattern={INDIAN_PHONE_PATTERN}
                title={INDIAN_PHONE_TITLE}
                placeholder="+91 98765 43210"
                maxLength={24}
                required={!userDraft.email}
                onChange={(value) =>
                  setUserDraft((current) => ({ ...current, phone: value }))
                }
              />
              {!editingId && (
                <Field
                  label="Initial portal password (optional)"
                  value={userDraft.password || ""}
                  type="password"
                  placeholder="Minimum 8 characters (optional)"
                  maxLength={128}
                  onChange={(value) =>
                    setUserDraft((current) => ({ ...current, password: value }))
                  }
                />
              )}
            </div>
            <label style={labelStyle}>
              Corporate role
              <select
                value={userDraft.corporateRole}
                onChange={(event) =>
                  setUserDraft((current) => ({
                    ...current,
                    corporateRole: event.target.value,
                  }))
                }
                style={fieldStyle}
              >
                {roleOptions.map((role) => (
                  <option key={role.value} value={role.value}>
                    {role.label}
                  </option>
                ))}
              </select>
            </label>
            <fieldset
              className="rounded-md"
              style={{
                border: "1px solid var(--border-light)",
                padding: "0.8rem 1rem",
              }}
            >
              <legend
                className="text-secondary text-base font-semibold"
                style={{ padding: "0 0.35rem" }}
              >
                Office access
              </legend>
              <p
                className="text-muted text-sm"
                style={{ margin: "0 0 0.7rem" }}
              >
                Leave all offices unchecked to allow access to every office in
                this company.
              </p>
              {userOfficeOptions.length === 0 ? (
                <span className="text-muted text-body-sm">
                  Add an active office to configure office-specific access.
                </span>
              ) : (
                <div className="grid" style={{ gap: "0.55rem" }}>
                  {userOfficeOptions.map((office) => (
                    <label
                      key={office.id}
                      className="flex items-center text-primary text-body-md"
                      style={{ gap: "0.55rem" }}
                    >
                      <input
                        type="checkbox"
                        checked={(userDraft.officeIds || []).includes(
                          office.id,
                        )}
                        onChange={(event) =>
                          changeOfficeIds(office.id, event.target.checked)
                        }
                      />
                      {office.name}{" "}
                      <span className="text-muted">
                        ({office.code}
                        {office.isActive ? "" : ", inactive"})
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
            {editingId && (
              <p className="m-0 text-muted text-sm">
                Manage account activation from the user list.
              </p>
            )}
            <FormActions
              saving={saving}
              onCancel={closeDrawer}
              submitLabel={editingId ? "Save user" : "Create user"}
            />
          </Form>
        )}
      </Drawer>

      <ConfirmDialog
        isOpen={deleteCompanyOpen}
        onClose={() => {
          if (!deleting) setDeleteCompanyOpen(false);
        }}
        onConfirm={confirmDeleteCompany}
        variant="danger"
        title={`Permanently delete "${company.name}"?`}
        subtitle="Irreversible database removal"
        description={`Are you sure you want to permanently delete "${company.name}" (${company.code}) from the database? All associated offices, employees, rosters, routes, drafts, and corporate manager accounts will be permanently removed.`}
        confirmLabel="Permanently Delete"
        isLoading={deleting}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteUserTarget)}
        onClose={() => {
          if (!deleting) setDeleteUserTarget(null);
        }}
        onConfirm={confirmDeleteCompanyUser}
        variant="danger"
        title={`Permanently delete "${deleteUserTarget?.fullName}"?`}
        subtitle="Irreversible database removal"
        description={`Are you sure you want to permanently delete manager account "${deleteUserTarget?.fullName}" (${deleteUserTarget?.email || deleteUserTarget?.phone || ""}) from the database?`}
        confirmLabel="Permanently Delete"
        isLoading={deleting}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteEmployeeTarget)}
        onClose={() => {
          if (!deleting) setDeleteEmployeeTarget(null);
        }}
        onConfirm={confirmDeleteEmployee}
        variant="danger"
        title={`Permanently delete employee "${deleteEmployeeTarget?.fullName}"?`}
        subtitle="Irreversible database removal"
        description={`Are you sure you want to permanently delete employee "${deleteEmployeeTarget?.fullName}" (${deleteEmployeeTarget?.employeeCode || ""}${deleteEmployeeTarget?.phoneNumber ? ` · ${deleteEmployeeTarget.phoneNumber}` : ""}) from the database? All saved locations, transport requests, route stops, support tickets, and linked employee login credentials will be permanently removed.`}
        confirmLabel="Permanently Delete"
        isLoading={deleting}
      />
    </>
  );
}

function NoticeBanner({ notice }: { notice: NonNullable<Notice> }) {
  const isError = notice.kind === "error";
  return (
    <div
      role={isError ? "alert" : "status"}
      className="flex items-start mb-4 rounded-md text-base gap-medium"
      style={{
        padding: "0.75rem 0.9rem",
        color: isError
          ? "var(--color-danger)"
          : "var(--color-success, var(--text-brand))",
        background: isError
          ? "var(--color-danger-bg)"
          : "var(--brand-primary-subtle)",
      }}
    >
      {isError ? <X size={16} /> : <Check size={16} />}
      <span>{notice.text}</span>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div style={{ minWidth: 65 }}>
      <strong className="block text-primary text-lg">{value}</strong>
      <span className="text-muted text-label">{label}</span>
    </div>
  );
}

function InfoGrid({ items }: { items: [string, string | null | undefined][] }) {
  return (
    <div style={formGridStyle}>
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <div className="text-muted text-label mb-tight">{label}</div>
          <div
            className="text-primary text-body-lg"
            style={{ overflowWrap: "anywhere" }}
          >
            {value || "—"}
          </div>
        </div>
      ))}
    </div>
  );
}

function FormActions({
  saving,
  onCancel,
  submitLabel = "Save changes",
}: {
  saving: boolean;
  onCancel: () => void;
  submitLabel?: string;
}) {
  return (
    <div
      className="flex justify-end gap-medium"
      style={{ marginTop: "0.3rem" }}
    >
      <Button
        type="button"
        variant="outline"
        onClick={onCancel}
        disabled={saving}
      >
        Cancel
      </Button>
      <Button type="submit" isLoading={saving}>
        {submitLabel}
      </Button>
    </div>
  );
}

function RowActions({
  onEdit,
  onToggle,
  onDelete,
  active,
}: {
  onEdit: () => void;
  onToggle: () => void;
  onDelete?: () => void;
  active: boolean;
}) {
  return (
    <div className="flex justify-end gap-compact">
      <Button
        size="sm"
        variant="outline"
        onClick={onEdit}
        aria-label="Edit"
        title="Edit"
      >
        <Pencil size={14} />
      </Button>
      <Button
        size="sm"
        variant="outline"
        onClick={onToggle}
        aria-label={active ? "Deactivate" : "Reactivate"}
        title={active ? "Deactivate" : "Reactivate"}
      >
        {active ? <X size={14} /> : <Check size={14} />}
      </Button>
      {onDelete && (
        <Button
          size="sm"
          variant="danger"
          onClick={onDelete}
          aria-label="Delete"
          title="Permanently delete user from database"
        >
          <Trash2 size={14} />
        </Button>
      )}
    </div>
  );
}

function ActiveCheckbox({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      className="flex items-center text-secondary text-body-md"
      style={{ gap: "0.55rem" }}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      Active
    </label>
  );
}

function roleLabel(role: string) {
  return (
    roleOptions.find((option) => option.value === role)?.label ||
    role.replaceAll("_", " ")
  );
}

function drawerTitle(
  drawer: "office" | "department" | "zone" | "user" | null,
  editing: boolean,
) {
  const label =
    drawer === "office"
      ? "office"
      : drawer === "department"
        ? "department"
        : drawer === "zone"
          ? "transport zone"
          : drawer === "user"
            ? "corporate user"
            : "";
  return `${editing ? "Edit" : "Add"} ${label}`;
}
