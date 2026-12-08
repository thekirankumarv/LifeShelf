'use client';

import { format, parseISO } from 'date-fns';
import { Package, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { openAddPurchase, useCategories, useNow, useProducts, type ProductView } from '@/lib/hooks';
import { STATUS_LABEL, type WarrantyStatus } from '@/lib/warranty';
import { PurchasePeek, PurchaseRow, PurchaseTile } from '@/components/warranties/PurchaseCard';
import { ActiveFilters, FilterBar, FilterGroup, FilterSheet, useViewMode } from '@/components/ui/filters';
import { Button, Chip, EmptyState, Field, Input, PageHeader } from '@/components/ui/primitives';

type Sort = 'expiry' | 'purchase' | 'name' | 'price';
const SORT_LABEL: Record<Sort, string> = { expiry: 'Ending soonest', purchase: 'Newest purchase', name: 'Name', price: 'Price, high to low' };
const day = (d: string) => format(parseISO(d), 'MMM d, yyyy');
const STATUSES: (WarrantyStatus | 'all')[] = ['all', 'active', 'expiring', 'expired', 'extended', 'claimed'];

export default function PurchasesPage() {
  const products = useProducts();
  const categories = useCategories();
  const now = useNow();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<WarrantyStatus | 'all'>('all');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState<Sort>('expiry');
  const [boughtFrom, setBoughtFrom] = useState('');
  const [boughtTo, setBoughtTo] = useState('');
  const [expiresBefore, setExpiresBefore] = useState('');
  const [sheet, setSheet] = useState(false);
  const [peek, setPeek] = useState<ProductView | null>(null);
  const [view, setView] = useViewMode('mw.view');

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: products?.length ?? 0 };
    products?.forEach((p) => (c[p.derived] = (c[p.derived] ?? 0) + 1));
    return c;
  }, [products]);

  const results = useMemo(() => {
    if (!products) return [];
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return products
      .filter((p) => status === 'all' || p.derived === status)
      .filter((p) => !category || (category === '__none' ? !p.category : p.category === category))
      .filter((p) => !boughtFrom || p.purchaseDate >= boughtFrom)
      .filter((p) => !boughtTo || p.purchaseDate <= boughtTo)
      .filter((p) => !expiresBefore || p.expiryDate <= expiresBefore)
      .filter((p) => {
        if (!terms.length) return true;
        const hay = [p.name, p.brand, p.model, p.category, p.sellerName, p.invoiceNumber, p.notes].join(' ').toLowerCase();
        return terms.every((t) => hay.includes(t));
      })
      .sort((a, b) => {
        if (sort === 'name') return a.name.localeCompare(b.name);
        if (sort === 'price') return b.price - a.price;
        if (sort === 'purchase') return b.purchaseDate.localeCompare(a.purchaseDate);
        // Soonest-ending live warranties first, then the rest by most recently ended.
        const ended = (s: WarrantyStatus) => s === 'expired' || s === 'claimed';
        if (ended(a.derived) !== ended(b.derived)) return ended(a.derived) ? 1 : -1;
        return ended(a.derived) ? b.expiryDate.localeCompare(a.expiryDate) : a.expiryDate.localeCompare(b.expiryDate);
      });
  }, [products, q, status, category, sort, boughtFrom, boughtTo, expiresBefore]);

  const pills = [
    category && { label: category === '__none' ? 'Uncategorized' : category, clear: () => setCategory('') },
    boughtFrom && { label: `Bought after ${day(boughtFrom)}`, clear: () => setBoughtFrom('') },
    boughtTo && { label: `Bought before ${day(boughtTo)}`, clear: () => setBoughtTo('') },
    expiresBefore && { label: `Ends before ${day(expiresBefore)}`, clear: () => setExpiresBefore('') },
    sort !== 'expiry' && { label: SORT_LABEL[sort], clear: () => setSort('expiry') },
  ].filter((p): p is { label: string; clear: () => void } => !!p);
  const resetFilters = () => {
    setStatus('all');
    setSort('expiry');
    setCategory('');
    setBoughtFrom('');
    setBoughtTo('');
    setExpiresBefore('');
  };

  return (
    <div>
      <PageHeader
        title="Warranties"
        subtitle={products ? `${products.length} purchase${products.length === 1 ? '' : 's'}, including expired and claimed warranties.` : ' '}
        actions={<Button onClick={() => openAddPurchase()}>Add purchase</Button>}
      />

      <FilterBar
        q={q}
        onQ={setQ}
        placeholder="Search warranties"
        active={pills.length}
        onOpenFilters={() => setSheet(true)}
        view={view}
        onView={setView}
      >
        <div className="no-scrollbar -mx-1 mt-3 flex gap-2 overflow-x-auto px-1" role="radiogroup" aria-label="Warranty status">
          {STATUSES.map((s) => (
            <Chip key={s} active={status === s} onClick={() => setStatus(s)}>
              {s === 'all' ? 'All' : STATUS_LABEL[s]}
              <span className="ml-1.5 opacity-60 tabular">{counts[s] ?? 0}</span>
            </Chip>
          ))}
        </div>
        <ActiveFilters pills={pills} onClearAll={resetFilters} />
      </FilterBar>

      <FilterSheet open={sheet} onClose={() => setSheet(false)} onReset={resetFilters} count={results.length}>
        <FilterGroup title="Status">
          {STATUSES.map((s) => (
            <Chip key={s} active={status === s} onClick={() => setStatus(s)}>
              {s === 'all' ? 'All' : STATUS_LABEL[s]}
              <span className="ml-1.5 opacity-60 tabular">{counts[s] ?? 0}</span>
            </Chip>
          ))}
        </FilterGroup>
        <FilterGroup title="Category">
          <Chip active={!category} onClick={() => setCategory('')}>Any</Chip>
          {categories.map((c) => (
            <Chip key={c.id} active={category === c.name} onClick={() => setCategory(category === c.name ? '' : c.name)}>{c.name}</Chip>
          ))}
          <Chip active={category === '__none'} onClick={() => setCategory(category === '__none' ? '' : '__none')}>Uncategorized</Chip>
        </FilterGroup>
        <FilterGroup title="Sort by">
          {(Object.keys(SORT_LABEL) as Sort[]).map((k) => (
            <Chip key={k} active={sort === k} onClick={() => setSort(k)}>{SORT_LABEL[k]}</Chip>
          ))}
        </FilterGroup>
        <section className="grid gap-3 sm:grid-cols-3">
          <Field label="Bought after">{(id) => <Input id={id} type="date" value={boughtFrom} onChange={(e) => setBoughtFrom(e.target.value)} />}</Field>
          <Field label="Bought before">{(id) => <Input id={id} type="date" value={boughtTo} onChange={(e) => setBoughtTo(e.target.value)} />}</Field>
          <Field label="Ends before">{(id) => <Input id={id} type="date" value={expiresBefore} onChange={(e) => setExpiresBefore(e.target.value)} />}</Field>
        </section>
      </FilterSheet>

      {!products ? null : products.length === 0 ? (
        <EmptyState
          icon={<Package className="size-6" />}
          title="No purchases yet"
          body="Add something you bought recently. A bill photo is enough to get started."
          action={<Button onClick={() => openAddPurchase()}>Add purchase</Button>}
        />
      ) : results.length === 0 ? (
        <EmptyState
          icon={<Search className="size-6" />}
          title="Nothing matches"
          body="Try a different search or clear the filters."
          action={
            <Button variant="secondary" icon={<X className="size-4" />} onClick={() => (setQ(''), resetFilters())}>
              Clear search and filters
            </Button>
          }
        />
      ) : (
        view === 'grid' ? (
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
            {results.map((p) => (
              <PurchaseTile key={p.id} p={p} now={now} onPeek={() => setPeek(p)} />
            ))}
          </div>
        ) : (
          <div className="divide-y divide-line overflow-hidden rounded-3xl border border-line bg-surface p-1 shadow-soft">
            {results.map((p) => (
              <PurchaseRow key={p.id} p={p} now={now} onPeek={() => setPeek(p)} />
            ))}
          </div>
        )
      )}
      <PurchasePeek p={peek} now={now} onClose={() => setPeek(null)} />
    </div>
  );
}
