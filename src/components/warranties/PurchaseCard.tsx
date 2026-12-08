'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import {
  Armchair, Bike, Camera, Car, Gamepad2, Gem, Headphones, Laptop, Microwave, Monitor, Package, Paperclip, Plug,
  Maximize2, Pencil, Refrigerator, Shirt, Smartphone, Sofa, Speaker, Tablet, Tv, Watch, WashingMachine, Wrench, type LucideIcon,
} from 'lucide-react';
import type { ProductView } from '@/lib/hooks';
import { formatMoney } from '@/lib/hooks';
import { describeLeft, parseDay } from '@/lib/warranty';
import { Peek, useLongPress } from '@/components/ui/overlay';
import Lifeline from '@/components/warranties/Lifeline';
import { StatusBadge, STATUS_TONE, cn } from '@/components/ui/primitives';

// Product name is checked before category so "Laptop" in Electronics gets a laptop, not a generic plug.
const GLYPHS: [RegExp, LucideIcon][] = [
  [/headphone|earbud|airpod|headset/i, Headphones],
  [/fridge|refrigerat|freezer/i, Refrigerator],
  [/microwave|oven|stove|dishwasher|kitchen/i, Microwave],
  [/wash|dryer|laundry/i, WashingMachine],
  [/laptop|notebook|macbook|chromebook/i, Laptop],
  [/phone|mobile|pixel|iphone|galaxy/i, Smartphone],
  [/tablet|ipad/i, Tablet],
  [/\btv\b|television/i, Tv],
  [/monitor|display|computer|desktop|pc\b/i, Monitor],
  [/speaker|soundbar|audio/i, Speaker],
  [/watch|wearable|fitness/i, Watch],
  [/camera|lens|gopro/i, Camera],
  [/console|playstation|xbox|nintendo|gaming/i, Gamepad2],
  [/bike|bicycle|cycle|scooter/i, Bike],
  [/car|vehicle|auto|motor/i, Car],
  [/chair/i, Armchair],
  [/sofa|couch|furniture|bed|table|desk/i, Sofa],
  [/jewel|ring|gem|accessor/i, Gem],
  [/cloth|apparel|shoe|jacket/i, Shirt],
  [/tool|drill|appliance/i, Wrench],
  [/electronic|gadget|device|charger/i, Plug],
];

export function CategoryGlyph({ name, category, className }: { name: string; category?: string; className?: string }) {
  const Icon = GLYPHS.find(([re]) => re.test(name))?.[1] ?? GLYPHS.find(([re]) => re.test(category ?? ''))?.[1] ?? Package;
  return (
    <div className={cn('flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-ink-2', className)} aria-hidden>
      <Icon className="size-5" strokeWidth={1.75} />
    </div>
  );
}

type CardProps = { p: ProductView; now?: Date; onPeek?: () => void };

function usePeekPress(onPeek?: () => void) {
  const press = useLongPress(() => onPeek?.());
  return onPeek ? press : {};
}

export function PurchaseRow({ p, now, onPeek }: CardProps) {
  const tone = STATUS_TONE[p.derived];
  const press = usePeekPress(onPeek);
  return (
    <Link
      href={`/purchases/view?id=${p.id}`}
      draggable={false}
      {...press}
      className={cn('group flex items-center gap-4 rounded-2xl px-3 py-3 transition-colors hover:bg-surface-2/60 sm:px-4', onPeek && 'pressable')}
    >
      <CategoryGlyph name={p.name} category={p.category} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="truncate text-[15px] font-medium">{p.name}</h3>
          <span className={cn('shrink-0 text-[13px] font-medium tabular', tone.text)}>
            {p.derived === 'claimed' ? 'Claimed' : describeLeft(p.expiryDate, now)}
          </span>
        </div>
        <div className="mt-0.5 mb-2 flex items-center gap-2 text-[13px] text-muted">
          <span className="truncate">{[p.brand, p.category].filter(Boolean).join(', ') || 'No brand'}</span>
          {p.documents.length > 0 && (
            <span className="inline-flex shrink-0 items-center gap-0.5">
              <Paperclip className="size-3" />
              {p.documents.length}
            </span>
          )}
        </div>
        <Lifeline product={p} status={p.derived} now={now} />
      </div>
    </Link>
  );
}

