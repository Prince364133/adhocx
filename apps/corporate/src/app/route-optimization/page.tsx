'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ContentLoadingSkeleton } from '@adhocx/ui/page-loading';
import { CircleAlert, Save, Settings, Shield } from 'lucide-react';
import { policyApi } from '../../lib/api/corporate';
import type { CorporateTenantPolicy, VehicleCategory } from '../../lib/api/types';
import { useSession } from '../../lib/auth/SessionContext';
import styles from './RouteOptimization.module.css';

type Feedback = { kind: 'success' | 'error'; text: string } | null;
type FieldErrors = Partial<Record<keyof CorporateTenantPolicy, string>>;

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'The request could not be completed. Please try again.';
}

function Card({ children }: { children: React.ReactNode }) {
  return <section className={styles.card}>{children}</section>;
}

function SectionHeading({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className={styles.sectionHeading}>
      <div>
        <h2 className={styles.sectionTitle}>{title}</h2>
        <p className={styles.sectionDescription}>{description}</p>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = 'number',
  min,
  max,
  step,
  help,
  disabled = false,
  error,
}: {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  type?: string;
  min?: string;
  max?: string;
  step?: string;
  help?: string;
  disabled?: boolean;
  error?: string;
}) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <input
        type={type}
        value={value}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className={`${styles.fieldInput}${error ? ` ${styles.fieldInputError}` : ''}`}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${label.replace(/\s+/g, '-')}-error` : undefined}
      />
      {help && <span className={styles.fieldHelp}>{help}</span>}
      {error && <span id={`${label.replace(/\s+/g, '-')}-error`} className={styles.fieldError}>{error}</span>}
    </label>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
  disabled = false,
  error,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  disabled?: boolean;
  error?: string;
}) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <select
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className={`${styles.fieldSelect}${error ? ` ${styles.fieldInputError}` : ''}`}
        aria-invalid={Boolean(error)}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {error && <span className={styles.fieldError}>{error}</span>}
    </label>
  );
}

function CheckboxField({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className={styles.checkboxField}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

function Notice({ children, error = false }: { children: React.ReactNode; error?: boolean }) {
  return (
    <div role={error ? 'alert' : 'note'} className={`${styles.notice}${error ? ` ${styles.noticeError}` : ''}`}>
      <span className={styles.noticeIcon}>{error ? <CircleAlert size={15} /> : <Shield size={15} />}</span>
      <div>{children}</div>
    </div>
  );
}

function ActionButton({
  children,
  onClick,
  disabled = false,
  type = 'button',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: 'button' | 'submit';
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={styles.actionButton}
    >
      {children}
    </button>
  );
}

export default function RouteOptimizationPage() {
  const { status, tenantId, can } = useSession();
  const [policy, setPolicy] = useState<CorporateTenantPolicy | null>(null);
  const [vehicleCategories, setVehicleCategories] = useState<VehicleCategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [form, setForm] = useState<Partial<CorporateTenantPolicy>>({});
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const canReadPolicy = can('policy:read');
  const canWritePolicy = can('policy:write');

  const loadPolicy = useCallback(async () => {
    if (!tenantId || !canReadPolicy) {
      setPolicy(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const [effectivePolicy, categories] = await Promise.all([
        policyApi.getEffective(tenantId),
        policyApi.getVehicleCategories(tenantId),
      ]);
      setPolicy(effectivePolicy);
      setForm(effectivePolicy);
      setVehicleCategories(categories);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setIsLoading(false);
    }
  }, [tenantId, canReadPolicy]);

  useEffect(() => {
    void loadPolicy();
  }, [loadPolicy]);

  const validateForm = (): boolean => {
    const errors: FieldErrors = {};

    // Validate numeric fields
    if (form.pickupRadiusKm !== undefined && (form.pickupRadiusKm < 1 || form.pickupRadiusKm > 100)) {
      errors.pickupRadiusKm = 'Must be between 1 and 100 km';
    }
    if (form.maxRouteDistanceKm !== undefined && (form.maxRouteDistanceKm < 1 || form.maxRouteDistanceKm > 200)) {
      errors.maxRouteDistanceKm = 'Must be between 1 and 200 km';
    }

    if (form.maxDetourMinutes !== undefined && (form.maxDetourMinutes < 0 || form.maxDetourMinutes > 60)) {
      errors.maxDetourMinutes = 'Must be between 0 and 60 minutes';
    }
    if (form.officeArrivalBufferMinutes !== undefined && (form.officeArrivalBufferMinutes < 0 || form.officeArrivalBufferMinutes > 60)) {
      errors.officeArrivalBufferMinutes = 'Must be between 0 and 60 minutes';
    }
    if (form.stopDwellMinutes !== undefined && (form.stopDwellMinutes < 1 || form.stopDwellMinutes > 30)) {
      errors.stopDwellMinutes = 'Must be between 1 and 30 minutes';
    }


    // Validate vehicle category and capacity
    if (form.defaultVehicleCategory) {
      const category = vehicleCategories.find((c) => c.vehicleType === form.defaultVehicleCategory);
      if (!category && form.defaultVehicleCategory !== 'ALL') {
        errors.defaultVehicleCategory = 'Invalid vehicle category';
      }
      if (form.defaultCapacity !== undefined && category && form.defaultCapacity > category.maxSeats) {
        errors.defaultCapacity = `Cannot exceed ${category.maxSeats} seats for ${category.vehicleType}`;
      }
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSave = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!tenantId || !canWritePolicy || !validateForm()) return;

    setIsSaving(true);
    setFeedback(null);
    try {
      await policyApi.createVersion(tenantId, form);
      await loadPolicy();
      setFeedback({ kind: 'success', text: 'Route optimization settings saved successfully.' });
    } catch (err) {
      setFeedback({ kind: 'error', text: errorText(err) });
    } finally {
      setIsSaving(false);
    }
  };

  const updateForm = <K extends keyof CorporateTenantPolicy>(key: K, value: CorporateTenantPolicy[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    // Clear field error when user starts typing
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  // Vehicle mode options
  const vehicleModeOptions = [
    { value: 'ALL', label: 'Auto mixed fleet (default)' },
    { value: 'SEDAN', label: 'Sedan only' },
    { value: 'SUV', label: 'SUV only' },
    ...vehicleCategories.map((cat) => ({
      value: cat.vehicleType,
      label: `${cat.vehicleType} (max ${cat.maxSeats} seats)`,
    })),
  ];

  if (status !== 'ready' || isLoading) {
    return <ContentLoadingSkeleton kind="table" />;
  }

  if (!canReadPolicy) {
    return (
      <div className={styles.page}>
        <Card>
          <div className={styles.emptyState}>
            <Shield size={32} />
            <p>You don't have permission to view route optimization settings.</p>
          </div>
        </Card>
      </div>
    );
  }

  if (error) {
    return (
      <div className={styles.page}>
        <Card>
          <Notice error>{error}</Notice>
        </Card>
      </div>
    );
  }

  if (!policy) {
    return (
      <div className={styles.page}>
        <Card>
          <div className={styles.emptyState}>
            <Settings size={32} />
            <p>Unable to load route optimization settings.</p>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.pageHeader}>
        <div className={styles.titleBlock}>
          <nav className={styles.breadcrumbs} aria-label="Breadcrumb">
            <span>Corporate workspace</span>
            <span aria-hidden="true">›</span>
            <span>Settings</span>
            <span aria-hidden="true">›</span>
            <span>Route Optimization</span>
          </nav>
          <h1 className={styles.pageTitle}>Route Optimization Settings</h1>
          <p className={styles.pageSubtitle}>
            Configure vehicle routing, pickup rules, and routing preferences for your organization
          </p>
        </div>
      </header>

      <Card>
        <SectionHeading
          title="Policy Information"
          description="Current policy version and effective date"
        />
        <div className={styles.policyInfo}>
          <div className={styles.policyInfoItem}>
            <span className={styles.policyInfoLabel}>Version</span>
            <span className={styles.policyInfoValue}>
              {policy.version ? `v${policy.version}` : 'Default'}
            </span>
          </div>
          <div className={styles.policyInfoItem}>
            <span className={styles.policyInfoLabel}>Source</span>
            <span className={styles.policyInfoValue}>
              {policy.source === 'TENANT_POLICY' ? 'Custom Policy' : 'Platform Default'}
            </span>
          </div>
          <div className={styles.policyInfoItem}>
            <span className={styles.policyInfoLabel}>Effective From</span>
            <span className={styles.policyInfoValue}>
              {policy.effectiveFrom
                ? new Date(policy.effectiveFrom).toLocaleDateString()
                : 'Not set'}
            </span>
          </div>
        </div>
      </Card>

      <form onSubmit={handleSave} className={styles.form}>
        <Card>
          <SectionHeading
            title="Vehicle Configuration"
            description="Set vehicle type and passenger capacity limits"
          />
          <div className={styles.formGrid}>
            <SelectField
              label="Vehicle mode"
              value={form.defaultVehicleCategory || 'ALL'}
              onChange={(value) => updateForm('defaultVehicleCategory', value)}
              options={vehicleModeOptions}
              disabled={!canWritePolicy}
              error={fieldErrors.defaultVehicleCategory}
            />
            <Field
              label="Passenger capacity"
              value={form.defaultCapacity ?? 7}
              onChange={(value) => updateForm('defaultCapacity', parseInt(value, 10))}
              type="number"
              min="1"
              max="12"
              help="Maximum passengers per vehicle"
              disabled={!canWritePolicy}
              error={fieldErrors.defaultCapacity}
            />
          </div>
        </Card>

        <Card>
          <SectionHeading
            title="Pickup & Routing Limits"
            description="Configure pickup radius, route distance, and time constraints"
          />
          <div className={styles.formGrid}>
            <Field
              label="Maximum pickup radius from office"
              value={form.pickupRadiusKm ?? 50}
              onChange={(value) => updateForm('pickupRadiusKm', parseFloat(value))}
              type="number"
              min="1"
              max="100"
              step="1"
              help="Maximum distance (km) from office for pickup"
              disabled={!canWritePolicy}
              error={fieldErrors.pickupRadiusKm}
            />
            <Field
              label="Maximum route distance limit"
              value={form.maxRouteDistanceKm ?? 50}
              onChange={(value) => updateForm('maxRouteDistanceKm', parseFloat(value))}
              type="number"
              min="10"
              max="200"
              step="1"
              help="Maximum total route distance (km)"
              disabled={!canWritePolicy}
              error={fieldErrors.maxRouteDistanceKm}
            />
            <Field
              label="Passenger detour limit"
              value={form.maxDetourMinutes ?? 15}
              onChange={(value) => updateForm('maxDetourMinutes', parseInt(value, 10))}
              type="number"
              min="0"
              max="60"
              help="Maximum detour time for pickups (minutes)"
              disabled={!canWritePolicy}
              error={fieldErrors.maxDetourMinutes}
            />
          </div>
        </Card>

        <Card>
          <SectionHeading
            title="Timing & Scheduling"
            description="Configure arrival buffers and dwell times"
          />
          <div className={styles.formGrid}>
            <Field
              label="Office arrival buffer"
              value={form.officeArrivalBufferMinutes ?? 10}
              onChange={(value) => updateForm('officeArrivalBufferMinutes', parseInt(value, 10))}
              type="number"
              min="0"
              max="60"
              help="Buffer time before office arrival (minutes)"
              disabled={!canWritePolicy}
              error={fieldErrors.officeArrivalBufferMinutes}
            />
            <Field
              label="Pickup/drop dwell time"
              value={form.stopDwellMinutes ?? 10}
              onChange={(value) => updateForm('stopDwellMinutes', parseInt(value, 10))}
              type="number"
              min="1"
              max="30"
              help="Time allowed for pickup/drop-off (minutes)"
              disabled={!canWritePolicy}
              error={fieldErrors.stopDwellMinutes}
            />
          </div>
        </Card>

        <Card>
          <SectionHeading
            title="Routing Preferences"
            description="Configure routing engine preferences"
          />
          <div className={styles.checkboxGroup}>
            <CheckboxField
              label="Avoid tolls"
              checked={form.avoidTolls ?? false}
              onChange={(checked) => updateForm('avoidTolls', checked)}
              disabled={!canWritePolicy}
            />
            <CheckboxField
              label="Avoid highways"
              checked={form.avoidHighways ?? false}
              onChange={(checked) => updateForm('avoidHighways', checked)}
              disabled={!canWritePolicy}
            />
            <CheckboxField
              label="Consider traffic"
              checked={form.considerTraffic ?? true}
              onChange={(checked) => updateForm('considerTraffic', checked)}
              disabled={!canWritePolicy}
            />
          </div>
        </Card>

        {feedback && (
          <Notice error={feedback.kind === 'error'}>
            {feedback.text}
          </Notice>
        )}

        {canWritePolicy && (
          <div className={styles.formActions}>
            <ActionButton type="submit" disabled={isSaving}>
              <Save size={16} />
              {isSaving ? 'Saving...' : 'Save Changes'}
            </ActionButton>
          </div>
        )}

        {!canWritePolicy && (
          <Notice>
            You have read-only access to these settings. Contact your administrator to make changes.
          </Notice>
        )}

        <Notice>
          <strong>Important:</strong> Changes to route optimization settings take effect from the effective date
          and do not trigger immediate replanning of existing routes. New routes will use the updated settings.
        </Notice>
      </form>
    </div>
  );
}
