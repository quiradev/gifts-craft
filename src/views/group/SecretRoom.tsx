import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import type { TranslationKey } from '../../i18n';
import { Icon } from '../../components/Icon';
import { MessageThread } from '../../components/MessageThread';
import type { ThreadMessage } from '../../components/MessageThread';
import { WishDetailSheet } from '../../components/WishDetailSheet';
import type { Member } from '../../data/groups';
import type { GroupSettings } from '../../lib/settings';
import type { ViewerRole, Wish } from '../../lib/wishes';
import { wishImageSrc } from '../../lib/wishes';
import { formatMoney } from '../../lib/money';
import {
  ALIAS_MAX,
  ALIAS_PRESETS,
  MESSAGE_MAX,
  ROOM_TEMPLATES,
  automaticAlias,
  cleanAlias,
  cleanMessage,
  secretAliasFor,
} from '../../lib/coordination';
import {
  deleteRoomMessage,
  editRoomMessage,
  sendRoomMessage,
  subscribeRoomMessages,
} from '../../data/rooms';
import type { RoomMessage } from '../../data/rooms';
import { updateMemberAlias } from '../../data/groups';

const TEMPLATE_ICON: Record<(typeof ROOM_TEMPLATES)[number], 'group_add' | 'straighten' | 'local_shipping'> = {
  group_add: 'group_add',
  straighten: 'straighten',
  local_shipping: 'local_shipping',
};

/**
 * La sala secreta de una persona: pantalla completa, un chat para coordinar los regalos de
 * `recipient` sin que esa persona lo vea. El alias es único por usuario y grupo (`aliasSecreto`
 * en la membresía) y se reutiliza en todas las salas del grupo.
 */
