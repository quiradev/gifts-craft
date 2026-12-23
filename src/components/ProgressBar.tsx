/**
 * One horizontal progress bar, the same chrome the Expenses tab always used for the viewer's
 * budget. Shared by every per-person, gift-count and debt bar so the track, the rounding and
 * the danger fill cannot drift between them.
 */
export function ProgressBar({
  percent,
  over = false,
  label,
  className = '',
}: {
  percent: number;
  over?: boolean;
  label: string;
  className?: string;
}) {
  const value = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      aria-label={label}
      className={`h-2 overflow-hidden rounded-full bg-neutral ${className}`}
    >
      <div
        className={`h-full rounded-full ${over ? 'bg-danger' : 'bg-primary'}`}
        style={{ width: `${value}%` }}
      />
    </div>
  );
}
