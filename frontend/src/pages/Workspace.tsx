import {useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode} from 'react';
import {SectionCard} from '../components/Card';
import {Icon, type IconName} from '../components/Icon';
import {Layout, PageHeader} from '../components/Layout';
import {runIdPattern} from '../lib/api';
import {timestamp} from '../lib/format';
import {loadHistory, remember, restoreTimestamps, type HistoryEntry, type SavedRun} from '../lib/history';
import {Link} from '../lib/router';
import {PerformanceReport} from '../report/PerformanceReport';
import type {PriceInputs, PriceTable, ReportView} from '../types';
import {MAX_ASSETS, PriceSource, type Mode} from './PriceSource';

const sourceNames: Record<string, string> = {demo: 'Synthetic demo', coinbase: 'Coinbase', yahoo: 'Yahoo Finance'};
const symbolPresets: Record<string, string> = {yahoo: 'AAPL, MSFT, NVDA, AMZN, GOOGL, META, TSLA', coinbase: 'BTC-USD, ETH-USD, SOL-USD'};

/** The last completed weekday in New York, the default end of the price history. */
export function previousWeekday(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric'})
    .formatToParts(now);
  const part = (type: string) => Number(parts.find(p => p.type === type)!.value);
  const date = new Date(Date.UTC(part('year'), part('month') - 1, part('day') - 1));
  while ([0, 6].includes(date.getUTCDay())) date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

const yesterdayUtc = () => new Date(Date.now() - 86400000).toISOString().slice(0, 10);

/** Where a run's prices came from, in words. */
export const sourceName = (request: PriceInputs) => request.source === 'custom'
  ? 'Your file · ' + (request.data?.name ?? 'uploaded data') : sourceNames[request.source] ?? request.source;

function SavedRuns({items, onOpen}: {items: HistoryEntry[]; onOpen: (id: string) => void}) {
  return <ul id="history">{items.map(entry => {
    const created = entry.created ? new Date(entry.created) : null;
    return <li key={entry.id}>
      <button type="button" title={entry.label} onClick={() => onOpen(entry.id)}>
        <span className="history-label">{entry.label}</span>
        {created && Number.isFinite(created.getTime()) && <time dateTime={entry.created}>{timestamp.format(created)}</time>}
      </button>
    </li>;
  })}</ul>;
}

/** The shape of a report, shimmering, while a run is computed. */
function ReportSkeleton() {
  return <div className="report-skeleton" aria-hidden="true">
    <div className="skeleton-tiles">{[0, 1, 2, 3, 4].map(i => <span key={i} className="skeleton tile"/>)}</div>
    <span className="skeleton chart"/>
  </div>;
}

function EmptyReport({busy, progress}: {busy: boolean; progress: string}) {
  return <div id="empty" className={'card empty' + (busy ? ' busy' : '')} aria-busy={busy}>
    {busy ? <ReportSkeleton/> : <svg viewBox="0 0 680 200" aria-hidden="true">
      <path d="M2 40H678M2 90H678M2 140H678M2 190H678" className="grid-lines"/>
      <path d="M15 164L110 143L172 150L237 102L295 115L359 77L413 89L464 49L526 59L603 26L664 13" className="placeholder-line"/>
      <path d="M15 168L110 156L172 160L237 130L295 137L359 112L413 121L464 91L526 100L603 77L664 62" className="placeholder-benchmark"/>
    </svg>}
    <div>
      {busy
        ? <><h2>Optimizing…</h2>
          <p>{progress}</p>
          <div className="progress" aria-hidden="true"><span/></div></>
        : <><h2>No report yet</h2>
          <p>Set up a run on the left to see weights, test-period performance and the equal-weight comparison.</p></>}
    </div>
  </div>;
}

interface Props<R extends SavedRun> {
  /** The page's path, which a report link and New backtest return to. */
  route: string;
  /** The optimizer's name, as in the page title and heading. */
  name: string;
  tag: string;
  /** The optimizer's icon, the one on its card on the home page. */
  icon: IconName;
  /** One sentence under the heading. */
  summary: string;
  /** Address of the optimizer's tutorial. */
  tutorial: string;
  /** Browser storage key of this page's recent runs. Omitted, it is Basic Markowitz's, the first page. */
  historyKey?: string;
  /** The optimizer's own controls in step 2, under the dates. */
  period?: ReactNode;
  /** The optimizer's own controls in step 3. */
  model: ReactNode;
  /** A fourth step for an optimizer that takes constraints, drawn for the assets the form names now. */
  constraints?: (assets: string[]) => ReactNode;
  /** Runs the optimizer on the prices the form describes, with the page's own inputs. */
  create: (prices: PriceInputs) => Promise<R>;
  /** Fetches a saved run. */
  open: (id: string) => Promise<R>;
  /** Converts a run into what the shared report renders. */
  view: (run: R) => ReportView;
  exportCsv: (run: R) => void;
  /** The optimizer's own report section, such as its weights. */
  allocation: (run: R) => ReactNode;
  /** Status shown while a run is computed. */
  pending: string;
  /** What is happening, under “Optimizing…”. */
  progress: string;
}

/**
 * The page every optimizer shares: price data, dates and the optimizer's own inputs on the left, saved runs
 * below them, and the report on the right. An optimizer page supplies its inputs, how to run and reopen a run,
 * and how to show its weights.
 */
export function Workspace<R extends SavedRun>({route, name, tag, icon, summary, tutorial, historyKey, period, model,
    constraints, create, open, view, exportCsv, allocation, pending, progress}: Props<R>) {
  const [mode, setMode] = useState<Mode>('market');
  const [form, setForm] = useState(() => ({
    source: 'yahoo', symbols: symbolPresets.yahoo, start: '2020-01-01', end: previousWeekday()
  }));
  // An uploaded file and a linked one are kept apart: each tab shows only the data it loaded.
  const [loaded, setLoaded] = useState<{mode: Mode; table: PriceTable} | null>(null);
  const tableFor = (which: Mode) => loaded?.mode === which ? loaded.table : null;
  const table = tableFor(mode);
  const [selected, setSelected] = useState<string[]>([]);
  const [status, setStatus] = useState({message: '', error: false});
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [run, setRun] = useState<R | null>(null);
  const [reportKey, setReportKey] = useState(0);
  const [code, setCode] = useState('');
  const codeInput = useRef<HTMLInputElement>(null);
  const [history, setHistory] = useState(() => loadHistory(historyKey));
  const custom = mode !== 'market';
  const dataRange = custom && table ? {min: table.dates[0], max: table.dates.at(-1)} : {min: undefined, max: yesterdayUtc()};

  // The page's way of fetching a saved run, read when one is opened. A page that passes a new function each
  // time it renders, as an inline one is, then does not make the linked run load again.
  const fetchSaved = useRef(open);
  useEffect(() => { fetchSaved.current = open; }, [open]);

  const report = run && view(run);
  const showStatus = useCallback((message: string, error = false) => setStatus({message, error}), []);
  const update = (changes: Partial<typeof form>) => setForm(current => ({...current, ...changes}));

  const show = useCallback((data: R) => {
    setRun(data);
    setReportKey(key => key + 1);
    setCode(data.id);
    const url = new URL(route, window.location.origin);
    url.searchParams.set('run', data.id);
    window.history.replaceState(null, '', url);
    setHistory(remember(data, historyKey));
    // In the one-column layout the report sits below the whole form, so bring it into view.
    if (window.matchMedia?.('(max-width: 960px)').matches) requestAnimationFrame(() =>
      document.getElementById('result')?.scrollIntoView?.({block: 'start'}));
  }, [route, historyKey]);

  /** Runs one request at a time, so a second click while a run is in flight does nothing. */
  const exclusive = useCallback(async (waiting: string, task: () => Promise<R>, done: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    showStatus(waiting);
    try {
      show(await task());
      showStatus(done);
    } catch (error) {
      showStatus(error instanceof Error ? error.message : 'Request failed.', true);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [show, showStatus]);

  const openRun = useCallback((id: string) => {
    if (busyRef.current) return;
    const runId = id.trim().toLowerCase();
    if (!runIdPattern.test(runId)) {
      showStatus('Enter a valid run ID.', true);
      return;
    }
    exclusive('Retrieving report…', () => fetchSaved.current(runId), 'Saved report loaded.');
  }, [exclusive, showStatus]);

  useEffect(() => {
    const linked = new URLSearchParams(window.location.search).get('run');
    if (linked !== null) openRun(linked);
    restoreTimestamps(historyKey, id => fetchSaved.current(id)).then(items => { if (items) setHistory(items); }, () => {});
  }, [openRun, historyKey]);

  const changeMode = (next: Mode) => {
    setMode(next);
    if (next === 'market') update({start: '2020-01-01', end: previousWeekday()});
    else {
      const data = tableFor(next);
      if (data) update({start: data.dates[0], end: data.dates.at(-1)!});
    }
  };

  const applyTable = (next: PriceTable | null) => {
    setLoaded(next ? {mode, table: next} : null);
    setSelected(next ? next.columns.slice(0, MAX_ASSETS).map(c => c.name) : []);
    if (next) update({start: next.dates[0], end: next.dates.at(-1)!});
  };

  /** The symbols typed in the Assets box, as they are sent. */
  const typedSymbols = () => form.symbols.trim().toUpperCase().split(/[,\s]+/).filter(Boolean);

  const prices = (data: PriceTable | null): PriceInputs => {
    const dates = {start: form.start, end: form.end};
    if (!data) return {source: form.source, symbols: typedSymbols(), ...dates};
    const rows = data.dates.flatMap((date, i) => date >= form.start && date <= form.end ? [i] : []);
    const series = Object.fromEntries(selected.map(column => {
      const values = data.columns.find(c => c.name === column)!.values;
      return [column, rows.map(i => values[i])];
    }));
    return {source: 'custom', symbols: selected, ...dates, data: {name: data.name, dates: rows.map(i => data.dates[i]), series}};
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (custom && !table) {
      showStatus(mode === 'upload' ? 'Upload a price file first.' : 'Load a link first.', true);
      return;
    }
    if (custom && (selected.length < 2 || selected.length > MAX_ASSETS)) {
      showStatus('Choose 2 to 8 assets from your file.', true);
      return;
    }
    const body = prices(custom ? table : null);
    exclusive(pending, () => create(body), 'Optimization complete. Report saved.');
  };

  const field = (key: 'start' | 'end') => ({
    id: key, name: key, value: form[key],
    onChange: (event: {target: {value: string}}) => update({[key]: event.target.value})
  });
  const state = busy ? {label: 'Running…', tone: 'busy'} : run ? {label: 'Report saved', tone: 'ok'} : {label: 'Ready', tone: 'idle'};

  return <Layout title={name + ' · NM FinTech'} guide={{href: tutorial, label: 'Tutorial'}}>
    <nav className="page-nav" aria-label="Back">
      <Link className="back-link" href="/" title="Back to all optimizers"><Icon name="chevron"/>Back</Link>
    </nav>
    <PageHeader icon={icon} title={name} tag={tag}
      aside={<>
        {/* The forum is another site with no way back to a report, so it opens beside the app. */}
        <a className="btn small" href="https://nm.discourse.group/c/portfolio-optimization/5" target="_blank" rel="noopener noreferrer">
          <Icon name="info"/>Ask the forum<span className="visually-hidden"> (opens in a new tab)</span>
        </a>
        <span className={'status-chip ' + state.tone}><span className="status-dot"/>{state.label}</span>
      </>}>
      {summary}
    </PageHeader>
    <div className="workspace">
      <aside className="controls">
        <SectionCard icon="sliders" title="Run setup" level={2} className="setup">
          <form id="setup" onSubmit={submit}>
            <fieldset className="step">
              <legend><span className="step-badge">1</span>Price data</legend>
              <PriceSource mode={mode} onMode={changeMode} provider={form.source}
                onProvider={source => update({source, symbols: symbolPresets[source]})}
                symbols={form.symbols} onSymbols={symbols => update({symbols})}
                table={table} onTable={applyTable} selected={selected} onSelected={setSelected}/>
            </fieldset>
            <fieldset className="step">
              <legend><span className="step-badge">2</span>Period</legend>
              <div className="fields">
                <div><label htmlFor="start">Start date</label>
                  <input {...field('start')} type="date" required min={dataRange.min} max={form.end || dataRange.max}/></div>
                <div><label htmlFor="end">End date</label>
                  <input {...field('end')} type="date" required min={form.start || dataRange.min} max={dataRange.max}/></div>
              </div>
              {period}
            </fieldset>
            <fieldset className="step">
              <legend><span className="step-badge">3</span>Model</legend>
              {model}
            </fieldset>
            {constraints && <fieldset className="step">
              <legend><span className="step-badge">4</span>Constraints</legend>
              {constraints(custom ? (table ? selected : []) : [...new Set(typedSymbols())])}
            </fieldset>}
            <button className="btn primary block" id="run" type="submit" disabled={busy}>
              <Icon name="performance"/>{busy ? 'Running…' : 'Run optimization'}
            </button>
          </form>
          <p id="status" role="status" aria-live="polite" data-error={status.error ? '' : undefined}>{status.message}</p>
        </SectionCard>
        <details className="card saved-runs">
          <summary><Icon name="clock"/><span className="saved-title">Saved runs</span>
            {history.length > 0 && <span className="count-badge">{history.length}</span>}<Icon name="chevron" className="chevron"/></summary>
          <div className="saved-body">
          <form id="retrieve" onSubmit={event => { event.preventDefault(); openRun(code); }}>
            <label htmlFor="code">Run ID</label>
            <div className="inline-field">
              <input id="code" name="code" ref={codeInput} required pattern="[0-9a-fA-F\-]{36}" placeholder="Paste a run ID"
                value={code} onChange={event => setCode(event.target.value)}/>
              <button type="submit" className="btn" disabled={busy}>Open</button>
            </div>
          </form>
          <SavedRuns items={history} onOpen={openRun}/>
          </div>
        </details>
      </aside>
      <section className="report" aria-label="Optimization report">
        {!run && <EmptyReport busy={busy} progress={progress}/>}
        <div id="result" hidden={!run} aria-busy={busy}>
          {run && report && <PerformanceReport key={reportKey} report={report} onStatus={showStatus}
            onCopyIdFallback={() => codeInput.current?.select()} onExportCsv={() => exportCsv(run)}>
            {allocation(run)}
          </PerformanceReport>}
        </div>
      </section>
    </div>
  </Layout>;
}
