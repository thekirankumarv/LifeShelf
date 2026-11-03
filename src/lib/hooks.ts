'use client';

import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { db, DEFAULT_SETTINGS, type AppSettings, type Category, type Item, type ItemSection, type Product } from '@/lib/db';
import { itemStatus, type ItemStatus } from '@/lib/item-rules';
import { soonDaysFor } from '@/lib/items';
import { getStatus, type WarrantyStatus } from '@/lib/warranty';

export type ProductView = Product & { derived: WarrantyStatus };

export function useSettings(): AppSettings {
  const s = useLiveQuery(() => db.settings.get(1));
  return { ...DEFAULT_SETTINGS, ...s };
}

export function useProducts(): ProductView[] | undefined {
  const settings = useSettings();
  const list = useLiveQuery(() => db.products.toArray());
  return list?.map((p) => ({ ...p, derived: getStatus(p, settings.expiringSoonDays) }));
}

export function useProduct(id: number) {
  const settings = useSettings();
  const p = useLiveQuery(async () => (await db.products.get(id)) ?? null, [id]);
  if (p === undefined || p === null) return p;
  return { ...p, derived: getStatus(p, settings.expiringSoonDays) } as ProductView;
}

export function useCategories(): Category[] {
  return useLiveQuery(() => db.categories.orderBy('name').toArray()) ?? [];
}

export function useOnline() {
  return useSyncExternalStore(
    (l) => {
      window.addEventListener('online', l);
      window.addEventListener('offline', l);
      return () => {
        window.removeEventListener('online', l);
        window.removeEventListener('offline', l);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}

export function usePendingUploadCount() {
  return useLiveQuery(() => db.pendingUploads.count()) ?? 0;
}

/* Global "add purchase" launcher so the FAB, sidebar and pages share one dialog. */
type AddMode = { mode: 'choose' | 'scan' | 'manual' } | null;
let addState: AddMode = null;
const addListeners = new Set<() => void>();
export const openAddPurchase = (mode: 'choose' | 'scan' | 'manual' = 'choose') => {
  addState = { mode };
  addListeners.forEach((l) => l());
};
export const closeAddPurchase = () => {
  addState = null;
  addListeners.forEach((l) => l());
};
export const useAddPurchase = () =>
  useSyncExternalStore(
    (l) => (addListeners.add(l), () => addListeners.delete(l)),
    () => addState,
    () => null,
  );

/** Re-renders periodically so relative dates stay fresh. */
export function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const rupeesPaise = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 });

/** Amounts in rupees with Indian digit grouping, e.g. ₹1,49,999. */
export const formatMoney = (amount: number) => (amount % 1 ? rupeesPaise : rupees).format(amount);

export type ItemView = Item & { derived: ItemStatus };

/** Items of one section with derived expiry status; undefined while loading. */
export function useItems(section: ItemSection): ItemView[] | undefined {
  const settings = useSettings();
  const soon = soonDaysFor(settings, section);
  const list = useLiveQuery(() => db.items.where('section').equals(section).toArray(), [section]);
  return list?.map((i) => ({ ...i, derived: itemStatus(i, soon) }));
}

export function useAllItems(): ItemView[] | undefined {
  const settings = useSettings();
  const list = useLiveQuery(() => db.items.toArray());
  return list?.map((i) => ({ ...i, derived: itemStatus(i, soonDaysFor(settings, i.section)) }));
}

/* Global add/edit launcher for medicines and groceries; `null` section opens the "what are you adding?" chooser. */
type ItemDialogState = { section: ItemSection | null; editId?: number } | null;
let itemState: ItemDialogState = null;
const itemListeners = new Set<() => void>();
export const openItemDialog = (section: ItemSection | null, editId?: number) => {
  itemState = { section, editId };
  itemListeners.forEach((l) => l());
};
export const closeItemDialog = () => {
  itemState = null;
  itemListeners.forEach((l) => l());
};
export const useItemDialog = () =>
  useSyncExternalStore(
    (l) => (itemListeners.add(l), () => itemListeners.delete(l)),
    () => itemState,
    () => null,
  );
