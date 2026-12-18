"use client";

import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { acquireScrollLock } from "./common/scrollLock";

export type ModalSize = "sm" | "md" | "lg" | "xl";
export type ModalVariant =
  "default" | "danger" | "warning" | "success" | "info";

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: string;
  size?: ModalSize;
  icon?: React.ReactNode;
  variant?: ModalVariant;
  closeOnBackdrop?: boolean;
  hideCloseButton?: boolean;
}

const EXIT_DURATION_MS = 160;

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxWidth,
  size = "md",
  icon,
  variant = "default",
  closeOnBackdrop = true,
  hideCloseButton = false,
}) => {
  const [rendered, setRendered] = useState(isOpen);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setRendered(true);
      setClosing(false);
      return;
    }
    if (rendered) {
      setClosing(true);
      const timer = setTimeout(() => {
        setRendered(false);
        setClosing(false);
      }, EXIT_DURATION_MS);
      return () => clearTimeout(timer);
    }
  }, [isOpen, rendered]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handleEsc, true);
    const releaseScroll = acquireScrollLock();
    return () => {
      window.removeEventListener("keydown", handleEsc, true);
      releaseScroll();
    };
  }, [isOpen, onClose]);

  if (!rendered) return null;

  return (
    <div
      className={`modal-overlay${closing ? " is-closing" : ""}`}
      onClick={() => {
        if (closeOnBackdrop) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`modal-content modal-${size} modal-content--${variant}${closing ? " is-closing" : ""}`}
        style={maxWidth ? { maxWidth } : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-heading flex items-start min-w-0">
            {icon && (
              <div className="modal-heading-icon flex-shrink-0 flex items-center">
                {icon}
              </div>
            )}
            <div className="min-w-0">
              <h3 className="modal-title">{title}</h3>
              {subtitle && (
                <p className="modal-subtitle text-secondary">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          {!hideCloseButton && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="modal-close-btn"
            >
              <X size={15} />
            </button>
          )}
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
};
