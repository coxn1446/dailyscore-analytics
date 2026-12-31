import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { clientIp, placeFromIp, placeFromRequest } from '../src/place.js';
import { collect, createStore, ledger } from '../src/store.js';

const CLIENT = '11111111-1111-4111-8111-111111111111';

describe('place', () => {
  test('reads the first forwarded address and never keeps it on the session', () => {
    const req = {
      headers: { 'x-forwarded-for': '8.8.8.8, 10.0.0.1' },
      socket: { remoteAddress: '127.0.0.1' },
    };
    assert.equal(clientIp(req), '8.8.8.8');
    const place = placeFromRequest(req);
    assert.equal(typeof place.country === 'string' || place.country == null, true);
    const store = createStore({ environment: 'prod' });
    assert.equal(collect(store, {
      client_id: CLIENT,
      surface: 'desktop_site',
      route: '/',
      event: 'screen_view',
      occurred_at: '2026-12-31T15:00:00.000Z',
    }, place).status, 204);
    assert.equal(store.sessions[0].country, place.country);
    assert.equal(store.sessions[0].city, place.city);
    assert.equal('ip' in store.sessions[0], false);
    assert.equal(JSON.stringify(store.sessions[0]).includes('8.8.8.8'), false);
    const facts = ledger(store);
    assert.equal(facts.some((row) => row.grain === 'session' && row.country === (place.country || '')), true);
  });

  test('leaves country and city blank when the address is unknown', () => {
    assert.deepEqual(placeFromIp(''), { country: null, city: null });
    assert.deepEqual(placeFromIp('not-an-ip'), { country: null, city: null });
  });
});
