"use client";

import React, { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { ToastProvider } from './common/ToastProvider';
import { AdhocxBrandLogo } from './AdhocxBrandLogo';
import {
  ApiError,
  adminApi,
  getStoredAdminToken,
  clearAdminSession,
  setAdminSession,
  getStoredAdminRefreshToken,
} from "../lib/api/client";
import { Loader2 } from "lucide-react";

export const AdminShell: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const pathname = usePathname();
  const isLoginPage = pathname === "/login";

  const [isVerifying, setIsVerifying] = useState(!isLoginPage);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleGoToLogin = () => {
    clearAdminSession();
    window.location.href = `/login?redirect=${encodeURIComponent(pathname)}`;
  };

  const checkSession = useCallback(async () => {
    const token = getStoredAdminToken();
    if (!token) {
      clearAdminSession();
      const redirect = encodeURIComponent(pathname);
      window.location.replace(`/login?redirect=${redirect}`);
      return;
    }

    try {
      const response = await adminApi.verifyAdminSession();
      // Update localStorage with fresh user data from the server
      // This ensures Header and Sidebar display the correct user info on page reload
      if (response?.user) {
        const refreshToken = getStoredAdminRefreshToken();
        setAdminSession(token, response.user, refreshToken || undefined);
      }
      setIsVerifying(false);
      setErrorMessage(null);
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        clearAdminSession();
        const redirect = encodeURIComponent(pathname);
        window.location.replace(`/login?redirect=${redirect}`);
        return;
      }

      setIsVerifying(false);
      setErrorMessage(
        error instanceof Error
          ? `Unable to verify your admin session: ${error.message}`
          : 'Unable to verify your admin session. Check the API connection and retry.'
      );
    }
  }, [pathname]);

  const retryVerification = useCallback(() => {
    setErrorMessage(null);
    setIsVerifying(true);
    void checkSession();
  }, [checkSession]);

  useEffect(() => {
    // If on the login page, no shell authentication verification is needed
    if (isLoginPage) {
      setIsVerifying(false);
      return;
    }

    void checkSession();

    // Safety timeout to prevent getting permanently stuck if backend is slow
    const timeout = setTimeout(() => {
      setIsVerifying((prev) => {
        if (prev) {
          setErrorMessage(
            "Session verification is taking longer than expected. The API server may be restarting or unreachable.",
          );
        }
        return prev;
      });
    }, 4500);

    return () => {
      clearTimeout(timeout);
    };
  }, [checkSession, isLoginPage]);

  // If on login route, render standalone login screen without sidebar & header
  if (isLoginPage) {
    return <>{children}</>;
  }

  // When verifying protected routes, show secure loading gate to prevent UI flashing
  if (isVerifying) {
    return (
      <div
        className={"admin-static-94429238d8 flex flex-col items-center justify-center gap-5 bg-base text-primary p-6"}

      >
        <div className="admin-static-6b28ecd966">
          <AdhocxBrandLogo size={44} subtitle="Control Portal" />
        </div>

        {!errorMessage ? (
          <div
            className={"admin-static-1a6962d311 flex items-center bg-surface rounded-full border shadow-sm text-body text-secondary font-semibold"}

          >
            <Loader2
              size={16}
              className="spin-animation"
              color="var(--text-brand)"
            />
            <span>Verifying Server Administrative Session...</span>
          </div>
        ) : (
          <div
            className={"admin-static-7973c1dd91 text-center bg-surface p-6 border"}

          >
            <p
              className={"admin-static-1dac370ff8 mt-0 mr-0 mb-4 ml-0 text-body-xl text-secondary"}

            >
              {errorMessage}
            </p>
            <div className="flex gap-3 justify-center">
              <button
                type="button"
                onClick={handleGoToLogin}
                className={"admin-static-444fd5a86b font-semibold text-body border-0 cursor-pointer"}

              >
                Sign In to Admin
              </button>
              <button
                type="button"
                onClick={retryVerification}
                className={"admin-static-68255cc6ec bg-transparent text-primary font-semibold text-body border cursor-pointer"}

              >
                Retry
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Authenticated layout with Sidebar & Header
  return (
    <ToastProvider>
      <div className="admin-layout">
        <Sidebar />
        <div className="admin-main">
          <Header />
          <div className="admin-content">{children}</div>
        </div>
      </div>
    </ToastProvider>
  );
};
