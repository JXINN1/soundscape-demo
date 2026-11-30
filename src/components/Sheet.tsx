"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "./ui";

/**
 * Modal sheet on the native <dialog> element: focus moves into the dialog, Tab stays inside, Escape closes,
 * and focus returns to the opener on close. Bottom sheet on phones, centered dialog on larger screens.
 */
export function Sheet({
  open,
  onClose,
  label,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      opener.current = document.activeElement;
      d.showModal();
      d.scrollTop = 0;
    } else if (!open && d.open) {
      d.close();
      (opener.current as HTMLElement | null)?.focus?.();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="sheet"
      style={wide ? { width: "min(760px, calc(100% - 24px))" } : undefined}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose(); // backdrop click
      }}
    >
      {open && (
        <>
          <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-surface px-5 py-3">
            <span className="eyebrow">{label}</span>
            <button type="button" onClick={onClose} aria-label="Close" className="grid h-10 w-10 place-items-center rounded-full hover:bg-soft">
              <Icon name="close" className="h-5 w-5" />
            </button>
          </div>
          <div className="grid gap-4 px-5 pb-[calc(20px+var(--safe-bottom))] pt-5">{children}</div>
        </>
      )}
    </dialog>
  );
}
