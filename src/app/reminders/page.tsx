'use client';

import Link from 'next/link';
import { differenceInCalendarDays, format, parseISO, subDays } from 'date-fns';
import { BellOff, BellRing, Repeat } from 'lucide-react';
import { useMemo } from 'react';
import { db, getSettings, uid, updateSettings } from '@/lib/db';
import { useAllItems, useNow, useProducts, useSettings, type ProductView } from '@/lib/hooks';
import { SECTIONS } from '@/lib/items';
import { describeExpiry } from '@/lib/item-rules';
import { SectionIcon } from '@/components/items/ItemsPage';
import { describeReminderWhen, nextOccurrence } from '@/lib/warranty';
import { askPermission, sendTestNotification, usePermission } from '@/lib/notify';
import { saveReminders } from '@/components/warranties/RemindersPanel';
import { CategoryGlyph } from '@/components/warranties/PurchaseCard';
import { toast } from '@/components/ui/overlay';
import { Button, EmptyState, PageHeader, Panel, Toggle, cn } from '@/components/ui/primitives';

export default function RemindersPage() {
  const products = useProducts();
  const settings = useSettings();
  const now = useNow();

  const { groups, sent, withoutReminders } = useMemo(() => {
    const upcoming: { p: ProductView; r: ProductView['reminders'][number]; at: Date }[] = [];
    const sent: typeof upcoming = [];
    const monthAgo = subDays(now, 30);
    for (const p of products ?? []) {
      if (p.derived === 'claimed' || p.derived === 'expired') continue;
      for (const r of p.reminders) {
        const at = nextOccurrence(r, p.expiryDate, now);
        if (at) upcoming.push({ p, r, at });
        if (r.lastFiredAt && parseISO(r.lastFiredAt) > monthAgo) sent.push({ p, r, at: parseISO(r.lastFiredAt) });
      }
    }
    upcoming.sort((a, b) => a.at.getTime() - b.at.getTime());
    sent.sort((a, b) => b.at.getTime() - a.at.getTime());
    const bucket = (d: Date) => {
      const days = differenceInCalendarDays(d, now);
      return days <= 7 ? 'Next 7 days' : days <= 31 ? 'This month' : days <= 92 ? 'Next 3 months' : 'Later';
    };
    const groups = new Map<string, typeof upcoming>();
    upcoming.forEach((u) => groups.set(bucket(u.at), [...(groups.get(bucket(u.at)) ?? []), u]));
    const withoutReminders = (products ?? []).filter((p) => (p.derived === 'active' || p.derived === 'expiring' || p.derived === 'extended') && p.reminders.length === 0);
    return { groups: [...groups.entries()], sent: sent.slice(0, 8), withoutReminders };
  }, [products, now]);

  const applyDefaults = async () => {
    const s = await getSettings();
    await db.transaction('rw', db.products, async () => {
      for (const p of withoutReminders) {
        await saveReminders(p.id!, (s.defaultReminderDays ?? []).map((d) => ({ id: uid(), daysBefore: d, time: s.defaultReminderTime, enabled: true })));
      }
    });
    toast(`Reminders added to ${withoutReminders.length} purchase${withoutReminders.length > 1 ? 's' : ''}`);
  };

  return (
    <div>
      <PageHeader title="Reminders" subtitle="What is about to expire, and every warranty reminder scheduled." />

      <div className="mb-10">
        <BrowserCard enabled={!!settings.browserNotificationsEnabled} />
      </div>

      <ExpiringItems now={now} />

      {withoutReminders.length > 0 && (
        <div className="mb-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-expiring-soft px-5 py-4">
          <p className="text-sm text-ink-2">
            <strong className="font-semibold">{withoutReminders.length} active warrant{withoutReminders.length > 1 ? 'ies have' : 'y has'} no reminders.</strong>{' '}
            Add your default schedule ({(settings.defaultReminderDays ?? []).join(', ')} days before)?
          </p>
          <Button size="sm" onClick={applyDefaults}>Add default reminders</Button>
        </div>
      )}

      {!products ? null : groups.length === 0 ? (
        <EmptyState
          icon={<BellOff className="size-6" />}
          title="No reminders scheduled"
          body="Reminders appear here once you add purchases with active warranties."
        />
      ) : (
        <div className="flex flex-col gap-10">
          {groups.map(([label, items]) => (
            <section key={label}>
              <h2 className="mb-3 font-display text-lg font-semibold tracking-tight">
                {label} <span className="font-sans text-sm font-normal text-muted tabular">{items.length}</span>
              </h2>
              <ul className="divide-y divide-line overflow-hidden rounded-3xl border border-line bg-surface">
                {items.map(({ p, r, at }) => (
                  <li key={`${p.id}-${r.id}`} className="flex items-center gap-4 px-4 py-3 sm:px-5">
                    <div className="w-12 shrink-0 text-center">
                      <div className="text-[11px] font-medium text-muted">{format(at, 'MMM')}</div>
                      <div className="font-display text-xl leading-none font-semibold tabular">{format(at, 'd')}</div>
                    </div>
                    <CategoryGlyph name={p.name} category={p.category} className="hidden size-10 sm:flex" />
                    <Link href={`/purchases/view?id=${p.id}`} className="min-w-0 flex-1">
                      <div className="truncate text-[15px] font-medium hover:underline">{p.name}</div>
                      <div className="flex items-center gap-1 truncate text-[13px] text-muted">
                        {r.repeatEveryDays ? <Repeat className="size-3 shrink-0" /> : null}
                        {format(at, 'EEE h:mm a')}, {describeReminderWhen(r).toLowerCase()}
                      </div>
                    </Link>
                    <Toggle
                      label={`${r.enabled ? 'Pause' : 'Resume'} reminder for ${p.name}`}
                      checked={r.enabled}
                      onChange={(v) => void saveReminders(p.id!, p.reminders.map((x) => (x.id === r.id ? { ...x, enabled: v } : x)))}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {sent.length > 0 && (
        <section className="mt-12">
          <h2 className="mb-3 font-display text-lg font-semibold tracking-tight">Sent in the last 30 days</h2>
          <ul className="flex flex-col gap-1 text-sm">
            {sent.map(({ p, r, at }) => (
              <li key={`${p.id}-${r.id}-sent`} className="flex justify-between gap-4 rounded-lg px-1 py-1.5 text-muted">
                <Link href={`/purchases/view?id=${p.id}`} className="truncate text-ink-2 hover:underline">{p.name}</Link>
                <span className="shrink-0 tabular">{format(at, 'MMM d, h:mm a')}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Medicines and groceries that have expired or are inside their alert window. */
function ExpiringItems({ now }: { now: Date }) {
  const items = useAllItems();
  const list = (items ?? [])
    .filter((i) => i.derived === 'expired' || i.derived === 'expiring')
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  if (!list.length) return null;
  return (
    <section className="mb-10">
      <h2 className="mb-3 font-display text-lg font-semibold tracking-tight">
        Medicines and groceries <span className="font-sans text-sm font-normal text-muted tabular">{list.length}</span>
      </h2>
      <ul className="flex flex-col gap-px overflow-hidden rounded-3xl border border-line bg-line">
        {list.map((i) => (
          <li key={i.id}>
            <Link
              href={`${SECTIONS[i.section].path}?item=${i.id}`}
              className={cn('flex items-center gap-4 px-4 py-3 sm:px-5', i.derived === 'expired' ? 'bg-expired-soft hover:bg-expired-soft/80' : 'bg-surface hover:bg-surface-2')}
            >
              <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl', i.derived === 'expired' ? 'bg-expired text-white' : 'bg-surface-2 text-ink-2')}>
                <SectionIcon section={i.section} className="size-[18px]" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium">{i.name}</span>
                <span className="block text-[13px] text-muted">{SECTIONS[i.section].title}</span>
              </span>
              <span className={cn('shrink-0 text-[13px] font-medium tabular', i.derived === 'expired' ? 'text-expired' : 'text-expiring')}>
                {describeExpiry(i.expiryDate, now)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function BrowserCard({ enabled }: { enabled: boolean }) {
  const perm = usePermission();

  const turnOn = async () => {
    const p = await askPermission();
    if (p === 'granted') {
      await updateSettings({ browserNotificationsEnabled: true });
      await sendTestNotification();
      toast('Notifications turned on');
    }
  };

  const on = enabled && perm === 'granted';
  let body = 'Off. Turn on to get a notification on this device.';
  if (perm === 'unsupported') body = 'This browser does not support notifications. Try Chrome, Edge, Firefox or Safari.';
  else if (perm === 'denied') body = 'Blocked in your browser. Allow notifications for this site in the address bar, then reload.';
  else if (on) body = 'On for this browser. Reminders show while LifeShelf is open in a tab or installed as an app.';

  return (
    <Panel className="flex items-start gap-4 p-5">
      <div className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl', on ? 'bg-covered-soft text-covered' : 'bg-surface-2 text-muted')}>
        <BellRing className="size-5" />
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="font-medium">Browser notifications</h3>
        <p className="mt-0.5 text-sm text-muted">{body}</p>
        <div className="mt-3 flex gap-2">
          {perm === 'default' || (perm === 'granted' && !enabled) ? (
            <Button size="sm" onClick={turnOn}>Turn on</Button>
          ) : on ? (
            <Button size="sm" variant="secondary" onClick={() => sendTestNotification().then(() => toast('Test notification sent'))}>Send a test</Button>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}
