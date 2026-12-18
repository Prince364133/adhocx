'use client';

import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Modal } from '../common/Modal';
import { opsApi } from '../../lib/api/opsClient';
import {
  CorporateEmployeeItem,
  CorporateRouteItem,
  CorporateTenantOption,
  ManualRouteStopInput,
  VehicleCategoryOption,
} from '../../lib/api/opsTypes';
import styles from './routes.module.css';

export interface CreateRouteModalProps {
  isOpen: boolean;
  tenantId: string;
  company: CorporateTenantOption | null;
  onClose: () => void;
  onCreated: (route: CorporateRouteItem) => void;
}

interface StopDraft {
  employeeId?: string;
  name: string;
  phoneNumber: string;
  address: string;
}

const emptyStop = (): StopDraft => ({
  name: '',
  phoneNumber: '',
  address: '',
});

const fieldStyle: React.CSSProperties = {
  width: '100%',
  height: '34px',
  borderRadius: '6px',
  border: '1px solid var(--border-strong)',
  backgroundColor: 'var(--bg-input)',
  color: 'var(--text-primary)',
  padding: '0 10px',
  fontSize: '13px',
  outline: 'none',
  boxSizing: 'border-box',
};

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '12px',
  fontWeight: 600,
  color: 'var(--text-secondary)',
  marginBottom: '4px',
};

