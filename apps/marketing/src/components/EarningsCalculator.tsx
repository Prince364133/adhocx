import React, { useState } from 'react';

interface VehicleTier {
  id: string;
  name: string;
  category: string;
  models: string;
  useCase: string;
  features: string[];
  specs: { label: string; value: string }[];
}

function VehicleIcon({ type, isSelected }: { type: string; isSelected: boolean }) {
  const stroke = isSelected ? 'var(--marketing-link-color)' : 'var(--marketing-text-muted)';
  if (type === 'suv' || type.includes('muv') || type.includes('6') || type.includes('7')) {
    return (
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: 'inline-block' }}>
        <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.5 2.8C2 10.9 2 11 2 11.2V16c0 .6.4 1 1 1h2" />
        <circle cx="7" cy="17" r="2" />
        <path d="M9 17h6" />
        <circle cx="17" cy="17" r="2" />
      </svg>
    );
  }
  if (type === 'innova' || type.includes('executive')) {
    return (
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: 'inline-block' }}>
        <path d="M14 16H9m10 0h3v-3.15a1 1 0 0 0-.84-.99L16 11l-2.7-3.6a1 1 0 0 0-.8-.4H5.24a2 2 0 0 0-1.8 1.1l-.8 1.63A6 6 0 0 0 2 12.42V16h2" />
        <circle cx="6.5" cy="16.5" r="2.5" />
        <circle cx="16.5" cy="16.5" r="2.5" />
      </svg>
    );
  }
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: 'inline-block' }}>
      <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2" />
      <circle cx="7" cy="17" r="2" />
      <path d="M9 17h6" />
      <circle cx="17" cy="17" r="2" />
    </svg>
  );
}

const VEHICLE_TIERS: VehicleTier[] = [
  {
    id: 'sedan',
    name: 'Compact Sedan',
    category: 'Commercial 4-Seater',
    models: 'Maruti Dzire • Toyota Etios • Hyundai Aura',
    useCase: 'Daily corporate tech park shift transit, manager duties, and airport transfers',
    features: [
      'Pre-scheduled confirmed corporate pickup & drop rosters',
      'Direct in-app route dispatch with transparent drop details',
      'Instant settlement to registered bank account or UPI on demand',
      'Verified corporate shift assignments with direct in-app tracking'
    ],
    specs: [
      { label: 'Passenger Capacity', value: '4 Passengers' },
      { label: 'Vehicle Compliance', value: 'Yellow-Plate Commercial' },
      { label: 'Permit Scope', value: 'Hyderabad & Telangana' },
      { label: 'Settlement Speed', value: 'Direct Bank / UPI' }
    ]
  },
  {
    id: 'muv',
    name: '6/7-Seater MUV',
    category: 'Commercial 6 & 7-Seater',
    models: 'Maruti Ertiga • Maruti XL6 • Kia Carens',
    useCase: 'Shared corporate team clusters, executive office runs, and airport transit',
    features: [
      'High-demand shared employee shift clusters across IT corridors',
      'Consistent multi-passenger duty schedules',
      'Real-time automated digital duty slips and passenger OTP verification',
      'Dedicated driver helpline in Telugu, Hindi, and English'
    ],
    specs: [
      { label: 'Passenger Capacity', value: '6-7 Passengers' },
      { label: 'Vehicle Compliance', value: 'Yellow-Plate Commercial' },
      { label: 'Air Conditioning', value: 'Rear Roof-Mounted Vents' },
      { label: 'Settlement Speed', value: 'Direct Bank / UPI' }
    ]
  },
  {
    id: 'innova',
    name: 'Executive SUV',
    category: 'Executive 7-Seater',
    models: 'Toyota Innova Crysta • Toyota Hycross',
    useCase: 'VIP corporate delegations, business roadshows, and premium airport duties',
    features: [
      'Executive corporate reservations and dedicated client itineraries',
      'Priority assignment for top-rated commercial chauffeurs',
      'Group accidental insurance coverage while on duty',
      'Automated digital trip logging and fast bank transfers'
    ],
    specs: [
      { label: 'Passenger Capacity', value: '7 Passengers' },
      { label: 'Vehicle Compliance', value: 'Executive Yellow-Plate' },
      { label: 'Comfort Class', value: 'Climate Control & Captain Seats' },
      { label: 'Settlement Speed', value: 'Direct Bank / UPI' }
    ]
  }
];

