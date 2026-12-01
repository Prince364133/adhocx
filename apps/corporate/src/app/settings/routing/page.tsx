'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { ContentLoadingSkeleton } from '@adhocx/ui/page-loading';
import { tenantApi } from '../../../lib/api/corporate';
import type { CorporateRoutePolicy, CorporateVehicleCategory } from '../../../lib/api/types';
import { useSession } from '../../../lib/auth/SessionContext';

type RoutingForm = {
  defaultVehicleCategory: string;
  defaultCapacity: string;
  officeRadiusKm: string;
  maxRouteDistanceKm: string;
  maxDetourRatio: string;
  maxRideMinutes: string;
  officeArrivalBufferMinutes: string;
  stopDwellMinutes: string;
  routingPreference: CorporateRoutePolicy['routingPreference'];
  avoidTolls: boolean;
  avoidHighways: boolean;
  nightShiftStart: string;
  nightShiftEnd: string;
};

const numericFields: Array<keyof Pick<
  RoutingForm,
  | 'defaultCapacity'
  | 'officeRadiusKm'
  | 'maxRouteDistanceKm'
  | 'maxDetourRatio'
  | 'maxRideMinutes'
  | 'officeArrivalBufferMinutes'
  | 'stopDwellMinutes'
>> = [
  'defaultCapacity',
  'officeRadiusKm',
  'maxRouteDistanceKm',
  'maxDetourRatio',
  'maxRideMinutes',
  'officeArrivalBufferMinutes',
  'stopDwellMinutes',
];

function toForm(policy: CorporateRoutePolicy): RoutingForm {
  return {
    defaultVehicleCategory: policy.defaultVehicleCategory,
    defaultCapacity: String(policy.defaultCapacity),
    officeRadiusKm: String(policy.officeRadiusKm),
    maxRouteDistanceKm: String(policy.maxRouteDistanceKm),
    maxDetourRatio: String(policy.maxDetourRatio),
    maxRideMinutes: String(policy.maxRideMinutes),
    officeArrivalBufferMinutes: String(policy.officeArrivalBufferMinutes),
    stopDwellMinutes: String(policy.stopDwellMinutes),
    routingPreference: policy.routingPreference,
    avoidTolls: policy.avoidTolls,
    avoidHighways: policy.avoidHighways,
    nightShiftStart: policy.nightShiftStart,
    nightShiftEnd: policy.nightShiftEnd,
  };
}

