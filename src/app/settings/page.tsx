'use client';

import { formatDistanceToNow, parseISO } from 'date-fns';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Check,
  ChevronDown,
  Coffee,
  KeyRound,
  CloudUpload,
  Download,
  ExternalLink,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Link2,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, updateSettings, type AppSettings } from '@/lib/db';
import { googleSignIn, logout, signOutAndErase, useAuth } from '@/lib/google/auth';
import { DriveAuthError, parseFolderId, validateFolder } from '@/lib/google/drive';
import { adoptRoot, createRoot, ensureLayout, findExistingRoot } from '@/lib/google/vault';
import { describeLoss, markDecided, prepareForErase, runAutoBackup, refreshBackupState, useBackupState } from '@/lib/backup/autobackup';
import { pickDriveFolder, pickerAvailable } from '@/lib/google/picker';
import { SECTION_LIST, soonDaysFor } from '@/lib/items';
import { syncPendingUploads, verifyDriveFiles } from '@/lib/documents';
import { backupBlob, backupFileName, describeContents, downloadBlob, localContents, fetchDriveBackup, listDriveBackups, parseBackup, restoreBackup, saveBackupToDrive, type BackupFile, type DriveBackup } from '@/lib/backup/backup';
import { GeminiError, KEY_URL, keyProblem, maskKey, saveGeminiKey, useGeminiKey, verifyKey } from '@/lib/gemini';
import { askPermission, sendTestNotification, usePermission } from '@/lib/notify';
import { useCategories, useOnline, usePendingUploadCount, useProducts, useSettings } from '@/lib/hooks';
import SettingsGuides from '@/components/settings/SettingsGuides';
import { InstallSettingsRow } from '@/components/shell/InstallApp';
import { confirm, toast } from '@/components/ui/overlay';
import { Button, Field, IconButton, Input, PageHeader, Panel, Select, Toggle, cn } from '@/components/ui/primitives';

const SECTIONS = [
  ['account', 'Account'],
  ['drive', 'Google Drive'],
  ['storage', 'Sync and storage'],
  ['backup', 'Backup and restore'],
  ['scanning', 'Bill scanning'],
  ['notifications', 'Notifications'],
  ['categories', 'Warranty categories'],
  ['preferences', 'Preferences'],
  ['help', 'Setup guides'],
] as const;

/** Runs a Drive action; on an expired session, offers to reconnect and retries once. */
async function drive<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof DriveAuthError) {
      try {
        await googleSignIn();
        return await fn();
      } catch (e2) {
        toast((e2 as Error).message, 'error');
        return;
      }
    }
    toast((e as Error).message, 'error');
  }
}

