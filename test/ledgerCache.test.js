import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { LEDGER_CACHE_KEY, readLedgerCache, writeLedgerCache } from '../client/ledgerCache.js';

const memoryStorage = () => {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
  };
};

describe('ledger cache', () => {
  test('returns the last fact list for the visit', () => {
    const storage = memoryStorage();
    assert.equal(readLedgerCache(storage), null);
    writeLedgerCache(storage, [{ grain: 'session', audience: 'Guest' }]);
    assert.deepEqual(readLedgerCache(storage), [{ grain: 'session', audience: 'Guest' }]);
    assert.equal(storage.getItem(LEDGER_CACHE_KEY).includes('Guest'), true);
  });

  test('ignores a broken cache entry', () => {
    const storage = memoryStorage();
    storage.setItem(LEDGER_CACHE_KEY, '{');
    assert.equal(readLedgerCache(storage), null);
  });
});
