'use client';

import Link from 'next/link';
import {
  Armchair, Bike, Camera, Car, Gamepad2, Gem, Headphones, Laptop, Microwave, Monitor, Package, Paperclip, Plug,
  Refrigerator, Shirt, Smartphone, Sofa, Speaker, Tablet, Tv, Watch, WashingMachine, Wrench, type LucideIcon,
} from 'lucide-react';
import type { ProductView } from '@/lib/hooks';
import { formatMoney } from '@/lib/hooks';
import { describeLeft } from '@/lib/warranty';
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

export function PurchaseRow({ p, now }: { p: ProductView; now?: Date }) {
  const tone = STATUS_TONE[p.derived];
  return (
    <Link
      href={`/purchases/view?id=${p.id}`}
      className="group flex items-center gap-4 rounded-2xl px-3 py-3 transition-colors hover:bg-surface sm:px-4"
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

export function PurchaseTile({ p, now }: { p: ProductView; now?: Date }) {
  return (
    <Link
      href={`/purchases/view?id=${p.id}`}
      className="group flex flex-col rounded-2xl border border-line bg-surface p-5 shadow-soft transition-[border,transform,box-shadow] hover:-translate-y-0.5 hover:border-line-strong hover:shadow-float"
    >
      <div className="mb-5 flex items-start justify-between gap-3">
        <CategoryGlyph name={p.name} category={p.category} />
        <StatusBadge status={p.derived} />
      </div>
      <h3 className="truncate font-display text-[17px] font-semibold tracking-tight">{p.name}</h3>
      <p className="mt-0.5 truncate text-[13px] text-muted">
        {[p.brand, p.model].filter(Boolean).join(' ') || p.category || 'No brand'}
      </p>
      <div className="mt-5 mb-2 flex items-baseline justify-between text-[13px]">
        <span className="font-medium text-ink-2 tabular">
          {p.derived === 'claimed' ? 'Claim filed' : describeLeft(p.expiryDate, now)}
        </span>
        {p.price > 0 && <span className="text-muted tabular">{formatMoney(p.price)}</span>}
      </div>
      <Lifeline product={p} status={p.derived} now={now} />
    </Link>
  );
}
