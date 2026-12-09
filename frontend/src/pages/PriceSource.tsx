import {useRef, useState, type DragEvent, type KeyboardEvent} from 'react';
import {Icon, type IconName} from '../components/Icon';
import {readPriceFile, readPriceLink} from '../lib/api';
import {count, day} from '../lib/format';
import type {PriceTable} from '../types';

export type Mode = 'market' | 'upload' | 'link';
export const MAX_ASSETS = 8;

const modes: {id: Mode; label: string; icon: IconName}[] = [
  {id: 'market', label: 'Market data', icon: 'database'},
  {id: 'upload', label: 'Upload file', icon: 'upload'},
  {id: 'link', label: 'Link', icon: 'link'}
];

interface Props {
  mode: Mode;
  onMode: (mode: Mode) => void;
  provider: string;
  onProvider: (provider: string) => void;
  symbols: string;
  onSymbols: (symbols: string) => void;
  table: PriceTable | null;
  onTable: (table: PriceTable | null) => void;
  selected: string[];
  onSelected: (selected: string[]) => void;
}

/**
 * Public sample files in the expected layout (frontend/public/samples), served by the live site so the link
 * loader can read them from anywhere. The Link box starts with the CSV, so Load works straight away.
 */
const SAMPLE_ORIGIN = 'https://portoptim.nmfin.tech';
export const SAMPLE_CSV_URL = SAMPLE_ORIGIN + '/samples/portoptim-sample.csv';
export const SAMPLE_XLSX_URL = SAMPLE_ORIGIN + '/samples/portoptim-sample.xlsx';

/** The first rows of the sample file: the one layout both Upload file and Link accept. */
const formatRows = [['Date', 'Global Equity', 'Bond Fund', 'Gold'], ['2023-01-02', '100.04', '100.26', '100.02'],
  ['2023-01-03', '101.12', '100.23', '99.90'], ['2023-01-04', '100.93', '100.05', '99.79']];

