import {useEffect, useRef, useState, type ReactNode} from 'react';
import {SectionCard} from '../components/Card';
import {Icon, type IconName} from '../components/Icon';
import {Tabs} from '../components/Tabs';
import {getAnalysis} from '../lib/api';
import {csv, saveFile} from '../lib/download';
import {formatValue, timestamp} from '../lib/format';
import {Link} from '../lib/router';
import type {Analysis, ReportView} from '../types';
import {ComparisonCharts} from './ComparisonCharts';
import {renderStaticHtml} from './exportHtml';
import {KpiTiles, SummaryStrip} from './Highlights';
import {MeasureLibrary, MeasureSummary, measureCount} from './MeasureLibrary';
import {StaticTimeline, TimelineChart} from './TimelineChart';

// Adapted from the shared SMA2 report renderer in algoquant-examples.

type AnalysisState = {status: 'loading'} | {status: 'ready'; analysis: Analysis} | {status: 'failed'};

const comparisonNote = 'Both portfolios over the test period';
const benchmarkNote = (analysis: Analysis) => 'Benchmark: ' + analysis.benchmarkName + ' · N/A rows state the reason';
const fallbackFields: [string, string, string][] = [['Total return', 'totalReturn', 'fraction'],
  ['Annualized return', 'annualReturn', 'fraction'], ['Volatility, annualized', 'volatility', 'fraction'],
  ['Sharpe ratio', 'sharpe', 'ratio'], ['Max drawdown', 'maxDrawdown', 'fraction']];

function unavailable(state: AnalysisState, what: string) {
  return state.status === 'loading' ? 'Loading performance analysis…'
    : what + ' need the detailed analysis, which could not be loaded.';
}

function Created({iso}: {iso: string}) {
  const date = new Date(iso);
  return <time id="report-created" dateTime={iso}>{Number.isFinite(date.getTime()) ? timestamp.format(date) : iso}</time>;
}

/** Saved statistics, shown when the detailed analysis could not be loaded. */
function FallbackTable({report}: {report: ReportView}) {
  return <div className="table-wrap"><table id="fallback-measures" className="data-table">
    <thead><tr><th scope="col">Statistic</th><th scope="col" id="fallback-strategy" className="num">{report.names[0]}</th>
      <th scope="col" id="fallback-benchmark" className="num">{report.names[1]}</th></tr></thead>
    <tbody id="stats">{fallbackFields.map(([label, key, unit]) => <tr key={key}>
      <th scope="row">{label}</th>
      {report.stats.map((stats, i) => <td key={i} className="num">{formatValue(stats[key], unit)}</td>)}
    </tr>)}</tbody>
  </table></div>;
}

function ComparisonPanel({analysis, state, live}: {analysis: Analysis | null; state: AnalysisState; live: boolean}) {
  return <SectionCard id="comparison-panel" icon="risk" title="Risk and return" subtitle={comparisonNote}>
    {analysis
      ? <div id="comparison-charts" className="comparison-grid">
          <ComparisonCharts accounts={analysis.accounts} periodsPerYear={analysis.periodsPerYear} live={live}/>
        </div>
      : <p className="hint empty-note">{unavailable(state, 'These charts')}</p>}
  </SectionCard>;
}

/** A compact dropdown that holds every export, so the report header keeps one Download button. */
function DownloadMenu({children}: {children: ReactNode}) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: Event) => {
      const element = menu.current;
      if (element?.open && !(event.target instanceof Node && element.contains(event.target))) element.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      const element = menu.current;
      if (event.key !== 'Escape' || !element?.open) return;
      element.open = false;
      element.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', escape);
    };
  }, []);
  return <details ref={menu} className="menu" onClick={event => {
    if ((event.target as Element).closest('.menu-item') && menu.current) menu.current.open = false;
  }}>
    <summary className="btn"><Icon name="download"/>Download<Icon name="chevron" className="menu-caret"/></summary>
    <div className="menu-panel" role="group" aria-label="Download report">{children}</div>
  </details>;
}

