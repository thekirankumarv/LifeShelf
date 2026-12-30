'use client';

import { addDays, format, parseISO } from 'date-fns';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Check,
  CheckSquare,
  ChevronRight,
  ImageIcon,
  Maximize2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ItemImage, ItemSection } from '@/lib/db';
import { openItemDialog, useItems, useNow, useSettings, type ItemView } from '@/lib/hooks';
import { SECTIONS, deleteItems, getItemImageBlob, packLabel, quantityLabel, setDisposed, soonDaysFor } from '@/lib/items';
import { ITEM_STATUS_LABEL, describeExpiry, type ItemStatus } from '@/lib/item-rules';
import { DriveAuthError } from '@/lib/google/drive';
import { Dialog, Peek, closeDialogThen, confirm, toast, useLongPress, usePreview } from '@/components/ui/overlay';
import { ActiveFilters, FilterBar, FilterGroup, FilterSheet, useViewMode } from '@/components/ui/filters';
import { Button, Chip, EmptyState, IconButton, PageHeader, cn } from '@/components/ui/primitives';

type Filter = 'active' | ItemStatus | 'all';
type Sort = 'expiry' | 'name' | 'added';
const SORT_LABEL: Record<Sort, string> = { expiry: 'Expiring first', name: 'Name', added: 'Recently added' };
const WITHIN = [7, 30, 90] as const;

const TONE: Record<ItemStatus, { badge: string; dot: string; text: string }> = {
  fresh: { badge: 'bg-covered-soft text-covered', dot: 'bg-covered', text: 'text-covered' },
  expiring: { badge: 'bg-expiring-soft text-expiring', dot: 'bg-expiring', text: 'text-expiring' },
  expired: { badge: 'bg-expired text-white', dot: 'bg-white', text: 'text-expired' },
  disposed: { badge: 'bg-surface-2 text-muted', dot: 'bg-muted', text: 'text-muted' },
};

function ItemBadge({ status }: { status: ItemStatus }) {
  const t = TONE[status];
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap', t.badge)}>
      <span className={cn('size-1.5 rounded-full', t.dot)} />
      {ITEM_STATUS_LABEL[status]}
    </span>
  );
}

export function SectionIcon({ section, className }: { section: ItemSection; className?: string }) {
  const Icon = SECTIONS[section].icon;
  return <Icon className={className} />;
}

