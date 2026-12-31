import { randomUUID } from 'node:crypto';

const TIMEOUT_MS = 30 * 60 * 1000;
const STARTUP_MS = 10 * 1000;

const ALLOWED_KEYS = new Set([
  'client_id',
  'user_id',
  'has_handle',
  'session_id',
  'event',
  'route',
  'game_slug',
  'surface',
  'arrival',
  'arrival_path',
  'referrer_host',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_id',
  'utm_term',
  'utm_content',
  'gclid',
  'dclid',
  'gbraid',
  'wbraid',
  'model',
  'manufacturer',
  'operating_system',
  'os_version',
  'is_virtual',
  'user_agent',
  'score_id',
  'comment_id',
  'friendship_id',
  'gate',
  'backgrounded_at',
  'occurred_at',
  'element',
  'source',
]);

const DENY_KEYS = new Set([
  'paste',
  'raw_paste',
  'snippet',
  'email',
  'password',
  'handle',
  'token',
  'fcm_token',
  'fcmToken',
  'oauth_handoff',
  'image_url',
  'name',
  'memUsed',
  'webViewVersion',
  'audience',
]);

// Named product actions are element clicks. Action values are clicks, impressions, and ctr.
const CLICK_ELEMENTS = {
  caption_added: 'Caption Added',
  caption_edited: 'Caption Edited',
  caption_unblurred: 'Caption Unblurred',
  comment_posted: 'Comment Posted',
  friend_accepted: 'Friend Accepted',
  friend_requested: 'Friend Requested',
  game_opened: 'Game Opened',
  games_saved: 'Games Saved',
  gate_hit: 'Gate Hit',
  guest_score_filed: 'Guest Score Filled',
  paste_abandoned: 'Paste Abandoned',
  profile_created: 'Profile Created',
  score_deleted: 'Score Deleted',
  score_liked: 'Score Liked',
  score_posted: 'Score Posted',
  tiktok_link: 'TikTok',
  game_requested: 'Request a game',
};

const EVENTS = new Set([
  'route_impression',
  'score_unliked',
  'comment_deleted',
  'friend_declined',
  'friend_removed',
  'story_shared',
  'register_failed',
  'register_abandoned',
  'visit_ended',
  'feature_requested',
  'caption_added',
  'caption_edited',
  'element_impression',
  'element_click',
]);

export const GATES = [
  'friends_feed',
  'friends_board',
  'like',
  'comment',
  'notifications',
  'friend_request',
  'game_request',
  'bug_report',
  'feature_request',
  'sign_in_redirect',
];

const GATE_SET = new Set(GATES);
const ARRIVALS = new Set(['direct', 'referrer', 'query', 'app_link', 'push', 'oauth']);
const SURFACES = new Set(['ios_app', 'mobile_site', 'desktop_site', 'partner']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const GATE_LABELS = {
  friends_feed: 'Friends feed',
  friends_board: 'Friends board',
  like: 'Like',
  comment: 'Comment',
  notifications: 'Notifications',
  friend_request: 'Friend request',
  game_request: 'Game request',
  bug_report: 'Bug report',
  feature_request: 'Feature request',
  sign_in_redirect: 'Sign-in redirect',
};

export const SURFACE_LABELS = {
  ios_app: 'iOS app',
  mobile_site: 'mobile site',
  desktop_site: 'desktop site',
  partner: 'partner site',
};

const SOURCE_LABELS = {
  daily_score: 'The Daily Score',
};

const sourceLabel = (value) => {
  if (!value) return '';
  return SOURCE_LABELS[value] || value;
};

const sourceText = (value) => {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed || trimmed.length > 253) return undefined;
  if (!/^[a-z0-9._:-]+$/.test(trimmed)) return undefined;
  return trimmed;
};

const AUDIENCE_LABELS = {
  guest: 'Guest',
  profile: 'Profile',
  no_handle: 'No handle',
};

const ARRIVAL_LABELS = {
  direct: 'Direct',
  referrer: 'Referrer',
  query: 'Query',
  app_link: 'App link',
  push: 'Push',
  oauth: 'OAuth',
};

export const titleCase = (value) => String(value || '')
  .replace(/_/g, ' ')
  .replace(/\b\w/g, (letter) => letter.toUpperCase());

