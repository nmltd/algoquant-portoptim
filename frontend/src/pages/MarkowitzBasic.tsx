import {useCallback, useEffect, useRef, useState, type FormEvent} from 'react';
import {Allocation} from '../components/Allocation';
import {SectionCard} from '../components/Card';
import {Icon} from '../components/Icon';
import {DOCS_URL, Layout, PageHeader} from '../components/Layout';
import {createRun, getRun, runIdPattern, runPath} from '../lib/api';
import {saveFile, csv} from '../lib/download';
import {count, day, timestamp} from '../lib/format';
import {loadHistory, remember, restoreTimestamps, type HistoryEntry} from '../lib/history';
import {Link} from '../lib/router';
import {PerformanceReport} from '../report/PerformanceReport';
import type {PriceTable, ReportView, Run, RunRequest} from '../types';
import {MAX_ASSETS, PriceSource, type Mode} from './PriceSource';

const ROUTE = '/markowitz/basic';
const sourceNames: Record<string, string> = {demo: 'Synthetic demo', coinbase: 'Coinbase', yahoo: 'Yahoo Finance'};
const symbolPresets: Record<string, string> = {yahoo: 'AAPL, MSFT, NVDA, AMZN, GOOGL, META, TSLA', coinbase: 'BTC-USD, ETH-USD, SOL-USD'};
const riskPresets: [string, string][] = [['1', 'Aggressive'], ['10', 'Balanced'], ['100', 'Cautious']];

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
const sourceName = (run: Run) => run.request.source === 'custom'
  ? 'Your file · ' + (run.request.data?.name ?? 'uploaded data') : sourceNames[run.request.source] ?? run.request.source;

/** Converts a saved run into the optimizer-neutral shape the shared report renders. */
function reportView(run: Run): ReportView {
  const url = new URL(ROUTE, window.location.origin);
  url.searchParams.set('run', run.id);
  // The JSON download adds the analysis under its own name, so the snapshot is the run alone.
  const {performance, ...saved} = run;
  return {
    id: run.id, created: run.created, url: url.href, route: ROUTE, snapshot: saved,
    analysisUrl: runPath(run.id) + '/performance', analysis: performance,
    title: 'Basic Markowitz · ' + run.request.symbols.join(', '),
    description: 'Weights were fitted on ' + day(run.firstDate) + ' – ' + day(run.trainingEnd) + ' (' + count(run.trainingReturns)
      + ' returns), then tested on the next ' + count(run.testReturns) + ' returns to ' + day(run.lastDate)
      + ' against an equal-weight portfolio.',
    facts: [
      {label: 'Data', value: sourceName(run), note: run.request.symbols.length + ' assets'},
      {label: 'Fit window', value: day(run.firstDate) + ' – ' + day(run.trainingEnd), note: count(run.trainingReturns) + ' returns'},
      {label: 'Test window', value: day(run.trainingEnd) + ' – ' + day(run.lastDate), note: count(run.testReturns) + ' returns'},
      {label: 'Risk aversion', value: String(run.request.risk), note: Math.round(run.request.trainingShare * 100) + '% training share'},
      {label: 'Annualization', value: String(run.periodsPerYear), note: 'periods per year'}
    ],
    names: ['Markowitz', 'Equal weight'],
    stats: [{...run.optimized}, {...run.equalWeight}],
    points: run.curve.map(point => ({date: point.date, nav: [point.optimized, point.equalWeight],
      drawdown: [point.drawdown, point.equalDrawdown]}))
  };
}

function exportCsv(run: Run) {
  const rows = [
    ['Run ID', run.id], ['AlgoQuant', run.engine], ['Method', run.methodLabel],
    ['Source', run.request.source], ['Training end', run.trainingEnd], ['Risk aversion', run.request.risk],
    ['Metric', 'Markowitz', 'Equal weight'],
    ...Object.entries(run.optimized).map(([key, value]) => [key, value, run.equalWeight[key as keyof Run['equalWeight']]]),
    [], ['Asset', 'Weight'], ...run.request.symbols.map((symbol, i) => [symbol, run.weights[i]]),
    [], ['Date', 'Markowitz equity', 'Equal-weight equity', 'Markowitz drawdown', 'Equal-weight drawdown'],
    ...run.curve.map(row => [row.date, row.optimized, row.equalWeight, row.drawdown, row.equalDrawdown])
  ];
  saveFile('portoptim-' + run.id + '.csv', csv(rows), 'text/csv;charset=utf-8');
}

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

function EmptyReport({busy}: {busy: boolean}) {
  return <div id="empty" className={'card empty' + (busy ? ' busy' : '')} aria-busy={busy}>
    <svg viewBox="0 0 680 200" aria-hidden="true">
      <path d="M2 40H678M2 90H678M2 140H678M2 190H678" className="grid-lines"/>
      <path d="M15 164L110 143L172 150L237 102L295 115L359 77L413 89L464 49L526 59L603 26L664 13" className="placeholder-line"/>
      <path d="M15 168L110 156L172 160L237 130L295 137L359 112L413 121L464 91L526 100L603 77L664 62" className="placeholder-benchmark"/>
    </svg>
    <div>
      {busy
        ? <><h2>Optimizing…</h2>
          <p>Fitting the weights, then testing them on later prices.</p>
          <div className="progress" aria-hidden="true"><span/></div></>
        : <><h2>No report yet</h2>
          <p>Set up a run on the left to see weights, test-period performance and the equal-weight comparison.</p></>}
    </div>
  </div>;
}

