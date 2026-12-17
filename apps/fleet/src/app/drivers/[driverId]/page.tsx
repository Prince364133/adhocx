'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import type {
  FleetDriverDetailDto,
  FleetDriverDocumentDto,
  FleetDriverRejectionSeriesPointDto,
} from '@adhocx/contracts';
import {
  ArrowLeft,
  BarChart3,
  CalendarClock,
  Car,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  ListChecks,
  Route,
  ShieldCheck,
  Star,
  XCircle,
} from 'lucide-react';
import { fleetApi } from '../../../lib/api/client';
import { getStoredFleetUser } from '../../../lib/auth/session';
import { TablePageSkeleton } from '../../../components/common/Skeletons';
import { ConfirmDialog, EmptyState, ErrorState, StatusBadge } from '../../../components/common/StatePrimitives';

type SideSection = 'overview' | 'trips' | 'offers' | 'vehicle' | 'documents';

function formatINR(value?: number): string {
  return `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export default function FleetDriverDetailPage() {
  const params = useParams();
  const router = useRouter();
  const driverId = String(params?.driverId || '');
  const user = getStoredFleetUser();
  const isOwner = user?.role === 'FLEET_OWNER';

  const [section, setSection] = useState<SideSection>('overview');
  const [granularity, setGranularity] = useState<'DAILY' | 'MONTHLY'>('DAILY');

  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [source, setSource] = useState<'ALL' | 'ON_DEMAND' | 'CORPORATE_ETS'>('ALL');
  const [status, setStatus] = useState('ALL');

  const [detail, setDetail] = useState<FleetDriverDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const [previewDoc, setPreviewDoc] = useState<FleetDriverDocumentDto | null>(null);

  const [showReassign, setShowReassign] = useState(false);
  const [plateInput, setPlateInput] = useState('');
  const [vehicleTypeInput, setVehicleTypeInput] = useState('');
  const [vehicleModelInput, setVehicleModelInput] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!driverId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fleetApi.getDriverDetail(driverId, {
        from: from || undefined,
        to: to || undefined,
        granularity,
        source,
        status,
      });
      setDetail(res);
      setPlateInput(res.vehiclePlate || '');
      setVehicleTypeInput(res.vehicleType || '');
      setVehicleModelInput(res.vehicleModel || '');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load driver details.');
    } finally {
      setLoading(false);
    }
  }, [driverId, from, to, granularity, source, status]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const applyPreset = (days: number | 'MONTH' | 'ALL') => {
    const now = new Date();
    if (days === 'ALL') {
      setFrom('');
      setTo('');
      return;
    }
    if (days === 'MONTH') {
      const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      setFrom(start.toISOString().slice(0, 10));
      setTo(now.toISOString().slice(0, 10));
      return;
    }
    const start = new Date(now.getTime() - days * 86400_000);
    setFrom(start.toISOString().slice(0, 10));
    setTo(now.toISOString().slice(0, 10));
  };

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      await fleetApi.downloadDriverExcel(driverId, {
        from: from || undefined,
        to: to || undefined,
        source,
        status,
      });
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Failed to export Excel.');
    } finally {
      setExporting(false);
    }
  };

  const handleReassignVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSubmitting(true);
    setActionError(null);
    try {
      await fleetApi.reassignVehicle(detail.id, {
        vehiclePlate: plateInput.trim().toUpperCase(),
        vehicleType: vehicleTypeInput.trim() || undefined,
        vehicleModel: vehicleModelInput.trim() || undefined,
      });
      setShowReassign(false);
      await loadDetail();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Failed to reassign vehicle.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveDriver = async () => {
    if (!detail) return;
    setSubmitting(true);
    setActionError(null);
    try {
      await fleetApi.removeDriver(detail.id, 'Removed from Fleet Portal Driver Detail');
      router.push('/drivers');
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Failed to remove driver.');
      setConfirmRemove(false);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !detail) return <TablePageSkeleton />;
  if (error && !detail) return <ErrorState message={error} onRetry={loadDetail} />;
  if (!detail) return <EmptyState title="Driver Not Found" description="This driver does not belong to your fleet." />;

  const series: FleetDriverRejectionSeriesPointDto[] =
    granularity === 'DAILY'
      ? detail.dailyRejectionSeries || []
      : detail.monthlyRejectionSeries || [];

  const maxSeriesOffered = Math.max(1, ...series.map((s) => s.offered));
  const offerStats = detail.offerStats || {
    totalOffered: 0,
    accepted: 0,
    rejected: 0,
    expired: 0,
    pending: 0,
    rejectionRatePct: 0,
    acceptanceRatePct: 0,
  };

  const sideMenuItems: Array<{ key: SideSection; label: string; icon: React.ReactNode; badge?: string | number }> = [
    { key: 'overview', label: 'Overview & Rejection Rate', icon: <BarChart3 size={15} /> },
    { key: 'trips', label: 'Trips & Earnings', icon: <Route size={15} />, badge: detail.trips?.length ?? 0 },
    { key: 'offers', label: 'Offer Accept / Reject Log', icon: <ListChecks size={15} />, badge: detail.offers?.length ?? 0 },
    { key: 'vehicle', label: 'Vehicle & Assignment', icon: <Car size={15} /> },
    { key: 'documents', label: 'Uploaded Documents', icon: <FileText size={15} />, badge: detail.documents?.length ?? 0 },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      {/* Top Breadcrumb & Driver Header */}
      <div className="fleet-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.85rem' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
          <Link
            href="/drivers"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.78rem', fontWeight: 600, color: 'var(--brand-primary)', textDecoration: 'none' }}
          >
            <ArrowLeft size={14} />
            <span>Back to Drivers</span>
          </Link>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <h1 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              {detail.fullName}
            </h1>
            <StatusBadge status={detail.availabilityStatus || 'OFFLINE'} />
            <StatusBadge status={detail.verificationStatus || 'VERIFIED'} />
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.9rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            <span>{detail.phone || 'No phone'}</span>
            {detail.email && <span>{detail.email}</span>}
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
              <Star size={13} color="#eab308" fill="#eab308" />
              <strong>{(detail.averageRating ?? 5).toFixed(1)}</strong> ({detail.ratingCount ?? 0} reviews)
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
              <ShieldCheck size={13} color="#10b981" />
              Trust: <strong>{(detail.trustScore ?? 100).toFixed(1)}%</strong>
            </span>
            {detail.fleetAssignedAt && (
              <span>Joined Fleet: {new Date(detail.fleetAssignedAt).toLocaleDateString('en-IN')}</span>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {detail.verificationStatus === 'VERIFIED' && (
            <Link
              href={`/shifts?driverId=${detail.id}`}
              className="fleet-btn fleet-btn-secondary"
              style={{ textDecoration: 'none' }}
            >
              <CalendarClock size={15} />
              <span>Schedule Shift</span>
            </Link>
          )}
          <button
            type="button"
            onClick={() => void handleExportExcel()}
            disabled={exporting}
            className="fleet-btn fleet-btn-primary"
          >
            <Download size={15} />
            <span>{exporting ? 'Exporting .xlsx...' : 'Export Excel (.xlsx)'}</span>
          </button>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="fleet-card-tight" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.65rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
          <button type="button" onClick={() => applyPreset(0)} className="fleet-btn fleet-btn-sm fleet-btn-secondary">Today</button>
          <button type="button" onClick={() => applyPreset(7)} className="fleet-btn fleet-btn-sm fleet-btn-secondary">Last 7D</button>
          <button type="button" onClick={() => applyPreset('MONTH')} className="fleet-btn fleet-btn-sm fleet-btn-secondary">This Month</button>
          <button type="button" onClick={() => applyPreset('ALL')} className="fleet-btn fleet-btn-sm fleet-btn-secondary">All Time</button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="fleet-input" style={{ width: 'auto', fontSize: '0.78rem' }} />
          <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>to</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="fleet-input" style={{ width: 'auto', fontSize: '0.78rem' }} />
          <select value={source} onChange={(e) => setSource(e.target.value as 'ALL' | 'ON_DEMAND' | 'CORPORATE_ETS')} className="fleet-select" style={{ width: 'auto', fontSize: '0.78rem' }}>
            <option value="ALL">All Sources</option>
            <option value="ON_DEMAND">On-Demand</option>
            <option value="CORPORATE_ETS">Corporate ETS</option>
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="fleet-select" style={{ width: 'auto', fontSize: '0.78rem' }}>
            <option value="ALL">All Trip Statuses</option>
            <option value="COMPLETED">Completed</option>
            <option value="CANCELLED">Cancelled</option>
            <option value="IN_PROGRESS">In Progress</option>
          </select>
        </div>
      </div>

      {actionError && <ErrorState message={actionError} />}

      {/* Side Menu + Main Content */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 250px) minmax(0, 1fr)', gap: '0.9rem', alignItems: 'start' }}>
        <aside className="fleet-card" style={{ padding: '0.5rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          {sideMenuItems.map((item) => {
            const active = section === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setSection(item.key)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.5rem',
                  padding: '0.6rem 0.75rem',
                  borderRadius: '8px',
                  border: 'none',
                  cursor: 'pointer',
                  textAlign: 'left',
                  fontSize: '0.82rem',
                  fontWeight: active ? 700 : 500,
                  background: active ? 'var(--brand-primary-subtle)' : 'transparent',
                  color: active ? 'var(--brand-primary)' : 'var(--text-secondary)',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '0.1rem 0.45rem', borderRadius: '9999px', background: 'var(--bg-surface)', color: 'var(--text-muted)' }}>
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </aside>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', minWidth: 0 }}>
          {section === 'overview' && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.7rem' }}>
                <div className="fleet-card-tight">
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>Offers Received</div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: '0.2rem' }}>{offerStats.totalOffered}</div>
                </div>
                <div className="fleet-card-tight">
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>Accepted</div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: '0.2rem', color: '#10b981' }}>{offerStats.accepted}</div>
                </div>
                <div className="fleet-card-tight">
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>Rejected</div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: '0.2rem', color: '#ef4444' }}>{offerStats.rejected}</div>
                </div>
                <div className="fleet-card-tight">
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>Rejection Rate</div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: '0.2rem', color: '#ef4444' }}>{offerStats.rejectionRatePct.toFixed(1)}%</div>
                </div>
                <div className="fleet-card-tight">
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>Acceptance Rate</div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: '0.2rem', color: '#3b82f6' }}>{offerStats.acceptanceRatePct.toFixed(1)}%</div>
                </div>
                <div className="fleet-card-tight">
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>Earnings in Period</div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: '0.2rem', color: 'var(--brand-primary)' }}>{formatINR(detail.earningsInPeriod)}</div>
                </div>
              </div>

              <div className="fleet-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700 }}>
                      {granularity === 'DAILY' ? 'Daily' : 'Monthly'} Rejection Rate & Offer Breakdown
                    </h3>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                      Blue: Offers Received · Red: Rejected · Percentage shown per {granularity === 'DAILY' ? 'day' : 'month'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.35rem' }}>
                    <button
                      type="button"
                      onClick={() => setGranularity('DAILY')}
                      className={`fleet-btn fleet-btn-sm ${granularity === 'DAILY' ? 'fleet-btn-primary' : 'fleet-btn-secondary'}`}
                    >
                      Per Day
                    </button>
                    <button
                      type="button"
                      onClick={() => setGranularity('MONTHLY')}
                      className={`fleet-btn fleet-btn-sm ${granularity === 'MONTHLY' ? 'fleet-btn-primary' : 'fleet-btn-secondary'}`}
                    >
                      Monthly
                    </button>
                  </div>
                </div>

                {series.length === 0 ? (
                  <EmptyState title="No Offer Activity" description="No offers were sent to this driver in the selected filter range." />
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                    <svg viewBox="0 0 640 190" style={{ width: '100%', height: '190px', display: 'block' }} role="img" aria-label="Rejection rate chart">
                      {series.slice(-14).map((pt, idx, arr) => {
                        const slotW = 600 / Math.max(1, arr.length);
                        const x = 20 + idx * slotW + slotW * 0.15;
                        const barW = Math.max(10, slotW * 0.32);
                        const offH = Math.round((pt.offered / maxSeriesOffered) * 120);
                        const rejH = Math.round((pt.rejected / maxSeriesOffered) * 120);
                        return (
                          <g key={pt.periodKey}>
                            <rect x={x} y={145 - offH} width={barW} height={offH} rx={3} fill="#3b82f6" opacity={0.8} />
                            <rect x={x + barW + 2} y={145 - rejH} width={barW} height={rejH} rx={3} fill="#ef4444" opacity={0.9} />
                            <text x={x + barW} y={139 - Math.max(offH, rejH)} textAnchor="middle" fontSize="9" fill="#ef4444" fontWeight="700">
                              {pt.rejectionRatePct}%
                            </text>
                            <text x={x + barW} y={166} textAnchor="middle" fontSize="9" fill="currentColor" opacity={0.65}>
                              {pt.label}
                            </text>
                          </g>
                        );
                      })}
                    </svg>

                    <div className="fleet-table-wrap">
                      <table className="fleet-table">
                        <thead>
                          <tr>
                            <th>{granularity === 'DAILY' ? 'Date' : 'Month'}</th>
                            <th>Offered</th>
                            <th>Accepted</th>
                            <th>Rejected</th>
                            <th>Expired</th>
                            <th>Rejection %</th>
                            <th>Acceptance %</th>
                            <th style={{ textAlign: 'right' }}>Earnings</th>
                          </tr>
                        </thead>
                        <tbody>
                          {series.slice().reverse().map((pt) => (
                            <tr key={pt.periodKey}>
                              <td style={{ fontWeight: 600 }}>{pt.periodKey}</td>
                              <td>{pt.offered}</td>
                              <td style={{ color: '#10b981', fontWeight: 600 }}>{pt.accepted}</td>
                              <td style={{ color: '#ef4444', fontWeight: 600 }}>{pt.rejected}</td>
                              <td>{pt.expired}</td>
                              <td style={{ color: '#ef4444', fontWeight: 700 }}>{pt.rejectionRatePct.toFixed(1)}%</td>
                              <td style={{ color: '#3b82f6', fontWeight: 600 }}>{pt.acceptanceRatePct.toFixed(1)}%</td>
                              <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatINR(pt.earnings)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {section === 'trips' && (
            <div className="fleet-card">
              <h3 style={{ margin: '0 0 0.75rem', fontSize: '0.95rem', fontWeight: 700 }}>
                Trips & Money Earned ({detail.trips?.length ?? 0})
              </h3>
              {(detail.trips || []).length === 0 ? (
                <EmptyState title="No Trips Found" description="No trips match the selected filters." />
              ) : (
                <div className="fleet-table-wrap">
                  <table className="fleet-table">
                    <thead>
                      <tr>
                        <th>Trip</th>
                        <th>Source</th>
                        <th>Route</th>
                        <th>Distance</th>
                        <th>Status</th>
                        <th style={{ textAlign: 'right' }}>Money Earned</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.trips.map((trp) => (
                        <tr
                          key={trp.id}
                          onClick={() => router.push(`/trips/${trp.id}?source=${trp.source || 'ON_DEMAND'}`)}
                          style={{ cursor: 'pointer' }}
                        >
                          <td style={{ fontWeight: 700, color: 'var(--brand-primary)' }}>{trp.id.slice(0, 8)}...</td>
                          <td>
                            <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '0.15rem 0.45rem', borderRadius: '4px', background: trp.source === 'CORPORATE_ETS' ? 'rgba(59,130,246,0.12)' : 'rgba(16,185,129,0.12)', color: trp.source === 'CORPORATE_ETS' ? '#3b82f6' : '#10b981' }}>
                              {trp.source === 'CORPORATE_ETS' ? 'Corporate ETS' : 'On-Demand'}
                            </span>
                          </td>
                          <td>
                            <div style={{ fontSize: '0.8rem', fontWeight: 500 }}>{trp.pickupAddress} → {trp.dropAddress}</div>
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                              {trp.completedAt ? new Date(trp.completedAt).toLocaleString('en-IN') : trp.startedAt ? new Date(trp.startedAt).toLocaleString('en-IN') : '—'}
                            </div>
                          </td>
                          <td>{trp.distanceKm != null ? `${trp.distanceKm} km` : '—'}</td>
                          <td><StatusBadge status={trp.status} /></td>
                          <td style={{ textAlign: 'right', fontWeight: 700 }}>{trp.earnings != null ? formatINR(trp.earnings) : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {section === 'offers' && (
            <div className="fleet-card">
              <h3 style={{ margin: '0 0 0.75rem', fontSize: '0.95rem', fontWeight: 700 }}>
                Offer Accept / Reject Log ({detail.offers?.length ?? 0})
              </h3>
              {(detail.offers || []).length === 0 ? (
                <EmptyState title="No Offer History" description="No dispatch offers recorded for this driver in this period." />
              ) : (
                <div className="fleet-table-wrap">
                  <table className="fleet-table">
                    <thead>
                      <tr>
                        <th>Sent At</th>
                        <th>Source</th>
                        <th>Route</th>
                        <th>Outcome</th>
                        <th>Reason</th>
                        <th>Trip</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(detail.offers || []).map((o) => (
                        <tr key={o.id}>
                          <td style={{ fontSize: '0.76rem' }}>{new Date(o.createdAt).toLocaleString('en-IN')}</td>
                          <td>{o.source === 'CORPORATE_ETS' ? 'Corporate ETS' : 'On-Demand'}</td>
                          <td style={{ fontSize: '0.78rem' }}>{o.pickupAddress || '—'} → {o.dropAddress || '—'}</td>
                          <td>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.74rem', fontWeight: 700, color: o.status === 'ACCEPTED' ? '#10b981' : (o.status === 'DECLINED' || o.status === 'REJECTED') ? '#ef4444' : '#f59e0b' }}>
                              {o.status === 'ACCEPTED' ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                              {o.status}
                            </span>
                          </td>
                          <td style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>{o.reason || '—'}</td>
                          <td>
                            {o.tripId ? (
                              <Link href={`/trips/${o.tripId}?source=${o.source}`} style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--brand-primary)' }}>
                                View Trip
                              </Link>
                            ) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {section === 'vehicle' && (
            <div className="fleet-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700 }}>Vehicle & Fleet Assignment</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', fontSize: '0.83rem' }}>
                <div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Registration Plate</div>
                  <div style={{ fontWeight: 700 }}>{detail.vehicleDetails?.registrationNumber || detail.vehiclePlate || 'Unassigned'}</div>
                </div>
                <div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Vehicle Type</div>
                  <div style={{ fontWeight: 600 }}>{detail.vehicleDetails?.vehicleType || detail.vehicleType || '—'}</div>
                </div>
                <div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Make / Model</div>
                  <div style={{ fontWeight: 600 }}>{[detail.vehicleDetails?.make, detail.vehicleDetails?.model || detail.vehicleModel].filter(Boolean).join(' ') || '—'}</div>
                </div>
                <div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>RC Number</div>
                  <div style={{ fontWeight: 600 }}>{detail.vehicleDetails?.rcNumber || '—'}</div>
                </div>
                <div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Insurance Expiry</div>
                  <div style={{ fontWeight: 600 }}>
                    {detail.vehicleDetails?.insuranceExpiry ? new Date(detail.vehicleDetails.insuranceExpiry).toLocaleDateString('en-IN') : '—'}
                  </div>
                </div>
              </div>

              {isOwner && (
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', paddingTop: '0.5rem', borderTop: '1px solid var(--border-subtle)' }}>
                  <button type="button" onClick={() => setShowReassign((v) => !v)} className="fleet-btn fleet-btn-sm fleet-btn-secondary">
                    {showReassign ? 'Cancel Reassign' : 'Reassign Vehicle'}
                  </button>
                  <button type="button" onClick={() => setConfirmRemove(true)} className="fleet-btn fleet-btn-sm fleet-btn-danger">
                    Remove Driver from Fleet
                  </button>
                </div>
              )}

              {showReassign && isOwner && (
                <form onSubmit={handleReassignVehicle} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.65rem' }}>
                  <input required value={plateInput} onChange={(e) => setPlateInput(e.target.value)} placeholder="Plate *" className="fleet-input" />
                  <input value={vehicleTypeInput} onChange={(e) => setVehicleTypeInput(e.target.value)} placeholder="Type (e.g. SEDAN)" className="fleet-input" />
                  <input value={vehicleModelInput} onChange={(e) => setVehicleModelInput(e.target.value)} placeholder="Model (e.g. Dzire)" className="fleet-input" />
                  <button type="submit" disabled={submitting} className="fleet-btn fleet-btn-sm fleet-btn-primary">
                    {submitting ? 'Saving...' : 'Save Vehicle'}
                  </button>
                </form>
              )}
            </div>
          )}

          {section === 'documents' && (
            <div className="fleet-card">
              <h3 style={{ margin: '0 0 0.75rem', fontSize: '0.95rem', fontWeight: 700 }}>
                Uploaded KYC & Vehicle Documents ({detail.documents?.length ?? 0})
              </h3>
              {(detail.documents || []).length === 0 ? (
                <EmptyState title="No Documents Uploaded" description="This driver has not uploaded any KYC or vehicle documents yet." />
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '0.75rem' }}>
                  {(detail.documents || []).map((doc) => (
                    <div key={doc.key} className="fleet-card-tight" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '0.1rem 0.4rem', borderRadius: '4px', background: 'var(--brand-primary-subtle)', color: 'var(--brand-primary)' }}>
                          {doc.category}
                        </span>
                        <StatusBadge status={doc.verified ? 'VERIFIED' : 'PENDING'} />
                      </div>
                      <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>{doc.label}</div>
                      <div style={{ display: 'flex', gap: '0.45rem', marginTop: 'auto' }}>
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(doc)}
                          className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                          style={{ flex: 1 }}
                        >
                          Preview
                        </button>
                        <a
                          href={doc.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="fleet-btn fleet-btn-sm fleet-btn-primary"
                          style={{ textDecoration: 'none' }}
                        >
                          <ExternalLink size={13} />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Document Preview Modal */}
      {previewDoc && (
        <div
          onClick={() => setPreviewDoc(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 80,
            background: 'rgba(15, 23, 42, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="fleet-card"
            style={{ maxWidth: '720px', width: '100%', maxHeight: '88vh', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontWeight: 700 }}>{previewDoc.label}</div>
              <button type="button" onClick={() => setPreviewDoc(null)} className="fleet-btn fleet-btn-sm fleet-btn-secondary">
                Close
              </button>
            </div>
            <div style={{ flex: 1, overflow: 'auto', textAlign: 'center', background: 'var(--bg-surface)', borderRadius: '8px', padding: '0.5rem' }}>
              {previewDoc.url.toLowerCase().includes('.pdf') ? (
                <iframe src={previewDoc.url} title={previewDoc.label} style={{ width: '100%', height: '65vh', border: 'none' }} />
              ) : (
                <img src={previewDoc.url} alt={previewDoc.label} style={{ maxWidth: '100%', maxHeight: '65vh', borderRadius: '6px' }} />
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmRemove}
        title="Remove Driver from Fleet?"
        description={`Removing ${detail.fullName} detaches their vehicle (${detail.vehiclePlate || 'unassigned'}) and converts them back to an independent driver.`}
        confirmLabel="Remove Driver"
        danger
        isLoading={submitting}
        onClose={() => setConfirmRemove(false)}
        onConfirm={() => void handleRemoveDriver()}
      />
    </div>
  );
}
