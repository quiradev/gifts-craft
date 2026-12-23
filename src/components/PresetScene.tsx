import type { GameMode } from '../lib/settings';

/**
 * Small animated SVG scene for each group preset.
 *
 * Pure SVG + CSS keyframes (no animation library): the same picture is used on the preset
 * cards of the create-group wizard, in its "more info" sheet and in the group's rules
 * explanation, so what a person chooses at creation is what they see again inside the group.
 * `teams` switches the Secret Santa scene to the collective draw. Decorative only: the card
 * or sheet around it carries the text, so the SVG is `aria-hidden`.
 */
export function PresetScene({
  mode,
  teams = false,
  className = '',
}: {
  mode: GameMode;
  teams?: boolean;
  className?: string;
}) {
  const label = { 'aria-hidden': true, focusable: false } as const;
  const frame = `block w-full ${className}`;

  if (mode === 'secret_santa' && teams) {
    return (
      <svg viewBox="0 0 180 110" className={frame} {...label}>
        <g className="ps-dash-group" fill="none" stroke="var(--color-primary)" strokeWidth="1.6" strokeLinecap="round">
          <path d="M56 32 C74 20, 106 20, 124 32" className="ps-dash" strokeDasharray="4 6" />
          <path d="M136 50 C130 70, 112 82, 98 88" className="ps-dash" strokeDasharray="4 6" />
          <path d="M82 88 C68 82, 50 70, 44 50" className="ps-dash" strokeDasharray="4 6" />
        </g>
        {[
          { x: 8, y: 16, dots: [24, 40] },
          { x: 122, y: 16, dots: [24, 40] },
          { x: 64, y: 70, dots: [22, 40] },
        ].map((box, index) => (
          <g key={index}>
            <rect
              x={box.x}
              y={box.y}
              width="50"
              height="26"
              rx="9"
              fill="var(--color-primary-soft)"
              stroke="var(--color-primary)"
              strokeWidth="1.2"
            />
            {box.dots.map((dx) => (
              <circle key={dx} cx={box.x + dx} cy={box.y + 13} r="5" fill="var(--color-secondary)" opacity="0.75" />
            ))}
          </g>
        ))}
        <g className="ps-bob">
          <rect x="84" y="42" width="12" height="10" rx="2" fill="var(--color-primary)" />
          <path d="M84 45h12 M90 42v-3" stroke="var(--color-primary-hover)" strokeWidth="1.4" strokeLinecap="round" />
        </g>
      </svg>
    );
  }

  if (mode === 'secret_santa') {
    return (
      <svg viewBox="0 0 180 110" className={frame} {...label}>
        <circle
          cx="90"
          cy="56"
          r="36"
          fill="none"
          stroke="var(--color-border)"
          strokeWidth="1.6"
          strokeDasharray="4 6"
          className="ps-dash"
        />
        <g className="ps-orbit" style={{ transformOrigin: '90px 56px' }}>
          <g transform="translate(90 18)">
            <rect x="-8" y="-6" width="16" height="12" rx="2.5" fill="var(--color-primary)" />
            <path d="M-8 -2h16 M0 -6v-3" stroke="var(--color-primary-hover)" strokeWidth="1.4" strokeLinecap="round" />
          </g>
        </g>
        {[
          [90, 20],
          [126, 56],
          [90, 92],
          [54, 56],
        ].map(([x, y], index) => (
          <g key={index} transform={`translate(${x} ${y})`}>
            <circle r="9" fill="var(--color-surface)" stroke="var(--color-primary)" strokeWidth="1.4" />
            <circle cy="-2.5" r="3" fill="var(--color-secondary)" />
            <path d="M-5 6.5c1.5-4.5 8.5-4.5 10 0" fill="var(--color-secondary)" opacity="0.8" />
          </g>
        ))}
      </svg>
    );
  }

  if (mode === 'all_to_all') {
    return (
      <svg viewBox="0 0 180 110" className={frame} {...label}>
        {[
          [30, 24],
          [150, 24],
          [30, 86],
          [150, 86],
        ].map(([x, y], index) => (
          <g key={index} className="ps-pulse" style={{ animationDelay: `${index * 0.35}s` }}>
            <line
              x1={x}
              y1={y}
              x2="90"
              y2="56"
              stroke="var(--color-primary)"
              strokeWidth="1.5"
              strokeDasharray="4 5"
              className="ps-dash"
            />
            <g transform={`translate(${x} ${y})`}>
              <circle r="9" fill="var(--color-primary-soft)" stroke="var(--color-primary)" strokeWidth="1.3" />
              <circle cy="-2.5" r="3" fill="var(--color-secondary)" />
              <path d="M-5 6.5c1.5-4.5 8.5-4.5 10 0" fill="var(--color-secondary)" opacity="0.8" />
            </g>
          </g>
        ))}
        <g className="ps-bob">
          <rect x="76" y="46" width="28" height="22" rx="5" fill="var(--color-primary)" />
          <path d="M76 53h28 M90 46v-5" stroke="var(--color-tertiary)" strokeWidth="2" strokeLinecap="round" />
          <path d="M84 46c0-4 6-4 6 0c0-4 6-4 6 0" fill="none" stroke="var(--color-tertiary)" strokeWidth="2" />
        </g>
      </svg>
    );
  }

  if (mode === 'birthday_pot') {
    return (
      <svg viewBox="0 0 180 110" className={frame} {...label}>
        {[36, 72, 108, 144].map((x, index) => (
          <g key={x} transform={`translate(${x} 16)`}>
            <circle r="8" fill="var(--color-primary-soft)" stroke="var(--color-primary)" strokeWidth="1.2" />
            <circle cy="-2" r="2.6" fill="var(--color-secondary)" />
            <path d="M-4.5 6c1.5-4 7.5-4 9 0" fill="var(--color-secondary)" opacity="0.8" />
            <line x1="0" y1="9" x2="0" y2="22" stroke="var(--color-border)" strokeWidth="1.4" />
            <circle
              cx="0"
              cy="26"
              r="3"
              fill="var(--color-tertiary)"
              className="ps-coin"
              style={{ animationDelay: `${index * 0.5}s` }}
            />
          </g>
        ))}
        <g className="ps-pulse">
          <rect x="60" y="70" width="60" height="30" rx="8" fill="var(--color-surface)" stroke="var(--color-primary)" strokeWidth="1.6" />
          <rect x="85" y="66" width="10" height="38" rx="2" fill="var(--color-primary)" />
          <rect x="60" y="80" width="60" height="10" fill="var(--color-primary)" opacity="0.85" />
        </g>
      </svg>
    );
  }

  if (mode === 'blind_bag') {
    return (
      <svg viewBox="0 0 180 110" className={frame} {...label}>
        <g className="ps-bob">
          <path
            d="M60 46h60c2 10 8 20 8 34a12 12 0 0 1-12 12H64a12 12 0 0 1-12-12c0-14 6-24 8-34z"
            fill="var(--color-primary-soft)"
            stroke="var(--color-primary)"
            strokeWidth="1.6"
          />
          <rect x="72" y="38" width="36" height="10" rx="5" fill="var(--color-tertiary)" />
          <path d="M78 38c-4-7 4-10 6-3c2-7 10-4 6 3" fill="none" stroke="var(--color-tertiary)" strokeWidth="2" />
        </g>
        {[
          { x: 70, y: 64, d: 0 },
          { x: 94, y: 58, d: 0.4 },
          { x: 110, y: 72, d: 0.8 },
        ].map((q) => (
          <text
            key={q.x}
            x={q.x}
            y={q.y}
            fontSize="16"
            fontWeight="700"
            fill="var(--color-primary)"
            className="ps-bob"
            style={{ animationDelay: `${q.d}s` }}
          >
            ?
          </text>
        ))}
        <g className="ps-pulse">
          <circle cx="44" cy="40" r="2.5" fill="var(--color-tertiary)" />
          <circle cx="138" cy="54" r="2" fill="var(--color-tertiary)" />
        </g>
      </svg>
    );
  }

  // custom: sliders and a switch, the picture of "tune every rule"
  return (
    <svg viewBox="0 0 180 110" className={frame} {...label}>
      {[
        { y: 30, knob: 58, delay: '0s' },
        { y: 55, knob: 108, delay: '0.4s' },
        { y: 80, knob: 78, delay: '0.8s' },
      ].map((row) => (
        <g key={row.y}>
          <line x1="28" y1={row.y} x2="152" y2={row.y} stroke="var(--color-border)" strokeWidth="3" strokeLinecap="round" />
          <line x1="28" y1={row.y} x2={row.knob} y2={row.y} stroke="var(--color-primary)" strokeWidth="3" strokeLinecap="round" />
          <circle
            cx={row.knob}
            cy={row.y}
            r="6"
            fill="var(--color-surface)"
            stroke="var(--color-primary)"
            strokeWidth="2.2"
            className="ps-knob"
            style={{ animationDelay: row.delay }}
          />
        </g>
      ))}
      <g className="ps-pulse">
        <rect x="64" y="8" width="52" height="14" rx="7" fill="var(--color-primary-soft)" stroke="var(--color-primary)" strokeWidth="1.2" />
        <circle cx="72" cy="15" r="4" fill="var(--color-primary)" />
        <circle cx="84" cy="15" r="3" fill="var(--color-secondary)" opacity="0.6" />
        <circle cx="96" cy="15" r="3" fill="var(--color-secondary)" opacity="0.6" />
      </g>
    </svg>
  );
}