export const CreateRouteModal: React.FC<CreateRouteModalProps> = ({
  isOpen,
  tenantId,
  company,
  onClose,
  onCreated,
}) => {
  const [officeId, setOfficeId] = useState('');
  const [shiftDate, setShiftDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [shiftTime, setShiftTime] = useState('09:00');
  const [direction, setDirection] = useState<'LOGIN' | 'LOGOUT'>('LOGIN');
  const [vehicleCategory, setVehicleCategory] = useState('SEDAN');
  const [maxCapacity, setMaxCapacity] = useState(4);
  const [stops, setStops] = useState<StopDraft[]>([emptyStop()]);
  const [categories, setCategories] = useState<VehicleCategoryOption[]>([]);
  const [employees, setEmployees] = useState<CorporateEmployeeItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    const firstOffice = company?.offices?.[0]?.id || '';
    setOfficeId((prev) => prev || firstOffice);

    void opsApi
      .getVehicleCategories()
      .then((cats) => {
        setCategories(cats);
        setVehicleCategory((prev) => {
          if (cats.length > 0 && !cats.some((c) => c.vehicleType.toUpperCase() === prev.toUpperCase())) {
            return cats[0].vehicleType.toUpperCase();
          }
          return prev;
        });
      })
      .catch(() => setCategories([]));

    if (tenantId) {
      void opsApi
        .getTenantEmployees(tenantId, { isActive: true, limit: 100 })
        .then((res) => setEmployees(res.items ?? []))
        .catch(() => setEmployees([]));
    }
  }, [isOpen, tenantId, company]);

  const offices = company?.offices ?? [];

  const handleEmployeePick = (idx: number, empId: string) => {
    const emp = employees.find((e) => e.id === empId);
    if (!emp) return;
    const defaultAddr =
      emp.locations?.find((l) => l.isDefault)?.addressText ||
      emp.locations?.[0]?.addressText ||
      '';
    setStops((prev) =>
      prev.map((s, i) =>
        i === idx
          ? {
              employeeId: emp.id,
              name: emp.fullName,
              phoneNumber: emp.phoneNumber,
              address: defaultAddr,
            }
          : s,
      ),
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenantId || !officeId) {
      setErrorMsg('Please select an office hub.');
      return;
    }
    if (!shiftDate || !shiftTime) {
      setErrorMsg('Shift date and shift time are required.');
      return;
    }
    const cleanStops: ManualRouteStopInput[] = stops
      .map((s) => ({
        employeeId: s.employeeId,
        name: s.name.trim(),
        phoneNumber: s.phoneNumber.trim(),
        address: s.address.trim(),
      }))
      .filter((s) => s.name.length > 0);

    if (cleanStops.length === 0) {
      setErrorMsg('Add at least one employee stop.');
      return;
    }
    for (const s of cleanStops) {
      if (!s.phoneNumber || !s.address) {
        setErrorMsg('Each stop requires employee name, phone number, and pickup/drop address.');
        return;
      }
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      const created = await opsApi.createManualRoute({
        tenantId,
        officeId,
        shiftDate,
        shiftTime,
        direction,
        vehicleCategory: vehicleCategory.trim() || undefined,
        maxCapacity: Number(maxCapacity) || 4,
        stops: cleanStops,
      });
      setStops([emptyStop()]);
      onCreated(created);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not create route.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="New manual route"
      subtitle={company ? `${company.name} · ${company.code}` : undefined}
      width="580px"
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {errorMsg && (
          <div
            role="alert"
            style={{
              padding: '9px 12px',
              borderRadius: 6,
              fontSize: 12.5,
              backgroundColor: 'var(--color-danger-bg)',
              border: '1px solid var(--color-danger-border)',
              color: 'var(--color-danger)',
            }}
          >
            {errorMsg}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <label style={labelStyle}>Office hub</label>
            <select
              value={officeId}
              onChange={(e) => setOfficeId(e.target.value)}
              style={fieldStyle}
            >
              {offices.length === 0 && <option value="">No active offices</option>}
              {offices.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} ({o.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={labelStyle}>Direction</label>
            <select
              value={direction}
              onChange={(e) => setDirection(e.target.value as 'LOGIN' | 'LOGOUT')}
              style={fieldStyle}
            >
              <option value="LOGIN">Login (Home → Office)</option>
              <option value="LOGOUT">Logout (Office → Home)</option>
            </select>
          </div>

          <div>
            <label style={labelStyle}>Shift date</label>
            <input
              type="date"
              value={shiftDate}
              onChange={(e) => setShiftDate(e.target.value)}
              style={fieldStyle}
            />
          </div>

          <div>
            <label style={labelStyle}>Shift time (IST)</label>
            <input
              type="time"
              value={shiftTime}
              onChange={(e) => setShiftTime(e.target.value)}
              style={fieldStyle}
            />
          </div>

          <div>
            <label style={labelStyle}>Vehicle category</label>
            {categories.length > 0 ? (
              <select
                value={vehicleCategory}
                onChange={(e) => setVehicleCategory(e.target.value)}
                style={fieldStyle}
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.vehicleType.toUpperCase()}>
                    {c.categoryLabel || c.vehicleType}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={vehicleCategory}
                onChange={(e) => setVehicleCategory(e.target.value)}
                style={fieldStyle}
              />
            )}
          </div>

          <div>
            <label style={labelStyle}>Max capacity</label>
            <input
              type="number"
              min={1}
              max={24}
              value={maxCapacity}
              onChange={(e) => setMaxCapacity(Number(e.target.value))}
              style={fieldStyle}
            />
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ ...labelStyle, marginBottom: 0 }}>Employee stops ({stops.length})</span>
            <button
              type="button"
              className={styles.btnSmall}
              onClick={() => setStops((prev) => [...prev, emptyStop()])}
            >
              <Plus size={14} strokeWidth={1.6} />
              <span>Add stop</span>
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 240, overflowY: 'auto' }}>
            {stops.map((stop, idx) => (
              <div
                key={idx}
                style={{
                  padding: 10,
                  borderRadius: 6,
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-surface-muted)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  {employees.length > 0 ? (
                    <select
                      value={stop.employeeId || ''}
                      onChange={(e) => handleEmployeePick(idx, e.target.value)}
                      style={{ ...fieldStyle, flex: 1 }}
                    >
                      <option value="">Pick directory employee (or type below)...</option>
                      {employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.fullName} · {emp.phoneNumber}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                      Stop #{idx + 1}
                    </span>
                  )}
                  {stops.length > 1 && (
                    <button
                      type="button"
                      className={styles.btnSmall}
                      onClick={() => setStops((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove stop"
                    >
                      <Trash2 size={14} strokeWidth={1.6} />
                    </button>
                  )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <input
                    type="text"
                    placeholder="Employee name"
                    value={stop.name}
                    onChange={(e) =>
                      setStops((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, name: e.target.value } : s)),
                      )
                    }
                    style={fieldStyle}
                  />
                  <input
                    type="text"
                    placeholder="Phone number"
                    value={stop.phoneNumber}
                    onChange={(e) =>
                      setStops((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, phoneNumber: e.target.value } : s)),
                      )
                    }
                    style={fieldStyle}
                  />
                </div>

                <input
                  type="text"
                  placeholder="Pickup / dropoff address"
                  value={stop.address}
                  onChange={(e) =>
                    setStops((prev) =>
                      prev.map((s, i) => (i === idx ? { ...s, address: e.target.value } : s)),
                    )
                  }
                  style={fieldStyle}
                />
              </div>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
          <button
            type="button"
            className={styles.btnSecondary}
            onClick={onClose}
            disabled={saving}
          >
            Cancel
          </button>
          <button
            type="submit"
            className={styles.btnPrimary}
            disabled={saving}
          >
            {saving ? 'Creating...' : 'Create route'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
