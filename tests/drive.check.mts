import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';

/* An in-memory Drive with a visible space and a hidden app folder, following the rules in Google's guide. */
type File = { id: string; name: string; hidden: boolean; data: Buffer; modifiedTime: string; createdTime: string; trashed?: boolean; parents?: string[]; mimeType?: string; appProperties?: Record<string, string> };
let files: File[] = [];
let calls: string[] = [];
let cutShort = 0;
let failUploads = 0;
let n = 0;
let clock = Date.parse('2026-12-01T00:00:00Z');
const tick = () => new Date((clock += 60_000)).toISOString();
const id = () => `drivefile${String(++n).padStart(4, '0')}`;
const visible = (name: string, data: string, more: Partial<File> = {}) => {
  const at = tick();
  const f: File = { id: id(), name, hidden: false, data: Buffer.from(data), createdTime: at, modifiedTime: at, ...more };
  files.push(f);
  return f;
};
const reply = (body: unknown, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status });
const view = (f: File) => ({ id: f.id, name: f.name, trashed: !!f.trashed, size: String(f.data.length), createdTime: f.createdTime, modifiedTime: f.modifiedTime, appProperties: f.appProperties });
let earlier = true;

globalThis.fetch = (async (input: string | URL, init: RequestInit = {}) => {
  const url = new URL(String(input));
  const method = init.method ?? 'GET';
  const fileId = /\/files\/([^/]+)$/.exec(url.pathname)?.[1];
  calls.push(`${method} ${fileId ?? 'files'}`);
  const upload = url.pathname.startsWith('/upload/');
  if (upload && failUploads && failUploads--) return reply({ error: { message: 'backend error' } }, 503);
  const body = async (b: Blob) => {
    const data = Buffer.from(await b.arrayBuffer());
    return cutShort && cutShort-- ? data.subarray(0, 2) : data;
  };
  if (!fileId && method === 'GET') {
    const q = url.searchParams.get('q') ?? '';
    if (url.searchParams.get('spaces') === 'appDataFolder') {
      const name = /^name = '(.+)'$/.exec(q)?.[1];
      return reply({ files: files.filter((f) => f.hidden && (!name || f.name === name)).reverse().map(view) });
    }
    if (!earlier) return reply({ error: { message: 'insufficient scopes' } }, 403);
    const parent = /'([^']+)' in parents/.exec(q)?.[1];
    const tag = /value='(\w+)'/.exec(q)?.[1];
    const folders = q.includes("mimeType = '");
    return reply({
      files: files.filter((f) => !f.hidden && !f.trashed && (!parent || f.parents?.includes(parent)) && folders === (f.mimeType === 'folder') && (!tag || f.appProperties?.mywarranty === tag || (q.includes(' or name') && q.includes(`'${f.name}'`)))).reverse().map(view),
    });
  }
  if (!fileId) {
    const form = init.body as FormData;
    const meta = JSON.parse(await (form.get('metadata') as Blob).text());
    assert.deepEqual(meta.parents, ['appDataFolder'], 'new files only go to the hidden folder');
    const at = tick();
    const f: File = { id: id(), name: meta.name, hidden: true, data: await body(form.get('file') as Blob), createdTime: at, modifiedTime: at };
    files.push(f);
    return reply(view(f));
  }
  const f = files.find((x) => x.id === fileId && (x.hidden || earlier));
  if (!f) return reply({ error: { message: 'File not found' } }, 404);
  if (method === 'DELETE') {
    assert.ok(f.hidden, 'a visible file is never deleted for good');
    files = files.filter((x) => x !== f);
    return reply(null, 204);
  }
  if (method === 'PATCH' && upload) {
    assert.ok(f.hidden, 'a visible file is never overwritten');
    Object.assign(f, { data: await body(init.body as Blob), modifiedTime: tick() });
  } else if (method === 'PATCH') {
    if (f.hidden) return reply({ error: { message: 'notSupportedForAppDataFolderFiles' } }, 403);
    Object.assign(f, JSON.parse(String(init.body)));
  } else if (url.searchParams.get('alt') === 'media') return new Response(new Uint8Array(f.data));
  return reply(view(f));
}) as typeof fetch;

const store = new Map<string, string>();
const localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
Object.assign(globalThis, { localStorage });
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true, userAgent: 'test' }, configurable: true });
const signIn = (old = true) => {
  earlier = old;
  store.set('mw.token', JSON.stringify({ token: 't', exp: Date.now() + 1e7, earlier: old }));
};
console.warn = () => undefined;

