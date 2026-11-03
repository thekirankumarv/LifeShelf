'use client';

import { format } from 'date-fns';
import { ChevronDown } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { db, type Product } from '@/lib/db';
import { useCategories } from '@/lib/hooks';
import { calcExpiry, formatDuration, parseDay, describeLeft } from '@/lib/warranty';
import { Button, Field, Input, Select, Textarea, cn } from '@/components/ui/primitives';

export interface PurchaseDraft {
  name: string;
  brand: string;
  model: string;
  category: string;
  purchaseDate: string;
  warrantyMonths: number;
  price: string;
  currency: string;
  sellerName: string;
  invoiceNumber: string;
  customerCareNumber: string;
  serviceCenterDetails: string;
  warrantyTerms: string;
  claimInstructions: string;
  notes: string;
}

export const draftFromProduct = (p: Product): PurchaseDraft => ({
  name: p.name,
  brand: p.brand,
  model: p.model,
  category: p.category,
  purchaseDate: p.purchaseDate,
  warrantyMonths: p.warrantyDurationMonths,
  price: p.price ? String(p.price) : '',
  currency: p.currency,
  sellerName: p.sellerName ?? '',
  invoiceNumber: p.invoiceNumber ?? '',
  customerCareNumber: p.customerCareNumber ?? '',
  serviceCenterDetails: p.serviceCenterDetails ?? '',
  warrantyTerms: p.warrantyTerms ?? '',
  claimInstructions: p.claimInstructions ?? '',
  notes: p.notes,
});

export const emptyDraft = (category = ''): PurchaseDraft => ({
  name: '',
  brand: '',
  model: '',
  category,
  purchaseDate: format(new Date(), 'yyyy-MM-dd'),
  warrantyMonths: 12,
  price: '',
  currency: 'INR',
  sellerName: '',
  invoiceNumber: '',
  customerCareNumber: '',
  serviceCenterDetails: '',
  warrantyTerms: '',
  claimInstructions: '',
  notes: '',
});

const PRESETS = [6, 12, 24, 36, 60];

export function draftErrors(d: PurchaseDraft): Partial<Record<keyof PurchaseDraft, string>> {
  const e: Partial<Record<keyof PurchaseDraft, string>> = {};
  if (!d.name.trim()) e.name = 'Enter what you bought.';
  if (!d.purchaseDate || isNaN(parseDay(d.purchaseDate).getTime())) e.purchaseDate = 'Enter the purchase date.';
  if (!(d.warrantyMonths > 0) || d.warrantyMonths > 600) e.warrantyMonths = 'Use 1 to 600 months.';
  if (d.price && (isNaN(Number(d.price)) || Number(d.price) < 0)) e.price = 'Enter a positive amount.';
  return e;
}

