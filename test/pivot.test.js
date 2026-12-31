import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { actionFacts, pivotFacts, routeViews } from '../client/pivot.js';

describe('pivot', () => {
  test('counts a column split', () => {
    const { data, measures } = pivotFacts([
      { day: '2026-12-07', audience: 'Guest' },
      { day: '2026-12-07', audience: 'Guest' },
      { day: '2026-12-07', audience: 'Profile' },
      { day: '2026-12-08', audience: 'Guest' },
    ], ['day'], 'audience');
    assert.deepEqual(measures, ['Guest', 'Profile', 'Total']);
    const first = data.find((row) => row.day === '2026-12-07');
    assert.equal(first.counts.Guest, 2);
    assert.equal(first.counts.Profile, 1);
    assert.equal(first.total, 3);
  });

  test('blank values share one column and the tail folds into Other', () => {
    const rows = [];
    for (let index = 0; index < 9; index += 1) rows.push({ route: `/r/${index}`, audience: '' });
    const { measures, overflow, data } = pivotFacts(rows, ['audience'], 'route');
    assert.equal(overflow, 1);
    assert.equal(measures.includes('Other'), true);
    assert.equal(measures.at(-1), 'Total');
    assert.equal(data[0].audience, '—');
    assert.equal(data[0].counts.Other, 1);
    assert.equal(data[0].total, 9);
  });

  test('an empty row shelf is one total', () => {
    const { data, fields, measures } = pivotFacts([
      { audience: 'Guest' },
      { audience: 'Guest' },
    ], [], '');
    assert.deepEqual(fields, []);
    assert.deepEqual(measures, ['Total']);
    assert.equal(data.length, 1);
    assert.equal(data[0].total, 2);
  });

  test('duration sums beside the count', () => {
    const { data } = pivotFacts([
      { day: '2026-12-08', audience: 'Guest', duration: 45 },
      { day: '2026-12-08', audience: 'Guest', duration: 75 },
      { day: '2026-12-08', audience: 'Profile', duration: 0 },
    ], ['day'], 'audience');
    const row = data.find((item) => item.day === '2026-12-08');
    assert.equal(row.total, 3);
    assert.equal(row.counts.Guest, 2);
    assert.equal(row.duration, 120);
  });

  test('days sort oldest first', () => {
    const { data } = pivotFacts([
      { day: '2026-12-09', audience: 'Guest' },
      { day: '2026-12-07', audience: 'Profile' },
      { day: '2026-12-08', audience: 'Guest' },
    ], ['day'], '');
    assert.deepEqual(data.map((row) => row.day), ['2026-12-07', '2026-12-08', '2026-12-09']);
  });

  test('an action count, CTR, and a dash when the metric does not apply', () => {
    const { data } = pivotFacts([
      { day: '2026-12-08', event: 'Element Impression', grain: 'action' },
      { day: '2026-12-08', event: 'Element Click', grain: 'action' },
      { day: '2026-12-08', event: 'Score Posted', grain: 'action' },
      { day: '2026-12-07', grain: 'session', duration: 30 },
    ], ['day'], '', ['action:Score Posted', 'impressions', 'clicks', 'ctr', 'time']);
    const later = data.find((row) => row.day === '2026-12-08');
    const earlier = data.find((row) => row.day === '2026-12-07');
    assert.equal(later.values['Total:action:Score Posted'], 1);
    assert.equal(later.values['Total:impressions'], 1);
    assert.equal(later.values['Total:clicks'], 1);
    assert.equal(later.values['Total:ctr'], 1);
    assert.equal(later.values['Total:time'], null);
    assert.equal(earlier.values['Total:impressions'], null);
    assert.equal(earlier.values['Total:ctr'], null);
    assert.equal(earlier.values['Total:time'], null);
  });

  test('a day sums session time and the average without a route', () => {
    const { data } = pivotFacts([
      { day: '2026-12-07', grain: 'session', timeSpent: true, duration: 45 },
      { day: '2026-12-07', grain: 'session', timeSpent: true, duration: 75 },
      { day: '2026-12-08', grain: 'session', timeSpent: true, duration: 30 },
    ], ['day'], '', ['time', 'avg']);
    const first = data.find((row) => row.day === '2026-12-07');
    const second = data.find((row) => row.day === '2026-12-08');
    assert.equal(first.values['Total:time'], 120);
    assert.equal(first.values['Total:count'], 2);
    assert.equal(first.values['Total:avg'], 60);
    assert.equal(second.values['Total:avg'], 30);
  });

  test('a route view is an impression and a submission is a click', () => {
    const { data } = pivotFacts([
      { day: '2026-12-08', route: '/', event: 'Route Impression', grain: 'action' },
      { day: '2026-12-08', route: '/', event: 'Screen View', grain: 'action' },
      { day: '2026-12-08', route: '/', event: 'Element Impression', element: 'Copy', grain: 'action' },
      { day: '2026-12-08', route: '/board', event: 'Element Click', element: 'Bug Submission', grain: 'action' },
    ], ['route'], '', ['impressions', 'clicks', 'ctr']);
    const home = data.find((row) => row.route === '/');
    const board = data.find((row) => row.route === '/board');
    assert.equal(home.values['Total:impressions'], 3);
    assert.equal(home.values['Total:clicks'], 0);
    assert.equal(home.values['Total:ctr'], 0);
    assert.equal(board.values['Total:clicks'], 1);
    assert.equal(board.values['Total:ctr'], null);
  });

  test('route views stand in for sessions, and element rows skip them', () => {
    const facts = [
      { grain: 'session', day: '2026-12-07', duration: 10 },
      { grain: 'action', event: 'Route Impression', route: '/', duration: 45 },
      { grain: 'action', event: 'Element Click', element: 'Bug Submission', route: '/' },
    ];
    assert.equal(routeViews(facts)[0].timeSpent, true);
    assert.equal(routeViews(facts)[0].grain, 'session');
    assert.equal(actionFacts(facts).length, 2);
    assert.equal(actionFacts(facts, { element: true }).length, 1);
    assert.equal(actionFacts(facts, { element: true })[0].element, 'Bug Submission');
  });

  test('route dwell is time spent only when the row is marked', () => {
    const { data } = pivotFacts([
      { day: '2026-12-07', route: '/', grain: 'session', timeSpent: true, duration: 45 },
      { day: '2026-12-07', route: '/board', grain: 'session', timeSpent: true, duration: 75 },
    ], ['route'], '', ['count', 'time']);
    const home = data.find((row) => row.route === '/');
    assert.equal(home.values['Total:count'], 1);
    assert.equal(home.values['Total:time'], 45);
    assert.equal(data.map((row) => row.route).join(','), '/,/board');
  });

  test('groups sessions by device type', () => {
    const { data, measures } = pivotFacts([
      { day: '2026-12-07', deviceType: 'Mobile' },
      { day: '2026-12-07', deviceType: 'Mobile' },
      { day: '2026-12-07', deviceType: 'Desktop' },
      { day: '2026-12-07', deviceType: 'Tablet' },
    ], ['day'], 'deviceType');
    assert.deepEqual(measures, ['Desktop', 'Mobile', 'Tablet', 'Total']);
    assert.equal(data[0].counts.Mobile, 2);
    assert.equal(data[0].counts.Desktop, 1);
    assert.equal(data[0].counts.Tablet, 1);
    assert.equal(data[0].total, 4);
  });

  test('a column field is not also a row', () => {
    const { fields, data } = pivotFacts([
      { day: '2026-12-07', surface: 'iOS app' },
    ], ['day', 'surface'], 'surface');
    assert.deepEqual(fields, ['day']);
    assert.equal(data[0].counts['iOS app'], 1);
    assert.equal(data[0].total, 1);
  });
});
