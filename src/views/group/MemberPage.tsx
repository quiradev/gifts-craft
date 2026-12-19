import { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { WishCard } from '../../components/WishCard';
import { Icon } from '../../components/Icon';
import { WishSheet } from '../../components/WishSheet';
import { WishDetailSheet } from '../../components/WishDetailSheet';
import { ImageLightbox } from '../../components/ImageLightbox';
import { coordinationAvailable } from '../../lib/coordination';
import { useRoomCount } from '../../lib/useRoomCount';
import type { ViewerRole, Wish } from '../../lib/wishes';
import { wishImageSrc } from '../../lib/wishes';
import type { GroupSettings } from '../../lib/settings';
import type { Member } from '../../data/groups';
import { updateMemberAvoid } from '../../data/groupAdmin';
import {
  EMPTY_FILTER,
  categoriesOf,
  filterWishes,
  sortWishes,
  wishesFor,
} from '../../lib/memberPage';
import type { MemberListFilter, MemberListSort } from '../../lib/memberPage';

const AVOID_MAX = 20;
const AVOID_CHARS = 40;

/**
 * One member's page: what they would rather not be given, and every wish addressed to them —
 * their own list and the ones other people added — with the filters and the ordering the owner
 * asked for. It is a route (`#/g/<id>/m/<uid>`), not a dialog, so the back button and a reload
 * both work and a link can be shared.
 */
export function MemberPage({
  groupId,
  member,
  members,
  wishes,
  viewerUid,
  viewerName,
  namesByUid,
  settings,
  role,
  giversByRecipient,
  customImages = {},
  hiddenForMe = 0,
  onWatchWish,
  onError,
  onInfo,
  onBack,
}: {
  groupId: string;
  member: Member;
  members: Member[];
  wishes: Wish[];
  viewerUid: string;
  viewerName: string;
  namesByUid: Map<string, string>;
  settings: GroupSettings;
  role: ViewerRole;
  /** `recipient → the members the draw gave them`, for the visibility picker. */
  giversByRecipient?: Record<string, string[]>;
  /** Photos picked off a phone, by wish id — the same map the board holds (see `GroupView`). */
  customImages?: Record<string, string>;
  /** The count of what is hidden from *the viewer*, only drawn on their own page. */
  hiddenForMe?: number;
  onWatchWish: (wishId: string) => void;
  onError: (message: string) => void;
  onInfo?: (message: string) => void;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const [filter, setFilter] = useState<MemberListFilter>(EMPTY_FILTER);
  const [sort, setSort] = useState<MemberListSort>('priority');
  const [adding, setAdding] = useState(false);
  const [opened, setOpened] = useState<Wish | null>(null);
  const [editing, setEditing] = useState<Wish | null>(null);
  const [draft, setDraft] = useState('');
  const [avoid, setAvoid] = useState<string[]>(member.avoid ?? []);
  const [savingAvoid, setSavingAvoid] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);

  const isMine = member.uid === viewerUid;
  /** The recipient cannot read the buyer space, so the state filter is not offered to them. */
  const stateVisible = !isMine;
  // La sala secreta no se ve para el destinatario; el contador es el indicador de que alguien ha hablado.
  const roomCount = useRoomCount(groupId, isMine ? null : member.uid, !isMine && coordinationAvailable(settings));

  const list = useMemo(() => wishesFor(wishes, member.uid), [wishes, member.uid]);
  const categories = useMemo(() => categoriesOf(list), [list]);
  const shown = useMemo(
    () => sortWishes(filterWishes(list, filter, member.uid), sort),
    [list, filter, member.uid, sort],
  );

  const live = opened ? (wishes.find((wish) => wish.id === opened.id) ?? opened) : null;
  const edited = editing ? (wishes.find((wish) => wish.id === editing.id) ?? editing) : null;

  const toggle = <T,>(values: T[], value: T): T[] =>
    values.includes(value) ? values.filter((entry) => entry !== value) : [...values, value];

  const saveAvoid = async (next: string[]) => {
    setSavingAvoid(true);
    try {
      await updateMemberAvoid({ groupId, uid: member.uid, avoid: next });
      setAvoid(next);
      onInfo?.(t('member.avoid.saved'));
    } catch {
      onError(t('error.generic'));
    } finally {
      setSavingAvoid(false);
    }
  };

  const addTerm = async () => {
    const term = draft.trim();
    if (!term || avoid.length >= AVOID_MAX) return;
    const next = [...avoid, term.slice(0, AVOID_CHARS)];
    setDraft('');
    await saveAvoid(next);
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="-ml-2 flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-muted hover:text-secondary"
        >
          ← {t('member.back')}
        </button>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="touch-target rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-surface hover:bg-primary-hover"
        >
          {t('member.add')}
        </button>
      </div>

      <header className="flex items-center gap-3">
        {member.photoURL ? (
          <img src={member.photoURL} alt="" width={44} height={44} className="size-11 rounded-full" />
        ) : (
          <span className="grid size-11 place-items-center rounded-full bg-primary-soft font-semibold text-primary">
            {member.displayName.slice(0, 2).toUpperCase()}
          </span>
        )}
        <div className="min-w-0">
          <h2 className="font-display truncate text-xl font-bold">{member.displayName}</h2>
          <p className="text-xs uppercase tracking-wide text-muted">
            {t(`group.role.${member.role === 'owner' ? 'owner' : member.role === 'admin' ? 'admin' : 'member'}`)}
          </p>
        </div>
      </header>

      <section className="space-y-3 rounded-2xl border border-border bg-surface p-4">
        <div>
          <p className="text-sm font-semibold">{t('member.avoid.title')}</p>
          <p className="mt-1 text-xs text-muted">{t('member.avoid.hint')}</p>
        </div>

        {avoid.length === 0 ? (
          <p className="text-sm text-muted">{t('member.avoid.empty')}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {avoid.map((term) => (
              <li
                key={term}
                className="flex items-center gap-1 rounded-full border border-border px-3 py-1 text-sm"
              >
                {term}
                {isMine ? (
                  <button
                    type="button"
                    aria-label={t('member.avoid.remove', { term })}
                    onClick={() => void saveAvoid(avoid.filter((entry) => entry !== term))}
                    className="ml-1 text-muted hover:text-danger"
                  >
                    ×
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {isMine ? (
          <div className="space-y-2">
            <div className="flex gap-2">
              {/* `min-w-0` on the input: a flex child does not shrink below its intrinsic width,
                  so without it the field pushed the button off a 390 px screen and the label
                  ("Añadir algo") wrapped to two lines inside a pill that no longer fit either. */}
              <input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void addTerm();
                  }
                }}
                maxLength={AVOID_CHARS}
                placeholder={t('member.avoid.placeholder')}
                className="min-w-0 flex-1 rounded-xl border border-border bg-neutral px-3 py-2 text-sm"
              />
              {/* A plus in a square, not a word in a pill: the label was the thing that did not
                  fit on a phone, and the field beside it already says what is being added. The
                  name stays for a screen reader and for a long press. */}
              <button
                type="button"
                disabled={savingAvoid || draft.trim() === ''}
                onClick={() => void addTerm()}
                aria-label={t('member.avoid.add')}
                title={t('member.avoid.add')}
                className="touch-target grid size-11 shrink-0 place-items-center rounded-xl border border-secondary text-secondary hover:bg-primary-soft disabled:opacity-50"
              >
                <Icon name="add" size={22} />
              </button>
            </div>
            <p className="text-xs text-muted">
              {t('member.avoid.limit', { max: AVOID_MAX, chars: AVOID_CHARS })}
            </p>
          </div>
        ) : null}
      </section>

      {/* La sala secreta vive debajo de «Mejor no regalarme» y encima del listado: nunca en la
          lista propia, porque el destinatario es justo quien no puede verla. */}
      {!isMine && coordinationAvailable(settings) ? (
        <a
          href={`#/g/${groupId}/m/${member.uid}/secret`}
          className="flex items-center gap-3 rounded-2xl border border-primary/40 bg-surface p-3.5 transition-colors hover:border-primary"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary-soft text-primary">
            <Icon name="forum" size={20} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{t('member.secretRoom')}</span>
            <span className="block text-xs text-muted">
              {t('member.secretRoomHint', { name: member.displayName })}
            </span>
          </span>
          {roomCount !== null && roomCount > 0 ? (
            <span
              className="grid min-w-6 shrink-0 place-items-center rounded-full bg-primary px-1.5 py-1 text-[11px] font-bold leading-none text-surface"
              aria-label={t('wishes.secretRoomMessages', { count: roomCount })}
              title={t('wishes.secretRoomMessages', { count: roomCount })}
            >
              {roomCount}
            </span>
          ) : null}
          <Icon name="chevron_right" size={20} className="shrink-0 text-muted" />
        </a>
      ) : null}

      {isMine && hiddenForMe > 0 ? (
        <div className="rounded-2xl border border-tertiary/60 bg-tertiary/10 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Icon name="visibility_off" size={18} />
            {t('wishes.hiddenCount', { count: hiddenForMe })}
          </p>
          <p className="mt-1 text-xs text-muted">{t('wishes.hiddenHint')}</p>
        </div>
      ) : null}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold">{t('member.count', { count: shown.length })}</p>
          <label className="flex items-center gap-2 text-xs text-muted">
            {t('member.sort')}
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as MemberListSort)}
              className="rounded-lg border border-border bg-surface px-2 py-1 text-sm text-secondary"
            >
              <option value="priority">{t('member.sort.priority')}</option>
              <option value="priceAsc">{t('member.sort.priceAsc')}</option>
              <option value="priceDesc">{t('member.sort.priceDesc')}</option>
              <option value="recent">{t('member.sort.recent')}</option>
              <option value="title">{t('member.sort.title')}</option>
            </select>
          </label>
        </div>

        <div className="space-y-2 rounded-2xl border border-border bg-surface p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
            {t('member.filters')}
          </p>

          {categories.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {categories.map((category) => (
                <button
                  key={category}
                  type="button"
                  aria-pressed={filter.categories.includes(category)}
                  onClick={() =>
                    setFilter((current) => ({
                      ...current,
                      categories: toggle(current.categories, category),
                    }))
                  }
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    filter.categories.includes(category)
                      ? 'bg-secondary text-white'
                      : 'border border-border text-muted'
                  }`}
                >
                  {category}
                </button>
              ))}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted">{t('member.filter.priority')}</span>
            {[5, 4, 3, 2, 1].map((rank) => (
              <button
                key={rank}
                type="button"
                aria-pressed={filter.priorities.includes(rank)}
                onClick={() =>
                  setFilter((current) => ({ ...current, priorities: toggle(current.priorities, rank) }))
                }
                className={`size-7 rounded-lg border text-xs font-semibold tabular-nums ${
                  filter.priorities.includes(rank)
                    ? 'border-secondary bg-secondary text-white'
                    : 'border-border text-muted'
                }`}
              >
                {rank}
              </button>
            ))}
          </div>

          {stateVisible ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted">{t('member.filter.state')}</span>
              {(['available', 'reserved', 'bought'] as const).map((state) => (
                <button
                  key={state}
                  type="button"
                  aria-pressed={filter.states.includes(state)}
                  onClick={() =>
                    setFilter((current) => ({ ...current, states: toggle(current.states, state) }))
                  }
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    filter.states.includes(state)
                      ? 'bg-secondary text-white'
                      : 'border border-border text-muted'
                  }`}
                >
                  {t(`wishes.status.${state}`)}
                </button>
              ))}
            </div>
          ) : null}

          <label className="flex items-center gap-2 text-xs text-muted">
            {t('member.filter.addedBy')}
            <select
              value={filter.addedBy}
              onChange={(event) =>
                setFilter((current) => ({ ...current, addedBy: event.target.value as MemberListFilter['addedBy'] }))
              }
              className="rounded-lg border border-border bg-surface px-2 py-1 text-sm text-secondary"
            >
              <option value="any">{t('member.filter.any')}</option>
              <option value="owner">{t('member.filter.own')}</option>
              <option value="others">{t('member.filter.others')}</option>
            </select>
          </label>
        </div>

        {shown.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border bg-surface p-4 text-sm text-muted">
            {list.length === 0 ? t('member.empty') : t('member.emptyFiltered')}
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((wish) => (
              <WishCard
                key={wish.id}
                wish={wish}
                settings={settings}
                viewerUid={viewerUid}
                namesByUid={namesByUid}
                imageSrc={customImages[wish.id] ?? null}
                onWatch={onWatchWish}
                onOpen={setOpened}
                onImageClick={setLightboxSrc}
              />
            ))}
          </div>
        )}
      </section>

      {/* Keyed by wish: another gift is another form; the same one keeps what you typed. */}
      <WishSheet
        key={edited?.id ?? `new-${member.uid}`}
        open={edited !== null}
        onClose={() => setEditing(null)}
        groupId={groupId}
        viewerUid={viewerUid}
        members={members}
        giversByRecipient={giversByRecipient}
        settings={settings}
        wish={edited}
        role={role}
        customImage={customImages[edited?.id ?? ''] ?? null}
        onError={onError}
        onSaved={() => onInfo?.(t('wishForm.edited'))}
        onDeleted={() => onInfo?.(t('wishForm.deleted'))}
      />

      <WishSheet
        open={adding}
        onClose={() => setAdding(false)}
        groupId={groupId}
        viewerUid={viewerUid}
        members={members}
        giversByRecipient={giversByRecipient}
        settings={settings}
        defaultRecipientUid={member.uid}
        role={role}
        onError={onError}
        onSaved={() => onInfo?.(t('wishForm.edited'))}
      />

      <WishDetailSheet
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
        imageSrc={live ? wishImageSrc(live, customImages[live.id]) : null}
        onError={onError}
        onEdit={(next) => {
          setOpened(null);
          setEditing(next);
        }}
      />

      <ImageLightbox open={!!lightboxSrc} onClose={() => setLightboxSrc(null)} src={lightboxSrc!} alt="" />
    </div>
  );
}
