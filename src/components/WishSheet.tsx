import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n';
import { candidateReaders } from '../lib/audience';
import { Sheet, inputClass } from './Sheet';
import { Icon } from './Icon';
import type { GroupSettings } from '../lib/settings';
import type { Member } from '../data/groups';
import {
  canCreateSurprises,
  createWish,
  deleteWish,
  moveWishVisibility,
  updateWishDetails,
  updateWishPrice,
} from '../data/wishes';
import { deleteWishImage, saveWishImage } from '../data/wishImages';
import { SymbolMark } from './WishThumb';
import {
  EMOJI_CHOICES,
  ICON_CHOICES,
  encodeWishSymbol,
  isWishSymbolUrl,
  parseWishSymbol,
  sameSymbol,
  isEmoji,
} from '../lib/symbols';
import type { WishSymbol } from '../lib/symbols';
import { SUGGESTED_CATEGORIES, categoryLabelKey } from '../lib/categories';
import { fetchMetadata, storeSearchLinks } from '../lib/metadata';
import { parsePriceToCents, priceEdit } from '../lib/money';
import { ImageError, prepareImage } from '../lib/images';
import {
  WISH_IMAGE_REF,
  canDeleteWish,
  canMoveVisibility,
  ideaVisibilityOf,
  normalizePriority,
  normalizeViewerUids,
} from '../lib/wishes';
import type { IdeaVisibility, ViewerRole, Wish } from '../lib/wishes';

/**
 * One sheet, two jobs: a new wish, or an existing one (`wish` set).
 *
 * The edit side is the same form on purpose — same fields, same link reader, same store chips —
 * because "edit what you wrote" must not mean a second, poorer screen. It is mounted per wish
 * (`key` in `WishesTab`) and initialises its fields from the props, so a fresh snapshot of the
 * same wish re-renders it without remounting and cannot wipe what is being typed. Two things
 * differ, both because the server says so: the recipient cannot be moved (`recipientUid` is not in
 * the rule's field whitelist), so it is shown, not chosen; and the price is not in this patch at
 * all. It lives in `private/state`, every buyer's split is calculated from it, and B4 froze it at
 * creation (`docs/DATA-MODEL.md §4.2`) — so here it is read-only, and for the recipient of the
 * list not even that: their own buyer space is blind.
 */
