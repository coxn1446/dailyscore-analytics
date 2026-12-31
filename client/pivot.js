export const SESSION_FIELDS = [
  ['day', 'Day'],
  ['audience', 'Audience'],
  ['surface', 'Surface'],
  ['arrival', 'Arrival'],
  ['device', 'Device'],
  ['deviceType', 'Device Type'],
  ['country', 'Country'],
  ['city', 'City'],
  ['route', 'Route'],
];

export const ACTION_FIELDS = [
  ['day', 'Day'],
  ['audience', 'Audience'],
  ['surface', 'Surface'],
  ['arrival', 'Arrival'],
  ['event', 'Action'],
  ['element', 'Element'],
  ['route', 'Route'],
  ['game', 'Game'],
  ['gate', 'Gate'],
  ['source', 'Source'],
  ['device', 'Device'],
  ['deviceType', 'Device Type'],
  ['country', 'Country'],
  ['city', 'City'],
];

export const PIVOT_COLUMN_CAP = 8;

const BLANK = '—';

const shown = (value) => {
  const text = value == null ? '' : String(value).trim();
  return text || BLANK;
};

const cellKey = (column, metric) => `${column}:${metric}`;

const addCell = (bucket, column, metric, amount) => {
  const key = cellKey(column, metric);
  if (amount == null) return;
  const current = bucket.values[key];
  bucket.values[key] = (current == null ? 0 : current) + amount;
};

const IMPRESSIONS = new Set(['Element Impression', 'Route Impression', 'Screen View']);

const RATIOS = {
  ctr: ['clicks', 'impressions'],
  avg: ['time', 'count'],
};

// The actions shelf offers clicks, impressions, and ctr. Do not add an event name as a value.

const contribution = (metric, row) => {
  if (metric === 'count') return row.grain === 'action' ? null : 1;
  if (metric === 'time') return row.timeSpent === true ? (Number(row.duration) || 0) : null;
  if (metric === 'impressions') {
    if (!row.event) return null;
    return IMPRESSIONS.has(row.event) ? 1 : 0;
  }
  if (metric === 'clicks') {
    if (!row.event) return null;
    return row.event === 'Element Click' ? 1 : 0;
  }
  if (typeof metric === 'string' && metric.startsWith('action:')) {
    if (!row.event) return null;
    return row.event === metric.slice('action:'.length) ? 1 : 0;
  }
  return null;
};

const finishRatios = (bucket, columns, metrics) => {
  Object.entries(RATIOS).forEach(([metric, [numerator, denominator]]) => {
    if (!metrics.includes(metric)) return;
    columns.forEach((column) => {
      const over = bucket.values[cellKey(column, numerator)];
      const under = bucket.values[cellKey(column, denominator)];
      if (over == null || under == null || under === 0) {
        bucket.values[cellKey(column, metric)] = null;
        return;
      }
      bucket.values[cellKey(column, metric)] = over / under;
    });
  });
};

export const routeViews = (facts) => facts
  .filter((row) => row.grain === 'action' && (row.event === 'Route Impression' || row.event === 'Screen View'))
  .map((row) => ({ ...row, grain: 'session', timeSpent: true }));

export const actionFacts = (facts, { element = false } = {}) => facts.filter((row) => {
  if (row.grain !== 'action') return false;
  if (element && (row.event === 'Route Impression' || row.event === 'Screen View')) return false;
  return true;
});

export const pivotFacts = (rows, rowFields, columnField, metrics = []) => {
  const column = columnField || '';
  const fields = (rowFields || []).filter((field) => field && field !== column);
  const tally = new Map();
  if (column) {
    rows.forEach((row) => {
      const name = shown(row[column]);
      tally.set(name, (tally.get(name) || 0) + 1);
    });
  }
  const ranked = [...tally.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]));
  const kept = ranked.slice(0, PIVOT_COLUMN_CAP).map(([name]) => name).sort((left, right) => left.localeCompare(right));
  const overflowNames = ranked.slice(PIVOT_COLUMN_CAP).map(([name]) => name);
  const overflowSet = new Set(overflowNames);
  const names = overflowNames.length ? [...kept, 'Other'] : kept;
  const measureNames = [...names, 'Total'];
  const tallied = metrics.filter((metric) => !RATIOS[metric]);
  Object.entries(RATIOS).forEach(([metric, parts]) => {
    if (!metrics.includes(metric)) return;
    parts.forEach((part) => {
      if (!tallied.includes(part)) tallied.push(part);
    });
  });
  const buckets = new Map();
  rows.forEach((row) => {
    const labels = fields.map((field) => shown(row[field]));
    const key = labels.join('\u0000') || 'all';
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { id: key, total: 0, duration: 0, counts: {}, values: {} };
      fields.forEach((field, index) => { bucket[field] = labels[index]; });
      names.forEach((name) => { bucket.counts[name] = 0; });
      measureNames.forEach((name) => {
        tallied.forEach((metric) => {
          bucket.values[cellKey(name, metric)] = null;
        });
      });
      buckets.set(key, bucket);
    }
    bucket.total += 1;
    bucket.duration += Number(row.duration) || 0;
    const targets = ['Total'];
    if (column) {
      const name = shown(row[column]);
      const slot = overflowSet.has(name) ? 'Other' : name;
      bucket.counts[slot] += 1;
      targets.push(slot);
    }
    tallied.forEach((metric) => {
      const amount = contribution(metric, row);
      targets.forEach((slot) => addCell(bucket, slot, metric, amount));
    });
  });
  buckets.forEach((bucket) => finishRatios(bucket, measureNames, metrics));
  const data = [...buckets.values()];
  if (fields.length) {
    data.sort((left, right) => {
      for (const field of fields) {
        const cmp = String(left[field]).localeCompare(String(right[field]));
        if (cmp) return cmp;
      }
      return 0;
    });
  }
  return {
    data,
    fields,
    measures: measureNames,
    overflow: overflowNames.length,
  };
};