export const createStore = ({ environment = 'local' } = {}) => ({
  environment,
  clients: [],
  sessions: [],
  events: [],
});

const walkKeys = (value, found) => {
  if (Array.isArray(value)) {
    value.forEach((item) => walkKeys(item, found));
    return;
  }
  if (!value || typeof value !== 'object') return;
  Object.keys(value).forEach((key) => {
    found.push(key);
    walkKeys(value[key], found);
  });
};

const positiveInt = (value) => {
  if (value == null || value === '') return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) return undefined;
  return number;
};

const shortText = (value, max) => {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return undefined;
  return trimmed;
};

const elementText = (value) => {
  const text = shortText(value, 80);
  if (!text) return text;
  if (/[^\w .·'’/&-]/.test(text)) return undefined;
  return text;
};

const audienceOf = (body) => {
  if (body.user_id == null) return 'guest';
  return body.has_handle === true ? 'profile' : 'no_handle';
};

const deviceOf = (body) => {
  if (body.surface === 'ios_app') {
    return {
      model: body.model || null,
      manufacturer: body.manufacturer || null,
      operating_system: body.operating_system || null,
      os_version: body.os_version || null,
      is_virtual: typeof body.is_virtual === 'boolean' ? body.is_virtual : null,
      user_agent: null,
    };
  }
  return {
    model: null,
    manufacturer: null,
    operating_system: null,
    os_version: null,
    is_virtual: null,
    user_agent: body.user_agent || null,
  };
};

const validate = (body) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'body';
  const keys = [];
  walkKeys(body, keys);
  if (keys.some((key) => DENY_KEYS.has(key) || !ALLOWED_KEYS.has(key))) return 'key';
  if (!UUID_RE.test(String(body.client_id || ''))) return 'client';
  if (!EVENTS.has(body.event)) return 'event';
  if (!SURFACES.has(body.surface)) return 'surface';
  if (positiveInt(body.user_id) === undefined) return 'user';
  if (body.has_handle != null && typeof body.has_handle !== 'boolean') return 'handle';
  if (body.arrival != null && !ARRIVALS.has(body.arrival)) return 'arrival';
  if (body.occurred_at != null && Number.isNaN(Date.parse(body.occurred_at))) return 'time';
  if (body.backgrounded_at != null && Number.isNaN(Date.parse(body.backgrounded_at))) return 'background';
  if (shortText(body.route, 200) === undefined) return 'route';
  if (body.element != null && elementText(body.element) === undefined) return 'element';
  if ((body.event === 'element_impression' || body.event === 'element_click') && !elementText(body.element)) return 'element';
  if (body.game_slug != null && !/^[a-z0-9-]{1,80}$/.test(body.game_slug)) return 'slug';
  if (body.source != null && sourceText(body.source) == null) return 'source';
  if (shortText(body.referrer_host, 253) === undefined) return 'referrer';
  if (body.arrival_path != null && !/^\/[^\s]{0,199}$/.test(body.arrival_path)) return 'path';
  if (body.element === 'Gate Hit' && !GATE_SET.has(body.gate)) return 'gate';
  if (body.element === 'Score Posted' && positiveInt(body.score_id) == null) return 'score';
  if (body.element === 'Profile Created' && audienceOf({ ...body, user_id: positiveInt(body.user_id) }) !== 'profile') return 'profile';
  if (['score_id', 'comment_id', 'friendship_id'].some((key) => positiveInt(body[key]) === undefined)) return 'id';
  return '';
};

const findClient = (store, clientId) => store.clients.find((row) => row.client_id === clientId);

const stitch = (store, client, userId) => {
  if (client.user_id == null) {
    client.user_id = userId;
    store.events.forEach((row) => {
      if (row.client_id === client.client_id && row.user_id == null) row.user_id = userId;
    });
    store.sessions.forEach((row) => {
      if (row.client_id === client.client_id && row.user_id == null) row.user_id = userId;
    });
    return;
  }
  if (client.user_id !== userId) client.user_id = userId;
};

const eventRow = (store, session, body, at, audience, name) => ({
  event_id: randomUUID(),
  session_id: session.session_id,
  client_id: body.client_id,
  user_id: positiveInt(body.user_id),
  environment: store.environment,
  audience,
  name,
  occurred_at: new Date(at).toISOString(),
  route: shortText(body.route, 200),
  game_slug: body.game_slug || null,
  gate: body.element === 'Gate Hit' ? body.gate : null,
  score_id: positiveInt(body.score_id),
  comment_id: positiveInt(body.comment_id),
  friendship_id: positiveInt(body.friendship_id),
  surface: body.surface,
  element: elementText(body.element),
  source: sourceText(body.source),
});

const wholeSeconds = (later, earlier) => {
  const ms = Date.parse(later) - Date.parse(earlier);
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.floor(ms / 1000);
};

const openSession = (store, client, body, at, audience) => {
  const previous = store.sessions.find((row) => row.session_id === client.open_session_id) || null;
  const backgroundedAt = body.backgrounded_at ? Date.parse(body.backgrounded_at) : NaN;
  let expired = false;
  if (previous) {
    if (previous.ended_at) {
      expired = true;
    } else if (body.surface === 'ios_app' && Number.isFinite(backgroundedAt)) {
      const last = Date.parse(previous.last_activity);
      if (backgroundedAt > last && backgroundedAt - last < TIMEOUT_MS) {
        previous.last_activity = new Date(backgroundedAt).toISOString();
      }
      const pastCap = backgroundedAt > last && backgroundedAt - last >= TIMEOUT_MS;
      expired = pastCap || at - backgroundedAt >= TIMEOUT_MS;
      if (expired) previous.ended_at = previous.last_activity;
    } else {
      expired = at - Date.parse(previous.last_activity) >= TIMEOUT_MS;
      if (expired) previous.ended_at = previous.last_activity;
    }
  }
  if (!previous || expired) {
    const session = {
      session_id: randomUUID(),
      client_id: client.client_id,
      user_id: positiveInt(body.user_id),
      environment: store.environment,
      audience,
      started_at: new Date(at).toISOString(),
      ended_at: null,
      last_activity: new Date(at).toISOString(),
      arrival: body.arrival || 'direct',
      arrival_path: body.arrival_path || null,
      referrer_host: body.event === 'story_shared' ? null : (body.referrer_host || null),
      surface: body.surface,
      country: body.country || null,
      city: body.city || null,
      ...deviceOf(body),
    };
    store.sessions.push(session);
    client.open_session_id = session.session_id;
    const started = eventRow(store, session, body, at, audience, 'session_start');
    started.score_id = null;
    started.comment_id = null;
    started.friendship_id = null;
    started.gate = null;
    started.element = null;
    started.source = null;
    store.events.push(started);
    return session;
  }
  previous.last_activity = new Date(at).toISOString();
  const next = body.arrival;
  const young = at - Date.parse(previous.started_at) < STARTUP_MS;
  if (young && previous.arrival === 'direct' && (next === 'push' || next === 'oauth' || next === 'app_link')) {
    previous.arrival = next;
    previous.arrival_path = body.arrival_path || previous.arrival_path;
  }
  return previous;
};

const closeVisit = (store, body, at) => {
  const client = findClient(store, body.client_id);
  const previous = client?.open_session_id
    ? store.sessions.find((row) => row.session_id === client.open_session_id)
    : null;
  if (!previous || previous.ended_at) return { status: 204 };
  const gap = at - Date.parse(previous.last_activity);
  if (gap >= TIMEOUT_MS) {
    previous.ended_at = previous.last_activity;
    client.open_session_id = null;
    return { status: 204 };
  }
  if (gap > 0) previous.last_activity = new Date(at).toISOString();
  return { status: 204 };
};

export const canonicalEvent = (name, element = null) => {
  if (name === 'screen_view') return { name: 'route_impression', element: element || null };
  if (name === 'bug_reported') return { name: 'element_click', element: element || 'Bug Submission' };
  const labeled = CLICK_ELEMENTS[name];
  if (labeled) return { name: 'element_click', element: element || labeled };
  return { name, element: element || null };
};

const canonicalizeBody = (body) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body;
  const rewrite = canonicalEvent(body.event, body.element);
  if (rewrite.name === body.event && rewrite.element === (body.element || null)) return body;
  const next = { ...body, event: rewrite.name };
  if (rewrite.element) next.element = rewrite.element;
  return next;
};