export default function ItemsPage({ section }: { section: ItemSection }) {
  const cfg = SECTIONS[section];
  const items = useItems(section);
  const settings = useSettings();
  const now = useNow();
  const params = useSearchParams();
  const router = useRouter();
  const initial = params.get('filter');
  const [filter, setFilter] = useState<Filter>(initial === 'expired' || initial === 'expiring' ? initial : 'active');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState<Sort>('expiry');
  const [within, setWithin] = useState<number | null>(null);
  const [sheet, setSheet] = useState(false);
  const [peek, setPeek] = useState<ItemView | null>(null);
  const [view, setView] = useViewMode(`mw.view.${section}`);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [deleting, setDeleting] = useState<ItemView[] | null>(null);
  const openId = Number(params.get('item')) || null;
  const open = items?.find((i) => i.id === openId) ?? null;
  const setOpen = (id: number | null) =>
    id ? router.replace(`${cfg.path}?item=${id}`, { scroll: false }) : closeDialogThen(() => router.replace(cfg.path, { scroll: false }));

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: items?.length ?? 0, active: 0 };
    items?.forEach((i) => {
      c[i.derived] = (c[i.derived] ?? 0) + 1;
      if (i.derived !== 'disposed') c.active++;
    });
    return c;
  }, [items]);

  const today = format(now, 'yyyy-MM-dd');
  const results = useMemo(() => {
    if (!items) return [];
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const rank: Record<ItemStatus, number> = { expired: 0, expiring: 1, fresh: 2, disposed: 3 };
    return items
      .filter((i) => (filter === 'all' ? true : filter === 'active' ? i.derived !== 'disposed' : i.derived === filter))
      .filter((i) => !category || i.category === category)
      .filter((i) => !within || (i.expiryDate >= today && i.expiryDate <= format(addDays(now, within), 'yyyy-MM-dd')))
      .filter((i) => {
        if (!terms.length) return true;
        const hay = [i.name, i.brand, i.category, i.strength, i.batchNumber, i.prescribedFor, i.storage, i.notes].join(' ').toLowerCase();
        return terms.every((t) => hay.includes(t));
      })
      .sort((a, b) => {
        if (sort === 'name') return a.name.localeCompare(b.name);
        if (sort === 'added') return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
        return rank[a.derived] - rank[b.derived] || a.expiryDate.localeCompare(b.expiryDate);
      });
  }, [items, filter, category, q, sort, within, today, now]);

  // Only categories in use, in the section's order, so the row stays short.
  const usedCategories = useMemo(() => {
    const n = new Map<string, number>();
    items?.forEach((i) => i.category && n.set(i.category, (n.get(i.category) ?? 0) + 1));
    return [...cfg.categories, ...[...n.keys()].filter((c) => !cfg.categories.includes(c))].filter((c) => n.has(c)).map((c) => [c, n.get(c)!] as const);
  }, [items, cfg.categories]);

  const expired = items?.filter((i) => i.derived === 'expired') ?? [];
  const toggle = (id: number) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
  };
  const selectedItems = (items ?? []).filter((i) => selected.has(i.id!));

  const markDisposed = async (list: ItemView[], disposed = true) => {
    await setDisposed(list.map((i) => i.id!), disposed);
    toast(disposed ? `${list.length} marked as disposed` : `${list.length} moved back to your ${cfg.nounPlural}`);
    stopSelecting();
  };

  const filters: Filter[] = ['active', 'expiring', 'expired', 'fresh', 'disposed', 'all'];
  const filterLabel = (f: Filter) => (f === 'active' ? 'In use' : f === 'all' ? 'All' : ITEM_STATUS_LABEL[f]);
  const pills = [
    category && { label: category, clear: () => setCategory('') },
    within && { label: `Within ${within} days`, clear: () => setWithin(null) },
    sort !== 'expiry' && { label: SORT_LABEL[sort], clear: () => setSort('expiry') },
  ].filter((p): p is { label: string; clear: () => void } => !!p);
  const resetFilters = () => {
    setFilter('active');
    setCategory('');
    setWithin(null);
    setSort('expiry');
  };
  const open_ = (i: ItemView) => (selecting ? toggle(i.id!) : setOpen(i.id!));
  const onPeek = (i: ItemView) => (selecting ? toggle(i.id!) : setPeek(i));

  return (
    <div className={cn(selecting && 'pb-36 lg:pb-24')}>
      <PageHeader
        title={cfg.title}
        subtitle={items ? `${counts.active} in use${counts.disposed ? `, ${counts.disposed} disposed` : ''}. Alerts ${soonDaysFor(settings, section)} days before expiry.` : ' '}
        actions={<Button icon={<Plus className="size-4" />} onClick={() => openItemDialog(section)}>{cfg.addLabel}</Button>}
      />

      {expired.length > 0 && filter !== 'disposed' && (
        <div role="alert" className="mb-6 flex flex-wrap items-center gap-4 rounded-3xl border border-expired bg-expired-soft px-5 py-4">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-expired text-white">
            <AlertTriangle className="size-5" />
          </span>
          <div className="min-w-0 flex-1 basis-56">
            <div className="font-medium text-expired">
              {expired.length} {expired.length === 1 ? cfg.noun : cfg.nounPlural} expired
            </div>
            <p className="text-sm text-ink-2">
              {cfg.expiredBanner}
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button size="sm" variant="secondary" onClick={() => (setSelecting(true), setSelected(new Set(expired.map((i) => i.id!))))}>Select expired</Button>
            <Button size="sm" variant="danger" icon={<Archive className="size-4" />} onClick={async () => {
              if (await confirm({ title: `Mark ${expired.length} as disposed?`, body: `${expired.map((i) => i.name).join(', ')}. They move to Disposed, where you can delete them or bring them back.`, confirm: 'Mark disposed' }))
                await markDisposed(expired);
            }}>
              Mark all disposed
            </Button>
          </div>
        </div>
      )}

      <FilterBar
        q={q}
        onQ={setQ}
        placeholder={`Search ${cfg.nounPlural}`}
        active={pills.length}
        onOpenFilters={() => setSheet(true)}
        view={view}
        onView={setView}
        trailing={
          <IconButton label={selecting ? 'Done selecting' : 'Select'} onClick={() => (selecting ? stopSelecting() : setSelecting(true))} className={cn('size-11 shrink-0 rounded-3xl border shadow-soft', selecting ? 'border-ink bg-ink text-paper hover:bg-ink hover:text-paper' : 'border-line bg-surface')}>
            <CheckSquare className="size-4" />
          </IconButton>
        }
      >
        <div className="no-scrollbar -mx-1 mt-3 flex gap-2 overflow-x-auto px-1" role="radiogroup" aria-label="Status">
          {filters.map((f) => (
            <Chip key={f} active={filter === f} onClick={() => setFilter(f)}>
              {filterLabel(f)}
              <span className="ml-1.5 opacity-60 tabular">{counts[f] ?? 0}</span>
            </Chip>
          ))}
        </div>
        <ActiveFilters pills={pills} onClearAll={resetFilters} />
      </FilterBar>

      <FilterSheet open={sheet} onClose={() => setSheet(false)} onReset={resetFilters} count={results.length}>
        <FilterGroup title="Status">
          {filters.map((f) => (
            <Chip key={f} active={filter === f} onClick={() => setFilter(f)}>
              {filterLabel(f)}
              <span className="ml-1.5 opacity-60 tabular">{counts[f] ?? 0}</span>
            </Chip>
          ))}
        </FilterGroup>
        {usedCategories.length > 0 && (
          <FilterGroup title={cfg.categoryLabel}>
            <Chip active={!category} onClick={() => setCategory('')}>Any</Chip>
            {usedCategories.map(([c, n]) => (
              <Chip key={c} active={category === c} onClick={() => setCategory(category === c ? '' : c)}>
                {c}
                <span className="ml-1.5 opacity-60 tabular">{n}</span>
              </Chip>
            ))}
          </FilterGroup>
        )}
        <FilterGroup title="Expires">
          <Chip active={!within} onClick={() => setWithin(null)}>Any time</Chip>
          {WITHIN.map((d) => (
            <Chip key={d} active={within === d} onClick={() => setWithin(d)}>Within {d} days</Chip>
          ))}
        </FilterGroup>
        <FilterGroup title="Sort by">
          {(Object.keys(SORT_LABEL) as Sort[]).map((k) => (
            <Chip key={k} active={sort === k} onClick={() => setSort(k)}>{SORT_LABEL[k]}</Chip>
          ))}
        </FilterGroup>
      </FilterSheet>

      {!items ? null : items.length === 0 ? (
        <EmptyState
          icon={<SectionIcon section={section} className="size-6" />}
          title={`No ${cfg.nounPlural} yet`}
          body={cfg.empty}
          action={<Button onClick={() => openItemDialog(section)}>{cfg.addLabel}</Button>}
        />
      ) : results.length === 0 ? (
        <EmptyState
          icon={<Search className="size-6" />}
          title="Nothing here"
          body="Try another filter or search."
          action={(q || pills.length > 0 || filter !== 'active') && <Button variant="secondary" icon={<X className="size-4" />} onClick={() => (setQ(''), resetFilters())}>Clear search and filters</Button>}
        />
      ) : view === 'grid' ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4">
          {results.map((i) => (
            <ItemTile key={i.id} item={i} now={now} selecting={selecting} selected={selected.has(i.id!)} onClick={() => open_(i)} onPeek={() => onPeek(i)} />
          ))}
        </div>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {results.map((i) => (
            <ItemCard key={i.id} item={i} now={now} selecting={selecting} selected={selected.has(i.id!)} onClick={() => open_(i)} onPeek={() => onPeek(i)} />
          ))}
        </div>
      )}

      <ItemPeek
        item={peek}
        now={now}
        onClose={() => setPeek(null)}
        onOpen={(i) => setOpen(i.id!)}
        onSelect={(i) => (setSelecting(true), setSelected(new Set([i.id!])))}
        onDisposed={(i, d) => markDisposed([i], d)}
        onDelete={(i) => setDeleting([i])}
      />

      {selecting && (
        <div className="fixed inset-x-0 bottom-[calc(5.5rem+max(0.75rem,env(safe-area-inset-bottom)))] z-40 flex justify-center px-4 lg:bottom-6 lg:pl-[248px]">
          <div className="flex w-full max-w-2xl flex-wrap items-center gap-2 rounded-2xl bg-ink p-2 pl-4 text-paper shadow-float">
            <span className="mr-auto text-sm font-medium tabular">{selected.size} selected</span>
            <Button size="sm" variant="ghost" className="text-paper hover:bg-paper/10" onClick={() => setSelected(new Set(results.map((i) => i.id!)))}>Select all</Button>
            <Button size="sm" variant="ghost" className="text-paper hover:bg-paper/10" disabled={!selected.size} icon={<Archive className="size-4" />} onClick={() => markDisposed(selectedItems)}>Disposed</Button>
            <Button size="sm" variant="danger" disabled={!selected.size} icon={<Trash2 className="size-4" />} onClick={() => setDeleting(selectedItems)}>Delete</Button>
            <IconButton label="Stop selecting" onClick={stopSelecting} className="text-paper/70 hover:bg-paper/10 hover:text-paper"><X className="size-4" /></IconButton>
          </div>
        </div>
      )}

      <ItemDetail item={open} now={now} onClose={() => setOpen(null)} onDelete={(i) => setDeleting([i])} onDisposed={(i, d) => (setOpen(null), markDisposed([i], d))} />
      <DeleteChecklist items={deleting} onClose={() => setDeleting(null)} onDone={() => (setDeleting(null), stopSelecting(), setOpen(null))} />
    </div>
  );
}

