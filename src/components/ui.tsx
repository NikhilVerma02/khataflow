import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';

export function Card({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`card-surface rounded-3xl p-5 sm:p-6 ${className}`}>{children}</div>;
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  action,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div className="space-y-1.5 min-w-0">
        {eyebrow && (
          <p className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft border border-accent/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-accent-ink">
            <span className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse-soft" />
            {eyebrow}
          </p>
        )}
        <h1 className="text-2xl sm:text-[32px] font-bold tracking-[-0.035em] text-ink leading-tight">
          {title}
        </h1>
        {subtitle && <p className="text-sm text-ink-muted leading-relaxed">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </header>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  variant = 'primary',
  className = '',
  children,
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  const styles: Record<ButtonVariant, string> = {
    primary:
      'bg-gradient-to-b from-accent to-accent-hover text-accent-contrast btn-glow disabled:opacity-50',
    secondary:
      'bg-surface-subtle/90 text-ink border border-line hover:border-accent/40 hover:bg-surface disabled:opacity-50',
    ghost: 'bg-transparent text-ink-muted hover:text-ink hover:bg-surface-subtle/80',
    danger: 'bg-danger-soft text-danger hover:opacity-90 border border-danger/15',
  };

  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-2xl px-4 min-h-[44px] text-sm font-semibold transition-all duration-200 active:scale-[0.97] cursor-pointer disabled:cursor-not-allowed ${styles[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function Chip({
  selected = false,
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { selected?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={`inline-flex items-center gap-1.5 rounded-2xl px-3.5 min-h-[44px] text-sm font-medium transition-all duration-200 active:scale-[0.96] cursor-pointer border whitespace-nowrap ${
        selected
          ? 'bg-accent-soft text-accent-ink border-accent/55 shadow-[inset_0_0_0_1px_var(--brand-accent)] font-semibold'
          : 'bg-surface-subtle/80 text-ink border-line hover:border-line-strong hover:bg-surface'
      } ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
  className = '',
}: {
  label: string;
  htmlFor?: string;
  error?: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <label
        htmlFor={htmlFor}
        className="block text-xs font-semibold tracking-wide text-ink-muted"
      >
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-ink-soft">{hint}</p>
      ) : null}
    </div>
  );
}

export function Input({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`w-full min-h-[44px] rounded-2xl border border-line bg-surface-subtle/80 px-3.5 text-[15px] text-ink placeholder:text-ink-soft outline-none transition-all duration-200 focus:border-accent focus:bg-surface focus:ring-3 focus:ring-accent-soft ${className}`}
      {...props}
    />
  );
}

export function Select({ className = '', children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={`w-full min-h-[44px] rounded-2xl border border-line bg-surface-subtle/80 px-3.5 text-[15px] text-ink outline-none transition-all duration-200 focus:border-accent focus:bg-surface focus:ring-3 focus:ring-accent-soft ${className}`}
      {...props}
    >
      {children}
    </select>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="card-surface rounded-3xl px-6 py-12 text-center flex flex-col items-center gap-3.5">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-accent-soft to-transparent border border-accent/20 text-accent-ink shadow-inner">
        {icon}
      </div>
      <div className="space-y-1 max-w-sm">
        <h3 className="text-base font-semibold text-ink">{title}</h3>
        <p className="text-sm text-ink-muted leading-relaxed">{description}</p>
      </div>
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}