export const canonicalizeEvent = (row) => {
  if (!row) return row;
  const rewrite = canonicalEvent(row.name, row.element);
  if (rewrite.name === row.name && rewrite.element === (row.element || null)) return row;
  return { ...row, name: rewrite.name, element: rewrite.element };
};

export const collect = (store, body, place = {}) => {
  const prepared = canonicalizeBody(body);
  if (validate(prepared)) return { status: 400 };
  const input = { ...prepared };
  input.country = place.country || null;
  input.city = place.city || null;
  if (input.event === 'story_shared') input.referrer_host = undefined;
  const at = input.occurred_at ? Date.parse(input.occurred_at) : Date.now();
  if (input.event === 'visit_ended') return closeVisit(store, input, at);
  const userId = positiveInt(input.user_id);
  const audience = audienceOf({ ...input, user_id: userId });
  let client = findClient(store, input.client_id);
  if (!client) {
    client = {
      client_id: input.client_id,
      user_id: null,
      has_handle: false,
      environment: store.environment,
      created_at: new Date(at).toISOString(),
      open_session_id: null,
    };
    store.clients.push(client);
  }
  if (userId != null) stitch(store, client, userId);
  if (typeof input.has_handle === 'boolean') client.has_handle = input.has_handle;
  const session = openSession(store, client, input, at, audience);
  const row = eventRow(store, session, input, at, audience, input.event);
  if (userId != null) row.user_id = userId;
  store.events.push(row);
  return { status: 204 };
};

