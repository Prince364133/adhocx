'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Building2,
  Car,
  ChevronRight,
  ShieldCheck,
  TrendingUp,
  Sparkles,
  Settings,
} from 'lucide-react';
import { adminApi } from '../../lib/api/client';
import {
  DistancePricingPlan,
  FinanceEnterpriseSummary,
  VehicleCategory,
} from '../../lib/api/types';
import { Card, PageHeader, FeedbackBanner, StatusBadge, Button } from '../../components/common';
import { VehicleCategoriesDrawer } from './VehicleCategoriesDrawer';

const inr = (value: number | undefined) => `₹${Number(value ?? 0).toLocaleString('en-IN')}`;

export default function PricingOverviewPage() {
  const [plans, setPlans] = useState<DistancePricingPlan[]>([]);
  const [categories, setCategories] = useState<VehicleCategory[]>([]);
  const [quoteFunnel, setQuoteFunnel] = useState<
    FinanceEnterpriseSummary["quoteFunnel"] | null
  >(null);
  const [loading, setLoading] = useState(true);
  const [alert, setAlert] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isCategoriesDrawerOpen, setIsCategoriesDrawerOpen] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [plansData, tierData, entSummary] = await Promise.all([
        adminApi.getDistancePricingPlans(),
        adminApi.getPricingTiers().catch(() => [] as VehicleCategory[]),
        adminApi.getFinanceEnterpriseSummary().catch(() => null),
      ]);
      setPlans(plansData);
      setCategories(tierData);
      if (entSummary) setQuoteFunnel(entSummary.quoteFunnel);
    } catch (err: any) {
      setAlert({ type: 'error', message: err?.message || 'Failed to load pricing configuration.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const activePlan = plans.find((p) => p.status === 'ACTIVE' && p.vehicleCategory !== 'ALL') || plans.find((p) => p.status === 'ACTIVE') || null;
  const cfg = (activePlan as any)?.rateConfigJson || activePlan?.config || null;

  const hasConfig = Boolean(activePlan && cfg);
  const vendorBaseKm = cfg?.vendorBaseKm ?? cfg?.baseKm ?? 10;
  const vendorStepKm = cfg?.vendorStepKm ?? cfg?.stepKm ?? 10;
  const driverBaseKm = cfg?.driverBaseKm ?? cfg?.baseKm ?? 10;
  const driverStepKm = cfg?.driverStepKm ?? cfg?.stepKm ?? 10;
  const baseVendor = cfg?.baseVendorRupees ?? null;
  const stepVendor = cfg?.stepVendorRupees ?? null;
  const baseDriver = cfg?.baseDriverRupees ?? null;
  const stepDriver = cfg?.stepDriverRupees ?? null;
  const escortVendor = cfg?.escortBaseVendorRupees ?? null;

  const baseMargin = baseVendor !== null && baseDriver !== null ? baseVendor - baseDriver : 0;
  const baseMarginPct = baseVendor && baseVendor > 0 ? ((baseMargin / baseVendor) * 100).toFixed(1) : '0';

  return (
    <main className="admin-page flex flex-col gap-8">
      {alert && <FeedbackBanner type={alert.type} message={alert.message} onDismiss={() => setAlert(null)} />}

      <div className="admin-static-cdd46c7d9f">
        <div className="admin-static-83725d2c6e">
          <PageHeader
            title="Pricing Studio"
            subtitle="Authoritative distance pricing and payout matrices. Select a rate card below to customize distance slabs, peak surcharges, and security escort fees."
            actions={
              <Button
                variant="secondary"
                onClick={() => setIsCategoriesDrawerOpen(true)}
                className="admin-static-8e2c3482a5"
              >
                <Settings size={16} />
                <span>Vehicle Categories</span>
              </Button>
            }
          />
        </div>
      </div>

      {loading ? (
        <Card className="admin-static-c75436b9f2">
          <Sparkles size={24} className="admin-static-e194857a60" />
          <div>Loading Pricing Studio from live database...</div>
        </Card>
      ) : (
        <>
          {/* Two Clean Primary Boxes */}
          <div className="admin-static-575e18c56c">
            {/* Box 1: Vendor Rate Card */}
            <Link href="/pricing/matrix?role=vendor" className="admin-static-15cb695507">
              <Card
                variant="interactive"
                className="admin-static-f33cbf378c"
              >
                <div>
                  {/* Top Badge & Icon */}
                  <div className="admin-static-bfd3f3c97a">
                    <div
                      className="admin-static-0ba4b88825"
                    >
                      <Building2 size={26} />
                    </div>
                    <div className="admin-static-62d18a3e1f">
                      <span
                        className="admin-static-09337a153d"
                      >
                        CLIENT BILLING
                      </span>
                      <StatusBadge status={hasConfig ? 'APPROVED' : 'PENDING'} label={hasConfig ? 'LIVE' : 'NOT CONFIGURED'} />
                    </div>
                  </div>

                  <h2 className="admin-static-90e674c463">
                    Vendor Rate Card
                  </h2>
                  <p className="admin-static-27a3d4bffb">
                    What enterprise clients are billed for trips. Customize base starting fare, step kilometer pricing, peak window add-ons, and security escort charges.
                  </p>

                  {/* Highlights Strip */}
                  <div className="admin-static-555fc4d874">
                    <div>
                      <div className="admin-static-1566caf3ea">Starting Base Fare</div>
                      <div className="admin-static-2bc201325f">
                        {baseVendor !== null ? inr(baseVendor) : '—'}
                      </div>
                      <div className="admin-static-576e21a9b3">{hasConfig ? `0 to ${vendorBaseKm} km` : 'Setup required'}</div>
                    </div>
                    <div>
                      <div className="admin-static-1566caf3ea">Step Pricing</div>
                      <div className="admin-static-2bc201325f">
                        {stepVendor !== null ? `+${inr(stepVendor)}` : '—'}
                      </div>
                      <div className="admin-static-576e21a9b3">{hasConfig ? `per +${vendorStepKm} km step` : 'Setup required'}</div>
                    </div>
                  </div>

                  <div className="admin-static-99f581aa32">
                    <ShieldCheck size={15} color="#3B82F6" />
                    <span>Security Escort Add-on: <strong>{escortVendor !== null ? inr(escortVendor) : '—'}</strong> base</span>
                  </div>
                </div>

                <div
                  className="admin-static-7eb5f24469"
                >
                  <span>Configure Vendor Rates</span>
                  <ChevronRight size={18} />
                </div>
              </Card>
            </Link>

            {/* Box 2: Driver Rate Card */}
            <Link href="/pricing/matrix?role=driver" className="admin-static-15cb695507">
              <Card
                variant="interactive"
                className="admin-static-ee29b54762"
              >
                <div>
                  {/* Top Badge & Icon */}
                  <div className="admin-static-bfd3f3c97a">
                    <div
                      className="admin-static-3587c7c47f"
                    >
                      <Car size={26} />
                    </div>
                    <div className="admin-static-62d18a3e1f">
                      <span
                        className="admin-static-ffa2de669f"
                      >
                        DRIVER PAYOUT
                      </span>
                      <StatusBadge status={hasConfig ? 'APPROVED' : 'PENDING'} label={hasConfig ? 'LIVE' : 'NOT CONFIGURED'} />
                    </div>
                  </div>

                  <h2 className="admin-static-90e674c463">
                    Driver Rate Card
                  </h2>
                  <p className="admin-static-27a3d4bffb">
                    Guaranteed trip earnings credited to verified fleet driver partners. Fully synced to driver app with unrounded meter calculation and peak slot bonuses.
                  </p>

                  {/* Highlights Strip */}
                  <div className="admin-static-555fc4d874">
                    <div>
                      <div className="admin-static-1566caf3ea">Starting Base Payout</div>
                      <div className="admin-static-66375ddc8d">
                        {baseDriver !== null ? inr(baseDriver) : '—'}
                      </div>
                      <div className="admin-static-576e21a9b3">{hasConfig ? `0 to ${driverBaseKm} km` : 'Setup required'}</div>
                    </div>
                    <div>
                      <div className="admin-static-1566caf3ea">Step Increment</div>
                      <div className="admin-static-66375ddc8d">
                        {stepDriver !== null ? `+${inr(stepDriver)}` : '—'}
                      </div>
                      <div className="admin-static-576e21a9b3">{hasConfig ? `per +${driverStepKm} km step` : 'Setup required'}</div>
                    </div>
                  </div>

                  <div className="admin-static-99f581aa32">
                    <ShieldCheck size={15} color="#10B981" />
                    <span>Pure distance-based trip earnings (100% credited to driver)</span>
                  </div>
                </div>

                <div
                  className="admin-static-752c3a853d"
                >
                  <span>Configure Driver Payouts</span>
                  <ChevronRight size={18} />
                </div>
              </Card>
            </Link>
          </div>

          {/* Platform Health & Margin Strip */}
          <Card
            className="admin-static-535ab8a7a5"
          >
            <div className="admin-static-08b2dfc6e6">
              <div
                className="admin-static-9f994c9545"
              >
                <TrendingUp size={22} />
              </div>
              <div>
                <div className="admin-static-06a07e73f0">
                  Platform Net Spread (Base Fare)
                </div>
                <div className="admin-static-9d20b54fba">
                  <span>+{inr(baseMargin)}</span>
                  <span className="admin-static-2c9b0d2b0e">
                    ({baseMarginPct}% margin)
                  </span>
                </div>
              </div>
            </div>

            <div className="admin-static-e4a68a65c9">
              <div
                onClick={() => setIsCategoriesDrawerOpen(true)}
                className="admin-static-e773b56614"
                title="Click to view and manage vehicle categories in PostgreSQL"
              >
                <Settings size={15} color="var(--brand-primary)" />
                <span>
                  Active Categories:{' '}
                  <strong className="admin-static-1d93385866">
                    {categories.length || 'All'}
                  </strong>
                </span>
              </div>
              <div className="admin-static-9f33c05232">
                <ShieldCheck size={15} color="#10B981" />
                <span>100% Live Database Synced</span>
              </div>
            </div>
          </Card>

          {/* Phase 6: Quote Conversion & Override Margin Leakage Funnel */}
          {quoteFunnel && (
            <Card className="p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between flex-wrap gap-2 border-b border-subtle pb-2">
                <div>
                  <h3 className="text-title-sm font-semibold text-primary m-0">
                    30-Day Quote Conversion &amp; Margin Leakage Funnel
                  </h3>
                  <p className="text-xs text-muted m-0">
                    Real-time TripQuote to TripPricingSnapshot conversion, peak surcharge frequency &amp; override audits.
                  </p>
                </div>
                <span className="badge badge-info">
                  Conversion Rate: {quoteFunnel.conversionRatePct}%
                </span>
              </div>
              <div
                className={"admin-static-472c57bfa3 grid gap-3 text-xs"}

              >
                <div className="p-3 rounded-sm bg-card-elevated border border-subtle">
                  <div className="text-muted">Quotes Issued</div>
                  <div className="text-base font-bold text-primary">
                    {quoteFunnel.totalQuotes}
                  </div>
                  <div className="text-muted">{quoteFunnel.peakQuotesCount} peak-hour quotes</div>
                </div>
                <div className="p-3 rounded-sm bg-card-elevated border border-subtle">
                  <div className="text-muted">Confirmed Bookings</div>
                  <div className="text-base font-bold text-success">
                    {quoteFunnel.confirmedQuotes}
                  </div>
                  <div className="text-muted">{quoteFunnel.expiredQuotes} expired quotes</div>
                </div>
                <div className="p-3 rounded-sm bg-card-elevated border border-subtle">
                  <div className="text-muted">Confirmed Pricing Spread</div>
                  <div className="text-base font-bold text-brand">
                    {inr(quoteFunnel.confirmedSpreadInr)}
                  </div>
                  <div className="text-muted">Gross spread captured in 30d</div>
                </div>
                <div className="p-3 rounded-sm bg-card-elevated border border-subtle">
                  <div className="text-muted">Overrides / Neg. Spread</div>
                  <div
                    className={`text-base font-bold ${
                      quoteFunnel.negativeSpreadCount > 0 ? "text-danger" : "text-primary"
                    }`}
                  >
                    {quoteFunnel.overrideCount} overrides · {quoteFunnel.negativeSpreadCount} neg
                  </div>
                  <div className="text-muted">Manual pricing overrides logged</div>
                </div>
              </div>
            </Card>
          )}
        </>
      )}

      {/* Vehicle Categories & Fleet Capacities Slide-out Drawer */}
      <VehicleCategoriesDrawer
        isOpen={isCategoriesDrawerOpen}
        onClose={() => setIsCategoriesDrawerOpen(false)}
        onCategoriesUpdated={loadData}
      />
    </main>
  );
}