function MenuText({icon, title, text}: {icon: IconName; title: string; text: string}) {
  return <><Icon name={icon}/><span><b className="menu-item-title">{title}</b><small>{text}</small></span></>;
}

function ReportHeading({report, live, actions, status}: {
  report: ReportView; live: boolean; actions?: ReactNode; status?: ReactNode;
}) {
  return <section className="card report-heading">
    <div className="report-title-row">
      <div className="report-title">
        <h2 className="report-kind">Backtest report</h2>
        {/* The page heading and the facts below already name the optimizer and the assets, so the full title is
            kept for printed and downloaded copies, which have no page around them. */}
        <p id="report-title" className={live ? 'pdf-only' : undefined}>{report.title}</p>
        <p id="details" className={report.facts ? 'visually-hidden' : undefined}>{report.description}</p>
      </div>
      {actions}
    </div>
    {report.facts && <dl className={'facts cells-' + report.facts.length}>{report.facts.map(fact => <div key={fact.label}>
      <dt>{fact.label}</dt><dd>{fact.value}</dd>{fact.note && <dd className="fact-note">{fact.note}</dd>}
    </div>)}</dl>}
    {/* On screen the run is identified by the address bar and Copy ID; printed and downloaded copies carry it here. */}
    <p id="pdf-report-url" className={live ? 'provenance pdf-only' : 'provenance'}>
      Saved <Created iso={report.created}/> · Run ID <code id="run-id">{report.id}</code> ·{' '}
      {live ? report.url : <a href={report.url}>Open the original online report</a>}</p>
    {status}
  </section>;
}

interface LiveProps {
  report: ReportView;
  /** The optimizer's own section, such as portfolio weights, shown in the first tab. */
  children?: ReactNode;
  onStatus: (message: string, error?: boolean) => void;
  /** Called when the clipboard is unavailable, so the page can select the run ID for manual copying. */
  onCopyIdFallback: () => void;
  onExportCsv: () => void;
}

/**
 * The backtest report shared by optimizer pages: headline statistics, history charts and every AlgoQuant
 * measure. Give it a new `key` for each report so all view state starts fresh.
 */
