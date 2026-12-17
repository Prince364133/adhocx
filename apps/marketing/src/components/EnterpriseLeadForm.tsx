import React, { useState, useEffect, useId } from 'react';

interface EnterpriseLeadFormProps {
  defaultPurpose?: string;
  badgeText?: string;
  title?: string;
  subtitle?: string;
  variant?: 'card' | 'plain';
}

// Enquiry purpose options matching the existing URL parameter handling
const ENQUIRY_PURPOSES = [
  { value: 'Custom Corporate Quotation & Rate Card', label: 'Custom Corporate Quotation & Rate Card' },
  { value: 'Enterprise Commute / ETS RFP Proposal', label: 'Enterprise Commute / ETS RFP Proposal' },
  { value: 'Shift Fleet Pilot Assessment', label: 'Shift Fleet Pilot Assessment' },
] as const;

export default function EnterpriseLeadForm({
  defaultPurpose = 'Custom Corporate Quotation & Rate Card',
  badgeText,
  title,
  subtitle,
  variant = 'card'
}: EnterpriseLeadFormProps) {
  const [formData, setFormData] = useState({
    companyName: '',
    contactName: '',
    contact: '',
    email: '',
    description: ''
  });

  const [enquiryPurpose, setEnquiryPurpose] = useState(defaultPurpose);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Keep enquiryPurpose in sync with URL query parameter on mount
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const p = params.get('purpose');
      if (p === 'pricing' || p === 'quotation') {
        setEnquiryPurpose('Custom Corporate Quotation & Rate Card');
      } else if (p === 'rfp' || p === 'proposal') {
        setEnquiryPurpose('Enterprise Commute / ETS RFP Proposal');
      } else if (p === 'pilot') {
        setEnquiryPurpose('Shift Fleet Pilot Assessment');
      }
    }
  }, []);

  const validate = () => {
    const errors: Record<string, string> = {};
    if (!formData.companyName.trim()) {
      errors.companyName = 'Please enter your company name.';
    }
    if (!formData.contactName.trim()) {
      errors.contactName = 'Please enter the contact person\'s name.';
    }
    const phoneDigits = formData.contact.replace(/\D/g, '');
    if (!formData.contact.trim()) {
      errors.contact = 'Please enter a contact phone or mobile number.';
    } else if (phoneDigits.length < 10) {
      errors.contact = 'Please enter a valid phone or mobile number.';
    }
    if (!formData.email.trim()) {
      errors.email = 'Please enter your official corporate email.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) {
      errors.email = 'Please enter a valid email address.';
    }
    if (!formData.description.trim()) {
      errors.description = 'Please briefly describe your requirements.';
    }
    if (!enquiryPurpose) {
      errors.enquiryPurpose = 'Please select an enquiry type.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!validate()) return;
    setSubmitting(true);
    try {
      const apiUrl =
        typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
          ? 'http://localhost:7001/api/v1'
          : 'https://api.adhocx.com/api/v1';

      // Submit to AdhocX API - primary submission
      let res: Response;
      try {
        res = await fetch(`${apiUrl}/leads/enterprise`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            enquiryPurpose,
            companyName: formData.companyName,
            contactName: formData.contactName,
            phone: formData.contact,
            email: formData.email,
            city: 'Telangana (Hyderabad Tech Corridors)',
            requirements: formData.description,
          }),
        });
      } catch (networkErr) {
        // Network-level failure (CORS, DNS, offline, etc.)
        throw new Error('Unable to reach the server. Please check your connection and try again. If the problem persists, contact support@adhocx.com');
      }

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        // Backend returned an error response
        const backendMsg = data?.error?.message || data?.message || `Server error (${res.status})`;
        throw new Error(backendMsg);
      }

      // Also send to 180 Traffic Director for lead tracking (fire-and-forget)
      try {
        await fetch('https://api.180trafficdirector.pro/api/public/forms/3nuy8vgt8u/api/submissions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-API-Key': 'fkey_418d4e4fd4013aec066c850fe5369548a5623636',
          },
          body: JSON.stringify({
            formSlug: '3nuy8vgt8u',
            enquiryPurpose,
            companyName: formData.companyName,
            contactName: formData.contactName,
            email: formData.email,
            phone: formData.contact,
            city: 'Telangana (Hyderabad Tech Corridors)',
            requirements: formData.description,
            notes: formData.description,
            submittedAt: new Date().toISOString(),
            sourceUrl: typeof window !== 'undefined' ? window.location.href : '',
            userAgent: typeof window !== 'undefined' ? window.navigator.userAgent : '',
          }),
        });
      } catch (trackingErr) {
        // Silently fail tracking - don't block user submission
        console.warn('180 Traffic Director tracking failed:', trackingErr);
      }

      setSubmitted(true);
    } catch (err: any) {
      setErrorMsg(err.message || 'Submission failed. Please check your internet connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setFormData({ companyName: '', contactName: '', contact: '', email: '', description: '' });
    setEnquiryPurpose(defaultPurpose);
    setSubmitted(false);
    setErrorMsg(null);
    setFieldErrors({});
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
          Enquiry Received
        </h3>
        <p className="lead-success-desc">
          Thank you. Our enterprise mobility team for <strong>{formData.companyName}</strong> has received your <strong>{enquiryPurpose}</strong> enquiry.
          We will review your requirements and reach out to <strong>{formData.contactName}</strong> at <strong>{formData.contact}</strong> or <strong>{formData.email}</strong> with a tailored proposal.
        </p>
        <button
          type="button"
          className="lead-reset-btn"
          onClick={handleReset}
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
            Corporate Mobility Desk
          </span>
        </div>
      )}

      {(title || subtitle) && (
        <div className="lead-form-header">
          {title && <h3 className="lead-form-title">{title}</h3>}
          {subtitle && <p className="lead-form-subtitle">{subtitle}</p>}
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="lead-form-fields">
        {/* Enquiry Type Dropdown */}
        <div className="lead-field-group">
          <label htmlFor={`${uid}-purpose`} className="lead-field-label">
            Enquiry Type <span className="lead-required-mark">*</span>
          </label>
          <div className="lead-input-wrap">
            <span className="lead-input-icon" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 11l3 3L22 4"></path>
                <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7"></path>
              </svg>
            </span>
            <select
              id={`${uid}-purpose`}
              className="lead-input lead-select"
              value={enquiryPurpose}
              onChange={e => setEnquiryPurpose(e.target.value)}
              aria-invalid={!!fieldErrors.enquiryPurpose}
              aria-describedby={fieldErrors.enquiryPurpose ? `${uid}-purpose-error` : undefined}
              required
            >
              <option value="">Select enquiry type</option>
              {ENQUIRY_PURPOSES.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
          {fieldErrors.enquiryPurpose && (
            <p id={`${uid}-purpose-error`} className="lead-field-error" role="alert">{fieldErrors.enquiryPurpose}</p>
          )}
        </div>

        {/* Company Name & Contact Person */}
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
                aria-invalid={!!fieldErrors.companyName}
                aria-describedby={fieldErrors.companyName ? `${uid}-company-error` : undefined}
                onChange={e => {
                  setFormData({ ...formData, companyName: e.target.value });
                  setFieldErrors(prev => ({ ...prev, companyName: '' }));
                }}
              />
            </div>
            {fieldErrors.companyName && (
              <p id={`${uid}-company-error`} className="lead-field-error" role="alert">{fieldErrors.companyName}</p>
            )}
          </div>

          <div className="lead-field-group">
            <label htmlFor={`${uid}-contact-name`} className="lead-field-label">
              Contact Person <span className="lead-required-mark">*</span>
            </label>
            <div className="lead-input-wrap">
              <span className="lead-input-icon" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                  <circle cx="12" cy="7" r="4"></circle>
                </svg>
              </span>
              <input
                id={`${uid}-contact-name`}
                className="lead-input"
                type="text"
                required
                autoComplete="name"
                placeholder="e.g. Priya Sharma"
                value={formData.contactName}
                aria-invalid={!!fieldErrors.contactName}
                aria-describedby={fieldErrors.contactName ? `${uid}-contact-name-error` : undefined}
                onChange={e => {
                  setFormData({ ...formData, contactName: e.target.value });
                  setFieldErrors(prev => ({ ...prev, contactName: '' }));
                }}
              />
            </div>
            {fieldErrors.contactName && (
              <p id={`${uid}-contact-name-error`} className="lead-field-error" role="alert">{fieldErrors.contactName}</p>
            )}
          </div>
        </div>

        {/* Phone / Mobile */}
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
              aria-invalid={!!fieldErrors.contact}
              aria-describedby={fieldErrors.contact ? `${uid}-phone-error` : undefined}
              onChange={e => {
                setFormData({ ...formData, contact: e.target.value });
                setFieldErrors(prev => ({ ...prev, contact: '' }));
              }}
            />
          </div>
          {fieldErrors.contact && (
            <p id={`${uid}-phone-error`} className="lead-field-error" role="alert">{fieldErrors.contact}</p>
          )}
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
              aria-invalid={!!fieldErrors.email}
              aria-describedby={fieldErrors.email ? `${uid}-email-error` : undefined}
              onChange={e => {
                setFormData({ ...formData, email: e.target.value });
                setFieldErrors(prev => ({ ...prev, email: '' }));
              }}
            />
          </div>
          {fieldErrors.email && (
            <p id={`${uid}-email-error`} className="lead-field-error" role="alert">{fieldErrors.email}</p>
          )}
        </div>

        {/* Requirements */}
        <div className="lead-field-group">
          <label htmlFor={`${uid}-desc`} className="lead-field-label">
            Requirements <span className="lead-required-mark">*</span>
          </label>
          <textarea
            id={`${uid}-desc`}
            className="lead-textarea"
            required
            rows={3}
            placeholder="Briefly describe your requirements..."
            value={formData.description}
            aria-invalid={!!fieldErrors.description}
            aria-describedby={fieldErrors.description ? `${uid}-desc-error` : undefined}
            onChange={e => {
              setFormData({ ...formData, description: e.target.value });
              setFieldErrors(prev => ({ ...prev, description: '' }));
            }}
          />
          {fieldErrors.description && (
            <p id={`${uid}-desc-error`} className="lead-field-error" role="alert">{fieldErrors.description}</p>
          )}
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
              <span>Submitting Enquiry...</span>
            </>
          ) : (
            <>
              <span>Submit Enquiry</span>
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
            <span>Response from our team</span>
          </span>
        </div>
      </form>
    </div>
  );
}