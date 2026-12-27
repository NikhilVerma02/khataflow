import { Check, ChevronDown, Search } from 'lucide-react';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';

export interface FancySelectOption {
  value: string;
  label: string;
  description?: string;
  badge?: string;
  badgeTone?: 'accent' | 'muted';
  icon?: ReactNode;
  dotColor?: string;
}

/**
 * Attractive, accessible custom dropdown menu matching KhataFlow's glass fintech UI.
 * Supports icons, descriptions, badges, optional search, keyboard navigation, and footer links.
 */
export function FancySelect({
  id,
  value,
  options,
  onChange,
  placeholder = 'Select an option…',
  ariaLabel,
  searchable,
  disabled = false,
  footer,
}: {
  id?: string;
  value: string;
  options: FancySelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  searchable?: boolean;
  disabled?: boolean;
  footer?: ReactNode;
}) {
  const autoId = useId();
  const triggerId = id ?? `fancy-select-${autoId}`;
  const listboxId = `${triggerId}-listbox`;

  const containerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const showSearch = searchable ?? options.length > 6;
  const selected = useMemo(() => options.find((o) => o.value === value), [options, value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.description?.toLowerCase().includes(q) ?? false),
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (open && showSearch) {
      window.setTimeout(() => searchRef.current?.focus(), 20);
    }
  }, [open, showSearch]);

  const toggleOpen = () => {
    if (disabled) return;
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        const idx = options.findIndex((o) => o.value === value);
        setActiveIndex(idx >= 0 ? idx : 0);
        setQuery('');
      }
      return next;
    });
  };

  const handleSelect = (optValue: string) => {
    onChange(optValue);
    setOpen(false);
    setQuery('');
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement | HTMLInputElement>) => {
    if (disabled) return;
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      toggleOpen();
      return;
    }
    if (!open) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % Math.max(1, filtered.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + Math.max(1, filtered.length)) % Math.max(1, filtered.length));
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      handleSelect(filtered[activeIndex].value);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        id={triggerId}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        onClick={toggleOpen}
        onKeyDown={handleKeyDown}
        className={`group flex w-full items-center justify-between gap-2.5 min-h-[46px] rounded-2xl border px-3.5 text-left transition-all duration-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
          open
            ? 'border-accent bg-surface ring-3 ring-accent-soft shadow-sm'
            : 'border-line bg-surface-subtle/85 hover:border-accent/40 hover:bg-surface'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {selected?.icon && (
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-accent-soft/80 text-accent-ink">
              {selected.icon}
            </span>
          )}
          {selected?.dotColor && (
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: selected.dotColor }}
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`text-[15px] truncate ${
                  selected ? 'font-semibold text-ink' : 'text-ink-soft'
                }`}
              >
                {selected ? selected.label : placeholder}
              </span>
              {selected?.badge && (
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    selected.badgeTone === 'accent'
                      ? 'bg-accent-soft text-accent-ink'
                      : 'bg-surface-subtle text-ink-soft'
                  }`}
                >
                  {selected.badge}
                </span>
              )}
            </div>
          </div>
        </div>

        <ChevronDown
          className={`h-4 w-4 shrink-0 text-ink-soft transition-transform duration-200 ${
            open ? 'rotate-180 text-accent-ink' : 'group-hover:text-ink'
          }`}
        />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          className="absolute left-0 right-0 z-40 mt-2 rounded-2xl border border-line-strong bg-surface-elevated shadow-2xl overflow-hidden animate-enter"
        >
          {showSearch && (
            <div className="p-2 border-b border-line bg-surface-subtle/50">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-soft" />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIndex(0);
                  }}
                  onKeyDown={handleKeyDown}
                  placeholder="Search options…"
                  className="w-full min-h-[36px] rounded-xl border border-line bg-surface pl-8 pr-3 text-xs text-ink placeholder:text-ink-soft outline-none focus:border-accent"
                />
              </div>
            </div>
          )}

          <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5">
            {filtered.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-ink-soft">No matching options</p>
            ) : (
              filtered.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleSelect(opt.value)}
                    className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 min-h-[42px] text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-accent-soft text-accent-ink'
                        : isActive
                          ? 'bg-surface-subtle text-ink'
                          : 'text-ink hover:bg-surface-subtle/75'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      {opt.icon && (
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                            isSelected
                              ? 'bg-accent text-accent-contrast'
                              : 'bg-surface-subtle text-ink-muted'
                          }`}
                        >
                          {opt.icon}
                        </span>
                      )}
                      {opt.dotColor && (
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: opt.dotColor }}
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold truncate">{opt.label}</span>
                          {opt.badge && (
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                opt.badgeTone === 'accent'
                                  ? 'bg-accent-soft text-accent-ink border border-accent/25'
                                  : 'bg-surface-subtle text-ink-soft'
                              }`}
                            >
                              {opt.badge}
                            </span>
                          )}
                        </div>
                        {opt.description && (
                          <p className="text-[11px] text-ink-soft truncate mt-0.5">
                            {opt.description}
                          </p>
                        )}
                      </div>
                    </div>

                    {isSelected && <Check className="h-4 w-4 shrink-0 text-accent-ink" />}
                  </button>
                );
              })
            )}
          </div>

          {footer && (
            <div className="border-t border-line bg-surface-subtle/40 px-3 py-2">{footer}</div>
          )}
        </div>
      )}
    </div>
  );
}
