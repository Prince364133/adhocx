"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Phone,
  Upload,
} from "lucide-react";
import { adminApi } from "../../lib/api/client";
import { CreateCorporateTenantInput } from "../../lib/api/types";
import {
  INDIAN_PHONE_PATTERN,
  INDIAN_PHONE_TITLE,
  validateIndianPhone,
} from "../../lib/validation/phone";
import { Button, Drawer, Input, Textarea } from "../common";

type CompanyDraft = CreateCorporateTenantInput;

export interface CompanyOnboardingResult {
  companyId: string;
  companyName: string;
  companyCode: string;
  logoUploadFailed: boolean;
  portalAccessCreated: boolean;
  portalLoginPhone?: string;
  portalLoginEmail?: string;
  portalPasswordConfigured?: boolean;
  portalPasswordValue?: string;
  hqOfficeWarning?: string;
}

const EMPTY_DRAFT: CompanyDraft = {
  code: "",
  name: "",
  legalEntityName: "",
  industry: "",
  website: "",
  registeredAddress: "",
  city: "",
  state: "",
  pinCode: "",
  country: "India",
  primaryContactName: "",
  primaryContactEmail: "",
  primaryContactPhone: "",
  portalAdminPassword: "",
  gstin: "",
  cin: "",
  billingAddress: "",
  billingSameAsRegistered: true,
};

function Field({
  label,
  name,
  value,
  onChange,
  required = false,
  type = "text",
  pattern,
  title,
  hint,
  maxLength,
  placeholder,
  multiline = false,
}: {
  label: string;
  name: keyof CompanyDraft;
  value: string;
  onChange: (name: keyof CompanyDraft, value: string) => void;
  required?: boolean;
  type?: string;
  pattern?: string;
  title?: string;
  hint?: string;
  maxLength?: number;
  placeholder?: string;
  multiline?: boolean;
}) {
  if (multiline) {
    return (
      <Textarea
        label={label}
        name={name}
        value={value}
        required={required}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(event) => onChange(name, event.target.value)}
      />
    );
  }

  return (
    <Input
      label={label}
      name={name}
      type={type}
      value={value}
      required={required}
      pattern={pattern}
      title={title}
      hint={hint}
      maxLength={maxLength}
      placeholder={placeholder}
      onChange={(event) => onChange(name, event.target.value)}
    />
  );
}

