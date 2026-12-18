'use client';

import React, { useEffect, useState } from 'react';
import { Mail, Phone, ShieldCheck, Trash2, UserCheck, X } from 'lucide-react';
import type { AttendanceRow, CorporateUser } from '../../../lib/api/types';
import { computeRideHealth, type EmployeeDirectoryRecord } from '../employeeMetrics';
import styles from '../EmployeeDirectory.module.css';

interface EmployeeDrawerProps {
  employee: EmployeeDirectoryRecord;
  shiftNames: string[];
  managerName: string | null;
  attendance: AttendanceRow | null;
  attendanceLoading?: boolean;
  canWrite: boolean;
  canAssignManager: boolean;
  managers: CorporateUser[];
  assigningManager?: boolean;
  onAssignManager: (employee: EmployeeDirectoryRecord, managerUserId: string) => Promise<void>;
  onManagerAccess?: (employee: EmployeeDirectoryRecord) => void;
  onDelete: (employee: EmployeeDirectoryRecord) => void;
  onClose: () => void;
  editAction?: React.ReactNode;
}

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function EmployeeDrawer({
  employee,
  shiftNames,
  managerName,
  attendance,
  attendanceLoading = false,
  canWrite,
  canAssignManager,
  managers,
  assigningManager = false,
  onAssignManager,
  onManagerAccess,
  onDelete,
  onClose,
  editAction,
}: EmployeeDrawerProps) {
  const [showAssignPicker, setShowAssignPicker] = useState(false);
  const [nextManagerId, setNextManagerId] = useState(employee.managerUserId ?? '');

  useEffect(() => {
    setNextManagerId(employee.managerUserId ?? '');
    setShowAssignPicker(false);
  }, [employee]);

  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [onClose]);

  const scheduledRides = attendance?.scheduledRides ?? 0;
  const boarded = attendance?.boarded ?? 0;
  const noShows = attendance?.noShows ?? 0;
  const onTimeBoarded = Math.max(0, boarded - (attendance?.lateDays ?? 0));
  const onTimeBoardingPct =
    scheduledRides > 0 ? Math.round((onTimeBoarded / scheduledRides) * 100) : null;
  const health = computeRideHealth(noShows);
  const healthClass =
    health.tone === 'danger'
      ? styles.healthWatch
      : health.tone === 'warning'
        ? styles.healthFair
        : styles.healthGood;

  return (
    <div
      className={styles.overlay}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className={styles.drawer}
        role="dialog"
        aria-modal="true"
        aria-labelledby="employee-detail-title"
      >
        <header className={styles.drawerHeader}>
          <div>
            <h2 id="employee-detail-title">Employee profile</h2>
          </div>
          <button
            type="button"
            className={styles.iconButton}
            onClick={onClose}
            aria-label="Close employee profile"
          >
            <X size={18} />
          </button>
        </header>

        <div className={styles.drawerBody}>
          <div className={styles.profile}>
            <span className={`${styles.avatar} ${styles.avatarLarge}`} aria-hidden="true">
              {getInitials(employee.fullName)}
            </span>
            <h3>{employee.fullName}</h3>
            <span className={styles.profileId}>{employee.employeeId}</span>
            <span
              className={`${styles.status} ${
                employee.status === 'Active' ? styles.statusActive : styles.statusInactive
              }`}
            >
              <i aria-hidden="true" />
              {employee.status}
            </span>
          </div>

          <section className={styles.detailSection}>
            <h3>Contact</h3>
            <div className={styles.detailItem}>
              <span>Email</span>
              <a href={employee.email ? `mailto:${employee.email}` : undefined}>
                <Mail size={14} />
                {employee.email || 'Not provided'}
              </a>
            </div>
            <div className={styles.detailItem}>
              <span>Phone</span>
              <a href={employee.phone ? `tel:${employee.phone.replace(/[^\d+]/g, '')}` : undefined}>
                <Phone size={14} />
                {employee.phone || 'Not provided'}
              </a>
            </div>
          </section>

          <section className={styles.detailSection}>
            <h3>Shift &amp; Address</h3>
            <div className={styles.detailItem}>
              <span>Assigned shift</span>
              <strong>{shiftNames.length > 0 ? shiftNames.join(', ') : 'Unassigned'}</strong>
            </div>
            <div className={styles.detailItem}>
              <span>Area</span>
              <strong>{employee.area}</strong>
            </div>
            <div className={styles.detailItem}>
              <span>Address</span>
              <strong>{employee.homeAddress || 'Not provided'}</strong>
            </div>
          </section>

          <section className={styles.detailSection}>
            <h3>Manager</h3>
            <div className={styles.detailItem}>
              <span>Assigned manager</span>
              <strong>{managerName || 'No manager assigned'}</strong>
            </div>
            <div className={styles.detailItem}>
              <span>Portal access</span>
              <strong>
                {employee.portalRole === 'CORPORATE_MANAGER'
                  ? `Manager${employee.corporateRole ? ` · ${employee.corporateRole}` : ''}`
                  : 'Employee'}
              </strong>
            </div>
            {canAssignManager && showAssignPicker && (
              <div style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'center' }}>
                <select
                  aria-label="Choose manager"
                  value={nextManagerId}
                  onChange={(event) => setNextManagerId(event.target.value)}
                  style={{
                    flex: 1,
                    height: 34,
                    border: '1px solid var(--border-strong)',
                    borderRadius: 6,
                    padding: '0 8px',
                    background: 'var(--bg-input)',
                    color: 'var(--text-primary)',
                    fontSize: 12,
                  }}
                >
                  <option value="">No manager</option>
                  {managers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.fullName || m.email || m.id}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className={styles.primaryButton}
                  disabled={assigningManager}
                  onClick={() =>
                    void onAssignManager(employee, nextManagerId).then(() => setShowAssignPicker(false))
                  }
                >
                  {assigningManager ? 'Saving…' : 'Apply'}
                </button>
              </div>
            )}
          </section>

          <section className={styles.detailSection}>
            <h3>30-day transport activity</h3>
            {attendanceLoading ? (
              <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>
                Loading 30-day attendance…
              </p>
            ) : (
              <>
                <div className={styles.detailItem}>
                  <span>Rides scheduled</span>
                  <strong>{scheduledRides}</strong>
                </div>
                <div className={styles.detailItem}>
                  <span>On-time boarding %</span>
                  <strong>{onTimeBoardingPct !== null ? `${onTimeBoardingPct}%` : '—'}</strong>
                </div>
                <div className={styles.detailItem}>
                  <span>No-shows (30d)</span>
                  <strong>{noShows}</strong>
                </div>
                <div className={styles.detailItem}>
                  <span>Ride health</span>
                  <span className={`${styles.healthBadge} ${healthClass}`}>
                    <span className={styles.healthDot} />
                    {health.status}
                  </span>
                </div>
              </>
            )}
          </section>
        </div>

        <footer className={styles.drawerFooter} style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {editAction}
            {canAssignManager && onManagerAccess && (
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => onManagerAccess(employee)}
              >
                <ShieldCheck size={14} />{' '}
                {employee.portalRole === 'CORPORATE_MANAGER' ? 'Manager access' : 'Assign as manager'}
              </button>
            )}
            {canAssignManager && (
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => setShowAssignPicker((prev) => !prev)}
              >
                <UserCheck size={14} /> Assign manager
              </button>
            )}
            {canWrite && (
              <button
                type="button"
                className={styles.dangerButton}
                onClick={() => onDelete(employee)}
              >
                <Trash2 size={14} /> Delete
              </button>
            )}
          </div>
          <button type="button" className={styles.secondaryButton} onClick={onClose}>
            Close
          </button>
        </footer>
      </section>
    </div>
  );
}
