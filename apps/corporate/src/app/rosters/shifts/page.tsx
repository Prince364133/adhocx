'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowDown, ArrowUp, ArrowUpDown, CalendarClock, Check, CheckCircle2, Clock3, Layers, Loader2, Pencil, Plus, Search, Trash2, Users, X } from 'lucide-react';
import { ContentLoadingSkeleton } from '@adhocx/ui/page-loading';
import { employeeApi, schedulingApi } from '../../../lib/api/corporate';
import type { Employee, ShiftCreationProgressEvent, ShiftTemplate } from '../../../lib/api/types';
import styles from './ShiftManagement.module.css';
import LazyScrollSentinel from '../../../components/common/Loading/LazyScrollSentinel';
import { MetricCard } from '../../../components/common/Cards/MetricCard';
import { useLazySlice } from '../../../lib/hooks/useInfiniteScroll';
import { useSession } from '../../../lib/auth/SessionContext';
import { useCorporateRealtime } from '../../../lib/realtime/CorporateRealtimeContext';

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
type ShiftSortKey = 'loginTime' | 'logoutTime' | 'employeeCount';
type SortDirection = 'asc' | 'desc';
type ProgressStepKey = 'shift' | 'routes' | 'complete';
type ProgressStepStatus = 'pending' | 'in_progress' | 'completed' | 'failed';

interface ShiftProgressStep {
  key: ProgressStepKey;
  label: string;
  status: ProgressStepStatus;
  message?: string;
}