export const deleteUser = (store, userId) => {
  const id = positiveInt(userId);
  if (id == null) return false;
  const clientIds = new Set(store.clients.filter((row) => row.user_id === id).map((row) => row.client_id));
  store.events = store.events.filter((row) => row.user_id !== id && !clientIds.has(row.client_id));
  store.sessions = store.sessions.filter((row) => row.user_id !== id && !clientIds.has(row.client_id));
  store.clients = store.clients.filter((row) => row.user_id !== id);
  return true;
};

const bump = (map, key, audience) => {
  if (!map.has(key)) map.set(key, { key, guest: 0, profile: 0, no_handle: 0 });
  map.get(key)[audience] += 1;
};

const profileCreated = (row) => row.name === 'element_click' && row.element === 'Profile Created';

const clientSets = (events, predicate) => {
  const stopped = new Set();
  const converted = new Set();
  const created = new Set(events.filter(profileCreated).map((row) => row.client_id));
  events.filter(predicate).forEach((row) => {
    (created.has(row.client_id) ? converted : stopped).add(row.client_id);
  });
  return { stopped: stopped.size, converted: converted.size };
};

export const report = (store) => {
  const events = store.events
    .filter((row) => row.environment === store.environment)
    .map(canonicalizeEvent);
  const sessions = store.sessions.filter((row) => row.environment === store.environment);
  const days = new Map();
  const arrivals = new Map();
  const surfaces = new Map();
  const devices = new Map();
  sessions.forEach((row) => {
    const day = row.started_at.slice(0, 10);
    bump(days, day, row.audience);
    const arrivalLabel = [row.arrival, row.arrival_path || row.referrer_host || ''].filter(Boolean).join(' ');
    bump(arrivals, arrivalLabel, row.audience);
    bump(surfaces, row.surface, row.audience);
    bump(devices, deviceLabel(row), row.audience);
  });
  const actions = new Map();
  events.filter((row) => row.name !== 'session_start').forEach((row) => {
    bump(actions, row.name, row.audience);
  });
  const created = new Set(events.filter(profileCreated).map((row) => row.client_id));
  return {
    sessions: [...days.values()],
    arrivals: [...arrivals.values()],
    actions: [...actions.values()],
    surface: [...surfaces.values()],
    device: [...devices.values()],
    roadblocks: {
      gates: GATES.map((gate) => ({
        gate,
        label: GATE_LABELS[gate],
        ...clientSets(events, (row) => row.element === 'Gate Hit' && row.gate === gate),
      })),
      pasteAbandoned: clientSets(events, (row) => row.element === 'Paste Abandoned'),
      guestScores: clientSets(events, (row) => row.element === 'Guest Score Filled'),
      registerOpened: clientSets(events, (row) => row.name === 'route_impression' && row.route === '/register'),
      registerAbandoned: clientSets(events, (row) => row.name === 'register_abandoned'),
      stoppedWithoutHandle: store.clients.filter((row) => (
        row.environment === store.environment
        && row.user_id != null
        && row.has_handle !== true
        && !created.has(row.client_id)
      )).length,
    },
  };
};