const { db, initDB, updateSettings } = await import('../src/lib/db.ts');
const { attachDocuments, deleteDocument, replaceDocument, syncPendingUploads, verifyDriveFiles } = await import('../src/lib/documents.ts');
const { listDriveBackups, saveBackupToDrive, buildBackup, restoreBackup, parseBackup, backupBlob } = await import('../src/lib/backup/backup.ts');
const { coversHidden, coversEarlier, SCOPES } = await import('../src/lib/google/scopes.ts');
await initDB();

let next = 0;
const add = async (docs: { id: string; driveFileId: string; hidden?: boolean }[]) =>
  (await db.products.add({ name: `TV ${++next}`, brand: '', model: '', purchaseDate: '2026-01-01', warrantyDurationMonths: 12, expiryDate: '2027-01-01', price: 1, currency: 'INR', notes: '', category: '', reminders: [], status: 'active', documents: docs.map((d) => ({ name: 'bill.pdf', type: 'bill' as const, syncState: 'synced' as const, ...d })) })) as number;
const doc = async (p: number, i = 0) => (await db.products.get(p))!.documents[i];
const hidden = (name: string) => files.filter((f) => f.hidden && f.name === name);
const fresh = async () => {
  await Promise.all([db.products.clear(), db.items.clear(), db.pendingUploads.clear()]);
  files = [];
  calls = [];
  cutShort = failUploads = 0;
  store.clear();
  signIn();
  await updateSettings({ driveOn: true, googleDriveFolderId: undefined });
};
const check = async (name: string, fn: () => Promise<void>) => {
  await fresh();
  await fn().catch((e) => {
    console.error(`drive: ${name}`);
    throw e;
  });
};

await check('copies earlier documents and photos, and leaves the originals alone', async () => {
  const bill = visible('bill.pdf', 'the bill');
  const photo = visible('photo.jpg', 'the photo');
  const before = JSON.stringify(files);
  const p = await add([{ id: 'copy-a', driveFileId: bill.id }]);
  await db.items.add({ id: 1, section: 'medicine', name: 'Pills', expiryDate: '2027-01-01', quantity: 1, status: 'active', images: [{ id: 'copy-b', name: 'photo.jpg', driveFileId: photo.id, syncState: 'synced' }] });
  await syncPendingUploads();
  assert.equal(hidden('file_copy-a')[0].data.toString(), 'the bill');
  assert.equal(hidden('file_copy-b')[0].data.toString(), 'the photo');
  const d = await doc(p);
  assert.deepEqual([d.driveFileId, d.hidden, d.syncState], [hidden('file_copy-a')[0].id, true, 'synced']);
  assert.equal((await db.items.get(1))!.images[0].hidden, true);
  assert.equal(JSON.stringify(files.filter((f) => !f.hidden)), before);
  calls = [];
  await syncPendingUploads();
  assert.deepEqual(calls, [], 'nothing left to do');
});

await check('keeps using the original when a copy arrives cut short', async () => {
  const bill = visible('bill.pdf', 'the bill');
  const p = await add([{ id: 'short-a', driveFileId: bill.id }]);
  cutShort = 1;
  await syncPendingUploads();
  assert.equal((await doc(p)).driveFileId, bill.id);
  assert.equal((await doc(p)).hidden, undefined);
  assert.equal(hidden('file_short-a').length, 0, 'the broken copy is removed');
});

await check('carries on after being interrupted, without making a second copy', async () => {
  const [a, b] = [visible('a.pdf', 'aaa'), visible('b.pdf', 'bbb')];
  const p = await add([{ id: 'stop-a', driveFileId: a.id }, { id: 'stop-b', driveFileId: b.id }]);
  // The copy of the first finished, but the page closed before the record switched.
  const at = tick();
  files.push({ id: id(), name: 'file_stop-a', hidden: true, data: Buffer.from('aaa'), createdTime: at, modifiedTime: at });
  await syncPendingUploads();
  assert.equal(hidden('file_stop-a').length, 1);
  assert.equal(hidden('file_stop-b').length, 1);
  assert.ok((await doc(p, 0)).hidden && (await doc(p, 1)).hidden);
});

await check('leaves one failed file for later and still copies the rest', async () => {
  const [a, b] = [visible('a.pdf', 'aaa'), visible('b.pdf', 'bbb')];
  const p = await add([{ id: 'fail-a', driveFileId: a.id }, { id: 'fail-b', driveFileId: b.id }]);
  failUploads = 1;
  await syncPendingUploads();
  assert.equal((await doc(p, 0)).driveFileId, a.id);
  assert.ok((await doc(p, 1)).hidden);
});

