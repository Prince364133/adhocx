'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Check,
  ChevronDown,
  Clock,
  Download,
  Loader2,
  Mail,
  Pause,
  Pencil,
  Plus,
  Search,
  Settings2,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import styles from './EmployeeDirectory.module.css';
import { analyticsApi, employeeApi, schedulingApi, usersApi } from '../../lib/api/corporate';
import type {
  AttendanceRow,
  CorporateUser,
  Employee,
  Office,
  ShiftTemplate,
} from '../../lib/api/types';
import type { TripsAnalyticsReport } from '../../lib/api/corporate';
import { useSession } from '../../lib/auth/SessionContext';
import { addDays, todayIst } from '../../lib/format';
import {
  computeLast7DaysTrips,
  computeShiftCoverage,
  computeWorkforceSummary,
  extractEmployeeArea,
  groupEmployeesByArea,
  type EmployeeDirectoryRecord,
} from './employeeMetrics';
import { StatCard, type StatCardConfig } from './components/StatCard';
import { ShiftTripsCard } from './components/ShiftTripsCard';
import { AreaCard } from './components/AreaCard';
import { AreaModal } from './components/AreaModal';
import { EmployeeTable, type EmployeeQuickChip } from './components/EmployeeTable';
import { EmployeeDrawer } from './components/EmployeeDrawer';

const PAGE_SIZE = 10;
const FULL_SCAN_PAGE_SIZE = 100;
const MAX_FULL_SCAN_PAGES = 30;
type CardVisibilityId = 'total' | 'active' | 'inactive' | 'repeat_no_shows';

type DrawerMode = 'view' | 'add' | 'edit' | null;
type EmploymentStatus = 'Active' | 'Inactive';
type EmployeeRecord = EmployeeDirectoryRecord;

interface EmployeeFormValues {
  employeeId: string;
  fullName: string;
  email: string;
  phone: string;
  gender: Employee['gender'];
  costCenter: string;
  officeId: string;
  managerUserId: string;
  homeAddress: string;
  houseFlatNumber: string;
  buildingAndStreet: string;
  areaOrLocality: string;
  city: string;
  state: string;
  pinCode: string;
  status: EmploymentStatus;
}

type AddressField =
  | 'houseFlatNumber'
  | 'buildingAndStreet'
  | 'areaOrLocality'
  | 'city'
  | 'state'
  | 'pinCode';

const ADDRESS_FIELDS: { key: AddressField; label: string }[] = [
  { key: 'houseFlatNumber', label: 'House/Flat number' },
  { key: 'buildingAndStreet', label: 'Building and street' },
  { key: 'areaOrLocality', label: 'Area or locality' },
  { key: 'city', label: 'City' },
  { key: 'state', label: 'State' },
  { key: 'pinCode', label: 'PIN code' },
];

const INITIAL_FORM: EmployeeFormValues = {
  employeeId: '',
  fullName: '',
  email: '',
  phone: '',
  gender: 'OTHER',
  costCenter: '',
  officeId: '',
  managerUserId: '',
  homeAddress: '',
  houseFlatNumber: '',
  buildingAndStreet: '',
  areaOrLocality: '',
  city: '',
  state: '',
  pinCode: '',
  status: 'Active',
};

function addressFields(address: string): Pick<EmployeeFormValues, AddressField> {
  const parts = address
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

  const pinCodeMatch = parts[parts.length - 1]?.match(/^\d{6}$/);
  const pinCode = pinCodeMatch ? pinCodeMatch[0] : '';

  const state =
    parts.length >= 2 && !pinCodeMatch
      ? parts[parts.length - 1]
      : parts.length >= 3
        ? parts[parts.length - 2]
        : '';

  const city =
    parts.length >= 2 && !pinCodeMatch
      ? parts[parts.length - 2]
      : parts.length >= 3
        ? parts[parts.length - 3]
        : '';

  const remainingParts = pinCodeMatch
    ? parts.slice(0, -1)
    : parts.length >= 3
      ? parts.slice(0, -2)
      : parts;

  if (remainingParts.length >= 3) {
    return {
      houseFlatNumber: remainingParts[0],
      buildingAndStreet: remainingParts[1],
      areaOrLocality: remainingParts[2],
      city,
      state,
      pinCode,
    };
  }
  if (remainingParts.length === 2) {
    return {
      houseFlatNumber: remainingParts[0],
      buildingAndStreet: remainingParts[1],
      areaOrLocality: '',
      city,
      state,
      pinCode,
    };
  }
  if (remainingParts.length === 1) {
    return {
      houseFlatNumber: '',
      buildingAndStreet: remainingParts[0],
      areaOrLocality: '',
      city,
      state,
      pinCode,
    };
  }

  return {
    houseFlatNumber: '',
    buildingAndStreet: address,
    areaOrLocality: '',
    city,
    state,
    pinCode,
  };
}

function formatAddress(values: EmployeeFormValues): string {
  return ADDRESS_FIELDS.map(({ key }) => values[key].trim())
    .filter(Boolean)
    .join(', ');
}

