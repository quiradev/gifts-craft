import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import type { IconName } from './Icon';

/**
 * A floating menu behind one icon button — the `⋮` on a member row, and whatever else stops
 * fitting on a phone.
 *
 * It is a *popover*, not a `<select>`: the panel is portalled to `<body>` and positioned from
 * the button's measured rectangle, so it escapes the card's rounded box and the tab bar's
 * scroll container instead of being clipped by them, and it flips above the button when there
 * is no room below. That is the whole reason it is not a CSS-only dropdown: a row near the
 * bottom of the screen is the normal case on a phone.
 *
 * Keyboard and screen readers get the real thing: `aria-haspopup`/`aria-expanded` on the
 * trigger, `role="menu"` + `role="menuitem"` in the panel, focus moves to the first item when
 * it opens, ArrowUp/ArrowDown walk the items, Escape (or Tab, or a click outside, or scrolling)
 * closes it and hands the focus back to the trigger. `touch-target` keeps every row at 44px.
 *
 * The portal means the component has to be mounted in the browser only; it is, React renders
 * nothing before `document` exists in this app (no SSR), and `open` starts false.
 */
export type MenuItem = {
  id: string;
  label: string;
  icon: IconName;
  tone?: 'danger';
  onSelect: () => void;
};

const PANEL_WIDTH = 232;
const ITEM_HEIGHT = 44;
const PANEL_PADDING = 6;
const GAP = 6;
const VIEWPORT_MARGIN = 8;

export function Menu({
  label,
  items,
  /** Visual tone of the trigger: a destructive menu says so before it is opened. */
  tone = 'muted',
}: {
  label: string;
  items: MenuItem[];
  tone?: 'muted' | 'danger';
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const close = (refocus = true) => {
    setOpen(false);
    setPosition(null);
    if (refocus) trigger.current?.focus();
  };

  /** Measured once per open: below the trigger, flipped up when the menu would leave the screen. */
  const place = () => {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return;
    const height = items.length * ITEM_HEIGHT + PANEL_PADDING * 2;
    const left = Math.min(
      Math.max(VIEWPORT_MARGIN, rect.right - PANEL_WIDTH),
      window.innerWidth - PANEL_WIDTH - VIEWPORT_MARGIN,
    );
    const below = rect.bottom + GAP;
    const top =
      below + height > window.innerHeight - VIEWPORT_MARGIN
        ? Math.max(VIEWPORT_MARGIN, rect.top - height - GAP)
        : below;
    setPosition({ top, left });
  };

  useEffect(() => {
    if (!open) return;
    const first = panel.current?.querySelector<HTMLButtonElement>('[role="menuitem"]');
    first?.focus();

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (panel.current?.contains(target) || trigger.current?.contains(target)) return;
      close(false);
    };
    // A menu pinned to a rectangle that scrolls away is a lie: close it rather than chase.
    const onScroll = () => close(false);
    const onResize = () => close(false);

    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === 'Tab') {
      close(false);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const nodes = [...(panel.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    if (nodes.length === 0) return;
    const current = nodes.findIndex((node) => node === document.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const next = (current + step + nodes.length) % nodes.length;
    nodes[next]?.focus();
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => {
          if (open) {
            close(false);
            return;
          }
          place();
          setOpen(true);
        }}
        className={`touch-target grid size-9 shrink-0 place-items-center rounded-full border ${
          tone === 'danger'
            ? 'border-danger/40 text-danger hover:border-danger'
            : 'border-border text-muted hover:border-secondary hover:text-secondary'
        }`}
      >
        <Icon name="more_vert" size={20} />
      </button>

      {open && position
        ? createPortal(
            <div
              ref={panel}
              role="menu"
              aria-label={label}
              onKeyDown={onKeyDown}
              style={{ top: position.top, left: position.left, width: PANEL_WIDTH }}
              className="fixed z-[60] rounded-2xl border border-border bg-surface p-1.5 shadow-[0_12px_32px_rgba(27,42,47,.18)]"
            >
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    close(false);
                    item.onSelect();
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 text-left text-sm font-medium ${
                    item.tone === 'danger' ? 'text-danger hover:bg-primary-soft' : 'text-secondary hover:bg-neutral'
                  }`}
                  style={{ height: ITEM_HEIGHT }}
                >
                  <Icon name={item.icon} size={18} />
                  <span className="min-w-0 flex-1">{item.label}</span>
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
