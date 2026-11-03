import assert from 'node:assert/strict';
import { MIN_AUTO_INTERVAL_MS, selectBackupsToPrune, shouldAutoBackup, type BackupMeta } from '../src/lib/backup/backup-rules';

const base = { enabled: true, online: true, driveReady: true, accountMismatch: false, decided: true, purchases: 5, hash: 'b', lastHash: 'a', lastAutoAt: null, now: 1e12 };
assert.equal(shouldAutoBackup(base), true);
assert.equal(shouldAutoBackup({ ...base, purchases: 0 }), false, 'empty device never backs up');
assert.equal(shouldAutoBackup({ ...base, hash: 'a' }), false, 'unchanged data');
assert.equal(shouldAutoBackup({ ...base, accountMismatch: true }), false, 'wrong account');
assert.equal(shouldAutoBackup({ ...base, decided: false }), false, 'new device waits for restore-or-start-fresh');
assert.equal(shouldAutoBackup({ ...base, driveReady: false }), false);
assert.equal(shouldAutoBackup({ ...base, enabled: false }), false);
assert.equal(shouldAutoBackup({ ...base, lastAutoAt: base.now - MIN_AUTO_INTERVAL_MS + 1 }), false, 'throttled');
assert.equal(shouldAutoBackup({ ...base, lastAutoAt: base.now - MIN_AUTO_INTERVAL_MS }), true);

const now = Date.parse('2026-11-03T12:00:00Z');
const at = (daysAgo: number, h = 12) => new Date(now - daysAgo * 864e5 + (h - 12) * 36e5).toISOString();
const auto = (id: string, t: string, purchases = 5): BackupMeta => ({ id, createdTime: t, kind: 'auto', purchases });

assert.deepEqual(selectBackupsToPrune([], now), [], 'nothing listed, nothing pruned');

// 40 backups on one day: only the newest 10 (and that day's newest) stay.
const sameDay = Array.from({ length: 40 }, (_, i) => auto(`s${i}`, `2026-11-03T10:${String(i).padStart(2, '0')}:00.000Z`));
const pruned = selectBackupsToPrune(sameDay, now);
assert.equal(pruned.length, 30);
assert.ok(!pruned.includes('s39') && pruned.includes('s0'));

// Manual backups are never pruned.
const mixed = [...sameDay, { id: 'm1', createdTime: at(400), kind: 'manual' as const, purchases: 1 }];
assert.ok(!selectBackupsToPrune(mixed, now).includes('m1'));

// The largest backup survives even when old and outside every window.
const history = [...sameDay, auto('big', at(1000), 80)];
assert.ok(!selectBackupsToPrune(history, now).includes('big'));

// One per day for the last 30 days, one per month for two years.
const daily = Array.from({ length: 60 }, (_, d) => [auto(`d${d}a`, at(d, 9)), auto(`d${d}b`, at(d, 18))]).flat();
const prunedDaily = new Set(selectBackupsToPrune(daily, now));
for (let d = 0; d < 30; d++) assert.ok(!prunedDaily.has(`d${d}b`), `keeps newest of day ${d}`);
assert.ok(prunedDaily.has('d45a'), 'older same-month duplicates go');

console.log('backup rule checks passed');
