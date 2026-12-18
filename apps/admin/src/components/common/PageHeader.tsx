"use client";

import React from "react";
import Link from "next/link";
import { ArrowLeft, ChevronRight } from "lucide-react";

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  breadcrumbs?: BreadcrumbItem[];
  liveStatus?: string;
  liveTone?: "success" | "purple" | "warning" | "info" | "neutral";
  backHref?: string;
  backLabel?: string;
  onBack?: () => void;
  actions?: React.ReactNode;
  style?: React.CSSProperties;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  breadcrumbs,
  liveStatus,
  liveTone = "purple",
  backHref,
  backLabel = "Back",
  onBack,
  actions,
  style = {},
}) => {
  return (
    <div
      className="admin-page-header"
      style={style}
    >
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav
          aria-label="Breadcrumb"
          className={"admin-static-48b783bb7b flex items-center text-caption text-muted font-medium"}

        >
          {breadcrumbs.map((crumb, idx) => (
            <React.Fragment key={idx}>
              {idx > 0 && <ChevronRight size={12} />}
              {crumb.href ? (
                <Link
                  href={crumb.href}
                  className="admin-static-9c07d03530"
                >
                  {crumb.label}
                </Link>
              ) : (
                <span className="text-primary font-semibold">
                  {crumb.label}
                </span>
              )}
            </React.Fragment>
          ))}
        </nav>
      )}

      <div className="page-header-content flex justify-between items-start gap-4 flex-wrap">
        <div className={"admin-static-b46b96af8e page-header-main min-w-0"} >
          <div className="page-header-title-row flex items-center gap-medium flex-wrap">
            {backHref ? (
              <Link
                href={backHref}
                className="admin-static-ec6474dfb1"
              >
                <ArrowLeft size={13} />
                <span>{backLabel}</span>
              </Link>
            ) : onBack ? (
              <button
                type="button"
                onClick={onBack}
                className={"admin-static-a1ff3dbde5 inline-flex items-center rounded-md border bg-surface text-secondary text-control font-semibold cursor-pointer"}

              >
                <ArrowLeft size={13} />
                <span>{backLabel}</span>
              </button>
            ) : null}

            <h1 className="page-title">{title}</h1>

            {liveStatus && (
              <span
                className={`admin-static-ce45b8ca1f page-header-live-status page-header-live-status--${liveTone} inline-flex items-center rounded-full font-semibold whitespace-nowrap`}
              >
                <span
                  className={`admin-static-f06f8ef56f pulse-dot ${liveTone === "neutral" ? "neutral" : liveTone}`}

                />
                <span>{liveStatus}</span>
              </span>
            )}
          </div>

          {subtitle && <p className="page-subtitle">{subtitle}</p>}
        </div>

        {actions && (
          <div className="page-header-actions flex items-center gap-2 flex-wrap flex-shrink-0">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
};
