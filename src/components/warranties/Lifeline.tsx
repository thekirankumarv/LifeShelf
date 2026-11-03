'use client';

import { format } from 'date-fns';
import { motion } from 'motion/react';
import type { Product } from '@/lib/db';
import { coverageUsed, parseDay, type WarrantyStatus } from '@/lib/warranty';
import { STATUS_TONE, cn } from '@/components/ui/primitives';

/** Purchase → today → expiry. Hatched part is time already used, solid part is coverage left. */
export default function Lifeline({
  product,
  status,
  size = 'sm',
  now = new Date(),
}: {
  product: Pick<Product, 'purchaseDate' | 'expiryDate' | 'originalExpiryDate'>;
  status: WarrantyStatus;
  size?: 'sm' | 'lg';
  now?: Date;
}) {
  const used = coverageUsed(product, now);
  const tone = STATUS_TONE[status];
  const extendedFrom =
    product.originalExpiryDate && product.originalExpiryDate !== product.expiryDate
      ? coverageUsed({ purchaseDate: product.purchaseDate, expiryDate: product.expiryDate }, parseDay(product.originalExpiryDate))
      : null;

  return (
    <div className={cn('w-full', tone.text)}>
      <div className={cn('relative w-full overflow-hidden rounded-full bg-surface-2', size === 'sm' ? 'h-1.5' : 'h-3')}>
        <div className="hatch absolute inset-y-0 left-0" style={{ width: `${used * 100}%` }} />
        <motion.div
          className={cn('absolute inset-y-0 right-0 rounded-full', tone.bar)}
          initial={{ width: 0 }}
          animate={{ width: `${(1 - used) * 100}%` }}
          transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
        />
        {extendedFrom !== null && (
          <div className="absolute inset-y-0 w-0.5 bg-surface" style={{ left: `${extendedFrom * 100}%` }} />
        )}
        {used > 0 && used < 1 && size === 'lg' && (
          <div className="absolute inset-y-[-3px] w-[3px] rounded-full bg-ink" style={{ left: `calc(${used * 100}% - 1.5px)` }} />
        )}
      </div>
      {size === 'lg' && (
        <div className="mt-2.5 flex justify-between text-xs text-muted tabular">
          <span>Bought {format(parseDay(product.purchaseDate), 'MMM d, yyyy')}</span>
          {extendedFrom !== null && <span>Extended from {format(parseDay(product.originalExpiryDate!), 'MMM d, yyyy')}</span>}
          <span>Ends {format(parseDay(product.expiryDate), 'MMM d, yyyy')}</span>
        </div>
      )}
    </div>
  );
}