type CardProps = { item: ItemView; now: Date; selecting: boolean; selected: boolean; onClick: () => void; onPeek: () => void };

function itemSubtitle(item: ItemView) {
  return [item.strength, item.brand, item.unit ? quantityLabel(item.quantity, item.unit) : item.quantity > 1 && `×${item.quantity}`, packLabel(item)].filter(Boolean).join(', ');
}

function expiryText(item: ItemView, now: Date) {
  return item.derived === 'disposed' ? `Disposed ${item.disposedAt ? format(parseISO(item.disposedAt), 'MMM d') : ''}` : describeExpiry(item.expiryDate, now);
}

function Tick({ on }: { on: boolean }) {
  return (
    <span className={cn('flex size-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors', on ? 'border-focus bg-focus text-white' : 'border-line-strong bg-surface/80')}>
      {on && <Check className="size-3.5" strokeWidth={3} />}
    </span>
  );
}

function ItemCard({ item, now, selecting, selected, onClick, onPeek }: CardProps) {
  const expired = item.derived === 'expired';
  const thumb = item.images.find((i) => i.thumb)?.thumb;
  const press = useLongPress(onPeek);
  return (
    <button
      onClick={onClick}
      {...press}
      aria-pressed={selecting ? selected : undefined}
      className={cn(
        'pressable group flex w-full min-w-0 items-center gap-3.5 rounded-3xl border p-2.5 pr-4 text-left shadow-soft hover:shadow-float',
        expired ? 'border-expired/40 bg-surface' : 'border-line bg-surface hover:border-line-strong',
        item.derived === 'disposed' && 'opacity-70',
        selected && 'border-focus ring-2 ring-focus/30',
      )}
    >
      {selecting && <Tick on={selected} />}
      <span className="relative flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-surface-2">
        {thumb ? <img src={thumb} alt="" draggable={false} className="size-full object-cover" /> : <SectionIcon section={item.section} className="size-6 text-muted" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold tracking-tight">{item.name}</span>
        <span className="mt-0.5 block truncate text-[13px] text-muted">{itemSubtitle(item) || item.category || SECTIONS[item.section].kind}</span>
        <span className={cn('mt-1.5 flex items-center gap-1.5 truncate text-[13px] font-medium tabular', TONE[item.derived].text)}>
          <span className={cn('size-1.5 shrink-0 rounded-full', expired ? 'bg-expired' : TONE[item.derived].dot)} />
          {expiryText(item, now)}
        </span>
      </span>
      {!selecting && <ChevronRight className="size-4 shrink-0 text-muted/70" />}
    </button>
  );
}

function ItemTile({ item, now, selecting, selected, onClick, onPeek }: CardProps) {
  const expired = item.derived === 'expired';
  const thumb = item.images.find((i) => i.thumb)?.thumb;
  const press = useLongPress(onPeek);
  return (
    <button
      onClick={onClick}
      {...press}
      aria-pressed={selecting ? selected : undefined}
      className={cn(
        'pressable group flex w-full min-w-0 flex-col overflow-hidden rounded-3xl border bg-surface p-1.5 text-left shadow-soft hover:shadow-float',
        expired ? 'border-expired/40' : 'border-line hover:border-line-strong',
        item.derived === 'disposed' && 'opacity-70',
        selected && 'border-focus ring-2 ring-focus/30',
      )}
    >
      <span className={cn('relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-[18px]', thumb ? 'bg-surface-2' : SECTIONS[item.section].tone)}>
        {thumb ? (
          <img src={thumb} alt="" draggable={false} className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
        ) : (
          <SectionIcon section={item.section} className="size-8 opacity-80" />
        )}
        <span className="absolute top-2 left-2"><ItemBadge status={item.derived} /></span>
        {selecting && <span className="absolute top-2 right-2"><Tick on={selected} /></span>}
      </span>
      <span className="min-w-0 px-2 pt-2.5 pb-2">
        <span className="block truncate text-[14.5px] font-semibold tracking-tight">{item.name}</span>
        <span className="mt-0.5 block truncate text-[12.5px] text-muted">{itemSubtitle(item) || item.category || SECTIONS[item.section].kind}</span>
        <span className={cn('mt-1.5 block truncate text-[12.5px] font-medium tabular', TONE[item.derived].text)}>{expiryText(item, now)}</span>
      </span>
    </button>
  );
}

function ItemPeek({
  item,
  now,
  onClose,
  onOpen,
  onSelect,
  onDisposed,
  onDelete,
}: {
  item: ItemView | null;
  now: Date;
  onClose: () => void;
  onOpen: (i: ItemView) => void;
  onSelect: (i: ItemView) => void;
  onDisposed: (i: ItemView, disposed: boolean) => void;
  onDelete: (i: ItemView) => void;
}) {
  if (!item) return null;
  const cfg = SECTIONS[item.section];
  const thumb = item.images.find((i) => i.thumb)?.thumb;
  const disposed = item.derived === 'disposed';
  const facts = [
    ['Expires', format(parseISO(item.expiryDate), 'MMM d, yyyy')],
    [cfg.categoryLabel, item.category],
    ['Quantity', quantityLabel(item.quantity, item.unit)],
    [cfg.fields.storage ? 'Kept in' : cfg.brandLabel, cfg.fields.storage ? item.storage : item.brand],
  ].filter(([, v]) => v);
  return (
    <Peek
      open
      onClose={onClose}
      actions={[
        { label: 'Open', icon: <Maximize2 className="size-[18px]" />, onSelect: () => onOpen(item) },
        { label: 'Edit', icon: <Pencil className="size-[18px]" />, onSelect: () => openItemDialog(item.section, item.id) },
        disposed
          ? { label: 'Move back', icon: <ArchiveRestore className="size-[18px]" />, onSelect: () => onDisposed(item, false) }
          : { label: 'Mark disposed', icon: <Archive className="size-[18px]" />, onSelect: () => onDisposed(item, true) },
        { label: 'Select', icon: <CheckSquare className="size-[18px]" />, onSelect: () => onSelect(item) },
        { label: 'Delete', icon: <Trash2 className="size-[18px]" />, onSelect: () => onDelete(item), danger: true },
      ]}
    >
      <div className={cn('relative flex aspect-[16/10] items-center justify-center', thumb ? 'bg-surface-2' : cfg.tone)}>
        {thumb ? <img src={thumb} alt="" className="size-full object-cover" /> : <SectionIcon section={item.section} className="size-12 opacity-80" />}
        <span className="absolute top-3 left-3"><ItemBadge status={item.derived} /></span>
      </div>
      <div className="p-5">
        <h2 className="font-display text-xl font-semibold tracking-tight wrap-anywhere">{item.name}</h2>
        {itemSubtitle(item) && <p className="mt-0.5 text-sm text-muted">{itemSubtitle(item)}</p>}
        <p className={cn('mt-3 font-display text-lg font-semibold tracking-tight tabular', TONE[item.derived].text)}>{expiryText(item, now)}</p>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
          {facts.map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-xs text-muted">{k}</dt>
              <dd className="truncate font-medium tabular">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Peek>
  );
}

function ItemDetail({
  item,
  now,
  onClose,
  onDelete,
  onDisposed,
}: {
  item: ItemView | null;
  now: Date;
  onClose: () => void;
  onDelete: (i: ItemView) => void;
  onDisposed: (i: ItemView, disposed: boolean) => void;
}) {
  const [photo, setPhoto] = useState<ItemImage | null>(null);
  if (!item) return <Dialog open={false} onClose={onClose} title="">{null}</Dialog>;
  const cfg = SECTIONS[item.section];
  const expired = item.derived === 'expired';
  const day = (d?: string) => (d ? format(parseISO(d), 'MMMM d, yyyy') : null);
  const rows: [string, ReactNode][] = [
    ['Expires', day(item.expiryDate)],
    ['Manufactured', day(item.manufactureDate)],
    ['Bought', day(item.purchaseDate)],
    ['Quantity', quantityLabel(item.quantity, item.unit)],
    ['Size', packLabel(item)],
    [cfg.categoryLabel, item.category],
    [cfg.brandLabel, item.brand],
    ...(cfg.fields.medical
      ? ([['Strength', item.strength], ['Batch', item.batchNumber], ['Prescribed for', item.prescribedFor], ['Dosage', item.dosage]] as [string, ReactNode][])
      : []),
    ...(cfg.fields.storage ? ([['Kept in', item.storage]] as [string, ReactNode][]) : []),
  ];

  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={item.name}
      footer={
        <>
          <Button variant="ghost" className="mr-auto text-expired" icon={<Trash2 className="size-4" />} onClick={() => onDelete(item)}>Delete</Button>
          {item.derived === 'disposed' ? (
            <Button variant="secondary" icon={<ArchiveRestore className="size-4" />} onClick={() => onDisposed(item, false)}>Move back</Button>
          ) : (
            <Button variant={expired ? 'danger' : 'secondary'} icon={<Archive className="size-4" />} onClick={() => onDisposed(item, true)}>Mark disposed</Button>
          )}
          <Button icon={<Pencil className="size-4" />} onClick={() => closeDialogThen(() => (onClose(), openItemDialog(item.section, item.id)))}>Edit</Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className={cn('rounded-2xl px-5 py-4', expired ? 'bg-expired text-white' : item.derived === 'expiring' ? 'bg-expiring-soft' : item.derived === 'disposed' ? 'bg-surface-2' : 'bg-covered-soft')}>
          <div className={cn('font-display text-2xl font-semibold tracking-tight', !expired && TONE[item.derived].text)}>
            {item.derived === 'disposed' ? 'Disposed' : describeExpiry(item.expiryDate, now)}
          </div>
          <p className={cn('mt-0.5 text-sm', expired ? 'text-white/85' : 'text-ink-2')}>
            {expired
              ? cfg.expiredAdvice
              : item.derived === 'disposed'
                ? `Marked disposed${item.disposedAt ? ` on ${format(parseISO(item.disposedAt), 'MMM d, yyyy')}` : ''}.`
                : `Use by ${day(item.expiryDate)}.`}
          </p>
        </div>

        {item.images.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {item.images.map((img) => (
              <button key={img.id} onClick={() => setPhoto(img)} className="size-20 overflow-hidden rounded-xl border border-line bg-surface-2" aria-label={`View ${img.name}`}>
                {img.thumb ? <img src={img.thumb} alt="" className="size-full object-cover" /> : <ImageIcon className="m-auto size-5 text-muted" />}
              </button>
            ))}
          </div>
        )}

        <dl className="divide-y divide-line text-sm">
          {rows.filter(([, v]) => v).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 py-2.5">
              <dt className="text-muted">{k}</dt>
              <dd className="text-right font-medium tabular">{v}</dd>
            </div>
          ))}
        </dl>
        {item.notes && <p className="text-sm whitespace-pre-wrap text-ink-2">{item.notes}</p>}
      </div>
      <PhotoViewer image={photo} title={item.name} onClose={() => setPhoto(null)} />
    </Dialog>
  );
}

