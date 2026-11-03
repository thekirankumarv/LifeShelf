import assert from 'node:assert/strict';
import { describeContents, parseBackup } from '../src/lib/backup/backup.ts';

const tv = { name: 'TV', purchaseDate: '2025-01-10', expiryDate: '2027-01-10', warrantyDurationMonths: 24, price: 900, currency: 'USD' };
const v2 = { app: 'LifeShelf', version: 2, exportedAt: '2026-11-03T00:00:00Z', products: [tv], categories: [{ name: 'Electronics', isDefault: true }] };
const gz = await new Response(new Blob([JSON.stringify(v2)]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
const a = await parseBackup(gz);
assert.equal(a.products.length, 1);
assert.equal(a.categories[0].name, 'Electronics');

// v1 export from the original app: plain JSON, no version.
const b = await parseBackup(new Blob([JSON.stringify({ products: [tv, { ...tv, name: 'Bike' }], categories: [] })]));
assert.equal(b.products.length, 2);

await assert.rejects(parseBackup(new Blob(['not json'])), /not valid JSON/);
await assert.rejects(parseBackup(new Blob(['{"foo":1}'])), /no records/);

// Crafted backups: script links, bad ids and ownership fields are dropped.
const evil = await parseBackup(new Blob([JSON.stringify({
  products: [
    { ...tv, driveFolderId: '../../etc', documents: [{ name: 'x.pdf', driveFileId: '1AbC_def-123456', webViewLink: 'javascript:alert(1)' }, { name: 'y.pdf', driveFileId: 'abc123def456', webViewLink: 'https://drive.google.com/file/d/abc/view' }] },
    { name: '<img src=x onerror=alert(1)>' },
  ],
  settings: { ownerUid: 'attacker', ownerEmail: 'a@b.c', theme: 'neon', currency: 'usd', googleDriveFolderId: 'javascript:1' },
})]));
assert.equal(evil.products.length, 1, 'records without a purchase date are dropped');
assert.equal(evil.products[0].driveFolderId, undefined);
assert.equal(evil.products[0].documents[0].webViewLink, undefined, 'javascript: link removed');
assert.equal(evil.products[0].documents[1].webViewLink, 'https://drive.google.com/file/d/abc/view');
assert.ok(!('ownerUid' in evil.settings!) && !('ownerEmail' in evil.settings!), 'ownership never restored');
assert.equal(evil.settings!.theme, 'system');
assert.equal(evil.settings!.googleDriveFolderId, undefined);

// Medicines and groceries travel in backups; old backups without them still load.
const withItems = await parseBackup(new Blob([JSON.stringify({
  products: [],
  items: [
    { section: 'medicine', name: 'Paracetamol 500', expiryDate: '2027-03-01', quantity: 10, unit: 'tablets', images: [{ name: 'p.jpg', thumb: 'data:image/svg+xml,<svg onload=alert(1)>' }] },
    { section: 'grocery', name: 'Milk', expiryDate: '2026-11-05', quantity: 2, status: 'disposed' },
    { section: 'pharmacy', name: 'No expiry' },
  ],
})]));
assert.equal(withItems.items.length, 2);
assert.equal(withItems.items[0].images[0].thumb, undefined, 'only app-made JPEG thumbnails are kept');
assert.equal(withItems.items[1].status, 'disposed');
assert.deepEqual(b.items, [], 'older backups have no items');
assert.equal(b.hasItems, false, 'restoring an older backup keeps current medicines and groceries');
assert.equal(withItems.hasItems, true);

assert.equal(describeContents(8, [{ section: 'medicine' }, { section: 'grocery' }, { section: 'grocery' }]), '8 warranties, 1 medicine and 2 groceries');
assert.equal(describeContents(1, []), '1 warranty, 0 medicines and 0 groceries');

console.log('backup checks passed');