function mapEmployee(employee: Employee): EmployeeRecord {
  const homeAddress =
    employee.locations?.find((location) => location.isDefault)?.addressText ??
    employee.locations?.[0]?.addressText ??
    '';
  const addressParts = addressFields(homeAddress);
  const officeName = employee.office?.name ?? '';
  return {
    id: employee.id,
    employeeId: employee.employeeCode,
    fullName: employee.fullName,
    email: employee.email,
    phone: employee.phoneNumber,
    gender: employee.gender,
    costCenter: employee.costCenter ?? '',
    officeId: employee.officeId,
    office: officeName,
    managerUserId: employee.managerUserId ?? null,
    portalRole: employee.user?.role ?? null,
    corporateRole: employee.user?.corporateRole ?? null,
    corporateOfficeIds: employee.user?.corporateOfficeIds ?? [],
    homeAddress,
    ...addressParts,
    area: extractEmployeeArea({
      areaOrLocality: addressParts.areaOrLocality,
      homeAddress,
      office: officeName,
    }),
    status: employee.isActive ? 'Active' : 'Inactive',
  };
}

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function ManagerSelect({
  managers,
  loading,
  error,
  value,
  fullWidth = false,
  onChange,
  onRetry,
}: {
  managers: CorporateUser[];
  loading: boolean;
  error: string | null;
  value: string;
  fullWidth?: boolean;
  onChange: (managerUserId: string) => void;
  onRetry: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selectedManager = managers.find((manager) => manager.id === value);
  const filteredManagers = managers.filter((manager) => {
    const searchText = `${manager.fullName ?? ''} ${manager.email ?? ''}`.toLowerCase();
    return searchText.includes(query.trim().toLowerCase());
  });

  const selectManager = (manager: CorporateUser) => {
    onChange(manager.id);
    setQuery('');
    setOpen(false);
  };

  return (
    <div className={`${styles.field} ${fullWidth ? styles.fieldFull : ''}`}>
      <span>Assign Manager</span>
      <div className={styles.managerPicker}>
        <button
          type="button"
          className={styles.managerTrigger}
          aria-label="Select Manager"
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen((isOpen) => !isOpen)}
        >
          <span>{selectedManager?.fullName || 'Select Manager'}</span>
          <ChevronDown size={15} aria-hidden="true" />
        </button>
        {open && (
          <div className={styles.managerPopover}>
            <label className={styles.managerSearch}>
              <Search size={14} aria-hidden="true" />
              <input
                autoFocus
                type="search"
                aria-label="Search managers by name or email"
                placeholder="Search name or email…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setOpen(false);
                }}
              />
            </label>
            {loading ? (
              <p className={styles.managerMessage} role="status">
                Loading managers…
              </p>
            ) : error ? (
              <div className={styles.managerError} role="alert">
                <span>Unable to load managers.</span>
                <button type="button" onClick={onRetry}>
                  Try again
                </button>
              </div>
            ) : (
              <>
                {managers.length === 0 ? (
                  <p className={styles.managerMessage}>
                    No active managers are available for this company.
                  </p>
                ) : filteredManagers.length === 0 ? (
                  <p className={styles.managerMessage}>No managers match your search.</p>
                ) : null}
                {(managers.length === 0 || filteredManagers.length > 0) && (
                  <div className={styles.managerOptions} role="listbox" aria-label="Available managers">
                    {(!query.trim() || managers.length === 0) && (
                      <button
                        type="button"
                        role="option"
                        aria-selected={!value}
                        className={styles.managerOption}
                        onClick={() => {
                          onChange('');
                          setOpen(false);
                        }}
                      >
                        <strong>Unassigned</strong>
                        <span>No manager assigned</span>
                      </button>
                    )}
                    {filteredManagers.map((manager) => (
                      <button
                        key={manager.id}
                        type="button"
                        role="option"
                        aria-selected={manager.id === value}
                        className={styles.managerOption}
                        onClick={() => selectManager(manager)}
                      >
                        <strong>{manager.fullName || manager.email || 'Manager'}</strong>
                        <span>{manager.email || 'Email unavailable'}</span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function AddressFields({
  values,
  update,
  required,
}: {
  values: EmployeeFormValues;
  update: (field: AddressField, value: string) => void;
  required: boolean;
}) {
  return ADDRESS_FIELDS.map(({ key, label }) => (
    <label key={key} className={styles.field}>
      <span>
        {label} {required && <b>*</b>}
      </span>
      <input
        required={required}
        inputMode={key === 'pinCode' ? 'numeric' : undefined}
        maxLength={key === 'pinCode' ? 6 : undefined}
        pattern={key === 'pinCode' ? '[0-9]{6}' : undefined}
        title={key === 'pinCode' ? 'Enter a 6-digit PIN code.' : undefined}
        value={values[key]}
        onChange={(event) => update(key, event.target.value)}
      />
    </label>
  ));
}

const PORTAL_ROLE_OPTIONS: Array<{ value: string; label: string; hint: string }> = [
  { value: 'TRANSPORT', label: 'Transport manager', hint: 'Routes, bookings, zones and employees' },
  { value: 'HR', label: 'HR manager', hint: 'Employees, departments and org structure' },
  { value: 'FINANCE', label: 'Finance manager', hint: 'Invoices, cost centers and billing' },
  { value: 'SAFETY', label: 'Safety manager', hint: 'Safety contacts and read-only oversight' },
  { value: 'READ_ONLY', label: 'Read-only manager', hint: 'View access across the portal' },
];

function portalRoleLabel(role?: string | null): string {
  return PORTAL_ROLE_OPTIONS.find((option) => option.value === role)?.label ?? role ?? 'Manager';
}

function ManagerAccessDialog({
  employee,
  saving,
  onClose,
  onSave,
}: {
  employee: EmployeeRecord;
  saving: boolean;
  onClose: () => void;
  onSave: (corporateRole: string | null, officeIds: string[]) => void;
}) {
  const isManager = employee.portalRole === 'CORPORATE_MANAGER';
  const [role, setRole] = useState(
    isManager ? (employee.corporateRole ?? 'TRANSPORT') : 'TRANSPORT',
  );

  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [onClose]);

  return (
    <div
      className={styles.overlay}
      onMouseDown={(event) => event.target === event.currentTarget && !saving && onClose()}
    >
      <section
        className={`${styles.confirmDialog} ${styles.managerAccessDialog}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="manager-access-title"
      >
        <h2 id="manager-access-title">
          {isManager ? 'Manager access' : 'Assign as manager'}
        </h2>
        <p>
          {isManager
            ? `${employee.fullName} already has manager access. Update the permission role or remove manager access.`
            : `Are you sure you want to assign ${employee.fullName} as a manager? Their employee record and login credentials will remain unchanged.`}
        </p>

        {isManager && (
          <div className={styles.managerAccessForm}>
            <label className={styles.field}>
              <span>Access role</span>
              <select value={role} onChange={(event) => setRole(event.target.value)}>
                {PORTAL_ROLE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <p className={styles.fieldHelp} style={{ marginTop: -8 }}>
              {PORTAL_ROLE_OPTIONS.find((option) => option.value === role)?.hint}
            </p>
          </div>
        )}

        <div className={styles.confirmActions}>
          {isManager && (
            <button
              type="button"
              className={styles.dangerButton}
              disabled={saving}
              onClick={() => onSave(null, [])}
              style={{ marginRight: 'auto' }}
            >
              {saving ? 'Working…' : 'Remove manager access'}
            </button>
          )}
          <button
            type="button"
            className={styles.secondaryButton}
            disabled={saving}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className={styles.primaryButton}
            disabled={saving}
            onClick={() => onSave(role, [])}
          >
            {saving
              ? 'Saving…'
              : isManager
                ? 'Update access'
                : 'Confirm assignment'}
          </button>
        </div>
      </section>
    </div>
  );
}

function EmployeeEditor({
  employee,
  offices,
  managers,
  managerLoading,
  managerLoadError,
  canAssignManager,
  managerAccess,
  employeePortalFields,
  onClose,
  onSave,
  onResetPassword,
  onRetryManagers,
}: {
  employee: EmployeeRecord | null;
  offices: Office[];
  managers: CorporateUser[];
  managerLoading: boolean;
  managerLoadError: string | null;
  canAssignManager: boolean;
  managerAccess: boolean;
  employeePortalFields: boolean;
  onClose: () => void;
  onSave: (values: EmployeeFormValues, temporaryPassword?: string) => Promise<boolean>;
  onResetPassword: (employee: EmployeeRecord) => Promise<boolean>;
  onRetryManagers: () => void;
}) {
  const [values, setValues] = useState<EmployeeFormValues>(() =>
    employee
      ? {
          employeeId: employee.employeeId,
          fullName: employee.fullName,
          email: employee.email,
          phone: employee.phone,
          gender: employee.gender,
          costCenter: employee.costCenter,
          officeId: employee.officeId,
          managerUserId: employee.managerUserId ?? '',
          homeAddress: employee.homeAddress,
          ...addressFields(employee.homeAddress),
          status: employee.status,
        }
      : { ...INITIAL_FORM, officeId: offices[0]?.id ?? '' },
  );
  const [saving, setSaving] = useState(false);
  const [addressEdited, setAddressEdited] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);

  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [onClose]);

  const update = <K extends keyof EmployeeFormValues>(field: K, value: EmployeeFormValues[K]) => {
    setValues((current) => ({ ...current, [field]: value }));
  };
  const updateAddress = (field: AddressField, value: string) => {
    setAddressEdited(true);
    update(field, value);
  };

  const resetPassword = async () => {
    if (!employee) return;
    setResettingPassword(true);
    try {
      await onResetPassword(employee);
    } finally {
      setResettingPassword(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!event.currentTarget.reportValidity()) return;
    setSaving(true);
    try {
      const homeAddress = addressEdited ? formatAddress(values) : values.homeAddress;
      if (await onSave({ ...values, homeAddress })) onClose();
    } finally {
      setSaving(false);
    }
  };

  const passwordSetup = !employee ? (
    <fieldset className={`${styles.fieldset} ${styles.passwordSetup}`}>
      <legend>Password Setup</legend>
      <p className={`${styles.fieldFull} ${styles.passwordHint}`}>
        A temporary password is automatically provisioned and emailed. Employees must change their
        password on first login.
      </p>
    </fieldset>
  ) : null;

  return (
    <div
      className={styles.overlay}
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        className={styles.drawer}
        role="dialog"
        aria-modal="true"
        aria-labelledby="employee-form-title"
      >
        <header className={styles.drawerHeader}>
          <div>
            <h2 id="employee-form-title">{employee ? 'Edit employee' : 'Add employee'}</h2>
            <p>
              {employee
                ? 'Changes are saved to the tenant employee record.'
                : 'Create an employee record. Employees must change their password on first login.'}
            </p>
          </div>
          <button
            type="button"
            className={styles.iconButton}
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </header>
        <form className={styles.editorForm} onSubmit={submit}>
          <div className={styles.drawerBody}>
            {(managerAccess || employeePortalFields) && !employee ? (
              <>
                <fieldset className={styles.fieldset}>
                  <legend>Employee information</legend>
                  <label className={styles.field}>
                    <span>
                      Employee Name <b>*</b>
                    </span>
                    <input
                      required
                      value={values.fullName}
                      onChange={(event) => update('fullName', event.target.value)}
                    />
                  </label>
                  <label className={styles.field}>
                    <span>
                      Employee ID <b>*</b>
                    </span>
                    <input
                      required
                      value={values.employeeId}
                      onChange={(event) => update('employeeId', event.target.value)}
                    />
                  </label>
                  <label className={styles.field}>
                    <span>
                      Phone Number <b>*</b>
                    </span>
                    <input
                      required
                      type="tel"
                      value={values.phone}
                      onChange={(event) => update('phone', event.target.value)}
                    />
                  </label>
                  <label className={styles.field}>
                    <span>
                      Email ID <b>*</b>
                    </span>
                    <input
                      required
                      type="email"
                      value={values.email}
                      onChange={(event) => update('email', event.target.value)}
                    />
                  </label>
                  <label className={styles.field}>
                    <span>
                      Gender <b>*</b>
                    </span>
                    <select
                      required
                      value={values.gender}
                      onChange={(event) =>
                        update('gender', event.target.value as Employee['gender'])
                      }
                    >
                      <option value="MALE">Male</option>
                      <option value="FEMALE">Female</option>
                      <option value="OTHER">Other</option>
                    </select>
                  </label>
                  <AddressFields values={values} update={updateAddress} required={!employee} />
                  {canAssignManager && (
                    <ManagerSelect
                      managers={managers}
                      loading={managerLoading}
                      error={managerLoadError}
                      value={values.managerUserId}
                      fullWidth
                      onChange={(managerUserId) => update('managerUserId', managerUserId)}
                      onRetry={onRetryManagers}
                    />
                  )}
                </fieldset>
                {passwordSetup}
              </>
            ) : (
              <>
                <fieldset className={styles.fieldset}>
                  <legend>Employee information</legend>
                  <label className={styles.field}>
                    <span>
                      Full name <b>*</b>
                    </span>
                    <input
                      required
                      value={values.fullName}
                      onChange={(event) => update('fullName', event.target.value)}
                    />
                  </label>
                  <label className={styles.field}>
                    <span>
                      Employee ID <b>*</b>
                    </span>
                    <input
                      required
                      readOnly={Boolean(employee)}
                      value={values.employeeId}
                      onChange={(event) => update('employeeId', event.target.value)}
                    />
                  </label>
                  <label className={styles.field}>
                    <span>
                      Email <b>*</b>
                    </span>
                    <input
                      required
                      type="email"
                      value={values.email}
                      onChange={(event) => update('email', event.target.value)}
                    />
                  </label>
                  <label className={styles.field}>
                    <span>
                      Phone number <b>*</b>
                    </span>
                    <input
                      required
                      type="tel"
                      value={values.phone}
                      onChange={(event) => update('phone', event.target.value)}
                    />
                  </label>
                  <label className={styles.field}>
                    <span>
                      Gender <b>*</b>
                    </span>
                    <select
                      required
                      value={values.gender}
                      onChange={(event) =>
                        update('gender', event.target.value as Employee['gender'])
                      }
                    >
                      <option value="MALE">Male</option>
                      <option value="FEMALE">Female</option>
                      <option value="OTHER">Other</option>
                    </select>
                  </label>
                </fieldset>
                <fieldset className={styles.fieldset}>
                  <legend>Work information</legend>
                  <label className={styles.field}>
                    <span>Cost center</span>
                    <input
                      value={values.costCenter}
                      onChange={(event) => update('costCenter', event.target.value)}
                    />
                  </label>
                  <label className={styles.field}>
                    <span>
                      Office <b>*</b>
                    </span>
                    <select
                      required
                      value={values.officeId}
                      onChange={(event) => update('officeId', event.target.value)}
                    >
                      <option value="">Select an existing office</option>
                      {offices.map((office) => (
                        <option key={office.id} value={office.id}>
                          {office.name} ({office.code})
                        </option>
                      ))}
                    </select>
                  </label>
                  {employee && (
                    <label className={styles.field}>
                      <span>Employment status</span>
                      <select
                        value={values.status}
                        onChange={(event) =>
                          update('status', event.target.value as EmploymentStatus)
                        }
                      >
                        <option value="Active">Active</option>
                        <option value="Inactive">Inactive</option>
                      </select>
                    </label>
                  )}
                  <AddressFields values={values} update={updateAddress} required={!employee} />
                  {canAssignManager && (
                    <ManagerSelect
                      managers={managers}
                      loading={managerLoading}
                      error={managerLoadError}
                      value={values.managerUserId}
                      onChange={(managerUserId) => update('managerUserId', managerUserId)}
                      onRetry={onRetryManagers}
                    />
                  )}
                </fieldset>
                {passwordSetup}
              </>
            )}
            {employee && (
              <fieldset className={styles.fieldset}>
                <legend>Account access</legend>
                <p className={styles.fieldFull}>
                  Generate and email a new unique 10-digit temporary password to {employee.email}.
                </p>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  disabled={resettingPassword}
                  onClick={() => void resetPassword()}
                >
                  {resettingPassword ? 'Sending…' : 'Reset password and email employee'}
                </button>
              </fieldset>
            )}
          </div>
          <footer className={styles.drawerFooter}>
            <button type="button" className={styles.secondaryButton} onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className={styles.primaryButton}
              disabled={saving || (!managerAccess && offices.length === 0)}
            >
              <Check size={15} /> {saving ? 'Saving…' : 'Save employee'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}

export default function EmployeeDirectory({
  managerAccess: managerAccessProp = false,
  employeePortalFields = false,
}: {
  managerAccess?: boolean;
  employeePortalFields?: boolean;
}) {
  const { tenantId, status: sessionStatus, offices, officeScope, can, claims, user } = useSession();
  const managerAccess =
    managerAccessProp || claims?.role?.toUpperCase() === 'CORPORATE_MANAGER';
  const searchParams = useSearchParams();
  const initialSearchParam = searchParams.get('search') ?? '';
  const deepLinkEmployeeId = searchParams.get('employee');

  const canWrite = can('employees:write');
  const canAssignManager = !managerAccess && can('users:invite');

  // Search (debounced), filters, and pagination
  const [searchInput, setSearchInput] = useState(initialSearchParam);
  const [debouncedSearch, setDebouncedSearch] = useState(initialSearchParam);
  const [areaFilter, setAreaFilter] = useState('');
  const [genderFilter, setGenderFilter] = useState('');
  const [quickChip, setQuickChip] = useState<EmployeeQuickChip>('ALL');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Server-paginated page slice (used when no client-only filter is active)
  const [serverEmployees, setServerEmployees] = useState<EmployeeRecord[]>([]);
  const [serverTotal, setServerTotal] = useState(0);
  const [tableLoading, setTableLoading] = useState(true);
  const [tableError, setTableError] = useState<string | null>(null);

  // Full authorized scope employees (for summary cards, area breakdown & cross-page filters)
  const [allEmployees, setAllEmployees] = useState<EmployeeRecord[]>([]);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  // Attendance (30 days), 7-day trips, Shifts, Managers
  const [attendanceMap, setAttendanceMap] = useState<Map<string, AttendanceRow>>(() => new Map());
  const [attendanceLoading, setAttendanceLoading] = useState(true);
  const [tripsRows7d, setTripsRows7d] = useState<TripsAnalyticsReport['rows']>([]);
  const [tripsLoading, setTripsLoading] = useState(true);
  const [tripsError, setTripsError] = useState<string | null>(null);
  const [managers, setManagers] = useState<CorporateUser[]>([]);
  const [shiftTemplates, setShiftTemplates] = useState<ShiftTemplate[]>([]);
  const [shiftLoading, setShiftLoading] = useState(true);
  const [shiftLoadError, setShiftLoadError] = useState<string | null>(null);
  const [managerLoading, setManagerLoading] = useState(false);
  const [managerLoadError, setManagerLoadError] = useState<string | null>(null);
  const [managerRefreshKey, setManagerRefreshKey] = useState(0);
  const [assigningManagerId, setAssigningManagerId] = useState<string | null>(null);

  // Customize visible summary cards (persisted per user id)
  const prefKey = `adhocx_corporate_emp_cards:${user?.id || claims?.id || 'default'}`;
  const [visibleCards, setVisibleCards] = useState<Record<CardVisibilityId, boolean>>({
    total: true,
    active: true,
    inactive: true,
    repeat_no_shows: true,
  });
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const customizeRef = useRef<HTMLDivElement>(null);

  // Drawers, modals, bulk actions & import
  const [drawerMode, setDrawerMode] = useState<DrawerMode>(null);
  const [selectedEmployee, setSelectedEmployee] = useState<EmployeeRecord | null>(null);
  const [showAllAreasModal, setShowAllAreasModal] = useState(false);
  const [statusTarget, setStatusTarget] = useState<EmployeeRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EmployeeRecord | null>(null);
  const [managerAccessTarget, setManagerAccessTarget] = useState<EmployeeRecord | null>(null);
  const [managerAccessSaving, setManagerAccessSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<Set<string>>(new Set());
  const [bulkAction, setBulkAction] = useState<'delete' | 'activate' | 'deactivate' | null>(null);
  const [bulkProcessing, setBulkProcessing] = useState(false);
  const [importData, setImportData] = useState<any[] | null>(null);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [importStatus, setImportStatus] = useState('');
  const [showImportModal, setShowImportModal] = useState(false);

  const tableRequestSeq = useRef(0);
  const employeeDeepLinkHandledRef = useRef<string | null>(null);

  // Load card visibility preferences
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(prefKey);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<Record<CardVisibilityId, boolean>>;
        setVisibleCards((current) => ({ ...current, ...parsed }));
      }
    } catch {
      // ignore storage errors
    }
  }, [prefKey]);

  useEffect(() => {
    if (!customizeOpen) return;
    function handleOutside(event: PointerEvent) {
      if (customizeRef.current && !customizeRef.current.contains(event.target as Node)) {
        setCustomizeOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setCustomizeOpen(false);
    }
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [customizeOpen]);

  const toggleCardVisibility = (id: CardVisibilityId) => {
    setVisibleCards((current) => {
      const next = { ...current, [id]: !current[id] };
      try {
        window.localStorage.setItem(prefKey, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  // Sync ?search= query param
  useEffect(() => {
    const paramSearch = searchParams.get('search');
    if (paramSearch !== null) {
      setSearchInput(paramSearch);
      setDebouncedSearch(paramSearch);
    }
  }, [searchParams]);

  // Debounce server-side search
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
      setVisibleCount(PAGE_SIZE);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const shiftNamesByEmployee = useMemo(() => {
    const namesByEmployee = new Map<string, string[]>();
    for (const shift of shiftTemplates) {
      for (const employeeId of shift.employeeIds ?? []) {
        const names = namesByEmployee.get(employeeId) ?? [];
        names.push(shift.name);
        namesByEmployee.set(employeeId, names);
      }
    }
    return namesByEmployee;
  }, [shiftTemplates]);

  // Deep link ?employee=<id>
  useEffect(() => {
    if (!deepLinkEmployeeId || managerAccess || sessionStatus === 'loading' || !tenantId) return;
    if (employeeDeepLinkHandledRef.current === deepLinkEmployeeId) return;
    if (tableLoading) return;
    employeeDeepLinkHandledRef.current = deepLinkEmployeeId;

    const openEmployee = (employee: EmployeeRecord) => {
      setSelectedEmployee(employee);
      setDrawerMode('view');
    };

    const found =
      allEmployees.find((item) => item.id === deepLinkEmployeeId) ??
      serverEmployees.find((item) => item.id === deepLinkEmployeeId);
    if (found) {
      openEmployee(found);
      return;
    }
    void employeeApi
      .get(tenantId, deepLinkEmployeeId)
      .then((employee) => openEmployee(mapEmployee(employee)))
      .catch(() => {
        setTableError(`Linked employee ${deepLinkEmployeeId} could not be loaded.`);
      });
  }, [
    allEmployees,
    deepLinkEmployeeId,
    managerAccess,
    serverEmployees,
    sessionStatus,
    tableLoading,
    tenantId,
  ]);

  // Load managers
  useEffect(() => {
    if (!tenantId || !canAssignManager) {
      setManagers([]);
      setManagerLoading(false);
      setManagerLoadError(null);
      return;
    }

    let active = true;
    setManagers([]);
    setManagerLoading(true);
    setManagerLoadError(null);
    usersApi
      .list(tenantId)
      .then((users) => {
        if (active) {
          setManagers(
            users.filter((u) => u.role === 'CORPORATE_MANAGER' && u.status === 'ACTIVE'),
          );
        }
      })
      .catch((requestError) => {
        if (active) {
          setManagerLoadError(
            requestError instanceof Error
              ? requestError.message
              : 'Unable to load manager accounts.',
          );
        }
      })
      .finally(() => {
        if (active) setManagerLoading(false);
      });

    return () => {
      active = false;
    };
  }, [canAssignManager, managerRefreshKey, tenantId]);

  // Load shift templates
  useEffect(() => {
    if (!tenantId) {
      setShiftTemplates([]);
      setShiftLoading(false);
      setShiftLoadError(null);
      return;
    }

    let active = true;
    setShiftLoading(true);
    setShiftLoadError(null);
    schedulingApi
      .shiftTemplates(tenantId)
      .then((templates) => {
        if (active) setShiftTemplates(templates);
      })
      .catch((requestError) => {
        if (active) {
          setShiftLoadError(
            requestError instanceof Error
              ? requestError.message
              : 'Unable to load employee shift assignments.',
          );
        }
      })
      .finally(() => {
        if (active) setShiftLoading(false);
      });

    return () => {
      active = false;
    };
  }, [refreshKey, tenantId]);

  // Load 30-day attendance & 7-day trips report
  useEffect(() => {
    if (sessionStatus === 'loading') return;
    if (!tenantId) {
      setAttendanceMap(new Map());
      setAttendanceLoading(false);
      setTripsRows7d([]);
      setTripsLoading(false);
      return;
    }

    let active = true;
    const today = todayIst();
    const from30 = addDays(today, -29);
    const from7 = addDays(today, -6);

    setAttendanceLoading(true);
    setTripsLoading(true);
    setTripsError(null);

    const loadAllAttendance = async (): Promise<Map<string, AttendanceRow>> => {
      const map = new Map<string, AttendanceRow>();
      for (let p = 1; p <= 20; p += 1) {
        const res = await analyticsApi.attendance({
          tenantId,
          from: from30,
          to: today,
          page: p,
          pageSize: 500,
        });
        for (const item of res.items) {
          map.set(item.employeeId, item);
        }
        if (!res.hasMore) break;
      }
      return map;
    };

    void loadAllAttendance()
      .then((map) => {
        if (active) setAttendanceMap(map);
      })
      .catch(() => {
        if (active) setAttendanceMap(new Map());
      })
      .finally(() => {
        if (active) setAttendanceLoading(false);
      });

    void analyticsApi
      .tripsReport({ tenantId, from: from7, to: today })
      .then((report) => {
        if (active) setTripsRows7d(report.rows ?? []);
      })
      .catch((err) => {
        if (active) {
          setTripsError(
            err instanceof Error ? err.message : 'Unable to load 7-day trip volume.',
          );
          setTripsRows7d([]);
        }
      })
      .finally(() => {
        if (active) setTripsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [refreshKey, sessionStatus, tenantId]);

  // Load full authorized employee list for accurate workforce summary, areas & client-side facets
  useEffect(() => {
    if (sessionStatus === 'loading') return;
    if (!tenantId) {
      setAllEmployees([]);
      setSummaryLoading(false);
      return;
    }

    let active = true;
    setSummaryLoading(true);
    setSummaryError(null);

    const loadFullDataset = async () => {
      try {
        const first = await employeeApi.list(tenantId, {
          page: 1,
          limit: FULL_SCAN_PAGE_SIZE,
        });
        if (!active) return;

        const items = [...first.items.map(mapEmployee)];
        const totalPages = Math.min(first.pagination.totalPages, MAX_FULL_SCAN_PAGES);

        for (let start = 2; start <= totalPages; start += 4) {
          const batchEnd = Math.min(totalPages, start + 3);
          const pages = await Promise.all(
            Array.from({ length: batchEnd - start + 1 }, (_, idx) =>
              employeeApi.list(tenantId, {
                page: start + idx,
                limit: FULL_SCAN_PAGE_SIZE,
              }),
            ),
          );
          if (!active) return;
          for (const res of pages) {
            items.push(...res.items.map(mapEmployee));
          }
        }

        if (active) setAllEmployees(items);
      } catch (err) {
        if (active) {
          setSummaryError(
            err instanceof Error ? err.message : 'Unable to load workforce summary.',
          );
        }
      } finally {
        if (active) setSummaryLoading(false);
      }
    };

    void loadFullDataset();
    return () => {
      active = false;
    };
  }, [refreshKey, sessionStatus, tenantId]);

  // Server-side paginated query when only backend-supported filters are active
  const hasClientOnlyFilter = Boolean(
    areaFilter ||
      genderFilter ||
      quickChip === 'NEEDS_ATTENTION' ||
      quickChip === 'NO_MANAGER',
  );

  const serverIsActiveParam =
    quickChip === 'ACTIVE' ? 'true' : quickChip === 'INACTIVE' ? 'false' : undefined;

  const loadServerPage = useCallback(async (targetPage: number, append: boolean) => {
    if (hasClientOnlyFilter) return;
    const reqId = ++tableRequestSeq.current;
    if (sessionStatus === 'loading') return;
    if (!tenantId) {
      setServerEmployees([]);
      setServerTotal(0);
      setTableError('Sign in with a corporate account to view employees.');
      setTableLoading(false);
      return;
    }

    if (!append) setTableLoading(true);
    setTableError(null);
    try {
      const result = await employeeApi.list(tenantId, {
        search: debouncedSearch.trim() || undefined,
        isActive: serverIsActiveParam,
        page: targetPage,
        limit: PAGE_SIZE,
      });
      if (reqId !== tableRequestSeq.current) return;
      setServerTotal(result.pagination.total);
      const incoming = result.items.map(mapEmployee);
      setServerEmployees((previous) => {
        if (!append) return incoming;
        const seen = new Set(previous.map((employee) => employee.id));
        return [...previous, ...incoming.filter((employee) => !seen.has(employee.id))];
      });
    } catch (requestError) {
      if (reqId === tableRequestSeq.current) {
        setTableError(
          requestError instanceof Error
            ? requestError.message
            : 'Unable to load employee records.',
        );
      }
    } finally {
      if (reqId === tableRequestSeq.current && !append) setTableLoading(false);
    }
  }, [
    debouncedSearch,
    hasClientOnlyFilter,
    serverIsActiveParam,
    sessionStatus,
    tenantId,
  ]);

  useEffect(() => {
    setServerEmployees([]);
    setServerTotal(0);
    void loadServerPage(1, false);
  }, [loadServerPage, refreshKey]);

  // Client-filtered dataset when Area / Gender / Needs attention / No manager filters are active
  const filteredEmployees = useMemo(() => {
    if (!hasClientOnlyFilter) return [];
    const q = debouncedSearch.trim().toLowerCase();
    return allEmployees.filter((emp) => {
      if (q) {
        const hay = `${emp.fullName} ${emp.employeeId} ${emp.email} ${emp.phone}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (areaFilter && emp.area.toLowerCase() !== areaFilter.toLowerCase()) return false;
      if (genderFilter && String(emp.gender).toUpperCase() !== genderFilter) return false;
      if (quickChip === 'ACTIVE' && emp.status !== 'Active') return false;
      if (quickChip === 'INACTIVE' && emp.status !== 'Inactive') return false;
      if (quickChip === 'NO_MANAGER' && emp.managerUserId) return false;
      if (quickChip === 'NEEDS_ATTENTION') {
        const noShows = attendanceMap.get(emp.id)?.noShows ?? 0;
        if (noShows < 3) return false;
      }
      return true;
    });
  }, [
    allEmployees,
    areaFilter,
    attendanceMap,
    debouncedSearch,
    genderFilter,
    hasClientOnlyFilter,
    quickChip,
  ]);

  const displayedEmployees = useMemo(() => {
    if (!hasClientOnlyFilter) return serverEmployees;
    return filteredEmployees.slice(0, visibleCount);
  }, [filteredEmployees, hasClientOnlyFilter, serverEmployees, visibleCount]);

  const effectiveTableLoading = hasClientOnlyFilter
    ? summaryLoading || (quickChip === 'NEEDS_ATTENTION' && attendanceLoading)
    : tableLoading;
  const effectiveTableError = hasClientOnlyFilter ? summaryError : tableError;

  // Infinite scroll: load the next batch when the sentinel nears the viewport
  const hasMoreEmployees = hasClientOnlyFilter
    ? visibleCount < filteredEmployees.length
    : serverTotal > 0 && serverEmployees.length < serverTotal;
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const loadingMoreRef = useRef(false);

  const loadMoreEmployees = useCallback(() => {
    if (loadingMoreRef.current || effectiveTableLoading || !hasMoreEmployees) return;
    if (hasClientOnlyFilter) {
      setVisibleCount((count) => count + PAGE_SIZE);
      return;
    }
    loadingMoreRef.current = true;
    const nextPage = Math.floor(serverEmployees.length / PAGE_SIZE) + 1;
    void loadServerPage(nextPage, true).finally(() => {
      loadingMoreRef.current = false;
    });
  }, [
    effectiveTableLoading,
    hasClientOnlyFilter,
    hasMoreEmployees,
    loadServerPage,
    serverEmployees.length,
  ]);

  useEffect(() => {
    const sentinel = loadMoreRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMoreEmployees();
      },
      { rootMargin: '600px 0px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadMoreEmployees, displayedEmployees.length, hasMoreEmployees]);

  // Derived summaries
  const workforceSummary = useMemo(
    () => computeWorkforceSummary(allEmployees, attendanceMap),
    [allEmployees, attendanceMap],
  );
  const areaGroups = useMemo(() => groupEmployeesByArea(allEmployees), [allEmployees]);
  const areaOptions = useMemo(() => areaGroups.map((g) => g.area), [areaGroups]);
  const shiftCoverage = useMemo(
    () => computeShiftCoverage(shiftTemplates, workforceSummary.total),
    [shiftTemplates, workforceSummary.total],
  );
  const tripVolume7d = useMemo(
    () => computeLast7DaysTrips(tripsRows7d, todayIst()),
    [tripsRows7d],
  );

  const activePct =
    workforceSummary.total > 0
      ? Math.round((workforceSummary.active / workforceSummary.total) * 100)
      : 0;
  const inactivePct =
    workforceSummary.total > 0
      ? Math.round((workforceSummary.inactive / workforceSummary.total) * 100)
      : 0;

  // Config-driven top cards (matches Overview Dashboard KPI layout)
  const statCardConfigs: Array<{ id: CardVisibilityId; config: StatCardConfig }> = [
    {
      id: 'total',
      config: {
        id: 'total',
        label: 'Total employees',
        value: workforceSummary.total,
        icon: <Users size={15} />,
        genderBreakdown: {
          male: workforceSummary.male,
          female: workforceSummary.female,
        },
        active: quickChip === 'ALL' && !areaFilter && !genderFilter,
        onClick: () => {
          setQuickChip('ALL');
          setVisibleCount(PAGE_SIZE);
        },
      },
    },
    {
      id: 'active',
      config: {
        id: 'active',
        label: 'Active employees',
        value: workforceSummary.active,
        subtext: 'of total workforce',
        icon: <Check size={15} />,
        badgeText: `${activePct}%`,
        active: quickChip === 'ACTIVE',
        onClick: () => {
          setQuickChip((cur) => (cur === 'ACTIVE' ? 'ALL' : 'ACTIVE'));
          setVisibleCount(PAGE_SIZE);
        },
      },
    },
    {
      id: 'inactive',
      config: {
        id: 'inactive',
        label: 'Inactive employees',
        value: workforceSummary.inactive,
        subtext: workforceSummary.inactive === 0 ? 'No deactivations' : 'of total workforce',
        icon: <Pause size={15} />,
        badgeText: `${inactivePct}%`,
        active: quickChip === 'INACTIVE',
        onClick: () => {
          setQuickChip((cur) => (cur === 'INACTIVE' ? 'ALL' : 'INACTIVE'));
          setVisibleCount(PAGE_SIZE);
        },
      },
    },
    {
      id: 'repeat_no_shows',
      config: {
        id: 'repeat_no_shows',
        label: 'Repeat no-shows',
        value: workforceSummary.repeatNoShows,
        subtext: '3+ no-shows in 30 days',
        icon: <Clock size={15} />,
        active: quickChip === 'NEEDS_ATTENTION',
        onClick: () => {
          setQuickChip((cur) => (cur === 'NEEDS_ATTENTION' ? 'ALL' : 'NEEDS_ATTENTION'));
          setVisibleCount(PAGE_SIZE);
        },
      },
    },
  ];

  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 3200);
  };

  const saveEmployee = async (
    values: EmployeeFormValues,
    temporaryPassword?: string,
  ): Promise<boolean> => {
    if (!tenantId) {
      notify('A corporate tenant could not be identified.');
      return false;
    }
    try {
      let successMessage: string;
      if (selectedEmployee) {
        const trimmedAddress = values.homeAddress.trim();
        const originalAddress = selectedEmployee.homeAddress.trim();
        const updatePayload: Parameters<typeof employeeApi.update>[2] = {
          fullName: values.fullName.trim(),
          email: values.email.trim(),
          phoneNumber: values.phone.trim(),
          gender: values.gender,
          costCenter: values.costCenter.trim(),
          officeId: values.officeId,
          isActive: values.status === 'Active',
          ...(canAssignManager ? { managerUserId: values.managerUserId || null } : {}),
        };
        if (trimmedAddress && trimmedAddress !== originalAddress) {
          updatePayload.homeAddress = trimmedAddress;
        }
        await employeeApi.update(tenantId, selectedEmployee.id, updatePayload);
        successMessage = 'Employee updated.';
      } else {
        const created = await employeeApi.create(tenantId, {
          employeeCode: values.employeeId.trim(),
          fullName: values.fullName.trim(),
          email: values.email.trim(),
          phoneNumber: values.phone.trim(),
          homeAddress: values.homeAddress.trim(),
          ...(temporaryPassword !== undefined ? { temporaryPassword } : {}),
          ...(managerAccess
            ? {}
            : {
                gender: values.gender,
                costCenter: values.costCenter.trim() || undefined,
                officeId: values.officeId,
                ...(canAssignManager && values.managerUserId
                  ? { managerUserId: values.managerUserId }
                  : {}),
              }),
        });
        const credentialMessages = {
          SENT: 'Employee created. A unique temporary password was emailed.',
          DELIVERY_FAILED:
            'Employee created, but the password email failed. Check email delivery and reset the password.',
          EXISTING_ACCOUNT:
            'Employee linked to an existing account; its password was not changed. Use Reset password if needed.',
          UNAVAILABLE:
            'Employee created, but a login account could not be provisioned. Check the phone number and account status.',
        } as const;
        successMessage = credentialMessages[created.credentialsEmailStatus];
      }
      setRefreshKey((key) => key + 1);
      notify(successMessage);
      setDrawerMode(null);
      setSelectedEmployee(null);
      return true;
    } catch (requestError) {
      notify(requestError instanceof Error ? requestError.message : 'Unable to save employee.');
      return false;
    }
  };

  const resetEmployeePassword = async (employee: EmployeeRecord): Promise<boolean> => {
    if (!tenantId) {
      notify('A corporate tenant could not be identified.');
      return false;
    }
    try {
      await employeeApi.resetPassword(tenantId, employee.id);
      notify(`A new temporary password was emailed to ${employee.email}.`);
      return true;
    } catch (requestError) {
      notify(
        requestError instanceof Error
          ? requestError.message
          : 'Unable to reset employee password.',
      );
      return false;
    }
  };

  const assignManager = async (employee: EmployeeRecord, managerUserId: string) => {
    if (!tenantId || !canAssignManager) return;
    setAssigningManagerId(employee.id);
    try {
      await employeeApi.update(tenantId, employee.id, {
        managerUserId: managerUserId || null,
      });
      setRefreshKey((key) => key + 1);
      setSelectedEmployee((current) =>
        current && current.id === employee.id
          ? { ...current, managerUserId: managerUserId || null }
          : current,
      );
      notify(managerUserId ? 'Manager assigned to employee.' : 'Manager assignment removed.');
    } catch (requestError) {
      notify(
        requestError instanceof Error ? requestError.message : 'Unable to assign manager.',
      );
    } finally {
      setAssigningManagerId(null);
    }
  };

  const saveManagerAccess = async (
    employee: EmployeeRecord,
    corporateRole: string | null,
    officeIds: string[],
  ): Promise<boolean> => {
    if (!tenantId || !canAssignManager) return false;
    setManagerAccessSaving(true);
    try {
      const updated = await employeeApi.setManagerAccess(tenantId, employee.id, {
        corporateRole,
        officeIds,
      });
      const mapped = mapEmployee(updated);
      setRefreshKey((key) => key + 1);
      setSelectedEmployee((current) => (current?.id === mapped.id ? mapped : current));
      setManagerAccessTarget(null);
      notify(
        corporateRole
          ? `${employee.fullName} is now a manager (${portalRoleLabel(corporateRole)}). Their active sessions were revoked; they must sign in again.`
          : `Manager access removed from ${employee.fullName}. Their active sessions were revoked; they must sign in again.`,
      );
      return true;
    } catch (requestError) {
      notify(
        requestError instanceof Error
          ? requestError.message
          : 'Unable to update manager access.',
      );
      return false;
    } finally {
      setManagerAccessSaving(false);
    }
  };

  const changeEmploymentStatus = async () => {
    if (!tenantId || !statusTarget) return;
    try {
      await employeeApi.update(tenantId, statusTarget.id, {
        isActive: statusTarget.status !== 'Active',
      });
      setRefreshKey((key) => key + 1);
      notify(
        `${statusTarget.fullName} is now ${
          statusTarget.status === 'Active' ? 'inactive' : 'active'
        }.`,
      );
    } catch (requestError) {
      notify(
        requestError instanceof Error
          ? requestError.message
          : 'Unable to update employee status.',
      );
    } finally {
      setStatusTarget(null);
    }
  };

  const deleteEmployee = async () => {
    if (!tenantId || !deleteTarget) return;
    setDeleting(true);
    try {
      const result = await employeeApi.delete(tenantId, deleteTarget.id);
      if (selectedEmployee?.id === deleteTarget.id) {
        setDrawerMode(null);
        setSelectedEmployee(null);
      }
      setRefreshKey((key) => key + 1);
      notify(
        result?.message ||
          (result?.deactivated
            ? `${deleteTarget.fullName} has historical records and was deactivated.`
            : `${deleteTarget.fullName} was deleted.`),
      );
    } catch (requestError) {
      notify(
        requestError instanceof Error ? requestError.message : 'Unable to delete employee.',
      );
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const buildAndDownloadCsv = (records: EmployeeRecord[], filename: string) => {
    const headings = ['Employee Name', 'Employee ID', 'Phone Number', 'Email ID', 'Area', 'Address'];
    const rows = records.map((employee) => [
      employee.fullName,
      employee.employeeId,
      employee.phone,
      employee.email,
      employee.area,
      employee.homeAddress,
    ]);
    const content = [headings, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
    notify(`Exported ${records.length} employee${records.length === 1 ? '' : 's'}.`);
  };

  const exportCsv = () => {
    const source = allEmployees.length > 0 ? allEmployees : displayedEmployees;
    buildAndDownloadCsv(source, 'employee-directory.csv');
  };

  const exportSelectedCsv = () => {
    const pool = allEmployees.length > 0 ? allEmployees : displayedEmployees;
    const selectedRecords = pool.filter((emp) => selectedEmployeeIds.has(emp.id));
    if (selectedRecords.length === 0) {
      notify('No selected employees available to export.');
      return;
    }
    buildAndDownloadCsv(selectedRecords, 'selected-employees.csv');
  };

  const clearFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setAreaFilter('');
    setGenderFilter('');
    setQuickChip('ALL');
    setVisibleCount(PAGE_SIZE);
  };

  const openEditor = (employee: EmployeeRecord | null) => {
    setSelectedEmployee(employee);
    setDrawerMode(employee ? 'edit' : 'add');
  };

  const toggleSelectEmployee = (employeeId: string) => {
    setSelectedEmployeeIds((prev) => {
      const next = new Set(prev);
      if (next.has(employeeId)) next.delete(employeeId);
      else next.add(employeeId);
      return next;
    });
  };

  const toggleSelectAllOnPage = () => {
    const allSelected =
      displayedEmployees.length > 0 &&
      displayedEmployees.every((emp) => selectedEmployeeIds.has(emp.id));
    setSelectedEmployeeIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        displayedEmployees.forEach((emp) => next.delete(emp.id));
      } else {
        displayedEmployees.forEach((emp) => next.add(emp.id));
      }
      return next;
    });
  };

  const handleBulkAction = async () => {
    if (!bulkAction || selectedEmployeeIds.size === 0 || !tenantId) return;
    setBulkProcessing(true);
    try {
      const ids = Array.from(selectedEmployeeIds);
      if (bulkAction === 'delete') {
        await Promise.all(ids.map((id) => employeeApi.delete(tenantId, id)));
        notify(`Deleted ${ids.length} employees.`);
      } else if (bulkAction === 'activate') {
        await Promise.all(ids.map((id) => employeeApi.update(tenantId, id, { isActive: true })));
        notify(`Activated ${ids.length} employees.`);
      } else if (bulkAction === 'deactivate') {
        await Promise.all(ids.map((id) => employeeApi.update(tenantId, id, { isActive: false })));
        notify(`Deactivated ${ids.length} employees.`);
      }
      setSelectedEmployeeIds(new Set());
      setRefreshKey((key) => key + 1);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Bulk action failed.');
    } finally {
      setBulkProcessing(false);
      setBulkAction(null);
    }
  };

  const handleImport = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const data = e.target?.result;
      const workbook = XLSX.read(data, { type: 'binary' });
      const sheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[sheetName];
      const json = XLSX.utils.sheet_to_json(worksheet);
      const parsedData = json.map((row: any) => {
        const getValue = (keys: string[], fallback = '') => {
          for (const key of keys) {
            if (row[key] !== undefined && row[key] !== null && row[key] !== '') {
              return String(row[key]).trim();
            }
          }
          return fallback;
        };

        const genderValue = getValue(['Gender', 'gender', 'GENDER']);
        let normalizedGender = 'OTHER';
        if (genderValue) {
          const upper = genderValue.toUpperCase();
          if (upper === 'MALE' || upper === 'M') normalizedGender = 'MALE';
          else if (upper === 'FEMALE' || upper === 'F') normalizedGender = 'FEMALE';
          else if (upper === 'OTHER' || upper === 'O') normalizedGender = 'OTHER';
        }

        return {
          rowIndex: 0,
          employeeId: getValue(['Employee ID', 'EmployeeId', 'EMPLOYEE ID']),
          fullName: getValue(['Employee Name', 'FullName', 'EMPLOYEE NAME']),
          email: getValue(['Email ID', 'Email', 'EMAIL']),
          phone: getValue(['Phone Number', 'Phone', 'PHONE']),
          gender: normalizedGender,
          houseFlatNumber: getValue(['House/Flat number', 'House/Flat', 'House/Flat Number']),
          buildingAndStreet: getValue([
            'Building and street',
            'Building & Street',
            'Building and Street',
          ]),
          areaOrLocality: getValue(['Area or locality', 'Area/Locality', 'Area or Locality']),
          city: getValue(['City', 'CITY']),
          state: getValue(['State', 'STATE']),
          pinCode: getValue(['PIN Code', 'PIN code', 'Pin Code', 'pinCode', 'PINCODE']),
          managerName: getValue(['Manager', 'MANAGER']),
          homeAddress: [
            getValue(['House/Flat number', 'House/Flat', 'House/Flat Number']),
            getValue(['Building and street', 'Building & Street', 'Building and Street']),
            getValue(['Area or locality', 'Area/Locality', 'Area or Locality']),
            getValue(['City', 'CITY']),
            getValue(['State', 'STATE']),
            getValue(['PIN Code', 'PIN code', 'Pin Code', 'pinCode', 'PINCODE']),
          ]
            .filter(Boolean)
            .join(', '),
        };
      });
      parsedData.forEach((item: any, idx: number) => {
        item.rowIndex = idx + 1;
      });
      setImportData(parsedData);
      setShowImportModal(true);
    };
    reader.readAsBinaryString(file);
    event.target.value = '';
  };

  const validateEmployee = (emp: any) => {
    const errors: string[] = [];
    if (!emp.employeeId) errors.push('Employee ID');
    if (!emp.fullName) errors.push('Name');
    if (!emp.email) errors.push('Email');
    if (!emp.phone) errors.push('Phone');
    if (!emp.city) errors.push('City');
    if (!emp.state) errors.push('State');
    if (!emp.pinCode) errors.push('PIN Code');
    if (!emp.gender) errors.push('Gender');
    return errors;
  };

  const findManagerByName = (name: string) => {
    if (!name) return null;
    const normalizedName = name.trim().toLowerCase();
    return (
      managers.find((manager) => {
        const displayName = manager.fullName || manager.email || manager.phone || '';
        return displayName.trim().toLowerCase() === normalizedName;
      })?.id || null
    );
  };

  const confirmImport = async () => {
    if (!importData || !tenantId) return;
    setImporting(true);
    setImportProgress(0);
    setImportStatus('Starting import...');
    let successCount = 0;
    let errorCount = 0;
    const totalImportCount = importData.length;
    const batchSize = 10;
    const maxRetries = 3;
    const validEmployees = importData.filter((emp) => validateEmployee(emp).length === 0);
    const invalidCount = importData.length - validEmployees.length;
    if (invalidCount > 0) errorCount += invalidCount;
    for (let i = 0; i < validEmployees.length; i += batchSize) {
      const batch = validEmployees.slice(i, i + batchSize);
      const batchPromises = batch.map(async (emp) => {
        const managerUserId = findManagerByName(emp.managerName);
        const employeeData = {
          employeeCode: emp.employeeId,
          fullName: emp.fullName,
          email: emp.email,
          phoneNumber: emp.phone,
          gender: emp.gender,
          officeId: offices[0]?.id || '',
          homeAddress: emp.homeAddress,
          managerUserId: managerUserId || undefined,
        };
        for (let attempt = 1; attempt <= maxRetries; attempt++) {
          try {
            await employeeApi.create(tenantId, employeeData);
            setImportStatus(`Importing ${emp.fullName}...`);
            return { success: true, employee: emp.fullName };
          } catch (error) {
            if (attempt === maxRetries) {
              return { success: false, employee: emp.fullName, error };
            }
            await new Promise((resolve) => setTimeout(resolve, Math.pow(2, attempt - 1) * 1000));
          }
        }
        return { success: false, employee: emp.fullName };
      });
      const results = await Promise.all(batchPromises);
      results.forEach((result) => {
        if (result && result.success) successCount++;
        else errorCount++;
      });
      const processedCount = Math.min(i + batchSize, validEmployees.length);
      setImportProgress(Math.round((processedCount / totalImportCount) * 100));
      setImportStatus(`Processed ${processedCount} of ${totalImportCount} employees...`);
    }
    setImportStatus('Completing import...');
    setRefreshKey((key) => key + 1);
    setShowImportModal(false);
    setImportData(null);
    notify(`Import completed: ${successCount} employees added, ${errorCount} failed.`);
    setImporting(false);
    setImportProgress(0);
    setImportStatus('');
  };

  const selectedManager = selectedEmployee?.managerUserId
    ? managers.find((manager) => manager.id === selectedEmployee.managerUserId)
    : undefined;
  const selectedManagerName = selectedEmployee?.managerUserId
    ? selectedManager?.fullName || selectedManager?.email || selectedEmployee.managerUserId
    : null;

  const onEdit = () => {
    if (selectedEmployee) openEditor(selectedEmployee);
  };

  return (
    <main className={styles.page}>
      {/* Header */}
      <div className={styles.heading}>
        <div>
          <div className={styles.eyebrow}>
            MANAGER ACCESS <span> / </span> EMPLOYEES
          </div>
          <h1>Employees</h1>
          <p>Employees associated with your authorized scope.</p>
        </div>
        <div className={styles.headerActions}>
          {canWrite && (
            <>
              <input
                type="file"
                id="import-excel"
                accept=".xlsx,.xls,.csv"
                style={{ display: 'none' }}
                onChange={handleImport}
                disabled={importing || effectiveTableLoading}
              />
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => document.getElementById('import-excel')?.click()}
                disabled={importing || effectiveTableLoading}
              >
                <Upload size={15} /> {importing ? 'Importing…' : 'Import'}
              </button>
            </>
          )}
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={exportCsv}
            disabled={effectiveTableLoading || displayedEmployees.length === 0}
          >
            <Download size={15} /> Export CSV
          </button>
          {canWrite && (
            <button
              type="button"
              className={styles.primaryButton}
              onClick={() => openEditor(null)}
              disabled={!managerAccess && offices.length === 0}
            >
              <Plus size={16} /> Add employee
            </button>
          )}
        </div>
      </div>

      {!managerAccess && canWrite && offices.length === 0 && !effectiveTableLoading && (
        <p role="status" className={styles.dataNotice}>
          Register an office before adding employees. Existing records remain available below.
        </p>
      )}
      {canAssignManager && managerLoadError && (
        <p role="alert" className={styles.dataNotice}>
          Manager assignment is unavailable: {managerLoadError}
        </p>
      )}

      {/* Workforce Overview + Customize */}
      <div className={styles.overviewBar}>
        <div>
          <h2 className={styles.overviewTitle}>Workforce overview</h2>
          <p className={styles.overviewSubtitle}>Live snapshot across your authorized scope</p>
        </div>

        <div className={styles.customizeWrap} ref={customizeRef}>
          <button
            type="button"
            className={styles.secondaryButton}
            aria-haspopup="dialog"
            aria-expanded={customizeOpen}
            onClick={() => setCustomizeOpen((prev) => !prev)}
          >
            <Settings2 size={14} /> Customize
          </button>

          {customizeOpen && (
            <div role="dialog" aria-label="Customize workforce cards" className={styles.customizePopover}>
              <div className={styles.customizeHeading}>Visible overview cards</div>
              {statCardConfigs.map(({ id, config }) => (
                <label key={id} className={styles.customizeOption}>
                  <input
                    type="checkbox"
                    checked={visibleCards[id]}
                    onChange={() => toggleCardVisibility(id)}
                  />
                  <span>{config.label}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      {summaryError && (
        <p role="alert" style={{ fontSize: 12, color: 'var(--color-danger-text)', margin: 0 }}>
          {summaryError}
        </p>
      )}

      {/* Top Config-Driven Stat Cards */}
      <section className="cu-summary-grid" aria-label="Workforce summary cards">
        {statCardConfigs
          .filter(({ id }) => visibleCards[id])
          .map(({ id, config }) => (
            <StatCard
              key={id}
              config={config}
              loading={
                summaryLoading || (id === 'repeat_no_shows' && attendanceLoading)
              }
            />
          ))}
      </section>

      {/* Mid Row: Shifts & Trips + Employees by Area */}
      <div className={styles.midGrid}>
        <ShiftTripsCard
          shiftSegments={shiftCoverage.segments}
          shiftLoading={shiftLoading}
          shiftError={shiftLoadError}
          dailyTrips={tripVolume7d.points}
          totalTrips7d={tripVolume7d.total}
          maxDailyTrips={tripVolume7d.maxCount}
          tripsLoading={tripsLoading}
          tripsError={tripsError}
        />

        <AreaCard
          areas={areaGroups}
          selectedArea={areaFilter}
          loading={summaryLoading}
          error={summaryError}
          onSelectArea={(area) => {
            setAreaFilter(area);
            setVisibleCount(PAGE_SIZE);
          }}
          onOpenAllAreas={() => setShowAllAreasModal(true)}
        />
      </div>

      {/* Default-password notice (no plaintext password rendered) */}
      <div className={styles.passwordNotice}>
        <Mail size={16} aria-hidden="true" style={{ marginTop: 2, flexShrink: 0 }} />
        <div>
          <strong>Default password:</strong> Employees must change their password on first login.
          <span className={styles.passwordNoticeSub}>
            Employees can update their password anytime from their employer profile.
          </span>
        </div>
      </div>

      {/* Directory Table */}
      <EmployeeTable
        employees={displayedEmployees}
        pageSize={PAGE_SIZE}
        loading={effectiveTableLoading}
        loadError={effectiveTableError}
        attendanceLoading={attendanceLoading}
        attendanceByEmployeeId={attendanceMap}
        shiftNamesByEmployee={shiftNamesByEmployee}
        shiftLoading={shiftLoading}
        shiftLoadError={shiftLoadError}
        managers={managers}
        managerAccess={managerAccess}
        canWrite={canWrite}
        searchInput={searchInput}
        areaFilter={areaFilter}
        genderFilter={genderFilter}
        quickChip={quickChip}
        areaOptions={areaOptions}
        selectedIds={selectedEmployeeIds}
        bulkProcessing={bulkProcessing}
        onSearchChange={setSearchInput}
        onAreaChange={(value) => {
          setAreaFilter(value);
          setVisibleCount(PAGE_SIZE);
        }}
        onGenderChange={(value) => {
          setGenderFilter(value);
          setVisibleCount(PAGE_SIZE);
        }}
        onChipChange={(chip) => {
          setQuickChip(chip);
          setVisibleCount(PAGE_SIZE);
        }}
        onClearFilters={clearFilters}
        onToggleSelect={toggleSelectEmployee}
        onToggleSelectAllOnPage={toggleSelectAllOnPage}
        onExportSelected={exportSelectedCsv}
        onBulkAction={(action) => setBulkAction(action)}
        onRowClick={(emp) => {
          setSelectedEmployee(emp);
          setDrawerMode('view');
        }}
        onDeleteClick={(emp) => setDeleteTarget(emp)}
        onRetry={() => setRefreshKey((key) => key + 1)}
      />
      <div ref={loadMoreRef} aria-hidden="true" style={{ height: 1 }} />

      <p className={styles.dataNotice}>
        <span /> This page reads and writes employee records through the authenticated tenant API.
      </p>
      {toast && (
        <div className={styles.toast} role="status">
          {toast}
        </div>
      )}

      {/* Modals & Drawers */}
      <AreaModal
        open={showAllAreasModal}
        areas={areaGroups}
        selectedArea={areaFilter}
        onSelectArea={(area) => {
          setAreaFilter(area);
          setVisibleCount(PAGE_SIZE);
        }}
        onClose={() => setShowAllAreasModal(false)}
      />

      {bulkAction && (
        <div
          className={styles.overlay}
          onMouseDown={(event) => event.target === event.currentTarget && setBulkAction(null)}
        >
          <section className={styles.confirmDialog} role="alertdialog" aria-modal="true">
            <h2>
              {bulkAction === 'delete'
                ? 'Delete selected employees?'
                : bulkAction === 'activate'
                  ? 'Activate selected employees?'
                  : 'Deactivate selected employees?'}
            </h2>
            <p>
              Are you sure you want to {bulkAction} {selectedEmployeeIds.size} employee
              {selectedEmployeeIds.size > 1 ? 's' : ''}?
            </p>
            <div className={styles.confirmActions}>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => setBulkAction(null)}
                disabled={bulkProcessing}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.primaryButton}
                onClick={() => void handleBulkAction()}
                disabled={bulkProcessing}
              >
                {bulkProcessing ? 'Processing…' : 'Confirm'}
              </button>
            </div>
          </section>
        </div>
      )}

      {(drawerMode === 'add' || drawerMode === 'edit') && (
        <EmployeeEditor
          employee={drawerMode === 'edit' ? selectedEmployee : null}
          offices={offices}
          managers={managers}
          managerLoading={managerLoading}
          managerLoadError={managerLoadError}
          canAssignManager={canAssignManager}
          managerAccess={managerAccess}
          employeePortalFields={employeePortalFields}
          onResetPassword={resetEmployeePassword}
          onClose={() => {
            setDrawerMode(null);
            setSelectedEmployee(null);
          }}
          onSave={saveEmployee}
          onRetryManagers={() => setManagerRefreshKey((key) => key + 1)}
        />
      )}

      {drawerMode === 'view' && selectedEmployee && (
        <EmployeeDrawer
          employee={selectedEmployee}
          shiftNames={shiftNamesByEmployee.get(selectedEmployee.id) ?? []}
          managerName={selectedManagerName}
          attendance={attendanceMap.get(selectedEmployee.id) ?? null}
          attendanceLoading={attendanceLoading}
          canWrite={canWrite}
          canAssignManager={canAssignManager}
          managers={managers}
          assigningManager={assigningManagerId === selectedEmployee.id}
          onAssignManager={assignManager}
          onManagerAccess={(emp) => {
            setDrawerMode(null);
            setSelectedEmployee(null);
            setManagerAccessTarget(emp);
          }}
          onDelete={(emp) => setDeleteTarget(emp)}
          onClose={() => {
            setDrawerMode(null);
            setSelectedEmployee(null);
          }}
          editAction={
            canWrite && (
              <button type="button" className={styles.secondaryButton} onClick={onEdit}>
                <Pencil size={14} /> Edit
              </button>
            )
          }
        />
      )}

      {managerAccessTarget && (
        <ManagerAccessDialog
          employee={managerAccessTarget}
          saving={managerAccessSaving}
          onClose={() => setManagerAccessTarget(null)}
          onSave={(corporateRole, officeIds) =>
            void saveManagerAccess(managerAccessTarget, corporateRole, officeIds)
          }
        />
      )}

      {statusTarget && (
        <div
          className={styles.overlay}
          onMouseDown={(event) => event.target === event.currentTarget && setStatusTarget(null)}
        >
          <section className={styles.confirmDialog} role="alertdialog" aria-modal="true">
            <h2>
              {statusTarget.status === 'Active' ? 'Deactivate employee?' : 'Activate employee?'}
            </h2>
            <p>
              Update <strong>{statusTarget.fullName}</strong> in the tenant employee record?
            </p>
            <div className={styles.confirmActions}>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => setStatusTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.primaryButton}
                onClick={() => void changeEmploymentStatus()}
              >
                Confirm
              </button>
            </div>
          </section>
        </div>
      )}

      {deleteTarget && (
        <div
          className={styles.overlay}
          onMouseDown={(event) =>
            !deleting && event.target === event.currentTarget && setDeleteTarget(null)
          }
        >
          <section
            className={styles.confirmDialog}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-employee-title"
          >
            <span className={styles.deleteIcon} aria-hidden="true">
              <Trash2 size={18} />
            </span>
            <h2 id="delete-employee-title">Delete employee?</h2>
            <p>
              Delete <strong>{deleteTarget.fullName}</strong> ({deleteTarget.employeeId})? If this
              employee has historical trips or support tickets, the account will be safely
              deactivated instead of permanently deleted.
            </p>
            <div className={styles.confirmActions}>
              <button
                type="button"
                className={styles.secondaryButton}
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.dangerButton}
                disabled={deleting}
                onClick={() => void deleteEmployee()}
              >
                {deleting ? 'Deleting…' : 'Delete employee'}
              </button>
            </div>
          </section>
        </div>
      )}

      {showImportModal && importData && (
        <div
          className={`${styles.overlay} ${styles.centered}`}
          onMouseDown={(event) => event.target === event.currentTarget && setShowImportModal(false)}
        >
          <section
            className={styles.importModal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-preview-title"
          >
            <header className={styles.drawerHeader}>
              <div>
                <h2 id="import-preview-title">Import Employees Preview</h2>
                <p>
                  Review and complete employee information before importing. Required fields:
                  Employee ID, Name, Email, Phone, City, State, PIN Code, Gender.
                </p>
              </div>
              <button
                type="button"
                className={styles.iconButton}
                onClick={() => setShowImportModal(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </header>
            <div className={styles.importModalBody}>
              <div className={styles.importSummary}>
                <span>Total: {importData.length}</span>
                <span style={{ color: '#16a34a' }}>
                  Ready: {importData.filter((e) => validateEmployee(e).length === 0).length}
                </span>
                <span style={{ color: '#dc2626' }}>
                  Incomplete: {importData.filter((e) => validateEmployee(e).length > 0).length}
                </span>
              </div>
              <div className={styles.importTableContainer}>
                <table className={styles.importTable}>
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>Employee ID *</th>
                      <th>Name *</th>
                      <th>Email *</th>
                      <th>Phone *</th>
                      <th>House/Flat</th>
                      <th>Building &amp; Street</th>
                      <th>Area/Locality</th>
                      <th>City *</th>
                      <th>State *</th>
                      <th>PIN Code *</th>
                      <th>Gender *</th>
                      <th>Manager</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {importData.map((emp, index) => {
                      const errors = validateEmployee(emp);
                      const hasErrors = errors.length > 0;
                      return (
                        <tr
                          key={index}
                          style={{ backgroundColor: hasErrors ? '#fef2f2' : 'transparent' }}
                        >
                          <td>{emp.rowIndex}</td>
                          <td>
                            <input
                              type="text"
                              value={emp.employeeId}
                              onChange={(e) => {
                                const newData = [...importData];
                                newData[index].employeeId = e.target.value;
                                setImportData(newData);
                              }}
                              style={{
                                border:
                                  hasErrors && !emp.employeeId
                                    ? '1px solid #dc2626'
                                    : '1px solid #d1d5db',
                                padding: '4px',
                                width: '100%',
                              }}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              value={emp.fullName}
                              onChange={(e) => {
                                const newData = [...importData];
                                newData[index].fullName = e.target.value;
                                setImportData(newData);
                              }}
                              style={{
                                border:
                                  hasErrors && !emp.fullName
                                    ? '1px solid #dc2626'
                                    : '1px solid #d1d5db',
                                padding: '4px',
                                width: '100%',
                              }}
                            />
                          </td>
                          <td>
                            <input
                              type="email"
                              value={emp.email}
                              onChange={(e) => {
                                const newData = [...importData];
                                newData[index].email = e.target.value;
                                setImportData(newData);
                              }}
                              style={{
                                border:
                                  hasErrors && !emp.email
                                    ? '1px solid #dc2626'
                                    : '1px solid #d1d5db',
                                padding: '4px',
                                width: '100%',
                              }}
                            />
                          </td>
                          <td>
                            <input
                              type="tel"
                              value={emp.phone}
                              onChange={(e) => {
                                const newData = [...importData];
                                newData[index].phone = e.target.value;
                                setImportData(newData);
                              }}
                              style={{
                                border:
                                  hasErrors && !emp.phone
                                    ? '1px solid #dc2626'
                                    : '1px solid #d1d5db',
                                padding: '4px',
                                width: '100%',
                              }}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              value={emp.houseFlatNumber}
                              onChange={(e) => {
                                const newData = [...importData];
                                newData[index].houseFlatNumber = e.target.value;
                                const addressParts = [
                                  e.target.value,
                                  emp.buildingAndStreet,
                                  emp.areaOrLocality,
                                  emp.city,
                                  emp.state,
                                  emp.pinCode,
                                ].filter(Boolean);
                                newData[index].homeAddress = addressParts.join(', ');
                                setImportData(newData);
                              }}
                              style={{ border: '1px solid #d1d5db', padding: '4px', width: '100%' }}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              value={emp.buildingAndStreet}
                              onChange={(e) => {
                                const newData = [...importData];
                                newData[index].buildingAndStreet = e.target.value;
                                const addressParts = [
                                  emp.houseFlatNumber,
                                  e.target.value,
                                  emp.areaOrLocality,
                                  emp.city,
                                  emp.state,
                                  emp.pinCode,
                                ].filter(Boolean);
                                newData[index].homeAddress = addressParts.join(', ');
                                setImportData(newData);
                              }}
                              style={{ border: '1px solid #d1d5db', padding: '4px', width: '100%' }}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              value={emp.areaOrLocality}
                              onChange={(e) => {
                                const newData = [...importData];
                                newData[index].areaOrLocality = e.target.value;
                                const addressParts = [
                                  emp.houseFlatNumber,
                                  emp.buildingAndStreet,
                                  e.target.value,
                                  emp.city,
                                  emp.state,
                                  emp.pinCode,
                                ].filter(Boolean);
                                newData[index].homeAddress = addressParts.join(', ');
                                setImportData(newData);
                              }}
                              style={{ border: '1px solid #d1d5db', padding: '4px', width: '100%' }}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              value={emp.city}
                              onChange={(e) => {
                                const newData = [...importData];
                                newData[index].city = e.target.value;
                                const addressParts = [
                                  emp.houseFlatNumber,
                                  emp.buildingAndStreet,
                                  emp.areaOrLocality,
                                  e.target.value,
                                  emp.state,
                                  emp.pinCode,
                                ].filter(Boolean);
                                newData[index].homeAddress = addressParts.join(', ');
                                setImportData(newData);
                              }}
                              style={{
                                border:
                                  hasErrors && !emp.city
                                    ? '1px solid #dc2626'
                                    : '1px solid #d1d5db',
                                padding: '4px',
                                width: '100%',
                              }}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              value={emp.state}
                              onChange={(e) => {
                                const newData = [...importData];
                                newData[index].state = e.target.value;
                                const addressParts = [
                                  emp.houseFlatNumber,
                                  emp.buildingAndStreet,
                                  emp.areaOrLocality,
                                  emp.city,
                                  e.target.value,
                                  emp.pinCode,
                                ].filter(Boolean);
                                newData[index].homeAddress = addressParts.join(', ');
                                setImportData(newData);
                              }}
                              style={{
                                border:
                                  hasErrors && !emp.state
                                    ? '1px solid #dc2626'
                                    : '1px solid #d1d5db',
                                padding: '4px',
                                width: '100%',
                              }}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              value={emp.pinCode}
                              onChange={(e) => {
                                const newData = [...importData];
                                newData[index].pinCode = e.target.value;
                                const addressParts = [
                                  emp.houseFlatNumber,
                                  emp.buildingAndStreet,
                                  emp.areaOrLocality,
                                  emp.city,
                                  emp.state,
                                  e.target.value,
                                ].filter(Boolean);
                                newData[index].homeAddress = addressParts.join(', ');
                                setImportData(newData);
                              }}
                              style={{
                                border:
                                  hasErrors && !emp.pinCode
                                    ? '1px solid #dc2626'
                                    : '1px solid #d1d5db',
                                padding: '4px',
                                width: '100%',
                              }}
                            />
                          </td>
                          <td>
                            <select
                              value={emp.gender}
                              onChange={(e) => {
                                const newData = [...importData];
                                newData[index].gender = e.target.value;
                                setImportData(newData);
                              }}
                              style={{
                                border:
                                  hasErrors && !emp.gender
                                    ? '1px solid #dc2626'
                                    : '1px solid #d1d5db',
                                padding: '4px',
                                width: '100%',
                              }}
                            >
                              <option value="">Select</option>
                              <option value="MALE">Male</option>
                              <option value="FEMALE">Female</option>
                              <option value="OTHER">Other</option>
                            </select>
                          </td>
                          <td>
                            <input
                              type="text"
                              value={emp.managerName}
                              onChange={(e) => {
                                const newData = [...importData];
                                newData[index].managerName = e.target.value;
                                setImportData(newData);
                              }}
                              style={{ border: '1px solid #d1d5db', padding: '4px', width: '100%' }}
                            />
                          </td>
                          <td>
                            {hasErrors ? (
                              <span style={{ color: '#dc2626', fontSize: '11px' }}>
                                Missing: {errors.join(', ')}
                              </span>
                            ) : (
                              <span style={{ color: '#16a34a', fontSize: '11px' }}>Ready</span>
                            )}
                          </td>
                          <td>
                            <button
                              type="button"
                              onClick={() => {
                                setImportData(importData.filter((_, i) => i !== index));
                              }}
                              style={{
                                color: '#dc2626',
                                background: 'transparent',
                                border: 'none',
                                cursor: 'pointer',
                                fontSize: '11px',
                              }}
                            >
                              Remove
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
            <footer className={styles.drawerFooter}>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => setShowImportModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.primaryButton}
                onClick={() => void confirmImport()}
                disabled={
                  importing ||
                  importData.filter((e) => validateEmployee(e).length === 0).length === 0
                }
              >
                {importing
                  ? 'Importing…'
                  : `Import ${importData.filter((e) => validateEmployee(e).length === 0).length} Employees`}
              </button>
            </footer>
            <AnimatePresence>
              {importing && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    backgroundColor: 'rgba(255, 255, 255, 0.95)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: '10px',
                    zIndex: 10,
                  }}
                >
                  <motion.div
                    initial={{ scale: 0.8, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ duration: 0.3 }}
                    style={{ textAlign: 'center' }}
                  >
                    <motion.div
                      animate={{ rotate: 360 }}
                      transition={{ duration: 1.5, repeat: Infinity, ease: 'linear' }}
                      style={{ marginBottom: '20px' }}
                    >
                      <Loader2 size={48} style={{ color: 'var(--brand-primary)' }} />
                    </motion.div>
                    <h3
                      style={{
                        fontSize: '18px',
                        fontWeight: 700,
                        color: 'var(--text-primary)',
                        marginBottom: '8px',
                      }}
                    >
                      Importing Employees
                    </h3>
                    <p
                      style={{
                        fontSize: '14px',
                        color: 'var(--text-muted)',
                        marginBottom: '24px',
                      }}
                    >
                      {importStatus}
                    </p>
                    <div
                      style={{
                        width: '300px',
                        height: '8px',
                        backgroundColor: 'var(--bg-surface-muted)',
                        borderRadius: '4px',
                        overflow: 'hidden',
                        marginBottom: '12px',
                      }}
                    >
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${importProgress}%` }}
                        transition={{ duration: 0.3 }}
                        style={{
                          height: '100%',
                          backgroundColor: 'var(--brand-primary)',
                          borderRadius: '4px',
                        }}
                      />
                    </div>
                    <p
                      style={{
                        fontSize: '16px',
                        fontWeight: 700,
                        color: 'var(--brand-primary)',
                      }}
                    >
                      {importProgress}%
                    </p>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </section>
        </div>
      )}
    </main>
  );
}
