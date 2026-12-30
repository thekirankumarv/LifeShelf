'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, CloudOff, House, Plus, Settings, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatDistanceToNowStrict } from 'date-fns';
import { useAuth, googleSignIn } from '@/lib/google/auth';
import { useBackupState } from '@/lib/backup/autobackup';
import { usesDrive } from '@/lib/db';
import { openAddPurchase, openItemDialog, useAllItems, useOnline, usePendingUploadCount, useProducts, useSettings } from '@/lib/hooks';
import { Button, cn } from '@/components/ui/primitives';
import { SECTION_LIST } from '@/lib/items';
import { ThemeCycleButton, ThemeSwitch } from '@/components/shell/InstallApp';
import { toast } from '@/components/ui/overlay';

const SECTION_NAV = SECTION_LIST.map((c) => ({ href: c.path, label: c.navLabel, short: c.short, icon: c.icon }));
const NAV = [
  { href: '/', label: 'Home', icon: House },
  { href: '/purchases', label: 'Warranties', icon: ShieldCheck },
  ...SECTION_NAV,
  { href: '/reminders', label: 'Reminders', icon: Bell },
  { href: '/settings', label: 'Settings', icon: Settings },
];
// Phones: Home is the logo, so the bar holds every section around the add button.
const MOBILE_TABS = [NAV[1], ...SECTION_NAV];
const sectionAt = (path: string) => SECTION_LIST.find((c) => path.startsWith(c.path));

/** Adds to the section on screen; elsewhere asks what is being added. */
function openAdd(path: string) {
  const here = sectionAt(path);
  if (here) return openItemDialog(here.section);
  if (path.startsWith('/purchases')) return openAddPurchase();
  openItemDialog(null);
}

export default function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const isActive = (href: string) => (href === '/' ? path === '/' : path.startsWith(href));
  const products = useProducts();
  const items = useAllItems();
  const badges: Record<string, { n: number; tone: 'warn' | 'bad' }> = {
    '/reminders': { n: products?.filter((p) => p.derived === 'expiring').length ?? 0, tone: 'warn' },
    ...Object.fromEntries(
      SECTION_LIST.map((c) => [c.path, { n: items?.filter((i) => i.section === c.section && i.derived === 'expired').length ?? 0, tone: 'bad' as const }]),
    ),
  };
  const addLabel = sectionAt(path)?.addLabel ?? (path.startsWith('/purchases') ? 'Add purchase' : 'Add');

  return (
    <div className="min-h-dvh lg:pl-[248px]">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[248px] flex-col border-r border-line bg-surface-2/40 px-4 py-6 backdrop-blur-xl lg:flex">
        <Link href="/" className="mb-8 flex items-center gap-2.5 px-2">
          <Logo />
          <span className="font-display text-[19px] font-semibold tracking-tight">LifeShelf</span>
        </Link>

        <Button size="lg" className="mb-6 w-full" icon={<Plus className="size-[18px]" />} onClick={() => openAdd(path)}>
          {addLabel}
        </Button>

        <nav className="flex flex-col gap-0.5">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = isActive(href);
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  'relative flex h-10 items-center gap-3 rounded-xl px-3 text-[14.5px] font-medium transition-colors',
                  active ? 'bg-surface text-ink shadow-soft' : 'text-muted hover:bg-surface/70 hover:text-ink',
                )}
              >
                <Icon className="relative size-[18px]" />
                <span className="relative">{label}</span>
                {badges[href]?.n > 0 && (
                  <span
                    className={cn(
                      'relative ml-auto rounded-full px-2 text-xs font-semibold tabular',
                      badges[href].tone === 'bad' ? 'bg-expired text-white' : 'bg-expiring-soft text-expiring',
                    )}
                    title={badges[href].tone === 'bad' ? 'Expired' : 'Ending soon'}
                  >
                    {badges[href].n}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto flex flex-col gap-2">
          <SyncStatus />
          <ThemeSwitch />
        </div>
      </aside>

      <header className="sticky top-0 z-30 flex h-[calc(3.5rem+env(safe-area-inset-top))] items-center justify-between border-b border-line/60 bg-paper/75 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-xl lg:hidden">
        <Link href="/" className="flex items-center gap-2">
          <Logo />
          <span className="font-display text-[17px] font-semibold tracking-tight">LifeShelf</span>
        </Link>
        <div className="flex items-center gap-0.5">
          <SyncStatus compact />
          <ThemeCycleButton />
          <Link href="/reminders" aria-label="Reminders" className={cn('relative inline-flex size-9 items-center justify-center rounded-lg hover:bg-surface-2', isActive('/reminders') ? 'text-ink' : 'text-muted')}>
            <Bell className="size-[18px]" />
            {badges['/reminders'].n > 0 && <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-expiring" />}
          </Link>
          <Link href="/settings" aria-label="Settings" className={cn('inline-flex size-9 items-center justify-center rounded-lg hover:bg-surface-2', isActive('/settings') ? 'text-ink' : 'text-muted')}>
            <Settings className="size-[18px]" />
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1120px] px-4 pt-6 pb-32 sm:px-8 lg:px-12 lg:pt-12 lg:pb-16">{children}</main>

      <nav className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 rounded-[26px] border border-line bg-surface/80 shadow-float backdrop-blur-2xl backdrop-saturate-150 lg:hidden">
        <div className="grid h-16 grid-cols-5 px-1">
          {MOBILE_TABS.slice(0, 2).map((n) => (
            <TabLink key={n.href} {...n} active={isActive(n.href)} badge={badges[n.href]} />
          ))}
          <div className="flex items-center justify-center">
            <button
              aria-label={addLabel}
              onClick={() => openAdd(path)}
              className="flex size-12 items-center justify-center rounded-[18px] bg-ink text-paper shadow-float transition-transform active:scale-90"
            >
              <Plus className="size-6" />
            </button>
          </div>
          {MOBILE_TABS.slice(2).map((n) => (
            <TabLink key={n.href} {...n} active={isActive(n.href)} badge={badges[n.href]} />
          ))}
        </div>
      </nav>

    </div>
  );
}

