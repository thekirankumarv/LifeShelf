export interface BackupMeta {
  id: string;
  createdTime: string;
  kind: 'auto' | 'manual';
  purchases: number;
}

interface AutoBackupInput {
  enabled: boolean;
  online: boolean;
  driveReady: boolean;
  accountMismatch: boolean;
  /** On a device that hasn't chosen between restoring and starting fresh, nothing is uploaded yet. */
  decided: boolean;
  purchases: number;
  hash: string;
  lastHash: string | null;
  lastAutoAt: number | null;
  now: number;
}

export const MIN_AUTO_INTERVAL_MS = 60_000;

/**
 * Backs up only real, changed data. An empty device (new phone, cleared browser) never uploads, so it can't
 * become the "latest" backup and push older, complete backups out of the history.
 */
export function shouldAutoBackup(i: AutoBackupInput): boolean {
  if (!i.enabled || !i.online || !i.driveReady || i.accountMismatch || !i.decided) return false;
  if (i.purchases === 0) return false;
  if (i.hash === i.lastHash) return false;
  return i.lastAutoAt === null || i.now - i.lastAutoAt >= MIN_AUTO_INTERVAL_MS;
}

const day = (iso: string) => iso.slice(0, 10);
const month = (iso: string) => iso.slice(0, 7);

/**
 * Automatic backups to move to the Drive trash. Keeps the newest 10, one per day for 30 days, one per month for
 * two years, and the largest backup ever made. Manual backups are never pruned.
 */
export function selectBackupsToPrune(files: BackupMeta[], now: number, keepNewest = 10): string[] {
  const autos = files.filter((f) => f.kind === 'auto').sort((a, b) => b.createdTime.localeCompare(a.createdTime));
  const keep = new Set(autos.slice(0, keepNewest).map((f) => f.id));
  const dayCutoff = new Date(now - 30 * 864e5).toISOString();
  const monthCutoff = new Date(now - 730 * 864e5).toISOString();
  const seenDays = new Set<string>();
  const seenMonths = new Set<string>();
  for (const f of autos) {
    if (f.createdTime >= dayCutoff && !seenDays.has(day(f.createdTime))) {
      seenDays.add(day(f.createdTime));
      keep.add(f.id);
    }
    if (f.createdTime >= monthCutoff && !seenMonths.has(month(f.createdTime))) {
      seenMonths.add(month(f.createdTime));
      keep.add(f.id);
    }
  }
  const largest = autos.reduce<BackupMeta | null>((best, f) => (!best || f.purchases > best.purchases ? f : best), null);
  if (largest) keep.add(largest.id);
  return autos.filter((f) => !keep.has(f.id)).map((f) => f.id);
}
