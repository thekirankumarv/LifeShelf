import assert from 'node:assert/strict';
import { calcExpiry, getStatus, dueOccurrence, nextOccurrence, findDuplicate, daysLeft } from '../src/lib/warranty';
import type { Product, Reminder } from '../src/lib/db';

const at = (s: string) => new Date(s);

assert.equal(calcExpiry('2025-01-31', 1), '2025-02-28');
assert.equal(calcExpiry('2025-03-15', 24), '2027-03-15');
assert.equal(daysLeft('2026-11-04', at('2026-11-03T23:30:00')), 1);

assert.equal(getStatus({ status: 'active', expiryDate: '2026-11-02' }, 30, at('2026-11-03T08:00')), 'expired');
assert.equal(getStatus({ status: 'active', expiryDate: '2026-11-03' }, 30, at('2026-11-03T22:00')), 'expiring');
assert.equal(getStatus({ status: 'extended', expiryDate: '2027-11-03' }, 30, at('2026-11-03')), 'extended');
assert.equal(getStatus({ status: 'claimed', expiryDate: '2020-01-01' }), 'claimed');

const r: Reminder = { id: 'a', daysBefore: 7, time: '09:00', enabled: true };
assert.equal(dueOccurrence(r, '2026-11-10', at('2026-11-03T08:59')), null);
assert.ok(dueOccurrence(r, '2026-11-10', at('2026-11-03T09:00')));
assert.equal(dueOccurrence({ ...r, lastFiredAt: '2026-11-03T09:05:00' }, '2026-11-10', at('2026-11-05T10:00')), null);
assert.equal(dueOccurrence(r, '2026-11-10', at('2026-11-11T10:00')), null);

const rec: Reminder = { ...r, repeatEveryDays: 2, lastFiredAt: '2026-11-03T09:01:00' };
assert.equal(dueOccurrence(rec, '2026-11-10', at('2026-11-04T12:00')), null);
assert.equal(dueOccurrence(rec, '2026-11-10', at('2026-11-05T09:30'))?.getDate(), 5);
assert.equal(nextOccurrence(rec, '2026-11-10', at('2026-11-05T09:30'))?.getDate(), 7);
assert.equal(nextOccurrence(rec, '2026-11-10', at('2026-11-09T09:30')), null);
assert.equal(nextOccurrence({ ...r, date: '2026-12-01' }, '2027-01-01', at('2026-11-03'))?.getMonth(), 11);

const base = { name: 'TV', purchaseDate: '2026-01-01', price: 500, invoiceNumber: 'INV-1' } as Product;
assert.ok(findDuplicate({ name: 'x', invoiceNumber: 'inv-1 ' }, [base]));
assert.ok(findDuplicate({ name: 'tv', purchaseDate: '2026-01-01', price: 500 }, [base]));
assert.equal(findDuplicate({ name: 'tv', purchaseDate: '2026-01-02', price: 500 }, [base]), undefined);

console.log('warranty checks passed');
