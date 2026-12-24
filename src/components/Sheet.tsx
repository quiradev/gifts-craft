import { useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../i18n';
import { useFocusTrap } from '../lib/useFocusTrap';
import { useUnsavedChanges } from '../lib/useUnsavedChanges';
import { ConfirmDialog } from './ConfirmDialog';
import { Icon } from './Icon';

/**
 * Bottom sheet on phones, centred dialog from `sm` up.
 *
 * `aria-modal` is a promise to the screen reader: nothing outside the panel is reachable. So the
 * panel holds the focus (Tab and Shift+Tab wrap at its edges, a stray focus is pulled back in),
 * Escape closes it, and closing returns the focus to whatever opened it. No library: the trap is
 * `useFocusTrap`, the same one the reveal overlay uses.
 */
export function Sheet({
  open,
  title,
  onClose,
  children,
  footer,
  dirty = false,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode | ((requestClose: () => void) => ReactNode);
  /** Si hay datos escritos o cambios sin guardar, pide confirmación antes de cerrar. */
  dirty?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const headingId = useId();
  const { t } = useI18n();
  const [confirmingClose, setConfirmingClose] = useState(false);

  const requestClose = () => {
    if (dirty) {
      setConfirmingClose(true);
      return;
    }
    onClose();
  };

  useUnsavedChanges(open && dirty);
  useFocusTrap(panel, open, requestClose);
  if (!open) return null;

  return (
    <>
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-secondary/40 sm:items-center sm:p-6"
      onClick={requestClose}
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
            onClick={requestClose}
            aria-label={t('common.close')}
            className="touch-target -mr-2 -mt-1 grid size-9 place-items-center rounded-full text-muted hover:text-secondary"
          >
            <Icon name="close" size={20} />
          </button>
        </div>
        {children}
        {footer ? (
          <div className="mt-5 flex gap-2">
            {typeof footer === 'function' ? footer(requestClose) : footer}
          </div>
        ) : null}
      </div>
    </div>
    <ConfirmDialog
      open={confirmingClose}
      onCancel={() => setConfirmingClose(false)}
      onConfirm={() => {
        setConfirmingClose(false);
        onClose();
      }}
    />
    </>
  );
}

export const inputClass =
  'touch-target w-full rounded-xl border border-border bg-surface px-3 focus:border-secondary focus:outline-none';
