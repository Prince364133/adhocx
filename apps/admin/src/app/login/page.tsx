"use client";

import React, { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Lock,
  Mail,
  Eye,
  EyeOff,
  ShieldCheck,
  AlertCircle,
  ArrowRight,
  Loader2,
} from "lucide-react";
import { AdhocxBrandLogo } from "../../components/AdhocxBrandLogo";
import {
  adminApi,
  setAdminSession,
  getStoredAdminToken,
} from "../../lib/api/client";
import { Button, Form, Input } from "../../components/common";

function AdminLoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectUrl = searchParams.get("redirect") || "/dashboard";

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // If already authenticated, redirect straight to target
  useEffect(() => {
    const token = getStoredAdminToken();
    if (token) {
      router.replace(redirectUrl);
    }
  }, [router, redirectUrl]);

  const performLogin = async (idVal: string, pwVal: string) => {
    if (!idVal.trim() || !pwVal) {
      setErrorMessage("Please enter both your Admin ID and Password");
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const response = await adminApi.loginAdmin({
        identifier: idVal.trim(),
        password: pwVal,
      });

      if (!response || !response.accessToken) {
        throw new Error(
          "Authentication succeeded but no authorization token was received.",
        );
      }

      // Establish secure local session & sync cookie for server-side middleware
      setAdminSession(
        response.accessToken,
        response.user,
        response.refreshToken,
      );

      // Navigate to destination
      router.replace(redirectUrl);
    } catch (err: any) {
      const status = err?.status || err?.statusCode;
      const msg = err?.message || "";
      if (
        msg === "Failed to fetch" ||
        err?.name === "TypeError" ||
        msg.includes("Failed to fetch") ||
        msg.includes("NetworkError")
      ) {
        setErrorMessage(
          "Unable to reach the API server. Please check your connection.",
        );
      } else if (status === 401) {
        setErrorMessage(
          "Invalid Admin ID or Password. Please check your credentials.",
        );
      } else if (status === 403) {
        setErrorMessage(
          "Access Denied: This account lacks administrative privileges.",
        );
      } else {
        setErrorMessage(
          msg || "Failed to authenticate. Please verify server connectivity.",
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await performLogin(identifier, password);
  };

  return (
    <main
      className={"admin-static-b7cdee7886 flex items-center justify-center p-6 relative overflow-hidden"}

    >
      {/* Decorative background glow accents */}
      <div
        aria-hidden="true"
        className={"admin-static-22eb86e6ec absolute rounded-full pointer-events-none"}

      />
      <div
        aria-hidden="true"
        className={"admin-static-1aa41d4ede absolute rounded-full pointer-events-none"}

      />

      <div
        className={"admin-static-fec6190d33 animate-fade-in w-full bg-surface rounded-xl border shadow-elevated relative"}

      >
        {/* Header & Logo */}
        <div className={"admin-static-1feeb98615 text-center"} >
          <div className="inline-flex justify-center mb-4">
            <AdhocxBrandLogo size={40} subtitle="Control Portal" />
          </div>
          <h1
            className={"admin-static-ed01420d39 font-bold text-primary"}

          >
            Administrative Sign In
          </h1>
          <p
            className={"admin-static-e838da691d text-base text-secondary m-0"}

          >
            Enter your authorized administrative ID and password to access
            operations.
          </p>
        </div>

        {/* Error Alert Box */}
        {errorMessage && (
          <div
            id="login-error-alert"
            role="alert"
            className={"admin-static-7f4954fa3b flex items-start mb-6 text-body-lg"}

          >
            <AlertCircle
              size={17}
              className="admin-static-186ea76ca5"
            />
            <span className="font-medium">{errorMessage}</span>
          </div>
        )}

        {/* Credentials Form */}
        <Form
          onSubmit={handleSubmit}
          className="admin-static-e7baa2eff0"
        >
          {/* Admin ID / Email */}
          <div>
            <label
              htmlFor="admin-identifier"
              className={"admin-static-a3f19c52e7 block font-bold text-body-sm mb-snug"}

            >
              Admin ID or Email
            </label>
            <div className="relative">
              <div
                className={"admin-static-6f5800c95b absolute center-y flex items-center pointer-events-none top-1/2"}

              >
                <Mail size={17} />
              </div>
              <Input
                id="admin-identifier"
                type="text"
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="admin@adhocx.com or Admin ID"
                required
                disabled={isLoading}
                className={"admin-static-8888c47b26 w-full box-border text-body-xl"}
                wrapperClassName="m-0"

                onFocus={(e) => {
                  e.currentTarget.style.borderColor = "var(--border-focus)";
                  e.currentTarget.style.boxShadow =
                    "0 0 0 3px rgba(var(--brand-primary-rgb), 0.12)";
                }}
                onBlur={(e) => {
                  e.currentTarget.style.borderColor = "var(--border, #E2E8F0)";
                  e.currentTarget.style.boxShadow = "none";
                }}
              />
            </div>
          </div>

          {/* Admin Password */}
          <div>
            <div className="flex justify-between items-center mb-snug">
              <label
                htmlFor="admin-password"
                className={"admin-static-a3f19c52e7 font-bold text-body-sm"}

              >
                Admin Password
              </label>
            </div>
            <div className="relative">
              <div
                className={"admin-static-6f5800c95b absolute center-y flex items-center pointer-events-none top-1/2"}

              >
                <Lock size={17} />
              </div>
              <Input
                id="admin-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                required
                disabled={isLoading}
                className={"admin-static-d726b081dd w-full box-border text-body-xl"}
                wrapperClassName="m-0"

                onFocus={(e) => {
                  e.currentTarget.style.borderColor = "var(--border-focus)";
                  e.currentTarget.style.boxShadow =
                    "0 0 0 3px rgba(var(--brand-primary-rgb), 0.12)";
                }}
                onBlur={(e) => {
                  e.currentTarget.style.borderColor = "var(--border, #E2E8F0)";
                  e.currentTarget.style.boxShadow = "none";
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                id="toggle-password-visibility"
                onClick={() => setShowPassword(!showPassword)}
                tabIndex={-1}
                title={showPassword ? "Hide password" : "Show password"}
                className={"admin-static-75accbfc64 absolute center-y bg-transparent border-0 cursor-pointer p-1 flex items-center right-3 top-1/2"}

              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </Button>
            </div>
          </div>

          {/* Primary Submit Button */}
          <Button
            type="submit"
            variant="primary"
            size="md"
            fullWidth
            id="admin-login-submit-btn"
            disabled={isLoading}
            className={"admin-static-392c650857 btn btn-primary flex items-center justify-center w-full rounded-md bg-brand text-md font-semibold mt-tight gap-snug"}
            style={{cursor: isLoading ? "not-allowed" : "pointer", opacity: isLoading ? 0.72 : 1}}
          >
            {isLoading ? (
              <>
                <Loader2 size={18} className="spin-animation" />
                <span>Verifying Server Credentials...</span>
              </>
            ) : (
              <>
                <span>Sign In to Control Portal</span>
                <ArrowRight size={17} />
              </>
            )}
          </Button>
        </Form>

        {/* Security Badge Footer */}
        <div
          className={"admin-static-4bc69ec288 pt-5 flex items-center justify-center text-sm font-semibold gap-snug"}

        >
          <ShieldCheck size={15} color="#16A34A" />
          <span>Protected Administrative Portal • Server-Side Enforced</span>
        </div>
      </div>
    </main>
  );
}

export default function AdminLoginPage() {
  return (
    <Suspense
      fallback={
        <div
          className="admin-static-df730bcf40"
        />
      }
    >
      <AdminLoginForm />
    </Suspense>
  );
}
