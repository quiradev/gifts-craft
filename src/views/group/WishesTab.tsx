import { useState } from 'react';
import { useI18n } from '../../i18n';
import { WishCard } from '../../components/WishCard';
import { AddWishSheet } from '../../components/AddWishSheet';
import { ReserveSheet } from '../../components/ReserveSheet';
import type { Wish } from '../../lib/wishes';
import type { GroupSettings } from '../../lib/settings';
import type { Member } from '../../data/groups';

export function WishesTab({
  groupId,
  settings,
  members,
  wishes,
  viewerUid,
  viewerName,
  namesByUid,
  role,
  onWatchWish,
  onError,
}: {
  groupId: string;
  settings: GroupSettings;
  members: Member[];
  wishes: Wish[];
  viewerUid: string;
  viewerName: string;
  namesByUid: Map<string, string>;
  role: 'owner' | 'admin' | 'member';
  /** Opens the buyer-space listener for one wish; the card calls it when it scrolls in. */
  onWatchWish: (wishId: string) => void;
  onError: (message: string) => void;
}) {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  const [opened, setOpened] = useState<Wish | null>(null);

  // Keep the opened wish in sync with the live snapshot (someone else may reserve it).
  const live = opened ? (wishes.find((wish) => wish.id === opened.id) ?? opened) : null;

  const mine = wishes.filter((wish) => wish.recipientUid === viewerUid);
  const others = members.filter((member) => member.uid !== viewerUid);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl font-bold">{t('wishes.title')}</h2>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="touch-target rounded-xl bg-primary px-4 py-2.5 font-semibold text-surface hover:bg-primary-hover"
        >
          {t('wishes.add')}
        </button>
      </div>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">{t('wishes.mine')}</h3>
        {mine.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border bg-surface p-4 text-sm text-muted">
            {t('wishes.emptyMine')}
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {mine.map((wish) => (
              <WishCard
                key={wish.id}
                wish={wish}
                settings={settings}
                viewerUid={viewerUid}
                namesByUid={namesByUid}
                onWatch={onWatchWish}
                onOpen={setOpened}
              />
            ))}
          </div>
        )}
      </section>

      {others.map((member) => {
        const list = wishes.filter((wish) => wish.recipientUid === member.uid);
        return (
          <section key={member.uid} className="space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted">
              {member.photoURL ? (
                <img src={member.photoURL} alt="" width={24} height={24} className="size-6 rounded-full" />
              ) : null}
              {t('wishes.forName', { name: member.displayName })}
            </h3>
            {list.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border bg-surface p-4 text-sm text-muted">
                {t('wishes.emptyOthers', { name: member.displayName })}
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {list.map((wish) => (
                  <WishCard
                    key={wish.id}
                    wish={wish}
                    settings={settings}
                    viewerUid={viewerUid}
                    namesByUid={namesByUid}
                    onWatch={onWatchWish}
                    onOpen={setOpened}
                  />
                ))}
              </div>
            )}
          </section>
        );
      })}

      <AddWishSheet
        open={adding}
        onClose={() => setAdding(false)}
        groupId={groupId}
        viewerUid={viewerUid}
        members={members}
        settings={settings}
        onError={onError}
      />

      <ReserveSheet
        open={live !== null}
        onClose={() => setOpened(null)}
        wish={live}
        wishes={wishes}
        settings={settings}
        groupId={groupId}
        viewerUid={viewerUid}
        viewerName={viewerName}
        namesByUid={namesByUid}
        role={role}
        onError={onError}
      />
    </div>
  );
}