const deviceLabel = (row) => {
  if (!row) return '';
  if (row.surface === 'ios_app') {
    return [row.model || 'Unknown', row.operating_system, row.os_version].filter(Boolean).join(' ');
  }
  return row.user_agent || 'Unknown';
};

const TABLET_UA = /iPad|Tablet|Kindle|Silk|PlayBook|Android(?!.*Mobile)/i;
const MOBILE_UA = /Mobile|iPhone|iPod|Android.*Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i;
const DESKTOP_UA = /Windows|Macintosh|Mac OS X|Linux|CrOS|X11/i;

export const deviceTypeOf = (row) => {
  if (!row) return 'Other';
  if (row.surface === 'partner') return 'Other';
  if (row.surface === 'ios_app') {
    const model = String(row.model || '');
    const os = String(row.operating_system || '');
    if (/ipad/i.test(model) || /ipados/i.test(os)) return 'Tablet';
    return 'Mobile';
  }
  const ua = String(row.user_agent || '');
  if (!ua) return 'Other';
  if (TABLET_UA.test(ua)) return 'Tablet';
  if (MOBILE_UA.test(ua)) return 'Mobile';
  if (DESKTOP_UA.test(ua)) return 'Desktop';
  return 'Other';
};

const dwellByEvent = (events, sessionsById) => {
  const grouped = new Map();
  events.forEach((row) => {
    if (row.name !== 'route_impression') return;
    const list = grouped.get(row.session_id);
    if (list) list.push(row);
    else grouped.set(row.session_id, [row]);
  });
  const durations = new Map();
  grouped.forEach((list, sessionId) => {
    list.sort((left, right) => Date.parse(left.occurred_at) - Date.parse(right.occurred_at));
    const session = sessionsById.get(sessionId);
    list.forEach((row, index) => {
      const end = index + 1 < list.length ? list[index + 1].occurred_at : session?.last_activity;
      durations.set(row.event_id, end ? wholeSeconds(end, row.occurred_at) : 0);
    });
  });
  return durations;
};

const fact = (grain, row, session, duration) => {
  const shared = {
    grain,
    day: (grain === 'session' ? row.started_at : row.occurred_at).slice(0, 10),
    audience: AUDIENCE_LABELS[row.audience] || titleCase(row.audience),
    surface: SURFACE_LABELS[row.surface] || row.surface || '',
    arrival: ARRIVAL_LABELS[session?.arrival] || titleCase(session?.arrival),
    device: deviceLabel(grain === 'session' ? row : session),
    deviceType: deviceTypeOf(grain === 'session' ? row : session),
    country: (grain === 'session' ? row : session)?.country || '',
    city: (grain === 'session' ? row : session)?.city || '',
    duration,
  };
  if (grain === 'session') return { ...shared, timeSpent: true };
  return {
    ...shared,
    event: titleCase(row.name),
    route: row.route || '',
    game: row.game_slug || '',
    gate: row.gate ? (GATE_LABELS[row.gate] || titleCase(row.gate)) : '',
    element: row.element || '',
    source: sourceLabel(row.source),
  };
};

export const ledger = (store) => {
  const sessions = store.sessions.filter((row) => row.environment === store.environment);
  const events = store.events
    .filter((row) => row.environment === store.environment)
    .map(canonicalizeEvent);
  const bySession = new Map(sessions.map((row) => [row.session_id, row]));
  const dwell = dwellByEvent(events, bySession);
  return [
    ...sessions.map((row) => fact('session', row, row, wholeSeconds(row.last_activity, row.started_at))),
    ...events
      .filter((row) => row.name !== 'session_start')
      .map((row) => fact(
        'action',
        row,
        bySession.get(row.session_id),
        row.name === 'route_impression' ? (dwell.get(row.event_id) || 0) : 0,
      )),
  ];
};

export const scorePostedCount = (store, userId, day) => store.events.filter((row) => {
  const named = canonicalizeEvent(row);
  return named.name === 'element_click'
    && named.element === 'Score Posted'
    && named.user_id === userId
    && named.audience === 'profile'
    && named.occurred_at.slice(0, 10) === day;
}).length;