export function MarkowitzBasic() {
  const [mode, setMode] = useState<Mode>('market');
  const [form, setForm] = useState(() => ({
    source: 'yahoo', symbols: symbolPresets.yahoo, start: '2020-01-01', end: previousWeekday(), risk: '10', train: '70'
  }));
  // An uploaded file and a linked one are kept apart: each tab shows only the data it loaded.
  const [loaded, setLoaded] = useState<{mode: Mode; table: PriceTable} | null>(null);
  const tableFor = (which: Mode) => loaded?.mode === which ? loaded.table : null;
  const table = tableFor(mode);
  const [selected, setSelected] = useState<string[]>([]);
  const [status, setStatus] = useState({message: '', error: false});
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [run, setRun] = useState<Run | null>(null);
  const [reportKey, setReportKey] = useState(0);
  const [code, setCode] = useState('');
  const codeInput = useRef<HTMLInputElement>(null);
  const [history, setHistory] = useState(loadHistory);
  const custom = mode !== 'market';
  const dataRange = custom && table ? {min: table.dates[0], max: table.dates.at(-1)} : {min: undefined, max: yesterdayUtc()};

  const report = run && reportView(run);
  const showStatus = useCallback((message: string, error = false) => setStatus({message, error}), []);
  const update = (changes: Partial<typeof form>) => setForm(current => ({...current, ...changes}));

  const show = useCallback((data: Run) => {
    setRun(data);
    setReportKey(key => key + 1);
    setCode(data.id);
    const url = new URL(ROUTE, window.location.origin);
    url.searchParams.set('run', data.id);
    window.history.replaceState(null, '', url);
    setHistory(remember(data));
    // In the one-column layout the report sits below the whole form, so bring it into view.
    if (window.matchMedia?.('(max-width: 960px)').matches) requestAnimationFrame(() =>
      document.getElementById('result')?.scrollIntoView?.({block: 'start'}));
  }, []);

  /** Runs one request at a time, so a second click while a run is in flight does nothing. */
  const exclusive = useCallback(async (pending: string, task: () => Promise<Run>, done: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    showStatus(pending);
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
    exclusive('Retrieving report…', () => getRun(runId), 'Saved report loaded.');
  }, [exclusive, showStatus]);

  useEffect(() => {
    const linked = new URLSearchParams(window.location.search).get('run');
    if (linked !== null) openRun(linked);
    restoreTimestamps().then(items => { if (items) setHistory(items); }, () => {});
  }, [openRun]);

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

  const request = (data: PriceTable | null): RunRequest => {
    const base = {start: form.start, end: form.end, risk: Number(form.risk), trainingShare: Number(form.train) / 100};
    if (!data) return {...base, source: form.source, symbols: form.symbols.trim().toUpperCase().split(/[,\s]+/).filter(Boolean)};
    const rows = data.dates.flatMap((date, i) => date >= form.start && date <= form.end ? [i] : []);
    const series = Object.fromEntries(selected.map(name => {
      const values = data.columns.find(c => c.name === name)!.values;
      return [name, rows.map(i => values[i])];
    }));
    return {...base, source: 'custom', symbols: selected, data: {name: data.name, dates: rows.map(i => data.dates[i]), series}};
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
    const body = request(custom ? table : null);
    exclusive('Running Markowitz optimization…', () => createRun(body), 'Optimization complete. Report saved.');
  };

  const field = (name: keyof typeof form) => ({
    id: name, name, value: form[name],
    onChange: (event: {target: {value: string}}) => update({[name]: event.target.value})
  });
  const state = busy ? {label: 'Running…', tone: 'busy'} : run ? {label: 'Report saved', tone: 'ok'} : {label: 'Ready', tone: 'idle'};

  return <Layout title="Basic Markowitz · NM FinTech" guide={{href: DOCS_URL + 'markowitz.html', label: 'Tutorial'}}>
    <PageHeader icon="allocation" title="Basic Markowitz" tag="Mean–variance"
      before={<Link className="back-link" href="/">← All optimizers</Link>}
      aside={<>
        <a className="btn small" href="https://nm.discourse.group/c/portfolio-optimization/5"><Icon name="info"/>Ask the forum</a>
        <span className={'status-chip ' + state.tone}><span className="status-dot"/>{state.label}</span>
      </>}>
      Fit mean–variance weights on past prices, then test them against an equal-weight portfolio.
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
              <div className="field-row">
                <label htmlFor="train">Training share</label>
                <output htmlFor="train" className="split-readout"><b>{form.train}%</b> fit · <b>{100 - Number(form.train)}%</b> test</output>
              </div>
              <input {...field('train')} type="range" min="50" max="85" step="1"
                title="The earlier part of the period fits the weights; the rest tests them."/>
            </fieldset>
            <fieldset className="step">
              <legend><span className="step-badge">3</span>Model</legend>
              <div className="field-row">
                <label htmlFor="risk">Risk aversion</label>
                <input {...field('risk')} className="compact" type="number" min="0.0001" max="10000" step="any" required
                  title="Higher values favour steadier portfolios; lower values favour return."/>
              </div>
              <div className="segmented wide presets" role="group" aria-label="Risk aversion presets">
                {riskPresets.map(([value, label]) => <button key={value} type="button"
                  aria-pressed={form.risk === value} onClick={() => update({risk: value})}><b>{value}</b> <span>{label}</span></button>)}
              </div>
            </fieldset>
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
        {!run && <EmptyReport busy={busy}/>}
        <div id="result" hidden={!run} aria-busy={busy}>
          {run && report && <PerformanceReport key={reportKey} report={report} onStatus={showStatus}
            onCopyIdFallback={() => codeInput.current?.select()} onExportCsv={() => exportCsv(run)}>
            <Allocation symbols={run.request.symbols} weights={run.weights}
              notes={[...run.notes, 'AlgoQuant ' + run.engine + ' · ' + run.periodsPerYear + ' periods per year.']}/>
          </PerformanceReport>}
        </div>
      </section>
    </div>
  </Layout>;
}
