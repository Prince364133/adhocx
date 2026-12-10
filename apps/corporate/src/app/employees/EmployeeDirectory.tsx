'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, ChevronDown, Download, FilterX, Loader2, Mail, Pencil, Phone, Plus, Search, Trash2, Upload, Users, X } from 'lucide-react';
import * as XLSX from 'xlsx';
import styles from './EmployeeDirectory.module.css';
import { employeeApi, schedulingApi, usersApi } from '../../lib/api/corporate';
import type { CorporateUser, Employee, Office, ShiftTemplate } from '../../lib/api/types';
import { useSession } from '../../lib/auth/SessionContext';
import { useInfiniteScroll } from '../../lib/hooks/useInfiniteScroll';
import { LazyScrollSentinel } from '../../components/common/Loading/LazyScrollSentinel';
import { TableSkeletonRows } from '../../components/common/Tables/TableSkeletonRows';
import { MetricCard } from '../../components/common/Cards/MetricCard';

const BATCH_SIZE = 20;

type DrawerMode = 'view' | 'add' | 'edit' | null;
type EmploymentStatus = 'Active' | 'Inactive';

interface EmployeeRecord {
  id: string;
  employeeId: string;
  fullName: string;
  email: string;
  phone: string;
  gender: Employee['gender'];
  costCenter: string;
  officeId: string;
  office: string;
  managerUserId: string | null;
  homeAddress: string;
  houseFlatNumber: string;
  buildingAndStreet: string;
  areaOrLocality: string;
  city: string;
  state: string;
  pinCode: string;
  status: EmploymentStatus;
}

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