export default function SettingsPage() {
  const settings = useSettings();
  const [active, setActive] = useState('account');

  useEffect(() => {
    const expand = () => {
      const el = location.hash && document.getElementById(location.hash.slice(1));
      if (el instanceof HTMLDetailsElement) {
        el.open = true;
        el.scrollIntoView();
      }
    };
    expand();
    window.addEventListener('hashchange', expand);
    return () => window.removeEventListener('hashchange', expand);
  }, []);

  useEffect(() => {
    const els = SECTIONS.map(([id]) => document.getElementById(id)).filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive(top.target.id);
      },
      { rootMargin: '-20% 0px -70% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <div>
      <PageHeader title="Settings" subtitle="Your Google Drive connection, backups, reminders and preferences." />
      <div className="grid gap-10 lg:grid-cols-[180px_minmax(0,1fr)]">
        <nav className="sticky top-12 hidden self-start lg:block" aria-label="Settings sections">
          <ul className="flex flex-col gap-0.5 border-l border-line">
            {SECTIONS.map(([id, label]) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  className={cn(
                    '-ml-px block border-l-2 py-1.5 pl-4 text-sm transition-colors',
                    active === id ? 'border-ink font-medium text-ink' : 'border-transparent text-muted hover:text-ink',
                  )}
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex min-w-0 flex-col gap-3">
          <AccountSection />
          <DriveSection settings={settings} />
          <StorageSection settings={settings} />
          <BackupSection settings={settings} />
          <ScanningSection />
          <NotificationsSection settings={settings} />
          <CategoriesSection />
          <PreferencesSection settings={settings} />
          <Section id="help" title="Setup guides" description="Step by step help for each part of LifeShelf.">
            <SettingsGuides />
          </Section>
          <SupportCard />
          <p className="text-sm text-muted">
            <Link href="/privacy" className="underline underline-offset-2 hover:text-ink">Privacy policy</Link>
            <span className="mx-2">·</span>
            <Link href="/terms" className="underline underline-offset-2 hover:text-ink">Terms of service</Link>
          </p>
        </div>
      </div>
    </div>
  );
}

const COFFEE = 'https://buymeacoffee.com/thekirankumarv';

function SupportCard() {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-4 rounded-3xl border border-[#FFDD00]/25 bg-[#FFDD00]/[0.06] px-5 py-5">
      <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#FFDD00]/15">
        <Coffee className="size-6 text-[#E6C200] dark:text-[#FFDD00]" />
      </div>
      <div className="min-w-0 flex-1 basis-56">
        <h2 className="font-display text-lg font-semibold tracking-tight">Support the developer</h2>
        <p className="mt-0.5 text-sm text-muted">LifeShelf is free and built by one developer. If it helps you keep track of your warranties, a coffee keeps it going.</p>
      </div>
      <a
        href={COFFEE}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex shrink-0 items-center gap-2 rounded-full bg-[#FFDD00] px-5 py-2.5 text-sm font-semibold text-black transition-[filter] hover:brightness-95"
      >
        <Coffee className="size-4" /> Buy me a coffee
      </a>
    </div>
  );
}

/** Collapsed to its title until opened, so the page reads as a short list. Opening a #link expands it. */
function Section({ id, title, description, open, children }: { id: string; title: string; description?: string; open?: boolean; children: ReactNode }) {
  return (
    <details id={id} open={open} className="group/s scroll-mt-20 rounded-3xl border border-line bg-surface/60 shadow-soft open:bg-transparent open:border-transparent open:shadow-none lg:scroll-mt-12">
      <summary className="flex cursor-pointer list-none items-center gap-4 rounded-3xl px-5 py-4 transition-colors group-open/s:px-0 hover:bg-surface group-open/s:hover:bg-transparent [&::-webkit-details-marker]:hidden">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-lg font-semibold tracking-tight group-open/s:text-2xl">{title}</h2>
          {description && <p className="mt-0.5 line-clamp-1 text-sm text-muted group-open/s:line-clamp-none group-open/s:text-[15px]">{description}</p>}
        </div>
        <ChevronDown className="size-5 shrink-0 text-muted transition-transform group-open/s:rotate-180" />
      </summary>
      <div className="pt-1 pb-2">{children}</div>
    </details>
  );
}

function SettingRow({ title, body, control, className }: { title: ReactNode; body?: ReactNode; control?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4', className)}>
      <div className="min-w-0 flex-1 basis-60">
        <div className="text-[15px] font-medium">{title}</div>
        {body && <div className="mt-0.5 text-sm text-muted">{body}</div>}
      </div>
      {control && <div className="flex shrink-0 flex-wrap items-center gap-2">{control}</div>}
    </div>
  );
}

/** Backs up first when possible, then confirms with an honest account of anything that would be lost. */
async function confirmErase(title: string, confirmLabel: string) {
  toast('Saving to Google Drive first…', 'info');
  const loss = describeLoss(await prepareForErase());
  return confirm({
    title,
    body: loss ? (
      <>
        This permanently deletes <strong>{loss}</strong>. Reconnect Google Drive or download a backup file first if you might need them.
      </>
    ) : (
      'Everything is backed up to your Google Drive, so you can restore it on any device. This erases only what is stored in this browser.'
    ),
    confirm: confirmLabel,
    danger: true,
  });
}

const ago = (iso?: string) => (iso ? `${formatDistanceToNow(parseISO(iso))} ago` : 'Never');

/* ---------------- Account ---------------- */

function AccountSection() {
  const router = useRouter();
  const { user, ready, hasToken } = useAuth();
  const [busy, setBusy] = useState(false);
  const signIn = async () => {
    setBusy(true);
    try {
      await googleSignIn();
      toast('Signed in');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
    setBusy(false);
  };
  const eraseAndSignOut = async () => {
    if (!(await confirmErase('Sign out and remove your data from this device?', 'Sign out and remove'))) return;
    await signOutAndErase();
    router.push('/');
  };
  return (
    <Section id="account" open title="Account" description="Sign in to keep documents and backups in your Google Drive. Everything else works without an account.">
      <Panel className="divide-y divide-line">
        {!ready ? (
          <div className="h-[76px]" />
        ) : user ? (
          <>
            <SettingRow
              title={
                <span className="flex items-center gap-3">
                  {user.picture ? <img src={user.picture} alt="" className="size-10 rounded-full" referrerPolicy="no-referrer" /> : null}
                  <span className="min-w-0">
                    <span className="block truncate">{user.name ?? 'Google account'}</span>
                    <span className="block truncate text-sm font-normal text-muted">{user.email}</span>
                  </span>
                </span>
              }
              control={
                <>
                  {!hasToken && <Button size="sm" variant="secondary" onClick={signIn} loading={busy}>Reconnect Drive</Button>}
                  <Button size="sm" variant="ghost" icon={<LogOut className="size-4" />} onClick={() => (logout(), toast('Signed out'))}>
                    Sign out
                  </Button>
                </>
              }
            />
            <SettingRow
              title="Using a shared computer?"
              body="Sign out and erase everything LifeShelf saved in this browser. Your Drive copy stays safe."
              control={<Button size="sm" variant="ghost" className="text-expired" onClick={eraseAndSignOut}>Sign out and remove data</Button>}
            />
          </>
        ) : (
          <SettingRow title="Not signed in" body="Your purchases are saved on this device." control={<GoogleButton onClick={signIn} loading={busy} />} />
        )}
      </Panel>
    </Section>
  );
}

function GoogleButton({ onClick, loading }: { onClick: () => void; loading?: boolean }) {
  return (
    <Button variant="secondary" onClick={onClick} loading={loading} icon={!loading && <GoogleG />}>
      Sign in with Google
    </Button>
  );
}

function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" className="size-4" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/* ---------------- Drive ---------------- */

type Check = { label: string; ok: boolean | null };

function DriveSection({ settings }: { settings: AppSettings }) {
  const { user } = useAuth();
  const online = useOnline();
  const [mode, setMode] = useState<'idle' | 'link'>('idle');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const connected = !!settings.googleDriveFolderId;
  const changing = !connected || mode === 'link' || checks !== null;

  const connect = async (folderId: string) => {
    setError(null);
    setChecks([
      { label: 'Folder found', ok: null },
      { label: 'It is a folder, not a file', ok: null },
      { label: 'Not in the trash', ok: null },
      { label: 'You can add files to it', ok: null },
    ]);
    const result = await validateFolder(folderId);
    if (!result.ok) {
      const r = result.reason;
      const failedAt = r.includes('not found') ? 0 : r.includes('not a folder') ? 1 : r.includes('trash') ? 2 : r.includes('view access') ? 3 : 0;
      setChecks((c) => c!.map((x, i) => ({ ...x, ok: i < failedAt ? true : i === failedAt ? false : null })));
      setError(r);
      return false;
    }
    setChecks((c) => c!.map((x) => ({ ...x, ok: true })));
    await adoptRoot(result.folder);
    await ensureLayout(result.folder.id);
    await updateSettings({ googleDriveFolderId: result.folder.id, googleDriveFolderName: result.folder.name });
    toast(`Connected to "${result.folder.name}"`);
    setMode('idle');
    setTimeout(() => setChecks(null), 2500);
    void syncPendingUploads().then(() => verifyDriveFiles()).then(() => runAutoBackup()).catch(() => undefined);
    return true;
  };

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    await drive(fn);
    setBusy(null);
  };

  const createFolder = () =>
    run('create', async () => {
      // Reuse the LifeShelf folder from another device before making a new one.
      const folder = (await findExistingRoot()) ?? (await createRoot());
      await connect(folder.id);
    });

  const pick = () =>
    run('pick', async () => {
      const picked = await pickDriveFolder();
      if (picked) await connect(picked.id);
    });

  const fromLink = () => run('link', () => connect(parseFolderId(link)));

  const disconnect = async () => {
    if (!(await confirm({
      title: 'Disconnect Google Drive?',
      body: 'Your purchases and the files already in Drive stay as they are. New documents will wait on this device until you connect a folder again.',
      confirm: 'Disconnect',
    }))) return;
    await updateSettings({ googleDriveFolderId: undefined, googleDriveFolderName: undefined });
    toast('Drive disconnected');
  };

  return (
    <Section id="drive" title="Google Drive" description="Invoices and warranty cards are kept in your own Google Drive, not on our servers.">
      <Panel>
        {connected && (
          <SettingRow
            title={
              <span className="flex items-center gap-3">
                <span className="flex size-10 items-center justify-center rounded-xl bg-covered-soft text-covered"><FolderOpen className="size-5" /></span>
                <span>
                  <span className="block">{settings.googleDriveFolderName ?? 'LifeShelf'}</span>
                  <span className="block text-sm font-normal text-muted">Each purchase gets a subfolder here</span>
                </span>
              </span>
            }
            control={
              <>
                <a href={`https://drive.google.com/drive/folders/${encodeURIComponent(settings.googleDriveFolderId ?? "")}`} target="_blank" rel="noopener noreferrer">
                  <Button size="sm" variant="ghost" icon={<ExternalLink className="size-4" />}>Open</Button>
                </a>
                <Button size="sm" variant="ghost" onClick={() => setMode(mode === 'link' ? 'idle' : 'link')}>Change folder</Button>
                <Button size="sm" variant="ghost" onClick={disconnect}>Disconnect</Button>
              </>
            }
          />
        )}

        {changing && (
          <div className={cn('flex flex-col gap-5 p-5', connected && 'border-t border-line')}>
            {!user ? (
              <Step n={1} title="Sign in with Google" body="Allow LifeShelf to create and manage its own files in your Drive.">
                <GoogleButton onClick={() => run('signin', googleSignIn)} loading={busy === 'signin'} />
              </Step>
            ) : (
              <>
                {!connected && <Step n={1} title="Signed in" body={user.email ?? ''} done />}
                <Step n={connected ? undefined : 2} title={connected ? 'Pick a different folder' : 'Choose where files go'} body="Start fresh with a dedicated folder, or use one you already have.">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <OptionCard icon={<FolderPlus className="size-5" />} title="Use a LifeShelf folder" body="Recommended. Finds the one from your other devices, or creates it." onClick={createFolder} loading={busy === 'create'} disabled={!online} />
                    {pickerAvailable() && (
                      <OptionCard icon={<FolderOpen className="size-5" />} title="Choose a folder" body="Pick any folder from your Drive." onClick={pick} loading={busy === 'pick'} disabled={!online} />
                    )}
                  </div>
                  <button className="mt-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink" onClick={() => setMode(mode === 'link' ? 'idle' : 'link')}>
                    <Link2 className="size-3.5" /> Paste a folder link instead
                  </button>
                  {mode === 'link' && (
                    <div className="mt-3 flex gap-2">
                      <Input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://drive.google.com/drive/folders/…" aria-label="Drive folder link" />
                      <Button className="h-11" onClick={fromLink} loading={busy === 'link'} disabled={!link.trim()}>Check folder</Button>
                    </div>
                  )}
                  {mode === 'link' && (
                    <p className="mt-2 text-xs text-muted">LifeShelf can only open folders it created or that you choose with the picker. If a pasted link fails, use Choose a folder.</p>
                  )}
                </Step>
              </>
            )}

            {checks && (
              <ul className="flex flex-col gap-1.5 rounded-xl bg-surface-2 p-4 text-sm" aria-live="polite">
                {checks.map((c) => (
                  <li key={c.label} className={cn('flex items-center gap-2', c.ok === null && 'text-muted')}>
                    {c.ok === true ? <Check className="size-4 text-covered" /> : c.ok === false ? <X className="size-4 text-expired" /> : <span className="size-4 rounded-full border-2 border-line-strong" />}
                    {c.label}
                  </li>
                ))}
                {error && <li className="mt-2 text-expired">{error}</li>}
              </ul>
            )}
            {!online && <p className="text-sm text-muted">You are offline. Connect to the internet to set up Drive.</p>}
          </div>
        )}
      </Panel>
    </Section>
  );
}

function Step({ n, title, body, done, children }: { n?: number; title: string; body?: string; done?: boolean; children?: ReactNode }) {
  return (
    <div className="flex gap-4">
      {n !== undefined && (
        <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold tabular', done ? 'bg-covered text-white' : 'bg-ink text-paper')}>
          {done ? <Check className="size-4" /> : n}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="font-medium">{title}</div>
        {body && <p className="mt-0.5 mb-3 text-sm text-muted">{body}</p>}
        {children}
      </div>
    </div>
  );
}

function OptionCard({ icon, title, body, onClick, loading, disabled }: { icon: ReactNode; title: string; body: string; onClick: () => void; loading?: boolean; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled || loading}
      className="flex items-start gap-3 rounded-xl border border-line-strong bg-surface p-4 text-left transition-colors hover:border-ink/50 disabled:opacity-50"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-ink-2">{loading ? <RefreshCw className="size-4 animate-spin" /> : icon}</span>
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-[13px] text-muted">{body}</span>
      </span>
    </button>
  );
}

/* ---------------- Storage ---------------- */

function StorageSection({ settings }: { settings: AppSettings }) {
  const products = useProducts() ?? [];
  const pending = usePendingUploadCount();
  const pendingBytes = useLiveQuery(async () => (await db.pendingUploads.toArray()).reduce((s, p) => s + p.blob.size, 0)) ?? 0;
  const [estimate, setEstimate] = useState<{ usage?: number; quota?: number } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const online = useOnline();
  const docs = products.flatMap((p) => p.documents);
  const synced = docs.filter((d) => d.syncState === 'synced').length;
  const missing = docs.filter((d) => d.syncState === 'missing' || d.syncState === 'error').length;

  useEffect(() => {
    navigator.storage?.estimate?.().then(setEstimate).catch(() => undefined);
    navigator.storage?.persisted?.().then(setPersisted).catch(() => undefined);
  }, [products.length, pending]);

  const syncNow = async () => {
    setBusy(true);
    await drive(async () => {
      const up = await syncPendingUploads();
      if (up.blocked === 'auth') throw new DriveAuthError();
      if (up.blocked === 'no-folder') throw new Error('Connect a Drive folder first.');
      const v = await verifyDriveFiles();
      if (!v.rootOk) toast('Your LifeShelf folder is missing or in the trash. Pick a folder again under Google Drive.', 'error');
      else toast(`Checked ${v.checked} file${v.checked === 1 ? '' : 's'}${up.uploaded ? `, uploaded ${up.uploaded}` : ''}${v.missing ? `. ${v.missing} missing in Drive` : ''}`);
    });
    setBusy(false);
  };

  const clearAll = async () => {
    if (!(await confirmErase('Delete everything on this device?', 'Delete all local data'))) return;
    await signOutAndErase();
    location.reload();
  };

  const mb = (n?: number) => (n === undefined ? '…' : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

  return (
    <Section id="storage" title="Sync and storage" description="Purchase details live in this browser. Documents upload to Drive in the background and are checked for changes made in Drive.">
      <Panel className="divide-y divide-line">
        <SettingRow
          title="Drive sync"
          body={
            <>
              {synced} of {docs.length} documents in Drive{pending ? `, ${pending} waiting to upload` : ''}
              {missing ? <span className="text-expired">, {missing} missing</span> : ''}. Last checked {ago(settings.lastSyncAt).toLowerCase()}.
            </>
          }
          control={<Button size="sm" variant="secondary" icon={<RefreshCw className={cn('size-4', busy && 'animate-spin')} />} onClick={syncNow} disabled={busy || !online || !settings.googleDriveFolderId}>Sync now</Button>}
        />
        <SettingRow
          title="Space used on this device"
          body={`${mb(estimate?.usage)} used, including ${mb(pendingBytes)} of files waiting to upload. ${products.length} purchases.`}
          control={<HardDrive className="size-5 text-muted" />}
        />
        <SettingRow
          title="Keep data on this device"
          body={persisted ? 'On. Your browser will not clear LifeShelf data to free up space.' : 'Ask your browser not to clear LifeShelf data when space runs low.'}
          control={
            persisted ? (
              <span className="flex items-center gap-1.5 text-sm font-medium text-covered"><Check className="size-4" /> On</span>
            ) : (
              <Button size="sm" variant="secondary" onClick={async () => {
                const ok = await navigator.storage?.persist?.();
                setPersisted(!!ok);
                toast(ok ? 'Storage protected' : 'Your browser declined. Installing LifeShelf as an app usually allows it.', ok ? 'ok' : 'error');
              }}>Turn on</Button>
            )
          }
        />
        <SettingRow
          title={<span className="text-expired">Delete all local data</span>}
          body="Erase everything stored in this browser. Drive files are kept."
          control={<Button size="sm" variant="ghost" className="text-expired" icon={<Trash2 className="size-4" />} onClick={clearAll}>Delete</Button>}
        />
      </Panel>
    </Section>
  );
}

/* ---------------- Backup ---------------- */

function BackupSection({ settings }: { settings: AppSettings }) {
  const online = useOnline();
  const { hasToken } = useAuth();
  const backup = useBackupState();
  const [backups, setBackups] = useState<DriveBackup[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const rootId = settings.googleDriveFolderId;
  const auto = settings.autoBackup !== false;

  const loadBackups = async () => {
    if (!rootId) return;
    const list = await drive(() => listDriveBackups(rootId));
    if (list) setBackups(list);
  };

  useEffect(() => {
    if (rootId && hasToken && online) void listDriveBackups(rootId).then(setBackups).catch(() => undefined);
  }, [rootId, hasToken, online, backup.lastAt]);

  const backupNow = async () => {
    setBusy('drive');
    const f = await drive(() => saveBackupToDrive(rootId!));
    if (f) {
      toast('Backed up to Drive');
      await refreshBackupState();
      void loadBackups();
    }
    setBusy(null);
  };

  const restore = async (data: BackupFile, source: string) => {
    const when = data.exportedAt ? ` from ${new Date(data.exportedAt).toLocaleString()}` : '';
    const local = await localContents();
    const safetyCopy = !!rootId && hasToken && online && local.total > 0;
    if (!(await confirm({
      title: 'Restore this backup?',
      body: (
        <>
          This backup{when} has {describeContents(data.products.length, data.items)}. It replaces what is on this device
          {data.hasItems ? '' : ', except your medicines and groceries, which it predates and leaves as they are'}.{' '}
          {safetyCopy
            ? `What you have now (${local.text}) is backed up to Drive first, so you can switch back.`
            : local.total > 0
              ? `What you have now (${local.text}) is not backed up first. Connect Google Drive or download a backup file if you might need it.`
              : ''}
        </>
      ),
      confirm: 'Restore',
      danger: !safetyCopy && local.total > 0,
    }))) return;
    if (safetyCopy && !(await drive(() => saveBackupToDrive(rootId!)))) return;
    await restoreBackup(data);
    markDecided();
    await refreshBackupState();
    toast(`Restored ${describeContents(data.products.length, data.items)} from ${source}`);
    void syncPendingUploads();
    void loadBackups();
  };

  const restoreFile = async (file?: File) => {
    if (!file) return;
    try {
      await restore(await parseBackup(file), 'file');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const restoreDrive = async (f: DriveBackup) => {
    setBusy(f.id);
    const data = await drive(() => fetchDriveBackup(f.id));
    setBusy(null);
    if (data) await restore(data, 'Drive');
  };

  let autoStatus = 'Off. Back up by hand below.';
  if (auto) {
    if (!rootId) autoStatus = 'Waiting for Google Drive. Connect it above to start.';
    else if (!hasToken) autoStatus = backup.unsaved ? 'Paused: recent changes are not backed up yet. Reconnect Google Drive.' : 'Paused until you reconnect Google Drive.';
    else if (backup.running) autoStatus = 'Backing up now…';
    else if (backup.lastAt) autoStatus = `On. Last automatic backup ${ago(new Date(backup.lastAt).toISOString()).toLowerCase()}${backup.unsaved ? '; new changes are saved within a minute' : ''}.`;
    else autoStatus = 'On. Your data is backed up as soon as you add a purchase.';
  }

  return (
    <Section id="backup" title="Backup and restore" description="A compressed copy of all purchases, categories, reminders and settings, kept in your Google Drive. Use it to move to a new device or recover from a cleared browser.">
      <Panel className="divide-y divide-line">
        <SettingRow
          title="Automatic backups"
          body={<span className={cn(auto && rootId && !hasToken && backup.unsaved && 'text-expiring')}>{autoStatus}</span>}
          control={<Toggle label="Automatic backups" checked={auto} onChange={(v) => updateSettings({ autoBackup: v })} />}
        />
        <SettingRow
          title="Back up now"
          body={rootId ? `Manual backups are kept until you delete them. Last backup ${ago(settings.lastBackupAt).toLowerCase()}.` : 'Connect Google Drive above to keep backups there.'}
          control={<Button size="sm" icon={<CloudUpload className="size-4" />} onClick={backupNow} loading={busy === 'drive'} disabled={!rootId || !online}>Back up now</Button>}
        />
        <SettingRow
          title="Backup file"
          body="Save a copy to this device, or restore from a file. Older JSON exports work too."
          control={
            <>
              <Button size="sm" variant="secondary" icon={<Download className="size-4" />} onClick={async () => downloadBlob(await backupBlob(), backupFileName())}>Download</Button>
              <Button size="sm" variant="secondary" icon={<Upload className="size-4" />} onClick={() => fileInput.current?.click()}>Restore from file</Button>
              <input ref={fileInput} type="file" accept=".gz,.json,application/json,application/gzip" hidden onChange={(e) => (void restoreFile(e.target.files?.[0]), (e.target.value = ''))} />
            </>
          }
        />
        {rootId && (
          <details className="group/r px-5 py-4">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
              <div>
                <div className="text-[15px] font-medium">Restore from Drive</div>
                <div className="mt-0.5 text-sm text-muted">{backups ? `${backups.length} backup${backups.length === 1 ? '' : 's'} in Drive` : 'Backups kept in your Drive'}</div>
              </div>
              <ChevronDown className="size-5 shrink-0 text-muted transition-transform group-open/r:rotate-180" />
            </summary>
            <div className="mt-3 mb-1 flex items-center justify-between gap-3">
            <p className="text-sm text-muted">Automatic backups keep the latest 10, one a day for a month and one a month for two years.</p>
              <IconButton label="Refresh backups" onClick={loadBackups} disabled={!online}><RefreshCw className="size-4" /></IconButton>
            </div>
            {backups === null ? (
              <p className="text-sm text-muted">{hasToken ? 'Loading backups…' : 'Reconnect Google Drive to see your backups.'}</p>
            ) : backups.length === 0 ? (
              <p className="text-sm text-muted">No backups in Drive yet.</p>
            ) : (
              <ul className="-mx-2">
                {backups.slice(0, 12).map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 hover:bg-surface-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm">
                        <span className={cn('rounded-md px-1.5 py-px text-[11px] font-medium', b.kind === 'auto' ? 'bg-covered-soft text-covered' : 'bg-extended-soft text-extended')}>
                          {b.kind === 'auto' ? 'Automatic' : 'Manual'}
                        </span>
                        <span className="tabular">{b.createdTime ? new Date(b.createdTime).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : b.name}</span>
                      </div>
                      <div className="mt-0.5 text-xs text-muted">
                        {Number.isFinite(b.purchases) ? `${b.purchases} purchase${b.purchases === 1 ? '' : 's'}` : b.name}
                        {b.createdTime ? `, ${ago(b.createdTime).toLowerCase()}` : ''}
                      </div>
                    </div>
                    <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} loading={busy === b.id} onClick={() => restoreDrive(b)}>Restore</Button>
                  </li>
                ))}
              </ul>
            )}
          </details>
        )}
      </Panel>
    </Section>
  );
}

/* ---------------- Bill scanning ---------------- */

function ScanningSection() {
  const saved = useGeminiKey();
  const [editing, setEditing] = useState(false);
  const [input, setInput] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const showForm = !saved || editing;

  const store = (key: string) => {
    saveGeminiKey(key);
    setInput('');
    setEditing(false);
    toast('Bill scanning is on');
  };

  const check = async (e: FormEvent) => {
    e.preventDefault();
    const key = input.trim();
    const problem = keyProblem(key);
    if (problem) return setError(problem);
    setBusy(true);
    setError(undefined);
    try {
      await verifyKey(key);
      store(key);
    } catch (err) {
      if (err instanceof GeminiError && (err.kind === 'network' || err.kind === 'quota')) {
        if (await confirm({ title: `${err.title}: key not checked`, body: `${err.message} Save the key anyway?`, confirm: 'Save key' })) store(key);
      } else setError(err instanceof GeminiError ? `${err.title}. ${err.message}` : String(err));
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    try {
      await verifyKey(saved!);
      toast('Google accepted your Gemini API key');
    } catch (err) {
      toast(err instanceof GeminiError ? `${err.title}. ${err.message}` : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!(await confirm({ title: 'Remove your Gemini API key?', body: 'Bill scanning stops until you add a key again.', confirm: 'Remove key', danger: true }))) return;
    saveGeminiKey(null);
  };

  return (
    <Section id="scanning" title="Bill scanning" description="Reads the product, price, date and warranty from a bill photo or PDF, using Google Gemini with your own free API key.">
      <Panel className="divide-y divide-line">
        {!showForm ? (
          <SettingRow
            title={<span className="flex items-center gap-2"><Check className="size-4 text-covered" /> Gemini API key saved</span>}
            body={<span className="font-mono text-xs">{maskKey(saved!)}</span>}
            control={
              <>
                <Button variant="secondary" size="sm" loading={busy} onClick={test}>Test key</Button>
                <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>Replace</Button>
                <Button variant="ghost" size="sm" icon={<Trash2 className="size-4" />} onClick={remove}>Remove</Button>
              </>
            }
          />
        ) : (
          <form className="flex flex-col gap-4 px-5 py-4" onSubmit={check}>
            <div>
              <div className="text-[15px] font-medium">1. Get a free key</div>
              <p className="mt-0.5 mb-2 text-sm text-muted">Sign in to Google AI Studio, select “Create API key”, then copy it.</p>
              <a href={KEY_URL} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong px-3.5 text-[13.5px] font-medium hover:border-ink/40">
                Open Google AI Studio <ExternalLink className="size-3.5" />
              </a>
            </div>
            <Field label="2. Paste it here" hint={error && <span className="text-expired">{error}</span>}>
              {(id) => (
                <Input
                  id={id}
                  value={input}
                  onChange={(e) => (setInput(e.target.value), setError(undefined))}
                  placeholder="AQ.…"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="font-mono text-sm"
                  aria-invalid={!!error}
                />
              )}
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" loading={busy} disabled={!input.trim()} icon={<KeyRound className="size-4" />}>Check and save</Button>
              {saved && <Button type="button" variant="ghost" onClick={() => (setEditing(false), setInput(''), setError(undefined))}>Cancel</Button>}
            </div>
          </form>
        )}
        <p className="px-5 py-4 text-sm text-muted">
          The key stays in this browser only. It isn’t sent to LifeShelf or included in backups, and it’s removed when you sign out and remove your data.
          Bills go straight from your device to Google. On Gemini’s free tier, Google may use them to improve its products.
        </p>
      </Panel>
    </Section>
  );
}

/* ---------------- Notifications ---------------- */

const DAY_OPTIONS = [1, 3, 7, 15, 30, 60, 90];

function NotificationsSection({ settings }: { settings: AppSettings }) {
  const perm = usePermission();
  const [custom, setCustom] = useState('');
  const days = settings.defaultReminderDays ?? [];
  const setDays = (next: (cur: number[]) => number[]) =>
    db.transaction('rw', db.settings, async () => {
      const cur = (await db.settings.get(1))?.defaultReminderDays ?? [];
      await updateSettings({ defaultReminderDays: [...new Set(next(cur))].sort((a, b) => b - a) });
    });

  const toggleBrowser = async (on: boolean) => {
    if (on && perm !== 'granted') {
      const p = await askPermission();
      if (p !== 'granted') return toast('Notifications are blocked. Allow them for this site in your browser settings.', 'error');
    }
    await updateSettings({ browserNotificationsEnabled: on });
    if (on) void sendTestNotification();
  };

  return (
    <Section id="notifications" title="Notifications" description="How and when you are alerted. Each purchase can also have its own warranty reminders.">
      <Panel className="divide-y divide-line">
        <SettingRow
          title="Browser notifications"
          body={perm === 'denied' ? 'Blocked by your browser. Allow notifications for this site in the address bar.' : perm === 'unsupported' ? 'Not supported in this browser.' : 'Show reminders as notifications on this device.'}
          control={<Toggle label="Browser notifications" checked={!!settings.browserNotificationsEnabled && perm === 'granted'} onChange={toggleBrowser} disabled={perm === 'unsupported'} />}
        />
        <SettingRow
          title="Expiry alerts for medicines, groceries and personal care"
          body="A notification when something enters its warning window, and again when it expires."
          control={<Toggle label="Expiry alerts" checked={settings.expiryAlerts !== false} onChange={(v) => updateSettings({ expiryAlerts: v })} />}
        />
        <div className="grid gap-4 px-5 py-4 sm:grid-cols-3">
          {SECTION_LIST.map((c) => (
            <Field key={c.section} label={`Warn about ${c.title.toLowerCase()}`} hint={`${c.title} turn amber this long before expiry.`}>
              {(id) => (
                <Select id={id} value={soonDaysFor(settings, c.section)} onChange={(e) => updateSettings({ [c.soonKey]: Number(e.target.value) })}>
                  {c.soonChoices.map((d) => <option key={d} value={d}>{d} day{d > 1 ? 's' : ''} before</option>)}
                </Select>
              )}
            </Field>
          ))}
        </div>
        <div className="px-5 py-4">
          <div className="text-[15px] font-medium">Default warranty reminders for new purchases</div>
          <p className="mt-0.5 mb-3 text-sm text-muted">Days before the warranty ends.</p>
          <div className="flex flex-wrap items-center gap-2">
            {[...new Set([...DAY_OPTIONS, ...days])].sort((a, b) => a - b).map((d) => {
              const on = days.includes(d);
              return (
                <button
                  key={d}
                  aria-pressed={on}
                  onClick={() => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]))}
                  className={cn('h-9 rounded-full border px-3.5 text-[13.5px] font-medium tabular transition-colors', on ? 'border-ink bg-ink text-paper' : 'border-line-strong text-ink-2 hover:border-ink/40')}
                >
                  {d} day{d > 1 ? 's' : ''}
                </button>
              );
            })}
            <form
              className="flex items-center gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                const n = parseInt(custom);
                if (n >= 0 && n <= 3650) setDays((cur) => [...cur, n]);
                setCustom('');
              }}
            >
              <Input value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, ''))} placeholder="Other" aria-label="Custom days before" className="h-9 w-20 text-sm" />
              <IconButton label="Add custom day" type="submit"><Plus className="size-4" /></IconButton>
            </form>
          </div>
        </div>
        <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
          <Field label="Reminder time" hint="When default reminders go out.">
            {(id) => <Input id={id} type="time" value={settings.defaultReminderTime ?? '09:00'} onChange={(e) => updateSettings({ defaultReminderTime: e.target.value })} />}
          </Field>
          <Field label="Ending soon means" hint="Purchases inside this window are flagged on Home.">
            {(id) => (
              <Select id={id} value={settings.expiringSoonDays ?? 30} onChange={(e) => updateSettings({ expiringSoonDays: Number(e.target.value) })}>
                {[7, 14, 30, 45, 60, 90].map((d) => <option key={d} value={d}>{d} days or less left</option>)}
              </Select>
            )}
          </Field>
        </div>
      </Panel>
    </Section>
  );
}