export function PerformanceReport({report, children, onStatus, onCopyIdFallback, onExportCsv}: LiveProps) {
  const [state, setState] = useState<AnalysisState>(
    () => report.analysis ? {status: 'ready', analysis: report.analysis} : {status: 'loading'});
  const [query, setQuery] = useState('');
  const [groups, setGroups] = useState({open: false, version: 0});
  const [availableOnly, setAvailableOnly] = useState(false);
  const analysis = state.status === 'ready' ? state.analysis : null;

  // The analysis normally arrives with the run. It is requested only when it did not, e.g. from an older server.
  useEffect(() => {
    const sent = report.analysis;
    if (sent) {
      setState(current => current.status === 'ready' && current.analysis === sent ? current : {status: 'ready', analysis: sent});
      return;
    }
    const controller = new AbortController();
    getAnalysis(report.analysisUrl, controller.signal).then(
      result => { if (!controller.signal.aborted) setState({status: 'ready', analysis: result}); },
      () => { if (!controller.signal.aborted) setState({status: 'failed'}); });
    return () => controller.abort();
  }, [report.analysisUrl, report.analysis]);

  // Print every section, including collapsed measure groups, under the report's title.
  useEffect(() => {
    let saved: {title: string; groups: [HTMLDetailsElement, boolean][]} | null = null;
    const before = () => {
      if (saved) return;
      const details = [...document.querySelectorAll<HTMLDetailsElement>('#result details')];
      saved = {title: document.title, groups: details.map(group => [group, group.open])};
      document.title = report.title;
      details.forEach(group => { group.open = true; });
    };
    const after = () => {
      if (!saved) return;
      document.title = saved.title;
      saved.groups.forEach(([group, open]) => { group.open = open; });
      saved = null;
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, [report.title]);

  const copy = async (field: 'id' | 'url', label: string) => {
    try {
      await navigator.clipboard.writeText(report[field]);
      onStatus(label + ' copied.');
    } catch {
      if (field === 'id') {
        onCopyIdFallback();
        onStatus('Copy the run ID from the field.');
      } else {
        onStatus('Copy the report link from your browser’s address bar.');
      }
    }
  };

  const downloadMeasures = () => {
    if (!analysis) return;
    const rows: unknown[][] = [['Account', 'Group', 'Measure', 'Value', 'Unit', 'Status', 'Parameters']];
    for (const account of analysis.accounts)
      for (const m of account.measures)
        rows.push([account.name, m.group, m.label, m.value ?? m.display, m.unit, m.status, m.detail]);
    saveFile('portoptim-' + report.id + '-measures.csv', csv(rows), 'text/csv;charset=utf-8');
  };

  const downloadJson = () => {
    const snapshot = {...(report.snapshot as object), performanceAnalysis: analysis};
    saveFile('portoptim-' + report.id + '.json', JSON.stringify(snapshot, null, 2), 'application/json');
  };

  const downloadHtml = () => {
    try {
      const html = renderStaticHtml(report.title, <StaticReport report={report} analysis={analysis}>{children}</StaticReport>);
      saveFile('portoptim-' + report.id + '.html', html, 'text/html;charset=utf-8');
    } catch {
      onStatus('Could not download the HTML report. Try again.', true);
    }
  };

  const setAllGroups = (open: boolean) => setGroups(current => ({open, version: current.version + 1}));
  const measureTotal = analysis?.accounts[0]?.measures.length;

  return <>
    <ReportHeading report={report} live
      actions={<div className="report-actions" role="group" aria-label="Saved report actions">
        <button id="copy-report-link" type="button" className="btn" onClick={() => copy('url', 'Report link')}><Icon name="link"/>Copy link</button>
        <button id="copy" type="button" className="btn" onClick={() => copy('id', 'Run ID')}><Icon name="copy"/>Copy ID</button>
        <DownloadMenu>
          <p className="menu-heading">Report</p>
          <button id="export-pdf" type="button" className="menu-item" onClick={() => window.print()}>
            <MenuText icon="printer" title="PDF" text="Print or save this page as PDF"/></button>
          <button id="download-html" type="button" className="menu-item" disabled={state.status === 'loading'} onClick={downloadHtml}>
            <MenuText icon="file" title="HTML" text="One file with charts, for offline viewing"/></button>
          <p className="menu-heading">Data</p>
          <a id="download-workbook" className="menu-item" download href={report.analysisUrl + '.xlsx'}>
            <MenuText icon="table" title="Excel" text="Measure sheets and dated values"/></a>
          <button id="download" type="button" className="menu-item" onClick={onExportCsv}>
            <MenuText icon="layers" title="CSV" text="Statistics, weights and history"/></button>
          <button id="download-measures" type="button" className="menu-item" disabled={!analysis} onClick={downloadMeasures}>
            <MenuText icon="table" title="Measures CSV" text="Every measure for both portfolios"/></button>
          <button id="download-report" type="button" className="menu-item" onClick={downloadJson}>
            <MenuText icon="download" title="JSON" text="The full saved report"/></button>
        </DownloadMenu>
        <Link id="new-backtest" className="btn primary" href={report.route}><Icon name="plus"/>New backtest</Link>
      </div>}
      status={<p id="analysis-status" className="hint" role="status">{state.status === 'loading' ? 'Loading performance analysis…'
        : state.status === 'failed' ? 'The detailed analysis could not be loaded. The saved statistics are shown instead.' : ''}</p>}/>
    <KpiTiles report={report}/>
    <SummaryStrip report={report}/>
    <Tabs label="Report sections" idPrefix="report" tabs={[
      ...(children ? [{id: 'allocation', label: 'Allocation', icon: 'allocation' as const, content: children}] : []),
      {id: 'performance', label: 'Performance', icon: 'performance', content: <TimelineChart report={report}/>},
      {id: 'risk', label: 'Risk & return', icon: 'risk', content: <ComparisonPanel analysis={analysis} state={state} live/>},
      {id: 'measures', label: measureTotal === undefined ? 'All measures' : 'All measures (' + measureTotal + ')', icon: 'table', content:
        <SectionCard icon="table" title="All performance measures" className="measures"
          subtitle={analysis ? benchmarkNote(analysis) : unavailable(state, 'Detailed measures')}>
          {analysis && <MeasureSummary accounts={analysis.accounts}/>}
          <div className="measure-tools measure-toolbar">
            <label className="search">
              <Icon name="search"/>
              <input id="measure-filter" type="search" placeholder="Find a measure, e.g. Sortino" aria-label="Filter performance measures"
                value={query} onChange={event => setQuery(event.target.value)}/>
            </label>
            <button id="clear-search" type="button" className="btn small" disabled={!query.trim()}
              onClick={() => { setQuery(''); document.getElementById('measure-filter')?.focus(); }}>Clear search</button>
            <div className="segmented" role="group" aria-label="Measures shown">
              <button type="button" aria-pressed={!availableOnly} onClick={() => setAvailableOnly(false)}>All</button>
              <button type="button" aria-pressed={availableOnly} onClick={() => setAvailableOnly(true)}>Available only</button>
            </div>
            <span className="toolbar-spacer"/>
            <span className="button-pair">
              <button id="expand-all" type="button" className="btn small" aria-controls="library-measures" disabled={!analysis}
                onClick={() => setAllGroups(true)}>Expand all</button>
              <button id="collapse-all" type="button" className="btn small" aria-controls="library-measures" disabled={!analysis}
                onClick={() => setAllGroups(false)}>Collapse all</button>
            </span>
          </div>
          <p id="measure-count" className="hint" aria-live="polite">{analysis && measureCount(analysis.accounts, query.trim().toLowerCase(), availableOnly)}</p>
          <div id="library-measures">
            {analysis && <MeasureLibrary accounts={analysis.accounts} query={query.trim().toLowerCase()}
              availableOnly={availableOnly} open={groups.open} version={groups.version}/>}
          </div>
          {state.status === 'failed' && <FallbackTable report={report}/>}
        </SectionCard>}
    ]}/>
  </>;
}

/** The same report without controls, for the standalone HTML download. Every section is expanded. */
export function StaticReport({report, analysis, children}: {report: ReportView; analysis: Analysis | null; children?: ReactNode}) {
  return <div id="result" className="static-report">
    <ReportHeading report={report} live={false} status={!analysis && <p id="analysis-status" className="hint" role="status">
      The detailed analysis was unavailable when this report was exported. This file contains the saved statistics and
      portfolio history.</p>}/>
    <KpiTiles report={report}/>
    <SummaryStrip report={report}/>
    {children}
    <StaticTimeline report={report}/>
    <ComparisonPanel analysis={analysis} state={analysis ? {status: 'ready', analysis} : {status: 'failed'}} live={false}/>
    <SectionCard icon="table" title="All performance measures" className="measures"
      subtitle={analysis ? benchmarkNote(analysis) : 'The detailed measures were unavailable when this report was exported.'}>
      {analysis && <MeasureSummary accounts={analysis.accounts}/>}
      <p id="measure-count" className="hint">{analysis && measureCount(analysis.accounts)}</p>
      <div id="library-measures">
        {analysis && <MeasureLibrary accounts={analysis.accounts} query="" open version={0}/>}
      </div>
      {!analysis && <FallbackTable report={report}/>}
    </SectionCard>
  </div>;
}