export default function PurchaseForm({
  draft,
  onChange,
  scanned,
  showErrors,
}: {
  draft: PurchaseDraft;
  onChange: (d: PurchaseDraft) => void;
  scanned?: Set<keyof PurchaseDraft>;
  showErrors?: boolean;
}) {
  const categories = useCategories();
  const set = <K extends keyof PurchaseDraft>(k: K, v: PurchaseDraft[K]) => onChange({ ...draft, [k]: v });
  const errors = showErrors ? draftErrors(draft) : {};
  const expiry = calcExpiry(draft.purchaseDate, draft.warrantyMonths);
  const [custom, setCustom] = useState(!PRESETS.includes(draft.warrantyMonths));
  const [moreOpen, setMoreOpen] = useState(
    !!(draft.customerCareNumber || draft.serviceCenterDetails || draft.warrantyTerms || draft.claimInstructions),
  );
  const hl = (k: keyof PurchaseDraft) => scanned?.has(k);

  const [newCat, setNewCat] = useState<string | null>(null);
  const addCategory = async () => {
    const name = newCat?.trim();
    if (!name) return setNewCat(null);
    const existing = categories.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (!existing) await db.categories.add({ name, isDefault: false });
    set('category', existing?.name ?? name);
    setNewCat(null);
  };

  return (
    <div className="flex flex-col gap-7">
      <Group title="Product">
        <Field label="Product name" highlight={hl('name')} hint={errors.name && <Err>{errors.name}</Err>}>
          {(id) => (
            <Input id={id} value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Dishwasher" autoFocus aria-invalid={!!errors.name} />
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Brand" highlight={hl('brand')}>
            {(id) => <Input id={id} value={draft.brand} onChange={(e) => set('brand', e.target.value)} />}
          </Field>
          <Field label="Model" highlight={hl('model')}>
            {(id) => <Input id={id} value={draft.model} onChange={(e) => set('model', e.target.value)} />}
          </Field>
        </div>
        <Field label="Category">
          {(id) => (
            <Select
              id={id}
              value={draft.category}
              onChange={(e) => (e.target.value === '__new' ? setNewCat('') : set('category', e.target.value))}
            >
              <option value="">Uncategorized</option>
              {categories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
              <option value="__new">New category…</option>
            </Select>
          )}
        </Field>
        {newCat !== null && (
          <div className="flex gap-2">
            <Input
              autoFocus
              aria-label="New category name"
              placeholder="New category name"
              value={newCat}
              onChange={(e) => setNewCat(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void addCategory();
                }
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setNewCat(null);
                }
              }}
            />
            <Button type="button" variant="secondary" className="h-11" onClick={() => void addCategory()}>
              Add
            </Button>
          </div>
        )}
      </Group>

      <Group title="Purchase">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Purchase date" highlight={hl('purchaseDate')} hint={errors.purchaseDate && <Err>{errors.purchaseDate}</Err>}>
            {(id) => (
              <Input id={id} type="date" value={draft.purchaseDate} max={format(new Date(), 'yyyy-MM-dd')} onChange={(e) => set('purchaseDate', e.target.value)} aria-invalid={!!errors.purchaseDate} />
            )}
          </Field>
          <Field label="Price" highlight={hl('price')} hint={errors.price && <Err>{errors.price}</Err>}>
            {(id) => (
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[15px] text-muted">₹</span>
                <Input
                  id={id}
                  inputMode="decimal"
                  value={draft.price}
                  onChange={(e) => set('price', e.target.value.replace(/[^\d.]/g, ''))}
                  placeholder="0"
                  className="pl-8 tabular"
                  aria-invalid={!!errors.price}
                />
              </div>
            )}
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Seller" highlight={hl('sellerName')}>
            {(id) => <Input id={id} value={draft.sellerName} onChange={(e) => set('sellerName', e.target.value)} />}
          </Field>
          <Field label="Invoice number" highlight={hl('invoiceNumber')}>
            {(id) => <Input id={id} value={draft.invoiceNumber} onChange={(e) => set('invoiceNumber', e.target.value)} />}
          </Field>
        </div>
      </Group>

      <Group title="Warranty">
        <div role="radiogroup" aria-label="Warranty length" className="flex flex-wrap gap-2">
          {PRESETS.map((m) => (
            <Chip key={m} active={!custom && draft.warrantyMonths === m} onClick={() => (setCustom(false), set('warrantyMonths', m))}>
              {formatDuration(m)}
            </Chip>
          ))}
          <Chip active={custom} onClick={() => setCustom(true)}>
            Custom
          </Chip>
        </div>
        {custom && (
          <Field label="Length in months" highlight={hl('warrantyMonths')} hint={errors.warrantyMonths && <Err>{errors.warrantyMonths}</Err>}>
            {(id) => (
              <Input
                id={id}
                type="number"
                min={1}
                max={600}
                value={draft.warrantyMonths || ''}
                onChange={(e) => set('warrantyMonths', parseInt(e.target.value) || 0)}
                className="max-w-40 tabular"
              />
            )}
          </Field>
        )}
        {expiry && draft.warrantyMonths > 0 && (
          <p className="rounded-xl bg-surface-2 px-4 py-3 text-sm text-ink-2">
            Covered until <strong className="font-semibold text-ink">{format(parseDay(expiry), 'MMMM d, yyyy')}</strong>
            <span className="text-muted">, {describeLeft(expiry).toLowerCase()}</span>
          </p>
        )}
      </Group>

      <div>
        <button
          type="button"
          onClick={() => setMoreOpen((o) => !o)}
          className="flex w-full items-center justify-between rounded-xl py-1 text-left"
          aria-expanded={moreOpen}
        >
          <span>
            <span className="block font-display text-[15px] font-semibold">Claim details</span>
            <span className="text-[13px] text-muted">Customer care, service centre, terms. Useful when something breaks.</span>
          </span>
          <ChevronDown className={cn('size-5 text-muted transition-transform', moreOpen && 'rotate-180')} />
        </button>
        {moreOpen && (
          <div className="mt-4 flex flex-col gap-4">
            <Field label="Customer care number" highlight={hl('customerCareNumber')}>
              {(id) => <Input id={id} type="tel" value={draft.customerCareNumber} onChange={(e) => set('customerCareNumber', e.target.value)} />}
            </Field>
            <Field label="Service centre">
              {(id) => (
                <Textarea id={id} value={draft.serviceCenterDetails} onChange={(e) => set('serviceCenterDetails', e.target.value)} placeholder="Address, hours, contact person" className="min-h-20" />
              )}
            </Field>
            <Field label="Warranty terms">
              {(id) => (
                <Textarea id={id} value={draft.warrantyTerms} onChange={(e) => set('warrantyTerms', e.target.value)} placeholder="What's covered and what isn't" className="min-h-20" />
              )}
            </Field>
            <Field label="How to claim">
              {(id) => (
                <Textarea id={id} value={draft.claimInstructions} onChange={(e) => set('claimInstructions', e.target.value)} placeholder="Steps, documents needed, portal link" className="min-h-20" />
              )}
            </Field>
          </div>
        )}
      </div>

      <Field label="Notes">
        {(id) => <Textarea id={id} value={draft.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Serial number, where it's installed, anything else" />}
      </Field>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-4">
      <legend className="mb-4 font-display text-[15px] font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

const Err = ({ children }: { children: ReactNode }) => <span className="text-expired">{children}</span>;

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={cn(
        'h-9 shrink-0 rounded-full border px-4 text-[13.5px] font-medium whitespace-nowrap transition-colors',
        active ? 'border-ink bg-ink text-paper' : 'border-line-strong bg-surface text-ink-2 hover:border-ink/40',
      )}
    >
      {children}
    </button>
  );
}

export function draftToProduct(d: PurchaseDraft) {
  return {
    name: d.name.trim(),
    brand: d.brand.trim(),
    model: d.model.trim(),
    category: d.category,
    purchaseDate: d.purchaseDate,
    warrantyDurationMonths: d.warrantyMonths,
    expiryDate: calcExpiry(d.purchaseDate, d.warrantyMonths),
    price: Number(d.price) || 0,
    currency: 'INR',
    sellerName: d.sellerName.trim() || undefined,
    invoiceNumber: d.invoiceNumber.trim() || undefined,
    customerCareNumber: d.customerCareNumber.trim() || undefined,
    serviceCenterDetails: d.serviceCenterDetails.trim() || undefined,
    warrantyTerms: d.warrantyTerms.trim() || undefined,
    claimInstructions: d.claimInstructions.trim() || undefined,
    notes: d.notes.trim(),
  };
}