function PhotoViewer({ image, title, onClose }: { image: ItemImage | null; title: string; onClose: () => void }) {
  const [result, setResult] = useState<{ id: string; blob?: Blob; failed?: string } | null>(null);
  useEffect(() => {
    if (!image) return;
    let cancelled = false;
    getItemImageBlob(image).then(
      (blob) => !cancelled && setResult({ id: image.id, blob }),
      (e) => !cancelled && setResult({ id: image.id, failed: e instanceof DriveAuthError ? 'Reconnect Google Drive to see the full photo.' : 'This photo could not be loaded.' }),
    );
    return () => {
      cancelled = true;
    };
  }, [image]);
  const current = result && image && result.id === image.id ? result : null;
  const blob = current?.blob ?? null;
  const failed = current?.failed ?? null;
  const preview = usePreview(blob, image?.name);
  return (
    <Dialog open={!!image} onClose={onClose} title={title} size="lg">
      {preview.url && preview.kind === 'image' ? (
        <img src={preview.url} alt={image?.name} className="mx-auto max-h-[70dvh] rounded-xl object-contain" />
      ) : image?.thumb ? (
        <div className="flex flex-col items-center gap-3">
          <img src={image.thumb} alt={image.name} className="max-h-[50dvh] rounded-xl object-contain" />
          {failed && <p className="text-sm text-muted">{failed}</p>}
        </div>
      ) : (
        <p className="py-12 text-center text-sm text-muted">{failed ?? 'Loading…'}</p>
      )}
    </Dialog>
  );
}

