import { useId } from 'react';

/**
 * Animated circular SVG progress ring for the Hero Spend & Budget Vault.
 * Pure SVG with smooth stroke transition (respects prefers-reduced-motion via index.css).
 */
export function BudgetRing({
  percent,
  size = 116,
  strokeWidth = 10,
  status = 'ok',
  label,
  sublabel,
}: {
  percent: number;
  size?: number;
  strokeWidth?: number;
  status?: 'ok' | 'warn' | 'danger' | 'neutral';
  label: string;
  sublabel?: string;
}) {
  const gradId = useId();
  const clamped = Math.min(100, Math.max(0, percent));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  const stops =
    status === 'danger'
      ? ['#fb7185', '#f43f5e']
      : status === 'warn'
        ? ['#fcd34d', '#f59e0b']
        : status === 'neutral'
          ? ['rgba(255,255,255,0.4)', 'rgba(255,255,255,0.2)']
          : ['#5eead4', '#38bdf8'];

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={stops[0]} />
            <stop offset="100%" stopColor={stops[1]} />
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.12)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{
            transition: 'stroke-dashoffset 0.85s cubic-bezier(0.22, 1, 0.36, 1)',
            filter: status === 'neutral' ? undefined : 'drop-shadow(0 0 8px rgba(94, 234, 212, 0.45))',
          }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center leading-tight">
        <span className="text-xl font-bold tabular text-white tracking-[-0.03em]">{label}</span>
        {sublabel && (
          <span className="text-[10px] font-medium uppercase tracking-wider text-teal-100/70 mt-0.5">
            {sublabel}
          </span>
        )}
      </div>
    </div>
  );
}
