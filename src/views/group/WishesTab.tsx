import { useState } from 'react';
import { useI18n } from '../../i18n';
import type { CeremonyState } from '../../lib/ceremony';
import { useRoomCounts } from '../../lib/useRoomCount';
import { Icon } from '../../components/Icon';
import { AvoidBoard } from '../../components/AvoidBoard';
import { WishCard } from '../../components/WishCard';
import { WishSheet } from '../../components/WishSheet';
import { WishDetailSheet } from '../../components/WishDetailSheet';
import { ImageLightbox } from '../../components/ImageLightbox';
import { wishImageSrc } from '../../lib/wishes';
import { inCategory } from '../../lib/categories';
import { coordinationAvailable } from '../../lib/coordination';
import { categoriesOf } from '../../lib/memberPage';
import { canViewMemberList, canViewWishList, listableMembers } from '../../lib/drawGate';
import type { WishListGate } from '../../lib/drawGate';
import { ListLock } from '../../components/ListLock';
import type { ViewerRole, Wish } from '../../lib/wishes';
import type { GroupSettings } from '../../lib/settings';
import type { Member } from '../../data/groups';
import type { Association, Team } from '../../lib/associations';
import { collectiveContext, directedContext } from '../../lib/collectiveMode';

export function WishesTab({
  groupId,
  settings,
  members,
  teams,
  associations,
  giversFor,
  wishes,
  viewerUid,
  viewerName,
  namesByUid,
  role,
  customImages,
  hiddenForMe,
  gate,
  ceremony = null,
  onWatchWish,
  onError,
  onInfo,
}: {
  groupId: string;
  settings: GroupSettings;
  members: Member[];
  /** Collectives of the group: named on the wish board so team giving reads as a team. */
  teams: Team[];
  /** Directed edges (team or person → team or person) in Personalizado dirigido. */
  associations: Association[];
  /** `recipient → the members the draw gave them`, for the secret-visibility picker. */
  giversFor: Record<string, string[]>;
  wishes: Wish[];
  viewerUid: string;
  viewerName: string;
  namesByUid: Map<string, string>;
  role: ViewerRole;
  /** Photos picked off a phone, by wish id: data URLs the group screen fetched from `media/photo`. */
  customImages: Record<string, string>;
  /**
   * How many wishes exist for the viewer and are hidden from them — surprises and ideas somebody
   * else wrote. They cannot read one of those documents (`firestore.rules` denies it, by design),
   * so the group screen subscribes to the number alone (`data/hiddenWishes.ts`).
   */
  hiddenForMe: number;
  /**
   * In a draw group the other lists stay locked until the draw assigns one, and afterwards only
   * the assigned recipient's list is visible (`lib/drawGate.ts`).
   */
  gate: WishListGate;
  /** Ceremonia actual: en directo pinta el recordatorio en verde; cerrada enseña lo revelado. */
  ceremony?: CeremonyState | null;
  /** Opens the buyer-space listener for one wish; the card calls it when it scrolls in. */
  onWatchWish: (wishId: string) => void;
  onError: (message: string) => void;
  /** A save that worked, said out loud: the sheet closes and nothing else would confirm it. */
  onInfo?: (message: string) => void;
}) {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  const [opened, setOpened] = useState<Wish | null>(null);
  const [editing, setEditing] = useState<Wish | null>(null);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  /**
   * Dos vistas del mismo tablero: los deseos y lo que cada persona pide que **no** le regalen. En
   * un móvil no caben las dos a la vez sin convertir cada sección en un muro, así que se cambia con
   * un botón. Es la primera versión: si al verla en el teléfono estorba, se cambia por unos chips
   * bajo cada nombre.
   */
  const [board, setBoard] = useState<'wishes' | 'avoid'>('wishes');
  /**
   * One category at a time, or none. The chips are the categories that appear in the lists — typed
   * by hand, or one of the form's suggestions (`src/lib/categories.ts`) — so the filter never
   * offers a word that would empty the board.
   */
  const [category, setCategory] = useState<string | null>(null);

  // Keep the opened wish in sync with the live snapshot (someone else may reserve it).
  const liveRaw = opened ? (wishes.find((wish) => wish.id === opened.id) ?? opened) : null;
  // If the draw is cleared while a sheet is open, the list it belongs to stops being theirs.
  const live = liveRaw && canViewWishList(gate, viewerUid, liveRaw.recipientUid) ? liveRaw : null;
  // The edit sheet reads the same snapshot, so a co-author's change shows up in it too.
  const edited = editing ? (wishes.find((wish) => wish.id === editing.id) ?? editing) : null;

  const categories = categoriesOf(
    wishes.filter(
      (wish) => wish.recipientUid === viewerUid || listableMembers(gate, members, viewerUid).some((member) => member.uid === wish.recipientUid),
    ),
  );
  const mine = wishes.filter((wish) => wish.recipientUid === viewerUid);
  /** What survives the filter. `null` is "all", which is also where an uncategorised wish lives. */
  const inView = (wish: Wish) => inCategory(wish, category);
  const others = listableMembers(gate, members, viewerUid);
  const avoidMembers = members.filter(
    (member) => member.uid === viewerUid || canViewMemberList(gate, viewerUid, member.uid),
  );
  const coordination = coordinationAvailable(settings);
  const roomCounts = useRoomCounts(groupId, others.map((member) => member.uid), coordination);

  const collective = collectiveContext({
    settings,
    teams,
    viewerUid,
    recipientUids: gate.kind === 'assigned' ? gate.recipientUids : [],
  });
  const directed = directedContext({ settings, teams, associations, viewerUid });
  const teamFor = (uid: string) => teams.find((team) => team.memberUids.includes(uid)) ?? null;
  const namesOf = (uids: readonly string[]) =>
    uids
      .map((uid) => namesByUid.get(uid) ?? '')
      .filter(Boolean)
      .join(', ');
  const unitLabel = (id: string) =>
    teams.find((team) => team.id === id)?.name ?? namesByUid.get(id) ?? id;
  const showTeamBadges = Boolean(collective || directed);
  const assignedTargetLabel =
    gate.kind === 'assigned'
      ? collective?.targetTeam?.name || namesOf(gate.recipientUids) || namesByUid.get(gate.recipientUid) || ''
      : '';
  const openingAt = settings.openingAt;
  const openingDiff = openingAt !== null ? openingAt - Date.now() : null;
  const openingDue = openingAt !== null && Date.now() >= openingAt;
  /** En Deseos solo es un recordatorio discreto cuando falta día o dos (o es el día). */
  const openingSoon =
    openingDiff !== null &&
    openingDiff <= 2 * 24 * 60 * 60 * 1000 &&
    openingDiff >= -12 * 60 * 60 * 1000;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl font-bold">{t('wishes.title')}</h2>
        <div className="flex flex-wrap items-center gap-2">
          {/* A labelled door to your own list: the filters, the blacklist and the ordering live on
              the member page, and a lone person glyph beside the title said none of that — it read
              as a second avatar, not as the way in. */}
          <a
            href={`#/g/${groupId}/m/${viewerUid}`}
            className="touch-target inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2.5 text-sm font-semibold text-secondary hover:border-secondary"
          >
            <Icon name="person" size={18} />
            {t('wishes.openMine')}
          </a>
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="touch-target inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 font-semibold text-surface hover:bg-primary-hover"
          >
            <Icon name="add" size={20} />
            {t('wishes.add')}
          </button>
        </div>
      </div>

      {openingSoon ? (
        <section
          className={`flex items-start gap-3 rounded-2xl border p-3 ${
            openingDue ? 'border-primary/50 bg-primary-soft' : 'border-border bg-surface'
          }`}
        >
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-soft text-primary">
            <Icon name="card_giftcard" size={20} />
          </span>
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-sm font-semibold">
              {openingDue ? t('wishes.opening.due') : t('wishes.opening.soon')}
            </p>
            <a
              href={`#/g/${groupId}/ceremony`}
              className="touch-target inline-flex items-center rounded-xl border border-border px-3 py-1.5 text-sm font-semibold text-secondary"
            >
              {t('wishes.opening.moreInfo')}
            </a>
          </div>
        </section>
      ) : null}

      {ceremony && !ceremony.active && ceremony.gifts.length > 0 ? (
        <section className="space-y-3 rounded-2xl border border-border bg-surface p-4">
          <p className="text-sm font-semibold">{t('wishes.revealed.title')}</p>
          <ul className="space-y-2">
            {ceremony.gifts.map((gift, index) => (
              <li key={gift.id} className="rounded-xl border border-border p-3">
                <p className="font-semibold">
                  {ceremony.mode === 'reyes'
                    ? gift.title ?? t('ceremony.giftNumber', { n: index + 1 })
                    : t('ceremony.giftNumber', { n: index + 1 })}
                </p>
                <p className="text-xs text-muted">
                  {t('wishes.revealed.for', { name: namesByUid.get(ceremony.openerId) ?? '—' })}
                  {gift.giverId
                    ? ` · ${t('wishes.revealed.from', { name: namesByUid.get(gift.giverId) ?? '—' })}`
                    : ''}
                </p>
                {gift.guessedById ? (
                  <p
                    className={`mt-1 text-xs font-semibold ${
                      gift.correct ? 'text-success' : 'text-danger'
                    }`}
                  >
                    {gift.correct
                      ? t('ceremony.guessCorrect', {
                          name: namesByUid.get(gift.giverId ?? '') ?? namesByUid.get(gift.guessedById) ?? '—',
                        })
                      : t('ceremony.guessWrong', {
                          name: namesByUid.get(gift.giverId ?? '') ?? namesByUid.get(gift.guessedById) ?? '—',
                        })}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
          {ceremony.mode === 'amigo_invisible' && ceremony.aiFinalGuessId ? (
            <p className="text-sm text-muted">
              {t('ceremony.aiGuessRecorded', {
                name: namesByUid.get(ceremony.aiFinalGuessId) ?? '—',
              })}
            </p>
          ) : null}
        </section>
      ) : null}

      {gate.kind === 'locked' ? <ListLock reason="untilDraw" /> : null}

      {collective && (collective.ownTeam || collective.targetTeam) ? (
        <section className="space-y-2 rounded-2xl border border-secondary/60 bg-secondary/10 p-4">
          {collective.ownTeam ? (
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-surface">
                {t('wishes.teamCard.ownTeam')}
              </span>
              <span className="font-semibold">{collective.ownTeam.name}</span>
              <span className="text-xs text-muted">{namesOf(collective.ownTeam.memberUids)}</span>
            </p>
          ) : null}
          {gate.kind === 'assigned' ? (
            <>
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <Icon name="chevron_right" size={16} />
                <span>{t('wishes.teamCard.givesTo')}</span>
                <span className="font-semibold">{assignedTargetLabel}</span>
                {collective.targetTeam ? (
                  <span className="text-xs text-muted">
                    {namesOf(collective.targetTeam.memberUids)}
                  </span>
                ) : null}
              </p>
              <p className="text-sm">
                {t(
                  collective.mode === 'collective'
                    ? 'wishes.teamCard.present'
                    : 'wishes.teamCard.perMember',
                  {
                    team: assignedTargetLabel,
                    names: namesOf(gate.recipientUids) || assignedTargetLabel,
                  },
                )}
              </p>
            </>
          ) : (
            <p className="text-sm">{t('wishes.teamCard.pending')}</p>
          )}
          {collective.ownTeam && settings.enableCoordination ? (
            <p className="pt-1 text-xs text-muted">
              <a
                href={`#/g/${groupId}/team/${collective.ownTeam.id}/room`}
                className="inline-flex items-center gap-1.5 font-semibold text-secondary underline-offset-2 hover:underline"
              >
                <Icon name="forum" size={15} />
                {t('wishes.teamRoom')}
              </a>{' '}
              · {t('wishes.teamRoomHint')}
            </p>
          ) : null}
        </section>
      ) : null}

      {directed && (directed.ownTeam || directed.selfGivesTo.length > 0) ? (
        <section className="space-y-2 rounded-2xl border border-border bg-surface p-4">
          <p className="text-sm font-semibold">{t('wishes.directed.title')}</p>
          {directed.ownTeam ? (
            <p className="text-sm">
              <span className="font-semibold">{directed.ownTeam.name}</span>{' '}
              <span className="text-xs text-muted">{namesOf(directed.ownTeam.memberUids)}</span>
            </p>
          ) : null}
          {directed.teamGivesTo.length > 0 ? (
            <p className="text-sm">
              {t('wishes.directed.teamGivesTo', {
                team: directed.ownTeam?.name ?? '',
                targets: directed.teamGivesTo.map(unitLabel).join(', '),
              })}
            </p>
          ) : null}
          {directed.selfGivesTo.length > 0 ? (
            <p className="text-sm">
              {t('wishes.directed.selfGivesTo', {
                targets: directed.selfGivesTo.map(unitLabel).join(', '),
              })}
            </p>
          ) : null}
          {directed.ownTeam &&
          directed.teamGivesTo.length === 0 &&
          directed.selfGivesTo.length === 0 ? (
            <p className="text-sm text-muted">{t('wishes.directed.none')}</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <a
              href={`#/g/${groupId}/associations`}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-secondary underline-offset-2 hover:underline"
            >
              {t('wishes.directed.open')}
            </a>
            {directed.ownTeam && settings.enableCoordination ? (
              <a
                href={`#/g/${groupId}/team/${directed.ownTeam.id}/room`}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-secondary underline-offset-2 hover:underline"
              >
                <Icon name="forum" size={15} />
                {t('wishes.teamRoom')}
              </a>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Dos vistas del mismo tablero, un botón para cambiar. En el móvil ocupa el ancho entero
          (dos mitades grandes para el pulgar); desde `sm` son dos píldoras del tamaño de su texto. */}
      <div
        role="group"
        aria-label={t('wishes.board.label')}
        className="flex gap-1 rounded-xl border border-border bg-surface p-1 sm:w-fit"
      >
        {(['wishes', 'avoid'] as const).map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={board === id}
            onClick={() => setBoard(id)}
            className={`touch-target flex-1 rounded-xl px-3 py-1.5 text-sm font-semibold sm:flex-none ${
              board === id ? 'bg-secondary text-neutral' : 'text-muted hover:text-secondary'
            }`}
          >
            {t(id === 'wishes' ? 'wishes.board.wishes' : 'wishes.board.avoid')}
          </button>
        ))}
      </div>

      {board === 'avoid' ? (
        <AvoidBoard groupId={groupId} members={avoidMembers} viewerUid={viewerUid} />
      ) : (
        <>
          {/* The categories the group actually wrote, as one row of chips. It is a filter, not a
              menu: with nothing chosen the board is what it always was, and an item nobody
              categorised still shows there — that is `inCategory`'s `null` branch. */}
          {categories.length > 0 ? (
            <div
              role="group"
              aria-label={t('wishes.filter.category')}
              className="flex flex-wrap items-center gap-1.5"
            >
              <span className="text-xs text-muted">{t('wishes.filter.category')}</span>
              {[null, ...categories].map((value) => (
                <button
                  key={value ?? '__all'}
                  type="button"
                  aria-pressed={category === value}
                  onClick={() => setCategory(value)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    category === value
                      ? 'bg-secondary text-white'
                      : 'border border-border text-muted hover:border-secondary'
                  }`}
                >
                  {value ?? t('wishes.filter.all')}
                </button>
              ))}
            </div>
          ) : null}

          {/* One card with a number and nothing else. It is the only thing the viewer may know
              about the gifts being prepared for them, and saying it out loud beats a list that
              silently looks complete. */}
          {hiddenForMe > 0 ? (
            <div className="rounded-2xl border border-tertiary/60 bg-tertiary/10 p-4">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <Icon name="visibility_off" size={18} />
                {t('wishes.hiddenCount', { count: hiddenForMe })}
              </p>
              <p className="mt-1 text-xs text-muted">{t('wishes.hiddenHint')}</p>
            </div>
          ) : null}

          <section className="space-y-2">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">{t('wishes.mine')}</h3>
            {mine.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border bg-surface p-4 text-sm text-muted">
                {t('wishes.emptyMine')}
              </p>
            ) : mine.filter(inView).length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border bg-surface p-4 text-sm text-muted">
                {t('wishes.filter.noneInCategory', { category: category ?? '' })}
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {mine.filter(inView).map((wish) => (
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

          {collective && gate.kind === 'assigned' && others.length > 0 ? (
            <div className="space-y-1 pt-2">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">
                {t('wishes.targetCollective', { team: assignedTargetLabel })}
              </h3>
              <p className="text-xs text-muted">
                {t(
                  collective.mode === 'collective'
                    ? 'wishes.targetCollectiveHint'
                    : 'wishes.targetCollectiveHintOne',
                  { count: others.length },
                )}
              </p>
            </div>
          ) : null}

          {others.map((member) => {
            const list = wishes.filter((wish) => wish.recipientUid === member.uid);
            const shown = list.filter(inView);
            // With a filter on, a person with nothing in that category is one line of noise per
            // member; the section only appears when it has something to show.
            if (category !== null && shown.length === 0) return null;
            return (
              <section key={member.uid} className="space-y-2">
                {/* The heading is the way into that person's page: list, blacklist, filters. */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <a
                      href={`#/g/${groupId}/m/${member.uid}`}
                      aria-label={t('member.openTheirs', { name: member.displayName })}
                      className="flex min-w-0 items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted hover:text-secondary"
                    >
                      {member.photoURL ? (
                        <img src={member.photoURL} alt="" width={24} height={24} className="size-6 shrink-0 rounded-full" />
                      ) : null}
                      <span className="min-w-0 truncate">{t('wishes.forName', { name: member.displayName })}</span>
                    </a>
                    {showTeamBadges && teamFor(member.uid) ? (
                      <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted">
                        {teamFor(member.uid)!.name}
                      </span>
                    ) : null}
                  </div>
                  {coordination ? (
                    <a
                      href={`#/g/${groupId}/m/${member.uid}/secret`}
                      aria-label={
                        roomCounts[member.uid]
                          ? t('wishes.secretRoomMessages', { count: roomCounts[member.uid]! })
                          : t('member.secretRoom')
                      }
                      className="touch-target inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-secondary hover:border-secondary"
                    >
                      <Icon name="forum" size={16} />
                      <span>{t('wishes.secretRoom')}</span>
                      {roomCounts[member.uid] && roomCounts[member.uid]! > 0 ? (
                        <span
                          className="grid min-w-5 shrink-0 place-items-center rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold leading-none text-surface"
                          aria-hidden="true"
                        >
                          {roomCounts[member.uid]}
                        </span>
                      ) : null}
                    </a>
                  ) : null}
                </div>
                {list.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-border bg-surface p-4 text-sm text-muted">
                    {t('wishes.emptyOthers', { name: member.displayName })}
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
            );
          })}
        </>
      )}

      <WishSheet
        open={adding}
        onClose={() => setAdding(false)}
        groupId={groupId}
        viewerUid={viewerUid}
        members={members}
        giversByRecipient={giversFor}
        settings={settings}
        role={role}
        onError={onError}
      />

      {/* Keyed by wish: another gift is another form, the same one keeps what you typed. */}
      <WishSheet
        key={edited?.id ?? 'new'}
        open={edited !== null}
        onClose={() => setEditing(null)}
        groupId={groupId}
        viewerUid={viewerUid}
        members={members}
        giversByRecipient={giversFor}
        settings={settings}
        wish={edited}
        role={role}
        customImage={customImages[edited?.id ?? ''] ?? null}
        onError={onError}
        onSaved={() => onInfo?.(t('wishForm.edited'))}
        onDeleted={() => onInfo?.(t('wishForm.deleted'))}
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
