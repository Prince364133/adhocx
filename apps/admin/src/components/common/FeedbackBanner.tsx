"use client";

import React, { useEffect } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from "lucide-react";

export type BannerTone = "success" | "error" | "warning" | "info";

export interface FeedbackBannerProps {
  type: BannerTone;
  title?: string;
  message: string;
  onDismiss?: () => void;
  autoDismissMs?: number;
  action?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}

const TONE_MAP: Record<
  BannerTone,
  {
    icon: React.ReactNode;
  }
> = {
  success: {
    icon: <CheckCircle2 size={16} />,
  },
  error: {
    icon: <AlertCircle size={16} />,
  },
  warning: {
    icon: <AlertTriangle size={16} />,
  },
  info: {
    icon: <Info size={16} />,
  },
};

export const FeedbackBanner: React.FC<FeedbackBannerProps> = ({
  type,
  title,
  message,
  onDismiss,
  autoDismissMs,
  action,
  className = "",
  style = {},
}) => {
  useEffect(() => {
    if (!autoDismissMs || !onDismiss) return;
    const t = setTimeout(onDismiss, autoDismissMs);
    return () => clearTimeout(t);
  }, [autoDismissMs, onDismiss, message, type]);

  const tone = TONE_MAP[type];

  return (
    <div
      role={type === "error" ? "alert" : "status"}
      className={`feedback-banner feedback-banner--${type} animate-banner ${className}`}
      style={style}
    >
      <div
        className={"admin-static-50720645e8 flex items-start min-w-0 flex-1"}

      >
        <span
          className={"admin-static-94e4fbc11b inline-flex flex-shrink-0"}

        >
          {tone.icon}
        </span>
        <div className={"admin-static-e838da691d min-w-0"} >
          {title && (
            <div className={"admin-static-115854ded5 font-bold"} >
              {title}
            </div>
          )}
          <div className="font-medium">{message}</div>
        </div>
      </div>

      <div className="flex items-center gap-2 flex-shrink-0">
        {action}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notification"
            className={"admin-static-fc048d3f18 bg-transparent border-0 cursor-pointer rounded-xs inline-flex items-center justify-center"}

          >
            <X size={15} />
          </button>
        )}
      </div>
    </div>
  );
};
