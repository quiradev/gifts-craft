import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { Icon } from '../../components/Icon';
import { BrandMark } from '../../components/BrandMark';
import { MessageThread } from '../../components/MessageThread';
import { MESSAGE_MAX, cleanMessage, secretAliasFor } from '../../lib/coordination';
import {
  deleteTeamMessage,
  editTeamMessage,
  sendTeamMessage,
  subscribeTeamMessages,
} from '../../data/rooms';
import type { RoomMessage } from '../../data/rooms';
import type { Member } from '../../data/groups';
import type { Team } from '../../lib/associations';
import type { GroupSettings } from '../../lib/settings';

/**
 * La sala del colectivo: un chat solo para los miembros de `team` (las reglas lo cierran al
 * resto del grupo, incluido el colectivo al que regalan). Sirve para coordinar sin depender
 * de que los demás se enteren.
 */
export function TeamRoom({
  groupId,
  team,
  members,
  settings,
  viewerUid,
  onError,
  onBack,
}: {
  groupId: string;
  team: Team;
  members: Member[];
  settings: GroupSettings;
  viewerUid: string;
  onError: (message: string) => void;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const myIndex = Math.max(0, members.findIndex((member) => member.uid === viewerUid));
  const myMember = members.find((member) => member.uid === viewerUid);
  const myAlias = secretAliasFor({
    customAlias: myMember?.aliasSecreto,
    allowCustom: settings.allowSecretAliases,
    memberIndex: myIndex,
  });
  useEffect(() => {
    setMessages([]);
    setDraft('');
    return subscribeTeamMessages(groupId, team.id, setMessages, () =>
      onError(t('error.generic')),
    );
  }, [groupId, team.id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  const resolveAlias = (message: { authorUid: string; alias: string }): string => {
    const authorIndex = members.findIndex((member) => member.uid === message.authorUid);
    if (authorIndex < 0) return message.alias;
    const author = members[authorIndex] as Member;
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
      await sendTeamMessage({ groupId, teamId: team.id, authorUid: viewerUid, alias: myAlias, text });
      setDraft('');
    } catch {
      onError(t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

  const teamMembers = members.filter((member) => team.memberUids.includes(member.uid));

  return (
    <div className="fixed inset-0 z-30 overflow-y-auto bg-neutral">
      <div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col bg-neutral">
        <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-surface px-4 py-3">
          <button
            type="button"
            onClick={onBack}
            className="touch-target -ml-2 flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-muted hover:text-secondary"
          >
            <Icon name="arrow_back" size={20} />
            {t('room.back')}
          </button>
          <BrandMark variant="gift" size={28} className="ml-auto size-7" />
          <h2 className="font-display min-w-0 truncate text-right text-base font-bold sm:text-lg">
            {t('teamRoom.title', { team: team.name })}
          </h2>
        </header>

        <section className="border-b border-border bg-surface px-4 py-3">
          <p className="flex items-start gap-2 text-xs text-muted">
            <Icon name="lock" size={17} className="mt-0.5 shrink-0" />
            <span>{t('teamRoom.privacy', { team: team.name })}</span>
          </p>
          <p className="mt-2 text-sm">
            {t('room.youAre')}{' '}
            <span className="font-semibold text-primary">{myAlias}</span>
          </p>
          <p className="mt-1 text-xs text-muted">
            {t('teamRoom.members', {
              names: teamMembers.map((member) => member.displayName).join(', '),
            })}
          </p>
        </section>

        <div className="flex-1 space-y-3 px-4 py-4">
          {messages.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-border bg-surface p-4 text-center text-sm text-muted">
              {t('teamRoom.empty')}
            </p>
          ) : (
            <MessageThread
              messages={messages}
              viewerUid={viewerUid}
              resolveAlias={resolveAlias}
              busy={busy}
              onEdit={async (messageId, text) => {
                try {
                  await editTeamMessage({ groupId, teamId: team.id, messageId, text });
                } catch {
                  onError(t('error.generic'));
                }
              }}
              onDelete={async (messageId) => {
                try {
                  await deleteTeamMessage(groupId, team.id, messageId);
                } catch {
                  onError(t('error.generic'));
                }
              }}
            />
          )}
          <div ref={endRef} />
        </div>

        <div className="sticky bottom-0 z-10 flex items-center gap-2 border-t border-border bg-surface px-4 py-3">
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
  );
}
