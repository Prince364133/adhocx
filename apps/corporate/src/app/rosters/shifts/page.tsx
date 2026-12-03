'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarClock, Check, CheckCircle2, Clock3, Layers, Plus, Search, Users, X } from 'lucide-react';
import { ContentLoadingSkeleton } from '@adhocx/ui/page-loading';
import { employeeApi, schedulingApi } from '../../../lib/api/corporate';
import type { Employee, ShiftAssignmentImportResult, ShiftTemplate } from '../../../lib/api/types';
import styles from './ShiftManagement.module.css';
import LazyScrollSentinel from '../../../components/common/LazyScrollSentinel';
import { useLazySlice } from '../../../lib/hooks/useInfiniteScroll';
import { useSession } from '../../../lib/auth/SessionContext';

const weekdays = [
  { day: 1, label: 'Mon' },
  { day: 2, label: 'Tue' },
  { day: 3, label: 'Wed' },
  { day: 4, label: 'Thu' },
  { day: 5, label: 'Fri' },
  { day: 6, label: 'Sat' },
  { day: 7, label: 'Sun' },
];

type ShiftField = 'name' | 'loginTime' | 'logoutTime' | 'weekdays';
type ShiftStatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

const shiftFormKey = (value: {
  name: string;
  loginTime: string;
  logoutTime: string;
  isActive: boolean;
  weekdays: number[];
  employeeIds: string[];
}) =>
  JSON.stringify({
    name: value.name.trim(),
    loginTime: value.loginTime,
    logoutTime: value.logoutTime,
    isActive: value.isActive,
    weekdays: [...value.weekdays].sort((a, b) => a - b),
    employeeIds: [...value.employeeIds].sort(),
  });

