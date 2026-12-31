import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  aggregationFn_sum,
  columnGroupingFeature,
  createColumnHelper,
  createExpandedRowModel,
  createGroupedRowModel,
  createSortedRowModel,
  rowAggregationFeature,
  rowExpandingFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  sortFn_text,
  tableFeatures,
  useTable,
} from '@tanstack/react-table';
import { ACTION_FIELDS, SESSION_FIELDS, actionFacts, pivotFacts, routeViews } from './pivot.js';
import { readLedgerCache, writeLedgerCache } from './ledgerCache.js';

const measureOf = (columnId) => {
  const rest = String(columnId).replace(/^v:/, '');
  const cut = rest.lastIndexOf(':');
  return cut === -1 ? rest : rest.slice(0, cut);
};

const leavesOf = (rows, into = []) => {
  rows.forEach((row) => {
    if (row.subRows && row.subRows.length) leavesOf(row.subRows, into);
    else into.push(row);
  });
  return into;
};

const sessionAvg = {
  aggregate: ({ column, rows }) => {
    const measure = measureOf(column.id);
    let time = 0;
    let count = 0;
    let saw = false;
    leavesOf(rows).forEach((row) => {
      const values = row.original && row.original.values;
      if (!values) return;
      const spent = values[`${measure}:time`];
      const sessions = values[`${measure}:count`];
      if (spent == null || sessions == null) return;
      saw = true;
      time += Number(spent) || 0;
      count += Number(sessions) || 0;
    });
    if (!saw || count === 0) return null;
    return time / count;
  },
};

const features = tableFeatures({
  columnGroupingFeature,
  groupedRowModel: createGroupedRowModel(),
  rowExpandingFeature,
  expandedRowModel: createExpandedRowModel(),
  rowAggregationFeature,
  aggregationFns: { sum: aggregationFn_sum, blank: { aggregate: () => null }, sessionAvg },
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: {
    alphanumeric: sortFn_alphanumeric,
    basic: sortFn_basic,
    text: sortFn_text,
  },
});

const LABELS = Object.fromEntries(ACTION_FIELDS);

const fieldsFor = (grain) => (grain === 'session' ? SESSION_FIELDS : ACTION_FIELDS);

const keepFields = (grain, rows, column) => {
  const allowed = new Set(fieldsFor(grain).map(([field]) => field));
  const nextRows = rows.filter((field) => allowed.has(field));
  return {
    rows: nextRows.length ? nextRows : ['day'],
    column: allowed.has(column) ? column : '',
  };
};
const helper = createColumnHelper();

const metricLabel = (id) => {
  if (id === 'count') return 'Count';
  if (id === 'time') return 'Time spent';
  if (id === 'impressions') return 'Impressions';
  if (id === 'clicks') return 'Clicks';
  if (id === 'ctr') return 'CTR';
  if (id === 'avg') return 'Avg session time';
  if (id.startsWith('action:')) return id.slice('action:'.length);
  return id;
};

const formatMetric = (id, value) => {
  if (value == null || value === '' || Number.isNaN(Number(value))) return '-';
  if (id === 'ctr') {
    const pct = Number(value) * 100;
    const shown = Number.isInteger(Math.round(pct * 10) / 10)
      ? String(Math.round(pct * 10) / 10)
      : (Math.round(pct * 10) / 10).toFixed(1);
    return `${shown}%`;
  }
  if (id === 'avg') {
    const rounded = Math.round(Number(value) * 10) / 10;
    return rounded.toLocaleString('en-US', { maximumFractionDigits: 1 });
  }
  return Number(value).toLocaleString('en-US');
};

const move = (list, index, direction) => {
  const target = index + direction;
  if (target < 0 || target >= list.length) return list;
  const next = list.slice();
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item);
  return next;
};

