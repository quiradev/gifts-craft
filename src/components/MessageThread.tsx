import { useState } from 'react';
import { useI18n } from '../i18n';
import { Icon } from './Icon';
import { formatMoney } from '../lib/money';
import { formatRelative } from '../lib/relativeTime';
import type { TimestampLike } from '../lib/relativeTime';

/**
 * La lista de mensajes que comparten la sala secreta y los comentarios de un regalo: burbujas
 * (ajenas a la izquierda, propias a la derecha en terracota suave), alias, hora relativa,
 * edición en línea con la etiqueta «(editado)» y borrado con confirmación rápida.
 *
 * Presentacional a propósito: quién puede editar lo decide quien la monta (cada mensaje se edita
 * o borra solo si es tuyo) y el alias se resuelve con `resolveAlias`, porque en la sala cambia
 * cuando el miembro cambia su alias y en los comentarios es fijo (`Comprador #N`).
 */
export type ThreadMessage = {
  id: string;
  authorUid: string;
  alias: string;
  text: string;
  createdAt?: TimestampLike;
  editedAt?: TimestampLike;
  wishId?: string | null;
  wishTitle?: string | null;
  wishPriceCents?: number | null;
};

export function MessageThread({
  messages,
  viewerUid,
  resolveAlias,
  onEdit,
  onDelete,
  onWishClick,
  busy = false,
}: {
  messages: ThreadMessage[];
  viewerUid: string;
  resolveAlias: (message: ThreadMessage) => string;
  onEdit: (messageId: string, text: string) => Promise<void> | void;
  onDelete: (messageId: string) => Promise<void> | void;
  onWishClick?: (wishId: string) => void;
  busy?: boolean;
}) {
  const { t, locale } = useI18n();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const startEdit = (message: ThreadMessage) => {
    setDeletingId(null);
    setEditingId(message.id);
    setEditingText(message.text);
  };

  const saveEdit = async (messageId: string) => {
    const text = editingText.trim();
    if (!text) return;
    await onEdit(messageId, text);
    setEditingId(null);
    setEditingText('');
  };

  return (
    <ul className="space-y-3">
      {messages.map((message) => {
        const mine = message.authorUid === viewerUid;
        const editing = editingId === message.id;
        const deleting = deletingId === message.id;
        return (
          <li key={message.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[88%] rounded-2xl border px-3 py-2 text-sm ${
                mine
                  ? 'border-primary/30 bg-[#FFF5F2]'
                  : 'border-border bg-surface'
              }`}
            >
              <div className="flex items-center gap-2 text-xs">
                <span className={`font-semibold ${mine ? 'text-primary' : 'text-secondary'}`}>
                  {resolveAlias(message)}
                </span>
                <span className="text-muted">{formatRelative(message.createdAt, t, locale)}</span>
                {message.editedAt ? (
                  <span className="text-[11px] text-muted">{t('room.edited')}</span>
                ) : null}
                {mine && !editing && !deleting ? (
                  <span className="ml-auto flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={t('room.edit')}
                      title={t('room.edit')}
                      onClick={() => startEdit(message)}
                      className="grid size-7 place-items-center rounded-full text-muted hover:text-secondary"
                    >
                      <Icon name="edit" size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label={t('room.delete')}
                      title={t('room.delete')}
                      onClick={() => setDeletingId(message.id)}
                      className="grid size-7 place-items-center rounded-full text-muted hover:text-danger"
                    >
                      <Icon name="delete" size={15} />
                    </button>
                  </span>
                ) : null}
              </div>

              {message.wishId ? (
                <button
                  type="button"
                  disabled={!onWishClick}
                  onClick={() => onWishClick?.(message.wishId!)}
                  className="mt-2 flex w-full items-center gap-2 rounded-xl border border-border bg-neutral px-2.5 py-2 text-left text-xs hover:border-secondary disabled:cursor-default"
                >
                  <Icon name="card_giftcard" size={16} className="shrink-0 text-primary" />
                  <span className="min-w-0 flex-1 truncate font-semibold">
                    {message.wishTitle ?? ''}
                  </span>
                  {message.wishPriceCents != null ? (
                    <span className="numeric shrink-0 text-muted">
                      {formatMoney(message.wishPriceCents, locale)}
                    </span>
                  ) : null}
                </button>
              ) : null}

              {editing ? (
                <div className="mt-2 space-y-2">
                  <input
                    value={editingText}
                    onChange={(event) => setEditingText(event.target.value)}
                    maxLength={500}
                    autoFocus
                    className="w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-sm focus:border-secondary focus:outline-none"
                  />
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      disabled={editingText.trim() === ''}
                      onClick={() => void saveEdit(message.id)}
                      className="rounded-full bg-secondary px-3 py-1 text-xs font-semibold text-surface disabled:opacity-50"
                    >
                      {t('room.aliasSave')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(null);
                        setEditingText('');
                      }}
                      className="rounded-full border border-border px-3 py-1 text-xs text-muted"
                    >
                      {t('room.aliasCancel')}
                    </button>
                  </div>
                </div>
              ) : deleting ? (
                <div className="mt-2 space-y-2">
                  <p className="whitespace-pre-line break-words text-sm">{message.text}</p>
                  <div className="flex items-center justify-end gap-1.5">
                    <span className="text-xs text-muted">{t('room.deleteConfirm')}</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onDelete(message.id)}
                      className="rounded-full bg-danger px-3 py-1 text-xs font-semibold text-surface disabled:opacity-50"
                    >
                      {t('room.deleteYes')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingId(null)}
                      className="rounded-full border border-border px-3 py-1 text-xs text-muted"
                    >
                      {t('room.deleteNo')}
                    </button>
                  </div>
                </div>
              ) : (
                <p className="mt-1 whitespace-pre-line break-words text-sm">{message.text}</p>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
