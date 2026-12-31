export const LEDGER_CACHE_KEY = 'ledger:facts';

export const readLedgerCache = (storage) => {
  try {
    const raw = storage?.getItem(LEDGER_CACHE_KEY);
    if (!raw) return null;
    const rows = JSON.parse(raw);
    return Array.isArray(rows) ? rows : null;
  } catch {
    return null;
  }
};

export const writeLedgerCache = (storage, rows) => {
  try {
    if (!storage || !Array.isArray(rows)) return;
    storage.setItem(LEDGER_CACHE_KEY, JSON.stringify(rows));
  } catch {
    /* quota or private mode */
  }
};
