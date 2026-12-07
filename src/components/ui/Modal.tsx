import React, { useEffect, useId, useState } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  maxWidthClass?: string;
  children: React.ReactNode;
}

const MODAL_SIZE_CLASS: Record<NonNullable<ModalProps['size']>, string> = {
  sm: 'max-w-md',
  md: 'max-w-2xl',
  lg: 'max-w-3xl',
  xl: 'max-w-5xl',
};

// Lightweight module-level stack so nested modals (e.g., quick patient inside appointment modal)
// handle Escape strictly for the topmost dialog and maintain deterministic z-index layering.
const activeModalStack: string[] = [];

export function getActiveModalStackDepth(): number {
  return activeModalStack.length;
}

export function isTopmostModalId(id: string): boolean {
  return activeModalStack.length > 0 && activeModalStack[activeModalStack.length - 1] === id;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  size,
  maxWidthClass,
  children,
}: ModalProps) {
  const modalId = useId();
  const titleId = `${modalId}-title`;
  const [stackDepth, setStackDepth] = useState(0);
  const resolvedMaxWidth = maxWidthClass ?? (size ? MODAL_SIZE_CLASS[size] : 'max-w-2xl');

  useEffect(() => {
    if (!open) return;
    if (!activeModalStack.includes(modalId)) {
      activeModalStack.push(modalId);
    }
    setStackDepth(Math.max(0, activeModalStack.indexOf(modalId)));

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && isTopmostModalId(modalId)) {
        e.stopPropagation();
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      const idx = activeModalStack.indexOf(modalId);
      if (idx !== -1) {
        activeModalStack.splice(idx, 1);
      }
    };
  }, [open, onClose, modalId]);

  if (!open) return null;

  const zIndex = 50 + stackDepth * 10;

  return (
    <div
      className="fixed inset-0 flex items-center justify-center p-2.5 sm:p-4 bg-[#142D40]/45 backdrop-blur-[1px]"
      style={{ zIndex }}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-modal-depth={stackDepth}
    >
      <div
        className={`w-full ${resolvedMaxWidth} bg-white rounded-xl border border-slate-200 shadow-lg flex flex-col max-h-[92dvh] sm:max-h-[90vh]`}
      >
        <div className="flex items-start justify-between gap-3 sm:gap-4 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 shrink-0">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold text-[#172B3A]">
              {title}
            </h2>
            {subtitle && <p className="text-xs text-[#64748B] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela"
            className="p-1.5 rounded-lg text-[#64748B] hover:text-[#172B3A] hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-[#24677D] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 sm:p-6 overflow-y-auto overscroll-contain">{children}</div>
      </div>
    </div>
  );
}
