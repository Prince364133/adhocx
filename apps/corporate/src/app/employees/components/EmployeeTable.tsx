'use client';

import React from 'react';
import {
  Check,
  ChevronDown,
  Download,
  FilterX,
  Pencil,
  Search,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { TableSkeletonRows } from '../../../components/common/Tables/TableSkeletonRows';
import type { AttendanceRow, CorporateUser, ShiftTemplate } from '../../../lib/api/types';
import { computeRideHealth, type EmployeeDirectoryRecord } from '../employeeMetrics';
import styles from '../EmployeeDirectory.module.css';

export type EmployeeQuickChip = 'ALL' | 'NEEDS_ATTENTION' | 'NO_MANAGER' | 'ACTIVE' | 'INACTIVE';

interface EmployeeTableProps {
  employees: EmployeeDirectoryRecord[];
  totalCount: number;
  page: number;
  pageSize: number;
  loading: boolean;
  loadError: string | null;
  attendanceLoading?: boolean;
  attendanceByEmployeeId: Map<string, AttendanceRow>;
  shiftNamesByEmployee: Map<string, string[]>;
  shiftLoading: boolean;
  shiftLoadError: string | null;
  shiftTemplates: ShiftTemplate[];
  managers: CorporateUser[];
  managerAccess: boolean;
  canWrite: boolean;
  canAssignManager: boolean;
  searchInput: string;
  areaFilter: string;
  genderFilter: string;
  quickChip: EmployeeQuickChip;
  areaOptions: string[];
  selectedIds: Set<string>;
  bulkManagerId: string;
  bulkShiftId: string;
  bulkProcessing: boolean;
  onSearchChange: (value: string) => void;
  onAreaChange: (value: string) => void;
  onGenderChange: (value: string) => void;
  onChipChange: (chip: EmployeeQuickChip) => void;
  onClearFilters: () => void;
  onToggleSelect: (id: string) => void;
  onToggleSelectAllOnPage: () => void;
  onClearSelection: () => void;
  onBulkManagerIdChange: (id: string) => void;
  onBulkShiftIdChange: (id: string) => void;
  onBulkAssignManager: () => void;
  onBulkChangeShift: () => void;
  onExportSelected: () => void;
  onBulkAction: (action: 'delete' | 'activate' | 'deactivate') => void;
  onPageChange: (nextPage: number) => void;
  onRowClick: (employee: EmployeeDirectoryRecord) => void;
  onEditClick: (employee: EmployeeDirectoryRecord) => void;
  onDeleteClick: (employee: EmployeeDirectoryRecord) => void;
  onRetry: () => void;
}

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

function formatGender(gender?: string | null): string {
  const cleaned = (gender ?? '').replace(/[\s-]+$/, '').trim();
  if (!cleaned) return '-';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
}

export function EmployeeTable({
  employees,
  totalCount,
  page,
  pageSize,
  loading,
  loadError,
  attendanceLoading = false,
  attendanceByEmployeeId,
  shiftNamesByEmployee,
  shiftLoading,
  shiftLoadError,
  shiftTemplates,
  managers,
  managerAccess,
  canWrite,
  canAssignManager,
  searchInput,
  areaFilter,
  genderFilter,
  quickChip,
  areaOptions,
  selectedIds,
  bulkManagerId,
  bulkShiftId,
  bulkProcessing,
  onSearchChange,
  onAreaChange,
  onGenderChange,
  onChipChange,
  onClearFilters,
  onToggleSelect,
  onToggleSelectAllOnPage,
  onClearSelection,
  onBulkManagerIdChange,
  onBulkShiftIdChange,
  onBulkAssignManager,
  onBulkChangeShift,
  onExportSelected,
  onBulkAction,
  onPageChange,
  onRowClick,
  onEditClick,
  onDeleteClick,
  onRetry,
}: EmployeeTableProps) {
  const filtersActive = Boolean(
    searchInput.trim() || areaFilter || genderFilter || quickChip !== 'ALL',
  );
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(page, totalPages);
  const startRow = totalCount === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endRow = Math.min(totalCount, safePage * pageSize);

  const allOnPageSelected =
    employees.length > 0 && employees.every((employee) => selectedIds.has(employee.id));

  const showActionsCol = !managerAccess && canWrite;
  const totalColumns =
    10 + (!managerAccess ? 1 : 0) + (showActionsCol ? 1 : 0);

  const chips: Array<{ key: EmployeeQuickChip; label: string }> = [
    { key: 'ALL', label: 'All' },
    { key: 'NEEDS_ATTENTION', label: 'Needs attention' },
    ...(!managerAccess ? [{ key: 'NO_MANAGER' as const, label: 'No manager' }] : []),
    { key: 'ACTIVE', label: 'Active' },
    { key: 'INACTIVE', label: 'Inactive' },
  ];

  return (
    <section className={styles.directory} aria-label="Employee records">
      {/* Search & Select Filters */}
      <div className={styles.toolbar}>
        <label className={styles.searchBox}>
          <Search size={16} aria-hidden="true" />
          <input
            aria-label="Search employees"
            type="search"
            value={searchInput}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search name, ID, email or phone…"
          />
        </label>

        <div className={styles.filterSelect}>
          <select
            aria-label="Filter by area"
            value={areaFilter}
            onChange={(event) => onAreaChange(event.target.value)}
          >
            <option value="">All areas</option>
            {areaOptions.map((area) => (
              <option key={area} value={area}>
                {area}
              </option>
            ))}
          </select>
          <ChevronDown size={14} aria-hidden="true" />
        </div>

        <div className={styles.filterSelect}>
          <select
            aria-label="Filter by gender"
            value={genderFilter}
            onChange={(event) => onGenderChange(event.target.value)}
          >
            <option value="">All genders</option>
            <option value="MALE">Male</option>
            <option value="FEMALE">Female</option>
            <option value="OTHER">Other</option>
          </select>
          <ChevronDown size={14} aria-hidden="true" />
        </div>

        {filtersActive && (
          <button type="button" className={styles.clearFilters} onClick={onClearFilters}>
            <FilterX size={14} /> Clear filters
          </button>
        )}
      </div>

      {/* Quick Chips */}
      <div className={styles.chipRow} role="group" aria-label="Quick filters">
        {chips.map((chip) => (
          <button
            key={chip.key}
            type="button"
            aria-pressed={quickChip === chip.key}
            onClick={() => onChipChange(chip.key)}
            className={`${styles.filterChip} ${quickChip === chip.key ? styles.filterChipActive : ''}`}
          >
            {chip.label}
          </button>
        ))}
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div className={styles.bulkBar}>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>
            {selectedIds.size} employee{selectedIds.size > 1 ? 's' : ''} selected
          </span>

          {canAssignManager && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <select
                aria-label="Bulk select manager"
                value={bulkManagerId}
                onChange={(event) => onBulkManagerIdChange(event.target.value)}
                disabled={bulkProcessing}
                style={{
                  height: 34,
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 6,
                  padding: '0 8px',
                  background: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  fontSize: 12,
                }}
              >
                <option value="">Select manager…</option>
                {managers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName || m.email || m.id}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={onBulkAssignManager}
                disabled={bulkProcessing || !bulkManagerId}
              >
                <UserCheck size={14} /> Assign manager
              </button>
            </div>
          )}

          {canWrite && !managerAccess && shiftTemplates.length > 0 && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <select
                aria-label="Bulk select shift"
                value={bulkShiftId}
                onChange={(event) => onBulkShiftIdChange(event.target.value)}
                disabled={bulkProcessing}
                style={{
                  height: 34,
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 6,
                  padding: '0 8px',
                  background: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  fontSize: 12,
                }}
              >
                <option value="">Select shift…</option>
                {shiftTemplates.map((shift) => (
                  <option key={shift.id} value={shift.id}>
                    {shift.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={onBulkChangeShift}
                disabled={bulkProcessing || !bulkShiftId}
              >
                Change shift
              </button>
            </div>
          )}

          <button
            type="button"
            className={styles.secondaryButton}
            onClick={onExportSelected}
            disabled={bulkProcessing}
          >
            <Download size={14} /> Export selected
          </button>

          {canWrite && (
            <>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => onBulkAction('activate')}
                disabled={bulkProcessing}
              >
                <Check size={14} /> Activate
              </button>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => onBulkAction('deactivate')}
                disabled={bulkProcessing}
              >
                <Users size={14} /> Deactivate
              </button>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => onBulkAction('delete')}
                disabled={bulkProcessing}
              >
                <Trash2 size={14} /> Delete
              </button>
            </>
          )}

          <button
            type="button"
            className={styles.secondaryButton}
            onClick={onClearSelection}
            disabled={bulkProcessing}
          >
            Clear selection
          </button>
        </div>
      )}

      {shiftLoadError && (
        <p role="alert" style={{ color: 'var(--color-danger-text)', margin: '10px 16px', fontSize: 12 }}>
          Unable to load shift names: {shiftLoadError}
        </p>
      )}

      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th style={{ width: 42 }}>
                <input
                  type="checkbox"
                  checked={allOnPageSelected}
                  onChange={onToggleSelectAllOnPage}
                  aria-label="Select all employees on this page"
                />
              </th>
              <th style={{ textAlign: 'left' }}>Employee</th>
              <th>Phone</th>
              <th>Email</th>
              <th>Gender</th>
              <th>Shift</th>
              <th style={{ textAlign: 'left' }}>Address</th>
              {!managerAccess && <th>Manager</th>}
              <th>30-day rides</th>
              <th>Ride health</th>
              <th>Status</th>
              {showActionsCol && (
                <th>
                  <span className={styles.srOnly}>Actions</span>
                </th>
              )}
            </tr>
          </thead>

          <tbody>
            {loading && <TableSkeletonRows columns={totalColumns} rows={pageSize} />}

            {!loading && loadError && (
              <tr>
                <td className={styles.emptyState} colSpan={totalColumns}>
                  <strong>Unable to load employees</strong>
                  <span>{loadError}</span>
                  <button type="button" onClick={onRetry}>
                    Try again
                  </button>
                </td>
              </tr>
            )}

            {!loading && !loadError && employees.length === 0 && (
              <tr>
                <td className={styles.emptyState} colSpan={totalColumns}>
                  <Users size={22} />
                  <strong>No employees match</strong>
                  <span>
                    {filtersActive
                      ? 'Try adjusting your search or filter selections.'
                      : 'This tenant has no employee records yet.'}
                  </span>
                  {filtersActive && (
                    <button type="button" onClick={onClearFilters}>
                      Clear filters
                    </button>
                  )}
                </td>
              </tr>
            )}

            {!loading &&
              !loadError &&
              employees.map((employee) => {
                const isSelected = selectedIds.has(employee.id);
                const hasDuplicatePhone = employees.some(
                  (e) => e.id !== employee.id && e.phone && e.phone === employee.phone,
                );
                const manager = managers.find((m) => m.id === employee.managerUserId);
                const att = attendanceByEmployeeId.get(employee.id);
                const rides30d = att?.scheduledRides ?? 0;
                const health = computeRideHealth(att?.noShows ?? 0);
                const healthClass =
                  health.tone === 'danger'
                    ? styles.healthWatch
                    : health.tone === 'warning'
                      ? styles.healthFair
                      : styles.healthGood;

                return (
                  <tr
                    key={employee.id}
                    style={hasDuplicatePhone ? { backgroundColor: 'var(--color-error-bg)' } : undefined}
                    onClick={() => onRowClick(employee)}
                    className={styles.clickableRow}
                  >
                    <td onClick={(event) => event.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleSelect(employee.id)}
                        aria-label={`${isSelected ? 'Deselect' : 'Select'} ${employee.fullName}`}
                      />
                    </td>

                    <td>
                      <div className={styles.employeeCell}>
                        <span className={styles.avatar} aria-hidden="true">
                          {initials(employee.fullName)}
                        </span>
                        <div className={styles.employeeIdentity}>
                          <strong>{employee.fullName}</strong>
                          <span>{employee.employeeId}</span>
                        </div>
                      </div>
                    </td>

                    <td>
                      <a
                        className={styles.phoneLink}
                        href={employee.phone ? `tel:${employee.phone.replace(/[^\d+]/g, '')}` : undefined}
                        onClick={(event) => event.stopPropagation()}
                      >
                        {employee.phone || '-'}
                      </a>
                      {hasDuplicatePhone && (
                        <span style={{ color: 'var(--color-danger)', marginLeft: 6, fontSize: 10 }}>
                          ⚠ Duplicate
                        </span>
                      )}
                    </td>

                    <td>{employee.email || 'Not provided'}</td>

                    <td className={styles.cellCenter}>{formatGender(employee.gender)}</td>

                    <td className={styles.cellCenter}>
                      {shiftLoading
                        ? 'Loading…'
                        : shiftLoadError
                          ? 'Unavailable'
                          : shiftNamesByEmployee.get(employee.id)?.join(', ') || '-'}
                    </td>

                    <td className={styles.addressCell}>
                      <span className={styles.areaBold}>{employee.area}</span>
                      <span className={styles.addressMuted}>{employee.homeAddress || '-'}</span>
                    </td>

                    {!managerAccess && (
                      <td className={styles.cellCenter}>
                        {manager?.fullName || manager?.email || '-'}
                      </td>
                    )}

                    <td className={styles.cellCenter} style={{ fontVariantNumeric: 'tabular-nums' }}>
                      {attendanceLoading ? '…' : rides30d.toLocaleString()}
                    </td>

                    <td className={styles.cellCenter}>
                      {attendanceLoading ? (
                        '…'
                      ) : (
                        <span
                          className={`${styles.healthBadge} ${healthClass}`}
                          title={`${health.noShows} no-show${health.noShows === 1 ? '' : 's'} in last 30 days`}
                        >
                          <span className={styles.healthDot} />
                          {health.status}
                        </span>
                      )}
                    </td>

                    <td className={styles.cellCenter}>
                      <span
                        className={`${styles.status} ${
                          employee.status === 'Active' ? styles.statusActive : styles.statusInactive
                        }`}
                      >
                        <i aria-hidden="true" />
                        {employee.status}
                      </span>
                    </td>

                    {showActionsCol && (
                      <td onClick={(event) => event.stopPropagation()}>
                        <div className={styles.rowActions}>
                          <button
                            type="button"
                            className={styles.actionButton}
                            aria-label={`Edit ${employee.fullName}`}
                            title="Edit employee"
                            onClick={() => onEditClick(employee)}
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            className={styles.actionButton}
                            aria-label={`Delete ${employee.fullName}`}
                            title="Delete employee"
                            onClick={() => onDeleteClick(employee)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>

      {/* Server-side / Paginated Footer */}
      {!loading && !loadError && totalCount > 0 && (
        <div className={styles.pagination}>
          <span className={styles.showing}>
            Showing {startRow.toLocaleString()}–{endRow.toLocaleString()} of {totalCount.toLocaleString()}
          </span>

          <div className={styles.paginationControls}>
            <button
              type="button"
              className={styles.pageButton}
              disabled={safePage <= 1}
              onClick={() => onPageChange(safePage - 1)}
            >
              Previous
            </button>
            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', padding: '0 4px' }}>
              Page {safePage} of {totalPages}
            </span>
            <button
              type="button"
              className={styles.pageButton}
              disabled={safePage >= totalPages}
              onClick={() => onPageChange(safePage + 1)}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
