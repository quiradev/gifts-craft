import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

/** What the keyboard can land on: the panel's own tabbables, never a `tabindex="-1"` node. */
const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * One implementation of the `aria-modal` promise, shared by `Sheet` and the reveal overlay.
 *
 * While `open` is true the panel owns the keyboard: `Tab` and `Shift+Tab` wrap at its edges, a
 * focus that lands outside is pulled back in (so nothing can park the caret behind the panel),
 * and `Escape` closes. On open the focus goes to the first field, else to the first tabbable,
 * else to the panel itself — the last case only works if the panel carries `tabIndex={-1}`, and
 * it is what keeps the focus from staying behind a panel that has no controls yet.
 *
 * On close the focus goes back to whatever had it when the panel opened.
 */
export function useFocusTrap(
  panel: RefObject<HTMLElement | null>,
  open: boolean,
  onClose: () => void,
): void {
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
      Array.from(root.querySelectorAll<HTMLElement>(TABBABLE)).filter(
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

    // The trap is only real if nothing else can park the caret behind the panel either.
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
  }, [open, panel]);
}