const DimensionCell = ({ row, column, cell, getValue }) => {
  if (row.getIsGrouped() && row.groupingColumnId !== column.id) return null;
  if (!cell.getIsGrouped()) return getValue();
  return (
    <button
      type="button"
      className="twist"
      aria-expanded={row.getIsExpanded()}
      onClick={row.getToggleExpandedHandler()}
      style={{ paddingLeft: `${row.depth * 1.1}rem` }}
    >
      <span aria-hidden="true">{row.getIsExpanded() ? '−' : '+'}</span>
      {getValue()}
    </button>
  );
};

const metricColumn = (id, metric, header, read) => helper.accessor(read, {
  id,
  header,
  aggregationFn: metric === 'ctr' ? 'blank' : metric === 'avg' ? 'sessionAvg' : 'sum',
  sortFn: 'basic',
  enableGrouping: false,
  meta: { numeric: true, metric },
  cell: (info) => formatMetric(metric, info.getValue()),
  aggregatedCell: (info) => (metric === 'ctr' ? '-' : formatMetric(metric, info.getValue())),
  footer: () => (metric === 'ctr' || metric === 'avg' ? '-' : null),
});

const buildColumns = (fields, measures, metrics) => {
  const stubs = fields.length
    ? fields.map((field, index) => helper.accessor(field, {
      id: field,
      header: LABELS[field] || field,
      sortFn: 'alphanumeric',
      meta: index === 0 ? { stub: true } : undefined,
      cell: DimensionCell,
      footer: () => (index === 0 ? 'Total' : null),
    }))
    : [helper.display({
      id: 'all',
      header: '',
      enableSorting: false,
      enableGrouping: false,
      meta: { stub: true },
      cell: () => 'All',
      footer: () => 'Total',
    })];
  const splits = measures;
  const lone = splits.length === 1;
  const valueColumn = (metric, name) => metricColumn(
    `v:${name}:${metric}`,
    metric,
    lone ? 'Total' : name,
    (row) => (row.values ? row.values[`${name}:${metric}`] : null),
  );
  const values = (metrics || []).length < 2
    ? (metrics || []).flatMap((metric) => splits.map((name) => valueColumn(metric, name)))
    : (metrics || []).map((metric) => helper.group({
      id: `g:${metric}`,
      header: metricLabel(metric),
      columns: splits.map((name) => valueColumn(metric, name)),
    }));
  return [...stubs, ...values];
};

const sortMark = (direction) => {
  if (direction === 'asc') return '↑';
  if (direction === 'desc') return '↓';
  return '';
};

const ariaSort = (direction) => {
  if (direction === 'asc') return 'ascending';
  if (direction === 'desc') return 'descending';
  return 'none';
};

// Action values stay clicks, impressions, and ctr. A product action is an element click, not a value.
const ACTION_VALUES = [
  ['impressions', 'Impressions'],
  ['clicks', 'Clicks'],
  ['ctr', 'CTR'],
];

