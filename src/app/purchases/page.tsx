'use client';

import { LayoutGrid, List, Package, Search, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { openAddPurchase, useCategories, useNow, useProducts } from '@/lib/hooks';
import { STATUS_LABEL, type WarrantyStatus } from '@/lib/warranty';
import { PurchaseRow, PurchaseTile } from '@/components/warranties/PurchaseCard';
import { Chip } from '@/components/warranties/PurchaseForm';
import { Button, EmptyState, Field, IconButton, Input, PageHeader, Select, cn } from '@/components/ui/primitives';

type Sort = 'expiry' | 'purchase' | 'name' | 'price';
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
  const [showFilters, setShowFilters] = useState(false);
  const [view, setView] = useState<'grid' | 'list'>('grid');

  useEffect(() => {
    try {
      const v = localStorage.getItem('mw.view');
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read after hydration to match server HTML
      if (v === 'list' || v === 'grid') setView(v);
    } catch {}
  }, []);
  const changeView = (v: 'grid' | 'list') => {
    setView(v);
    try {
      localStorage.setItem('mw.view', v);
    } catch {}
  };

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

  const extraFilters = [category, boughtFrom, boughtTo, expiresBefore].filter(Boolean).length;
  const clearAll = () => {
    setQ('');
    setStatus('all');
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

      <div className="sticky top-14 z-20 -mx-4 mb-6 bg-paper/85 px-4 pt-1 pb-3 backdrop-blur-xl sm:-mx-8 sm:px-8 lg:top-0 lg:-mx-12 lg:px-12 lg:pt-4">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-muted" />
            <Input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, brand, model, seller, invoice…"
              className="pl-10"
              aria-label="Search purchases"
            />
          </div>
          <Button
            variant="secondary"
            className="h-11"
            onClick={() => setShowFilters((s) => !s)}
            aria-expanded={showFilters}
            icon={<SlidersHorizontal className="size-4" />}
          >
            <span className="hidden sm:inline">Filters</span>
            {extraFilters > 0 && <span className="rounded-full bg-ink px-1.5 text-xs text-paper tabular">{extraFilters}</span>}
          </Button>
          <div className="hidden rounded-xl border border-line bg-surface p-1 sm:flex">
            <IconButton label="Grid view" onClick={() => changeView('grid')} className={cn('size-8', view === 'grid' && 'bg-surface-2 text-ink')}>
              <LayoutGrid className="size-4" />
            </IconButton>
            <IconButton label="List view" onClick={() => changeView('list')} className={cn('size-8', view === 'list' && 'bg-surface-2 text-ink')}>
              <List className="size-4" />
            </IconButton>
          </div>
        </div>

        <div className="no-scrollbar -mx-1 mt-3 flex gap-2 overflow-x-auto px-1" role="radiogroup" aria-label="Warranty status">
          {STATUSES.map((s) => (
            <Chip key={s} active={status === s} onClick={() => setStatus(s)}>
              {s === 'all' ? 'All' : STATUS_LABEL[s]}
              <span className="ml-1.5 opacity-60 tabular">{counts[s] ?? 0}</span>
            </Chip>
          ))}
        </div>

        {showFilters && (
          <div className="mt-3 grid gap-3 rounded-2xl border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="Category">
              {(id) => (
                <Select id={id} value={category} onChange={(e) => setCategory(e.target.value)}>
                  <option value="">All categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                  <option value="__none">Uncategorized</option>
                </Select>
              )}
            </Field>
            <Field label="Bought after">{(id) => <Input id={id} type="date" value={boughtFrom} onChange={(e) => setBoughtFrom(e.target.value)} />}</Field>
            <Field label="Bought before">{(id) => <Input id={id} type="date" value={boughtTo} onChange={(e) => setBoughtTo(e.target.value)} />}</Field>
            <Field label="Expires before">{(id) => <Input id={id} type="date" value={expiresBefore} onChange={(e) => setExpiresBefore(e.target.value)} />}</Field>
            <Field label="Sort by">
              {(id) => (
                <Select id={id} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                  <option value="expiry">Ending soonest</option>
                  <option value="purchase">Newest purchase</option>
                  <option value="name">Name</option>
                  <option value="price">Price, high to low</option>
                </Select>
              )}
            </Field>
          </div>
        )}
      </div>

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
            <Button variant="secondary" icon={<X className="size-4" />} onClick={clearAll}>
              Clear search and filters
            </Button>
          }
        />
      ) : (
        <>
          {view === 'grid' && (
            <div className="hidden gap-4 sm:grid sm:grid-cols-2 xl:grid-cols-3">
              {results.map((p) => (
                <PurchaseTile key={p.id} p={p} now={now} />
              ))}
            </div>
          )}
          <div className={cn('-mx-3 divide-y divide-line sm:-mx-4', view === 'grid' && 'sm:hidden')}>
          {results.map((p) => (
            <PurchaseRow key={p.id} p={p} now={now} />
          ))}
          </div>
        </>
      )}
    </div>
  );
}
