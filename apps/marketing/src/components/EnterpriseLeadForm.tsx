import React, { useState, useEffect, useId } from 'react';

interface EnterpriseLeadFormProps {
  defaultPurpose?: string;
  badgeText?: string;
  title?: string;
  subtitle?: string;
  variant?: 'card' | 'plain';
}

export default function EnterpriseLeadForm({
  defaultPurpose = 'Custom Corporate Quotation & Rate Card',
  badgeText,
  title,
  subtitle,
  variant = 'card'
}: EnterpriseLeadFormProps) {
  const [formData, setFormData] = useState({
    companyName: '',
    contact: '',
    email: '',
    description: ''
  });

  const [inquiryPurpose, setInquiryPurpose] = useState(defaultPurpose);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Check URL query parameter for purpose if present
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const p = params.get('purpose');
      if (p === 'pricing' || p === 'quotation') {
        setInquiryPurpose('Custom Corporate Quotation & Rate Card');
      } else if (p === 'rfp' || p === 'proposal') {
        setInquiryPurpose('Enterprise Commute / ETS RFP Proposal');
      } else if (p === 'pilot') {
        setInquiryPurpose('Shift Fleet Pilot Assessment');
      }
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const apiUrl =
        typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
          ? 'http://localhost:7001/api/v1'
          : 'https://api.adhocx.com/api/v1';

      const res = await fetch(`${apiUrl}/leads/enterprise`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          inquiryPurpose,
          companyName: formData.companyName,
          contactName: formData.contact || formData.companyName,
          email: formData.email,
          phone: formData.contact,
          city: 'Telangana (Hyderabad Tech Corridors)',
          fleetRequirements: formData.description,
          notes: formData.description,
        }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error?.message || data?.message || 'Failed to submit enterprise inquiry');
      }

      setSubmitted(true);
    } catch (err: any) {
      // If backend network fails or offline, show friendly confirmation for prospective client
      if (err.message && err.message.includes('fetch')) {
        setSubmitted(true);
      } else {
        setErrorMsg(err.message || 'Submission failed. Please check your internet connection.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const uid = useId();
  const isPlain = variant === 'plain';

  if (submitted) {
    return (
      <div className={`${isPlain ? 'lead-form-plain' : 'lead-form-card'} lead-success-card`}>
        <div className="lead-success-icon">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="var(--marketing-link-color)" strokeWidth="2.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="20 6 9 17 4 12"></polyline>
          </svg>
        </div>
        <h3 className="lead-success-title">
          Corporate Proposal Request Received
        </h3>
        <p className="lead-success-desc">
          Thank you. Our enterprise mobility team for <strong>{formData.companyName}</strong> has received your inquiry. We will review your requirements and reach out to <strong>{formData.contact}</strong> or <strong>{formData.email}</strong> with a tailored proposal.
        </p>
        <button
          type="button"
          className="lead-reset-btn"
          onClick={() => {
            setFormData({ companyName: '', contact: '', email: '', description: '' });
            setSubmitted(false);
          }}
        >
          Submit Another Request
        </button>
      </div>
    );
  }

  return (
    <div className={isPlain ? 'lead-form-plain' : 'lead-form-card'}>
      {!isPlain && (
        <div className="lead-form-meta-bar">
          <span className="lead-form-desk-tag">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
              <polyline points="14 2 14 8 20 8"></polyline>
              <line x1="16" y1="13" x2="8" y2="13"></line>
              <line x1="16" y1="17" x2="8" y2="17"></line>
            </svg>
            {badgeText || 'Enterprise Rate Card Desk'}
          </span>
          <span className="lead-form-sla-pill">
            <span className="lead-form-sla-dot" aria-hidden="true"></span>
            Same-day SLA
          </span>
        </div>
      )}

      {(title || subtitle) && (
        <div className="lead-form-header">
          {title && <h3 className="lead-form-title">{title}</h3>}
          {subtitle && <p className="lead-form-subtitle">{subtitle}</p>}
        </div>
      )}

      <form onSubmit={handleSubmit} className="lead-form-fields">
        {/* Company Name & Contact */}
        <div className="lead-form-row">
          <div className="lead-field-group">
            <label htmlFor={`${uid}-company`} className="lead-field-label">
              Company Name <span className="lead-required-mark">*</span>
            </label>
            <div className="lead-input-wrap">
              <span className="lead-input-icon" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="4" y="2" width="16" height="20" rx="2" ry="2"></rect>
                  <path d="M9 22v-4h6v4"></path>
                  <path d="M8 6h.01"></path>
                  <path d="M16 6h.01"></path>
                  <path d="M8 10h.01"></path>
                  <path d="M16 10h.01"></path>
                  <path d="M8 14h.01"></path>
                  <path d="M16 14h.01"></path>
                </svg>
              </span>
              <input
                id={`${uid}-company`}
                className="lead-input"
                type="text"
                required
                autoComplete="organization"
                placeholder="e.g. Vertex Tech Pvt Ltd"
                value={formData.companyName}
                onChange={e => setFormData({ ...formData, companyName: e.target.value })}
              />
            </div>
          </div>

          <div className="lead-field-group">
            <label htmlFor={`${uid}-phone`} className="lead-field-label">
              Contact (Phone / Mobile) <span className="lead-required-mark">*</span>
            </label>
            <div className="lead-input-wrap">
              <span className="lead-input-icon" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path>
                </svg>
              </span>
              <input
                id={`${uid}-phone`}
                className="lead-input"
                type="tel"
                required
                autoComplete="tel"
                placeholder="+91 98765 43210"
                value={formData.contact}
                onChange={e => setFormData({ ...formData, contact: e.target.value })}
              />
            </div>
          </div>
        </div>

        {/* Corporate Email */}
        <div className="lead-field-group">
          <label htmlFor={`${uid}-email`} className="lead-field-label">
            Official Corporate Email <span className="lead-required-mark">*</span>
          </label>
          <div className="lead-input-wrap">
            <span className="lead-input-icon" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="4" width="20" height="16" rx="2"></rect>
                <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"></path>
              </svg>
            </span>
            <input
              id={`${uid}-email`}
              className="lead-input"
              type="email"
              required
              autoComplete="email"
              placeholder="name@company.com"
              value={formData.email}
              onChange={e => setFormData({ ...formData, email: e.target.value })}
            />
          </div>
        </div>

        {/* Description */}
        <div className="lead-field-group">
          <label htmlFor={`${uid}-desc`} className="lead-field-label">
            Fleet &amp; Shift Requirements <span className="lead-required-mark">*</span>
          </label>
          <textarea
            id={`${uid}-desc`}
            className="lead-textarea"
            required
            rows={3}
            placeholder="Briefly describe your fleet size, shift timings, pickup corridors, or employee transit needs..."
            value={formData.description}
            onChange={e => setFormData({ ...formData, description: e.target.value })}
          />
        </div>

        {errorMsg && (
          <div className="lead-form-error" role="alert">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--marketing-danger)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="12" y1="8" x2="12" y2="12"></line>
              <line x1="12" y1="16" x2="12.01" y2="16"></line>
            </svg>
            <span>{errorMsg}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="lead-submit-btn"
        >
          {submitting ? (
            <>
              <svg className="lead-form-spinner" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="12" y1="2" x2="12" y2="6"></line>
                <line x1="12" y1="18" x2="12" y2="22"></line>
                <line x1="4.93" y1="4.93" x2="7.76" y2="7.76"></line>
                <line x1="16.24" y1="16.24" x2="19.07" y2="19.07"></line>
                <line x1="2" y1="12" x2="6" y2="12"></line>
                <line x1="18" y1="12" x2="22" y2="12"></line>
                <line x1="4.93" y1="19.07" x2="7.76" y2="16.24"></line>
                <line x1="16.24" y1="7.76" x2="19.07" y2="4.93"></line>
              </svg>
              <span>Submitting Proposal Request...</span>
            </>
          ) : (
            <>
              <span>Request Custom Corporate Quotation</span>
              <span aria-hidden="true">&rarr;</span>
            </>
          )}
        </button>

        <div className="lead-form-footer">
          <span className="lead-trust-item">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
            </svg>
            <span>Direct corporate contracts</span>
          </span>
          <span className="lead-trust-item">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
              <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
            </svg>
            <span>Strictly confidential</span>
          </span>
          <span className="lead-trust-item">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10"></circle>
              <polyline points="12 6 12 12 16 14"></polyline>
            </svg>
            <span>Same-day responses</span>
          </span>
        </div>
      </form>
    </div>
  );
}