const Pivot = ({ facts }) => {
  const [grain, setGrain] = useState('session');
  const [rowFields, setRowFields] = useState(['day']);
  const [columnField, setColumnField] = useState('audience');
  const [metrics, setMetrics] = useState(['count']);
  const [sorting, setSorting] = useState([{ id: 'day', desc: false }]);
  const [expanded, setExpanded] = useState({});
  const usingRoutes = grain === 'session' && (rowFields.includes('route') || columnField === 'route');
  const usingElement = grain === 'action' && (rowFields.includes('element') || columnField === 'element');
  const source = useMemo(() => {
    if (grain === 'session') return usingRoutes ? routeViews(facts) : facts.filter((row) => row.grain === 'session');
    return actionFacts(facts, { element: usingElement });
  }, [facts, grain, usingRoutes, usingElement]);
  const shaped = useMemo(
    () => pivotFacts(source, rowFields, columnField, metrics),
    [source, rowFields, columnField, metrics],
  );
  const grouping = shaped.fields.length > 1 ? shaped.fields.slice(0, -1) : [];
  const columns = useMemo(
    () => buildColumns(shaped.fields, shaped.measures, metrics),
    [shaped.fields, shaped.measures, metrics],
  );
  const table = useTable({
    features,
    columns,
    data: shaped.data,
    getRowId: (row) => row.id,
    groupedColumnMode: false,
    autoResetExpanded: false,
    state: { sorting, grouping, expanded },
    onSortingChange: setSorting,
    onGroupingChange: () => {},
    onExpandedChange: setExpanded,
  });
  const shelfKey = `${grain}|${rowFields.join('|')}|${columnField}|${metrics.join('|')}`;
  useEffect(() => {
    setExpanded({});
    setSorting(shaped.fields.includes('day') ? [{ id: 'day', desc: false }] : []);
  }, [shelfKey, shaped.fields]);
  const noun = grain === 'session'
    ? (usingRoutes
      ? (source.length === 1 ? 'route view' : 'route views')
      : (source.length === 1 ? 'session' : 'sessions'))
    : (source.length === 1 ? 'action' : 'actions');
  const metricPool = grain === 'session'
    ? [['count', 'Count'], ['time', 'Time spent'], ['avg', 'Avg session time']]
    : ACTION_VALUES;
  const fields = fieldsFor(grain);
  const pool = fields.filter(([id]) => !rowFields.includes(id) && id !== columnField);

  return (
    <>
      <div className="shelves">
        <div className="shelf" role="group" aria-label="Source">
          <span className="kicker">Source</span>
          {[['session', 'Sessions'], ['action', 'Actions']].map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={grain === id ? 'chip on' : 'chip'}
              aria-pressed={grain === id}
              onClick={() => {
                const next = keepFields(id, rowFields, columnField);
                setGrain(id);
                setRowFields(next.rows);
                setColumnField(next.column);
                setMetrics(id === 'session' ? ['count'] : []);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="shelf" role="group" aria-label="Rows">
          <span className="kicker">Rows</span>
          {rowFields.map((id, index) => (
            <span className="token" key={id}>
              {LABELS[id]}
              {rowFields.length > 1 ? (
                <>
                  <button type="button" className="nudge" aria-label={`Move ${LABELS[id]} earlier`} disabled={index === 0} onClick={() => setRowFields((current) => move(current, index, -1))}>↑</button>
                  <button type="button" className="nudge" aria-label={`Move ${LABELS[id]} later`} disabled={index === rowFields.length - 1} onClick={() => setRowFields((current) => move(current, index, 1))}>↓</button>
                </>
              ) : null}
              <button type="button" className="nudge" aria-label={`Remove ${LABELS[id]}`} onClick={() => setRowFields((current) => current.filter((field) => field !== id))}>×</button>
            </span>
          ))}
          {pool.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="chip"
              onClick={() => {
                setColumnField((current) => (current === id ? '' : current));
                setRowFields((current) => (current.includes(id) ? current : [...current, id]));
              }}
            >
              {label}
            </button>
          ))}
          {shaped.fields.length > 1 && shaped.data.length ? (
            <button type="button" className="chip" onClick={table.getToggleAllRowsExpandedHandler()}>
              {table.getIsAllRowsExpanded() ? 'Close' : 'Open'}
            </button>
          ) : null}
        </div>
        <div className="shelf" role="group" aria-label="Columns">
          <span className="kicker">Columns</span>
          <button type="button" className={columnField ? 'chip' : 'chip on'} aria-pressed={!columnField} onClick={() => setColumnField('')}>None</button>
          {fields.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={columnField === id ? 'chip on' : 'chip'}
              aria-pressed={columnField === id}
              onClick={() => {
                const next = columnField === id ? '' : id;
                setColumnField(next);
                if (next) setRowFields((current) => current.filter((field) => field !== next));
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="shelf" role="group" aria-label="Values">
          <span className="kicker">Values</span>
          {metrics.map((id) => (
            <span className="token" key={id}>
              {metricLabel(id)}
              <button type="button" className="nudge" aria-label={`Remove ${metricLabel(id)}`} onClick={() => setMetrics((current) => current.filter((metric) => metric !== id))}>×</button>
            </span>
          ))}
          {metricPool.filter(([id]) => !metrics.includes(id)).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="chip"
              onClick={() => setMetrics((current) => (current.includes(id) ? current : [...current, id]))}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="caption mono">{source.length.toLocaleString('en-US')} {noun}</p>
      {shaped.overflow ? <p className="caption">Other holds the smaller columns.</p> : null}
      {shaped.data.length ? (
        <div className="pivot-wrap">
          <table>
            <thead>
              {table.getHeaderGroups().map((group) => (
                <tr key={group.id}>
                  {group.headers.map((header) => {
                    const numeric = !!header.column.columnDef.meta?.numeric;
                    const direction = header.column.getIsSorted();
                    const stub = !!header.column.columnDef.meta?.stub;
                    const groupLabel = header.colSpan > 1;
                    return (
                      <th
                        key={header.id}
                        colSpan={header.colSpan}
                        className={numeric ? 'num' : groupLabel ? 'band' : stub ? 'stub' : ''}
                        aria-sort={header.column.getCanSort() ? ariaSort(direction) : undefined}
                      >
                        {header.isPlaceholder ? null : (
                          <button type="button" className="sort" onClick={header.column.getToggleSortingHandler()}>
                            <table.FlexRender header={header} />
                            {direction ? <span className="mark">{sortMark(direction)}</span> : null}
                          </button>
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((row) => (
                <tr key={row.id} className={row.getIsGrouped() ? 'group' : ''}>
                  {row.getAllCells().map((cell) => {
                    const numeric = !!cell.column.columnDef.meta?.numeric;
                    const raw = numeric ? Number(cell.getValue()) || 0 : null;
                    const stub = !!cell.column.columnDef.meta?.stub;
                    return (
                      <td key={cell.id} className={numeric ? `num${raw ? '' : ' zero'}` : stub ? 'stub' : ''}>
                        <table.FlexRender cell={cell} />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
            <tfoot>
              {table.getFooterGroups().slice(0, 1).map((group) => (
                <tr key={group.id}>
                  {group.headers.map((footer) => {
                    const numeric = !!footer.column.columnDef.meta?.numeric;
                    const stub = !!footer.column.columnDef.meta?.stub;
                    return (
                      <td key={footer.id} colSpan={footer.colSpan} className={numeric ? 'num' : stub ? 'stub' : ''}>
                        {footer.isPlaceholder ? null : <table.FlexRender footer={footer} />}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tfoot>
          </table>
        </div>
      ) : <p className="empty">No data yet.</p>}
    </>
  );
};

const App = () => {
  const [facts, setFacts] = useState(() => readLedgerCache(typeof sessionStorage === 'undefined' ? null : sessionStorage));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    fetch(`${location.origin}/api/ledger`, { credentials: 'same-origin' })
      .then((response) => {
        if (!response.ok) throw new Error('ledger');
        return response.json();
      })
      .then((rows) => {
        const next = Array.isArray(rows) ? rows : [];
        writeLedgerCache(typeof sessionStorage === 'undefined' ? null : sessionStorage, next);
        if (!gone) setFacts(next);
      })
      .catch(() => {
        if (!gone && !facts) setFailed(true);
      });
    return () => { gone = true; };
  }, []);
  if (failed) return <p className="empty">The ledger could not be loaded.</p>;
  if (!facts) return <p className="empty">Counting…</p>;
  return <Pivot facts={facts} />;
};

class Boundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    console.error(error);
  }

  render() {
    if (this.state.error) return <p className="empty">The ledger could not be drawn.</p>;
    return this.props.children;
  }
}

const mount = document.getElementById('ledger');
if (mount) createRoot(mount).render(<Boundary><App /></Boundary>);
