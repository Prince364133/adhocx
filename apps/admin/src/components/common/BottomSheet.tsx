'use client';

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { acquireScrollLock } from './scrollLock';

export interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxHeight?: string;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  closeOnBackdrop?: boolean;
}

const EXIT_DURATION_MS = 200;

export const BottomSheet: React.FC<BottomSheetProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxHeight = '88vh',
  icon,
  badge,
  closeOnBackdrop = true,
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
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEsc);
    const releaseScroll = acquireScrollLock();
    return () => {
      document.removeEventListener('keydown', handleEsc);
      releaseScroll();
    };
  }, [isOpen, onClose]);

  if (!rendered) return null;

  return (
    <div
      className="admin-static-877874ecf3" style={{opacity: closing ? 0 : 1, transition: `opacity ${EXIT_DURATION_MS}ms ease-out`}}
      onClick={() => {
        if (closeOnBackdrop) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="admin-static-b8547df554" style={{maxHeight, transform: closing ? 'translateY(100%)' : 'translateY(0)', transition: `transform ${EXIT_DURATION_MS}ms cubic-bezier(0.16, 1, 0.3, 1)`}}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag Pill Handle */}
        <div className="admin-static-9ee13f20a4">
          <div
            className="admin-static-4e21d852ac"
          />
        </div>

        {/* Header */}
        <div
          className="admin-static-194c1696bc"
        >
          <div className="admin-static-070296a5df">
            {icon && (
              <div
                className="admin-static-8214bcc219"
              >
                {icon}
              </div>
            )}
            <div>
              <div className="admin-static-62d18a3e1f">
                <h3 className="admin-static-3b439922ba">
                  {title}
                </h3>
                {badge}
              </div>
              {subtitle && (
                <p className="admin-static-f52c80e267">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="Close sheet"
            className="admin-static-4ce32b1ac8"
          >
            <X size={20} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div
          className="admin-static-dfa7b2945f"
        >
          {children}
        </div>

        {/* Optional Footer */}
        {footer && (
          <div
            className="admin-static-cbe156cb06"
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
