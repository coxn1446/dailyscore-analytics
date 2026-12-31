import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { ACTION_FIELDS, SESSION_FIELDS } from '../client/pivot.js';
import { collect, createStore, deviceTypeOf, ledger, report, scorePostedCount } from '../src/store.js';
import { createServer, dashboardPassword, passwordMatches } from '../src/server.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const GUEST = '11111111-1111-4111-8111-111111111111';
const READER = '22222222-2222-4222-8222-222222222222';

const base = (extra) => ({
  client_id: GUEST,
  surface: 'mobile_site',
  route: '/',
  ...extra,
});

describe('fixture', () => {
  test('a guest paste that is left is one mobile session and not a score', () => {
    const store = createStore({ environment: 'prod' });
    assert.equal(collect(store, base({
      event: 'screen_view',
      occurred_at: '2026-12-07T15:00:00.000Z',
    })).status, 204);
    assert.equal(collect(store, base({
      event: 'paste_abandoned',
      occurred_at: '2026-12-07T15:01:00.000Z',
    })).status, 204);
    assert.equal(store.sessions.length, 1);
    assert.equal(store.sessions[0].surface, 'mobile_site');
    assert.equal(store.events.filter((row) => row.element === 'Paste Abandoned').length, 1);
    assert.equal(store.events.find((row) => row.element === 'Paste Abandoned').audience, 'guest');
    assert.equal(JSON.stringify(store).includes('Wordle'), false);
  });

  test('registration stitches the account number and leaves the guest audience in place', () => {
    const store = createStore({ environment: 'prod' });
    collect(store, base({ event: 'screen_view', occurred_at: '2026-12-07T15:00:00.000Z' }));
    collect(store, base({ event: 'paste_abandoned', occurred_at: '2026-12-07T15:01:00.000Z' }));
    collect(store, base({
      event: 'profile_created',
      user_id: 7,
      has_handle: true,
      route: '/register',
      occurred_at: '2026-12-07T16:00:00.000Z',
    }));
    collect(store, base({
      event: 'score_posted',
      user_id: 7,
      has_handle: true,
      score_id: 42,
      surface: 'desktop_site',
      occurred_at: '2026-12-07T16:01:00.000Z',
    }));
    assert.equal(store.clients[0].user_id, 7);
    const abandoned = store.events.find((row) => row.element === 'Paste Abandoned');
    assert.equal(abandoned.user_id, 7);
    assert.equal(abandoned.audience, 'guest');
    assert.equal(store.events.find((row) => row.element === 'Profile Created').audience, 'profile');
    const clicks = report(store).actions.find((row) => row.key === 'element_click');
    assert.equal(clicks.guest, 1);
    assert.equal(clicks.profile, 2);
    assert.equal(JSON.stringify(store).includes('raw_paste'), false);
  });

  test('a profile score on the desktop site points at the new score id', () => {
    const store = createStore({ environment: 'prod' });
    collect(store, {
      client_id: READER,
      event: 'score_posted',
      user_id: 8,
      has_handle: true,
      score_id: 5,
      surface: 'desktop_site',
      route: '/',
      occurred_at: '2026-12-07T18:00:00.000Z',
    });
    assert.equal(scorePostedCount(store, 8, '2026-12-07'), 1);
    assert.equal(store.events.find((row) => row.element === 'Score Posted').score_id, 5);
    assert.equal(store.events.find((row) => row.element === 'Score Posted').audience, 'profile');
  });

  test('a partner score keeps the requesting site as Source', () => {
    const store = createStore({ environment: 'prod' });
    assert.equal(collect(store, {
      client_id: READER,
      event: 'element_click',
      element: 'Score Posted',
      user_id: 8,
      has_handle: true,
      score_id: 11,
      game_slug: 'factoroid',
      surface: 'partner',
      source: 'localhost:4173',
      route: '/api/oauth/scores',
      occurred_at: '2026-12-07T18:05:00.000Z',
    }).status, 204);
    const posted = ledger(store).find((row) => row.element === 'Score Posted');
    assert.equal(posted.source, 'localhost:4173');
    assert.equal(posted.surface, 'partner site');
    assert.equal(collect(store, {
      client_id: READER,
      event: 'element_click',
      element: 'Score Posted',
      user_id: 8,
      has_handle: true,
      score_id: 12,
      surface: 'desktop_site',
      source: 'https://factoroid.io',
      occurred_at: '2026-12-07T18:06:00.000Z',
    }).status, 400);
  });

  test('a push open during startup becomes that session arrival', () => {
    const store = createStore({ environment: 'prod' });
    collect(store, {
      client_id: READER,
      event: 'screen_view',
      surface: 'ios_app',
      route: '/',
      user_id: 8,
      has_handle: true,
      occurred_at: '2026-12-07T18:00:00.000Z',
    });
    collect(store, {
      client_id: READER,
      event: 'screen_view',
      surface: 'ios_app',
      route: '/post/42',
      arrival: 'push',
      arrival_path: '/post/42',
      user_id: 8,
      has_handle: true,
      occurred_at: '2026-12-07T18:00:01.000Z',
    });
    assert.equal(store.sessions.length, 1);
    assert.equal(store.sessions[0].arrival, 'push');
    assert.equal(store.sessions[0].arrival_path, '/post/42');
  });

  test('an Instagram story share does not invent a referrer', () => {
    const store = createStore({ environment: 'prod' });
    collect(store, base({
      event: 'story_shared',
      referrer_host: 'instagram.com',
      occurred_at: '2026-12-07T18:00:00.000Z',
    }));
    assert.equal(store.events.filter((row) => row.name === 'story_shared').length, 1);
    assert.equal(store.sessions[0].referrer_host, null);
    assert.equal(store.sessions[0].arrival, 'direct');
    assert.equal(JSON.stringify(store).includes('instagram'), false);
  });

  test('a like that never becomes a profile is a roadblock', () => {
    const store = createStore({ environment: 'prod' });
    collect(store, base({
      event: 'gate_hit',
      gate: 'like',
      route: '/',
      occurred_at: '2026-12-07T18:00:00.000Z',
    }));
    const like = report(store).roadblocks.gates.find((row) => row.gate === 'like');
    assert.equal(like.stopped, 1);
    assert.equal(like.converted, 0);
    assert.equal(store.events.find((row) => row.element === 'Gate Hit').audience, 'guest');
    assert.equal(store.events.find((row) => row.element === 'Gate Hit').gate, 'like');
  });

  test('sessions follow the 30 minute rule and the iOS background rule', () => {
    const web = createStore();
    const client = { client_id: GUEST, surface: 'mobile_site', route: '/', event: 'screen_view' };
    collect(web, { ...client, occurred_at: '2026-12-07T23:59:00.000Z' });
    collect(web, { ...client, occurred_at: '2026-12-08T00:01:00.000Z' });
    assert.equal(web.sessions.length, 1);
    collect(web, { ...client, occurred_at: '2026-12-08T00:31:01.000Z' });
    assert.equal(web.sessions.length, 2);

    const phone = createStore();
    collect(phone, {
      client_id: READER,
      event: 'screen_view',
      surface: 'ios_app',
      route: '/',
      occurred_at: '2026-12-07T18:00:00.000Z',
    });
    collect(phone, {
      client_id: READER,
      event: 'screen_view',
      surface: 'ios_app',
      route: '/',
      backgrounded_at: '2026-12-07T18:29:00.000Z',
      occurred_at: '2026-12-07T18:40:00.000Z',
    });
    assert.equal(phone.sessions.length, 1);
  });

  test('engaged length and route dwell use the stored times and drop the idle gap', () => {
    const store = createStore({ environment: 'prod' });
    const web = { client_id: GUEST, surface: 'mobile_site' };
    const phone = { client_id: GUEST, surface: 'ios_app' };
    assert.equal(collect(store, { ...web, event: 'visit_ended', route: '/', occurred_at: '2026-12-08T14:00:00.000Z' }).status, 204);
    assert.equal(store.sessions.length, 0);
    collect(store, { ...web, event: 'screen_view', route: '/', occurred_at: '2026-12-08T15:00:00.000Z' });
    collect(store, { ...web, event: 'gate_hit', gate: 'like', route: '/', occurred_at: '2026-12-08T15:00:10.000Z' });
    collect(store, { ...web, event: 'screen_view', route: '/board', occurred_at: '2026-12-08T15:00:45.000Z' });
    assert.equal(collect(store, { ...web, event: 'visit_ended', route: '/board', occurred_at: '2026-12-08T15:02:00.000Z' }).status, 204);
    assert.equal(store.sessions.length, 1);
    assert.equal(store.sessions[0].last_activity, '2026-12-08T15:02:00.000Z');
    assert.equal(store.sessions[0].ended_at, null);
    assert.equal(store.events.some((row) => row.name === 'visit_ended'), false);
    assert.equal(collect(store, { ...web, event: 'visit_ended', route: '/board', occurred_at: '2026-12-08T15:40:00.000Z' }).status, 204);
    assert.equal(store.sessions.length, 1);
    assert.equal(store.sessions[0].last_activity, '2026-12-08T15:02:00.000Z');
    assert.equal(store.sessions[0].ended_at, '2026-12-08T15:02:00.000Z');
    collect(store, { ...phone, event: 'screen_view', route: '/', occurred_at: '2026-12-08T15:41:00.000Z' });
    assert.equal(store.sessions.length, 2);
    collect(store, {
      ...phone,
      event: 'screen_view',
      route: '/profile',
      backgrounded_at: '2026-12-08T15:47:00.000Z',
      occurred_at: '2026-12-08T16:20:00.000Z',
    });
    assert.equal(store.sessions.length, 3);
    assert.equal(store.sessions[1].ended_at, '2026-12-08T15:47:00.000Z');
    assert.equal(store.sessions[1].last_activity, '2026-12-08T15:47:00.000Z');
    assert.equal(store.sessions[2].started_at, '2026-12-08T16:20:00.000Z');
    const facts = ledger(store);
    const sessions = facts.filter((row) => row.grain === 'session');
    const views = facts.filter((row) => row.event === 'Route Impression');
    const like = facts.find((row) => row.element === 'Gate Hit');
    // 15:02:00 − 15:00:00 = 120s. 15:00:45 − 15:00:00 = 45s. 15:02:00 − 15:00:45 = 75s.
    // 15:47:00 − 15:41:00 = 360s. The 15:40 and 16:20 idle gaps stay out of ended_at and dwell.
    assert.equal(sessions[0].duration, 120);
    assert.equal(sessions[0].timeSpent, true);
    assert.equal(sessions[0].event, undefined);
    assert.equal(sessions[0].route, undefined);
    assert.equal(sessions[0].game, undefined);
    assert.equal(sessions[0].gate, undefined);
    assert.equal(sessions[1].duration, 360);
    assert.equal(sessions[2].duration, 0);
    assert.deepEqual(views.map((row) => row.route), ['/', '/board', '/', '/profile']);
    assert.deepEqual(views.map((row) => row.duration), [45, 75, 360, 0]);
    assert.equal(like.event, 'Element Click');
    assert.equal(like.duration, 0);
    assert.equal(like.gate, 'Like');
    assert.equal(store.events.some((row) => row.name === 'screen_view'), false);
    assert.equal(store.events.some((row) => row.name === 'route_impression'), true);
  });

  test('a bug report is a click on Bug Submission and a stored screen view stays a route impression', () => {
    const store = createStore({ environment: 'prod' });
    assert.equal(collect(store, base({
      event: 'bug_reported',
      occurred_at: '2026-12-08T15:00:00.000Z',
    })).status, 204);
    const filed = store.events.find((row) => row.name === 'element_click');
    assert.equal(filed.element, 'Bug Submission');
    assert.equal(store.events.some((row) => row.name === 'bug_reported'), false);
    store.sessions[0].last_activity = '2026-12-08T15:01:00.000Z';
    store.events.push({
      event_id: 'legacy-view',
      session_id: store.sessions[0].session_id,
      name: 'screen_view',
      occurred_at: '2026-12-08T15:00:30.000Z',
      route: '/board',
      audience: 'guest',
      surface: 'mobile_site',
      environment: 'prod',
    });
    store.events.push({
      event_id: 'legacy-bug',
      session_id: store.sessions[0].session_id,
      name: 'bug_reported',
      occurred_at: '2026-12-08T15:00:40.000Z',
      route: '/',
      audience: 'guest',
      surface: 'mobile_site',
      environment: 'prod',
    });
    const facts = ledger(store);
    const board = facts.find((row) => row.event === 'Route Impression' && row.route === '/board');
    const bugs = facts.filter((row) => row.element === 'Bug Submission');
    assert.equal(board.duration, 30);
    assert.equal(bugs.length, 2);
    assert.equal(bugs.every((row) => row.event === 'Element Click'), true);
  });

  test('named product actions are clicks on an element', () => {
    const store = createStore({ environment: 'prod' });
    const cases = [
      ['caption_unblurred', 'Caption Unblurred', { score_id: 3, game_slug: 'wordle' }],
      ['comment_posted', 'Comment Posted', { score_id: 3, comment_id: 4 }],
      ['friend_accepted', 'Friend Accepted', { friendship_id: 5 }],
      ['friend_requested', 'Friend Requested', { friendship_id: 6 }],
      ['game_opened', 'Game Opened', { game_slug: 'wordle' }],
      ['games_saved', 'Games Saved', {}],
      ['gate_hit', 'Gate Hit', { gate: 'like' }],
      ['guest_score_filed', 'Guest Score Filled', { game_slug: 'wordle' }],
      ['paste_abandoned', 'Paste Abandoned', {}],
      ['profile_created', 'Profile Created', { user_id: 7, has_handle: true }],
      ['score_deleted', 'Score Deleted', { score_id: 3, user_id: 7, has_handle: true }],
      ['score_liked', 'Score Liked', { score_id: 3, user_id: 7, has_handle: true }],
      ['score_posted', 'Score Posted', { score_id: 3, user_id: 7, has_handle: true }],
      ['tiktok_link', 'TikTok', {}],
      ['game_requested', 'Request a game', {}],
    ];
    cases.forEach(([event, , extra], index) => {
      const minute = String(index).padStart(2, '0');
      assert.equal(collect(store, base({
        event,
        ...extra,
        occurred_at: `2026-12-08T15:${minute}:00.000Z`,
      })).status, 204, event);
    });
    assert.deepEqual(
      store.events.filter((row) => row.name !== 'session_start').map((row) => row.element),
      cases.map(([, element]) => element),
    );
    assert.equal(store.events.some((row) => cases.some(([event]) => row.name === event)), false);
    assert.equal(store.events.find((row) => row.element === 'Gate Hit').gate, 'like');
    assert.equal(collect(store, base({ event: 'score_posted', user_id: 7, has_handle: true })).status, 400);
    assert.equal(collect(store, base({ event: 'gate_hit' })).status, 400);
    assert.equal(collect(store, base({ event: 'profile_created', user_id: 7, has_handle: false })).status, 400);
    store.events.push({
      event_id: 'legacy-post',
      session_id: store.sessions[0].session_id,
      name: 'score_posted',
      element: null,
      score_id: 9,
      occurred_at: '2026-12-08T15:20:00.000Z',
      route: '/',
      audience: 'profile',
      user_id: 7,
      surface: 'mobile_site',
      environment: 'prod',
    });
    const posted = ledger(store).filter((row) => row.element === 'Score Posted');
    assert.equal(posted.length, 2);
    assert.equal(posted.every((row) => row.event === 'Element Click'), true);
  });

  test('tiktok and caption events count as actions', () => {
    const store = createStore({ environment: 'prod' });
    const names = ['tiktok_link', 'caption_added', 'caption_edited', 'caption_unblurred'];
    names.forEach((event) => {
      assert.equal(collect(store, base({
        event,
        score_id: event === 'tiktok_link' ? undefined : 3,
        game_slug: event === 'tiktok_link' ? undefined : 'krillion',
        occurred_at: '2026-12-11T15:00:00.000Z',
      })).status, 204);
    });
    const facts = ledger(store).filter((row) => row.grain === 'action');
    assert.deepEqual(facts.map((row) => row.element).sort(), ['Caption Added', 'Caption Edited', 'Caption Unblurred', 'TikTok']);
    assert.equal(facts.every((row) => row.event === 'Element Click'), true);
    const reportNames = report(store).actions.map((row) => row.key);
    assert.equal(reportNames.includes('element_click'), true);
    assert.equal(reportNames.includes('caption_added'), false);
    assert.equal(reportNames.includes('caption_edited'), false);
    assert.equal(reportNames.includes('tiktok_link'), false);
    assert.equal(reportNames.includes('caption_unblurred'), false);
  });

  test('sessions pivot the session columns and an unknown event is refused', () => {
    assert.deepEqual(SESSION_FIELDS.map(([id]) => id), ['day', 'audience', 'surface', 'arrival', 'device', 'deviceType', 'country', 'city', 'route']);
    const actions = ACTION_FIELDS.map(([id]) => id);
    ['event', 'game', 'gate', 'element', 'source'].forEach((id) => {
      assert.equal(SESSION_FIELDS.some(([field]) => field === id), false);
      assert.equal(actions.includes(id), true);
    });
    assert.equal(actions.includes('route'), true);
    assert.equal(SESSION_FIELDS.some(([field]) => field === 'route'), true);
    assert.equal(SESSION_FIELDS.some(([field]) => field === 'deviceType'), true);
    assert.equal(actions.includes('deviceType'), true);
    const store = createStore();
    assert.equal(collect(store, base({ event: 'element_click', occurred_at: '2026-12-08T15:00:00.000Z' })).status, 400);
    assert.equal(collect(store, base({
      event: 'element_click',
      element: 'Copy score',
      game_slug: 'wordle',
      score_id: 42,
      occurred_at: '2026-12-08T15:00:00.000Z',
    })).status, 204);
    const copied = store.events.find((row) => row.name === 'element_click');
    assert.equal(copied.element, 'Copy score');
    assert.equal(copied.score_id, 42);
    assert.equal(copied.game_slug, 'wordle');
    const fact = ledger(store).find((row) => row.event === 'Element Click');
    assert.equal(fact.element, 'Copy score');
    assert.equal(collect(store, base({ event: 'not_an_event', occurred_at: '2026-12-08T15:00:00.000Z' })).status, 400);
    assert.equal(store.events.some((row) => row.name === 'not_an_event'), false);
    assert.equal(store.events.some((row) => row.name === 'element_click'), true);
  });

  test('measure signs in from either basic-auth field, and production has no default', () => {
    const header = (value) => `Basic ${Buffer.from(value).toString('base64')}`;
    assert.equal(passwordMatches(header(':measure'), 'measure'), true);
    assert.equal(passwordMatches(header('measure:'), 'measure'), true);
    assert.equal(passwordMatches(header('measure:measure'), 'measure'), true);
    assert.equal(passwordMatches(header('other:nope'), 'measure'), false);
    assert.equal(dashboardPassword({ NODE_ENV: 'development' }), 'lJfoxYiwG723FM7hYGJ1csDnGbnoN5');
    assert.equal(dashboardPassword({ NODE_ENV: 'production' }), '');
    assert.equal(dashboardPassword({ NODE_ENV: 'production', DASHBOARD_PASSWORD: 'secret' }), 'secret');
  });

  test('the dashboard without a password is 401 and a paste body is rejected', async () => {
    const store = createStore({ environment: 'prod' });
    const server = createServer({ store, password: 'secret' });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    try {
      const denied = await fetch(`http://127.0.0.1:${port}/`);
      assert.equal(denied.status, 401);
      assert.equal(denied.headers.get('www-authenticate'), 'Basic realm="The Daily Score"');
      assert.equal(await denied.text(), '');
      const hiddenLedger = await fetch(`http://127.0.0.1:${port}/api/ledger`);
      assert.equal(hiddenLedger.status, 401);
      const preflight = await fetch(`http://127.0.0.1:${port}/collect`, { method: 'OPTIONS' });
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
      const pasted = await fetch(`http://127.0.0.1:${port}/collect`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ paste: 'Wordle 1 4/6' }),
      });
      assert.equal(pasted.status, 400);
      assert.equal(pasted.headers.get('access-control-allow-origin'), '*');
      assert.equal(store.events.length, 0);
      assert.equal(store.clients.length, 0);
      const empty = await fetch(`http://127.0.0.1:${port}/`, {
        headers: { authorization: `Basic ${Buffer.from(':secret').toString('base64')}` },
      });
      assert.equal(empty.status, 200);
      const emptyHtml = await empty.text();
      assert.match(emptyHtml, /id="ledger"/);
      assert.match(emptyHtml, /ledger\.js/);
      assert.doesNotMatch(emptyHtml, /Roadblocks/);
      assert.doesNotMatch(emptyHtml, /Arrivals/);
      assert.match(emptyHtml, /Newsreader/);
      assert.match(emptyHtml, /Analytics/);
      collect(store, base({
        event: 'gate_hit',
        gate: 'like',
        occurred_at: '2026-12-07T18:00:00.000Z',
      }));
      const factsResponse = await fetch(`http://127.0.0.1:${port}/api/ledger`, {
        headers: { authorization: `Basic ${Buffer.from(':secret').toString('base64')}` },
      });
      assert.equal(factsResponse.status, 200);
      const facts = await factsResponse.json();
      assert.equal(facts.some((row) => row.grain === 'session' && row.audience === 'Guest'), true);
      assert.equal(facts.some((row) => row.event === 'Element Click' && row.element === 'Gate Hit' && row.gate === 'Like'), true);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('device type buckets mobile, desktop, tablet, and other', () => {
    assert.equal(deviceTypeOf({ surface: 'ios_app', model: 'iPhone16,1' }), 'Mobile');
    assert.equal(deviceTypeOf({ surface: 'ios_app', model: 'iPad13,1' }), 'Tablet');
    assert.equal(deviceTypeOf({ surface: 'ios_app', operating_system: 'iPadOS' }), 'Tablet');
    assert.equal(deviceTypeOf({
      surface: 'mobile_site',
      user_agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    }), 'Mobile');
    assert.equal(deviceTypeOf({
      surface: 'desktop_site',
      user_agent: 'Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1',
    }), 'Tablet');
    assert.equal(deviceTypeOf({
      surface: 'mobile_site',
      user_agent: 'Mozilla/5.0 (Linux; Android 13; Pixel Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    }), 'Tablet');
    assert.equal(deviceTypeOf({
      surface: 'desktop_site',
      user_agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    }), 'Desktop');
    assert.equal(deviceTypeOf({
      surface: 'desktop_site',
      user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    }), 'Desktop');
    assert.equal(deviceTypeOf({ surface: 'partner' }), 'Other');
    assert.equal(deviceTypeOf({ surface: 'mobile_site' }), 'Other');
    assert.equal(deviceTypeOf(null), 'Other');

    const store = createStore({ environment: 'prod' });
    collect(store, base({
      event: 'route_impression',
      user_agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      occurred_at: '2026-12-07T15:00:00.000Z',
    }));
    const facts = ledger(store);
    assert.equal(facts.find((row) => row.grain === 'session').deviceType, 'Mobile');
    assert.equal(facts.find((row) => row.grain === 'action').deviceType, 'Mobile');
  });

  test('the schema is not granted to the product app and the copy script leaves it', () => {
    const schema = readFileSync(path.join(here, '../schema.sql'), 'utf8');
    const grants = readFileSync(path.join(here, '../grants.sql'), 'utf8');
    const executable = grants.split('\n').filter((line) => !line.trim().startsWith('--')).join('\n');
    const copy = readFileSync(path.join(here, '../../thedailyscore/scripts/copy-prod-to-qa.js'), 'utf8');
    assert.doesNotMatch(schema, /references\s+(public\.|qa\.|prod\.)?users/i);
    assert.doesNotMatch(schema, /references\s+(public\.|qa\.|prod\.)?scores/i);
    assert.match(executable, /REVOKE ALL ON SCHEMA analytics FROM PUBLIC/);
    assert.doesNotMatch(executable, /GRANT /);
    assert.doesNotMatch(copy, /\banalytics\b/);
  });
});
