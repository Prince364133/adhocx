'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { FleetAuthUserDto } from '@adhocx/contracts';
import {
  Building2,
  Check,
  Copy,
  KeyRound,
  Mail,
  MapPin,
  Pencil,
  Phone,
  ShieldCheck,
  UserCircle,
} from 'lucide-react';
import { fleetApi } from '../../lib/api/client';
import { getStoredFleetUser } from '../../lib/auth/session';
import { DashboardSkeleton } from '../../components/common/Skeletons';
import { ConfirmDialog, ErrorState, SideDrawer, StatusBadge } from '../../components/common/StatePrimitives';

export default function FleetAccountPage() {
  const [user, setUser] = useState<FleetAuthUserDto | null>(() => getStoredFleetUser());
  const [codeInfo, setCodeInfo] = useState<{ code: string; codeStatus: string; status: string } | null>(null);
  const [codeActionConfirm, setCodeActionConfirm] = useState<'REGENERATE' | 'DISABLE' | 'ENABLE' | null>(null);
  const [codeActionBusy, setCodeActionBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Request Profile Update SideDrawer state
  const [editDrawerOpen, setEditDrawerOpen] = useState(false);
  const [draftFullName, setDraftFullName] = useState('');
  const [draftEmail, setDraftEmail] = useState('');
  const [draftPhone, setDraftPhone] = useState('');
  const [draftFleetName, setDraftFleetName] = useState('');
  const [draftAddress, setDraftAddress] = useState('');
  const [draftNotes, setDraftNotes] = useState('');
  const [submittingUpdate, setSubmittingUpdate] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2400);
  };

  const loadAccount = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [me, codeRes] = await Promise.all([
        fleetApi.getMe(),
        fleetApi.getFleetCode().catch(() => null),
      ]);
      setUser(me);
      if (codeRes) {
        setCodeInfo({
          code: codeRes.code,
          codeStatus: codeRes.codeStatus,
          status: (me as { fleetStatus?: string }).fleetStatus || 'ACTIVE',
        });
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load account details.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAccount();
  }, [loadAccount]);

  const handleConfirmCodeAction = async () => {
    if (!codeActionConfirm) return;
    setCodeActionBusy(true);
    try {
      if (codeActionConfirm === 'REGENERATE') {
        const updated = await fleetApi.regenerateFleetCode();
        setCodeInfo((prev) => ({
          code: updated.code,
          codeStatus: updated.codeStatus,
          status: prev?.status || 'ACTIVE',
        }));
        setUser((prev) => (prev ? { ...prev, fleetCode: updated.code } : prev));
        showToast('Fleet Code regenerated');
      } else {
        const nextStatus = codeActionConfirm === 'DISABLE' ? 'DISABLED' : 'ACTIVE';
        const updated = await fleetApi.updateFleetCodeStatus({ status: nextStatus as any });
        setCodeInfo((prev) => ({
          code: updated.code,
          codeStatus: updated.codeStatus,
          status: prev?.status || 'ACTIVE',
        }));
        showToast(`Fleet Code ${nextStatus === 'ACTIVE' ? 'enabled' : 'disabled'}`);
      }
      setCodeActionConfirm(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to update Fleet Code.');
      setCodeActionConfirm(null);
    } finally {
      setCodeActionBusy(false);
    }
  };

  const handleCopyCode = async () => {
    const codeToCopy = codeInfo?.code || user?.fleetCode;
    if (!codeToCopy) return;
    try {
      await navigator.clipboard.writeText(codeToCopy);
    } catch {
      // Clipboard fallback ignored
    }
    showToast('Fleet Code copied');
  };

  const openEditDrawer = () => {
    setDraftFullName(user?.fullName || '');
    setDraftEmail(user?.email || '');
    setDraftPhone(user?.phone || '');
    setDraftFleetName(user?.fleetName || '');
    setDraftAddress('');
    setDraftNotes('');
    setUpdateError(null);
    setEditDrawerOpen(true);
  };

  const handleSubmitProfileUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setUpdateError(null);
    if (!draftFullName.trim() || !draftPhone.trim() || !draftFleetName.trim()) {
      setUpdateError('Owner Name, Phone Number, and Fleet Name are required.');
      return;
    }
    setSubmittingUpdate(true);
    try {
      const summaryLines = [
        `Requested Fleet Profile Changes:`,
        `- Fleet Owner Name: ${draftFullName.trim()}`,
        `- Email Address: ${draftEmail.trim() || 'Unchanged'}`,
        `- Phone Number: ${draftPhone.trim()}`,
        `- Fleet Name: ${draftFleetName.trim()}`,
        `- Business Address: ${draftAddress.trim() || 'Unchanged'}`,
        ...(draftNotes.trim() ? [`- Additional Notes: ${draftNotes.trim()}`] : []),
      ].join('\n');

      await fleetApi.createSupportTicket({
        category: 'GENERAL',
        subject: `Profile Update Request — ${user?.fleetCode || draftFleetName.trim()}`,
        description: summaryLines,
      });
      setEditDrawerOpen(false);
      showToast('Profile update request submitted');
    } catch (err: unknown) {
      setUpdateError(err instanceof Error ? err.message : 'Unable to submit profile update request.');
    } finally {
      setSubmittingUpdate(false);
    }
  };

  if (loading) {
    return <DashboardSkeleton />;
  }

  if (error && !user) {
    return <ErrorState message={error} onRetry={() => void loadAccount()} />;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem', maxWidth: '920px' }}>
      {error && <ErrorState message={error} onRetry={() => void loadAccount()} />}

      {/* Profile Header Card */}
      <section
        className="fleet-card"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.85rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '12px',
              background: 'var(--brand-primary-subtle)',
              color: 'var(--brand-primary)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <UserCircle size={26} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                {user?.fullName || 'Fleet Administrator'}
              </h2>
              <StatusBadge status={codeInfo?.status || (user as { fleetStatus?: string } | null)?.fleetStatus || 'ACTIVE'} />
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
              {user?.role ? user.role.replace(/_/g, ' ') : 'FLEET OWNER'} · {user?.fleetName || 'Fleet Account'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={openEditDrawer}
          className="fleet-btn fleet-btn-sm fleet-btn-primary"
        >
          <Pencil size={13} />
          <span>Request Profile Update</span>
        </button>
      </section>

      {/* Account & Fleet Details Grid */}
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '0.85rem' }}>
        <div className="fleet-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <h3 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 700 }}>Owner & Contact Details</h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', fontSize: '0.83rem' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem' }}>
              <UserCircle size={16} color="var(--brand-primary)" style={{ marginTop: '2px', flexShrink: 0 }} />
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>Fleet Owner Name</div>
                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{user?.fullName || '—'}</div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem' }}>
              <Mail size={16} color="var(--brand-primary)" style={{ marginTop: '2px', flexShrink: 0 }} />
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>Email Address</div>
                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{user?.email || 'Not provided'}</div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem' }}>
              <Phone size={16} color="var(--brand-primary)" style={{ marginTop: '2px', flexShrink: 0 }} />
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>Phone Number</div>
                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{user?.phone || '—'}</div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem' }}>
              <MapPin size={16} color="var(--brand-primary)" style={{ marginTop: '2px', flexShrink: 0 }} />
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>Business Address</div>
                <div style={{ color: 'var(--text-secondary)' }}>
                  {(user as { fleetAddress?: string } | null)?.fleetAddress || 'Managed by AdhocX Admin'}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="fleet-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <h3 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 700 }}>Fleet Organization & Access</h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', fontSize: '0.83rem' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem' }}>
              <Building2 size={16} color="var(--brand-primary)" style={{ marginTop: '2px', flexShrink: 0 }} />
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>Fleet Name</div>
                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{user?.fleetName || '—'}</div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem' }}>
              <KeyRound size={16} color="var(--brand-primary)" style={{ marginTop: '2px', flexShrink: 0 }} />
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>Fleet Code</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginTop: '0.1rem', flexWrap: 'wrap' }}>
                  <strong style={{ color: 'var(--brand-primary)', letterSpacing: '0.03em' }}>
                    {codeInfo?.code || user?.fleetCode || '—'}
                  </strong>
                  <StatusBadge status={codeInfo?.codeStatus || 'ACTIVE'} />
                  {(codeInfo?.code || user?.fleetCode) && (
                    <button
                      type="button"
                      onClick={() => void handleCopyCode()}
                      aria-label="Copy Fleet Code"
                      className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                      style={{ height: '24px', padding: '0 0.45rem', fontSize: '0.72rem' }}
                    >
                      <Copy size={12} />
                      <span>Copy</span>
                    </button>
                  )}
                  {user?.role === 'FLEET_OWNER' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setCodeActionConfirm('REGENERATE')}
                        className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                        style={{ height: '24px', padding: '0 0.45rem', fontSize: '0.72rem' }}
                      >
                        Regenerate
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setCodeActionConfirm(
                            (codeInfo?.codeStatus || 'ACTIVE') === 'ACTIVE' ? 'DISABLE' : 'ENABLE',
                          )
                        }
                        className="fleet-btn fleet-btn-sm fleet-btn-secondary"
                        style={{ height: '24px', padding: '0 0.45rem', fontSize: '0.72rem' }}
                      >
                        {(codeInfo?.codeStatus || 'ACTIVE') === 'ACTIVE' ? 'Disable' : 'Enable'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem' }}>
              <ShieldCheck size={16} color="var(--brand-primary)" style={{ marginTop: '2px', flexShrink: 0 }} />
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>Role & Permissions</div>
                <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.25rem' }}>
                  {user?.role ? user.role.replace(/_/g, ' ') : '—'}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                  {(user?.permissions || []).length === 0 ? (
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Standard role access</span>
                  ) : (
                    user?.permissions.map((perm) => (
                      <span
                        key={perm}
                        style={{
                          padding: '0.12rem 0.45rem',
                          borderRadius: '6px',
                          background: 'var(--bg-surface-muted)',
                          fontSize: '0.7rem',
                          fontWeight: 600,
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {perm.replace(/_/g, ' ')}
                      </span>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Request Profile Update Side Drawer */}
      <SideDrawer
        isOpen={editDrawerOpen}
        title="Edit / Request Profile Update"
        subtitle="Modify your fleet account details and submit for verification"
        width="460px"
        onClose={() => setEditDrawerOpen(false)}
      >
        <form onSubmit={handleSubmitProfileUpdate} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {updateError && <ErrorState message={updateError} />}

          <div>
            <label className="fleet-label" htmlFor="acc-full-name">Fleet Owner Name *</label>
            <input
              id="acc-full-name"
              required
              value={draftFullName}
              onChange={(e) => setDraftFullName(e.target.value)}
              className="fleet-input"
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
            <div>
              <label className="fleet-label" htmlFor="acc-email">Email Address</label>
              <input
                id="acc-email"
                type="email"
                value={draftEmail}
                onChange={(e) => setDraftEmail(e.target.value)}
                className="fleet-input"
              />
            </div>
            <div>
              <label className="fleet-label" htmlFor="acc-phone">Phone Number *</label>
              <input
                id="acc-phone"
                required
                value={draftPhone}
                onChange={(e) => setDraftPhone(e.target.value)}
                className="fleet-input"
              />
            </div>
          </div>

          <div>
            <label className="fleet-label" htmlFor="acc-fleet-name">Fleet Name *</label>
            <input
              id="acc-fleet-name"
              required
              value={draftFleetName}
              onChange={(e) => setDraftFleetName(e.target.value)}
              className="fleet-input"
            />
          </div>

          <div>
            <label className="fleet-label" htmlFor="acc-address">Business Address</label>
            <textarea
              id="acc-address"
              rows={2}
              value={draftAddress}
              onChange={(e) => setDraftAddress(e.target.value)}
              placeholder="Enter updated registered business address..."
              className="fleet-textarea"
            />
          </div>

          <div>
            <label className="fleet-label" htmlFor="acc-notes">Additional Notes</label>
            <textarea
              id="acc-notes"
              rows={2}
              value={draftNotes}
              onChange={(e) => setDraftNotes(e.target.value)}
              placeholder="Reason for update or supporting details..."
              className="fleet-textarea"
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', borderTop: '1px solid var(--border-subtle)', paddingTop: '0.8rem' }}>
            <button
              type="button"
              onClick={() => setEditDrawerOpen(false)}
              className="fleet-btn fleet-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingUpdate}
              className="fleet-btn fleet-btn-primary"
            >
              {submittingUpdate ? 'Submitting...' : 'Submit Update Request'}
            </button>
          </div>
        </form>
      </SideDrawer>

      <ConfirmDialog
        isOpen={Boolean(codeActionConfirm)}
        title={
          codeActionConfirm === 'REGENERATE'
            ? 'Regenerate Fleet Code?'
            : codeActionConfirm === 'DISABLE'
              ? 'Disable Fleet Code?'
              : 'Enable Fleet Code?'
        }
        description={
          codeActionConfirm === 'REGENERATE'
            ? 'A new Fleet Code will be issued immediately. The old code will stop working for new drivers, while existing fleet drivers remain associated with your fleet.'
            : codeActionConfirm === 'DISABLE'
              ? 'Disabling the Fleet Code prevents new drivers from joining with this code. Existing drivers already in your fleet remain connected and unaffected.'
              : 'Enabling the Fleet Code allows new drivers to join your fleet using this code.'
        }
        confirmLabel={
          codeActionConfirm === 'REGENERATE'
            ? 'Regenerate Code'
            : codeActionConfirm === 'DISABLE'
              ? 'Disable Code'
              : 'Enable Code'
        }
        danger={codeActionConfirm !== 'ENABLE'}
        isLoading={codeActionBusy}
        onClose={() => setCodeActionConfirm(null)}
        onConfirm={() => void handleConfirmCodeAction()}
      />

      {toastMessage && (
        <div role="status" aria-live="polite" className="fleet-toast">
          <Check size={14} color="var(--color-success)" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
