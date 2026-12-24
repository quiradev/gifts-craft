import { useEffect } from 'react';
import { useI18n } from '../i18n';

/** Aviso de cambios sin guardar antes de cerrar o salir. */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title?: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open, onCancel]);
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-secondary/50 p-4 sm:items-center"
      role="presentation"
      onClick={(event) => {
        event.stopPropagation();
        onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-discard-title"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-sm rounded-3xl border border-border bg-surface p-5 shadow-[0_12px_32px_rgba(27,42,47,.18)]"
      >
        <h2 id="confirm-discard-title" className="font-display text-lg font-bold">
          {title ?? t('common.unsavedTitle')}
        </h2>
        <p className="mt-2 text-sm text-muted">{message ?? t('common.unsavedMessage')}</p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="touch-target rounded-xl border border-border px-4 text-sm font-semibold text-muted hover:text-secondary"
          >
            {cancelLabel ?? t('common.keepEditing')}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="touch-target rounded-xl bg-danger px-4 text-sm font-semibold text-surface"
          >
            {confirmLabel ?? t('common.discardChanges')}
          </button>
        </div>
      </div>
    </div>
  );
}
