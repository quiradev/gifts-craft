import { useState } from 'react';
import { useI18n } from '../i18n';
import { Sheet, inputClass } from './Sheet';
import type { GroupSettings } from '../lib/settings';
import type { Member } from '../data/groups';
import { createWish } from '../data/wishes';
import { fetchMetadata, storeSearchLinks } from '../lib/metadata';
import { parsePriceToCents } from '../lib/money';

export function AddWishSheet({
  open,
  onClose,
  groupId,
  viewerUid,
  members,
  settings,
  onError,
}: {
  open: boolean;
  onClose: () => void;
  groupId: string;
  viewerUid: string;
  members: Member[];
  settings: GroupSettings;
  onError: (message: string) => void;
}) {
  const { t } = useI18n();
  const [recipientUid, setRecipientUid] = useState(viewerUid);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [price, setPrice] = useState('');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [storeName, setStoreName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const canGiftOthers = settings.wishlistMode !== 'strict_list';
  const searchLinks = storeSearchLinks(title);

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
      await createWish(groupId, {
        title,
        description: description.trim() || null,
        category: category.trim() || null,
        url: url.trim() || null,
        imageUrl,
        storeName,
        priceCents: parsePriceToCents(price),
        recipientUid,
        createdByUid: viewerUid,
      });
      reset();
      onClose();
    } catch {
      onError(t('error.generic'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      title={t('wishForm.title')}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => void save()}
            className="touch-target flex-1 rounded-xl bg-primary px-4 font-semibold text-surface hover:bg-primary-hover disabled:opacity-50"
          >
            {busy ? t('common.saving') : t('wishForm.save')}
          </button>
          <button type="button" onClick={onClose} className="touch-target rounded-xl border border-border px-4 text-muted">
            {t('common.cancel')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {canGiftOthers ? (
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
          {settings.enableMoneyTracking ? (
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
      </div>
    </Sheet>
  );
}
