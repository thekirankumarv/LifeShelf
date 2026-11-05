'use client';

import { format, parseISO } from 'date-fns';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Check,
  CheckSquare,
  ImageIcon,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ItemImage, ItemSection } from '@/lib/db';
import { openItemDialog, useItems, useNow, useSettings, type ItemView } from '@/lib/hooks';
import { SECTIONS, deleteItems, getItemImageBlob, quantityLabel, setDisposed, soonDaysFor } from '@/lib/items';
import { ITEM_STATUS_LABEL, describeExpiry, usableUntil, type ItemStatus } from '@/lib/item-rules';
import { DriveAuthError } from '@/lib/google/drive';
import { Dialog, confirm, toast, usePreview } from '@/components/ui/overlay';
import { Chip } from '@/components/warranties/PurchaseForm';
import { Button, EmptyState, IconButton, Input, PageHeader, Select, cn } from '@/components/ui/primitives';

type Filter = 'active' | ItemStatus | 'all';
type Sort = 'expiry' | 'name' | 'added';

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
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [deleting, setDeleting] = useState<ItemView[] | null>(null);
  const openId = Number(params.get('item')) || null;
  const open = items?.find((i) => i.id === openId) ?? null;
  const setOpen = (id: number | null) => router.replace(id ? `${cfg.path}?item=${id}` : cfg.path, { scroll: false });

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: items?.length ?? 0, active: 0 };
    items?.forEach((i) => {
      c[i.derived] = (c[i.derived] ?? 0) + 1;
      if (i.derived !== 'disposed') c.active++;
    });
    return c;
  }, [items]);

  const results = useMemo(() => {
    if (!items) return [];
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const rank: Record<ItemStatus, number> = { expired: 0, expiring: 1, fresh: 2, disposed: 3 };
    return items
      .filter((i) => (filter === 'all' ? true : filter === 'active' ? i.derived !== 'disposed' : i.derived === filter))
      .filter((i) => !category || i.category === category)
      .filter((i) => {
        if (!terms.length) return true;
        const hay = [i.name, i.brand, i.category, i.strength, i.batchNumber, i.prescribedFor, i.storage, i.notes].join(' ').toLowerCase();
        return terms.every((t) => hay.includes(t));
      })
      .sort((a, b) => {
        if (sort === 'name') return a.name.localeCompare(b.name);
        if (sort === 'added') return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
        return rank[a.derived] - rank[b.derived] || usableUntil(a).localeCompare(usableUntil(b));
      });
  }, [items, filter, category, q, sort]);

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

  return (
    <div className={cn(selecting && 'pb-36 lg:pb-24')}>
      <PageHeader
        title={cfg.title}
        subtitle={items ? `${counts.active} in use${counts.disposed ? `, ${counts.disposed} disposed` : ''}. Alerts ${soonDaysFor(settings, section)} days before expiry.` : ' '}
        actions={<Button icon={<Plus className="size-4" />} onClick={() => openItemDialog(section)}>{cfg.addLabel}</Button>}
      />

      {expired.length > 0 && filter !== 'disposed' && (
        <div role="alert" className="mb-6 flex flex-wrap items-center gap-4 rounded-2xl border border-expired bg-expired-soft px-5 py-4">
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

      <div className="sticky top-14 z-20 -mx-4 mb-6 bg-paper/85 px-4 pt-1 pb-3 backdrop-blur-xl sm:-mx-8 sm:px-8 lg:top-0 lg:-mx-12 lg:px-12 lg:pt-4">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-muted" />
            <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${cfg.nounPlural}`} className="pl-10" aria-label={`Search ${cfg.nounPlural}`} />
          </div>
          <Select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="hidden w-44 md:block">
            <option value="expiry">Expiring first</option>
            <option value="name">Name</option>
            <option value="added">Recently added</option>
          </Select>
          <Button variant={selecting ? 'primary' : 'secondary'} className="h-11" icon={<CheckSquare className="size-4" />} onClick={() => (selecting ? stopSelecting() : setSelecting(true))}>
            <span className="hidden sm:inline">{selecting ? 'Done' : 'Select'}</span>
          </Button>
        </div>
        <div className="no-scrollbar -mx-1 mt-3 flex gap-2 overflow-x-auto px-1" role="radiogroup" aria-label="Status">
          {filters.map((f) => (
            <Chip key={f} active={filter === f} onClick={() => setFilter(f)}>
              {filterLabel(f)}
              <span className="ml-1.5 opacity-60 tabular">{counts[f] ?? 0}</span>
            </Chip>
          ))}
        </div>
        {usedCategories.length > 1 && (
          <div className="no-scrollbar -mx-1 mt-2 flex gap-2 overflow-x-auto px-1" role="radiogroup" aria-label={cfg.categoryLabel}>
            <Chip active={!category} onClick={() => setCategory('')}>Every {cfg.categoryLabel.toLowerCase()}</Chip>
            {usedCategories.map(([c, n]) => (
              <Chip key={c} active={category === c} onClick={() => setCategory(category === c ? '' : c)}>
                {c}
                <span className="ml-1.5 opacity-60 tabular">{n}</span>
              </Chip>
            ))}
          </div>
        )}
      </div>

      {!items ? null : items.length === 0 ? (
        <EmptyState
          icon={<SectionIcon section={section} className="size-6" />}
          title={`No ${cfg.nounPlural} yet`}
          body={cfg.empty}
          action={<Button onClick={() => openItemDialog(section)}>{cfg.addLabel}</Button>}
        />
      ) : results.length === 0 ? (
        <EmptyState icon={<Search className="size-6" />} title="Nothing here" body="Try another filter or search." />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {results.map((i) => (
            <ItemCard key={i.id} item={i} now={now} selecting={selecting} selected={selected.has(i.id!)} onClick={() => (selecting ? toggle(i.id!) : setOpen(i.id!))} />
          ))}
        </div>
      )}

      {selecting && (
        <div className="fixed inset-x-0 bottom-[calc(6.25rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-4 lg:bottom-6 lg:pl-[248px]">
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

function ItemCard({ item, now, selecting, selected, onClick }: { item: ItemView; now: Date; selecting: boolean; selected: boolean; onClick: () => void }) {
  const expired = item.derived === 'expired';
  const thumb = item.images.find((i) => i.thumb)?.thumb;
  return (
    <button
      onClick={onClick}
      aria-pressed={selecting ? selected : undefined}
      className={cn(
        'group flex w-full min-w-0 items-center gap-4 rounded-2xl border p-3 text-left shadow-soft transition-[border,box-shadow,transform] hover:-translate-y-0.5 hover:shadow-float',
        expired ? 'border-expired bg-expired-soft' : 'border-line bg-surface hover:border-line-strong',
        item.derived === 'disposed' && 'opacity-70',
        selected && 'ring-2 ring-focus ring-offset-2 ring-offset-paper',
      )}
    >
      {selecting && (
        <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-md border-2', selected ? 'border-focus bg-focus text-white' : 'border-line-strong')}>
          {selected && <Check className="size-3.5" strokeWidth={3} />}
        </span>
      )}
      <span className={cn('flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl', expired ? 'bg-surface' : 'bg-surface-2')}>
        {thumb ? <img src={thumb} alt="" className="size-full object-cover" /> : <SectionIcon section={item.section} className={cn('size-6', expired ? 'text-expired' : 'text-muted')} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{item.name}</span>
        <span className="mt-0.5 block truncate text-[13px] text-muted">
          {[item.strength, item.brand, quantityLabel(item.quantity, item.unit)].filter(Boolean).join(', ')}
        </span>
        <span className="mt-1.5 flex items-center justify-between gap-2">
          <span className={cn('truncate text-[13px] font-medium tabular', TONE[item.derived].text)}>
            {item.derived === 'disposed' ? `Disposed ${item.disposedAt ? format(parseISO(item.disposedAt), 'MMM d') : ''}` : describeExpiry(usableUntil(item), now)}
          </span>
          <ItemBadge status={item.derived} />
        </span>
      </span>
    </button>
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
  const until = usableUntil(item);
  const rows: [string, ReactNode][] = [
    ['Expires', day(item.expiryDate)],
    ...(cfg.fields.opened
      ? ([['Opened', day(item.openedDate)], ['Use within', item.useWithinMonths ? `${item.useWithinMonths} months of opening` : null]] as [string, ReactNode][])
      : []),
    ['Manufactured', day(item.manufactureDate)],
    ['Bought', day(item.purchaseDate)],
    ['Quantity', quantityLabel(item.quantity, item.unit)],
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
          <Button icon={<Pencil className="size-4" />} onClick={() => (onClose(), openItemDialog(item.section, item.id))}>Edit</Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className={cn('rounded-2xl px-5 py-4', expired ? 'bg-expired text-white' : item.derived === 'expiring' ? 'bg-expiring-soft' : item.derived === 'disposed' ? 'bg-surface-2' : 'bg-covered-soft')}>
          <div className={cn('font-display text-2xl font-semibold tracking-tight', !expired && TONE[item.derived].text)}>
            {item.derived === 'disposed' ? 'Disposed' : describeExpiry(until, now)}
          </div>
          <p className={cn('mt-0.5 text-sm', expired ? 'text-white/85' : 'text-ink-2')}>
            {expired
              ? cfg.expiredAdvice
              : item.derived === 'disposed'
                ? `Marked disposed${item.disposedAt ? ` on ${format(parseISO(item.disposedAt), 'MMM d, yyyy')}` : ''}.`
                : `Use by ${day(until)}${until !== item.expiryDate ? ', counted from when you opened it' : ''}.`}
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
                  <span className="block text-xs text-muted">{ITEM_STATUS_LABEL[i.derived]}, {i.derived === 'expired' ? 'expired' : 'expires'} {format(parseISO(usableUntil(i)), 'MMM d, yyyy')}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl bg-expired-soft px-3 py-3 text-sm text-ink">
        <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-0.5 size-4 accent-[var(--expired)]" />
        <span>I understand these are removed from LifeShelf, and their photos go to the Google Drive bin.</span>
      </label>
    </Dialog>
  );
}