export default function EarningsCalculator() {
  const [selectedVehicle, setSelectedVehicle] = useState<string>('sedan');
  const activeTier = VEHICLE_TIERS.find((v) => v.id === selectedVehicle) || VEHICLE_TIERS[0];
  const modelChips = activeTier.models.split('•').map((m) => m.trim()).filter(Boolean);

  return (
    <div className="drv-calc-shell">
      {/* Top Accent Strip */}
      <div className="drv-calc-topbar" aria-hidden="true" />

      {/* Vehicle Type Selection — Unified Segmented Switcher */}
      <div className="drv-calc-tray" role="tablist" aria-label="Commercial vehicle categories">
        <div className="drv-calc-tabs">
          {VEHICLE_TIERS.map((v) => {
            const isSelected = v.id === selectedVehicle;
            return (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setSelectedVehicle(v.id)}
                className={`drv-calc-tab${isSelected ? ' is-active' : ''}`}
              >
                <span className={`drv-calc-tab-icon${isSelected ? ' is-active' : ''}`}>
                  <VehicleIcon type={v.id} isSelected={isSelected} />
                </span>
                <span className="drv-calc-tab-copy">
                  <span className="drv-calc-tab-name">{v.name}</span>
                  <span className="drv-calc-tab-cat">{v.category}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Vehicle Details Card */}
      <div className="drv-calc-detail" role="tabpanel">
        <div className="drv-calc-head">
          <div>
            <span className="drv-calc-active-pill">
              <span className="drv-calc-active-dot" aria-hidden="true" />
              Active Commercial Category
            </span>
            <h3 className="drv-calc-detail-title">
              {activeTier.name} &mdash; {activeTier.category}
            </h3>
          </div>
          <div className="drv-calc-model-chips" aria-label="Eligible commercial vehicle models">
            {modelChips.map((model, i) => (
              <span key={i} className="drv-calc-model-chip">{model}</span>
            ))}
          </div>
        </div>

        <p className="drv-calc-duties">
          <strong>Primary Operational Duties:</strong> {activeTier.useCase}
        </p>

        {/* Feature Checkpoints — Balanced 2x2 Grid */}
        <div className="drv-calc-features">
          {activeTier.features.map((feat, idx) => (
            <div key={idx} className="drv-calc-feature-item">
              <span className="drv-calc-feat-check" aria-hidden="true">
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="var(--marketing-success)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
              </span>
              <span>{feat}</span>
            </div>
          ))}
        </div>

        {/* Spec Cards — 4-Column Desktop / 2x2 Mobile */}
        <div className="drv-calc-specs">
          {activeTier.specs.map((spec, i) => (
            <div key={i} className="drv-calc-spec-card">
              <div className="drv-calc-spec-lbl">{spec.label}</div>
              <div className="drv-calc-spec-val">{spec.value}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Driver App Download & Benefits Card */}
      <div className="drv-calc-download">
        <div className="drv-calc-dl-row">
          <div>
            <div className="drv-calc-dl-kicker">
              Official Android Driver Application
            </div>
            <div className="drv-calc-dl-title">
              Get the Adhoc<span style={{ color: '#FF5F09' }}>X</span> Driver App on Google Play
            </div>
            <div className="drv-calc-dl-sub">
              Upload documents, track corporate assignments, and manage direct bank settlements.
            </div>
          </div>

          <a
            href="https://play.google.com/store/apps/details?id=com.adhocx.app"
            target="_blank"
            rel="noopener noreferrer"
            className="drv-calc-dl-btn"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M3.609 1.814L13.792 12 3.61 22.186a1.94 1.94 0 0 1-.22-.919V2.733c0-.334.08-.65.22-.92zm11.3 11.303l2.25 2.25-11.83 6.83 9.58-9.08zm0-2.234l-9.58-9.08 11.83 6.83-2.25 2.25zm1.414 1.117l2.828-1.633a1.94 1.94 0 0 1 0 3.266l-2.828-1.633z" />
            </svg>
            Download on Google Play &rarr;
          </a>
        </div>

        <div className="drv-calc-dl-note">
          * Commercial yellow-plate taxi drivers only. Valid DL badge and RTO fitness required. Terms and conditions apply.
        </div>
      </div>
    </div>
  );
}