export default function RoutePlanningSettingsPage() {
  const { tenantId, status, can } = useSession();
  const canEdit = can('policy:write');
  const [form, setForm] = useState<RoutingForm | null>(null);
  const [categories, setCategories] = useState<CorporateVehicleCategory[]>([]);
  const [policy, setPolicy] = useState<CorporateRoutePolicy | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadPolicy = useCallback(async () => {
    if (status === 'loading') return;
    if (!tenantId) {
      setLoading(false);
      setError('Sign in with a corporate account to manage route planning settings.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [current, activeCategories] = await Promise.all([
        tenantApi.routePolicy(tenantId),
        tenantApi.routePolicyVehicleCategories(tenantId),
      ]);
      setPolicy(current);
      setForm(toForm(current));
      setCategories(activeCategories);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to load route planning settings.');
    } finally {
      setLoading(false);
    }
  }, [status, tenantId]);

  useEffect(() => {
    void loadPolicy();
  }, [loadPolicy]);

  function update<K extends keyof RoutingForm>(key: K, value: RoutingForm[K]) {
    setForm((current) => current ? { ...current, [key]: value } : current);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!tenantId || !form) return;
    setError(null);
    setNotice(null);

    const values = numericFields.map((key) => Number(form[key]));
    if (values.some((value) => !Number.isFinite(value))) {
      setError('Enter a valid number for each route planning limit.');
      return;
    }

    setSaving(true);
    try {
      const updated = await tenantApi.createRoutePolicyVersion(tenantId, {
        defaultVehicleCategory: form.defaultVehicleCategory,
        defaultCapacity: Number(form.defaultCapacity),
        officeRadiusKm: Number(form.officeRadiusKm),
        maxRouteDistanceKm: Number(form.maxRouteDistanceKm),
        maxDetourRatio: Number(form.maxDetourRatio),
        maxRideMinutes: Number(form.maxRideMinutes),
        officeArrivalBufferMinutes: Number(form.officeArrivalBufferMinutes),
        stopDwellMinutes: Number(form.stopDwellMinutes),
        routingPreference: form.routingPreference,
        avoidTolls: form.avoidTolls,
        avoidHighways: form.avoidHighways,
        nightShiftStart: form.nightShiftStart,
        nightShiftEnd: form.nightShiftEnd,
      });
      setPolicy(updated);
      setForm(toForm(updated));
      setNotice('Route planning settings saved as a new policy version.');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to save route planning settings.');
    } finally {
      setSaving(false);
    }
  }

  const categoryCapacity = form?.defaultVehicleCategory === 'ALL'
    ? Math.max(...categories.map((category) => category.maxSeats), 1)
    : categories.find((category) => category.vehicleType === form?.defaultVehicleCategory)?.maxSeats ?? 12;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <header>
        <h1 style={{ margin: 0, fontSize: 20, color: 'var(--text-primary)' }}>Route planning settings</h1>
        <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
          Set the tenant-wide optimizer defaults. Schedule and employee data still determine which trips need routes.
        </p>
      </header>

      {error && <p role="alert" style={{ color: 'var(--color-danger)' }}>{error}</p>}
      {notice && <p role="status" style={{ color: 'var(--color-success, #15803d)' }}>{notice}</p>}
      {loading && (
        <section className="surface-card" style={{ padding: 20 }}>
          <ContentLoadingSkeleton kind="form" count={6} label="Loading route planning settings…" />
        </section>
      )}

      {!loading && form && (
        <form onSubmit={save} className="surface-card" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 22 }}>
          {policy && (
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 12 }}>
              Current policy version: {policy.version ?? 'default'}{policy.effectiveFrom ? ` · Effective ${new Date(policy.effectiveFrom).toLocaleString()}` : ''}
            </p>
          )}

          <section>
            <h2 style={{ margin: '0 0 14px', fontSize: 15 }}>Fleet and route limits</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
              <label style={labelStyle}>
                Vehicle selection
                <select
                  value={form.defaultVehicleCategory}
                  onChange={(event) => update('defaultVehicleCategory', event.target.value)}
                  disabled={!canEdit || saving}
                  style={inputStyle}
                >
                  <option value="ALL">Automatic mixed fleet</option>
                  {categories.map((category) => (
                    <option key={category.vehicleType} value={category.vehicleType}>
                      {category.vehicleType} only
                    </option>
                  ))}
                </select>
              </label>
              <NumberInput
                label="Maximum passengers per vehicle"
                value={form.defaultCapacity}
                onChange={(value) => update('defaultCapacity', value)}
                min={1}
                max={categoryCapacity}
                disabled={!canEdit || saving}
              />
              <NumberInput label="Maximum pickup radius from office (km)" value={form.officeRadiusKm} onChange={(value) => update('officeRadiusKm', value)} min={1} max={50} disabled={!canEdit || saving} />
              <NumberInput label="Maximum route distance (km)" value={form.maxRouteDistanceKm} onChange={(value) => update('maxRouteDistanceKm', value)} min={1} max={50} disabled={!canEdit || saving} />
              <NumberInput label="Maximum detour ratio" value={form.maxDetourRatio} onChange={(value) => update('maxDetourRatio', value)} min={1} max={2.5} step={0.05} disabled={!canEdit || saving} />
              <NumberInput label="Maximum ride duration (minutes)" value={form.maxRideMinutes} onChange={(value) => update('maxRideMinutes', value)} min={15} max={240} disabled={!canEdit || saving} />
            </div>
          </section>

          <section>
            <h2 style={{ margin: '0 0 14px', fontSize: 15 }}>Routing preferences</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
              <label style={labelStyle}>
                Optimization mode
                <select
                  value={form.routingPreference}
                  onChange={(event) => update('routingPreference', event.target.value as RoutingForm['routingPreference'])}
                  disabled={!canEdit || saving}
                  style={inputStyle}
                >
                  <option value="TRAFFIC_UNAWARE">Distance and time estimates</option>
                  <option value="TRAFFIC_AWARE">Traffic aware</option>
                  <option value="TRAFFIC_AWARE_OPTIMAL">Traffic aware, optimized</option>
                </select>
              </label>
              <NumberInput label="Office arrival buffer (minutes)" value={form.officeArrivalBufferMinutes} onChange={(value) => update('officeArrivalBufferMinutes', value)} min={0} max={120} disabled={!canEdit || saving} />
              <NumberInput label="Dwell time per stop (minutes)" value={form.stopDwellMinutes} onChange={(value) => update('stopDwellMinutes', value)} min={1} max={10} disabled={!canEdit || saving} />
              <label style={checkboxLabelStyle}>
                <input type="checkbox" checked={form.avoidTolls} onChange={(event) => update('avoidTolls', event.target.checked)} disabled={!canEdit || saving} />
                Avoid toll roads
              </label>
              <label style={checkboxLabelStyle}>
                <input type="checkbox" checked={form.avoidHighways} onChange={(event) => update('avoidHighways', event.target.checked)} disabled={!canEdit || saving} />
                Avoid highways
              </label>
            </div>
          </section>

          <section>
            <h2 style={{ margin: '0 0 14px', fontSize: 15 }}>Night shift window</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
              <label style={labelStyle}>
                Starts at
                <input type="time" value={form.nightShiftStart} onChange={(event) => update('nightShiftStart', event.target.value)} disabled={!canEdit || saving} style={inputStyle} />
              </label>
              <label style={labelStyle}>
                Ends at
                <input type="time" value={form.nightShiftEnd} onChange={(event) => update('nightShiftEnd', event.target.value)} disabled={!canEdit || saving} style={inputStyle} />
              </label>
            </div>
          </section>

          {canEdit ? (
            <button type="submit" disabled={saving} style={buttonStyle}>
              {saving ? 'Saving…' : 'Save route settings'}
            </button>
          ) : (
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
              Your role can view these settings but cannot change them.
            </p>
          )}
        </form>
      )}
    </div>
  );
}

function NumberInput({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min: number;
  max: number;
  step?: number;
  disabled: boolean;
}) {
  return (
    <label style={labelStyle}>
      {label}
      <input type="number" value={value} min={min} max={max} step={step} onChange={(event) => onChange(event.target.value)} disabled={disabled} style={inputStyle} />
    </label>
  );
}

const labelStyle = {
  display: 'flex',
  flexDirection: 'column' as const,
  gap: 6,
  fontSize: 13,
  color: 'var(--text-secondary)',
};

const inputStyle = {
  width: '100%',
  border: '1px solid var(--border-subtle)',
  borderRadius: 8,
  padding: '9px 10px',
  background: 'var(--bg-surface)',
  color: 'var(--text-primary)',
  fontSize: 13,
};

const checkboxLabelStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: 9,
  fontSize: 13,
  color: 'var(--text-secondary)',
};

const buttonStyle = {
  alignSelf: 'flex-start',
  border: 0,
  borderRadius: 8,
  padding: '10px 16px',
  background: 'var(--color-primary, #2563eb)',
  color: '#fff',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
};