export function CompanyOnboardingDrawer({
  isOpen,
  onClose,
  onCreated,
}: {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (
    result: CompanyOnboardingResult,
    options?: { navigate?: boolean },
  ) => void;
}) {
  const [draft, setDraft] = useState<CompanyDraft>(EMPTY_DRAFT);
  const [logo, setLogo] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [createdResult, setCreatedResult] =
    useState<CompanyOnboardingResult | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setCreatedResult(null);
      setError("");
    }
  }, [isOpen]);

  useEffect(() => {
    if (!logo) {
      setLogoPreview("");
      return;
    }
    const url = URL.createObjectURL(logo);
    setLogoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [logo]);

  function changeField(name: keyof CompanyDraft, value: string) {
    setDraft((current) => ({ ...current, [name]: value }));
  }

  function handleDismiss() {
    if (saving) return;
    if (createdResult) {
      const result = createdResult;
      setCreatedResult(null);
      onCreated(result, { navigate: false });
      return;
    }
    onClose();
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const phoneError = validateIndianPhone(draft.primaryContactPhone, {
      required: true,
      requiredMessage:
        "Enter a 10-digit Indian mobile number for Corporate portal SMS OTP login.",
    });
    if (phoneError) {
      setError(phoneError);
      return;
    }
    if (
      draft.portalAdminPassword?.trim() &&
      draft.portalAdminPassword.trim().length < 8
    ) {
      setError("Corporate portal password must be at least 8 characters.");
      return;
    }
    if (!draft.billingSameAsRegistered && !draft.billingAddress?.trim()) {
      setError(
        "Enter the billing address, or select “Same as registered address”.",
      );
      return;
    }
    if (
      logo &&
      (!["image/jpeg", "image/png", "image/webp"].includes(logo.type) ||
        logo.size > 2 * 1024 * 1024)
    ) {
      setError("Choose a JPEG, PNG, or WebP logo up to 2 MB.");
      return;
    }

    setSaving(true);
    try {
      const input: CreateCorporateTenantInput = {
        ...draft,
        code: draft.code.trim().toUpperCase(),
        name: draft.name.trim(),
        legalEntityName: draft.legalEntityName.trim(),
        gstin: draft.gstin?.trim().toUpperCase() || undefined,
        cin: draft.cin?.trim().toUpperCase() || undefined,
        website: draft.website?.trim() || undefined,
        registeredAddress: draft.registeredAddress?.trim() || undefined,
        city: draft.city?.trim(),
        state: draft.state?.trim(),
        pinCode: draft.pinCode?.trim(),
        country: draft.country?.trim(),
        primaryContactName: draft.primaryContactName?.trim(),
        primaryContactEmail: draft.primaryContactEmail?.trim(),
        primaryContactPhone: draft.primaryContactPhone?.trim(),
        createPortalAdmin: true,
        portalAdminPassword: draft.portalAdminPassword?.trim() || undefined,
        billingAddress: draft.billingSameAsRegistered
          ? undefined
          : draft.billingAddress?.trim(),
        billingSameAsRegistered: Boolean(draft.billingSameAsRegistered),
      };
      const company = await adminApi.createCorporateTenant(input);
      let logoUploadFailed = false;
      if (logo) {
        try {
          await adminApi.uploadCorporateTenantLogo(company.id, logo);
        } catch {
          logoUploadFailed = true;
        }
      }
      setDraft(EMPTY_DRAFT);
      setLogo(null);
      setCreatedResult({
        companyId: company.id,
        companyName: company.name || input.name,
        companyCode: company.code || input.code,
        logoUploadFailed,
        portalAccessCreated: company.portalAccess?.created === true,
        portalLoginPhone:
          company.portalAccess?.phone || input.primaryContactPhone,
        portalLoginEmail:
          company.primaryContactEmail || input.primaryContactEmail,
        portalPasswordConfigured: Boolean(input.portalAdminPassword),
        portalPasswordValue: input.portalAdminPassword || undefined,
        hqOfficeWarning: company.hqOfficeWarning,
      });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Company onboarding failed.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      isOpen={isOpen}
      onClose={handleDismiss}
      title={createdResult ? "Company onboarded" : "Onboard a company"}
      subtitle={
        createdResult
          ? `${createdResult.companyName} (${createdResult.companyCode}) has been created.`
          : "The primary contact is also created as an active Corporate Super Admin and can sign in using SMS OTP. Offices, departments, and zones can be set up in its profile."
      }
      width="680px"
      footer={
        createdResult ? (
          <div className={"admin-static-491198ddb7 flex justify-end"} >
            <Button
              type="button"
              variant="outline"
              onClick={handleDismiss}
            >
              Done
            </Button>
            <Button
              type="button"
              onClick={() => {
                const result = createdResult;
                setCreatedResult(null);
                onCreated(result, { navigate: true });
              }}
            >
              Open company profile
            </Button>
          </div>
        ) : (
          <div className={"admin-static-491198ddb7 flex justify-end"} >
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="company-onboarding-form"
              isLoading={saving}
            >
              Create company
            </Button>
          </div>
        )
      }
    >
      {createdResult ? (
        <div className={"admin-static-c3289449b4 flex flex-col"} >
          <div
            role="status"
            className={"admin-static-d785904185 bg-success-subtle text-success"}

          >
            <div className={"admin-static-297096a428 flex items-start"} >
              <CheckCircle2 size={20} className="admin-static-186ea76ca5" />
              <div>
                <div className={"admin-static-a3970b9f8a font-bold text-primary"} >
                  {createdResult.companyName} ({createdResult.companyCode}) is
                  active
                </div>
                <p
                  className={"admin-static-ab72ea4cfa text-secondary"}

                >
                  {createdResult.portalAccessCreated
                    ? createdResult.portalPasswordConfigured
                      ? "Corporate Super Admin portal access is provisioned and ready for Password or SMS OTP sign-in."
                      : "Corporate Super Admin portal access is provisioned and ready for SMS OTP sign-in."
                    : "Company record was created, but Corporate Super Admin portal access was not confirmed. Check Users & roles in the company profile."}
                </p>
              </div>
            </div>
          </div>

          {createdResult.portalAccessCreated && (
            <div
              className={"admin-static-f41a904f22 border border-subtle bg-surface-elevated"}

            >
              <div
                className={"admin-static-2e996e0676 flex items-center justify-between font-semibold text-primary"}

              >
                <span className={"admin-static-491198ddb7 flex items-center"} >
                  <Phone size={15} />
                  Corporate Portal Credentials &amp; Login Readiness
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const creds = [
                      `Company: ${createdResult.companyName} (${createdResult.companyCode})`,
                      createdResult.portalLoginEmail ? `Email: ${createdResult.portalLoginEmail}` : null,
                      createdResult.portalLoginPhone ? `Phone: ${createdResult.portalLoginPhone}` : null,
                      createdResult.portalPasswordValue
                        ? `Password: ${createdResult.portalPasswordValue}`
                        : "Password: Not configured (use SMS OTP)",
                    ]
                      .filter(Boolean)
                      .join("\n");
                    void navigator.clipboard?.writeText(creds);
                  }}
                >
                  Copy credentials
                </Button>
              </div>
              <p
                className={"admin-static-4f00831915 text-secondary"}

              >
                {createdResult.portalLoginEmail && (
                  <>
                    Login email:{" "}
                    <strong className="text-primary">{createdResult.portalLoginEmail}</strong>
                    <br />
                  </>
                )}
                Login phone:{" "}
                <strong className="text-primary">
                  {createdResult.portalLoginPhone || "Primary contact phone"}
                </strong>
                <br />
                Password:{" "}
                <strong className="text-primary">
                  {createdResult.portalPasswordConfigured
                    ? createdResult.portalPasswordValue
                    : "Not set (SMS OTP only)"}
                </strong>
                <br />
                Login method:{" "}
                <strong className="text-primary">
                  {createdResult.portalPasswordConfigured ? "Password & SMS OTP" : "SMS OTP"}
                </strong>{" "}
                (Role: Corporate Super Admin)
              </p>
            </div>
          )}

          {createdResult.hqOfficeWarning && (
            <div
              role="alert"
              className="admin-static-5fb6e035a4"
            >
              <div
                className={"admin-static-297096a428 flex items-start"}

              >
                <AlertTriangle
                  size={18}
                  className="admin-static-690366a2fa"
                />
                <div>
                  <div className={"admin-static-0d248ae75a font-bold"} >
                    HQ office geocoding requires attention
                  </div>
                  <div>{createdResult.hqOfficeWarning}</div>
                </div>
              </div>
            </div>
          )}

          {createdResult.logoUploadFailed && (
            <div
              role="alert"
              className={"admin-static-f16f1c625d text-danger bg-danger-subtle"}

            >
              The company logo could not be uploaded. You can upload a JPEG,
              PNG, or WebP logo (up to 2 MB) in Organization details.
            </div>
          )}
        </div>
      ) : (
      <form
        id="company-onboarding-form"
        onSubmit={submit}
        className={"admin-static-0f1133b9a9 flex flex-col"}

      >
        {error && (
          <div
            role="alert"
            className={"admin-static-da5520e2fd text-danger bg-danger-subtle"}

          >
            {error}
          </div>
        )}

        <section>
          <SectionTitle
            title="Organization details"
            description="Company identity and primary contact information."
          />
          <div
            className={"admin-static-c6b8f6f1d5 grid"}

          >
            <label
              className={"admin-static-0321ee32fc flex items-center text-secondary font-semibold"}

            >
              <span
                className={"admin-static-a2d0b783bf grid border border-subtle bg-surface-elevated overflow-hidden"}

              >
                {logoPreview ? (
                  <Image
                    src={logoPreview}
                    alt="Company logo preview"
                    width={52}
                    height={52}
                    unoptimized
                    className="admin-static-27daa250db"
                  />
                ) : (
                  <Building2 size={22} />
                )}
              </span>
              <span>
                Company logo
                <span
                  className={"admin-static-eb2cdaa55e block font-regular text-muted"}

                >
                  JPEG, PNG or WebP · up to 2 MB
                </span>
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                aria-label="Upload company logo"
                onChange={(event) => setLogo(event.target.files?.[0] ?? null)}
                className="admin-static-d0d3fd625a"
              />
              <Upload size={15} />
            </label>
            <Field
              label="Company name"
              name="name"
              value={draft.name}
              onChange={changeField}
              required
              maxLength={120}
            />
            <Field
              label="Company code"
              name="code"
              value={draft.code}
              onChange={changeField}
              required
              maxLength={32}
              pattern="[A-Za-z0-9_-]+"
              placeholder="e.g. ACME"
            />
            <Field
              label="Industry"
              name="industry"
              value={draft.industry ?? ""}
              onChange={changeField}
              required
              maxLength={120}
            />
            <Field
              label="Company website"
              name="website"
              value={draft.website ?? ""}
              onChange={changeField}
              type="url"
              placeholder="https://example.com"
            />
            <Field
              label="Primary contact name"
              name="primaryContactName"
              value={draft.primaryContactName ?? ""}
              onChange={changeField}
              required
              maxLength={120}
            />
            <Field
              label="Primary contact email"
              name="primaryContactEmail"
              value={draft.primaryContactEmail ?? ""}
              onChange={changeField}
              required
              type="email"
              maxLength={254}
            />
            <Field
              label="Company phone number (Corporate login)"
              name="primaryContactPhone"
              value={draft.primaryContactPhone ?? ""}
              onChange={changeField}
              required
              type="tel"
              pattern={INDIAN_PHONE_PATTERN}
              title={INDIAN_PHONE_TITLE}
              hint="10-digit Indian mobile number for Corporate Super Admin SMS OTP login."
              maxLength={24}
              placeholder="+91 98765 43210"
            />
            <Field
              label="Corporate portal password"
              name="portalAdminPassword"
              value={draft.portalAdminPassword ?? ""}
              onChange={changeField}
              type="password"
              hint="Optional initial password (minimum 8 characters) for Corporate Super Admin login."
              maxLength={128}
              placeholder="Minimum 8 characters"
            />
            <Field
              label="Registered office address"
              name="registeredAddress"
              value={draft.registeredAddress ?? ""}
              onChange={changeField}
              placeholder="Building, Street, Area"
              maxLength={250}
            />
            <Field
              label="City"
              name="city"
              value={draft.city ?? ""}
              onChange={changeField}
              required
              maxLength={100}
            />
            <Field
              label="State"
              name="state"
              value={draft.state ?? ""}
              onChange={changeField}
              required
              maxLength={100}
            />
            <Field
              label="PIN code"
              name="pinCode"
              value={draft.pinCode ?? ""}
              onChange={changeField}
              required
              maxLength={12}
            />
            <Field
              label="Country"
              name="country"
              value={draft.country ?? ""}
              onChange={changeField}
              required
              maxLength={100}
            />
          </div>
        </section>

        <section>
          <SectionTitle
            title="Legal & tax details"
            description="GSTIN and CIN are optional and validated when provided."
          />
          <div
            className={"admin-static-c6b8f6f1d5 grid"}

          >
            <Field
              label="Legal business name"
              name="legalEntityName"
              value={draft.legalEntityName}
              onChange={changeField}
              required
              maxLength={180}
            />
            <Field
              label="GSTIN"
              name="gstin"
              value={draft.gstin ?? ""}
              onChange={changeField}
              pattern="[0-9]{2}[A-Za-z]{5}[0-9]{4}[A-Za-z][A-Za-z0-9]Z[A-Za-z0-9]"
              maxLength={15}
              placeholder="Optional"
            />
            <Field
              label="CIN / registration number"
              name="cin"
              value={draft.cin ?? ""}
              onChange={changeField}
              pattern="[LUlu][0-9]{5}[A-Za-z]{2}[0-9]{4}[A-Za-z]{3}[0-9]{6}"
              maxLength={21}
              placeholder="Optional"
            />
            <label
              className={"admin-static-d3dff8f3c5 flex items-center text-secondary"}

            >
              <input
                type="checkbox"
                checked={Boolean(draft.billingSameAsRegistered)}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    billingSameAsRegistered: event.target.checked,
                  }))
                }
              />
              Billing address is the same as the registered address
            </label>
            {!draft.billingSameAsRegistered && (
              <div className="admin-static-75be3216d0">
                <Field
                  label="Billing address"
                  name="billingAddress"
                  value={draft.billingAddress ?? ""}
                  onChange={changeField}
                  required
                  multiline
                  maxLength={500}
                />
              </div>
            )}
          </div>
        </section>
      </form>
      )}
    </Drawer>
  );
}

function SectionTitle({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="admin-static-b56987dbcb">
      <h3 className={"admin-static-226444d366 m-0 text-primary"} >
        {title}
      </h3>
      <p className={"admin-static-d5bd60850c text-muted"} >
        {description}
      </p>
    </div>
  );
}
