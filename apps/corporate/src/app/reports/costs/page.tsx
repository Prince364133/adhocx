'use client';

import React, { useEffect, useState } from 'react';
import { Download, FileText, Layers } from 'lucide-react';
import { ContentLoadingSkeleton } from '@adhocx/ui/page-loading';
import { billingApi, tenantApi } from '../../../lib/api/corporate';
import type { CostCenter, Invoice } from '../../../lib/api/types';
import MetricCard from '../../../components/common/Cards/MetricCard';
import { Button } from '../../../components/common/Buttons/Button';
import { InlineAlert } from '../../../components/common/Status/StateViews';
import LazyScrollSentinel from '../../../components/common/Loading/LazyScrollSentinel';
import { useLazySlice } from '../../../lib/hooks/useInfiniteScroll';
import { useSession } from '../../../lib/auth/SessionContext';

function formatPaiseToRupees(paise: string | number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(paise) / 100);
}

export default function CostDepartmentReportsPage() {
  const { tenantId } = useSession();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [invoiceTotal, setInvoiceTotal] = useState(0);
  const [costCenters, setCostCenters] = useState<CostCenter[]>([]);

  useEffect(() => {
    if (!tenantId) {
      setInvoices([]);
      setInvoiceTotal(0);
      setCostCenters([]);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      billingApi.invoices(tenantId, { limit: 50 }),
      tenantApi.costCenters(tenantId),
    ])
      .then(([invoiceResult, centerResult]) => {
        if (!active) return;
        setInvoices(invoiceResult.items);
        setInvoiceTotal(invoiceResult.pagination.total);
        setCostCenters(centerResult);
      })
      .catch((err) => {
        console.error('Failed to load cost report data:', err);
        if (active) setError('Unable to load invoices and cost centers. Please try again.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [tenantId]);

  const invoicedPaise = invoices.reduce((sum, invoice) => sum + Number(invoice.totalAmountPaise), 0);
  const { visibleItems: visibleInvoices, hasMore: hasMoreInvoices, sentinelRef: invoiceSentinelRef } = useLazySlice(invoices, invoices.length, 20);
  const { visibleItems: visibleCostCenters, hasMore: hasMoreCenters, sentinelRef: centerSentinelRef } = useLazySlice(costCenters, costCenters.length, 20);

  return (
    <div className="cu-page">
      <div className="cu-page-header">
        <div>
          <h1 className="cu-page-title" style={{ fontSize: 20 }}>Cost & Billing Records</h1>
          <p className="cu-page-subtitle">Tenant invoices and configured cost centers</p>
        </div>
        <div className="cu-header-controls">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Download size={14} />}
            onClick={() => window.print()}
          >
            Print report
          </Button>
        </div>
      </div>

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
        <MetricCard label="Invoices in current page" value={invoices.length.toLocaleString()} loading={loading} icon={<FileText size={20} />} category="primary" />
        <MetricCard label="Total invoice records" value={invoiceTotal.toLocaleString()} loading={loading} icon={<FileText size={20} />} category="info" />
        <MetricCard label="Invoiced amount (loaded records)" value={formatPaiseToRupees(invoicedPaise)} loading={loading} icon={<Download size={20} />} category="success" />
        <MetricCard label="Configured cost centers" value={costCenters.length.toLocaleString()} loading={loading} icon={<Layers size={20} />} category="warning" />
      </div>

      <section className="cu-card cu-card--flat">
        <h2 className="cu-card-title">Invoices</h2>
        {loading ? (
          <ContentLoadingSkeleton kind="table" count={5} label="Loading invoices…" />
        ) : invoices.length === 0 ? (
          <p style={{ color: 'var(--text-secondary)' }}>No tenant invoices are available.</p>
        ) : (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr><th>Invoice</th><th>Period</th><th>Status</th><th>Lines</th><th>Total</th></tr>
                </thead>
                <tbody>
                  {visibleInvoices.map((invoice) => (
                    <tr key={invoice.id}>
                      <td>{invoice.invoiceNumber}</td>
                      <td>{invoice.billingPeriodStart.slice(0, 10)} – {invoice.billingPeriodEnd.slice(0, 10)}</td>
                      <td>{invoice.status}</td>
                      <td>{invoice._count?.lines ?? 0}</td>
                      <td>{formatPaiseToRupees(invoice.totalAmountPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <LazyScrollSentinel sentinelRef={invoiceSentinelRef} hasMore={hasMoreInvoices} label="Loading more invoices…" />
          </>
        )}
      </section>

      <section className="cu-card cu-card--flat">
        <h2 className="cu-card-title">Configured cost centers</h2>
        {loading ? (
          <ContentLoadingSkeleton kind="table" count={3} label="Loading cost centers…" />
        ) : costCenters.length === 0 ? (
          <p style={{ color: 'var(--text-secondary)' }}>No cost centers are configured for this tenant.</p>
        ) : (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead><tr><th>Name</th><th>Code</th></tr></thead>
                <tbody>
                  {visibleCostCenters.map((center) => (
                    <tr key={center.id ?? center.code}><td>{center.name}</td><td>{center.code}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <LazyScrollSentinel sentinelRef={centerSentinelRef} hasMore={hasMoreCenters} label="Loading more cost centers…" />
          </>
        )}
        <p style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
          The current API does not associate invoice totals with cost centers or expose budget allocations, so no departmental spend split is shown.
        </p>
      </section>
    </div>
  );
}
