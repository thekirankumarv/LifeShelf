import assert from 'node:assert/strict';
import { describeExpiry, dueExpiryAlerts, itemErrors, itemStatus, usableUntil } from '../src/lib/item-rules';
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

// Personal care: whichever comes first, the printed expiry or the use-within period after opening.
assert.equal(usableUntil({ expiryDate: '2028-01-01' }), '2028-01-01', 'unopened uses the printed date');
assert.equal(usableUntil({ expiryDate: '2028-01-01', openedDate: '2026-03-15', useWithinMonths: 6 }), '2026-09-15', 'opened period ends first');
assert.equal(usableUntil({ expiryDate: '2026-05-01', openedDate: '2026-03-15', useWithinMonths: 12 }), '2026-05-01', 'printed date ends first');
assert.equal(itemStatus({ status: 'active', expiryDate: '2028-01-01', openedDate: '2026-01-01', useWithinMonths: 6 }, 30, now), 'expired', 'opened too long ago is expired');
assert.ok(itemErrors({ name: 'a', expiryDate: '2027-01-01', quantity: 1, useWithinMonths: 12 }).openedDate, 'use-within needs an opened date');
assert.ok(itemErrors({ name: 'a', expiryDate: '2027-01-01', quantity: 1, openedDate: '2026-01-01', useWithinMonths: 0 }).useWithinMonths);

console.log('item rule checks passed');
