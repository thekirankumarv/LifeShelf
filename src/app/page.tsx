'use client';

import Link from 'next/link';
import { addMonths, differenceInCalendarDays, format, startOfMonth } from 'date-fns';
import { AlertTriangle, ArrowUpRight, ChevronRight, Bell, CloudUpload, FileWarning, ScanLine, ShieldCheck } from 'lucide-react';
import { formatMoney, openAddPurchase, openItemDialog, useAllItems, useNow, useProducts, useSettings, type ItemView, type ProductView } from '@/lib/hooks';
import { SECTIONS, SECTION_LIST } from '@/lib/items';
import { describeExpiry } from '@/lib/item-rules';
import { SectionIcon } from '@/components/items/ItemsPage';
import { parseDay, relativeDay } from '@/lib/warranty';
import { PurchaseRow } from '@/components/warranties/PurchaseCard';
import { Button, EmptyState, Panel, SectionTitle, STATUS_TONE, cn } from '@/components/ui/primitives';
import { InstallBanner } from '@/components/shell/InstallApp';
import { BackupWarning, RestoreOffer } from '@/components/shell/BackupPrompts';

export default function HomePage() {
  const products = useProducts();
  const items = useAllItems();
  const settings = useSettings();
  const now = useNow();

  if (!products || !items) return <div className="h-96" />;

  const live = products.filter((p) => p.derived !== 'expired' && p.derived !== 'claimed');
  const expiring = products.filter((p) => p.derived === 'expiring').sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  const expired = products.filter((p) => p.derived === 'expired');
  const valueCovered = live.reduce((sum, p) => sum + (p.price || 0), 0);
  const recent = [...products].sort((a, b) => (b.createdAt ?? b.purchaseDate).localeCompare(a.createdAt ?? a.purchaseDate)).slice(0, 5);
  const docIssues = products.filter((p) => p.documents.some((d) => d.syncState === 'missing' || d.syncState === 'error'));
  const noDocs = live.filter((p) => p.documents.length === 0);
  const activeItems = items.filter((i) => i.derived !== 'disposed');
  const total = products.length + items.length;

  const hour = now.getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <div>
      <header className="mb-10">
        <p className="text-[15px] text-muted">{format(now, 'EEEE, MMMM d')}</p>
        <h1 className="mt-1 font-display text-[34px] leading-[1.1] font-semibold tracking-[-0.025em] sm:text-[44px]">{greeting}</h1>
      </header>

      <RestoreOffer hasPurchases={total > 0} />
      {total > 0 && <BackupWarning />}
      <InstallBanner />

      {total === 0 ? (
        <Onboarding />
      ) : (
        <>
          <section aria-label="Your shelf" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <ShelfTile
              href="/purchases"
              icon={<ShieldCheck className="size-5" />}
              tone="bg-extended-soft text-extended"
              title="Warranties"
              count={live.length}
              noun="covered"
              warn={expiring.length ? `${expiring.length} ending soon` : null}
              bad={null}
              empty="Add your first purchase"
              hasAny={products.length > 0}
            />
            {SECTION_LIST.map(({ section, path, tone, title, homeEmpty }) => {
              const list = activeItems.filter((i) => i.section === section);
              const bad = list.filter((i) => i.derived === 'expired').length;
              const warn = list.filter((i) => i.derived === 'expiring').length;
              return (
                <ShelfTile
                  key={section}
                  href={path}
                  icon={<SectionIcon section={section} className="size-5" />}
                  tone={tone}
                  title={title}
                  count={list.length}
                  noun="in use"
                  warn={warn ? `${warn} expiring soon` : null}
                  bad={bad ? `${bad} expired` : null}
                  empty={homeEmpty}
                  hasAny={items.some((i) => i.section === section)}
                />
              );
            })}
          </section>

          <div className="mt-12 grid gap-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            <section className="min-w-0">
              <SectionTitle>Needs attention</SectionTitle>
              <Attention items={activeItems} expiring={expiring} docIssues={docIssues} noDocs={noDocs} now={now} />
            </section>
            <section>
              <SectionTitle>Quick actions</SectionTitle>
              <div className="grid grid-cols-3 gap-2">
                <QuickAction icon={<ScanLine className="size-5" />} label="Scan a bill" onClick={() => openAddPurchase('scan')} />
                {SECTION_LIST.map(({ section, homeAddLabel }) => (
                  <QuickAction key={section} icon={<SectionIcon section={section} className="size-5" />} label={homeAddLabel} onClick={() => openItemDialog(section)} />
                ))}
                <QuickAction icon={<Bell className="size-5" />} label="Reminders" href="/reminders" />
                <QuickAction icon={<CloudUpload className="size-5" />} label="Back up" href="/settings#backup" />
              </div>
            </section>
          </div>

          {products.length > 0 && (
            <section className="mt-14">
              <SectionTitle action={<Link href="/purchases" className="text-sm font-medium text-muted hover:text-ink">View all</Link>}>Warranties</SectionTitle>
              <Horizon products={live} now={now} soonDays={settings.expiringSoonDays ?? 30} />
              <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-4">
                <Stat label="Covered" value={live.length} tone="text-covered" />
                <Stat label="Ending soon" value={expiring.length} tone={expiring.length ? 'text-expiring' : undefined} />
                <Stat label="Expired" value={expired.length} />
                <Stat label="Value covered" value={formatMoney(valueCovered)} />
              </div>
              <h3 className="mt-8 mb-2 text-sm font-medium text-muted">Recently added</h3>
              <div className="-mx-3 sm:-mx-4">
                {recent.map((p) => (
                  <PurchaseRow key={p.id} p={p} now={now} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function ShelfTile({
  href, icon, tone, title, count, noun, warn, bad, empty, hasAny,
}: {
  href: string; icon: React.ReactNode; tone: string; title: string; count: number; noun: string; warn: string | null; bad: string | null; empty: string; hasAny: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        'group flex flex-col rounded-2xl border p-5 shadow-soft transition-[border,transform,box-shadow] hover:-translate-y-0.5 hover:shadow-float',
        bad ? 'border-expired/40 bg-surface hover:border-expired' : 'border-line bg-surface hover:border-line-strong',
      )}
    >
      <div className="flex items-center justify-between">
        <span className={cn('relative flex size-10 items-center justify-center rounded-xl', tone)}>
          {icon}
          {bad && <span className="absolute -top-1 -right-1 size-3 rounded-full border-2 border-surface bg-expired" />}
        </span>
        <ArrowUpRight className="size-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
      </div>
      <div className="mt-4 text-[15px] font-medium">{title}</div>
      {hasAny ? (
        <>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="font-display text-3xl font-semibold tracking-tight tabular">{count}</span>
            <span className="text-sm text-muted">{noun}</span>
          </div>
          <div className="mt-2 flex min-h-5 flex-wrap gap-x-3 gap-y-1 text-[13px] font-medium">
            {bad && <span className="text-expired">{bad}</span>}
            {warn && <span className="text-expiring">{warn}</span>}
            {!bad && !warn && <span className="text-covered">All good</span>}
          </div>
        </>
      ) : (
        <p className="mt-1 text-sm text-muted">{empty}</p>
      )}
    </Link>
  );
}

/** The next 12 months, with each warranty's end date placed on it. */
function Horizon({ products, now, soonDays }: { products: ProductView[]; now: Date; soonDays: number }) {
  const start = now;
  const end = addMonths(now, 12);
  const span = differenceInCalendarDays(end, start);
  const within = products
    .filter((p) => parseDay(p.expiryDate) <= end)
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  const beyond = products.length - within.length;
  const next = within[0];
  const months = Array.from({ length: 12 }, (_, i) => startOfMonth(addMonths(now, i + 1)));
  const soonEdge = (Math.min(soonDays, span) / span) * 100;

  return (
    <Panel className="relative overflow-hidden p-6 sm:p-8">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div className="max-w-xl">
          <h2 className="font-display text-xl font-semibold tracking-tight sm:text-2xl">
            {next ? (
              <>
                {next.name} is the next warranty to end, {relativeDay(next.expiryDate, now)}.
              </>
            ) : (
              <>Nothing ends in the next 12 months.</>
            )}
          </h2>
          <p className="mt-2 text-[15px] text-muted">
            {within.length} of {products.length} active warrant{products.length === 1 ? 'y ends' : 'ies end'} within a year
            {beyond > 0 && `, ${beyond} run${beyond === 1 ? 's' : ''} longer`}.
          </p>
        </div>
        {next && (
          <Link href={`/purchases/view?id=${next.id}`} className="inline-flex items-center gap-1 text-sm font-medium text-ink hover:underline">
            Open {next.name}
            <ArrowUpRight className="size-4" />
          </Link>
        )}
      </div>

      <div className="relative mt-10 mb-2 h-24">
        <div className="absolute inset-y-0 left-0 rounded-l-lg bg-expiring-soft" style={{ width: `${soonEdge}%` }} />
        <div className="absolute inset-x-0 top-1/2 h-px bg-line-strong" />
        {months.map((m, i) => {
          const x = (differenceInCalendarDays(m, start) / span) * 100;
          // Phones: label every other month, and never right on top of "Today".
          const crowded = i % 2 === 1 || x < 10;
          return (
            <div key={m.toISOString()} className="absolute inset-y-0" style={{ left: `${x}%` }}>
              <div className="absolute top-1/2 h-2 w-px -translate-y-1/2 bg-line-strong" />
              <span className={cn('absolute bottom-0 -translate-x-1/2 text-[11px] text-muted tabular', crowded && 'hidden sm:inline', x < 6 && 'sm:hidden')}>
                {m.getMonth() === 0 ? format(m, 'yyyy') : format(m, 'MMM')}
              </span>
            </div>
          );
        })}
        <span className="absolute bottom-0 left-0 text-[11px] font-medium text-ink">Today</span>
        {within.map((p, i) => {
          const x = Math.max(0, (differenceInCalendarDays(parseDay(p.expiryDate), start) / span) * 100);
          const tone = STATUS_TONE[p.derived];
          return (
            <div
              key={p.id}
              className="anim-pop group absolute top-1/2"
              style={{ left: `${x}%`, marginTop: i % 2 ? 4 : -22, animationDelay: `${150 + i * 50}ms` }}
            >
              <Link
                href={`/purchases/view?id=${p.id}`}
                aria-label={`${p.name}, ends ${format(parseDay(p.expiryDate), 'MMM d')}`}
                className={cn('block size-[18px] -translate-x-1/2 rounded-full border-[3px] border-surface shadow-soft transition-transform hover:scale-125', tone.bar)}
              />
              <div className="pointer-events-none absolute bottom-full left-0 z-10 mb-2 -translate-x-1/2 rounded-lg bg-ink px-2.5 py-1.5 text-xs whitespace-nowrap text-paper opacity-0 shadow-float transition-opacity group-hover:opacity-100">
                {p.name}, {format(parseDay(p.expiryDate), 'MMM d')}
              </div>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function Stat({ label, value, tone }: { label: string; value: number | string; tone?: string }) {
  return (
    <div className="bg-surface px-5 py-4">
      <div className="text-[13px] text-muted">{label}</div>
      <div className={cn('mt-1 font-display text-2xl font-semibold tracking-tight tabular', tone)}>{value}</div>
    </div>
  );
}

function Attention({
  items,
  expiring,
  docIssues,
  noDocs,
  now,
}: {
  items: ItemView[];
  expiring: ProductView[];
  docIssues: ProductView[];
  noDocs: ProductView[];
  now: Date;
}) {
  type Row = { key: string; href: string; name: string; text: string; icon: React.ReactNode; bad?: boolean };
  const byExpiry = (a: ItemView, b: ItemView) => a.expiryDate.localeCompare(b.expiryDate);
  const rows: Row[] = [
    ...items.filter((i) => i.derived === 'expired').sort(byExpiry).map((i) => ({
      key: `i${i.id}`, href: `${SECTIONS[i.section].path}?item=${i.id}`, name: i.name, bad: true,
      text: `${SECTIONS[i.section].kind}, ${describeExpiry(i.expiryDate, now).toLowerCase()}`,
      icon: <AlertTriangle className="size-4 text-expired" />,
    })),
    ...items.filter((i) => i.derived === 'expiring').sort(byExpiry).map((i) => ({
      key: `i${i.id}`, href: `${SECTIONS[i.section].path}?item=${i.id}`, name: i.name,
      text: `${SECTIONS[i.section].kind}, ${describeExpiry(i.expiryDate, now).toLowerCase()}`,
      icon: <SectionIcon section={i.section} className="size-4 text-expiring" />,
    })),
    ...expiring.map((p) => ({ key: `p${p.id}`, href: `/purchases/view?id=${p.id}`, name: p.name, text: `Warranty ends ${relativeDay(p.expiryDate, now)}`, icon: <ShieldCheck className="size-4 text-expiring" /> })),
    ...docIssues.map((p) => ({ key: `p${p.id}`, href: `/purchases/view?id=${p.id}`, name: p.name, text: 'A document is missing in Drive', icon: <FileWarning className="size-4 text-expired" /> })),
    ...noDocs.slice(0, 3).map((p) => ({ key: `p${p.id}`, href: `/purchases/view?id=${p.id}`, name: p.name, text: 'No invoice attached yet', icon: <FileWarning className="size-4 text-muted" /> })),
  ]
    .filter((row, i, all) => all.findIndex((x) => x.key === row.key) === i)
    .slice(0, 8);

  if (!rows.length) {
    return (
      <div className="rounded-2xl bg-covered-soft px-5 py-4 text-sm text-ink-2">
        <span className="font-medium text-covered">All clear.</span> Nothing has expired, nothing is about to, and every purchase has its paperwork.
      </div>
    );
  }
  return (
    <ul className="flex flex-col gap-px overflow-hidden rounded-2xl border border-line bg-line">
      {rows.map((row) => (
        <li key={row.key}>
          <Link href={row.href} className={cn('flex items-center gap-3 px-4 py-3 transition-colors', row.bad ? 'bg-expired-soft hover:brightness-[0.98]' : 'bg-surface hover:bg-surface-2')}>
            <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg', row.bad ? 'bg-surface' : 'bg-surface-2')}>{row.icon}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{row.name}</div>
              <div className={cn('text-[13px]', row.bad ? 'font-medium text-expired' : 'text-muted')}>{row.text}</div>
            </div>
            <ChevronRight className="size-4 shrink-0 text-muted" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function QuickAction({ icon, label, onClick, href }: { icon: React.ReactNode; label: string; onClick?: () => void; href?: string }) {
  const cls =
    'flex flex-col items-center gap-2 rounded-2xl border border-line bg-surface px-2 py-4 text-[13px] font-medium text-ink-2 transition-colors hover:border-line-strong hover:text-ink';
  return href ? (
    <Link href={href} className={cls}>
      {icon}
      {label}
    </Link>
  ) : (
    <button onClick={onClick} className={cls}>
      {icon}
      {label}
    </button>
  );
}

function Onboarding() {
  const steps = [
    { title: 'Add what you own', body: 'A purchase with a warranty, a medicine, a grocery or a skincare product. Expiry dates are tracked for you.', action: <Button onClick={() => openItemDialog(null)}>Add something</Button> },
    { title: 'Connect Google Drive', body: 'Invoices, warranty cards and automatic backups are kept in your own Drive, so nothing is lost.', action: <Link href="/settings#drive"><Button variant="secondary">Set up Drive</Button></Link> },
    { title: 'Turn on alerts', body: 'Get a notification before a warranty ends or anything expires.', action: <Link href="/settings#notifications"><Button variant="secondary" icon={<Bell className="size-4" />}>Reminders</Button></Link> },
  ];
  return (
    <div>
      <EmptyState
        icon={<ScanLine className="size-6" />}
        title="Your warranties, medicines, groceries and personal care, in one place"
        body="Everything stays on this device and is backed up to your own Google Drive. Nothing is kept on our servers."
        className="mb-8 border-solid bg-surface"
      />
      <ol className="grid gap-4 md:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.title} className="flex flex-col rounded-2xl border border-line bg-surface p-6">
            <span className="mb-4 flex size-8 items-center justify-center rounded-full bg-surface-2 font-display text-sm font-semibold tabular">{i + 1}</span>
            <h3 className="font-display text-base font-semibold">{s.title}</h3>
            <p className="mt-1 mb-5 flex-1 text-sm text-muted">{s.body}</p>
            <div>{s.action}</div>
          </li>
        ))}
      </ol>
    </div>
  );
}
