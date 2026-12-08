import assert from 'node:assert/strict';
import { safeReturn, seal, unseal } from '../src/lib/server/session.ts';

const secret = 'test-secret';
const sealed = await seal({ refreshToken: 'rt', sub: '42' }, secret);
assert.deepEqual(await unseal(sealed, secret), { refreshToken: 'rt', sub: '42' });
assert.equal(await unseal(sealed, 'other-secret'), null, 'another secret cannot open it');
assert.equal(await unseal(sealed.slice(0, -2) + (sealed.endsWith('A') ? 'BB' : 'AA'), secret), null, 'tampering is rejected');
assert.equal(await unseal(undefined, secret), null);
assert.equal(await unseal('garbage', secret), null);
assert.notEqual(await seal({ refreshToken: 'rt', sub: '42' }, secret), sealed, 'fresh iv each time');

assert.equal(safeReturn('/settings?x=1'), '/settings?x=1');
assert.equal(safeReturn('//evil.com'), '/');
assert.equal(safeReturn('/\\evil.com'), '/');
assert.equal(safeReturn('https://evil.com'), '/');
assert.equal(safeReturn(null), '/');
console.log('session ok');
