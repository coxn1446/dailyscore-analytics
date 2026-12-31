import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { databaseConfig } from '../src/db.js';
import { loadLedgerStore, recordEvent, removeMeasuredUser } from '../src/persist.js';
import { ledger } from '../src/store.js';

const CLIENT = '11111111-1111-4111-8111-111111111111';

const rowsOf = (text) => {
  const compact = text.replace(/\s+/g, ' ');
  const named = compact.match(/\b(?:INSERT INTO|DELETE FROM|FROM) analytics\.(\w+)/);
  return named ? named[1] : '';
};

const fakePool = () => {
  const tables = { clients: [], sessions: [], events: [] };
  const query = async (text, params = []) => {
    const table = rowsOf(text);
    if (!table || text.startsWith('SELECT pg_advisory')) return { rows: [] };
    if (text.includes('DELETE FROM')) {
      const environment = params[0];
      const userId = params[1];
      const clientIds = new Set(
        tables.clients.filter((row) => row.environment === environment && row.user_id === userId).map((row) => row.client_id)
      );
      if (table === 'clients') {
        tables.clients = tables.clients.filter((row) => !(row.environment === environment && row.user_id === userId));
      } else {
        tables[table] = tables[table].filter((row) => !(
          row.environment === environment && (row.user_id === userId || clientIds.has(row.client_id))
        ));
      }
      return { rows: [] };
    }
    if (text.startsWith('SELECT')) {
      if (text.includes('WHERE client_id')) {
        return { rows: tables[table].filter((row) => row.client_id === params[0]) };
      }
      return { rows: tables[table].filter((row) => row.environment === params[0]) };
    }
    if (text.startsWith('INSERT INTO analytics.clients')) {
      const row = {
        client_id: params[0],
        user_id: params[1],
        has_handle: params[2],
        environment: params[3],
        created_at: params[4],
      };
      const index = tables.clients.findIndex((item) => item.client_id === row.client_id);
      if (index === -1) tables.clients.push(row);
      else tables.clients[index] = { ...tables.clients[index], ...row, created_at: tables.clients[index].created_at };
      return { rows: [] };
    }
    if (text.startsWith('INSERT INTO analytics.sessions')) {
      const row = {
        session_id: params[0],
        client_id: params[1],
        user_id: params[2],
        environment: params[3],
        audience: params[4],
        started_at: params[5],
        ended_at: params[6],
        last_activity: params[7],
        arrival: params[8],
        arrival_path: params[9],
        referrer_host: params[10],
        surface: params[11],
        model: params[12],
        manufacturer: params[13],
        operating_system: params[14],
        os_version: params[15],
        is_virtual: params[16],
        user_agent: params[17],
        country: params[18] || null,
        city: params[19] || null,
      };
      const index = tables.sessions.findIndex((item) => item.session_id === row.session_id);
      if (index === -1) tables.sessions.push(row);
      else tables.sessions[index] = row;
      return { rows: [] };
    }
    if (text.startsWith('INSERT INTO analytics.events')) {
      const row = {
        event_id: params[0],
        session_id: params[1],
        client_id: params[2],
        user_id: params[3],
        environment: params[4],
        audience: params[5],
        name: params[6],
        occurred_at: params[7],
        route: params[8],
        game_slug: params[9],
        gate: params[10],
        score_id: params[11],
        comment_id: params[12],
        friendship_id: params[13],
        surface: params[14],
        element: params[15] || null,
        source: params[16] || null,
      };
      const index = tables.events.findIndex((item) => item.event_id === row.event_id);
      if (index === -1) tables.events.push(row);
      else tables.events[index] = { ...tables.events[index], user_id: row.user_id };
      return { rows: [] };
    }
    return { rows: [] };
  };
  const client = { query, release() {} };
  return {
    tables,
    async connect() { return client; },
    query,
  };
};

const view = (extra) => ({
  client_id: CLIENT,
  surface: 'mobile_site',
  route: '/',
  event: 'screen_view',
  occurred_at: '2026-12-07T15:00:00.000Z',
  ...extra,
});

describe('persist', () => {
  test('database config is absent until the credentials are set, and production uses the socket', () => {
    assert.equal(databaseConfig({}), null);
    const local = databaseConfig({ DB_USER: 'app', DB_PASSWORD: 'pw', DB_DATABASE: 'thedailyscore' });
    assert.equal(local.host, 'localhost');
    assert.equal(local.port, 5432);
    const cloud = databaseConfig({
      NODE_ENV: 'production',
      DB_USER: 'app',
      DB_PASSWORD: 'pw',
      DB_DATABASE: 'thedailyscore',
      INSTANCE_CONNECTION_NAME: 'nash-data:northamerica-northeast1:shared-pg',
    });
    assert.equal(cloud.host, '/cloudsql/nash-data:northamerica-northeast1:shared-pg');
  });

  test('a collected event is written and the next event continues that session', async () => {
    const pool = fakePool();
    assert.equal((await recordEvent(pool, 'prod', view())).status, 204);
    assert.equal((await recordEvent(pool, 'prod', view({
      event: 'gate_hit',
      gate: 'like',
      occurred_at: '2026-12-07T15:01:00.000Z',
    }))).status, 204);
    assert.equal(pool.tables.sessions.length, 1);
    assert.equal(pool.tables.events.filter((row) => row.name === 'element_click' && row.element === 'Gate Hit' && row.gate === 'like').length, 1);
    const stored = await loadLedgerStore(pool, 'prod');
    const facts = ledger(stored);
    assert.equal(facts.some((row) => row.grain === 'session' && row.audience === 'Guest'), true);
    assert.equal(facts.some((row) => row.event === 'Element Click' && row.element === 'Gate Hit' && row.gate === 'Like'), true);
  });

  test('a rejected body is not stored', async () => {
    const pool = fakePool();
    assert.equal((await recordEvent(pool, 'prod', { paste: 'Wordle 1 4/6' })).status, 400);
    assert.equal(pool.tables.events.length, 0);
    assert.equal(pool.tables.clients.length, 0);
  });

  test('deleting an account removes the stored rows', async () => {
    const pool = fakePool();
    await recordEvent(pool, 'prod', view({
      user_id: 8,
      has_handle: true,
      occurred_at: '2026-12-07T15:00:00.000Z',
    }));
    assert.equal(pool.tables.clients[0].user_id, 8);
    assert.equal(await removeMeasuredUser(pool, 'prod', 8), true);
    assert.equal(pool.tables.clients.length, 0);
    assert.equal(pool.tables.sessions.length, 0);
    assert.equal(pool.tables.events.length, 0);
    assert.equal(await removeMeasuredUser(pool, 'prod', 'nope'), false);
  });
});