export function WishSheet({
  open,
  onClose,
  groupId,
  viewerUid,
  members,
  giversByRecipient,
  settings,
  wish = null,
  defaultRecipientUid,
  role,
  customImage = null,
  onError,
  onSaved,
  onDeleted,
}: {
  open: boolean;
  onClose: () => void;
  groupId: string;
  viewerUid: string;
  members: Member[];
  /**
   * `recipient → the members the draw assigned to them`. When it is known, the "who can see it"
   * list offers the co-givers of that person — the people a secret about their present is told to —
   * instead of the whole group.
   */
  giversByRecipient?: Record<string, string[]>;
  settings: GroupSettings;
  /** The wish being edited. Absent (or null) means "create a new one". */
  wish?: Wish | null;
  /** Who the new wish is for, when the sheet is opened from somebody's page. */
  defaultRecipientUid?: string;
  role: ViewerRole;
  /**
   * The photo already stored under `media/photo` for the wish being edited, if the list has
   * fetched it. The form shows it, and never overwrites it with the link's `og:image`.
   */
  customImage?: string | null;
  onError: (message: string) => void;
  onSaved?: () => void;
  onDeleted?: () => void;
}) {
  const { t } = useI18n();
  // Initialised from the props, not from an effect: the sheet is remounted per wish by its `key`
  // in `WishesTab`, so a live snapshot can never wipe what somebody is typing.
  const [recipientUid, setRecipientUid] = useState(
    wish?.recipientUid ?? defaultRecipientUid ?? viewerUid,
  );
  const [title, setTitle] = useState(wish?.title ?? '');
  const [url, setUrl] = useState(wish?.url ?? '');
  const [description, setDescription] = useState(wish?.description ?? '');
  const [category, setCategory] = useState(wish?.category ?? '');
  /**
   * 1..5, or null. It is the recipient's own ranking, so the card and the wish page show it to
   * everybody; the rules pin the range at the write.
   */
  const [priority, setPriority] = useState<number | null>(wish?.priority ?? null);
  const [price, setPrice] = useState(
    wish?.state?.priceCents != null ? (wish.state.priceCents / 100).toFixed(2) : '',
  );
  /**
   * Where the picture comes from. `imageUrl` is the link's `og:image` (or the `media` marker once a
   * photo is stored); `photo` is the data URL of the picture the person picked, `null` until one is
   * picked or the list delivers the stored one. Picking a photo wins over the link — that is the
   * owner's rule — and removing it goes back to the link's image when there was one.
   */
  // Kept as it is stored, marker included: an edit that does not touch the photo must write the
  // same value back, or saving the title alone would unlink a picture nobody asked to remove.
  const [imageUrl, setImageUrl] = useState<string | null>(wish?.imageUrl ?? null);
  const [photo, setPhoto] = useState<string | null>(null);
  /** A photo picked in this session and not saved yet. */
  const [picked, setPicked] = useState<string | null>(null);
  /**
   * The glyph the person chose instead of a photo (an emoji or a Material icon), stored inside
   * `imageUrl` as `emoji:…` / `icon:…` (`src/lib/symbols.ts`). It starts from whatever the wish
   * already carries, so editing the title of an item that is identified by an emoji keeps it.
   */
  const [symbol, setSymbol] = useState<WishSymbol | null>(() => parseWishSymbol(wish?.imageUrl));
  const [customEmoji, setCustomEmoji] = useState('');
  /** Which chooser is open under the buttons: the emoji grid, the icon grid, or none. */
  const [picking, setPicking] = useState<'emoji' | 'icon' | null>(null);
  /** "Quitar" was pressed: there is no picture at all any more, whatever was stored. */
  const [cleared, setCleared] = useState(false);
  /** The stored photo was removed in this session: the save deletes its document too. */
  const [dropped, setDropped] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const galleryInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const [storeName, setStoreName] = useState<string | null>(wish?.storeName ?? null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  /**
   * `null` until the probe answers. While it is unknown the form behaves as before; when it comes
   * back false, the recipient selector is withdrawn and the reason is said outright instead of
   * letting the person fill a form the server is going to reject.
   */
  const [surprisesAllowed, setSurprisesAllowed] = useState<boolean | null>(null);
  /**
   * The three choices the owner asked for, when the item is for somebody else: the group sees it
   * (today's surprise), only the author does, or only the members the author names. It starts on
   * the behaviour that already existed so a plain "add a wish" writes exactly what it writes today.
   */
  const [visibility, setVisibility] = useState<IdeaVisibility>(() =>
    wish?.type === 'idea' ? (ideaVisibilityOf(wish) ?? 'secret') : 'group',
  );
  /** The named few, without the author and without the recipient (`normalizeViewerUids` fixes both). */
  const [viewers, setViewers] = useState<string[]>(() =>
    (wish?.viewerUids ?? []).filter((uid) => uid !== viewerUid && uid !== wish?.recipientUid),
  );

  const editing = wish !== null;
  /** A gift already bought keeps its price: notes and the rest stay editable, the ticket does not move. */
  const priceLocked = wish?.state?.status === 'bought';
  /**
   * Writing in somebody else's list is no longer the privilege of a mode: an **idea** is allowed
   * even under `strict_list`, because it never appears in that person's list. What `strict_list`
   * still decides is whether the group may see it, which is the `surprises` route and the probe
   * below (`firestore.rules`, the surprise create branch).
   */
  const canGiftOthers = true;
  const gifting = recipientUid !== viewerUid;
  const isIdea = wish?.type === 'idea';
  /** An idea has no buyer space, so the photo and the price do not exist for one. */
  const restricted = visibility !== 'group';
  /** `null` while the probe is in flight: the open option stays available until it says no. */
  const openAllowed = surprisesAllowed !== false;
  const effectiveVisibility: IdeaVisibility =
    visibility === 'group' && gifting && !openAllowed ? 'secret' : visibility;
  const viewerUids = normalizeViewerUids(
    [viewerUid, ...viewers],
    viewerUid,
    recipientUid,
    members.map((member) => member.uid),
  );
  const nextViewers = effectiveVisibility === 'group' ? null : viewerUids;
  const canChangeClass = wish !== null && canMoveVisibility(wish, viewerUid);
  /**
   * Who to offer as a reader: the co-givers of whoever this is for, once a draw exists. Before the
   * draw nobody is assigned, so the whole group is offered rather than an empty checklist.
   */
  const readerCandidates = candidateReaders(
    members.map((member) => ({ uid: member.uid, displayName: member.displayName })),
    {
      authorUid: viewerUid,
      recipientUid,
      assignedGivers: giversByRecipient?.[recipientUid] ?? [],
      chosen: viewers,
    },
  );
  const canDelete = wish !== null && canDeleteWish(wish, viewerUid, role).ok;
  const money = settings.enableMoneyTracking;
  /** Nobody has money on it yet, so deleting one breaks no split and the confirm may say so. */
  const deletionIsQuiet = !wish?.state || wish.state.status === 'available';
  const searchLinks = storeSearchLinks(title);
  /**
   * What the picture slot shows: the photo just picked, the stored one, or the link's `og:image`
   * that came with the item. A symbol is not an image — it is drawn as a glyph in the same square —
   * and a removed picture shows the empty slot again instead of falling back silently.
   */
  const initial = useRef({
    recipientUid: wish?.recipientUid ?? defaultRecipientUid ?? viewerUid,
    title: wish?.title ?? '',
    url: wish?.url ?? '',
    description: wish?.description ?? '',
    category: wish?.category ?? '',
    priority: wish?.priority ?? null,
    price: wish?.state?.priceCents != null ? (wish.state.priceCents / 100).toFixed(2) : '',
    symbol: parseWishSymbol(wish?.imageUrl),
    visibility: wish?.type === 'idea' ? (ideaVisibilityOf(wish) ?? 'secret') : ('group' as IdeaVisibility),
    viewers: (wish?.viewerUids ?? []).filter((uid) => uid !== viewerUid && uid !== wish?.recipientUid).join(','),
    storeName: wish?.storeName ?? null,
    imageUrl: wish?.imageUrl ?? null,
  }).current;
  const dirty =
    recipientUid !== initial.recipientUid ||
    title !== initial.title ||
    url !== initial.url ||
    description !== initial.description ||
    category !== initial.category ||
    priority !== initial.priority ||
    price !== initial.price ||
    visibility !== initial.visibility ||
    viewers.join(',') !== initial.viewers ||
    storeName !== initial.storeName ||
    imageUrl !== initial.imageUrl ||
    !sameSymbol(symbol, initial.symbol) ||
    picked !== null ||
    dropped ||
    cleared;
  const preview = picked
    ? picked
    : cleared
      ? null
      : (photo ??
        (imageUrl === WISH_IMAGE_REF || isWishSymbolUrl(imageUrl) ? null : imageUrl));
  /** The glyph to draw in that square, when the picture is a symbol and no photo won. */
  const glyph = picked ? null : symbol;
  const recipientName =
    recipientUid === viewerUid
      ? t('wishForm.forMyself')
      : (members.find((member) => member.uid === recipientUid)?.displayName ?? '');

  const reset = () => {
    setTitle('');
    setUrl('');
    setDescription('');
    setCategory('');
    setPrice('');
    setImageUrl(null);
    setPhoto(null);
    setPicked(null);
    setSymbol(null);
    setPicking(null);
    setCleared(false);
    setDropped(false);
    setStoreName(null);
    setNote(null);
    setRecipientUid(defaultRecipientUid ?? viewerUid);
    setVisibility('group');
    setViewers([]);
    setPriority(null);
  };

  /**
   * The stored photo arrives from the list as a prop, and it can land after this sheet mounted (the
   * media document is fetched per wish). Only an untouched picker follows it: once the person has
   * picked or dropped something, the prop is the old picture and must not undo the edit.
   */
  useEffect(() => {
    if (picked || dropped) return;
    setPhoto(customImage ?? null);
  }, [customImage, picked, dropped]);

  useEffect(() => {
    if (!open || editing || !canGiftOthers) {
      setSurprisesAllowed(null);
      return;
    }
    const probe = members.find((member) => member.uid !== viewerUid)?.uid;
    if (!probe) {
      setSurprisesAllowed(true);
      return;
    }
    let cancelled = false;
    void canCreateSurprises(groupId, probe).then((allowed) => {
      if (!cancelled) setSurprisesAllowed(allowed);
    });
    return () => {
      cancelled = true;
    };
  }, [open, editing, canGiftOthers, groupId, members, viewerUid]);

  const readLink = async () => {
    if (!url.trim()) return;
    setReading(true);
    setNote(null);
    const result = await fetchMetadata(url);
    setReading(false);
    if (!result.ok) {
      const reasonKey =
        result.reason === 'rate_limited'
          ? 'wishForm.metadataRateLimited'
          : result.reason === 'invalid_url'
            ? 'wishForm.metadataInvalid'
            : 'wishForm.metadataFailed';
      setNote(t(reasonKey));
      return;
    }
    if (!title.trim() && result.data.title) setTitle(result.data.title);
    // The link fills the picture only when nobody chose one: a photo from the phone, an emoji and
    // an icon are decisions, and reading a link afterwards must not throw them away.
    if (!picked && !symbol && !cleared && !photo && result.data.imageUrl) {
      setImageUrl(result.data.imageUrl);
    }
    if (result.data.storeName) setStoreName(result.data.storeName);
    setUrl(result.data.url);
    setNote(result.data.partial ? t('wishForm.metadataPartial') : null);
  };

  /**
   * A file from the gallery or the camera, re-encoded before it is kept anywhere
   * (`src/lib/images.ts`): the phone's original is 2–8 MB and would neither fit a Firestore
   * document nor be worth downloading on the other side of the group.
   */
  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    setPreparing(true);
    setNote(null);
    try {
      const dataUrl = await prepareImage(file);
      setPicked(dataUrl);
      setPhoto(dataUrl);
      setDropped(false);
      setCleared(false);
      // A photo beats a glyph: the square shows the picture the person went and found.
      setSymbol(null);
      setPicking(null);
      setImageUrl(null);
    } catch (error) {
      const tooLarge = error instanceof ImageError && error.code === 'too_large';
      onError(t(tooLarge ? 'wishForm.imageTooLarge' : 'wishForm.imageFailed'));
    } finally {
      setPreparing(false);
    }
  };

  /**
   * "Quitar" says what it means: the item ends up with **no** picture — not with the one it had
   * before, which was the old behaviour's surprise. `dropped` is what makes the save delete the
   * stored `media/photo` document as well.
   */
  const dropPicture = () => {
    setPicked(null);
    setSymbol(null);
    setPicking(null);
    setPhoto(null);
    setCleared(true);
    setDropped(imageUrl === WISH_IMAGE_REF || dropped);
  };

  /** One emoji or one icon, chosen from the grid: it replaces the picture from this moment on. */
  const chooseSymbol = (next: WishSymbol) => {
    setSymbol(next);
    setPicked(null);
    setPhoto(null);
    // A stored photo the glyph replaces leaves with it, or the document would linger under
    // `media/photo` with nothing pointing at it.
    setDropped(imageUrl === WISH_IMAGE_REF || dropped);
    setCleared(false);
    setImageUrl(null);
    setPicking(null);
  };

  const save = async () => {
    if (!title.trim()) {
      onError(t('wishForm.titleRequired'));
      return;
    }
    /**
     * What `imageUrl` will hold after this save, in the order the square shows them: the `media`
     * marker while a photo is in play, the glyph when one was chosen (`emoji:…` / `icon:…`),
     * nothing at all when "Quitar" was pressed, and the field as it was otherwise.
     */
    const nextImageUrl = picked
      ? WISH_IMAGE_REF
      : symbol
        ? encodeWishSymbol(symbol)
        : cleared
          ? null
          : imageUrl;
    setBusy(true);
    try {
      if (wish) {
        /**
         * Two kinds of change on an existing item, and they are not the same write:
         * - the words and the chosen viewers are a field patch (an idea's list is its author's);
         * - the *class* of visibility is a different route, so changing it moves the document
         *   (`moveWishVisibility`), and only while nothing is bought.
         */
        const moving = canChangeClass && (isIdea !== restricted);
        await updateWishDetails(groupId, wish, {
          title: title.trim(),
          description: description.trim() || null,
          category: category.trim() || null,
          url: url.trim() || null,
          imageUrl: nextImageUrl,
          storeName,
          priority: normalizePriority(priority),
          // Only an idea carries the list; a surprise refuses the field.
          ...(isIdea && nextViewers ? { viewerUids: nextViewers } : {}),
        });
        if (moving) {
          await moveWishVisibility({
            groupId,
            wish,
            target: restricted
              ? { kind: 'idea', viewerUids: nextViewers ?? [viewerUid] }
              : { kind: 'surprise' },
          });
        }
        const imageTarget = { ...wish, type: restricted ? ('idea' as const) : undefined };
        if (picked) await saveWishImage(groupId, imageTarget, picked);
        else if (dropped) await deleteWishImage(groupId, imageTarget);
        if (moving) {
          // La foto viaja con el documento cuando cambia de clase (idea ↔ sorpresa).
          if (picked) await saveWishImage(groupId, imageTarget, picked);
          else if (imageUrl === WISH_IMAGE_REF && (photo ?? customImage)) {
            await saveWishImage(groupId, imageTarget, (photo ?? customImage) as string);
          }
          if (wish.imageUrl === WISH_IMAGE_REF) await deleteWishImage(groupId, wish).catch(() => undefined);
        }
        if (!isIdea) {
          const edit = priceEdit({ typed: price, visible: wish.state !== null });
          if (edit.write && !priceLocked) await updateWishPrice({ groupId, wish, priceCents: edit.cents });
        }
      } else {
        const wishId = await createWish(groupId, {
          title,
          description: description.trim() || null,
          category: category.trim() || null,
          url: url.trim() || null,
          imageUrl: nextImageUrl,
          storeName,
          priceCents: parsePriceToCents(price),
          priority: normalizePriority(priority),
          recipientUid,
          createdByUid: viewerUid,
          // Absent for a surprise or a wish of your own; the list is what makes it an idea.
          ...(nextViewers ? { viewerUids: nextViewers } : {}),
        });
        if (picked) {
          await saveWishImage(
            groupId,
            {
              id: wishId,
              recipientUid,
              createdByUid: viewerUid,
              type: nextViewers ? 'idea' : undefined,
            },
            picked,
          );
        }
        // The create sheet stays mounted, so it clears itself for the next wish.
        reset();
      }
      onSaved?.();
      onClose();
    } catch (error) {
      // Since T12 and T53 the client writes to documents the *deployed* ruleset may not know yet
      // (a surprise's path, a price change). A denial there is not "something went wrong": it is a
      // ruleset older than the bundle, and saying so saves an hour of guessing.
      const code = (error as { code?: string }).code;
      onError(code === 'permission-denied' ? t('wishForm.rulesStale') : t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!wish) return;
    setBusy(true);
    try {
      await deleteWish(groupId, wish);
      onDeleted?.();
      onClose();
    } catch {
      onError(t('error.generic'));
      setBusy(false);
      setConfirmingDelete(false);
    }
  };

  /**
   * The owner's three choices, in one place, for the create form and the edit alike. `group` is the
   * surprise the app already had; `secret` and `selected` are the idea, and the person the wish is
   * for is never on the list — the path already keeps them out, and the checklist does not offer
   * them, so the two cannot disagree.
   */
  const visibilityField = (
    <fieldset className="rounded-xl border border-border p-3">
      <legend className="px-1 text-sm font-semibold">{t('wishForm.visibility')}</legend>
      <p className="mb-2 text-xs text-muted">
        {t(gifting ? 'wishForm.visibilityHint' : 'wishForm.visibilityOwnHint')}
      </p>
      <div className="space-y-2">
        {(
          (gifting
            ? [
                ['secret', 'wishForm.visibilitySecret', 'wishForm.visibilitySecretHint'],
                ['selected', 'wishForm.visibilitySelected', 'wishForm.visibilitySelectedHint'],
                ['group', 'wishForm.visibilityGroup', 'wishForm.visibilityGroupHint'],
              ]
            : [
                ['secret', 'wishForm.visibilitySecret', 'wishForm.visibilitySecretHint'],
                ['selected', 'wishForm.visibilitySelected', 'wishForm.visibilitySelectedHint'],
                ['group', 'wishForm.visibilityOwnGroup', 'wishForm.visibilityOwnGroupHint'],
              ]) as readonly (readonly [IdeaVisibility, TranslationKey, TranslationKey])[]
        ).map(([value, label, hint]) => {
          const disabled = value === 'group' && gifting && !openAllowed;
          return (
            <label
              key={value}
              className={`flex items-start gap-2 rounded-lg px-2 py-1.5 text-sm ${
                disabled ? 'opacity-60' : 'cursor-pointer'
              }`}
            >
              <input
                type="radio"
                name={`wish-visibility-${wish?.id ?? 'new'}-${recipientUid}`}
                value={value}
                checked={effectiveVisibility === value}
                disabled={disabled}
                onChange={() => setVisibility(value)}
                className="mt-1"
              />
              <span className="min-w-0">
                <span className="font-semibold">{t(label)}</span>
                <span className="block text-xs text-muted">
                  {t(disabled ? 'wishForm.visibilityGroupOff' : hint)}
                </span>
              </span>
            </label>
          );
        })}
      </div>
      {effectiveVisibility !== 'group' ? (
        <div className="mt-3 space-y-1.5 border-t border-border pt-2">
          <p className="text-xs font-semibold text-muted">
            {t('wishForm.viewers', { count: viewerUids.length })}
          </p>
          {readerCandidates.map((candidate) => (
              <label key={candidate.uid} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={viewers.includes(candidate.uid)}
                  onChange={(event) =>
                    setViewers((current) =>
                      event.target.checked
                        ? [...current, candidate.uid]
                        : current.filter((uid) => uid !== candidate.uid),
                    )
                  }
                />
                <span className="truncate">{candidate.displayName}</span>
              </label>
            ))}
          <p className="pt-1 text-xs text-muted">
            {t(gifting ? 'wishForm.viewersHint' : 'wishForm.viewersOwnHint')}
          </p>
        </div>
      ) : null}
      {(() => {
        const readerNames = viewerUids
          .filter((uid) => uid !== viewerUid && uid !== recipientUid)
          .map((uid) => members.find((member) => member.uid === uid)?.displayName ?? uid);
        const sees =
          effectiveVisibility === 'secret'
            ? t('wishForm.whoSeesSecret')
            : effectiveVisibility === 'selected'
              ? readerNames.length > 0
                ? t('wishForm.whoSeesSelected', { names: readerNames.join(', ') })
                : t('wishForm.whoSeesSelectedNone')
              : gifting
                ? t('wishForm.whoSeesGroup', { name: recipientName })
                : t('wishForm.whoSeesOwnGroup');
        return (
          <div className="mt-3 rounded-xl border border-dashed border-border bg-neutral/40 p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
              {t('wishForm.previewTitle')}
            </p>
            <div className="mt-2 flex gap-2 rounded-xl border border-tertiary bg-tertiary/20 p-2">
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface text-secondary">
                <Icon name="card_giftcard" size={20} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">
                  {title.trim() || t('wishes.noTitle')}
                </span>
                {description.trim() ? (
                  <span className="block line-clamp-2 text-xs text-muted">{description.trim()}</span>
                ) : null}
                <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-secondary/50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-secondary">
                  <Icon name={effectiveVisibility === 'group' ? 'redeem' : 'lock'} size={12} />
                  {effectiveVisibility === 'secret'
                    ? t('wishes.visibility.secret')
                    : effectiveVisibility === 'selected'
                      ? t('wishes.visibility.selected', { count: viewerUids.length })
                      : t(gifting ? 'wishes.visibility.surprise' : 'wishes.visibility.public')}
                </span>
              </span>
            </div>
            <p className="mt-2 text-xs text-muted">{sees}</p>
          </div>
        );
      })()}
    </fieldset>
  );

  return (
    <Sheet
      open={open}
      title={t(editing ? 'wishForm.editTitle' : 'wishForm.title')}
      onClose={onClose}
      dirty={dirty && !busy}
      footer={(requestClose) =>
        confirmingDelete ? (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void remove()}
              className="touch-target flex-1 rounded-xl bg-danger px-4 font-semibold text-surface disabled:opacity-50"
            >
              {busy ? t('common.saving') : t('wishForm.deleteYes')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmingDelete(false)}
              className="touch-target rounded-xl border border-border px-4 text-muted disabled:opacity-50"
            >
              {t('wishForm.deleteNo')}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void save()}
              className="touch-target flex-1 rounded-xl bg-primary px-4 font-semibold text-surface hover:bg-primary-hover disabled:opacity-50"
            >
              {busy ? t('common.saving') : t(editing ? 'wishForm.saveEdit' : 'wishForm.save')}
            </button>
            <button type="button" onClick={requestClose} className="touch-target rounded-xl border border-border px-4 text-muted">
              {t('common.cancel')}
            </button>
          </>
        )
      }
    >
      {confirmingDelete && wish ? (
        // One step, then the footer holds the two answers: no second dialog on top of this one.
        <div className="space-y-3">
          <p className="text-sm">
            {t(deletionIsQuiet ? 'wishForm.deleteConfirm' : 'wishForm.deleteConfirmActive', {
              title: wish.title || t('wishes.noTitle'),
            })}
          </p>
          <p className="text-xs text-muted">{t('wishForm.deleteUndo')}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {editing ? (
            <div className="space-y-3">
              <p className="text-sm font-semibold">
                {t('wishForm.recipient')}: <span className="font-normal">{recipientName}</span>
              </p>
              {/* Who may read it is the author's call, and it stays editable — moving between the
                  classes is a move of the document, so it is only offered while nobody bought. */}
              {canChangeClass ? visibilityField : null}
            </div>
          ) : (
            <>
              <label className="block text-sm font-semibold">
                {t('wishForm.recipient')}
                <select
                  value={recipientUid}
                  onChange={(event) => setRecipientUid(event.target.value)}
                  className={`mt-1 ${inputClass}`}
                >
                  <option value={viewerUid}>{t('wishForm.forMyself')}</option>
                  {members
                    .filter((member) => member.uid !== viewerUid)
                    .map((member) => (
                      <option key={member.uid} value={member.uid}>
                        {member.displayName}
                      </option>
                    ))}
                </select>
              </label>
              {visibilityField}
            </>
          )}

          <label className="block text-sm font-semibold">
            {t('wishForm.url')}
            <span className="ml-1 font-normal text-muted">({t('common.optional')})</span>
            <div className="mt-1 flex gap-2">
              <input
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://"
                type="url"
                className={inputClass}
              />
              <button
                type="button"
                onClick={() => void readLink()}
                disabled={reading || !url.trim()}
                className="touch-target shrink-0 rounded-xl border border-secondary px-3 text-sm font-semibold text-secondary disabled:opacity-50"
              >
                {reading ? t('wishForm.fetching') : t('wishForm.fetch')}
              </button>
            </div>
            <span className="mt-1 block text-xs font-normal text-muted">{t('wishForm.urlHint')}</span>
          </label>

          {/* The picture: the link supplies one when it can, a photo from the phone overrides it,
              and an emoji or an icon identifies the item when there is no picture at all — which
              is most of the time, and is what the initials in the card's square were failing to
              do. Two file inputs, not one with a toggle — `capture` is what opens the camera
              directly on a phone, and a file picker without it is the gallery. Ideas have their
              own `media/photo` branch, so they can carry a photo too. */}
          <div>
            <p className="text-sm font-semibold">{t('wishForm.image')}</p>
            <div className="mt-2 flex items-start gap-3">
              <span className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-xl bg-primary-soft">
                {preview ? (
                  <img src={preview} alt="" className="size-full object-cover" />
                ) : glyph ? (
                  <SymbolMark symbol={glyph} />
                ) : (
                  <Icon name="image" size={26} className="text-muted" />
                )}
              </span>
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={preparing}
                    onClick={() => galleryInput.current?.click()}
                    className="touch-target inline-flex items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-semibold text-secondary hover:border-secondary disabled:opacity-50"
                  >
                    <Icon name="photo_library" size={18} />
                    {t('wishForm.imageGallery')}
                  </button>
                  <button
                    type="button"
                    disabled={preparing}
                    onClick={() => cameraInput.current?.click()}
                    className="touch-target inline-flex items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-semibold text-secondary hover:border-secondary disabled:opacity-50"
                  >
                    <Icon name="photo_camera" size={18} />
                    {t('wishForm.imageCamera')}
                  </button>
                  {/* Hidden with a picture of any kind: an emoji is not *instead of* a photo,
                      it is what fills the square when there is none. */}
                  {!preview && !glyph ? (
                    <>
                      <button
                        type="button"
                        aria-expanded={picking === 'emoji'}
                        disabled={preparing}
                        onClick={() => setPicking((current) => (current === 'emoji' ? null : 'emoji'))}
                        className={`touch-target inline-flex items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold disabled:opacity-50 ${
                          picking === 'emoji'
                            ? 'border-secondary bg-secondary text-white'
                            : 'border-border text-secondary hover:border-secondary'
                        }`}
                      >
                        <Icon name="redeem" size={18} />
                        {t('wishForm.imageEmoji')}
                      </button>
                      <button
                        type="button"
                        aria-expanded={picking === 'icon'}
                        disabled={preparing}
                        onClick={() => setPicking((current) => (current === 'icon' ? null : 'icon'))}
                        className={`touch-target inline-flex items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold disabled:opacity-50 ${
                          picking === 'icon'
                            ? 'border-secondary bg-secondary text-white'
                            : 'border-border text-secondary hover:border-secondary'
                        }`}
                      >
                        <Icon name="image" size={18} />
                        {t('wishForm.imageIcon')}
                      </button>
                    </>
                  ) : null}
                  {preview || glyph ? (
                    <button
                      type="button"
                      disabled={preparing}
                      onClick={dropPicture}
                      className="touch-target inline-flex items-center gap-1.5 rounded-xl border border-danger/40 px-3 text-sm font-semibold text-danger hover:border-danger disabled:opacity-50"
                    >
                      <Icon name="delete" size={18} />
                      {t('wishForm.imageRemove')}
                    </button>
                  ) : null}
                </div>
                <p className="text-xs text-muted">
                  {preparing
                    ? t('wishForm.imagePreparing')
                    : picking
                      ? t(picking === 'emoji' ? 'wishForm.iconEmoji' : 'wishForm.iconIcon')
                      : t('wishForm.imageHint')}
                </p>
                {picking ? (
                  <div
                    role="group"
                    aria-label={t(picking === 'emoji' ? 'wishForm.iconEmoji' : 'wishForm.iconIcon')}
                    className="grid grid-cols-5 gap-2.5 sm:grid-cols-7"
                  >
                    {picking === 'emoji'
                      ? EMOJI_CHOICES.map((emoji) => {
                          const choice: WishSymbol = { kind: 'emoji', value: emoji };
                          return (
                            <button
                              key={emoji}
                              type="button"
                              aria-pressed={sameSymbol(symbol, choice)}
                              aria-label={emoji}
                              onClick={() => chooseSymbol(choice)}
                              className={`grid size-12 place-items-center rounded-xl text-2xl transition-colors ${
                                sameSymbol(symbol, choice)
                                  ? 'bg-primary-soft ring-2 ring-secondary'
                                  : 'hover:bg-neutral'
                              }`}
                            >
                              {emoji}
                            </button>
                          );
                        })
                      : ICON_CHOICES.map((name) => {
                          const choice: WishSymbol = { kind: 'icon', value: name };
                          return (
                            <button
                              key={name}
                              type="button"
                              aria-pressed={sameSymbol(symbol, choice)}
                              aria-label={name.replace(/_/g, ' ')}
                              onClick={() => chooseSymbol(choice)}
                              className={`grid size-12 place-items-center rounded-xl transition-colors ${
                                sameSymbol(symbol, choice)
                                  ? 'bg-primary-soft text-secondary ring-2 ring-secondary'
                                  : 'text-muted hover:bg-neutral hover:text-secondary'
                              }`}
                            >
                              <Icon name={name} size={24} />
                            </button>
                          );
                        })}
                  </div>
                ) : null}
                {picking === 'emoji' ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <input
                      value={customEmoji}
                      onChange={(event) => setCustomEmoji(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          if (isEmoji(customEmoji)) {
                            chooseSymbol({ kind: 'emoji', value: customEmoji.trim() });
                            setCustomEmoji('');
                          }
                        }
                      }}
                      maxLength={8}
                      placeholder={t('wishForm.customEmojiPlaceholder')}
                      aria-label={t('wishForm.customEmoji')}
                      className="w-28 rounded-xl border border-border px-3 py-2 text-center text-lg"
                    />
                    <button
                      type="button"
                      disabled={!isEmoji(customEmoji)}
                      onClick={() => {
                        chooseSymbol({ kind: 'emoji', value: customEmoji.trim() });
                        setCustomEmoji('');
                      }}
                      className="touch-target rounded-xl border border-border px-3 text-sm font-semibold text-secondary disabled:opacity-50"
                    >
                      {t('wishForm.customEmojiAdd')}
                    </button>
                    <span className="text-xs text-muted">{t('wishForm.customEmojiHint')}</span>
                  </div>
                ) : null}
                {!preview && !glyph ? (
                  <p className="text-xs text-muted">{t('wishForm.symbolHint')}</p>
                ) : null}
              </div>
            </div>
            {/* `sr-only`, not `hidden`: a display:none input is skipped by some Android WebViews
                when the click is synthetic, and this costs nothing. */}
            <input
              ref={galleryInput}
              type="file"
              accept="image/*"
              aria-label={t('wishForm.imageGallery')}
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                // Cleared so choosing the same file twice fires again.
                event.target.value = '';
                void pickPhoto(file);
              }}
            />
            <input
              ref={cameraInput}
              type="file"
              accept="image/*"
              capture="environment"
              aria-label={t('wishForm.imageCamera')}
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                void pickPhoto(file);
              }}
            />
          </div>

          {note ? <p className="rounded-xl bg-primary-soft px-3 py-2 text-xs text-warning">{note}</p> : null}

          <label className="block text-sm font-semibold">
            {t('wishForm.itemTitle')}
            <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} className={`mt-1 ${inputClass}`} />
          </label>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="block text-sm font-semibold sm:col-span-2">
              <label className="block">
                {t('wishForm.category')}
                <input value={category} onChange={(event) => setCategory(event.target.value)} className={`mt-1 ${inputClass}`} />
              </label>
              {/* The chips are a shortlist, not a closed list: the field above still takes any
                  word, and tapping one writes its label — which is what the list filters by later
                  (`src/lib/categories.ts` explains why the label and not a key is stored). */}
              <div
                role="group"
                aria-label={t('wishForm.category')}
                className="mt-2 flex flex-wrap gap-1.5"
              >
                {SUGGESTED_CATEGORIES.map((id) => {
                  const label = t(categoryLabelKey(id));
                  const active = category.trim() === label;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setCategory(active ? '' : label)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        active
                          ? 'bg-secondary text-white'
                          : 'border border-border text-muted hover:border-secondary hover:text-secondary'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 text-xs font-normal text-muted">{t('wishForm.categoryHint')}</p>
            </div>
            {money && !restricted && !editing ? (
              <label className="block text-sm font-semibold">
                {t('wishForm.price')}
                <input
                  value={price}
                  onChange={(event) => setPrice(event.target.value)}
                  inputMode="decimal"
                  placeholder="39,90"
                  className={`numeric mt-1 ${inputClass}`}
                />
              </label>
            ) : null}
          </div>

          {money && !restricted && editing ? (
            <label className="block text-sm font-semibold">
              {t('wishForm.price')}
              <input
                value={price}
                onChange={(event) => setPrice(event.target.value)}
                inputMode="decimal"
                placeholder="39,90"
                disabled={priceLocked}
                className={`numeric mt-1 ${inputClass} disabled:opacity-60`}
              />
              <span className="mt-1 block text-xs font-normal text-muted">
                {priceLocked
                  ? t('wishForm.priceLocked')
                  : wish?.state
                    ? t('wishForm.priceEditable')
                    : t('wishForm.priceUnknown')}
              </span>
            </label>
          ) : null}

          <div>
            <p className="text-sm font-semibold">{t('wishForm.priority')}</p>
            <p className="mt-0.5 text-xs text-muted">{t('wishForm.priorityHint')}</p>
            <div className="mt-2 flex gap-1.5" role="group" aria-label={t('wishForm.priority')}>
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={priority === value}
                  onClick={() => setPriority((current) => (current === value ? null : value))}
                  className={`h-9 w-9 rounded-lg border text-sm font-semibold tabular-nums ${
                    priority !== null && priority >= value
                      ? 'border-secondary bg-secondary text-white'
                      : 'border-border text-muted'
                  }`}
                >
                  {value}
                </button>
              ))}
              {priority !== null ? (
                <button
                  type="button"
                  onClick={() => setPriority(null)}
                  className="touch-target ml-1 rounded-lg px-2 text-xs text-muted underline"
                >
                  {t('wishForm.priorityNone')}
                </button>
              ) : null}
            </div>
          </div>

          <label className="block text-sm font-semibold">
            {t('wishForm.description')}
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={2}
              className={`mt-1 py-2 ${inputClass}`}
            />
          </label>

          {searchLinks.length > 0 ? (
            <div>
              <p className="text-sm font-semibold">{t('wishForm.searchTitle')}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {searchLinks.map((link) => (
                  <a
                    key={link.id}
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-full border border-border px-3 py-1 text-xs hover:border-secondary"
                  >
                    {link.name}
                  </a>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted">{t('wishForm.searchHint')}</p>
          )}

          {canDelete ? (
            <div className="border-t border-border pt-4">
              <button
                type="button"
                onClick={() => setConfirmingDelete(true)}
                className="touch-target text-sm font-semibold text-danger"
              >
                {t('wishForm.delete')}
              </button>
            </div>
          ) : null}
        </div>
      )}
    </Sheet>
  );
}
