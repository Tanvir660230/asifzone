"use client";

import { type ReactNode, useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { IconButton } from "./icon-button";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** One line under the title explaining what the dialog is for. */
  description?: ReactNode;
  children: ReactNode;
  /** Action row pinned under the content (Cancel / Save). */
  footer?: ReactNode;
  widthClassName?: string;
}

/** Centered dialog: focus-trapped, Escape closes, scroll-locked, labelled by its title. */
export function Modal({ open, onClose, title, description, children, footer, widthClassName = "max-w-2xl" }: ModalProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: open, onEscape: onClose });
  // Portalled to <body>, like Drawer and Popover: a dialog opened from inside the sticky toolbar (whose backdrop blur
  // makes it the containing block for `fixed` children) would otherwise be clipped to the toolbar. Rendered after mount,
  // since document.body doesn't exist during the server render.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (!open || !mounted) return null;

  return createPortal(
    // No backdrop-click-to-close, unlike Drawer — Modal content is almost always an unsaved form,
    // and a stray click just outside the panel shouldn't discard it.
    // ui-modal-*: in the Store Console a phone gets this as a bottom sheet (globals.css), the way iOS presents a form.
    <div className="ui-overlay ui-modal-overlay fixed inset-0 z-overlay flex items-start justify-center overflow-y-auto p-4 pt-16 animate-fade-in">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={cn(
          "ui-modal-panel w-full animate-modal-in rounded-2xl border border-[color:var(--glass-edge)] bg-surface shadow-glass-lg ring-1 ring-ink-900/[0.04]",
          widthClassName,
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line-subtle px-6 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="font-display text-lg tracking-tight text-fg">
              <UiText>{title}</UiText>
            </h2>
            {description && (
              <p id={descriptionId} className="mt-0.5 text-sm text-fg-muted">
                <UiText>{description}</UiText>
              </p>
            )}
          </div>
          <IconButton aria-label="Close" size="sm" onClick={onClose} className="-mr-1.5 mt-0.5">
            <X size={18} />
          </IconButton>
        </div>
        <div className="ui-modal-body px-6 py-5">{children}</div>
        {footer && <div className="ui-modal-footer flex flex-wrap justify-end gap-2 border-t border-line-subtle px-6 py-4">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
