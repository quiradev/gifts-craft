import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { useAuth } from '../auth/AuthProvider';
import { subscribeGroup, subscribeMembers } from '../data/groups';
import type { Group, Member } from '../data/groups';
import type { TranslationKey } from '../i18n';

const ROLE_LABEL: Record<Member['role'], TranslationKey> = {
  owner: 'group.role.owner',
  admin: 'group.role.admin',
  member: 'group.role.member',
};

export function GroupView({ groupId }: { groupId: string }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const [group, setGroup] = useState<Group | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => subscribeGroup(groupId, (next) => {
    setGroup(next);
    setLoaded(true);
  }), [groupId]);

  useEffect(() => subscribeMembers(groupId, setMembers), [groupId]);

  if (!loaded) return <p className="text-muted">{t('state.loading')}</p>;
  if (!group) return <p className="text-muted">{t('error.generic')}</p>;

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <a href="#/" className="text-sm text-muted">
          ← {t('home.title')}
        </a>
        <h1 className="font-display text-2xl font-bold">{group.name}</h1>
      </header>

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <section className="rounded-2xl border border-border bg-surface p-5">
          <h2 className="font-semibold">{t('group.wishes')}</h2>
          <p className="mt-2 text-sm text-muted">{t('group.emptyWishes')}</p>
        </section>

        <aside className="space-y-4">
          <section className="rounded-2xl border border-border bg-surface p-5">
            <h2 className="font-semibold">{t('group.invite')}</h2>
            <p className="numeric mt-2 text-2xl tracking-[0.25em]">{group.inviteCode}</p>
            <p className="mt-1 text-xs text-muted">{t('group.inviteHint')}</p>
          </section>

          <section className="rounded-2xl border border-border bg-surface p-5">
            <h2 className="font-semibold">{t('group.members')}</h2>
            <ul className="mt-3 space-y-2">
              {members.map((member) => (
                <li key={member.uid} className="flex items-center gap-3">
                  {member.photoURL ? (
                    <img
                      src={member.photoURL}
                      alt=""
                      width={32}
                      height={32}
                      className="size-8 rounded-full"
                      loading="lazy"
                    />
                  ) : (
                    <span className="grid size-8 place-items-center rounded-full bg-primary-soft text-xs font-semibold">
                      {member.displayName.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="flex-1 truncate text-sm">
                    {member.displayName}
                    {member.uid === user?.uid ? ' (you)' : ''}
                  </span>
                  <span className="rounded-full bg-neutral px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                    {t(ROLE_LABEL[member.role])}
                  </span>
                </li>
              ))}
            </ul>
            {members.length === 0 ? (
              <p className="text-sm text-muted">{t('group.emptyMembers')}</p>
            ) : null}
          </section>
        </aside>
      </div>
    </div>
  );
}