export function PurchaseTile({ p, now, onPeek }: CardProps) {
  const press = usePeekPress(onPeek);
  return (
    <Link
      href={`/purchases/view?id=${p.id}`}
      draggable={false}
      {...press}
      className="pressable group flex min-w-0 flex-col rounded-3xl border border-line bg-surface p-4 shadow-soft hover:border-line-strong hover:shadow-float sm:p-5"
    >
      <div className="mb-4 flex items-start justify-between gap-2 sm:mb-5">
        <CategoryGlyph name={p.name} category={p.category} className={STATUS_TONE[p.derived].soft} />
        <StatusBadge status={p.derived} className="max-sm:hidden" />
        <span className={cn('size-2.5 rounded-full sm:hidden', STATUS_TONE[p.derived].bar)} aria-hidden />
      </div>
      <h3 className="truncate font-display text-[16px] font-semibold tracking-tight sm:text-[17px]">{p.name}</h3>
      <p className="mt-0.5 truncate text-[13px] text-muted">
        {[p.brand, p.model].filter(Boolean).join(' ') || p.category || 'No brand'}
      </p>
      <div className="mt-4 mb-2 flex flex-wrap items-baseline justify-between gap-x-2 text-[13px] sm:mt-5">
        <span className={cn('font-medium tabular', STATUS_TONE[p.derived].text)}>
          {p.derived === 'claimed' ? 'Claim filed' : describeLeft(p.expiryDate, now)}
        </span>
        {p.price > 0 && <span className="text-muted tabular">{formatMoney(p.price)}</span>}
      </div>
      <Lifeline product={p} status={p.derived} now={now} />
    </Link>
  );
}

export function PurchasePeek({ p, now, onClose }: { p: ProductView | null; now?: Date; onClose: () => void }) {
  const router = useRouter();
  if (!p) return null;
  const facts = [
    ['Bought', format(parseDay(p.purchaseDate), 'MMM d, yyyy')],
    ['Warranty ends', format(parseDay(p.expiryDate), 'MMM d, yyyy')],
    ['Price', p.price > 0 ? formatMoney(p.price) : null],
    ['Seller', p.sellerName],
    ['Documents', p.documents.length ? `${p.documents.length} attached` : 'None yet'],
    ['Category', p.category],
  ].filter(([, v]) => v);
  const href = `/purchases/view?id=${p.id}`;
  return (
    <Peek
      open
      onClose={onClose}
      actions={[
        { label: 'Open', icon: <Maximize2 className="size-[18px]" />, onSelect: () => router.push(href) },
        { label: 'Edit', icon: <Pencil className="size-[18px]" />, onSelect: () => router.push(`${href}&edit=1`) },
      ]}
    >
      <div className={cn('flex items-center gap-4 p-5 pb-4', STATUS_TONE[p.derived].soft)}>
        <CategoryGlyph name={p.name} category={p.category} className="size-14 rounded-2xl bg-surface" />
        <div className="min-w-0">
          <h2 className="font-display text-xl font-semibold tracking-tight wrap-anywhere">{p.name}</h2>
          <p className="truncate text-sm text-ink-2">{[p.brand, p.model].filter(Boolean).join(' ') || p.category || 'No brand'}</p>
        </div>
      </div>
      <div className="p-5 pt-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <span className={cn('font-display text-lg font-semibold tracking-tight tabular', STATUS_TONE[p.derived].text)}>
            {p.derived === 'claimed' ? 'Claim filed' : describeLeft(p.expiryDate, now)}
          </span>
          <StatusBadge status={p.derived} />
        </div>
        <Lifeline product={p} status={p.derived} now={now} />
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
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
