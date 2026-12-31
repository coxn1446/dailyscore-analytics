import { createServer as createHttpServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { collect, createStore, deleteUser, ledger } from './store.js';
import { placeFromRequest } from './place.js';
import { renderDashboard } from './dashboard.js';

const ledgerPath = fileURLToPath(new URL('../public/ledger.js', import.meta.url));
const readLedger = () => {
  try {
    return readFileSync(ledgerPath);
  } catch {
    return null;
  }
};

const readBody = (req) => new Promise((resolve, reject) => {
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    if (!raw) {
      resolve({});
      return;
    }
    try {
      resolve(JSON.parse(raw));
    } catch (err) {
      reject(err);
    }
  });
  req.on('error', reject);
});

const sameSecret = (given, password) => {
  const left = Buffer.from(given);
  const right = Buffer.from(password);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
};

export const passwordMatches = (header, password) => {
  if (!password || !header || !header.startsWith('Basic ')) return false;
  const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  const split = decoded.indexOf(':');
  const user = split === -1 ? decoded : decoded.slice(0, split);
  const given = split === -1 ? '' : decoded.slice(split + 1);
  return sameSecret(given, password) || sameSecret(user, password);
};

export const dashboardPassword = (env = process.env) => (
  env.DASHBOARD_PASSWORD || (env.NODE_ENV === 'production' ? '' : 'lJfoxYiwG723FM7hYGJ1csDnGbnoN5')
);

const collectCors = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '600',
};

export const createServer = ({
  store = createStore(),
  password = '',
  recorder = null,
  reader = null,
  remover = null,
} = {}) => {
  let ledgerCache = { at: 0, body: '' };
  const LEDGER_TTL_MS = 5000;
  const dropLedgerCache = () => {
    ledgerCache = { at: 0, body: '' };
  };
  return createHttpServer((req, res) => {
  const send = (status, body, type, extra) => {
    res.writeHead(status, {
      'content-type': type || 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      ...(extra || {}),
    });
    res.end(body);
  };
  const url = new URL(req.url || '/', 'http://localhost');
  if (url.pathname === '/collect' && req.method === 'OPTIONS') {
    send(204, '', 'text/plain; charset=utf-8', collectCors);
    return;
  }
  if (req.method === 'POST' && url.pathname === '/collect') {
    readBody(req).then(async (body) => {
      try {
        const place = placeFromRequest(req);
        const result = recorder ? await recorder(body, place) : collect(store, body, place);
        dropLedgerCache();
        send(result.status, '', 'text/plain; charset=utf-8', collectCors);
      } catch {
        send(500, '', 'text/plain; charset=utf-8', collectCors);
      }
    }).catch(() => send(400, '', 'text/plain; charset=utf-8', collectCors));
    return;
  }
  if (!passwordMatches(req.headers.authorization, password)) {
    res.writeHead(401, {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'www-authenticate': 'Basic realm="The Daily Score"',
    });
    res.end('');
    return;
  }
  if (req.method === 'POST' && url.pathname === '/account') {
    readBody(req).then(async (body) => {
      try {
        const removed = remover ? await remover(body?.user_id) : deleteUser(store, body?.user_id);
        dropLedgerCache();
        send(removed ? 204 : 400, '');
      } catch {
        send(500, '');
      }
    }).catch(() => send(400, ''));
    return;
  }
  if (req.method === 'GET' && url.pathname === '/') {
    send(200, renderDashboard(store.environment), 'text/html; charset=utf-8');
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/ledger') {
    Promise.resolve()
      .then(async () => {
        if (ledgerCache.body && Date.now() - ledgerCache.at < LEDGER_TTL_MS) {
          send(200, ledgerCache.body, 'application/json; charset=utf-8');
          return;
        }
        const source = reader ? await reader() : store;
        const body = JSON.stringify(ledger(source));
        ledgerCache = { at: Date.now(), body };
        send(200, body, 'application/json; charset=utf-8');
      })
      .catch(() => send(500, ''));
    return;
  }
  if (req.method === 'GET' && url.pathname === '/ledger.js') {
    const script = readLedger();
    if (!script) {
      send(404, '');
      return;
    }
    send(200, script, 'text/javascript; charset=utf-8');
    return;
  }
  send(404, '');
  });
};

const password = dashboardPassword();
const port = Number(process.env.PORT || 8095);
const environment = process.env.ANALYTICS_ENV || (process.env.NODE_ENV === 'production' ? 'prod' : 'local');

const start = async () => {
  const { databaseConfig, openDatabase } = await import('./db.js');
  const { loadLedgerStore, recordEvent, removeMeasuredUser } = await import('./persist.js');
  if (process.env.NODE_ENV === 'production' && !databaseConfig()) {
    console.error('DB_USER, DB_PASSWORD, and DB_DATABASE are required in production.');
    process.exit(1);
  }
  const pool = await openDatabase();
  const store = createStore({ environment });
  createServer({
    store,
    password,
    recorder: pool ? (body, place) => recordEvent(pool, environment, body, place) : null,
    reader: pool ? () => loadLedgerStore(pool, environment) : null,
    remover: pool ? (userId) => removeMeasuredUser(pool, environment, userId) : null,
  }).listen(port);
};

if (process.argv[1] && process.argv[1].endsWith('server.js')) {
  start().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
