import { canonicalEvent, collect, createStore, deleteUser } from './store.js';

const stamp = (value) => {
  if (value == null || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
};

const clientFrom = (row) => ({
  client_id: row.client_id,
  user_id: row.user_id == null ? null : Number(row.user_id),
  has_handle: row.has_handle === true,
  environment: row.environment,
  created_at: stamp(row.created_at),
  open_session_id: null,
});

const sessionFrom = (row) => ({
  session_id: row.session_id,
  client_id: row.client_id,
  user_id: row.user_id == null ? null : Number(row.user_id),
  environment: row.environment,
  audience: row.audience,
  started_at: stamp(row.started_at),
  ended_at: stamp(row.ended_at),
  last_activity: stamp(row.last_activity),
  arrival: row.arrival,
  arrival_path: row.arrival_path,
  referrer_host: row.referrer_host,
  surface: row.surface,
  model: row.model,
  manufacturer: row.manufacturer,
  operating_system: row.operating_system,
  os_version: row.os_version,
  is_virtual: row.is_virtual == null ? null : row.is_virtual === true,
  user_agent: row.user_agent,
  country: row.country || null,
  city: row.city || null,
});

const eventFrom = (row) => ({
  event_id: row.event_id,
  session_id: row.session_id,
  client_id: row.client_id,
  user_id: row.user_id == null ? null : Number(row.user_id),
  environment: row.environment,
  audience: row.audience,
  occurred_at: stamp(row.occurred_at),
  route: row.route,
  game_slug: row.game_slug,
  gate: row.gate,
  score_id: row.score_id == null ? null : Number(row.score_id),
  comment_id: row.comment_id == null ? null : Number(row.comment_id),
  friendship_id: row.friendship_id == null ? null : Number(row.friendship_id),
  surface: row.surface,
  source: row.source || null,
  ...canonicalizeStored(row),
});

const canonicalizeStored = (row) => canonicalEvent(row.name, row.element);

const attachOpenSession = (store) => {
  store.clients.forEach((client) => {
    const open = store.sessions
      .filter((row) => row.client_id === client.client_id && row.ended_at == null)
      .sort((left, right) => Date.parse(right.last_activity) - Date.parse(left.last_activity))[0];
    client.open_session_id = open ? open.session_id : null;
  });
};

const hydrateClient = async (db, store, clientId) => {
  const clients = await db.query(
    'SELECT client_id, user_id, has_handle, environment, created_at FROM analytics.clients WHERE client_id = $1',
    [clientId]
  );
  const sessions = await db.query(
    `SELECT session_id, client_id, user_id, environment, audience, started_at, ended_at, last_activity,
            arrival, arrival_path, referrer_host, surface, model, manufacturer, operating_system,
            os_version, is_virtual, user_agent, country, city
     FROM analytics.sessions WHERE client_id = $1`,
    [clientId]
  );
  const events = await db.query(
    `SELECT event_id, session_id, client_id, user_id, environment, audience, name, occurred_at,
            route, game_slug, gate, score_id, comment_id, friendship_id, surface, element, source
     FROM analytics.events WHERE client_id = $1`,
    [clientId]
  );
  store.clients = clients.rows.map(clientFrom);
  store.sessions = sessions.rows.map(sessionFrom);
  store.events = events.rows.map(eventFrom);
  attachOpenSession(store);
};

const upsertClient = (db, row) => db.query(
  `INSERT INTO analytics.clients (client_id, user_id, has_handle, environment, created_at)
   VALUES ($1, $2, $3, $4, $5)
   ON CONFLICT (client_id) DO UPDATE SET
     user_id = EXCLUDED.user_id,
     has_handle = EXCLUDED.has_handle`,
  [row.client_id, row.user_id, row.has_handle === true, row.environment, row.created_at]
);

const upsertSession = (db, row) => db.query(
  `INSERT INTO analytics.sessions (
     session_id, client_id, user_id, environment, audience, started_at, ended_at, last_activity,
     arrival, arrival_path, referrer_host, surface, model, manufacturer, operating_system,
     os_version, is_virtual, user_agent, country, city
   ) VALUES (
     $1, $2, $3, $4, $5, $6, $7, $8,
     $9, $10, $11, $12, $13, $14, $15,
     $16, $17, $18, $19, $20
   )
   ON CONFLICT (session_id) DO UPDATE SET
     user_id = EXCLUDED.user_id,
     audience = EXCLUDED.audience,
     ended_at = EXCLUDED.ended_at,
     last_activity = EXCLUDED.last_activity,
     arrival = EXCLUDED.arrival,
     arrival_path = EXCLUDED.arrival_path,
     referrer_host = EXCLUDED.referrer_host`,
  [
    row.session_id, row.client_id, row.user_id, row.environment, row.audience,
    row.started_at, row.ended_at, row.last_activity, row.arrival, row.arrival_path,
    row.referrer_host, row.surface, row.model, row.manufacturer, row.operating_system,
    row.os_version, row.is_virtual, row.user_agent, row.country || null, row.city || null,
  ]
);

const upsertEvent = (db, row) => db.query(
  `INSERT INTO analytics.events (
     event_id, session_id, client_id, user_id, environment, audience, name, occurred_at,
     route, game_slug, gate, score_id, comment_id, friendship_id, surface, element, source
   ) VALUES (
     $1, $2, $3, $4, $5, $6, $7, $8,
     $9, $10, $11, $12, $13, $14, $15, $16, $17
   )
   ON CONFLICT (event_id) DO UPDATE SET user_id = EXCLUDED.user_id`,
  [
    row.event_id, row.session_id, row.client_id, row.user_id, row.environment, row.audience,
    row.name, row.occurred_at, row.route, row.game_slug, row.gate, row.score_id,
    row.comment_id, row.friendship_id, row.surface, row.element || null, row.source || null,
  ]
);

const flushClient = async (db, store) => {
  for (const row of store.clients) await upsertClient(db, row);
  for (const row of store.sessions) await upsertSession(db, row);
  for (const row of store.events) await upsertEvent(db, row);
};

export const recordEvent = async (pool, environment, body, place = {}) => {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const store = createStore({ environment });
    const clientId = body && typeof body.client_id === 'string' ? body.client_id : '';
    if (clientId) {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`analytics:${clientId}`]);
      await hydrateClient(db, store, clientId);
    }
    const result = collect(store, body, place);
    if (result.status === 204) await flushClient(db, store);
    await db.query('COMMIT');
    return result;
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  } finally {
    db.release();
  }
};

