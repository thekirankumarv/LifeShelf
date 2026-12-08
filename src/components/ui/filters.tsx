'use client';

import { LayoutGrid, List, Search, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Dialog } from '@/components/ui/overlay';
import { Button, Input, cn } from '@/components/ui/primitives';

export type ViewMode = 'grid' | 'list';

/** Grid or list, remembered per page on this device. */
export function useViewMode(key: string, fallback: ViewMode = 'grid') {
  const [view, setView] = useState<ViewMode>(fallback);
  useEffect(() => {
    try {
      const v = localStorage.getItem(key);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read after hydration to match server HTML
      if (v === 'list' || v === 'grid') setView(v);
    } catch {}
  }, [key]);
  const change = (v: ViewMode) => {
    setView(v);
    try {
      localStorage.setItem(key, v);
    } catch {}
  };
  return [view, change] as const;
}

/** Sticky search row with the filter button, view switch and whatever sits under it. */
export function FilterBar({
  q,
  onQ,
  placeholder,
  active,
  onOpenFilters,
  view,
  onView,
  trailing,
  children,
}: {
  q: string;
  onQ: (q: string) => void;
  placeholder: string;
  active: number;
  onOpenFilters: () => void;
  view: ViewMode;
  onView: (v: ViewMode) => void;
  trailing?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 -mx-4 mb-6 bg-paper/80 px-4 pt-2 pb-3 backdrop-blur-xl backdrop-saturate-150 sm:-mx-8 sm:px-8 lg:top-0 lg:-mx-12 lg:px-12 lg:pt-4">
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-muted" />
          <Input type="search" value={q} onChange={(e) => onQ(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="rounded-2xl pl-10 shadow-soft" />
        </div>
        <button
          type="button"
          onClick={onOpenFilters}
          aria-label="Filter and sort"
          className={cn(
            'relative inline-flex h-11 shrink-0 items-center gap-2 rounded-2xl border px-3.5 text-sm font-medium shadow-soft transition-colors active:scale-95',
            active ? 'border-ink bg-ink text-paper' : 'border-line bg-surface text-ink hover:border-line-strong',
          )}
        >
          <SlidersHorizontal className="size-4" />
          <span className="hidden sm:inline">Filter</span>
          {active > 0 && <span className="rounded-full bg-paper px-1.5 text-xs leading-5 font-semibold text-ink tabular">{active}</span>}
        </button>
        <div className="flex shrink-0 rounded-2xl border border-line bg-surface p-1 shadow-soft" role="radiogroup" aria-label="Layout">
          {([['grid', LayoutGrid], ['list', List]] as const).map(([v, Icon]) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={view === v}
              aria-label={v === 'grid' ? 'Grid view' : 'List view'}
              onClick={() => onView(v)}
              className={cn('flex size-[34px] items-center justify-center rounded-xl transition-colors', view === v ? 'bg-ink text-paper' : 'text-muted hover:text-ink')}
            >
              <Icon className="size-4" />
            </button>
          ))}
        </div>
        {trailing}
      </div>
      {children}
    </div>
  );
}

/** Removable pills for filters that live in the sheet, so what is applied is always visible. */
export function ActiveFilters({ pills, onClearAll }: { pills: { label: string; clear: () => void }[]; onClearAll: () => void }) {
  if (!pills.length) return null;
  return (
    <div className="no-scrollbar -mx-1 mt-2 flex items-center gap-1.5 overflow-x-auto px-1">
      {pills.map((p) => (
        <button
          key={p.label}
          type="button"
          onClick={p.clear}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-surface-2 pr-2 pl-3 text-[12.5px] font-medium text-ink-2 transition-colors hover:bg-line"
        >
          {p.label}
          <X className="size-3.5 text-muted" />
        </button>
      ))}
      {pills.length > 1 && (
        <button type="button" onClick={onClearAll} className="h-7 shrink-0 px-2 text-[12.5px] font-medium text-muted hover:text-ink">
          Clear all
        </button>
      )}
    </div>
  );
}

export function FilterSheet({ open, onClose, onReset, count, children }: { open: boolean; onClose: () => void; onReset: () => void; count: number; children: ReactNode }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Filter and sort"
      size="md"
      footer={
        <>
          <Button variant="ghost" className="mr-auto" onClick={onReset}>Reset</Button>
          <Button size="lg" className="min-w-40" onClick={onClose}>Show {count} {count === 1 ? 'result' : 'results'}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-6">{children}</div>
    </Dialog>
  );
}

export function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2.5 text-[12px] font-semibold tracking-[0.06em] text-muted uppercase">{title}</h3>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={title}>{children}</div>
    </section>
  );
}
