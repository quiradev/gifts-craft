import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../i18n';

/** What the keyboard can land on: the panel's own tabbables, never a `tabindex="-1"` node. */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Bottom sheet on phones, centred dialog from `sm` up.
 *
 * `aria-modal` is a promise to the screen reader: nothing outside the panel is reachable. So the
 * panel holds the focus (Tab and Shift+Tab wrap at its edges, a stray focus is pulled back in),
 * Escape closes it, and closing returns the focus to whatever opened it. No library: the trap is
 * the effect below.
 */
export function Sheet({
  open,
  title,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const headingId = useId();
  const { t } = useI18n();

  // Read through a ref: a re-render of the parent must not tear the trap down and lose the focus.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const root = panel.current;
    if (!root) return;
    // Captured before the panel joins the tab order: this is where the focus goes back to.
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const reachable = () =>
      Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (element) => element.getClientRects().length > 0,
      );

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close.current();
        return;
      }
      if (event.key !== 'Tab') return;

      const items = reachable();
      const first = items[0] ?? root;
      const last = items[items.length - 1] ?? root;
      const active = document.activeElement;

      // A focus outside the panel (it should not happen) restarts from the edge it came in on.
      const outside = !(active instanceof Node) || !root.contains(active);
      const atEdge = active === root || (event.shiftKey ? active === first : active === last);
      if (!outside && !atEdge) return;

      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    };

    // The trap is only real if nothing else can park the caret behind the sheet either.
    const onFocusIn = (event: FocusEvent) => {
      if (event.target instanceof Node && !root.contains(event.target)) {
        (reachable()[0] ?? root).focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', onFocusIn);

    // A form asks for its first field; a dialog with no fields starts on its own close button.
    const items = reachable();
    (items.find((element) => element.matches('input, textarea, select')) ?? items[0] ?? root).focus();

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', onFocusIn);
      trigger?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-secondary/40 sm:items-center sm:p-6"
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        className="max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl border border-border bg-surface p-5 shadow-[0_12px_32px_rgba(27,42,47,.12)] sm:max-w-lg sm:rounded-3xl"
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 id={headingId} className="font-display text-lg font-bold">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="touch-target -mr-2 -mt-1 grid size-9 place-items-center rounded-full text-muted hover:text-secondary"
          >
            ✕
          </button>
        </div>
        {children}
        {footer ? <div className="mt-5 flex gap-2">{footer}</div> : null}
      </div>
    </div>
  );
}

export const inputClass =
  'touch-target w-full rounded-xl border border-border bg-surface px-3 focus:border-secondary focus:outline-none';