type AddressField = 'houseFlatNumber' | 'buildingAndStreet' | 'areaOrLocality' | 'city' | 'state' | 'pinCode';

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
  const parts = address.split(',').map((part) => part.trim()).filter(Boolean);
  
  // Try to extract PIN code (usually last part, 6 digits)
  const pinCodeMatch = parts[parts.length - 1]?.match(/^\d{6}$/);
  const pinCode = pinCodeMatch ? pinCodeMatch[0] : '';
  
  // Try to extract state (usually second to last part)
  const state = parts.length >= 2 && !pinCodeMatch ? parts[parts.length - 1] : parts.length >= 3 ? parts[parts.length - 2] : '';
  
  // Try to extract city (usually before state)
  const city = parts.length >= 2 && !pinCodeMatch ? parts[parts.length - 2] : parts.length >= 3 ? parts[parts.length - 3] : '';
  
  // Remaining parts are address components
  const remainingParts = pinCodeMatch ? parts.slice(0, -1) : parts.length >= 3 ? parts.slice(0, -2) : parts;
  
  // Assign address fields
  if (remainingParts.length >= 3) {
    return {
      houseFlatNumber: remainingParts[0],
      buildingAndStreet: remainingParts[1],
      areaOrLocality: remainingParts[2],
      city,
      state,
      pinCode,
    };
  } else if (remainingParts.length === 2) {
    return {
      houseFlatNumber: remainingParts[0],
      buildingAndStreet: remainingParts[1],
      areaOrLocality: '',
      city,
      state,
      pinCode,
    };
  } else if (remainingParts.length === 1) {
    return {
      houseFlatNumber: '',
      buildingAndStreet: remainingParts[0],
      areaOrLocality: '',
      city,
      state,
      pinCode,
    };
  }
  
  // Fallback: use original address as building & street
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
  return ADDRESS_FIELDS.map(({ key }) => values[key].trim()).filter(Boolean).join(', ');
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
              <p className={styles.managerMessage} role="status">Loading managers…</p>
            ) : error ? (
              <div className={styles.managerError} role="alert">
                <span>Unable to load managers.</span>
                <button type="button" onClick={onRetry}>Try again</button>
              </div>
            ) : (
              <>
                {managers.length === 0 ? (
                  <p className={styles.managerMessage}>No active managers are available for this company.</p>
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

function mapEmployee(employee: Employee): EmployeeRecord {
  const homeAddress = employee.locations?.find((location) => location.isDefault)?.addressText ?? employee.locations?.[0]?.addressText ?? '';
  const addressParts = addressFields(homeAddress);
  return {
    id: employee.id,
    employeeId: employee.employeeCode,
    fullName: employee.fullName,
    email: employee.email,
    phone: employee.phoneNumber,
    gender: employee.gender,
    costCenter: employee.costCenter ?? '',
    officeId: employee.officeId,
    office: employee.office?.name ?? '',
    managerUserId: employee.managerUserId ?? null,
    homeAddress,
    ...addressParts,
    status: employee.isActive ? 'Active' : 'Inactive',
  };
}

function formatGender(gender?: string | null): string {
  const cleaned = (gender ?? '').replace(/[\s-]+$/, '').trim();
  if (!cleaned) return '-';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
}

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('');
}

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function EmployeeAvatar({ name }: { name: string }) {
  return <span className={styles.avatar} aria-hidden="true">{initials(name)}</span>;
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
      <span>{label} {required && <b>*</b>}</span>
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
  const [values, setValues] = useState<EmployeeFormValues>(() => employee ? {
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
  } : { ...INITIAL_FORM, officeId: offices[0]?.id ?? '' });
  const [saving, setSaving] = useState(false);
  const [addressEdited, setAddressEdited] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const update = <K extends keyof EmployeeFormValues,>(field: K, value: EmployeeFormValues[K]) => {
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
    setPasswordError(null);
    setSaving(true);
    try {
      const homeAddress = addressEdited ? formatAddress(values) : values.homeAddress;
      if (await onSave({ ...values, homeAddress }, !employee ? 'employee123' : undefined)) onClose();
    } finally {
      setSaving(false);
    }
  };

  const passwordSetup = !employee ? (
    <fieldset className={`${styles.fieldset} ${styles.passwordSetup}`}>
      <legend>Password Setup</legend>
      <p className={`${styles.fieldFull} ${styles.passwordHint}`}>
        Default password will be set to employee123. Employees can change their password from their employer profile.
      </p>
    </fieldset>
  ) : null;

  return (
    <div className={styles.overlay} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className={styles.drawer} role="dialog" aria-modal="true" aria-labelledby="employee-form-title">
        <header className={styles.drawerHeader}>
          <div>
            <h2 id="employee-form-title">{employee ? 'Edit employee' : 'Add employee'}</h2>
            <p>{employee ? 'Changes are saved to the tenant employee record.' : 'Create an employee record. Default password will be set to employee123.'}</p>
          </div>
          <button type="button" className={styles.iconButton} onClick={onClose} aria-label="Close"><X size={18} /></button>
        </header>
        <form className={styles.editorForm} onSubmit={submit}>
          <div className={styles.drawerBody}>
            {(managerAccess || employeePortalFields) && !employee ? (
              <>
                <fieldset className={styles.fieldset}>
                  <legend>Employee information</legend>
                  <label className={styles.field}>
                    <span>Employee Name <b>*</b></span>
                    <input required value={values.fullName} onChange={(event) => update('fullName', event.target.value)} />
                  </label>
                  <label className={styles.field}>
                    <span>Employee ID <b>*</b></span>
                    <input required value={values.employeeId} onChange={(event) => update('employeeId', event.target.value)} />
                  </label>
                  <label className={styles.field}>
                    <span>Phone Number <b>*</b></span>
                    <input required type="tel" value={values.phone} onChange={(event) => update('phone', event.target.value)} />
                  </label>
                  <label className={styles.field}>
                    <span>Email ID <b>*</b></span>
                    <input required type="email" value={values.email} onChange={(event) => update('email', event.target.value)} />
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
                    <span>Full name <b>*</b></span>
                    <input required value={values.fullName} onChange={(event) => update('fullName', event.target.value)} />
                  </label>
                  <label className={styles.field}>
                    <span>Employee ID <b>*</b></span>
                    <input required readOnly={Boolean(employee)} value={values.employeeId} onChange={(event) => update('employeeId', event.target.value)} />
                  </label>
                  <label className={styles.field}>
                    <span>Email <b>*</b></span>
                    <input required type="email" value={values.email} onChange={(event) => update('email', event.target.value)} />
                  </label>
                  <label className={styles.field}>
                    <span>Phone number <b>*</b></span>
                    <input required type="tel" value={values.phone} onChange={(event) => update('phone', event.target.value)} />
                  </label>
                  <label className={styles.field}>
                    <span>Gender <b>*</b></span>
                    <select required value={values.gender} onChange={(event) => update('gender', event.target.value as Employee['gender'])}>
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
                    <input value={values.costCenter} onChange={(event) => update('costCenter', event.target.value)} />
                  </label>
                  <label className={styles.field}>
                    <span>Office <b>*</b></span>
                    <select required value={values.officeId} onChange={(event) => update('officeId', event.target.value)}>
                      <option value="">Select an existing office</option>
                      {offices.map((office) => <option key={office.id} value={office.id}>{office.name} ({office.code})</option>)}
                    </select>
                  </label>
                  {employee && (
                <label className={styles.field}>
                  <span>Employment status</span>
                  <select value={values.status} onChange={(event) => update('status', event.target.value as EmploymentStatus)}>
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
                <p className={styles.fieldFull}>Generate and email a new unique 10-digit temporary password to {employee.email}.</p>
                <button type="button" className={styles.secondaryButton} disabled={resettingPassword} onClick={() => void resetPassword()}>
                  {resettingPassword ? 'Sending…' : 'Reset password and email employee'}
                </button>
              </fieldset>
            )}
          </div>
          <footer className={styles.drawerFooter}>
            <button type="button" className={styles.secondaryButton} onClick={onClose}>Cancel</button>
            <button type="submit" className={styles.primaryButton} disabled={saving || (!managerAccess && offices.length === 0)}>
              <Check size={15} /> {saving ? 'Saving…' : 'Save employee'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}

function EmployeeDetails({
  employee,
  managerName,
  onClose,
}: {
  employee: EmployeeRecord;
  managerName: string | null;
  onClose: () => void;
}) {
  return (
    <div className={styles.overlay} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className={styles.drawer} role="dialog" aria-modal="true" aria-labelledby="employee-detail-title">
        <header className={styles.drawerHeader}>
          <div><h2 id="employee-detail-title">Employee details</h2></div>
          <button type="button" className={styles.iconButton} onClick={onClose} aria-label="Close"><X size={18} /></button>
        </header>
        <div className={styles.drawerBody}>
          <div className={styles.profile}>
            <EmployeeAvatar name={employee.fullName} />
            <h3>{employee.fullName}</h3>
            <span className={styles.profileId}>{employee.employeeId}</span>
          </div>
          <section className={styles.detailSection}>
            <h3>Contact</h3>
            <div className={styles.detailItem}><span>Email</span><a href={`mailto:${employee.email}`}><Mail size={15} />{employee.email || 'Not provided'}</a></div>
            <div className={styles.detailItem}><span>Phone</span><a href={`tel:${employee.phone.replace(/[^\d+]/g, '')}`}><Phone size={15} />{employee.phone || 'Not provided'}</a></div>
          </section>
          <section className={styles.detailSection}>
            <h3>Address</h3>
            <div className={styles.detailItem}><span>Address</span><strong>{employee.homeAddress || 'Not provided'}</strong></div>
          </section>
          {managerName && (
            <section className={styles.detailSection}>
              <h3>Manager</h3>
              <div className={styles.detailItem}><span>Assigned manager</span><strong>{managerName}</strong></div>
            </section>
          )}
        </div>
        <footer className={styles.drawerFooter}>
          <button type="button" className={styles.secondaryButton} onClick={onClose}>Close</button>
        </footer>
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
  const { tenantId, status: sessionStatus, offices, can, claims } = useSession();
  const managerAccess = managerAccessProp || claims?.role?.toUpperCase() === 'CORPORATE_MANAGER';
  const searchParams = useSearchParams();
  const initialSearchParam = searchParams.get('search') ?? '';
  const deepLinkEmployeeId = searchParams.get('employee');
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [employeeStats, setEmployeeStats] = useState({ total: 0, active: 0, inactive: 0 });
  const [hasMore, setHasMore] = useState(false);
  const [search, setSearch] = useState(initialSearchParam);
  const [officeId, setOfficeId] = useState('');
  const [employmentStatus, setEmploymentStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [managers, setManagers] = useState<CorporateUser[]>([]);
  const [shiftTemplates, setShiftTemplates] = useState<ShiftTemplate[]>([]);
  const [shiftLoading, setShiftLoading] = useState(true);
  const [shiftLoadError, setShiftLoadError] = useState<string | null>(null);
  const [managerLoading, setManagerLoading] = useState(false);
  const [managerLoadError, setManagerLoadError] = useState<string | null>(null);
  const [managerRefreshKey, setManagerRefreshKey] = useState(0);
  const [managerAssignmentSavingId, setManagerAssignmentSavingId] = useState<string | null>(null);
  const [drawerMode, setDrawerMode] = useState<DrawerMode>(null);
  const [selectedEmployee, setSelectedEmployee] = useState<EmployeeRecord | null>(null);
  const [statusTarget, setStatusTarget] = useState<EmployeeRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EmployeeRecord | null>(null);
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
  const requestSequence = useRef(0);
  const pageRef = useRef(1);
  const employeeDeepLinkHandledRef = useRef<string | null>(null);
  const canWrite = can('employees:write');
  const canAssignManager = !managerAccess && can('users:invite');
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

  useEffect(() => {
    const paramSearch = searchParams.get('search');
    if (paramSearch !== null) {
      setSearch(paramSearch);
    }
  }, [searchParams]);

  // Notification deep link: ?employee=<id> opens the employee profile drawer.
  useEffect(() => {
    if (!deepLinkEmployeeId || managerAccess || sessionStatus === 'loading' || !tenantId) return;
    if (employeeDeepLinkHandledRef.current === deepLinkEmployeeId) return;
    if (loading) return;
    employeeDeepLinkHandledRef.current = deepLinkEmployeeId;

    const openEmployee = (employee: EmployeeRecord) => {
      setSelectedEmployee(employee);
      setDrawerMode('view');
    };

    const found = employees.find((item) => item.id === deepLinkEmployeeId);
    if (found) {
      openEmployee(found);
      return;
    }
    void employeeApi
      .get(tenantId, deepLinkEmployeeId)
      .then((employee) => openEmployee(mapEmployee(employee)))
      .catch(() => {
        setLoadError(`Linked employee ${deepLinkEmployeeId} could not be loaded.`);
      });
  }, [deepLinkEmployeeId, employees, loading, managerAccess, sessionStatus, tenantId]);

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
    usersApi.list(tenantId)
      .then((users) => {
        if (active) setManagers(users.filter((user) => user.role === 'CORPORATE_MANAGER' && user.status === 'ACTIVE'));
      })
      .catch((requestError) => {
        if (active) {
          setManagerLoadError(requestError instanceof Error ? requestError.message : 'Unable to load manager accounts.');
        }
      })
      .finally(() => {
        if (active) setManagerLoading(false);
      });

    return () => {
      active = false;
    };
  }, [canAssignManager, managerRefreshKey, tenantId]);

  useEffect(() => {
    if (!tenantId) {
      setShiftTemplates([]);
      setShiftLoading(false);
      setShiftLoadError(null);
      return;
    }

    let active = true;
    setShiftTemplates([]);
    setShiftLoading(true);
    setShiftLoadError(null);
    schedulingApi.shiftTemplates(tenantId)
      .then((templates) => {
        if (active) setShiftTemplates(templates);
      })
      .catch((requestError) => {
        if (active) {
          console.error('Failed to load employee shift assignments:', requestError);
          setShiftLoadError(requestError instanceof Error ? requestError.message : 'Unable to load employee shift assignments.');
        }
      })
      .finally(() => {
        if (active) setShiftLoading(false);
      });

    return () => {
      active = false;
    };
  }, [refreshKey, tenantId]);

  const loadEmployees = useCallback(async () => {
    const requestId = ++requestSequence.current;
    pageRef.current = 1;
    if (sessionStatus === 'loading') return;
    if (!tenantId) {
      setEmployees([]);
      setTotal(0);
      setHasMore(false);
      setLoadError('Sign in with a corporate account to view employees.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadingMore(false);
    setLoadError(null);
    setLoadMoreError(null);
    try {
      const result = await employeeApi.list(tenantId, {
        search: search.trim() || undefined,
        officeId: officeId || undefined,
        isActive: employmentStatus || undefined,
        page: 1,
        limit: BATCH_SIZE,
      });
      if (requestId !== requestSequence.current) return;
      setEmployees(result.items.map(mapEmployee));
      setTotal(result.pagination.total);
      setHasMore(1 < result.pagination.totalPages);
    } catch (requestError) {
      if (requestId === requestSequence.current) {
        setHasMore(false);
        setLoadError(requestError instanceof Error ? requestError.message : 'Unable to load employee records.');
      }
    } finally {
      if (requestId === requestSequence.current) setLoading(false);
    }
  }, [employmentStatus, officeId, search, sessionStatus, tenantId]);

  const loadMoreEmployees = useCallback(async () => {
    if (sessionStatus === 'loading' || !tenantId || loading || loadingMore || !hasMore) return;
    const requestId = requestSequence.current;
    const nextPage = pageRef.current + 1;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const result = await employeeApi.list(tenantId, {
        search: search.trim() || undefined,
        officeId: officeId || undefined,
        isActive: employmentStatus || undefined,
        page: nextPage,
        limit: BATCH_SIZE,
      });
      if (requestId !== requestSequence.current) return;
      setEmployees((current) => {
        const seen = new Set(current.map((item) => item.id));
        const appended = result.items.map(mapEmployee).filter((item) => !seen.has(item.id));
        return [...current, ...appended];
      });
      pageRef.current = nextPage;
      setTotal(result.pagination.total);
      setHasMore(nextPage < result.pagination.totalPages);
    } catch (requestError) {
      if (requestId === requestSequence.current) {
        setLoadMoreError(requestError instanceof Error ? requestError.message : 'Unable to load more employees.');
      }
    } finally {
      if (requestId === requestSequence.current) setLoadingMore(false);
    }
  }, [employmentStatus, hasMore, loading, loadingMore, officeId, search, sessionStatus, tenantId]);

  const sentinelRef = useInfiniteScroll({
    enabled: !loading && !loadingMore && hasMore && !loadError && !loadMoreError && !!tenantId,
    onLoadMore: () => {
      void loadMoreEmployees();
    },
  });

  useEffect(() => {
    void loadEmployees();
  }, [loadEmployees, refreshKey]);

  // Tenant-wide totals for the summary cards — intentionally ignores the
  // search / office / status filters so the numbers stay stable while filtering.
  useEffect(() => {
    if (managerAccess || sessionStatus === 'loading' || !tenantId) {
      setEmployeeStats({ total: 0, active: 0, inactive: 0 });
      return;
    }
    let active = true;
    const countFor = (isActive?: string) =>
      employeeApi
        .list(tenantId, { isActive, page: 1, limit: 1 })
        .then((result) => result.pagination.total)
        .catch(() => 0);
    Promise.all([countFor(), countFor('true'), countFor('false')]).then(
      ([totalCount, activeTotal, inactiveTotal]) => {
        if (active) setEmployeeStats({ total: totalCount, active: activeTotal, inactive: inactiveTotal });
      },
    );
    return () => {
      active = false;
    };
  }, [managerAccess, refreshKey, sessionStatus, tenantId]);

  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 3200);
  };

  const saveEmployee = async (values: EmployeeFormValues, temporaryPassword?: string): Promise<boolean> => {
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
          ...(managerAccess ? {} : {
            gender: values.gender,
            costCenter: values.costCenter.trim() || undefined,
            officeId: values.officeId,
            ...(canAssignManager && values.managerUserId ? { managerUserId: values.managerUserId } : {}),
          }),
        });
        const credentialMessages = {
          SENT: 'Employee created. A unique temporary password was emailed.',
          DELIVERY_FAILED: 'Employee created, but the password email failed. Check email delivery and reset the password.',
          EXISTING_ACCOUNT: 'Employee linked to an existing account; its password was not changed. Use Reset password if needed.',
          UNAVAILABLE: 'Employee created, but a login account could not be provisioned. Check the phone number and account status.',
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
      notify(requestError instanceof Error ? requestError.message : 'Unable to reset employee password.');
      return false;
    }
  };

  const assignManager = async (employee: EmployeeRecord, managerUserId: string) => {
    if (!tenantId || !canAssignManager) return;
    setManagerAssignmentSavingId(employee.id);
    try {
      await employeeApi.update(tenantId, employee.id, { managerUserId: managerUserId || null });
      setEmployees((current) => current.map((item) =>
        item.id === employee.id ? { ...item, managerUserId: managerUserId || null } : item,
      ));
      notify(managerUserId ? 'Manager assigned to employee.' : 'Manager assignment removed.');
    } catch (requestError) {
      notify(requestError instanceof Error ? requestError.message : 'Unable to assign manager.');
    } finally {
      setManagerAssignmentSavingId(null);
    }
  };

  const changeEmploymentStatus = async () => {
    if (!tenantId || !statusTarget) return;
    try {
      await employeeApi.update(tenantId, statusTarget.id, { isActive: statusTarget.status !== 'Active' });
      setRefreshKey((key) => key + 1);
      notify(`${statusTarget.fullName} is now ${statusTarget.status === 'Active' ? 'inactive' : 'active'}.`);
    } catch (requestError) {
      notify(requestError instanceof Error ? requestError.message : 'Unable to update employee status.');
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
      notify(requestError instanceof Error ? requestError.message : 'Unable to delete employee.');
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const exportCsv = () => {
    const headings = ['Employee Name', 'Employee ID', 'Phone Number', 'Email ID', 'Address'];
    const rows = employees.map((employee) => [
      employee.fullName,
      employee.employeeId,
      employee.phone,
      employee.email,
      employee.homeAddress,
    ]);
    const content = [headings, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'employee-directory.csv';
    link.click();
    URL.revokeObjectURL(url);
    notify(`Exported ${employees.length} loaded employees.`);
  };

  const filtersActive = Boolean(search || officeId || employmentStatus);

  const selectStatusFilter = (value: 'true' | 'false') => {
    setEmploymentStatus((current) => (current === value ? '' : value));
  };

  const clearFilters = () => {
    setSearch('');
    setOfficeId('');
    setEmploymentStatus('');
  };

  const openEditor = (employee: EmployeeRecord | null) => {
    setSelectedEmployee(employee);
    setDrawerMode(employee ? 'edit' : 'add');
  };

  const toggleSelectEmployee = (employeeId: string) => {
    setSelectedEmployeeIds((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(employeeId)) {
        newSet.delete(employeeId);
      } else {
        newSet.add(employeeId);
      }
      return newSet;
    });
  };

  const toggleSelectAll = () => {
    if (selectedEmployeeIds.size === employees.length) {
      setSelectedEmployeeIds(new Set());
    } else {
      setSelectedEmployeeIds(new Set(employees.map((e) => e.id)));
    }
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
        // Helper to get value with case-insensitive key matching
        const getValue = (keys: string[], fallback = '') => {
          for (const key of keys) {
            if (row[key] !== undefined && row[key] !== null && row[key] !== '') {
              return String(row[key]).trim();
            }
          }
          return fallback;
        };

        const genderValue = getValue(['Gender', 'gender', 'GENDER']);
        // Normalize gender values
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
          buildingAndStreet: getValue(['Building and street', 'Building & Street', 'Building and Street']),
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
            getValue(['PIN Code', 'PIN code', 'Pin Code', 'pinCode', 'PINCODE'])
          ].filter(Boolean).join(', '),
        };
      });
      parsedData.forEach((item: any, idx: number) => item.rowIndex = idx + 1);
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
    return managers.find((manager) => {
      const displayName = manager.fullName || manager.email || manager.phone || '';
      return displayName.trim().toLowerCase() === normalizedName;
    })?.id || null;
  };

  const confirmImport = async () => {
    if (!importData || !tenantId) return;
    setImporting(true);
    setImportProgress(0);
    setImportStatus('Starting import...');
    let successCount = 0;
    let errorCount = 0;
    const totalEmployees = importData.length;
    const batchSize = 10;
    const maxRetries = 3;
    const validEmployees = importData.filter(emp => validateEmployee(emp).length === 0);
    const invalidCount = importData.length - validEmployees.length;
    if (invalidCount > 0) errorCount += invalidCount;
    for (let i = 0; i < validEmployees.length; i += batchSize) {
      const batch = validEmployees.slice(i, i + batchSize);
      const batchPromises = batch.map(async (emp, batchIndex) => {
        const globalIndex = i + batchIndex;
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
            await new Promise(resolve => setTimeout(resolve, Math.pow(2, attempt - 1) * 1000));
          }
        }
      });
      const results = await Promise.all(batchPromises);
      results.forEach((result) => {
        if (result && result.success) successCount++;
        else errorCount++;
      });
      const processedCount = Math.min(i + batchSize, validEmployees.length);
      setImportProgress(Math.round((processedCount / totalEmployees) * 100));
      setImportStatus(`Processed ${processedCount} of ${totalEmployees} employees...`);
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

  return (
    <main className={styles.page}>
      <div className={styles.heading}>
        <div>
          <div className={styles.eyebrow}>MANAGER ACCESS <span> / </span> EMPLOYEES</div>
          <h1>Employees</h1>
          <p>Employees associated with your authorized scope.</p>
        </div>
        <div className={styles.headerActions}>
          <input
            type="file"
            id="import-excel"
            accept=".xlsx,.xls,.csv"
            style={{ display: 'none' }}
            onChange={handleImport}
            disabled={importing || loading}
          />
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => document.getElementById('import-excel')?.click()}
            disabled={importing || loading}
          >
            <Upload size={15} /> {importing ? 'Importing…' : 'Import'}
          </button>
          <button type="button" className={styles.secondaryButton} onClick={exportCsv} disabled={loading || employees.length === 0}>
            <Download size={15} /> Export CSV
          </button>
          {canWrite && (
            <button type="button" className={styles.primaryButton} onClick={() => openEditor(null)} disabled={!managerAccess && offices.length === 0}>
              <Plus size={16} /> Add employee
            </button>
          )}
        </div>
      </div>

      {!managerAccess && canWrite && offices.length === 0 && !loading && (
        <p role="status" className={styles.dataNotice}>Register an office before adding employees. Existing records remain available below.</p>
      )}
      {canAssignManager && managerLoadError && (
        <p role="alert" className={styles.dataNotice}>Manager assignment is unavailable: {managerLoadError}</p>
      )}

      {!managerAccess && (
        <section className={styles.metrics} aria-label="Employee summary">
          <MetricCard label="Total employees" value={employeeStats.total} icon={<Users size={18} />} highlightColor="var(--brand-primary)" onClick={() => setEmploymentStatus('')} active={!employmentStatus} />
          <MetricCard label="Active employees" value={employeeStats.active} icon={<Check size={18} />} highlightColor="var(--color-success)" onClick={() => selectStatusFilter('true')} active={employmentStatus === 'true'} />
          <MetricCard label="Inactive employees" value={employeeStats.inactive} icon={<Users size={18} />} category="info" onClick={() => selectStatusFilter('false')} active={employmentStatus === 'false'} />
        </section>
      )}

      <div style={{ backgroundColor: 'var(--color-info-bg)', border: '1px solid var(--color-info-border)', color: 'var(--color-info)', padding: '12px 16px', borderRadius: '8px', marginBottom: '16px', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '10px' }}>
        <Mail size={16} aria-hidden="true" />
        <span>Default Password: All employees have the default password employee123. Employees can change their password from their employer profile.</span>
      </div>

      <section className={styles.directory} aria-label="Employee records">
        {!managerAccess && (
          <div className={styles.toolbar}>
            <label className={styles.searchBox}>
              <Search size={16} />
              <input aria-label="Search employees" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, ID, email or phone…" />
            </label>
            {filtersActive && <button type="button" className={styles.clearFilters} onClick={clearFilters}><FilterX size={14} /> Clear filters</button>}
          </div>
        )}

        {selectedEmployeeIds.size > 0 && (
          <div style={{ padding: '12px 16px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '8px', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{ fontSize: '13px', fontWeight: 600 }}>{selectedEmployeeIds.size} employee{selectedEmployeeIds.size > 1 ? 's' : ''} selected</span>
            <button type="button" className={styles.secondaryButton} onClick={() => setBulkAction('delete')} disabled={bulkProcessing}>
              <Trash2 size={14} /> Delete
            </button>
            <button type="button" className={styles.secondaryButton} onClick={() => setBulkAction('activate')} disabled={bulkProcessing}>
              <Check size={14} /> Activate
            </button>
            <button type="button" className={styles.secondaryButton} onClick={() => setBulkAction('deactivate')} disabled={bulkProcessing}>
              <Users size={14} /> Deactivate
            </button>
            <button type="button" className={styles.secondaryButton} onClick={() => setSelectedEmployeeIds(new Set())} disabled={bulkProcessing}>
              Clear selection
            </button>
          </div>
        )}

        {bulkAction && (
          <div className={styles.overlay} onMouseDown={(event) => event.target === event.currentTarget && setBulkAction(null)}>
            <section className={styles.confirmDialog} role="alertdialog" aria-modal="true">
              <h2>{bulkAction === 'delete' ? 'Delete selected employees?' : bulkAction === 'activate' ? 'Activate selected employees?' : 'Deactivate selected employees?'}</h2>
              <p>Are you sure you want to {bulkAction} {selectedEmployeeIds.size} employee{selectedEmployeeIds.size > 1 ? 's' : ''}?</p>
              <div className={styles.confirmActions}>
                <button type="button" className={styles.secondaryButton} onClick={() => setBulkAction(null)} disabled={bulkProcessing}>Cancel</button>
                <button type="button" className={styles.primaryButton} onClick={() => void handleBulkAction()} disabled={bulkProcessing}>
                  {bulkProcessing ? 'Processing…' : 'Confirm'}
                </button>
              </div>
            </section>
          </div>
        )}

        {shiftLoadError && (
          <p role="alert" style={{ color: 'var(--color-error)', marginBottom: 12 }}>
            Unable to load shift names: {shiftLoadError}
          </p>
        )}

        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <colgroup>
              <col style={{ width: 44 }} />
              <col />
              <col style={{ width: 95 }} />
              <col style={{ width: 125 }} />
              <col style={{ width: 200 }} />
              <col style={{ width: 100 }} />
              <col style={{ width: 120 }} />
              <col />
              {!managerAccess && <col style={{ width: 130 }} />}
              {!managerAccess && <col style={{ width: 64 }} />}
            </colgroup>
            <thead><tr><th style={{ width: '40px' }}><input type="checkbox" checked={selectedEmployeeIds.size === employees.length && employees.length > 0} onChange={toggleSelectAll} aria-label="Select all employees" /></th><th>Employee Name</th><th>Employee ID</th><th>Phone Number</th><th>Email ID</th><th>Gender</th><th>Shift Name</th><th>Address</th>{!managerAccess && <th>Manager</th>}{!managerAccess && <th><span className={styles.srOnly}>Actions</span></th>}</tr></thead>
            <tbody>
              {loading && <TableSkeletonRows columns={managerAccess ? 8 : 10} rows={8} />}
              {!loading && loadError && (
                <tr><td className={styles.emptyState} colSpan={managerAccess ? 8 : 10}>
                  <strong>Unable to load employees</strong><span>{loadError}</span>
                  <button type="button" onClick={() => setRefreshKey((key) => key + 1)}>Try again</button>
                </td></tr>
              )}
              {!loading && !loadError && employees.length === 0 && (
                <tr><td className={styles.emptyState} colSpan={managerAccess ? 8 : 10}>
                  {!managerAccess && <Users size={22} />}<strong>No employees found</strong>
                  {!managerAccess && <span>{filtersActive ? 'Try adjusting the filters.' : 'This tenant has no employee records yet.'}</span>}
                  {!managerAccess && filtersActive && <button type="button" onClick={clearFilters}>Clear filters</button>}
                </td></tr>
              )}
              {!loading && !loadError && employees.map((employee) => {
                const hasDuplicatePhone = employees.some((e) => e.id !== employee.id && e.phone === employee.phone);
                const manager = managers.find((m) => m.id === employee.managerUserId);
                return (
                <tr 
                  key={employee.id} 
                  style={hasDuplicatePhone ? { backgroundColor: 'var(--color-error-bg)' } : undefined}
                  onClick={() => { setSelectedEmployee(employee); setDrawerMode('view'); }}
                  className={styles.clickableRow}
                >
                  <td>
                    <button
                      type="button"
                      className={`${styles.avatarSelect} ${selectedEmployeeIds.has(employee.id) ? styles.avatarSelectActive : ''}`}
                      aria-pressed={selectedEmployeeIds.has(employee.id)}
                      aria-label={`${selectedEmployeeIds.has(employee.id) ? 'Deselect' : 'Select'} ${employee.fullName}`}
                      onClick={(e) => { e.stopPropagation(); toggleSelectEmployee(employee.id); }}
                    >
                      <EmployeeAvatar name={employee.fullName} />
                      {selectedEmployeeIds.has(employee.id) && <span className={styles.avatarCheck}><Check size={10} /></span>}
                    </button>
                  </td>
                  <td><div className={styles.employeeCell}><div className={styles.employeeIdentity}><strong>{employee.fullName}</strong></div></div></td>
                  <td className={styles.employeeCode}>{employee.employeeId}</td>
                  <td>
                    <a className={styles.phoneLink} href={`tel:${employee.phone.replace(/[^\d+]/g, '')}`}>{employee.phone}</a>
                    {hasDuplicatePhone && <span style={{ color: 'var(--color-error)', marginLeft: '8px' }}>⚠ Duplicate</span>}
                  </td>
                  <td>{employee.email || 'Not provided'}</td>
                  <td>{formatGender(employee.gender)}</td>
                  <td className={styles.cellCenter}>
                    {shiftLoading
                      ? 'Loading…'
                      : shiftLoadError
                      ? 'Unavailable'
                      : shiftNamesByEmployee.get(employee.id)?.join(', ') || '-'}
                  </td>
                  <td className={styles.addressCell}>{employee.homeAddress || '-'}</td>
                  {!managerAccess && <td className={styles.cellCenter}>{manager?.fullName || manager?.email || '-'}</td>}
                  {!managerAccess && <td><div className={styles.rowActions}>
                    <button type="button" className={styles.actionButton} aria-label={`Edit ${employee.fullName}`} title="Edit employee" onClick={(e) => { e.stopPropagation(); openEditor(employee); }}><Pencil size={15} /></button>
                    <button type="button" className={styles.actionButton} aria-label={`Delete ${employee.fullName}`} title="Delete employee" onClick={(e) => { e.stopPropagation(); setDeleteTarget(employee); }}><Trash2 size={15} /></button>
                  </div></td>}
                </tr>
              );
              })}
            </tbody>
          </table>
        </div>

        {!loading && !loadError && (
          <LazyScrollSentinel
            sentinelRef={sentinelRef}
            hasMore={hasMore}
            loadingMore={loadingMore}
            error={loadMoreError}
            onRetry={() => void loadMoreEmployees()}
            label="Loading more employees…"
          />
        )}
      </section>

      {!managerAccess && <p className={styles.dataNotice}><span /> This page reads and writes employee records through the authenticated tenant API.</p>}
      {toast && <div className={styles.toast} role="status">{toast}</div>}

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
          onClose={() => { setDrawerMode(null); setSelectedEmployee(null); }}
          onSave={saveEmployee}
          onRetryManagers={() => setManagerRefreshKey((key) => key + 1)}
        />
      )}
      {!managerAccess && drawerMode === 'view' && selectedEmployee && (
        <EmployeeDetails
          employee={selectedEmployee}
          managerName={selectedManagerName}
          onClose={() => { setDrawerMode(null); setSelectedEmployee(null); }}
        />
      )}
      {statusTarget && (
        <div className={styles.overlay} onMouseDown={(event) => event.target === event.currentTarget && setStatusTarget(null)}>
          <section className={styles.confirmDialog} role="alertdialog" aria-modal="true">
            <h2>{statusTarget.status === 'Active' ? 'Deactivate employee?' : 'Activate employee?'}</h2>
            <p>Update <strong>{statusTarget.fullName}</strong> in the tenant employee record?</p>
            <div className={styles.confirmActions}>
              <button type="button" className={styles.secondaryButton} onClick={() => setStatusTarget(null)}>Cancel</button>
              <button type="button" className={styles.primaryButton} onClick={() => void changeEmploymentStatus()}>Confirm</button>
            </div>
          </section>
        </div>
      )}
      {deleteTarget && (
        <div className={styles.overlay} onMouseDown={(event) => !deleting && event.target === event.currentTarget && setDeleteTarget(null)}>
          <section className={styles.confirmDialog} role="alertdialog" aria-modal="true" aria-labelledby="delete-employee-title">
            <span className={styles.deleteIcon} aria-hidden="true"><Trash2 size={18} /></span>
            <h2 id="delete-employee-title">Delete employee?</h2>
            <p>
              Delete <strong>{deleteTarget.fullName}</strong> ({deleteTarget.employeeId})? If this employee has historical trips or support tickets, the account will be safely deactivated instead of permanently deleted.
            </p>
            <div className={styles.confirmActions}>
              <button type="button" className={styles.secondaryButton} disabled={deleting} onClick={() => setDeleteTarget(null)}>Cancel</button>
              <button type="button" className={styles.dangerButton} disabled={deleting} onClick={() => void deleteEmployee()}>
                {deleting ? 'Deleting…' : 'Delete employee'}
              </button>
            </div>
          </section>
        </div>
      )}
      {showImportModal && importData && (
        <div className={`${styles.overlay} ${styles.centered}`} onMouseDown={(event) => event.target === event.currentTarget && setShowImportModal(false)}>
          <section className={styles.importModal} role="dialog" aria-modal="true" aria-labelledby="import-preview-title">
            <header className={styles.drawerHeader}>
              <div>
                <h2 id="import-preview-title">Import Employees Preview</h2>
                <p>Review and complete employee information before importing. Required fields: Employee ID, Name, Email, Phone, City, State, PIN Code, Gender.</p>
              </div>
              <button type="button" className={styles.iconButton} onClick={() => setShowImportModal(false)} aria-label="Close"><X size={18} /></button>
            </header>
            <div className={styles.importModalBody}>
              <div className={styles.importSummary}>
                <span>Total: {importData.length}</span>
                <span style={{color: '#16a34a'}}>Ready: {importData.filter(e => validateEmployee(e).length === 0).length}</span>
                <span style={{color: '#dc2626'}}>Incomplete: {importData.filter(e => validateEmployee(e).length > 0).length}</span>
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
                      <th>Building & Street</th>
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
                        <tr key={index} style={{backgroundColor: hasErrors ? '#fef2f2' : 'transparent'}}>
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
                              style={{border: hasErrors && !emp.employeeId ? '1px solid #dc2626' : '1px solid #d1d5db', padding: '4px', width: '100%'}}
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
                              style={{border: hasErrors && !emp.fullName ? '1px solid #dc2626' : '1px solid #d1d5db', padding: '4px', width: '100%'}}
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
                              style={{border: hasErrors && !emp.email ? '1px solid #dc2626' : '1px solid #d1d5db', padding: '4px', width: '100%'}}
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
                              style={{border: hasErrors && !emp.phone ? '1px solid #dc2626' : '1px solid #d1d5db', padding: '4px', width: '100%'}}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              value={emp.houseFlatNumber}
                              onChange={(e) => {
                                const newData = [...importData];
                                newData[index].houseFlatNumber = e.target.value;
                                const addressParts = [e.target.value, emp.buildingAndStreet, emp.areaOrLocality, emp.city, emp.state, emp.pinCode].filter(Boolean);
                                newData[index].homeAddress = addressParts.join(', ');
                                setImportData(newData);
                              }}
                              style={{border: '1px solid #d1d5db', padding: '4px', width: '100%'}}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              value={emp.buildingAndStreet}
                              onChange={(e) => {
                                const newData = [...importData];
                                newData[index].buildingAndStreet = e.target.value;
                                const addressParts = [emp.houseFlatNumber, e.target.value, emp.areaOrLocality, emp.city, emp.state, emp.pinCode].filter(Boolean);
                                newData[index].homeAddress = addressParts.join(', ');
                                setImportData(newData);
                              }}
                              style={{border: '1px solid #d1d5db', padding: '4px', width: '100%'}}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              value={emp.areaOrLocality}
                              onChange={(e) => {
                                const newData = [...importData];
                                newData[index].areaOrLocality = e.target.value;
                                const addressParts = [emp.houseFlatNumber, emp.buildingAndStreet, e.target.value, emp.city, emp.state, emp.pinCode].filter(Boolean);
                                newData[index].homeAddress = addressParts.join(', ');
                                setImportData(newData);
                              }}
                              style={{border: '1px solid #d1d5db', padding: '4px', width: '100%'}}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              value={emp.city}
                              onChange={(e) => {
                                const newData = [...importData];
                                newData[index].city = e.target.value;
                                const addressParts = [emp.houseFlatNumber, emp.buildingAndStreet, emp.areaOrLocality, e.target.value, emp.state, emp.pinCode].filter(Boolean);
                                newData[index].homeAddress = addressParts.join(', ');
                                setImportData(newData);
                              }}
                              style={{border: hasErrors && !emp.city ? '1px solid #dc2626' : '1px solid #d1d5db', padding: '4px', width: '100%'}}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              value={emp.state}
                              onChange={(e) => {
                                const newData = [...importData];
                                newData[index].state = e.target.value;
                                const addressParts = [emp.houseFlatNumber, emp.buildingAndStreet, emp.areaOrLocality, emp.city, e.target.value, emp.pinCode].filter(Boolean);
                                newData[index].homeAddress = addressParts.join(', ');
                                setImportData(newData);
                              }}
                              style={{border: hasErrors && !emp.state ? '1px solid #dc2626' : '1px solid #d1d5db', padding: '4px', width: '100%'}}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              value={emp.pinCode}
                              onChange={(e) => {
                                const newData = [...importData];
                                newData[index].pinCode = e.target.value;
                                const addressParts = [emp.houseFlatNumber, emp.buildingAndStreet, emp.areaOrLocality, emp.city, emp.state, e.target.value].filter(Boolean);
                                newData[index].homeAddress = addressParts.join(', ');
                                setImportData(newData);
                              }}
                              style={{border: hasErrors && !emp.pinCode ? '1px solid #dc2626' : '1px solid #d1d5db', padding: '4px', width: '100%'}}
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
                              style={{border: hasErrors && !emp.gender ? '1px solid #dc2626' : '1px solid #d1d5db', padding: '4px', width: '100%'}}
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
                              style={{border: '1px solid #d1d5db', padding: '4px', width: '100%'}}
                            />
                          </td>
                          <td>
                            {hasErrors ? <span style={{ color: '#dc2626', fontSize: '11px' }}>Missing: {errors.join(', ')}</span> : <span style={{ color: '#16a34a', fontSize: '11px' }}>Ready</span>}
                          </td>
                          <td>
                            <button type="button" onClick={() => {
                              const newData = importData.filter((_, i) => i !== index);
                              setImportData(newData);
                            }} style={{ color: '#dc2626', background: 'transparent', border: 'none', cursor: 'pointer', fontSize: '11px' }}>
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
              <button type="button" className={styles.secondaryButton} onClick={() => setShowImportModal(false)}>Cancel</button>
              <button
                type="button"
                className={styles.primaryButton}
                onClick={() => void confirmImport()}
                disabled={importing || importData.filter(e => validateEmployee(e).length === 0).length === 0}
              >
                {importing ? 'Importing…' : `Import ${importData.filter(e => validateEmployee(e).length === 0).length} Employees`}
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
                    <h3 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '8px' }}>
                      Importing Employees
                    </h3>
                    <p style={{ fontSize: '14px', color: 'var(--text-muted)', marginBottom: '24px' }}>
                      {importStatus}
                    </p>
                    <div style={{ width: '300px', height: '8px', backgroundColor: 'var(--bg-surface-muted)', borderRadius: '4px', overflow: 'hidden', marginBottom: '12px' }}>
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
                    <p style={{ fontSize: '16px', fontWeight: 700, color: 'var(--brand-primary)' }}>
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
