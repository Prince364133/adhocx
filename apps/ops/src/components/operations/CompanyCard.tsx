'use client';

import React, { useState } from 'react';
import { CorporateTenantOption } from '../../lib/api/opsTypes';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Car,
  CheckCircle2,
  MapPin,
  Sparkles,
  Users,
} from 'lucide-react';

export interface CompanyCardProps {
  tenant: CorporateTenantOption;
  isSelected: boolean;
  onSelect: (tenantId: string) => void;
  onQuickNavigate?: (tenantId: string, path: string) => void;
}

function getInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return 'CO';
}

export const CompanyCard: React.FC<CompanyCardProps> = ({
  tenant,
  isSelected,
  onSelect,
  onQuickNavigate,
}) => {
  const [hovered, setHovered] = useState(false);
  const [hoveredAction, setHoveredAction] = useState<string | null>(null);

  const activeCabs = tenant.activeCabsCount ?? 0;
  const inTransitRiders = tenant.inTransitPassengersCount ?? tenant.inTransitCount ?? 0;
  const inTransitRoutes = tenant.inTransitCount ?? 0;
  const hasPassengerCount = tenant.inTransitPassengersCount !== undefined;
  const otpValue = tenant.onTimePunctualityPct;
  const onTimePctDisplay = otpValue != null ? `${otpValue}%` : '—';
  const delayedCount = tenant.delayedCount ?? 0;
  const unassignedCount = tenant.unassignedCount ?? 0;
  const totalExceptions = delayedCount + unassignedCount;
  const hasExceptions = totalExceptions > 0;
  const isActive = tenant.status === 'ACTIVE';

  const officesCount = tenant._count?.offices ?? tenant.offices?.length ?? 0;
  const employeesCount = tenant._count?.employees ?? 0;
  const primaryOffice = tenant.offices?.[0]?.name;

  const otpColor =
    otpValue == null
      ? 'var(--text-muted)'
      : otpValue >= 90
        ? 'var(--color-success, #16A34A)'
        : otpValue >= 75
          ? 'var(--brand-amber-500, #EE9811)'
          : 'var(--color-danger, #DC2626)';

  const exceptionAccent =
    delayedCount > 0
      ? 'var(--color-danger, #DC2626)'
      : 'var(--brand-amber-600, #C17A0B)';

  const handleQuickAction = (e: React.MouseEvent, path: string) => {
    e.stopPropagation();
    if (onQuickNavigate) {
      onQuickNavigate(tenant.id, path);
    } else {
      onSelect(tenant.id);
    }
  };

  const quickActions = [
    { key: 'map', label: 'Map', title: 'Fleet Live Map', path: '/map', icon: <MapPin size={13} /> },
    { key: 'employees', label: 'Staff', title: 'Employees Directory', path: '/employees', icon: <Users size={13} /> },
    { key: 'planner', label: 'AI Plan', title: 'Route Optimizer', path: '/planner', icon: <Sparkles size={13} /> },
  ];

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={isSelected}
      onClick={() => onSelect(tenant.id)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false);
        setHoveredAction(null);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(tenant.id);
        }
      }}
      style={{
        backgroundColor: 'var(--bg-surface)',
        border: `1.5px solid ${
          isSelected
            ? 'var(--brand-blue-500, #5728B2)'
            : hovered
              ? 'var(--border-strong)'
              : 'var(--border-subtle)'
        }`,
        borderRadius: '14px',
        padding: '18px',
        cursor: 'pointer',
        transition: 'transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease',
        transform: hovered ? 'translateY(-2px)' : 'translateY(0)',
        boxShadow: isSelected
          ? 'var(--shadow-glow-blue)'
          : hovered
            ? 'var(--shadow-elevated)'
            : 'var(--shadow-card)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: '16px',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {/* Top Accent Bar (shown on selected or hover) */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: '3px',
          backgroundColor: isSelected
            ? 'var(--brand-blue-500, #5728B2)'
            : hovered
              ? 'rgba(87, 40, 178, 0.45)'
              : 'transparent',
          transition: 'background-color 0.2s ease',
        }}
      />

      {/* Header: Monogram, Company Info & Status Pills */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: 1 }}>
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '10px',
              backgroundColor: isSelected ? 'var(--brand-blue-500, #5728B2)' : 'var(--brand-primary-subtle)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: isSelected ? '#FFFFFF' : 'var(--brand-blue-500, #5728B2)',
              fontSize: '13.5px',
              fontWeight: 700,
              letterSpacing: '-0.02em',
              flexShrink: 0,
              transition: 'background-color 0.18s ease, color 0.18s ease',
            }}
          >
            {tenant.name ? getInitials(tenant.name) : <Building2 size={18} />}
          </div>

          <div style={{ minWidth: 0, flex: 1 }}>
            <h3
              title={tenant.name}
              style={{
                fontSize: '15px',
                fontWeight: 700,
                color: 'var(--text-primary)',
                margin: 0,
                lineHeight: 1.25,
                letterSpacing: '-0.01em',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {tenant.name}
            </h3>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                marginTop: '4px',
                flexWrap: 'wrap',
              }}
            >
              <span className="code-tag" style={{ fontSize: '10.5px', padding: '1px 6px' }}>
                {tenant.code}
              </span>
              {officesCount > 0 && (
                <span
                  title={primaryOffice || undefined}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    fontSize: '11.5px',
                    color: 'var(--text-secondary)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Building2 size={11} style={{ color: 'var(--text-muted)' }} />
                  {officesCount} {officesCount === 1 ? 'Hub' : 'Hubs'}
                </span>
              )}
              {employeesCount > 0 && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    fontSize: '11.5px',
                    color: 'var(--text-secondary)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Users size={11} style={{ color: 'var(--text-muted)' }} />
                  {employeesCount} Staff
                </span>
              )}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '5px', flexShrink: 0 }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              fontSize: '10.5px',
              fontWeight: 700,
              padding: '3px 9px',
              borderRadius: 'var(--radius-pill)',
              backgroundColor: isActive ? 'var(--color-success-bg)' : 'var(--bg-surface-muted)',
              color: isActive ? 'var(--color-success)' : 'var(--text-muted)',
              border: `1px solid ${isActive ? 'var(--color-success-border)' : 'var(--border-subtle)'}`,
              letterSpacing: '0.02em',
            }}
          >
            <span
              style={{
                width: '5px',
                height: '5px',
                borderRadius: '50%',
                backgroundColor: 'currentColor',
              }}
            />
            {tenant.status}
          </span>

          {hasExceptions && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '10.5px',
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: '7px',
                backgroundColor: delayedCount > 0 ? 'var(--color-danger-bg)' : 'var(--color-warning-bg)',
                color: exceptionAccent,
                border: `1px solid ${delayedCount > 0 ? 'var(--color-danger-border)' : 'var(--color-warning-border)'}`,
              }}
            >
              <AlertTriangle size={10} />
              {totalExceptions} Alert{totalExceptions === 1 ? '' : 's'}
            </span>
          )}
        </div>
      </div>

      {/* Unified Divided 2x2 Telemetry Matrix */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          borderRadius: '11px',
          border: '1px solid var(--border-subtle)',
          overflow: 'hidden',
          backgroundColor: 'var(--bg-surface)',
        }}
      >
        {/* Top-Left: Active Cabs */}
        <div
          style={{
            padding: '12px 14px',
            borderRight: '1px solid var(--border-subtle)',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', fontWeight: 500, color: 'var(--text-secondary)' }}>
            <Car size={12} color="var(--text-muted)" />
            <span>Active cabs</span>
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'baseline',
              gap: '5px',
              marginTop: '6px',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <span style={{ fontSize: '20px', fontWeight: 700, lineHeight: 1.1, color: activeCabs > 0 ? 'var(--text-primary)' : 'var(--text-muted)' }}>
              {activeCabs}
            </span>
            <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-secondary)' }}>Cabs</span>
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
            {activeCabs > 0 ? 'Yellow-plate verified' : 'No cabs on road'}
          </div>
        </div>

        {/* Top-Right: In-Transit */}
        <div
          style={{
            padding: '12px 14px',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px', fontSize: '11.5px', fontWeight: 500, color: 'var(--text-secondary)' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <Users size={12} color="var(--text-muted)" />
              <span>{hasPassengerCount ? 'In-transit' : 'Routes live'}</span>
            </span>
            {inTransitRoutes > 0 && (
              <span
                title={`${inTransitRoutes} route(s) currently in transit`}
                style={{
                  width: '6px',
                  height: '6px',
                  borderRadius: '50%',
                  backgroundColor: 'var(--color-success, #16A34A)',
                  boxShadow: '0 0 0 3px rgba(22, 163, 74, 0.16)',
                }}
              />
            )}
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'baseline',
              gap: '5px',
              marginTop: '6px',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <span
              style={{
                fontSize: '20px',
                fontWeight: 700,
                lineHeight: 1.1,
                color: (hasPassengerCount ? inTransitRiders : inTransitRoutes) > 0 ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              {hasPassengerCount ? inTransitRiders : inTransitRoutes}
            </span>
            <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-secondary)' }}>
              {hasPassengerCount ? 'Riders' : 'Routes'}
            </span>
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
            {inTransitRoutes} {inTransitRoutes === 1 ? 'Route' : 'Routes'} active
          </div>
        </div>

        {/* Bottom-Left: On-Time OTP */}
        <div
          style={{
            padding: '12px 14px',
            borderRight: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', fontWeight: 500, color: 'var(--text-secondary)' }}>
            <CheckCircle2 size={12} color={otpValue != null ? otpColor : 'var(--text-muted)'} />
            <span>On-time OTP</span>
          </div>
          <div
            style={{
              fontSize: '20px',
              fontWeight: 700,
              lineHeight: 1.1,
              color: otpColor,
              marginTop: '6px',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {onTimePctDisplay}
          </div>
          {otpValue != null ? (
            <div style={{ marginTop: '6px' }}>
              <div className="progress-bar-container" style={{ height: '3.5px' }}>
                <div
                  className="progress-bar-fill"
                  style={{
                    width: `${Math.min(100, Math.max(0, otpValue))}%`,
                    backgroundColor: otpColor,
                  }}
                />
              </div>
            </div>
          ) : (
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
              No completed trips yet
            </div>
          )}
        </div>

        {/* Bottom-Right: Exceptions (highlighted softly when alerts exist) */}
        <div
          style={{
            padding: '12px 14px',
            backgroundColor: hasExceptions
              ? delayedCount > 0
                ? 'rgba(220, 38, 38, 0.05)'
                : 'rgba(238, 152, 17, 0.08)'
              : 'transparent',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              fontSize: '11.5px',
              fontWeight: 600,
              color: hasExceptions ? exceptionAccent : 'var(--color-success, #16A34A)',
            }}
          >
            <AlertTriangle size={12} color={hasExceptions ? exceptionAccent : 'var(--color-success, #16A34A)'} />
            <span>Exceptions</span>
          </div>

          {hasExceptions ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'baseline',
                gap: '5px',
                marginTop: '6px',
                fontVariantNumeric: 'tabular-nums',
                flexWrap: 'wrap',
              }}
            >
              <span style={{ fontSize: '19px', fontWeight: 700, lineHeight: 1.1, color: delayedCount > 0 ? 'var(--color-danger, #DC2626)' : 'var(--text-primary)' }}>
                {delayedCount}
              </span>
              <span style={{ fontSize: '11.5px', fontWeight: 500, color: 'var(--text-secondary)' }}>Dly</span>
              <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>·</span>
              <span style={{ fontSize: '19px', fontWeight: 700, lineHeight: 1.1, color: 'var(--text-primary)' }}>
                {unassignedCount}
              </span>
              <span style={{ fontSize: '11.5px', fontWeight: 500, color: 'var(--text-secondary)' }}>Unas</span>
            </div>
          ) : (
            <div
              style={{
                display: 'flex',
                alignItems: 'baseline',
                gap: '5px',
                marginTop: '6px',
              }}
            >
              <span style={{ fontSize: '20px', fontWeight: 700, lineHeight: 1.1, color: 'var(--text-primary)' }}>
                0
              </span>
              <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-secondary)' }}>Issues</span>
            </div>
          )}

          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
            {hasExceptions ? 'Needs dispatch review' : 'All shifts healthy'}
          </div>
        </div>
      </div>

      {/* Clean Footer: Ghost Quick Actions + Crisp Workspace CTA */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
          {quickActions.map((action) => {
            const isActionHovered = hoveredAction === action.key;
            return (
              <button
                key={action.key}
                type="button"
                title={action.title}
                onClick={(e) => handleQuickAction(e, action.path)}
                onMouseEnter={() => setHoveredAction(action.key)}
                onMouseLeave={() => setHoveredAction((prev) => (prev === action.key ? null : prev))}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '5px 8px',
                  borderRadius: '7px',
                  border: 'none',
                  backgroundColor: isActionHovered ? 'var(--bg-surface-hover)' : 'transparent',
                  color: isActionHovered ? 'var(--brand-blue-500, #5728B2)' : 'var(--text-secondary)',
                  fontFamily: 'inherit',
                  fontSize: '12px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <span style={{ color: isActionHovered ? 'var(--brand-blue-500, #5728B2)' : 'var(--text-muted)', display: 'flex' }}>
                  {action.icon}
                </span>
                <span>{action.label}</span>
              </button>
            );
          })}
        </div>

        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '12px',
            fontWeight: 600,
            padding: '6px 12px',
            borderRadius: '8px',
            border: `1px solid ${
              isSelected
                ? 'var(--brand-blue-500, #5728B2)'
                : hovered
                  ? 'var(--brand-blue-500, #5728B2)'
                  : 'var(--border-subtle)'
            }`,
            backgroundColor: isSelected
              ? 'var(--brand-blue-500, #5728B2)'
              : hovered
                ? 'var(--brand-primary-subtle)'
                : 'var(--bg-surface)',
            color: isSelected
              ? '#FFFFFF'
              : hovered
                ? 'var(--brand-blue-500, #5728B2)'
                : 'var(--text-primary)',
            transition: 'all 0.15s ease',
            flexShrink: 0,
          }}
        >
          <span>{isSelected ? 'Workspace' : 'Routes'}</span>
          <ArrowRight
            size={13}
            style={{
              transform: hovered ? 'translateX(2px)' : 'translateX(0)',
              transition: 'transform 0.15s ease',
            }}
          />
        </span>
      </div>
    </div>
  );
};
