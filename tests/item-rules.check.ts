import assert from 'node:assert/strict';
import { bestBeforeExpiry, describeExpiry, dueExpiryAlerts, itemErrors, itemStatus } from '../src/lib/item-rules';
import type { Item } from '../src/lib/db';

const now = new Date('2026-11-03T15:00:00');
const it = (expiryDate: string, extra: Partial<Item> = {}): Item => ({ section: 'medicine', name: 'x', expiryDate, quantity: 1, images: [], status: 'active', ...extra });

assert.equal(itemStatus(it('2026-11-03'), 30, now), 'expiring', 'expiry day is still usable');
assert.equal(itemStatus(it('2026-11-02'), 30, now), 'expired');
assert.equal(itemStatus(it('2026-12-31'), 30, now), 'fresh');
assert.equal(itemStatus(it('2026-11-06'), 3, now), 'expiring');
assert.equal(itemStatus(it('2026-11-07'), 3, now), 'fresh');
assert.equal(itemStatus(it('2020-01-01', { status: 'disposed' }), 30, now), 'disposed');

assert.equal(describeExpiry('2026-11-03', now), 'Expires today');
assert.equal(describeExpiry('2026-11-02', now), 'Expired yesterday');
assert.equal(describeExpiry('2026-10-24', now), 'Expired 10 days ago');

const soon = { medicine: 30, grocery: 3, care: 30 };
const alerts = dueExpiryAlerts([
  it('2026-11-01'),
  it('2026-11-01', { notifiedExpiredAt: '2026-11-02T09:00:00Z' }),
  it('2026-11-20'),
  it('2026-11-20', { notifiedSoonAt: '2026-11-01T09:00:00Z' }),
  it('2026-11-20', { section: 'grocery' }),
  it('2026-11-01', { status: 'disposed' }),
], soon, now);
assert.deepEqual(alerts.map((a) => a.kind), ['expired', 'soon'], 'each alert fires once; disposed and out-of-window items stay quiet');

// An item already alerted as "soon" still gets its "expired" alert.
assert.equal(dueExpiryAlerts([it('2026-11-01', { notifiedSoonAt: '2026-10-05T09:00:00Z' })], soon, now)[0].kind, 'expired');

assert.deepEqual(Object.keys(itemErrors({ name: '', expiryDate: '', quantity: 0 })).sort(), ['expiryDate', 'name', 'quantity']);
assert.ok(itemErrors({ name: 'a', expiryDate: '2026-01-01', quantity: 1, manufactureDate: '2026-02-01' }).manufactureDate);
assert.deepEqual(itemErrors({ name: 'a', expiryDate: '2027-01-01', quantity: 2, manufactureDate: '2026-01-01', purchaseDate: '2026-03-01' }), {});

console.log('item rule checks passed');

assert.equal(bestBeforeExpiry('2025-07-01', 36), '2028-07-31', 'runs to the end of the month');
assert.equal(bestBeforeExpiry('2025-07-31', 36), '2028-07-31');
assert.equal(bestBeforeExpiry('2025-08-31', 6), '2026-02-28', 'short month');
assert.equal(bestBeforeExpiry('2023-08-15', 6), '2024-02-29', 'leap year');
assert.equal(bestBeforeExpiry('2025-12-10', 12), '2026-12-31');