export function SecretRoom({
  groupId,
  recipient,
  members,
  wishes,
  settings,
  role,
  viewerUid,
  viewerName,
  customImages,
  onWatchWish,
  onError,
  onBack,
}: {
  groupId: string;
  recipient: Member;
  members: Member[];
  wishes: Wish[];
  settings: GroupSettings;
  role: ViewerRole;
  viewerUid: string;
  viewerName: string;
  customImages: Record<string, string>;
  onWatchWish: (wishId: string) => void;
  onError: (message: string) => void;
  onBack: () => void;
}) {
  const { t, locale } = useI18n();
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [editingAlias, setEditingAlias] = useState(false);
  const [aliasDraft, setAliasDraft] = useState('');
  const [wishPicker, setWishPicker] = useState(false);
  const [linkedWish, setLinkedWish] = useState<Wish | null>(null);
  const [openedWish, setOpenedWish] = useState<Wish | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const myIndex = Math.max(0, members.findIndex((member) => member.uid === viewerUid));
  const myMember = members.find((member) => member.uid === viewerUid);
  const myAlias = secretAliasFor({
    customAlias: myMember?.aliasSecreto,
    allowCustom: settings.allowSecretAliases,
    memberIndex: myIndex,
  });

  const namesByUid = useMemo(
    () => new Map(members.map((member) => [member.uid, member.displayName])),
    [members],
  );
  const mentionableWishes = useMemo(
    () =>
      [...wishes].sort((a, b) => {
        const aMine = a.recipientUid === recipient.uid ? 0 : 1;
        const bMine = b.recipientUid === recipient.uid ? 0 : 1;
        return aMine - bMine || (a.title || '').localeCompare(b.title || '');
      }),
    [wishes, recipient.uid],
  );

  // El callback de error cambia en cada render del padre; por referencia, para no resuscribir.
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    setMessages([]);
    setDraft('');
    setLinkedWish(null);
    return subscribeRoomMessages(groupId, recipient.uid, setMessages, () =>
      onErrorRef.current(tRef.current('error.generic')),
    );
  }, [groupId, recipient.uid]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  const liveOpened = openedWish
    ? (wishes.find((wish) => wish.id === openedWish.id) ?? openedWish)
    : null;

  const resolveAlias = (message: ThreadMessage): string => {
    const authorIndex = members.findIndex((member) => member.uid === message.authorUid);
    if (authorIndex < 0) return message.alias;
    const author = members[authorIndex]!;
    return secretAliasFor({
      customAlias: author.aliasSecreto,
      allowCustom: settings.allowSecretAliases,
      memberIndex: authorIndex,
    });
  };

  const send = async () => {
    const text = cleanMessage(draft);
    if (!text || busy) return;
    setBusy(true);
    try {
      await sendRoomMessage({
        groupId,
        recipientUid: recipient.uid,
        authorUid: viewerUid,
        alias: myAlias,
        text,
        wish: linkedWish
          ? {
              id: linkedWish.id,
              title: linkedWish.title || t('wishes.noTitle'),
              priceCents: linkedWish.state?.priceCents ?? null,
            }
          : null,
      });
      setDraft('');
      setLinkedWish(null);
    } catch {
      onError(t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

  const saveAlias = async () => {
    const next = cleanAlias(aliasDraft);
    setBusy(true);
    try {
      // Un alias vacío borra el personalizado y vuelve al automático.
      await updateMemberAlias(groupId, viewerUid, next);
      setEditingAlias(false);
    } catch {
      onError(t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

  const startEditingAlias = () => {
    setAliasDraft(myMember?.aliasSecreto?.trim() || myAlias);
    setEditingAlias(true);
  };

  const insertTemplate = (template: (typeof ROOM_TEMPLATES)[number]) => {
    const text = t(`room.templateText.${template}` as TranslationKey);
    setDraft((current) => (current.trim() ? `${current.trimEnd()} ${text}` : text));
  };

  return (
    <div className="fixed inset-0 z-30 overflow-y-auto bg-neutral">
      <div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col bg-neutral">
        {/* Cabecera */}
        <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-surface px-4 py-3">
          <button
            type="button"
            onClick={onBack}
            className="touch-target -ml-2 flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-muted hover:text-secondary"
          >
            <Icon name="arrow_back" size={20} />
            {t('room.back')}
          </button>
          <h2 className="font-display min-w-0 flex-1 truncate text-right text-base font-bold sm:text-lg">
            {t('room.title', { name: recipient.displayName })}
          </h2>
        </header>

        {/* Bloque unificado de privacidad y alias */}
        <section className="border-b border-border bg-surface px-4 py-3">
          <p className="flex items-start gap-2 text-xs text-muted">
            <Icon name="visibility_off" size={17} className="mt-0.5 shrink-0" />
            <span>{t('room.privacy', { name: recipient.displayName })}</span>
          </p>
          <div className="mt-2 flex items-center justify-between gap-2">
            <p className="min-w-0 truncate text-sm">
              {t('room.youAre')}{' '}
              <span className="font-semibold text-primary">{myAlias}</span>
            </p>
            {settings.allowSecretAliases ? (
              <button
                type="button"
                onClick={startEditingAlias}
                className="touch-target inline-flex shrink-0 items-center gap-1 rounded-xl border border-primary/40 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary-soft"
              >
                <Icon name="edit" size={15} />
                {t('room.editAlias')}
              </button>
            ) : null}
          </div>

          {editingAlias ? (
            <div className="mt-3 space-y-2 rounded-xl border border-border bg-neutral p-3">
              <p className="text-xs font-semibold text-muted">{t('room.aliasLabel')}</p>
              <div className="flex flex-wrap gap-1.5">
                {[automaticAlias(myIndex), ...ALIAS_PRESETS].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAliasDraft(preset)}
                    aria-pressed={aliasDraft === preset}
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      aliasDraft === preset
                        ? 'bg-secondary text-white'
                        : 'border border-border text-muted hover:border-secondary'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <input
                value={aliasDraft}
                onChange={(event) => setAliasDraft(event.target.value.slice(0, ALIAS_MAX))}
                maxLength={ALIAS_MAX}
                placeholder={automaticAlias(myIndex)}
                className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm focus:border-secondary focus:outline-none"
              />
              <p className="text-[11px] text-muted">{t('room.aliasHint')}</p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void saveAlias()}
                  className="rounded-xl bg-secondary px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {t('room.aliasSave')}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingAlias(false)}
                  className="rounded-xl border border-border px-4 py-1.5 text-xs text-muted"
                >
                  {t('room.aliasCancel')}
                </button>
              </div>
            </div>
          ) : null}
        </section>

        {/* Mensajes */}
        <div className="flex-1 space-y-3 px-4 py-4">
          {messages.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-border bg-surface p-4 text-center text-sm text-muted">
              {t('room.empty')}
            </p>
          ) : (
            <MessageThread
              messages={messages}
              viewerUid={viewerUid}
              resolveAlias={resolveAlias}
              busy={busy}
              onEdit={async (messageId, text) => {
                try {
                  await editRoomMessage({ groupId, recipientUid: recipient.uid, messageId, text });
                } catch {
                  onError(t('error.generic'));
                }
              }}
              onDelete={async (messageId) => {
                try {
                  await deleteRoomMessage(groupId, recipient.uid, messageId);
                } catch {
                  onError(t('error.generic'));
                }
              }}
              onWishClick={(wishId) => {
                const wish = wishes.find((entry) => entry.id === wishId);
                if (wish) setOpenedWish(wish);
              }}
            />
          )}
          <div ref={endRef} />
        </div>

        {/* Sugerencias rápidas + input fijo inferior */}
        <div className="sticky bottom-0 z-10 space-y-2 border-t border-border bg-surface px-4 py-3">
          {wishPicker ? (
            <div className="max-h-56 space-y-1 overflow-y-auto rounded-2xl border border-border bg-neutral p-2">
              <p className="px-1 text-xs font-semibold text-muted">{t('room.pickWish')}</p>
              {mentionableWishes.length === 0 ? (
                <p className="px-1 py-2 text-xs text-muted">{t('room.noWishes')}</p>
              ) : (
                mentionableWishes.map((wish) => (
                  <button
                    key={wish.id}
                    type="button"
                    onClick={() => {
                      setLinkedWish(wish);
                      setWishPicker(false);
                      onWatchWish(wish.id);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left text-sm hover:bg-surface"
                  >
                    <Icon name="card_giftcard" size={17} className="shrink-0 text-primary" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{wish.title || t('wishes.noTitle')}</span>
                      {wish.recipientUid !== recipient.uid ? (
                        <span className="block truncate text-[11px] text-muted">
                          {t('wishes.forName', { name: namesByUid.get(wish.recipientUid) ?? '' })}
                        </span>
                      ) : null}
                    </span>
                    <span className="numeric shrink-0 text-xs text-muted">
                      {wish.state?.priceCents != null
                        ? formatMoney(wish.state.priceCents, locale)
                        : t('wishes.noPrice')}
                    </span>
                  </button>
                ))
              )}
            </div>
          ) : null}

          <div className="flex gap-2 overflow-x-auto pb-0.5">
            {ROOM_TEMPLATES.map((template) => (
              <button
                key={template}
                type="button"
                onClick={() => insertTemplate(template)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-secondary hover:border-secondary"
              >
                <Icon name={TEMPLATE_ICON[template]} size={16} />
                {t(`room.template.${template}` as TranslationKey)}
              </button>
            ))}
          </div>

          {linkedWish ? (
            <div className="flex items-center gap-2 rounded-xl border border-primary/30 bg-[#FFF5F2] px-2.5 py-1.5 text-xs">
              <Icon name="card_giftcard" size={16} className="shrink-0 text-primary" />
              <span className="min-w-0 flex-1 truncate font-semibold">
                {linkedWish.title || t('wishes.noTitle')}
              </span>
              <button
                type="button"
                aria-label={t('room.unlinkWish')}
                title={t('room.unlinkWish')}
                onClick={() => setLinkedWish(null)}
                className="grid size-6 place-items-center rounded-full text-muted hover:text-danger"
              >
                <Icon name="close" size={15} />
              </button>
            </div>
          ) : null}

          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={t('room.linkWish')}
              title={t('room.linkWish')}
              onClick={() => setWishPicker((open) => !open)}
              aria-pressed={wishPicker}
              className="touch-target grid size-11 shrink-0 place-items-center rounded-full border border-border bg-surface text-primary hover:border-primary"
            >
              <Icon name="card_giftcard" size={21} />
            </button>
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value.slice(0, MESSAGE_MAX))}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void send();
                }
              }}
              maxLength={MESSAGE_MAX}
              placeholder={t('room.placeholder')}
              className="min-w-0 flex-1 rounded-full border border-border bg-neutral px-4 py-2.5 text-sm focus:border-secondary focus:outline-none"
            />
            <button
              type="button"
              aria-label={t('room.send')}
              title={t('room.send')}
              disabled={busy || draft.trim() === ''}
              onClick={() => void send()}
              className="touch-target grid size-11 shrink-0 place-items-center rounded-full text-white disabled:opacity-40"
              style={{ backgroundColor: '#C43D1D' }}
            >
              <Icon name="send" size={19} />
            </button>
          </div>
        </div>
      </div>

      <WishDetailSheet
        open={liveOpened !== null}
        onClose={() => setOpenedWish(null)}
        wish={liveOpened}
        wishes={wishes}
        settings={settings}
        groupId={groupId}
        viewerUid={viewerUid}
        viewerName={viewerName}
        namesByUid={namesByUid}
        role={role}
        imageSrc={liveOpened ? wishImageSrc(liveOpened, customImages[liveOpened.id]) : null}
        onError={onError}
      />

    </div>
  );
}
