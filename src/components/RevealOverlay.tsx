import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { useFocusTrap } from '../lib/useFocusTrap';
import { WishThumb } from './WishThumb';
import { Icon } from './Icon';
import type { Member } from '../data/groups';
import type { Wish } from '../lib/wishes';

const REEL_MS = 1300;

type Phase = 'cover' | 'reel' | 'card';

function Avatar({ member, size = 56 }: { member: Member; size?: number }) {
  return member.photoURL ? (
    <img
      src={member.photoURL}
      alt=""
      width={size}
      height={size}
      className="rounded-full object-cover"
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      aria-hidden="true"
      className="grid place-items-center rounded-full bg-primary-soft font-semibold text-primary"
      style={{ width: size, height: size }}
    >
      {member.displayName.slice(0, 1).toUpperCase()}
    </span>
  );
}

function Confetti() {
  // Deterministic-ish scatter so it looks deliberate rather than random noise.
  const bits = useMemo(
    () =>
      Array.from({ length: 40 }, (_, index) => ({
        left: (index * 37) % 100,
        delay: (index % 7) * 0.12,
        drift: `${((index % 5) - 2) * 24}px`,
        fall: `${2.2 + ((index * 7) % 12) / 10}s`,
        tone: ['bg-tertiary', 'bg-primary', 'bg-success', 'bg-secondary'][index % 4],
      })),
    [],
  );

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {bits.map((bit, index) => (
        <span
          key={index}
          className={`confetti-bit absolute top-0 h-2.5 w-1.5 rounded-sm ${bit.tone}`}
          style={
            {
              left: `${bit.left}%`,
              '--delay': `${bit.delay}s`,
              '--drift': bit.drift,
              '--fall': bit.fall,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

/**
 * The card reveal. Shown once per member per draw: the key that records "already seen"
 * includes the draw timestamp, so a re-draw replays it.
 *
 * It is a dialog but not a `Sheet`: the spec asks for a centred card with confetti and the reel
 * phase has no controls at all, so the panel joins the tab order itself (`tabIndex={-1}`) and the
 * shared `useFocusTrap` holds the keyboard while it is open.
 */
export function RevealOverlay({
  open,
  members,
  recipients,
  present = false,
  teamName,
  targetTeamName,
  wishes,
  onClose,
  onOpenList,
}: {
  open: boolean;
  members: Member[];
  recipients: Member[];
  /** En amigo invisible por colectivos: `true` si el regalo es un present para todo el colectivo. */
  present?: boolean;
  /** Colectivo del espectador y colectivo asignado, para que la tarjeta hable de equipos. */
  teamName?: string | null;
  targetTeamName?: string | null;
  wishes: Wish[];
  onClose: () => void;
  onOpenList: () => void;
}) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>('cover');
  const [tapped, setTapped] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const news = useRef<HTMLParagraphElement>(null);
  const labelId = useId();

  useFocusTrap(panel, open, onClose);

  /**
   * The reel restarts on every open. Reset it while rendering, not in an effect: a re-draw
   * reopens this component without unmounting it, and an effect would paint the previous card for
   * a frame — the focus would land on it and then be lost with it.
   */
  const [reeledFor, setReeledFor] = useState(open);
  if (reeledFor !== open) {
    setReeledFor(open);
    setPhase('cover');
    setTapped(false);
  }

  useEffect(() => {
    if (!open || phase !== 'reel') return;
    const timer = window.setTimeout(() => setPhase('card'), REEL_MS);
    return () => window.clearTimeout(timer);
  }, [open, phase]);

  /**
   * The card lands while the trap holds the focus on the panel. Without this the caret would stay
   * on a panel that no longer says what it said, and the news would go unannounced: it is born
   * together with its text, so it has to be focused to be read.
   */
  useEffect(() => {
    if (!open || phase !== 'card') return;
    news.current?.focus();
  }, [open, phase]);

  if (!open) return null;

  const reel = members.length > 0 ? [...members, ...members] : [];

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-secondary/85 px-4 backdrop-blur-sm">
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelId}
        tabIndex={-1}
        className="relative w-full max-w-sm overflow-hidden rounded-3xl border border-border bg-surface p-6 text-center shadow-[0_12px_32px_rgba(27,42,47,.35)] focus-visible:outline-none"
      >
        {phase === 'cover' ? (
          <div className="space-y-4">
            <p id={labelId} className="text-sm font-semibold uppercase tracking-wide text-muted">
              {t('reveal.tapTitle')}
            </p>
            <button
              type="button"
              onClick={() => {
                setTapped(true);
                setPhase('reel');
              }}
              className="card-pop mx-auto flex h-56 w-44 flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-primary/50 bg-primary-soft text-primary transition-transform hover:scale-[1.02] active:scale-95"
            >
              <Icon name="card_giftcard" size={56} />
              <span className="font-display text-lg font-bold">{t('reveal.tapToOpen')}</span>
            </button>
            <p className="text-xs text-muted">{t('reveal.tapHint')}</p>
          </div>
        ) : phase === 'reel' ? (
          <div className="space-y-4">
            <p id={labelId} className="text-sm font-semibold uppercase tracking-wide text-muted">
              {t('reveal.title')}
            </p>
            <div className="mx-auto h-40 w-24 overflow-hidden rounded-2xl border border-border bg-neutral">
              <div className="reel-track flex flex-col items-center gap-3 py-3">
                {reel.map((member, index) => (
                  <Avatar key={`${member.uid}-${index}`} member={member} size={56} />
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="card-pop relative space-y-4">
            <p id={labelId} className="text-sm font-semibold uppercase tracking-wide text-muted">
              {t('reveal.onlyYou')}
            </p>

            {recipients.length > 0 ? (
              <div className="flex flex-col items-center gap-3">
                <div className="flex flex-wrap justify-center gap-2">
                  {recipients.map((member) => (
                    <Avatar key={member.uid} member={member} size={recipients.length > 1 ? 56 : 88} />
                  ))}
                </div>
                <p
                  ref={news}
                  tabIndex={-1}
                  aria-live="polite"
                  className="font-display text-2xl font-bold focus-visible:outline-none"
                >
                  {teamName && targetTeamName
                    ? t('reveal.teamGivesTo', { target: targetTeamName })
                    : present
                      ? t('reveal.yoursManyPresent', {
                          names: recipients.map((member) => member.displayName).join(', '),
                        })
                      : recipients.length === 1
                        ? t('reveal.yours', { name: recipients[0]?.displayName ?? '' })
                        : t('reveal.yoursMany', { names: recipients.map((member) => member.displayName).join(', ') })}
                </p>
                {teamName && targetTeamName ? (
                  <p className="text-sm text-muted">
                    {present
                      ? t('reveal.teamPresentHint')
                      : t('reveal.teamPerMemberHint', {
                          names: recipients.map((member) => member.displayName).join(', '),
                        })}
                    {' · '}
                    {teamName}
                  </p>
                ) : null}
              </div>
            ) : (
              <p
                ref={news}
                tabIndex={-1}
                aria-live="polite"
                className="text-muted focus-visible:outline-none"
              >
                {t('draw.notDrawn')}
              </p>
            )}

            <div className="rounded-2xl bg-neutral p-3 text-left">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                {recipients.length > 1 ? t('reveal.theirListMany') : t('reveal.theirList')}
              </p>
              {wishes.length === 0 ? (
                <p className="mt-1 text-sm text-muted">
                  {recipients.length > 1 ? t('reveal.noListMany') : t('reveal.noList')}
                </p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {wishes.slice(0, 4).map((wish) => (
                    <li key={wish.id} className="flex items-center gap-2">
                      {/* The stored field is not always a URL (`media`, or a symbol): the shared
                          square resolves it, so an emoji shows as an emoji and a photo the list
                          never fetched does not land here as a broken image. */}
                      <WishThumb wish={wish} className="size-8 rounded-lg" glyphSize={32} />
                      <span className="min-w-0 flex-1 truncate text-sm">{wish.title}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex gap-2">
              {wishes.length > 0 ? (
                <button
                  type="button"
                  onClick={onOpenList}
                  className="touch-target flex-1 rounded-xl border border-secondary px-4 text-sm font-semibold text-secondary"
                >
                  {t('reveal.seeList')}
                </button>
              ) : null}
              <button
                type="button"
                onClick={onClose}
                className="touch-target flex-1 rounded-xl bg-primary px-4 text-sm font-semibold text-surface hover:bg-primary-hover"
              >
                {t('reveal.done')}
              </button>
            </div>
          </div>
        )}
      </div>
      {/* The confetti lives outside the card so it is not clipped by its rounded border and
          falls across the whole screen instead of inside an 8px-tall chip. */}
      {phase === 'card' || (phase === 'reel' && tapped) ? <Confetti /> : null}
    </div>
  );
}
