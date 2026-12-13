import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { Sheet, inputClass } from './Sheet';
import type { GroupSettings } from '../lib/settings';
import type { Member } from '../data/groups';
import { canCreateSurprises, createWish, deleteWish, updateWishDetails, updateWishPrice } from '../data/wishes';
import { fetchMetadata, storeSearchLinks } from '../lib/metadata';
import { parsePriceToCents, priceEdit } from '../lib/money';
import { canDeleteWish, normalizePriority } from '../lib/wishes';
import type { ViewerRole, Wish } from '../lib/wishes';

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
  settings,
  wish = null,
  role,
  onError,
  onSaved,
  onDeleted,
}: {
  open: boolean;
  onClose: () => void;
  groupId: string;
  viewerUid: string;
  members: Member[];
  settings: GroupSettings;
  /** The wish being edited. Absent (or null) means "create a new one". */
  wish?: Wish | null;
  role: ViewerRole;
  onError: (message: string) => void;
  onSaved?: () => void;
  onDeleted?: () => void;
}) {
  const { t } = useI18n();
  // Initialised from the props, not from an effect: the sheet is remounted per wish by its `key`
  // in `WishesTab`, so a live snapshot can never wipe what somebody is typing.
  const [recipientUid, setRecipientUid] = useState(wish?.recipientUid ?? viewerUid);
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
  const [imageUrl, setImageUrl] = useState<string | null>(wish?.imageUrl ?? null);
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

  const editing = wish !== null;
  const canGiftOthers = settings.wishlistMode !== 'strict_list';
  const canDelete = wish !== null && canDeleteWish(wish, viewerUid, role).ok;
  const money = settings.enableMoneyTracking;
  /** Nobody has money on it yet, so deleting one breaks no split and the confirm may say so. */
  const deletionIsQuiet = !wish?.state || wish.state.status === 'available';
  const searchLinks = storeSearchLinks(title);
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
    setStoreName(null);
    setNote(null);
  };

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
      setNote(t('wishForm.metadataFailed'));
      return;
    }
    if (!title.trim()) setTitle(result.data.title);
    setImageUrl(result.data.imageUrl);
    setStoreName(result.data.storeName);
    setUrl(result.data.url);
  };

  const save = async () => {
    if (!title.trim()) {
      onError(t('wishForm.titleRequired'));
      return;
    }
    setBusy(true);
    try {
      if (wish) {
        // The face first (its own field whitelist, no price and no recipient), then the price on
        // its own document: two writes because they are two rules, not one.
        await updateWishDetails(groupId, wish, {
          title: title.trim(),
          description: description.trim() || null,
          category: category.trim() || null,
          url: url.trim() || null,
          imageUrl,
          storeName,
          priority: normalizePriority(priority),
        });
        const edit = priceEdit({ typed: price, visible: wish.state !== null });
        if (edit.write) await updateWishPrice({ groupId, wish, priceCents: edit.cents });
      } else {
        await createWish(groupId, {
          title,
          description: description.trim() || null,
          category: category.trim() || null,
          url: url.trim() || null,
          imageUrl,
          storeName,
          priceCents: parsePriceToCents(price),
          priority: normalizePriority(priority),
          // With the selector withdrawn there is nothing to choose: the item is for the viewer.
          recipientUid: surprisesAllowed === false ? viewerUid : recipientUid,
          createdByUid: viewerUid,
        });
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

  return (
    <Sheet
      open={open}
      title={t(editing ? 'wishForm.editTitle' : 'wishForm.title')}
      onClose={onClose}
      footer={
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
            <button type="button" onClick={onClose} className="touch-target rounded-xl border border-border px-4 text-muted">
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
            <p className="text-sm font-semibold">
              {t('wishForm.recipient')}: <span className="font-normal">{recipientName}</span>
            </p>
          ) : canGiftOthers && surprisesAllowed === false ? (
            <p className="rounded-xl bg-primary-soft px-3 py-2 text-xs text-warning">
              {t('wishForm.surprisesUnavailable')}
            </p>
          ) : canGiftOthers ? (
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
          ) : null}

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

          {note ? <p className="rounded-xl bg-primary-soft px-3 py-2 text-xs text-warning">{note}</p> : null}

          <label className="block text-sm font-semibold">
            {t('wishForm.itemTitle')}
            <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} className={`mt-1 ${inputClass}`} />
          </label>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-sm font-semibold sm:col-span-2">
              {t('wishForm.category')}
              <input value={category} onChange={(event) => setCategory(event.target.value)} className={`mt-1 ${inputClass}`} />
            </label>
            {money && !editing ? (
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

          {money && editing ? (
            <label className="block text-sm font-semibold">
              {t('wishForm.price')}
              <input
                value={price}
                onChange={(event) => setPrice(event.target.value)}
                inputMode="decimal"
                placeholder="39,90"
                className={`numeric mt-1 ${inputClass}`}
              />
              <span className="mt-1 block text-xs font-normal text-muted">
                {wish?.state ? t('wishForm.priceEditable') : t('wishForm.priceUnknown')}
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