interface ShiftProgressModal {
  status: 'processing' | 'success' | 'failed';
  steps: ShiftProgressStep[];
  shiftCreated: boolean;
  error?: string;
}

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
  const { tenantId, corporateRole, user } = useSession();
  const canCreateShifts = corporateRole === 'CORP_SUPER_ADMIN' || corporateRole === 'TRANSPORT';
  const isCorporateManager = user?.role === 'CORPORATE_MANAGER';
  const canEditShift = (shift: ShiftTemplate) =>
    canCreateShifts && (!isCorporateManager || !!shift.managerUserId || (shift.employeeIds?.length ?? 0) > 0);
  const canDeleteShift = (shift: ShiftTemplate) =>
    canCreateShifts && (!isCorporateManager || shift.managerUserId === user?.id);
  const [shifts, setShifts] = useState<ShiftTemplate[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [deletingShiftId, setDeletingShiftId] = useState<string | null>(null);
  const [deleteConfirmShift, setDeleteConfirmShift] = useState<ShiftTemplate | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [selectedShift, setSelectedShift] = useState<ShiftTemplate | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [progressModal, setProgressModal] = useState<ShiftProgressModal | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<ShiftField, string>>>({});
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ShiftStatusFilter>('ALL');
  const [templateSearch, setTemplateSearch] = useState('');
  const [sortBy, setSortBy] = useState<ShiftSortKey>('loginTime');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [assignedOnly, setAssignedOnly] = useState(false);
  const [baselineFormKey, setBaselineFormKey] = useState<string | null>(null);
  const managerEditOnly = isCorporateManager && editingId !== null;
  const savingRef = useRef(false);
  const [form, setForm] = useState({
    name: '',
    loginTime: '',
    logoutTime: '',
    isActive: true,
    weekdays: [] as number[],
    employeeIds: [] as string[],
  });

  const loadShifts = useCallback(async (background = false) => {
    if (!tenantId) {
      setShifts([]);
      setIsLoading(false);
      return;
    }

    if (!background) setIsLoading(true);
    setError(null);
    try {
      const [shiftTemplates, employeePage] = await Promise.all([
        schedulingApi.shiftTemplates(tenantId),
        employeeApi.list(tenantId, { limit: 100 }),
      ]);
      const employeeItems = [...(employeePage.items ?? [])];
      const totalPages = employeePage.pagination?.totalPages ?? 1;
      if (totalPages > 1) {
        const rest = await Promise.all(
          Array.from({ length: totalPages - 1 }, (_, i) =>
            employeeApi.list(tenantId, { limit: 100, page: i + 2 }),
          ),
        );
        for (const page of rest) employeeItems.push(...(page.items ?? []));
      }
      setShifts(shiftTemplates);
      setEmployees(employeeItems);
    } catch (err) {
      console.error('Failed to load shift templates:', err);
      setError('Unable to load tenant shift templates. Please try again.');
    } finally {
      if (!background) setIsLoading(false);
    }
  }, [tenantId]);

  const deleteShift = async () => {
    if (!tenantId || !deleteConfirmShift || deletingShiftId) return;
    const shift = deleteConfirmShift;
    setDeletingShiftId(shift.id);
    setDeleteError(null);
    try {
      await schedulingApi.deleteShiftTemplate(tenantId, shift.id);
      setDeleteConfirmShift(null);
      if (selectedShift?.id === shift.id) setSelectedShift(null);
      setToastMessage('Shift deleted successfully');
      await loadShifts(true);
    } catch (err) {
      console.error('Failed to delete shift template:', err);
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete the shift template. Please try again.');
    } finally {
      setDeletingShiftId(null);
    }
  };

  useEffect(() => {
    void loadShifts();
  }, [loadShifts]);

  useCorporateRealtime(
    ['ROUTES_RECREATED', 'ROUTE_TOGGLED', 'ROUTE_CANCELLED'],
    () => {
      void loadShifts(true);
    },
  );

  const isProgressModalOpen = progressModal !== null;

  useEffect(() => {
    if (!showCreateForm && !isProgressModalOpen && !selectedShift && !deleteConfirmShift) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving && !isProgressModalOpen) {
        if (deleteConfirmShift) {
          setDeleteConfirmShift(null);
          setDeleteError(null);
        } else if (selectedShift) {
          setSelectedShift(null);
        } else {
          setShowCreateForm(false);
          setEditingId(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showCreateForm, isSaving, isProgressModalOpen, selectedShift, deleteConfirmShift]);

  useEffect(() => {
    if (progressModal?.status !== 'success') return;
    const timeoutId = window.setTimeout(() => setProgressModal(null), 1800);
    return () => window.clearTimeout(timeoutId);
  }, [progressModal?.status]);

  useEffect(() => {
    if (!toastMessage) return;
    const timeoutId = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(timeoutId);
  }, [toastMessage]);

  const createShift = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!tenantId || savingRef.current) return;

    const nextFieldErrors: Partial<Record<ShiftField, string>> = {};
    if (!form.name.trim()) nextFieldErrors.name = 'Enter a shift template name.';
    if (!form.loginTime) nextFieldErrors.loginTime = 'Choose a login time.';
    if (!form.logoutTime) nextFieldErrors.logoutTime = 'Choose a logout time.';
    if (form.weekdays.length === 0) nextFieldErrors.weekdays = 'Select at least one working day.';
    setFieldErrors(nextFieldErrors);

    if (Object.keys(nextFieldErrors).length > 0) {
      return;
    }

    const shiftBody = {
      name: form.name.trim(),
      loginTime: form.loginTime,
      logoutTime: form.logoutTime,
      weekdays: form.weekdays,
      isActive: form.isActive,
      employeeIds: form.employeeIds,
    };
    savingRef.current = true;
    setIsSaving(true);
    setFormError(null);

    if (editingId) {
      try {
        await schedulingApi.updateShiftTemplate(tenantId, editingId, shiftBody);
        setShowCreateForm(false);
        setEditingId(null);
        setBaselineFormKey(null);
        setForm({ name: '', loginTime: '', logoutTime: '', isActive: true, weekdays: [], employeeIds: [] });
        setToastMessage(
          'Shift updated. Routes 6+ hours ahead are automatically recreated; rides within 6 hours continue unchanged.',
        );
        void loadShifts(true);
      } catch (err) {
        console.error('Failed to update shift template:', err);
        setFormError(err instanceof Error ? err.message : 'Unable to update the shift template. Check the details and try again.');
      } finally {
        savingRef.current = false;
        setIsSaving(false);
      }
      return;
    }

    const shiftCreatedSteps: ShiftProgressStep[] = [
      { key: 'shift', label: 'Creating Shift', status: 'in_progress' },
      ...(form.isActive && form.employeeIds.length > 0
        ? [{ key: 'routes' as const, label: 'Creating Routes', status: 'pending' as const }]
        : []),
      { key: 'complete', label: 'Shift Creation Completed', status: 'pending' },
    ];
    let shiftCreated = false;
    let routesFailed = false;
    setProgressModal({ status: 'processing', steps: shiftCreatedSteps, shiftCreated: false });

    try {
      await schedulingApi.createShiftTemplateWithProgress(tenantId, shiftBody, (progress: ShiftCreationProgressEvent) => {
        if (progress.step === 'shift' && progress.status === 'completed') shiftCreated = true;
        if (progress.step === 'shift' && progress.status === 'failed') shiftCreated = false;
        if (progress.step === 'routes' && progress.status === 'failed') routesFailed = true;
        setProgressModal((current) => {
          if (!current) return current;
          return {
            ...current,
            shiftCreated: progress.step === 'shift' && progress.status === 'failed'
              ? false
              : current.shiftCreated || (progress.step === 'shift' && progress.status === 'completed'),
            steps: current.steps.map((step) =>
              step.key === progress.step
                ? { ...step, status: progress.status, message: progress.message }
                : step,
            ),
          };
        });
      });

      setProgressModal((current) => current && ({
        ...current,
        status: 'success',
        shiftCreated: true,
        steps: current.steps.map((step) =>
          step.key === 'complete'
            ? {
                ...step,
                status: 'completed',
                message: routesFailed
                  ? 'The shift was saved. Route planning did not complete.'
                  : 'The shift and route-planning workflow completed.',
              }
            : step,
        ),
      }));
      setShowCreateForm(false);
      setEditingId(null);
      setBaselineFormKey(null);
      setForm({ name: '', loginTime: '', logoutTime: '', isActive: true, weekdays: [], employeeIds: [] });
      await loadShifts();
    } catch (err) {
      console.error('Failed to create shift template:', err);
      const message = err instanceof Error ? err.message : 'Unable to create the shift template.';
      setProgressModal((current) => {
        if (!current) return current;
        const alreadyFailed = current.steps.some((step) => step.status === 'failed');
        const failureKey = current.steps.find((step) => step.status === 'in_progress')?.key
          ?? current.steps.find((step) => step.status === 'pending')?.key
          ?? 'complete';
        return {
          ...current,
          status: 'failed',
          shiftCreated: current.shiftCreated || shiftCreated,
          error: message,
          steps: current.steps.map((step) => {
            if (step.key === 'complete') {
              return { ...step, status: 'failed', message: 'The workflow stopped because an earlier step failed.' };
            }
            if (alreadyFailed || step.key !== failureKey) return step;
            return { ...step, status: 'failed', message };
          }),
        };
      });
      if (shiftCreated) {
        setShowCreateForm(false);
        setEditingId(null);
        setBaselineFormKey(null);
        setForm({ name: '', loginTime: '', logoutTime: '', isActive: true, weekdays: [], employeeIds: [] });
        await loadShifts();
      }
    } finally {
      savingRef.current = false;
      setIsSaving(false);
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

  const completedProgressSteps = progressModal?.steps.filter((step) => step.status === 'completed').length ?? 0;
  const progressPercent = progressModal
    ? Math.round((completedProgressSteps / progressModal.steps.length) * 100)
    : 0;

  const employeeSearchTerm = employeeSearch.trim().toLowerCase();
  const availableEmployees = employees.filter((employee) => {
    const matchesSearch = !employeeSearchTerm
      || employee.fullName.toLowerCase().includes(employeeSearchTerm)
      || employee.employeeCode.toLowerCase().includes(employeeSearchTerm);
    return matchesSearch;
  });
  const assignedToOtherShifts = new Set(
    shifts
      .filter((shift) => shift.id !== editingId)
      .flatMap((shift) => shift.employeeIds ?? []),
  );
  const currentFormKey = shiftFormKey(form);
  const isEditUnchanged = Boolean(editingId) && baselineFormKey !== null && currentFormKey === baselineFormKey;

  const templateSearchTerm = templateSearch.trim().toLowerCase();
  const filteredShifts = shifts
    .filter((shift) => {
      const matchesStatus = statusFilter === 'ALL' || (statusFilter === 'ACTIVE') === Boolean(shift.isActive);
      const matchesAssigned = !assignedOnly || (shift.employeeIds?.length ?? 0) > 0;
      const matchesName = !templateSearchTerm || shift.name.toLowerCase().includes(templateSearchTerm);
      return matchesStatus && matchesAssigned && matchesName;
    })
    .sort((a, b) => {
      const valueA = sortBy === 'employeeCount'
        ? a.employeeIds?.length ?? 0
        : a[sortBy];
      const valueB = sortBy === 'employeeCount'
        ? b.employeeIds?.length ?? 0
        : b[sortBy];
      const comparison = typeof valueA === 'number' && typeof valueB === 'number'
        ? valueA - valueB
        : String(valueA).localeCompare(String(valueB));
      return comparison * (sortDirection === 'asc' ? 1 : -1) || a.name.localeCompare(b.name);
    });
  const { visibleItems: visibleShifts, hasMore, sentinelRef } = useLazySlice(
    filteredShifts,
    `${statusFilter}:${assignedOnly}:${templateSearchTerm}:${sortBy}:${sortDirection}:${filteredShifts.length}`,
    20,
  );

  const totalTemplates = shifts.length;
  const activeTemplates = shifts.filter((shift) => shift.isActive).length;
  const inactiveTemplates = totalTemplates - activeTemplates;
  const assignedEmployees = new Set(shifts.flatMap((shift) => shift.employeeIds ?? [])).size;

  const summaryCards = [
    {
      key: 'total',
      label: 'Total Shift Templates',
      value: totalTemplates,
      icon: <Layers size={17} />,
      accent: 'var(--brand-primary)',
      active: statusFilter === 'ALL' && !assignedOnly,
      onClick: () => { setStatusFilter('ALL'); setAssignedOnly(false); },
    },
    {
      key: 'active',
      label: 'Active Templates',
      value: activeTemplates,
      icon: <CheckCircle2 size={17} />,
      accent: '#16A34A',
      active: statusFilter === 'ACTIVE' && !assignedOnly,
      onClick: () => {
        setAssignedOnly(false);
        setStatusFilter((current) => (current === 'ACTIVE' ? 'ALL' : 'ACTIVE'));
      },
    },
    {
      key: 'assigned',
      label: 'Assigned Employees',
      value: assignedEmployees,
      icon: <Users size={17} />,
      accent: '#7C3AED',
      active: assignedOnly,
      onClick: () => setAssignedOnly((current) => !current),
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

      <div
        role="note"
        style={{
          padding: '10px 14px',
          borderRadius: 10,
          backgroundColor: 'rgba(87, 40, 178, 0.08)',
          border: '1px solid rgba(87, 40, 178, 0.22)',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          fontSize: 12.5,
          color: 'var(--text-primary)',
        }}
      >
        <Clock3 size={15} style={{ color: 'var(--brand-primary)', flexShrink: 0 }} />
        <div>
          <strong>Standard 6-Hour Cutoff Rule:</strong> Shift assignments and route regenerations apply automatically to rides 6+ hours ahead. Any scheduled ride within 6 hours continues as planned.
        </div>
      </div>

      <div className="metric-grid">
        {summaryCards.map((card) => (
          <MetricCard
            key={card.key}
            label={card.label}
            value={card.value}
            icon={card.icon}
            highlightColor={card.accent}
            onClick={card.onClick}
            active={card.active}
          />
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
                        disabled={managerEditOnly}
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
                        disabled={managerEditOnly}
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
                          disabled={managerEditOnly}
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
                          disabled={managerEditOnly}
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
                          disabled={managerEditOnly}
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
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={availableEmployees.length > 0 && availableEmployees.every((emp) => form.employeeIds.includes(emp.id) || assignedToOtherShifts.has(emp.id))}
                          onChange={(e) => {
                            if (e.target.checked) {
                              // Select all available employees (not assigned to other shifts)
                              const selectableIds = availableEmployees
                                .filter((emp) => !assignedToOtherShifts.has(emp.id))
                                .map((emp) => emp.id);
                              setForm((current) => ({ ...current, employeeIds: [...new Set([...current.employeeIds, ...selectableIds])] }));
                            } else {
                              // Deselect all available employees
                              const availableIds = availableEmployees.map((emp) => emp.id);
                              setForm((current) => ({ 
                                ...current, 
                                employeeIds: current.employeeIds.filter((id) => !availableIds.includes(id)) 
                              }));
                            }
                          }}
                          style={{ cursor: 'pointer' }}
                        />
                        Select All
                      </label>
                      <span className={styles.selectedCount}>{form.employeeIds.length} selected</span>
                    </div>
                  </div>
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
                <button type="submit" className={styles.saveButton} disabled={isSaving || isEditUnchanged} aria-busy={isSaving} title={isEditUnchanged ? 'Make a change to update this shift' : undefined}>
                  {isSaving
                    ? <><Loader2 size={14} className={styles.progressSpinner} aria-hidden="true" /> Saving...</>
                    : editingId ? 'Update shift' : 'Save shift'}
                </button>
              </footer>
            </form>
          </aside>
        </div>
      )}

      {selectedShift && (
        <div className={styles.drawerOverlay}>
          <button
            type="button"
            className={styles.drawerBackdrop}
            aria-label="Close shift details"
            onClick={() => setSelectedShift(null)}
            tabIndex={-1}
          />
          <aside className={`${styles.drawer} ${styles.detailsDrawer}`} role="dialog" aria-modal="true" aria-labelledby="shift-details-title">
            <header className={styles.drawerHeader}>
              <div className={styles.drawerHeading}>
                <span className={styles.drawerIcon}><CalendarClock size={19} /></span>
                <div>
                  <h2 id="shift-details-title">{selectedShift.name}</h2>
                  <p>Shift template details</p>
                </div>
              </div>
              <button type="button" className={styles.closeButton} aria-label="Close shift details" onClick={() => setSelectedShift(null)}>
                <X size={18} />
              </button>
            </header>
            <div className={styles.detailsBody}>
              <section className={styles.formSection} aria-labelledby="shift-details-schedule">
                <div className={styles.sectionHeading}>
                  <span className={styles.sectionNumber}>01</span>
                  <div>
                    <h3 id="shift-details-schedule">Schedule</h3>
                    <p>Configured hours and recurring working days.</p>
                  </div>
                </div>
                <div className={styles.detailsGrid}>
                  <div className={styles.detailItem}>
                    <span>Login</span>
                    <strong>{selectedShift.loginTime}</strong>
                  </div>
                  <div className={styles.detailItem}>
                    <span>Logout</span>
                    <strong>{selectedShift.logoutTime}</strong>
                  </div>
                  <div className={styles.detailItem}>
                    <span>Status</span>
                    <strong className={selectedShift.isActive ? styles.detailActive : styles.detailInactive}>
                      {selectedShift.isActive ? 'Active' : 'Inactive'}
                    </strong>
                  </div>
                  <div className={styles.detailItem}>
                    <span>Shift type</span>
                    <strong>{selectedShift.isOvernight ? 'Overnight' : 'Same day'}</strong>
                  </div>
                  <div className={`${styles.detailItem} ${styles.detailFullWidth}`}>
                    <span>Working days</span>
                    <div className={styles.workingDayBadges}>
                      {(selectedShift.weekdays ?? []).length > 0
                        ? selectedShift.weekdays?.map((day) => (
                          <span className={styles.workingDayBadge} key={day}>
                            {weekdays.find((item) => item.day === day)?.label ?? day}
                          </span>
                        ))
                        : <span className={styles.detailMuted}>No working days set</span>}
                    </div>
                  </div>
                </div>
              </section>
              <section className={styles.formSection} aria-labelledby="shift-details-employees">
                <div className={styles.sectionHeading}>
                  <span className={styles.sectionNumber}>02</span>
                  <div>
                    <h3 id="shift-details-employees">Assigned employees</h3>
                    <p>{selectedShift.employeeIds?.length ?? 0} assigned</p>
                  </div>
                </div>
                {(selectedShift.employeeIds?.length ?? 0) > 0 ? (
                  <ul className={styles.detailEmployeeList}>
                    {selectedShift.employeeIds?.map((employeeId) => {
                      const employee = employees.find((item) => item.id === employeeId);
                      return (
                        <li key={employeeId}>
                          <span className={styles.employeeAvatar}>{employee?.fullName.trim().charAt(0).toUpperCase() ?? '?'}</span>
                          <span className={styles.employeeInfo}>
                            <span>{employee?.fullName ?? 'Employee'}</span>
                            <small>{employee?.employeeCode ?? employeeId}</small>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className={styles.selectionEmpty}>
                    <Users size={18} />
                    <span>No employees assigned to this shift.</span>
                  </div>
                )}
              </section>
            </div>
          </aside>
        </div>
      )}

      {deleteConfirmShift && (
        <div className={styles.deleteConfirmOverlay}>
          <button
            type="button"
            className={styles.deleteConfirmBackdrop}
            aria-label="Cancel shift deletion"
            onClick={() => {
              if (!deletingShiftId) {
                setDeleteConfirmShift(null);
                setDeleteError(null);
              }
            }}
            disabled={deletingShiftId !== null}
            tabIndex={-1}
          />
          <section className={styles.deleteConfirmDialog} role="alertdialog" aria-modal="true" aria-labelledby="delete-shift-title" aria-describedby="delete-shift-description">
            <header className={styles.deleteConfirmHeader}>
              <span className={styles.deleteConfirmIcon}><Trash2 size={18} /></span>
              <div>
                <h2 id="delete-shift-title">Delete shift template?</h2>
                <p id="delete-shift-description">
                  Delete <strong>{deleteConfirmShift.name}</strong>? This removes the shift template. Existing trips and routes will not be affected.
                </p>
              </div>
            </header>
            {deleteError && <p className={styles.deleteConfirmError} role="alert">{deleteError}</p>}
            <footer className={styles.deleteConfirmFooter}>
              <button
                type="button"
                className={styles.cancelButton}
                onClick={() => {
                  setDeleteConfirmShift(null);
                  setDeleteError(null);
                }}
                disabled={deletingShiftId !== null}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.confirmDeleteButton}
                onClick={() => void deleteShift()}
                disabled={deletingShiftId !== null}
              >
                {deletingShiftId
                  ? <><Loader2 size={14} className={styles.progressSpinner} aria-hidden="true" /> Deleting...</>
                  : <><Trash2 size={14} aria-hidden="true" /> Delete shift</>}
              </button>
            </footer>
          </section>
        </div>
      )}

      {progressModal && (
        <div className={styles.progressOverlay}>
          <section
            className={styles.progressModal}
            data-status={progressModal.status}
            role="dialog"
            aria-modal="true"
            aria-labelledby="shift-progress-title"
          >
            <header className={styles.progressHeader}>
              <span className={styles.progressHeaderIcon} data-status={progressModal.status}>
                {progressModal.status === 'success'
                  ? <CheckCircle2 size={20} />
                  : progressModal.status === 'failed'
                    ? <AlertCircle size={20} />
                    : <Loader2 size={20} className={styles.progressSpinner} />}
              </span>
              <div>
                <h2 id="shift-progress-title">
                  {progressModal.status === 'success'
                    ? 'Shift created successfully'
                    : progressModal.status === 'failed'
                      ? 'Shift creation could not be completed'
                      : 'Creating shift'}
                </h2>
                <p>
                  {progressModal.status === 'success'
                    ? progressModal.steps.some((step) => step.key === 'routes' && step.status === 'failed')
                      ? 'The shift was saved successfully, but routes could not be created.'
                      : 'The shift workflow has finished.'
                    : progressModal.status === 'failed'
                      ? progressModal.shiftCreated
                        ? 'The shift was saved, but a later operation failed.'
                        : 'Review the failed step and try again.'
                      : 'Progress updates are coming from the shift and route services.'}
                </p>
              </div>
            </header>

            <div className={styles.progressSummary} aria-live="polite">
              <div className={styles.progressSummaryLabels}>
                <span>
                  {progressModal.status === 'success'
                    ? 'Workflow complete'
                    : progressModal.status === 'failed'
                      ? 'Workflow stopped'
                      : 'Workflow progress'}
                </span>
                <span>{completedProgressSteps} of {progressModal.steps.length} steps complete</span>
              </div>
              <div
                className={styles.progressTrack}
                role="progressbar"
                aria-label="Shift creation progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPercent}
              >
                <span className={styles.progressTrackFill} style={{ width: `${progressPercent}%` }} />
              </div>
            </div>

            <ol className={styles.progressSteps} aria-live="polite">
              {progressModal.steps.map((step) => (
                <li key={step.key} className={styles.progressStep} data-status={step.status}>
                  <span className={styles.progressIndicator} aria-label={step.status.replace('_', ' ')}>
                    {step.status === 'completed'
                      ? <CheckCircle2 size={18} />
                      : step.status === 'failed'
                        ? <AlertCircle size={18} />
                        : step.status === 'in_progress'
                          ? <Loader2 size={18} className={styles.progressSpinner} />
                          : <Clock3 size={18} />}
                  </span>
                  <span className={styles.progressStepContent}>
                    <strong>{step.key === 'shift' && step.status === 'completed' ? 'Shift Created' : step.label}</strong>
                    <span className={styles.progressStepStatus}>
                      {step.status === 'in_progress' ? 'In Progress' : step.status.charAt(0).toUpperCase() + step.status.slice(1)}
                    </span>
                    {step.message && <span className={styles.progressStepMessage}>{step.message}</span>}
                  </span>
                </li>
              ))}
            </ol>

            {progressModal.error && !progressModal.steps.some(
              (step) => step.status === 'failed' && step.message === progressModal.error,
            ) && (
              <p className={styles.progressError} role="alert">{progressModal.error}</p>
            )}

            <footer className={styles.progressFooter}>
              {progressModal.status === 'processing' ? (
                <span>Updates reflect the current backend operation.</span>
              ) : progressModal.status === 'success' ? (
                <span>Closing automatically…</span>
              ) : (
                <button type="button" className={styles.progressCloseButton} onClick={() => setProgressModal(null)}>
                  Close
                </button>
              )}
            </footer>
          </section>
        </div>
      )}

      {toastMessage && (
        <div className={styles.successToast} role="status">
          <CheckCircle2 size={17} aria-hidden="true" />
          <span>{toastMessage}</span>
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
        <div className={styles.tableToolbar}>
          <label className={`${styles.searchField} ${styles.templateSearch}`} aria-label="Search shift templates">
            <Search size={15} aria-hidden="true" />
            <input
              value={templateSearch}
              onChange={(event) => setTemplateSearch(event.target.value)}
              placeholder="Search templates by name"
            />
            {templateSearch && (
              <button type="button" className={styles.clearSearch} onClick={() => setTemplateSearch('')} aria-label="Clear template search">
                <X size={14} />
              </button>
            )}
          </label>
          <div className={styles.tableToolbarControls}>
            <div role="group" aria-label="Filter shifts by status" className={styles.filterTabs}>
              {([
                ['ALL', 'All', totalTemplates],
                ['ACTIVE', 'Active', activeTemplates],
                ['INACTIVE', 'Inactive', inactiveTemplates],
              ] as const).map(([value, label, count]) => {
                const selected = statusFilter === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setStatusFilter(value)}
                    className={`${styles.filterTab} ${selected ? styles.filterTabSelected : ''}`}
                  >
                    {label}
                    <span className={styles.filterCount}>{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        {isLoading ? (
          <ContentLoadingSkeleton kind="table" count={5} label="Loading tenant shift templates…" />
        ) : filteredShifts.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 48, color: 'var(--text-secondary)' }}>
            <CalendarClock size={36} style={{ marginBottom: 10, color: 'var(--brand-primary)', opacity: 0.5 }} />
            <p style={{ margin: 0, fontSize: 14 }}>
              {shifts.length === 0
                ? 'No shift templates are configured for this tenant.'
                : templateSearchTerm
                  ? `No shift templates match "${templateSearch.trim()}".`
                  : `No ${statusFilter.toLowerCase()} shift templates found.`}
            </p>
          </div>
        ) : (
          <>
            <div className="table-scroll" style={{ border: '1px solid var(--border-subtle, #EEF1F5)', borderRadius: 12, overflow: 'hidden' }}>
              <table className="data-table" style={{ borderCollapse: 'collapse', width: '100%' }}>
                <thead>
                  <tr style={{ background: 'var(--bg-surface-muted, #F8FAFC)' }}>
                    {[
                      { label: 'Template' },
                      { label: 'Login', sortKey: 'loginTime' as const },
                      { label: 'Logout', sortKey: 'logoutTime' as const },
                      { label: 'Working days' },
                      { label: 'Employee count', sortKey: 'employeeCount' as const },
                      { label: 'Status' },
                      { label: 'Action' },
                    ].map(({ label, sortKey }) => (
                      <th
                        key={label}
                        aria-sort={sortKey && sortBy === sortKey
                          ? sortDirection === 'asc' ? 'ascending' : 'descending'
                          : undefined}
                        style={{
                          padding: '10px 14px',
                          fontSize: 11,
                          fontWeight: 700,
                          letterSpacing: '0.06em',
                          textTransform: 'uppercase',
                          color: 'var(--text-secondary)',
                          textAlign: label === 'Action' ? 'right' : 'left',
                          borderBottom: '1px solid var(--border-subtle, #E2E8F0)',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {sortKey ? (
                          <button
                            type="button"
                            className={styles.sortButton}
                            onClick={() => {
                              if (sortBy === sortKey) {
                                setSortDirection((direction) => direction === 'asc' ? 'desc' : 'asc');
                              } else {
                                setSortBy(sortKey);
                                setSortDirection('asc');
                              }
                            }}
                          >
                            {label}
                            {sortBy === sortKey
                              ? sortDirection === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />
                              : <ArrowUpDown size={13} />}
                          </button>
                        ) : label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleShifts.map((shift) => (
                    <tr
                      key={shift.id}
                      className={styles.shiftRow}
                      tabIndex={0}
                      aria-label={`View ${shift.name} shift details`}
                      onClick={() => setSelectedShift(shift)}
                      onKeyDown={(event) => {
                        if (event.target !== event.currentTarget) return;
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          setSelectedShift(shift);
                        }
                      }}
                      style={{ borderBottom: '1px solid var(--border-subtle, #F1F4F8)' }}
                    >
                      <td style={{ padding: '11px 14px' }}>
                        <span style={{ fontSize: 13, fontWeight: 650, color: 'var(--text-primary)' }}>{shift.name}</span>
                      </td>
                      <td style={{ padding: '11px 14px' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                          <Clock3 size={13} style={{ color: 'var(--text-muted)' }} />
                          {shift.loginTime}
                        </span>
                      </td>
                      <td style={{ padding: '11px 14px' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                          <Clock3 size={13} style={{ color: 'var(--text-muted)' }} />
                          {shift.logoutTime}
                        </span>
                      </td>
                      <td style={{ padding: '11px 14px' }}>
                        <div className={styles.workingDayBadges}>
                          {(shift.weekdays ?? []).length === 0 ? (
                            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>—</span>
                          ) : (
                            (shift.weekdays ?? []).map((day) => (
                              <span
                                key={day}
                                className={styles.workingDayBadge}
                              >
                                {weekdays.find((item) => item.day === day)?.label ?? day}
                              </span>
                            ))
                          )}
                        </div>
                      </td>
                      <td style={{ padding: '11px 14px' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                          <Users size={13} style={{ color: 'var(--text-muted)' }} />
                          {shift.employeeIds?.length ?? 0}
                        </span>
                      </td>
                      <td style={{ padding: '11px 14px' }}>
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
                      <td style={{ padding: '9px 14px', textAlign: 'right' }}>
                        {(canEditShift(shift) || canDeleteShift(shift)) && (
                          <div className={styles.rowActions}>
                          {canEditShift(shift) && (
                          <button
                            type="button"
                            className={styles.rowActionButton}
                            onClick={(event) => {
                              event.stopPropagation();
                              setEditingId(shift.id);
                              setFormError(null);
                              setFieldErrors({});
                              setEmployeeSearch('');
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
                          >
                            <Pencil size={15} aria-hidden="true" />
                          </button>
                          )}
                          {canDeleteShift(shift) && (
                          <button
                            type="button"
                            className={styles.rowActionButton}
                            onClick={(event) => {
                              event.stopPropagation();
                              setDeleteError(null);
                              setDeleteConfirmShift(shift);
                            }}
                            disabled={deletingShiftId !== null}
                            aria-label={`Delete ${shift.name} shift`}
                            title="Delete shift"
                          >
                            <Trash2 size={15} aria-hidden="true" />
                          </button>
                          )}
                          </div>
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