/* ---------------- Categories ---------------- */

function CategoriesSection() {
  const categories = useCategories();
  const products = useProducts() ?? [];
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const counts = new Map<string, number>();
  products.forEach((p) => counts.set(p.category, (counts.get(p.category) ?? 0) + 1));
  const exists = (n: string, except?: number) => categories.some((c) => c.id !== except && c.name.toLowerCase() === n.toLowerCase());

  const add = async () => {
    const n = name.trim();
    if (!n) return;
    if (exists(n)) return toast(`"${n}" already exists`, 'error');
    await db.categories.add({ name: n, isDefault: false });
    setName('');
  };

  const rename = async (id: number, from: string) => {
    const to = draft.trim();
    setEditing(null);
    if (!to || to === from) return;
    if (exists(to, id)) return toast(`"${to}" already exists`, 'error');
    await db.transaction('rw', db.categories, db.products, async () => {
      await db.categories.update(id, { name: to });
      await db.products.where('category').equals(from).modify({ category: to });
    });
    toast(`Renamed to ${to}`);
  };

  const remove = async (id: number, n: string) => {
    const used = counts.get(n) ?? 0;
    if (!(await confirm({
      title: `Delete ${n}?`,
      body: used ? `${used} purchase${used > 1 ? 's' : ''} in this category will become uncategorized.` : undefined,
      confirm: 'Delete category',
      danger: true,
    }))) return;
    await db.transaction('rw', db.categories, db.products, async () => {
      await db.categories.delete(id);
      await db.products.where('category').equals(n).modify({ category: '' });
    });
  };

  return (
    <Section id="categories" title="Warranty categories" description="Group purchases your way. Renaming a category updates every purchase in it.">
      <Panel>
        <ul className="divide-y divide-line">
          {categories.map((c) => (
            <li key={c.id} className="flex items-center gap-3 px-5 py-2.5">
              {editing === c.id ? (
                <Input
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => rename(c.id!, c.name)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                    if (e.key === 'Escape') setEditing(null);
                  }}
                  className="h-9"
                  aria-label={`Rename ${c.name}`}
                />
              ) : (
                <span className="flex-1 text-[15px]">{c.name}</span>
              )}
              <span className="text-sm text-muted tabular">{counts.get(c.name) ?? 0}</span>
              <IconButton label={`Rename ${c.name}`} onClick={() => (setEditing(c.id!), setDraft(c.name))}><Pencil className="size-4" /></IconButton>
              <IconButton label={`Delete ${c.name}`} onClick={() => remove(c.id!, c.name)}><Trash2 className="size-4" /></IconButton>
            </li>
          ))}
        </ul>
        <form className="flex gap-2 border-t border-line p-4" onSubmit={(e) => (e.preventDefault(), void add())}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="New category" aria-label="New category name" />
          <Button type="submit" variant="secondary" className="h-11" icon={<Plus className="size-4" />} disabled={!name.trim()}>Add</Button>
        </form>
      </Panel>
    </Section>
  );
}

/* ---------------- Preferences ---------------- */

function PreferencesSection({ settings }: { settings: AppSettings }) {
  return (
    <Section id="preferences" title="Preferences">
      <Panel className="divide-y divide-line">
        <InstallSettingsRow />
        <SettingRow
          title="Appearance"
          body="Auto follows your device's light or dark setting."
          control={
            <div role="radiogroup" aria-label="Appearance" className="flex rounded-xl bg-surface-2 p-1">
              {(['system', 'light', 'dark'] as const).map((t) => (
                <button
                  key={t}
                  role="radio"
                  aria-checked={(settings.theme ?? 'system') === t}
                  onClick={() => updateSettings({ theme: t })}
                  className={cn('h-8 rounded-lg px-3.5 text-sm font-medium capitalize transition-colors', (settings.theme ?? 'system') === t ? 'bg-surface text-ink shadow-soft' : 'text-muted hover:text-ink')}
                >
                  {t === 'system' ? 'Auto' : t}
                </button>
              ))}
            </div>
          }
        />
      </Panel>
    </Section>
  );
}