function FormatExample() {
  return <details className="format-example">
    <summary>File format · same for upload and link</summary>
    <table className="data-table">
      <thead><tr>{formatRows[0].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{formatRows.slice(1).map(row => <tr key={row[0]}>
        {row.map((cell, i) => <td key={i} className={i ? 'num' : undefined}>{cell}</td>)}</tr>)}</tbody>
    </table>
    <p className="hint">Header row, dates in one column, one price column per asset. Sample:{' '}
      <a href={SAMPLE_CSV_URL} download>CSV</a> · <a href={SAMPLE_XLSX_URL} download>Excel</a></p>
  </details>;
}

function Preview({table, selected, onSelected, onClear}: {
  table: PriceTable; selected: string[]; onSelected: (s: string[]) => void; onClear: () => void;
}) {
  const toggle = (name: string) => onSelected(selected.includes(name)
    ? selected.filter(s => s !== name)
    : table.columns.map(c => c.name).filter(n => n === name || selected.includes(n)));
  return <div className="data-preview">
    <div className="data-file">
      <Icon name="file"/>
      <div><strong>{table.name}</strong>
        <p className="hint">{count(table.dates.length)} rows</p>
        <p className="hint">{day(table.dates[0])} → {day(table.dates.at(-1)!)}</p></div>
      <button type="button" className="btn small" onClick={onClear}>Change</button>
    </div>
    <fieldset className="column-picker">
      <legend>Assets to include <span className="hint">{selected.length} of {MAX_ASSETS} max</span></legend>
      {table.columns.map(column => {
        const checked = selected.includes(column.name);
        const filled = column.values.filter(v => v !== null).length / table.dates.length;
        return <label key={column.name} className={'pick' + (checked ? ' checked' : '')}>
          <input type="checkbox" checked={checked} disabled={!checked && selected.length >= MAX_ASSETS} onChange={() => toggle(column.name)}/>
          <span className="pick-name">{column.name}</span>
          <span className="pick-meta" title="Share of dates with a price">{Math.round(filled * 100)}%</span>
        </label>;
      })}
    </fieldset>
    {table.warnings.length > 0 && <details className="warnings">
      <summary>{table.warnings.length} note{table.warnings.length === 1 ? '' : 's'} about this file</summary>
      <ul>{table.warnings.map(w => <li key={w}>{w}</li>)}</ul>
    </details>}
  </div>;
}

/** Where the prices come from: a market data provider, an uploaded file or a link to one. */
export function PriceSource(props: Props) {
  const {mode, onMode, table, onTable} = props;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [link, setLink] = useState(SAMPLE_CSV_URL);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const modeButtons = useRef<(HTMLButtonElement | null)[]>([]);

  const load = async (read: () => Promise<PriceTable>) => {
    setLoading(true);
    setError('');
    try {
      onTable(await read());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The file could not be read.');
    } finally {
      setLoading(false);
    }
  };
  const loadFile = (file: File | undefined) => { if (file) void load(() => readPriceFile(file)); };
  const loadLink = () => {
    if (!link.trim()) { setError('Paste a link to a file.'); return; }
    void load(() => readPriceLink(link.trim()));
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (!loading) loadFile(event.dataTransfer.files[0]);
  };
  // Moving over the zone's own icon or text fires dragleave too; only leaving the zone itself counts.
  const onDragLeave = (event: DragEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
  };
  const switchMode = (next: Mode) => {
    setError('');
    onMode(next);
  };
  // A radio group is one tab stop; arrow keys move the choice, as with native radio buttons.
  const onModeKey = (event: KeyboardEvent, index: number) => {
    const step = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (index + step + modes.length) % modes.length;
    switchMode(modes[next].id);
    modeButtons.current[next]?.focus();
  };

  return <div className="price-source">
    <div className="segmented wide" role="radiogroup" aria-label="Price data">
      {modes.map((m, i) => <button key={m.id} ref={node => { modeButtons.current[i] = node; }} type="button" role="radio"
        aria-checked={mode === m.id} tabIndex={mode === m.id ? 0 : -1} onClick={() => switchMode(m.id)} onKeyDown={event => onModeKey(event, i)}>
        <Icon name={m.icon}/>{m.label}
      </button>)}
    </div>

    {mode === 'market' && <>
      <label htmlFor="source">Provider</label>
      <select id="source" name="source" value={props.provider} onChange={event => props.onProvider(event.target.value)}>
        <option value="yahoo">Yahoo Finance · US stocks and ETFs</option>
        <option value="coinbase">Coinbase · crypto in USD</option>
      </select>
      <label htmlFor="symbols">Assets</label>
      {/* Two lines, so a full list of tickers is visible without scrolling sideways. Enter still runs the form. */}
      <textarea id="symbols" name="symbols" rows={2} required aria-describedby="asset-help" value={props.symbols}
        onChange={event => props.onSymbols(event.target.value)}
        onKeyDown={event => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }}/>
      <small id="asset-help">2–8 tickers, comma-separated</small>
    </>}

    {mode !== 'market' && table && <Preview table={table} selected={props.selected} onSelected={props.onSelected}
      onClear={() => { onTable(null); setError(''); }}/>}

    {mode === 'upload' && !table && <>
      <label className={'dropzone' + (dragging ? ' dragging' : '') + (loading ? ' loading' : '')}
        onDragOver={event => { event.preventDefault(); setDragging(true); }} onDragLeave={onDragLeave} onDrop={onDrop}>
        <Icon name="upload"/>
        <span><strong>{loading ? 'Reading file…' : 'Drop a file here'}</strong> or <u>browse</u></span>
        <span className="hint">CSV or .xlsx · up to 5 MB</span>
        <input ref={fileInput} type="file" accept=".csv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          aria-label="Price file" disabled={loading} onChange={event => { loadFile(event.target.files?.[0]); event.target.value = ''; }}/>
      </label>
      <FormatExample/>
    </>}

    {mode === 'link' && !table && <>
      <label htmlFor="data-link">Link to a sheet or file</label>
      <div className="inline-field">
        <input id="data-link" type="url" inputMode="url" placeholder="https://docs.google.com/spreadsheets/d/…" value={link}
          disabled={loading} onChange={event => setLink(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); loadLink(); } }}/>
        <button type="button" className="btn" disabled={loading} onClick={loadLink}>{loading ? 'Loading…' : 'Load'}</button>
      </div>
      <p className="hint">Pre-filled with a sample file. Replace it with a public Google Sheet, a .csv / .xlsx link, or a
        Drive or Dropbox link.</p>
      <FormatExample/>
    </>}

    {error && <p className="field-error" role="alert">{error}</p>}
  </div>;
}