/** Deletion asks for an explicit checklist: each item is ticked, plus an acknowledgement. */
function DeleteChecklist({ items, onClose, onDone }: { items: ItemView[] | null; onClose: () => void; onDone: () => void }) {
  const [unticked, setUnticked] = useState<Set<number>>(new Set());
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [forItems, setForItems] = useState<ItemView[] | null>(null);
  if (items !== forItems) {
    setForItems(items);
    setUnticked(new Set());
    setAck(false);
  }
  if (!items) return null;
  const chosen = items.filter((i) => !unticked.has(i.id!));
  const remove = async () => {
    setBusy(true);
    await deleteItems(chosen.map((i) => i.id!));
    setBusy(false);
    toast(`Deleted ${chosen.length} ${chosen.length === 1 ? 'item' : 'items'}`);
    onDone();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={`Delete ${chosen.length} ${chosen.length === 1 ? 'item' : 'items'}?`}
      description="Untick anything you want to keep."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="danger" disabled={!ack || !chosen.length} loading={busy} onClick={remove}>Delete {chosen.length}</Button>
        </>
      }
    >
      <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
        {items.map((i) => {
          const on = !unticked.has(i.id!);
          return (
            <li key={i.id}>
              <label className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2 hover:bg-surface-2">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => setUnticked((s) => {
                    const n = new Set(s);
                    if (on) n.add(i.id!);
                    else n.delete(i.id!);
                    return n;
                  })}
                  className="size-4 accent-[var(--expired)]"
                />
                <span className="min-w-0 flex-1">
                  <span className={cn('block truncate text-sm font-medium', !on && 'text-muted line-through')}>{i.name}</span>
                  <span className="block text-xs text-muted">{ITEM_STATUS_LABEL[i.derived]}, {i.derived === 'expired' ? 'expired' : 'expires'} {format(parseISO(i.expiryDate), 'MMM d, yyyy')}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl bg-expired-soft px-3 py-3 text-sm text-ink">
        <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-0.5 size-4 accent-[var(--expired)]" />
        <span>I understand these are removed from LifeShelf, and their photos are deleted from Google Drive for good.</span>
      </label>
    </Dialog>
  );
}