await check('finds the copies on a second device, even after the old folder is gone', async () => {
  const at = tick();
  files.push({ id: 'hiddenfile01', name: 'file_two-a', hidden: true, data: Buffer.from('x'), createdTime: at, modifiedTime: at });
  const p = await add([{ id: 'two-a', driveFileId: 'goneforever1' }]);
  signIn(false);
  await syncPendingUploads();
  assert.deepEqual([(await doc(p)).driveFileId, (await doc(p)).hidden], ['hiddenfile01', true]);
});

await check('takes the newer original when another device replaced it after the copy', async () => {
  const at = tick();
  files.push({ id: 'hiddenfile02', name: 'file_new-a', hidden: true, data: Buffer.from('old'), createdTime: at, modifiedTime: at });
  const bill = visible('bill.pdf', 'newer');
  await add([{ id: 'new-a', driveFileId: bill.id }]);
  await syncPendingUploads();
  assert.deepEqual(hidden('file_new-a').map((f) => [f.id, f.data.toString()]), [['hiddenfile02', 'newer']]);
});

await check('changes nothing when Google does not allow reading earlier files', async () => {
  const bill = visible('bill.pdf', 'the bill');
  const p = await add([{ id: 'deny-a', driveFileId: bill.id }]);
  signIn(false);
  await syncPendingUploads();
  await verifyDriveFiles();
  assert.deepEqual([(await doc(p)).driveFileId, (await doc(p)).syncState], [bill.id, 'synced']);
  signIn();
  await syncPendingUploads();
  assert.ok((await doc(p)).hidden, 'copied once access is given');
});

await check('uploads, replaces and deletes new documents in the hidden folder', async () => {
  const p = await add([]);
  await attachDocuments(p, [new File(['one'], 'one.pdf', { type: 'application/pdf' })], 'invoice');
  await syncPendingUploads();
  const d = await doc(p);
  assert.equal(hidden(`file_${d.id}`)[0].data.toString(), 'one');
  await replaceDocument(p, d, new File(['second'], 'two.pdf', { type: 'application/pdf' }));
  await syncPendingUploads();
  assert.deepEqual(hidden(`file_${d.id}`).map((f) => f.data.toString()), ['second']);
  assert.equal(await db.pendingUploads.count(), 0);
  await deleteDocument(p, await doc(p), true);
  assert.equal(files.length, 0);
});

await check('replaces an earlier document without touching the original', async () => {
  const bill = visible('bill.pdf', 'the bill');
  const p = await add([{ id: 'swap-a', driveFileId: bill.id }]);
  await replaceDocument(p, await doc(p), new File(['better'], 'b.pdf', { type: 'application/pdf' }));
  await syncPendingUploads();
  assert.equal(hidden('file_swap-a')[0].data.toString(), 'better');
  assert.equal(bill.data.toString(), 'the bill');
  assert.ok((await doc(p)).hidden);
});

await check('flags a hidden file that is gone, and keeps the name shown in the app', async () => {
  const p = await add([{ id: 'gone-a', driveFileId: 'hiddengone01', hidden: true }]);
  assert.deepEqual(await verifyDriveFiles(), { checked: 1, missing: 1 });
  assert.deepEqual([(await doc(p)).syncState, (await doc(p)).name], ['missing', 'bill.pdf']);
});

await check('offers hidden and earlier backups together, newest first', async () => {
  const root = visible('LifeShelf', '', { mimeType: 'folder', appProperties: { mywarranty: 'root' }, parents: ['root'] });
  const folder = visible('Backups', '', { mimeType: 'folder', parents: [root.id] });
  const old = visible('old.json.gz', 'x', { parents: [folder.id], appProperties: { mywarranty: 'backup', kind: 'auto', purchases: '7' } });
  await add([]);
  await saveBackupToDrive('auto');
  assert.deepEqual((await listDriveBackups()).map((b) => [b.kind, b.purchases, b.earlier]), [['auto', 1, false], ['auto', 7, true]]);
  signIn(false);
  assert.equal((await listDriveBackups()).length, 1);
  assert.ok(files.includes(old));
});

await check('finds the copies after restoring a backup made before them', async () => {
  const bill = visible('bill.pdf', 'the bill');
  await add([{ id: 'back-a', driveFileId: bill.id }]);
  const backup = await parseBackup(await backupBlob(await buildBackup()));
  await syncPendingUploads();
  await restoreBackup(backup);
  const [p] = await db.products.toArray();
  assert.equal(p.documents[0].hidden, undefined);
  await syncPendingUploads();
  assert.ok((await doc(p.id!)).hidden);
  assert.equal(hidden('file_back-a').length, 1);
});

assert.ok(coversHidden(SCOPES) && coversEarlier(SCOPES));
assert.ok(!coversHidden('openid email profile https://www.googleapis.com/auth/drive.file') && !coversHidden(undefined));
console.log('drive ok');
process.exit(0);