export const loadLedgerStore = async (pool, environment) => {
  const store = createStore({ environment });
  const sessions = await pool.query(
    `SELECT session_id, client_id, user_id, environment, audience, started_at, ended_at, last_activity,
            arrival, arrival_path, referrer_host, surface, model, manufacturer, operating_system,
            os_version, is_virtual, user_agent, country, city
     FROM analytics.sessions WHERE environment = $1`,
    [environment]
  );
  const events = await pool.query(
    `SELECT event_id, session_id, client_id, user_id, environment, audience, name, occurred_at,
            route, game_slug, gate, score_id, comment_id, friendship_id, surface, element, source
     FROM analytics.events WHERE environment = $1`,
    [environment]
  );
  store.sessions = sessions.rows.map(sessionFrom);
  store.events = events.rows.map(eventFrom);
  return store;
};

export const removeMeasuredUser = async (pool, environment, userId) => {
  const probe = createStore({ environment });
  if (!deleteUser(probe, userId)) return false;
  const id = Number(userId);
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query(
      `DELETE FROM analytics.events
       WHERE environment = $1
         AND (
           user_id = $2
           OR client_id IN (
             SELECT client_id FROM analytics.clients WHERE environment = $1 AND user_id = $2
           )
         )`,
      [environment, id]
    );
    await db.query(
      `DELETE FROM analytics.sessions
       WHERE environment = $1
         AND (
           user_id = $2
           OR client_id IN (
             SELECT client_id FROM analytics.clients WHERE environment = $1 AND user_id = $2
           )
         )`,
      [environment, id]
    );
    await db.query(
      'DELETE FROM analytics.clients WHERE environment = $1 AND user_id = $2',
      [environment, id]
    );
    await db.query('COMMIT');
    return true;
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  } finally {
    db.release();
  }
};