function TabLink({
  href,
  label,
  short,
  icon: Icon,
  active,
  badge,
}: {
  href: string;
  label: string;
  short?: string;
  icon: typeof House;
  active: boolean;
  badge?: { n: number; tone: 'warn' | 'bad' };
}) {
  return (
    <Link
      href={href}
      className={cn(
        'relative flex flex-col items-center justify-center gap-0.5 text-[10.5px] font-medium transition-colors active:scale-95',
        active ? 'text-ink' : 'text-muted',
      )}
    >
      <span className={cn('flex h-7 w-12 items-center justify-center rounded-full transition-colors', active && 'bg-surface-2')}>
        <Icon className="size-[20px]" strokeWidth={active ? 2.2 : 1.8} />
      </span>
      {badge && badge.n > 0 && (
        <span className={cn('absolute top-1 left-1/2 ml-2.5 min-w-4 rounded-full px-1 text-center text-[10px] leading-4 font-semibold tabular', badge.tone === 'bad' ? 'bg-expired text-white' : 'bg-expiring text-white')}>
          {badge.n}
        </span>
      )}
      {short ?? label}
    </Link>
  );
}

function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 512 512" className={cn('size-8 shrink-0', className)} aria-hidden>
      <rect width="512" height="512" rx="120" className="fill-ink" />
      <rect x="128" y="236" width="92" height="104" rx="16" fill="#3cc49c" />
      <rect x="244" y="176" width="64" height="164" rx="20" className="fill-paper" />
      <rect x="256" y="148" width="40" height="34" rx="9" className="fill-paper" fillOpacity=".7" />
      <path d="M362 228 400 242v34c0 27-16 46-38 56-22-10-38-29-38-56v-34z" fill="#e7a83a" />
      <rect x="100" y="348" width="312" height="26" rx="13" className="fill-paper" />
    </svg>
  );
}

function SyncStatus({ compact }: { compact?: boolean }) {
  const online = useOnline();
  const { user, hasToken } = useAuth();
  const driveOn = usesDrive(useSettings());
  const pending = usePendingUploadCount();
  const backup = useBackupState();

  const reconnect = async () => {
    try {
      await googleSignIn();
      toast('Google Drive reconnected');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  let dot = 'bg-covered';
  let text = 'Drive connected';
  let action: ReactNode = null;
  if (!online) {
    dot = 'bg-muted';
    text = pending ? `Offline, ${pending} file${pending > 1 ? 's' : ''} waiting` : 'Offline, saved on this device';
  } else if (!driveOn) {
    dot = 'bg-line-strong';
    text = 'Drive not set up';
    action = (
      <Link href="/settings#drive" className="font-medium text-ink underline-offset-2 hover:underline">
        Set up
      </Link>
    );
  } else if (!user || !hasToken) {
    dot = 'bg-expiring';
    text = pending ? `${pending} file${pending > 1 ? 's' : ''} waiting` : backup.unsaved ? 'Changes not backed up' : 'Drive disconnected';
    action = (
      <button onClick={reconnect} className="font-medium text-ink underline-offset-2 hover:underline">
        Reconnect
      </button>
    );
  } else if (pending || backup.running) {
    dot = 'bg-extended animate-pulse';
    text = pending ? `Uploading ${pending} file${pending > 1 ? 's' : ''}` : 'Backing up';
  } else if (backup.lastAt) {
    text = `Backed up ${formatDistanceToNowStrict(backup.lastAt, { addSuffix: true })}`;
  }

  if (compact) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted">
        {!online ? <CloudOff className="size-4" /> : <span className={cn('size-2 rounded-full', dot)} />}
        {action ?? <span className="hidden sm:inline">{text}</span>}
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-line bg-surface px-3 py-2.5 text-[13px]">
      <div className="flex items-center gap-2 text-ink-2">
        <span className={cn('size-2 shrink-0 rounded-full', dot)} />
        <span className="truncate">{text}</span>
      </div>
      {action && <div className="mt-1 pl-4">{action}</div>}
    </div>
  );
}
