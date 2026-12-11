import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import type { Member } from '../data/groups';
import type { Wish } from '../lib/wishes';

const REEL_MS = 2600;

type Phase = 'reel' | 'card';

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
      Array.from({ length: 28 }, (_, index) => ({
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
          className={`confetti-bit absolute top-0 h-2 w-1.5 rounded-sm ${bit.tone}`}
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
 */
export function RevealOverlay({
  open,
  members,
  recipient,
  wishes,
  onClose,
  onOpenList,
}: {
  open: boolean;
  members: Member[];
  recipient: Member | null;
  wishes: Wish[];
  onClose: () => void;
  onOpenList: () => void;
}) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>('reel');

  useEffect(() => {
    if (!open) return;
    setPhase('reel');
    const timer = window.setTimeout(() => setPhase('card'), REEL_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const reel = members.length > 0 ? [...members, ...members] : [];

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-secondary/85 px-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={t('reveal.title')}>
      <div className="relative w-full max-w-sm overflow-hidden rounded-3xl border border-border bg-surface p-6 text-center shadow-[0_12px_32px_rgba(27,42,47,.35)]">
        {phase === 'reel' ? (
          <div className="space-y-4">
            <p className="text-sm font-semibold uppercase tracking-wide text-muted">{t('reveal.title')}</p>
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
            <Confetti />
            <p className="text-sm font-semibold uppercase tracking-wide text-muted">{t('reveal.onlyYou')}</p>

            {recipient ? (
              <div className="flex flex-col items-center gap-3">
                <Avatar member={recipient} size={88} />
                <p className="font-display text-2xl font-bold" aria-live="polite">
                  {t('reveal.yours', { name: recipient.displayName })}
                </p>
              </div>
            ) : (
              <p className="text-muted">{t('draw.notDrawn')}</p>
            )}

            <div className="rounded-2xl bg-neutral p-3 text-left">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">{t('reveal.theirList')}</p>
              {wishes.length === 0 ? (
                <p className="mt-1 text-sm text-muted">{t('reveal.noList')}</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {wishes.slice(0, 4).map((wish) => (
                    <li key={wish.id} className="flex items-center gap-2">
                      <span className="size-8 shrink-0 overflow-hidden rounded-lg bg-primary-soft">
                        {wish.imageUrl ? (
                          <img src={wish.imageUrl} alt="" className="size-full object-cover" />
                        ) : null}
                      </span>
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
    </div>
  );
}
