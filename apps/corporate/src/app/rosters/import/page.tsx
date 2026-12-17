'use client';

import React, { useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  FileSpreadsheet,
  Download,
  Trash2,
  ArrowRight,
} from 'lucide-react';
import { ContentLoadingSkeleton } from '@adhocx/ui/page-loading';
import { Button } from '../../../components/common/Buttons/Button';
import { InlineAlert } from '../../../components/common/Status/StateViews';
import { rosterApi } from '../../../lib/api/corporate';
import type { RosterValidationResult } from '../../../lib/api/types';
import LazyScrollSentinel from '../../../components/common/Loading/LazyScrollSentinel';
import { useLazySlice } from '../../../lib/hooks/useInfiniteScroll';
import { useSession } from '../../../lib/auth/SessionContext';

export default function RosterImportPreviewPage() {
  const router = useRouter();
  const { tenantId } = useSession();
  const activeTenantId = tenantId;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<{
    file: File;
    name: string;
    size: string;
  } | null>(null);
  const [validation, setValidation] = useState<RosterValidationResult | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { visibleItems: visibleErrors, hasMore, sentinelRef } = useLazySlice(
    validation?.errors ?? [],
    validation?.totalRows ?? 0,
    20,
  );

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      if (!activeTenantId) {
        setValidation(null);
        setError('No tenant is selected for roster import.');
        setIsValidating(false);
        return;
      }
      const file = e.target.files[0];
      if (file.size > 10 * 1024 * 1024) {
        setSelectedFile(null);
        setValidation(null);
        setError('Roster files must be 10 MB or smaller.');
        e.target.value = '';
        return;
      }
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      setSelectedFile({
        file,
        name: file.name,
        size: `${sizeMb} MB`,
      });

      setValidation(null);
      setError(null);
      setIsValidating(true);
      try {
        const res = await rosterApi.validate(activeTenantId, file);
        setValidation(res);
      } catch (err) {
        console.error('Roster validation failed:', err);
        setError('Unable to validate this roster file. Check its format and try again.');
      } finally {
        setIsValidating(false);
      }
    }
  };

  const downloadTemplate = async () => {
    setError(null);
    try {
      await rosterApi.downloadTemplate();
    } catch (err) {
      console.error('Failed to download roster template:', err);
      setError('Unable to download the roster template. Please try again.');
    }
  };

  const uploadDraft = async () => {
    if (!activeTenantId || !selectedFile || !validation?.isValid) return;
    setIsUploading(true);
    setError(null);
    try {
      await rosterApi.upload(activeTenantId, selectedFile.file, 'draft');
      router.push('/rosters/approve');
    } catch (err) {
      console.error('Roster draft upload failed:', err);
      setError('Unable to save this roster as a draft. Please retry.');
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="cu-page">
      {/* Title Header */}
      <div className="cu-page-header">
        <div>
          <h1 className="cu-page-title">Roster Import & Preview</h1>
          <p className="cu-page-subtitle">Bulk import employee rosters from Excel (XLSX) or CSV and validate before publishing</p>
        </div>
      </div>

      {/* 4-Step Stepper Header */}
      <div className="cu-card cu-card--flat" style={{ padding: '16px 24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', maxWidth: 720, margin: '0 auto' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div className="cu-kpi-icon" style={{ width: 28, height: 28, borderRadius: '50%', backgroundColor: 'var(--brand-primary)', color: '#fff', fontSize: 12, fontWeight: 700 }}>
              1
            </div>
            <span className="small-text" style={{ fontWeight: 700, color: 'var(--brand-primary)' }}>Upload File</span>
          </div>

          <div style={{ height: 2, flex: 1, backgroundColor: 'var(--border-color)', margin: '0 12px' }} />

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div className="cu-kpi-icon" style={{ width: 28, height: 28, borderRadius: '50%', backgroundColor: 'var(--brand-primary)', color: '#fff', fontSize: 12, fontWeight: 700 }}>
              2
            </div>
            <span className="small-text" style={{ fontWeight: 700, color: 'var(--brand-primary)' }}>Map Columns</span>
          </div>

          <div style={{ height: 2, flex: 1, backgroundColor: 'var(--border-color)', margin: '0 12px' }} />

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div
              className="cu-kpi-icon"
              style={{
                width: 28,
                height: 28,
                borderRadius: '50%',
                backgroundColor: selectedFile ? 'var(--brand-primary)' : 'var(--bg-surface-hover)',
                color: selectedFile ? '#fff' : 'var(--text-secondary)',
                border: '1px solid var(--border-strong)',
                fontSize: 12,
                fontWeight: 700,
              }}
            >
              3
            </div>
            <span className="small-text" style={{ fontWeight: selectedFile ? 700 : 500, color: selectedFile ? 'var(--brand-primary)' : 'var(--text-secondary)' }}>Preview & Validate</span>
          </div>

          <div style={{ height: 2, flex: 1, backgroundColor: 'var(--border-color)', margin: '0 12px' }} />

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div className="cu-kpi-icon" style={{ width: 28, height: 28, borderRadius: '50%', backgroundColor: 'var(--bg-surface-hover)', color: 'var(--text-secondary)', border: '1px solid var(--border-strong)', fontSize: 12, fontWeight: 700 }}>
              4
            </div>
            <span className="small-text" style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>Publish</span>
          </div>
        </div>
      </div>

      {/* Main Grid: Upload Area + First 5 Rows Preview */}
      <div className="cu-grid-2col" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))' }}>
        {/* Left: Upload Box */}
        <div className="cu-card">
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileSelect}
            accept=".xlsx,.csv"
            style={{ display: 'none' }}
          />

          <div
            onClick={() => fileInputRef.current?.click()}
            className="cu-empty"
            style={{ cursor: 'pointer', border: '2px dashed var(--border-strong)', padding: '36px 20px' }}
          >
            <div className="cu-kpi-icon" style={{ width: 44, height: 44, borderRadius: 8, backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)', marginBottom: 10 }}>
              <FileSpreadsheet size={24} />
            </div>

            <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' }}>
              Drag & drop your roster file here
            </div>
            <div style={{ fontSize: '13px', color: 'var(--brand-primary)', fontWeight: 600, marginTop: '2px' }}>
              or click to browse
            </div>

            <div className="small-text" style={{ color: 'var(--text-muted)', marginTop: '10px' }}>
              Supported formats: .xlsx, .csv · Max size: 10 MB
            </div>
          </div>

          {selectedFile && (
            <div
              style={{
                marginTop: '16px',
                padding: '12px 14px',
                borderRadius: '8px',
                border: '1px solid var(--color-info-border)',
                backgroundColor: 'var(--color-blue-bg)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <FileSpreadsheet size={18} color="var(--color-success)" />
                <div>
                  <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {selectedFile.name}
                  </div>
                  <div className="small-text" style={{ color: 'var(--text-secondary)' }}>
                    {selectedFile.size} · {isValidating ? 'Validating file...' : validation ? 'Validation complete' : 'Not validated'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                aria-label="Remove selected roster file"
                onClick={() => {
                  setSelectedFile(null);
                  setValidation(null);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
                style={{ border: 0, background: 'transparent', cursor: 'pointer' }}
              >
                <Trash2 size={14} color="var(--color-danger)" />
              </button>
            </div>
          )}

          <div style={{ marginTop: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Download size={13} />}
              onClick={() => void downloadTemplate()}
            >
              Download Template
            </Button>

            <Button
              rightIcon={<ArrowRight size={14} />}
              onClick={() => void uploadDraft()}
              disabled={!selectedFile || !validation?.isValid || isValidating || isUploading}
            >
              {isUploading ? 'Saving draft...' : 'Save draft & review'}
            </Button>
          </div>
        </div>

        {/* Right: Preview Table */}
        <div className="cu-card">
          <div className="cu-card-header">
            <div>
              <h3 className="cu-card-title">Import Preview</h3>
              <p className="cu-card-subtitle">Validation results returned by the roster API</p>
            </div>
            {validation && <span className={`cu-pill ${validation.isValid ? 'cu-pill--success' : 'cu-pill--danger'}`}>{validation.isValid ? 'Valid' : 'Invalid'}</span>}
          </div>

          {error && <div style={{ marginBottom: 12 }}><InlineAlert tone="danger">{error}</InlineAlert></div>}
          {isValidating ? (
            <ContentLoadingSkeleton kind="table" count={4} label="Validating roster file…" />
          ) : !validation ? (
            <div className="cu-empty" style={{ border: 'none', background: 'transparent' }}>
              <div className="cu-empty-text" style={{ maxWidth: 'none' }}>Select a roster spreadsheet to validate its rows.</div>
            </div>
          ) : (
            <div>
              <div className="cu-chip-row" style={{ marginBottom: 16 }}>
                <span className="cu-pill cu-pill--neutral">Total rows: {validation.totalRows}</span>
                <span className="cu-pill cu-pill--success">Valid rows: {validation.validRows}</span>
                <span className="cu-pill cu-pill--warning">Invalid rows: {validation.invalidRows}</span>
                <span className="cu-pill cu-pill--info">Login requests: {validation.loginRequestsCount}</span>
                <span className="cu-pill cu-pill--neutral">Logout requests: {validation.logoutRequestsCount}</span>
              </div>
              {validation.errors.length === 0 ? (
                <p className="small-text" style={{ color: 'var(--text-secondary)' }}>No validation errors returned.</p>
              ) : (
                <>
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead><tr><th>Row</th><th>Field</th><th>Value</th><th>Issue</th></tr></thead>
                      <tbody>
                        {visibleErrors.map((item, index) => (
                          <tr key={`${item.rowNumber}-${item.field}-${index}`}>
                            <td>{item.rowNumber}</td>
                            <td>{item.field}</td>
                            <td>{String(item.invalidValue ?? '—')}</td>
                            <td>{item.message}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <LazyScrollSentinel sentinelRef={sentinelRef} hasMore={hasMore} label="Loading more validation rows…" />
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
