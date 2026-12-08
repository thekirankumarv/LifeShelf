'use client';

import Link from 'next/link';
import { CloudOff, History, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { googleSignIn, hasDriveAccess, useAuth } from '@/lib/google/auth';
import { markDecided, refreshBackupState, runAutoBackup, useBackupState } from '@/lib/backup/autobackup';
import { describeContents, fetchDriveBackup, listDriveBackups, localContents, restoreBackup, saveBackupToDrive } from '@/lib/backup/backup';
import { updateSettings } from '@/lib/db';
import { syncPendingUploads } from '@/lib/documents';
import { useSettings } from '@/lib/hooks';
import { ensureLayout, findExistingRoot } from '@/lib/google/vault';
import { confirm, toast } from '@/components/ui/overlay';
import { Button } from '@/components/ui/primitives';

/**
 * Shown until a device chooses: on an empty device, or when Drive already holds backups from another device.
 * Automatic backups wait for this choice, so a new device never buries an older, complete backup.
 */
export function RestoreOffer({ hasPurchases }: { hasPurchases: boolean }) {
  const { decided, driveHasBackups } = useBackupState();
  const [busy, setBusy] = useState(false);
  const { googleDriveFolderId } = useSettings();
  if (decided || (hasPurchases && !driveHasBackups)) return null;

  const restore = async () => {
    setBusy(true);
    try {
      if (!hasDriveAccess()) await googleSignIn();
      const root = googleDriveFolderId ? { id: googleDriveFolderId, name: undefined } : await findExistingRoot();
      if (!root) {
        toast('No LifeShelf backups were found in this Google account.', 'error');
        return;
      }
      await ensureLayout(root.id);
      if (!googleDriveFolderId) await updateSettings({ googleDriveFolderId: root.id, googleDriveFolderName: root.name ?? 'LifeShelf' });
      const backups = await listDriveBackups(root.id);
      const latest = backups.find((b) => b.kind === 'auto' && b.purchases > 0) ?? backups.find((b) => b.purchases !== 0);
      if (!latest) {
        toast('Google Drive is connected, but it has no backups yet.');
        markDecided();
        return;
      }
      const data = await fetchDriveBackup(latest.id);
      const when = new Date(latest.createdTime).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
      const local = await localContents();
      if (!(await confirm({
        title: 'Restore your shelf?',
        body: `Found a backup from ${when} with ${describeContents(data.products.length, data.items)}.${local.total ? ` It replaces what is on this device (${local.text}), which is saved to Drive first as a manual backup.` : ''}`,
        confirm: 'Restore',
      }))) return;
      if (local.total) await saveBackupToDrive(root.id, 'manual');
      await restoreBackup(data);
      markDecided();
      await refreshBackupState();
      void syncPendingUploads();
      toast(`Restored ${describeContents(data.products.length, data.items)}`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };


  return (
    <div className="mb-6 flex flex-wrap items-center gap-4 rounded-3xl border border-line bg-surface p-5 shadow-soft sm:flex-nowrap">
      <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-covered-soft text-covered">
        <History className="size-6" />
      </div>
      <div className="min-w-0 flex-1 basis-56">
        <div className="font-display text-[17px] font-semibold">{hasPurchases ? 'Your Drive has LifeShelf backups' : 'Used LifeShelf before?'}</div>
        <p className="text-sm text-muted">
          {hasPurchases
            ? 'They come from another device. Restore them here, or keep this device’s purchases. Automatic backups start once you choose.'
            : 'Bring back your purchases, reminders and documents from the backups in your Google Drive.'}
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button variant="ghost" onClick={markDecided}>{hasPurchases ? 'Keep this device’s' : 'Start fresh'}</Button>
        <Button onClick={restore} loading={busy}>Restore from Drive</Button>
      </div>
    </div>
  );
}

/** Shown when purchases exist but aren't safely backed up. */
export function BackupWarning() {
  const { googleDriveFolderId, autoBackup } = useSettings();
  const { unsaved, connected } = useBackupState();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);

  if (!googleDriveFolderId) {
    return (
      <Banner
        icon={<ShieldCheck className="size-5" />}
        title="Keep everything safe"
        body="Right now your records live only in this browser. Connect Google Drive and they are backed up automatically."
        action={<Link href="/settings#drive"><Button size="sm">Connect Google Drive</Button></Link>}
      />
    );
  }
  if (autoBackup !== false && unsaved && !connected) {
    const reconnect = async () => {
      setBusy(true);
      try {
        await googleSignIn();
        if ((await runAutoBackup({ force: true })) === 'saved') toast('Backed up to Drive');
      } catch (e) {
        toast((e as Error).message, 'error');
      }
      setBusy(false);
    };
    return (
      <Banner
        tone="warn"
        icon={<CloudOff className="size-5" />}
        title="Recent changes aren’t backed up"
        body={`Google Drive disconnected${user ? ` for ${user.email}` : ''}. Reconnect so your latest changes are saved.`}
        action={<Button size="sm" onClick={reconnect} loading={busy}>Reconnect</Button>}
      />
    );
  }
  return null;
}

function Banner({ icon, title, body, action, tone }: { icon: React.ReactNode; title: string; body: string; action: React.ReactNode; tone?: 'warn' }) {
  return (
    <div className={`mb-6 flex flex-wrap items-center gap-4 rounded-2xl px-5 py-4 sm:flex-nowrap ${tone === 'warn' ? 'bg-expiring-soft' : 'border border-line bg-surface shadow-soft'}`}>
      <div className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${tone === 'warn' ? 'bg-surface text-expiring' : 'bg-covered-soft text-covered'}`}>{icon}</div>
      <div className="min-w-0 flex-1 basis-56">
        <div className="font-medium">{title}</div>
        <p className="text-sm text-ink-2">{body}</p>
      </div>
      <div className="shrink-0">{action}</div>
    </div>
  );
}