export default function ShiftManagementPage() {
  const { tenantId, corporateRole } = useSession();
  const canCreateShifts = corporateRole !== 'TRANSPORT';
  const [shifts, setShifts] = useState<ShiftTemplate[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<ShiftField, string>>>({});
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [importResult, setImportResult] = useState<ShiftAssignmentImportResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<ShiftStatusFilter>('ALL');
  const [baselineFormKey, setBaselineFormKey] = useState<string | null>(null);
  const importFileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({
    name: '',
    loginTime: '',
    logoutTime: '',
    isActive: true,
    weekdays: [] as number[],
    employeeIds: [] as string[],
  });

  const loadShifts = useCallback(async () => {
    if (!tenantId) {
      setShifts([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const [shiftTemplates, employeePage] = await Promise.all([
        schedulingApi.shiftTemplates(tenantId),
        employeeApi.list(tenantId, { limit: 1000 }),
      ]);
      setShifts(shiftTemplates);
      setEmployees(employeePage.items ?? []);
    } catch (err) {
      console.error('Failed to load shift templates:', err);
      setError('Unable to load tenant shift templates. Please try again.');
    } finally {
      setIsLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    void loadShifts();
  }, [loadShifts]);

  useEffect(() => {
    if (!showCreateForm) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving) {
        setShowCreateForm(false);
        setEditingId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showCreateForm, isSaving]);

  const createShift = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!tenantId) return;

    const nextFieldErrors: Partial<Record<ShiftField, string>> = {};
    if (!form.name.trim()) nextFieldErrors.name = 'Enter a shift template name.';
    if (!form.loginTime) nextFieldErrors.loginTime = 'Choose a login time.';
    if (!form.logoutTime) nextFieldErrors.logoutTime = 'Choose a logout time.';
    if (form.weekdays.length === 0) nextFieldErrors.weekdays = 'Select at least one working day.';
    setFieldErrors(nextFieldErrors);

    if (Object.keys(nextFieldErrors).length > 0) {
      return;
    }

    setIsSaving(true);
    setFormError(null);
    try {
      const shiftBody = {
        name: form.name.trim(),
        loginTime: form.loginTime,
        logoutTime: form.logoutTime,
        weekdays: form.weekdays,
        isActive: form.isActive,
        employeeIds: form.employeeIds,
      };
      if (editingId) {
        await schedulingApi.updateShiftTemplate(tenantId, editingId, shiftBody);
      } else {
        await schedulingApi.createShiftTemplate(tenantId, shiftBody);
      }
      setShowCreateForm(false);
      setEditingId(null);
      setBaselineFormKey(null);
      setForm({ name: '', loginTime: '', logoutTime: '', isActive: true, weekdays: [], employeeIds: [] });
      await loadShifts();
    } catch (err) {
      console.error('Failed to create shift template:', err);
      setFormError(err instanceof Error ? err.message : 'Unable to create the shift template. Check the details and try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const downloadImportTemplate = () => {
    const blob = new Blob(
      ['\uFEFFEmployee Name,Employee ID,Phone Number,Email ID,Address\r\n'],
      { type: 'text/csv;charset=utf-8' },
    );
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'employee-shift-assignment-template.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const importEmployees = async (file?: File) => {
    if (!file || !tenantId || !editingId) return;
    setIsImporting(true);
    setImportError(null);
    setImportResult(null);
    try {
      const result = await schedulingApi.importShiftEmployees(tenantId, editingId, file);
      setImportResult(result);
      setForm((current) => ({
        ...current,
        employeeIds: [...new Set([...current.employeeIds, ...result.addedEmployeeIds])],
      }));
      await loadShifts();
    } catch (err) {
      console.error('Failed to import shift employees:', err);
      setImportError(err instanceof Error ? err.message : 'Unable to import this employee file.');
    } finally {
      setIsImporting(false);
    }
  };

  const clearFieldError = (field: ShiftField) => {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  };

  const toggleWeekday = (day: number) => {
    setForm((current) => ({
      ...current,
      weekdays: current.weekdays.includes(day)
        ? current.weekdays.filter((value) => value !== day)
        : [...current.weekdays, day].sort((a, b) => a - b),
    }));
    clearFieldError('weekdays');
  };

  const toggleEmployee = (employeeId: string) => {
    setForm((current) => ({
      ...current,
      employeeIds: current.employeeIds.includes(employeeId)
        ? current.employeeIds.filter((id) => id !== employeeId)
        : [...current.employeeIds, employeeId],
    }));
  };

  const searchTerm = employeeSearch.trim().toLowerCase();
  const availableEmployees = employees.filter((employee) => {
    const matchesSearch = !searchTerm
      || employee.fullName.toLowerCase().includes(searchTerm)
      || employee.employeeCode.toLowerCase().includes(searchTerm);
    return matchesSearch;
  });
  const assignedToOtherShifts = new Set(
    shifts
      .filter((shift) => shift.id !== editingId)
      .flatMap((shift) => shift.employeeIds ?? []),
  );
  const currentFormKey = shiftFormKey(form);
  const isEditUnchanged = Boolean(editingId) && baselineFormKey !== null && currentFormKey === baselineFormKey;

  const filteredShifts = shifts
    .filter((shift) => {
      if (statusFilter === 'ALL') return true;
      return statusFilter === 'ACTIVE' ? shift.isActive : !shift.isActive;
    })
    .sort((a, b) => Number(Boolean(b.isActive)) - Number(Boolean(a.isActive)));
  const { visibleItems: visibleShifts, hasMore, sentinelRef } = useLazySlice(filteredShifts, `${statusFilter}:${filteredShifts.length}`, 20);

  const totalTemplates = shifts.length;
  const activeTemplates = shifts.filter((shift) => shift.isActive).length;
  const assignedEmployees = new Set(shifts.flatMap((shift) => shift.employeeIds ?? [])).size;

  const summaryCards = [
    {
      label: 'Total Shift Templates',
      value: totalTemplates,
      icon: <Layers size={17} />,
      accent: 'var(--brand-primary)',
      tint: 'var(--brand-primary-subtle, rgba(87, 40, 178, .08))',
    },
    {
      label: 'Active Templates',
      value: activeTemplates,
      icon: <CheckCircle2 size={17} />,
      accent: '#16A34A',
      tint: '#ECFDF5',
    },
    {
      label: 'Assigned Employees',
      value: assignedEmployees,
      icon: <Users size={17} />,
      accent: '#7C3AED',
      tint: 'rgba(124, 58, 237, .09)',
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.02em', margin: 0 }}>
            Schedule Management
          </h1>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
            Saved tenant shift templates and working days
          </p>
        </div>
        {canCreateShifts && (
          <button
            type="button"
            onClick={() => {
              setEditingId(null);
              setBaselineFormKey(null);
              setForm({ name: '', loginTime: '', logoutTime: '', isActive: true, weekdays: [], employeeIds: [] });
              setFormError(null);
              setFieldErrors({});
              setEmployeeSearch('');
              setImportResult(null);
              setImportError(null);
              setShowCreateForm((shown) => !shown);
            }}
            disabled={!tenantId}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '10px 18px',
              border: '1px solid var(--brand-primary, #5728B2)',
              borderRadius: 10,
              background: 'linear-gradient(135deg, var(--brand-primary, #5728B2) 0%, #7C3AED 100%)',
              color: '#fff',
              fontSize: 13,
              fontWeight: 650,
              letterSpacing: '0.01em',
              cursor: tenantId ? 'pointer' : 'not-allowed',
              opacity: tenantId ? 1 : 0.6,
              boxShadow: '0 4px 14px rgba(87, 40, 178, .28)',
              transition: 'transform .15s ease, box-shadow .15s ease, filter .15s ease',
            }}
            onMouseEnter={(event) => { event.currentTarget.style.transform = 'translateY(-1px)'; event.currentTarget.style.boxShadow = '0 6px 18px rgba(87, 40, 178, .34)'; }}
            onMouseLeave={(event) => { event.currentTarget.style.transform = 'none'; event.currentTarget.style.boxShadow = '0 4px 14px rgba(87, 40, 178, .28)'; }}
          >
            <Plus size={16} strokeWidth={2.5} /> Create shift
          </button>
        )}
      </div>

      {error && <div role="alert" className="surface-card" style={{ padding: 14, color: '#B91C1C' }}>{error}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
        {summaryCards.map((card) => (
          <div
            key={card.label}
            className="surface-card"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 14,
              padding: '16px 18px',
              border: '1px solid var(--border-subtle, #E2E8F0)',
              borderRadius: 12,
              transition: 'transform .15s ease, box-shadow .15s ease',
            }}
            onMouseEnter={(event) => { event.currentTarget.style.transform = 'translateY(-2px)'; event.currentTarget.style.boxShadow = '0 8px 20px rgba(15, 23, 42, .07)'; }}
            onMouseLeave={(event) => { event.currentTarget.style.transform = 'none'; event.currentTarget.style.boxShadow = 'none'; }}
          >
            <span
              style={{
                display: 'grid',
                width: 40,
                height: 40,
                flex: '0 0 40px',
                placeItems: 'center',
                borderRadius: 11,
                color: card.accent,
                background: card.tint,
              }}
            >
              {card.icon}
            </span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.02em', lineHeight: 1.1 }}>
                {card.value}
              </div>
              <div style={{ marginTop: 3, fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                {card.label}
              </div>
            </div>
          </div>
        ))}
      </div>

      {showCreateForm && (
        <div className={styles.drawerOverlay}>
          <button
            type="button"
            className={styles.drawerBackdrop}
            aria-label="Close shift form"
            onClick={() => { if (!isSaving) { setShowCreateForm(false); setEditingId(null); } }}
            disabled={isSaving}
            tabIndex={-1}
          />
          <aside className={styles.drawer} role="dialog" aria-modal="true" aria-labelledby="shift-form-title">
            <header className={styles.drawerHeader}>
              <div className={styles.drawerHeading}>
                <span className={styles.drawerIcon}><CalendarClock size={19} /></span>
                <div>
                  <h2 id="shift-form-title">{editingId ? 'Edit shift' : 'Create shift'}</h2>
                  <p>Set the schedule, working days and employees for this shift.</p>
                </div>
              </div>
              <button type="button" className={styles.closeButton} aria-label="Close shift form" onClick={() => { setShowCreateForm(false); setEditingId(null); }} disabled={isSaving}>
                <X size={18} />
              </button>
            </header>
            <form onSubmit={createShift} noValidate className={styles.drawerForm}>
              <div className={styles.formBody}>
                <section className={styles.formSection} aria-labelledby="shift-info-heading">
                  <div className={styles.sectionHeading}>
                    <span className={styles.sectionNumber}>01</span>
                    <div>
                      <h3 id="shift-info-heading">Shift Information</h3>
                      <p>Give this template a name.</p>
                    </div>
                  </div>
                  <div className={styles.fieldGrid}>
                    <label className={styles.field}>
                      <span>Template name <span className={styles.required}>*</span></span>
                      <input
                        value={form.name}
                        onChange={(event) => {
                          setForm((current) => ({ ...current, name: event.target.value }));
                          clearFieldError('name');
                        }}
                        placeholder="e.g. Morning shift"
                        aria-invalid={Boolean(fieldErrors.name)}
                        aria-describedby={fieldErrors.name ? 'shift-name-error' : undefined}
                        className={fieldErrors.name ? styles.inputError : ''}
                      />
                      {fieldErrors.name && <span id="shift-name-error" className={styles.fieldError}>{fieldErrors.name}</span>}
                    </label>
                    <label className={styles.field}>
                      <span>Status</span>
                      <select
                        value={form.isActive ? 'ACTIVE' : 'INACTIVE'}
                        onChange={(event) => setForm((current) => ({ ...current, isActive: event.target.value === 'ACTIVE' }))}
                      >
                        <option value="ACTIVE">Active</option>
                        <option value="INACTIVE">Inactive</option>
                      </select>
                    </label>
                  </div>
                </section>

                <section className={styles.formSection} aria-labelledby="working-hours-heading">
                  <div className={styles.sectionHeading}>
                    <span className={styles.sectionNumber}>02</span>
                    <div>
                      <h3 id="working-hours-heading">Working Hours</h3>
                      <p>Set when the shift begins and ends.</p>
                    </div>
                  </div>
                  <div className={styles.fieldGrid}>
                    <label className={styles.field}>
                      <span>Login time <span className={styles.required}>*</span></span>
                      <span className={`${styles.inputWithIcon} ${fieldErrors.loginTime ? styles.inputError : ''}`}>
                        <Clock3 size={16} aria-hidden="true" />
                        <input
                          type="time"
                          value={form.loginTime}
                          onChange={(event) => {
                            setForm((current) => ({ ...current, loginTime: event.target.value }));
                            clearFieldError('loginTime');
                          }}
                          aria-invalid={Boolean(fieldErrors.loginTime)}
                          aria-describedby={fieldErrors.loginTime ? 'shift-login-error' : undefined}
                        />
                      </span>
                      {fieldErrors.loginTime && <span id="shift-login-error" className={styles.fieldError}>{fieldErrors.loginTime}</span>}
                    </label>
                    <label className={styles.field}>
                      <span>Logout time <span className={styles.required}>*</span></span>
                      <span className={`${styles.inputWithIcon} ${fieldErrors.logoutTime ? styles.inputError : ''}`}>
                        <Clock3 size={16} aria-hidden="true" />
                        <input
                          type="time"
                          value={form.logoutTime}
                          onChange={(event) => {
                            setForm((current) => ({ ...current, logoutTime: event.target.value }));
                            clearFieldError('logoutTime');
                          }}
                          aria-invalid={Boolean(fieldErrors.logoutTime)}
                          aria-describedby={fieldErrors.logoutTime ? 'shift-logout-error' : undefined}
                        />
                      </span>
                      {fieldErrors.logoutTime && <span id="shift-logout-error" className={styles.fieldError}>{fieldErrors.logoutTime}</span>}
                    </label>
                  </div>
                </section>

                <section className={styles.formSection} aria-labelledby="working-days-heading">
                  <div className={styles.sectionHeading}>
                    <span className={styles.sectionNumber}>03</span>
                    <div>
                      <h3 id="working-days-heading">Working Days</h3>
                      <p>Select at least one day for this shift.</p>
                    </div>
                  </div>
                  <div
                    className={styles.dayChips}
                    role="group"
                    aria-label="Working days"
                    aria-invalid={Boolean(fieldErrors.weekdays)}
                    aria-describedby={fieldErrors.weekdays ? 'shift-weekdays-error' : undefined}
                  >
                    {weekdays.map(({ day, label }) => {
                      const selected = form.weekdays.includes(day);
                      return (
                        <button
                          key={day}
                          type="button"
                          aria-pressed={selected}
                          className={`${styles.dayChip} ${selected ? styles.dayChipSelected : ''}`}
                          onClick={() => toggleWeekday(day)}
                        >
                          {selected && <Check size={14} aria-hidden="true" />}
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  {fieldErrors.weekdays && <p id="shift-weekdays-error" className={styles.fieldError} role="alert">{fieldErrors.weekdays}</p>}
                </section>

                <section className={styles.formSection} aria-labelledby="assigned-employees-heading">
                  <div className={styles.sectionHeading}>
                    <span className={styles.sectionNumber}>04</span>
                    <div>
                      <h3 id="assigned-employees-heading">Assigned Employees</h3>
                      <p>Select employees assigned to this shift.</p>
                    </div>
                    <span className={styles.selectedCount}>{form.employeeIds.length} selected</span>
                  </div>
                  {editingId && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
                      <button type="button" className={styles.cancelButton} onClick={downloadImportTemplate}>
                        Download CSV template
                      </button>
                      <input
                        ref={importFileRef}
                        type="file"
                        accept=".csv,.xlsx"
                        hidden
                        onChange={(event) => {
                          const file = event.currentTarget.files?.[0];
                          event.currentTarget.value = '';
                          void importEmployees(file);
                        }}
                      />
                      <button
                        type="button"
                        className={styles.saveButton}
                        onClick={() => importFileRef.current?.click()}
                        disabled={isImporting || isSaving}
                      >
                        {isImporting ? 'Importing…' : 'Import employee file'}
                      </button>
                    </div>
                  )}
                  {importError && <div role="alert" className={styles.formError}>{importError}</div>}
                  {importResult && (
                    <div role="status" style={{ marginBottom: 14, fontSize: 13 }}>
                      <p>
                        Added {importResult.addedCount} employee{importResult.addedCount === 1 ? '' : 's'}; processed {importResult.processedCount} valid row{importResult.processedCount === 1 ? '' : 's'} of {importResult.totalRows}.
                      </p>
                      {[...importResult.duplicateRows, ...importResult.invalidRows].map((issue) => (
                        <p key={`${issue.row}-${issue.errors.join('|')}`} style={{ color: '#B91C1C', margin: '4px 0' }}>
                          Row {issue.row}: {issue.errors.join('; ')}
                        </p>
                      ))}
                    </div>
                  )}
                  <label className={styles.searchField}>
                    <Search size={16} aria-hidden="true" />
                    <span className={styles.visuallyHidden}>Search employees</span>
                    <input
                      type="search"
                      value={employeeSearch}
                      onChange={(event) => setEmployeeSearch(event.target.value)}
                      placeholder="Search by name or employee ID"
                    />
                  </label>
                  <div className={styles.selectedEmployees} aria-live="polite">
                    {form.employeeIds.length === 0 ? (
                      <div className={styles.selectionEmpty}>
                        <Users size={18} />
                        <span>No employees selected yet</span>
                      </div>
                    ) : (
                      employees
                        .filter((employee) => form.employeeIds.includes(employee.id))
                        .map((employee) => (
                          <span className={styles.employeeChip} key={employee.id}>
                            {employee.fullName}
                            <button type="button" onClick={() => toggleEmployee(employee.id)} aria-label={`Remove ${employee.fullName}`}>
                              <X size={13} />
                            </button>
                          </span>
                        ))
                    )}
                  </div>
                  <div className={styles.employeeList} role="group" aria-label="Available employees">
                    {availableEmployees.length === 0 ? (
                      <div className={styles.listEmpty}>No employees match this search.</div>
                    ) : (
                      availableEmployees.map((employee) => {
                        const isSelected = form.employeeIds.includes(employee.id);
                        const isAssignedElsewhere = assignedToOtherShifts.has(employee.id);
                        const isDisabled = isAssignedElsewhere && !isSelected;
                        return (
                          <label className={styles.employeeOption} key={employee.id} style={isDisabled ? { opacity: 0.55, cursor: 'not-allowed' } : undefined}>
                            <input type="checkbox" checked={isSelected} disabled={isDisabled} onChange={() => toggleEmployee(employee.id)} />
                            <span className={styles.employeeAvatar}>{employee.fullName.trim().charAt(0).toUpperCase()}</span>
                            <span className={styles.employeeInfo}>
                              <span>{employee.fullName}</span>
                              <small>{employee.employeeCode}{isAssignedElsewhere ? ' · Assigned to another shift' : ''}</small>
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </section>

                {formError && <div role="alert" className={styles.formError}>{formError}</div>}
              </div>
              <footer className={styles.drawerFooter}>
                <button type="button" className={styles.cancelButton} onClick={() => { setShowCreateForm(false); setEditingId(null); }} disabled={isSaving}>Cancel</button>
                <button type="submit" className={styles.saveButton} disabled={isSaving || isEditUnchanged} title={isEditUnchanged ? 'Make a change to update this shift' : undefined}>
                  {isSaving ? 'Saving…' : editingId ? 'Update shift' : 'Save shift'}
                </button>
              </footer>
            </form>
          </aside>
        </div>
      )}

      <section className="surface-card" style={{ padding: '22px 24px', borderRadius: 14, border: '1px solid var(--border-subtle, #E2E8F0)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18, flexWrap: 'wrap', gap: 8 }}>
          <h2 style={{ fontSize: 16, fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.01em', margin: 0 }}>
            Shift templates
          </h2>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', background: 'var(--bg-surface-muted, #F8FAFC)', border: '1px solid var(--border-subtle, #E2E8F0)', borderRadius: 999, padding: '4px 12px' }}>
            {filteredShifts.length} of {shifts.length}
          </span>
        </div>
        <div role="group" aria-label="Filter shifts by status" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
          {([['ALL', 'All'], ['ACTIVE', 'Active'], ['INACTIVE', 'Inactive']] as const).map(([value, label]) => {
            const selected = statusFilter === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={selected}
                onClick={() => setStatusFilter(value)}
                style={{
                  padding: '7px 13px',
                  borderRadius: 999,
                  border: `1px solid ${selected ? 'var(--brand-primary, #5728B2)' : 'var(--border-subtle, #E2E8F0)'}`,
                  background: selected ? 'var(--brand-primary-subtle, rgba(87, 40, 178, .08))' : 'var(--bg-surface, #fff)',
                  color: selected ? 'var(--brand-primary, #5728B2)' : 'var(--text-secondary, #475569)',
                  fontSize: 12,
                  fontWeight: 650,
                  cursor: 'pointer',
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
        {isLoading ? (
          <ContentLoadingSkeleton kind="table" count={5} label="Loading tenant shift templates…" />
        ) : filteredShifts.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 48, color: 'var(--text-secondary)' }}>
            <CalendarClock size={36} style={{ marginBottom: 10, color: 'var(--brand-primary)', opacity: 0.5 }} />
            <p style={{ margin: 0, fontSize: 14 }}>{shifts.length === 0 ? 'No shift templates are configured for this tenant.' : `No ${statusFilter.toLowerCase()} shift templates found.`}</p>
          </div>
        ) : (
          <>
            <div className="table-scroll" style={{ border: '1px solid var(--border-subtle, #EEF1F5)', borderRadius: 12, overflow: 'hidden' }}>
              <table className="data-table" style={{ borderCollapse: 'collapse', width: '100%' }}>
                <thead>
                  <tr style={{ background: 'var(--bg-surface-muted, #F8FAFC)' }}>
                    {['Template', 'Login', 'Logout', 'Working days', 'Employees', 'Status', 'Action'].map((heading) => (
                      <th
                        key={heading}
                        style={{
                          padding: '12px 16px',
                          fontSize: 11,
                          fontWeight: 700,
                          letterSpacing: '0.06em',
                          textTransform: 'uppercase',
                          color: 'var(--text-secondary)',
                          textAlign: heading === 'Action' ? 'right' : 'left',
                          borderBottom: '1px solid var(--border-subtle, #E2E8F0)',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleShifts.map((shift) => (
                    <tr key={shift.id} style={{ borderBottom: '1px solid var(--border-subtle, #F1F4F8)' }}>
                      <td style={{ padding: '14px 16px' }}>
                        <span style={{ fontSize: 13, fontWeight: 650, color: 'var(--text-primary)' }}>{shift.name}</span>
                      </td>
                      <td style={{ padding: '14px 16px' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                          <Clock3 size={13} style={{ color: 'var(--text-muted)' }} />
                          {shift.loginTime}
                        </span>
                      </td>
                      <td style={{ padding: '14px 16px' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                          <Clock3 size={13} style={{ color: 'var(--text-muted)' }} />
                          {shift.logoutTime}
                        </span>
                      </td>
                      <td style={{ padding: '14px 16px' }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                          {(shift.weekdays ?? []).length === 0 ? (
                            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>—</span>
                          ) : (
                            (shift.weekdays ?? []).map((day) => (
                              <span
                                key={day}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  padding: '3px 9px',
                                  borderRadius: 999,
                                  fontSize: 11,
                                  fontWeight: 650,
                                  color: 'var(--brand-primary, #5728B2)',
                                  background: 'var(--brand-primary-subtle, rgba(87, 40, 178, .08))',
                                  border: '1px solid rgba(87, 40, 178, .14)',
                                }}
                              >
                                {weekdays.find((item) => item.day === day)?.label ?? day}
                              </span>
                            ))
                          )}
                        </div>
                      </td>
                      <td style={{ padding: '14px 16px' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                          <Users size={13} style={{ color: 'var(--text-muted)' }} />
                          {shift.employeeIds?.length ?? 0}
                        </span>
                      </td>
                      <td style={{ padding: '14px 16px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '4px 11px',
                            borderRadius: 999,
                            fontSize: 11.5,
                            fontWeight: 700,
                            color: shift.isActive ? '#15803D' : '#64748B',
                            background: shift.isActive ? '#ECFDF5' : '#F1F5F9',
                            border: `1px solid ${shift.isActive ? '#BBF7D0' : '#E2E8F0'}`,
                          }}
                        >
                          <span style={{ width: 6, height: 6, borderRadius: '50%', background: shift.isActive ? '#16A34A' : '#94A3B8' }} />
                          {shift.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                        {canCreateShifts && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(shift.id);
                              setFormError(null);
                              setFieldErrors({});
                              setEmployeeSearch('');
                              setImportResult(null);
                              setImportError(null);
                              const nextForm = {
                                name: shift.name,
                                loginTime: shift.loginTime,
                                logoutTime: shift.logoutTime,
                                isActive: shift.isActive ?? true,
                                weekdays: shift.weekdays ?? [],
                                employeeIds: shift.employeeIds ?? [],
                              };
                              setForm(nextForm);
                              setBaselineFormKey(shiftFormKey(nextForm));
                              setShowCreateForm(true);
                            }}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              padding: '7px 14px',
                              border: '1px solid rgba(87, 40, 178, .25)',
                              borderRadius: 8,
                              background: 'var(--brand-primary-subtle, rgba(87, 40, 178, .06))',
                              color: 'var(--brand-primary, #5728B2)',
                              fontSize: 12,
                              fontWeight: 650,
                              cursor: 'pointer',
                              transition: 'background .15s ease, border-color .15s ease',
                            }}
                            onMouseEnter={(event) => { event.currentTarget.style.background = 'rgba(87, 40, 178, .12)'; event.currentTarget.style.borderColor = 'rgba(87, 40, 178, .4)'; }}
                            onMouseLeave={(event) => { event.currentTarget.style.background = 'var(--brand-primary-subtle, rgba(87, 40, 178, .06))'; event.currentTarget.style.borderColor = 'rgba(87, 40, 178, .25)'; }}
                          >
                            Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <LazyScrollSentinel sentinelRef={sentinelRef} hasMore={hasMore} label="Loading more shift templates…" />
          </>
        )}
      </section>
    </div>
  );
}
