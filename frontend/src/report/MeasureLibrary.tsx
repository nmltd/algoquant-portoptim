import {decimal, formatValue, measureKey, measureLabel, readable} from '../lib/format';
import type {Account, Measure} from '../types';

const unitLabel = (unit: string) => unit === 'fraction' ? '%' : unit;

/** The first account's value minus a peer's, with an explicit sign. Fractions differ in percentage points. */
function difference(m: Measure, peer: Measure | undefined): string {
  if (m.status !== 'ok' || peer?.status !== 'ok' || typeof m.value !== 'number' || typeof peer.value !== 'number'
      || !Number.isFinite(m.value) || !Number.isFinite(peer.value)) return '—';
  const delta = m.value - peer.value;
  const text = m.unit === 'fraction' ? decimal(delta * 100) + ' pp' : formatValue(delta, m.unit);
  return delta > 0 ? '+' + text : text;
}

/**
 * One line per distinct status, naming every account it applies to, e.g. "Markowitz and Equal weight:
 * undefined." Nothing is added for "not applicable", because the N/A in the account's column already says it.
 * A peer's detail is shown only where it adds to the measure's own description.
 */
function statusNotes(m: Measure, peers: (Measure | undefined)[], accounts: Account[]): string[] {
  const notes = new Map<string, string[]>();
  peers.forEach((peer, i) => {
    if (!peer || peer.status === 'ok') return;
    const status = peer.status === 'not_applicable' ? '' : peer.status.replaceAll('_', ' ') + '.';
    const extra = i && peer.detail && peer.detail !== m.detail ? peer.detail : '';
    const text = [status, extra].filter(Boolean).join(' ');
    if (text) notes.set(text, [...(notes.get(text) ?? []), accounts[i].name]);
  });
  return [...notes].map(([text, names]) => names.join(' and ') + ': ' + text);
}

const matches = (m: Measure, query: string) =>
  !query || [m.group, m.label, measureLabel(m.label), m.sourceClass, m.unit].join(' ').toLowerCase().includes(query);

type PeerMaps = Map<string, Measure>[];
const peerMaps = (accounts: Account[]): PeerMaps => accounts.map(a => new Map((a.measures || []).map(m => [measureKey(m), m])));
/** A measure is available when at least one account has a value for it. */
const hasValue = (maps: PeerMaps, m: Measure) => maps.some(map => map.get(measureKey(m))?.status === 'ok');

function groupMeasures(accounts: Account[], maps: PeerMaps, query: string, availableOnly: boolean) {
  const groups = new Map<string, Measure[]>();
  for (const m of accounts[0]?.measures ?? []) {
    if (!matches(m, query) || (availableOnly && !hasValue(maps, m))) continue;
    if (!groups.has(m.group)) groups.set(m.group, []);
    groups.get(m.group)!.push(m);
  }
  return groups;
}

/**
 * Explanations shared by two or more rows of a group, in first-seen order. They are printed once above the
 * table as numbered footnotes instead of on every row.
 */
function sharedNotes(rows: Measure[], about: (m: Measure) => string): string[] {
  const seen = new Map<string, number>();
  for (const m of rows) {
    const text = about(m);
    if (text) seen.set(text, (seen.get(text) ?? 0) + 1);
  }
  return [...seen].filter(([, uses]) => uses > 1).map(([text]) => text);
}

/**
 * Many explanations are one specific sentence followed by a note the group already carries, e.g. "Loss
 * threshold = 0." before the note on how returns are sampled. This splits such a text into its own part and
 * the number of the note it ends with, so the shared part is printed once. `self` is the text's own note.
 */
function splitNote(text: string, footnotes: string[], self = -1): {own: string; note: number} {
  let best = -1;
  footnotes.forEach((note, i) => {
    if (i !== self && text.endsWith(' ' + note) && (best < 0 || note.length > footnotes[best].length)) best = i;
  });
  return best < 0 ? {own: text, note: 0} : {own: text.slice(0, -footnotes[best].length - 1), note: best + 1};
}

interface Props {
  accounts: Account[];
  query: string;
  /** Leave out measures that no account has a value for. */
  availableOnly?: boolean;
  open: boolean;
  /** Changes whenever Expand all or Collapse all is pressed, so groups the reader toggled are reset. */
  version: number;
}

/** Every AlgoQuant scalar measure, grouped, with each account side by side and their differences. */
export function MeasureLibrary({accounts, query, availableOnly = false, open, version}: Props) {
  const maps = peerMaps(accounts);
  const groups = [...groupMeasures(accounts, maps, query, availableOnly)];
  if (!groups.length) return <p className="hint measure-empty">
    {query ? <>No measures match “{query}”.</> : 'No measures have a value for this report.'}</p>;
  const peersOf = (m: Measure) => maps.map(map => map.get(measureKey(m)));
  const notesOf = (m: Measure) => statusNotes(m, peersOf(m), accounts);
  const about = (m: Measure) => [m.detail, ...notesOf(m)].filter(Boolean).join(' ');
  const unavailable = (m: Measure) => !hasValue(maps, m);
  return <>{groups.map(([group, rows]) => {
    const footnotes = sharedNotes(rows, about);
    // A footnote that only unavailable rows point to is the reason they show N/A.
    const explainsMissing = (text: string) => rows.filter(m => about(m) === text).every(unavailable);
    const filled = rows.filter(m => hasValue(maps, m)).length;
    return <details key={group + '|' + version + '|' + query + '|' + availableOnly}
      className={'measure-group' + (filled ? '' : ' no-data')} open={!!query || open}>
      <summary>
        <span className="group-name">{group}</span>
        <span className="group-coverage">
          <svg className="coverage" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
            <rect width={100} height={6} rx={3} className="track"/>
            {filled > 0 && <rect width={Math.max(4, filled / rows.length * 100)} height={6} rx={3} className="fill"/>}
          </svg>
          <span className="group-count">{filled ? filled + ' of ' + rows.length + ' available' : 'No data · ' + rows.length}</span>
        </span>
      </summary>
      {footnotes.length > 0 && <ol className="measure-footnotes">{footnotes.map((text, i) => {
        const sample = rows.find(m => about(m) === text)!;
        const {own, note} = splitNote(text, footnotes, i);
        return <li key={text}>
          <span className="note-mark">{i + 1}</span>
          {explainsMissing(text) && <span className="tag subtle">N/A</span>}
          {note > 0 ? <span className="note-text">{own} Note {note} also applies.</span>
            : <span className="note-text">{sample.detail && <span>{sample.detail}</span>}
              {notesOf(sample).map(status => <span key={status} className="measure-status">{status}</span>)}</span>}
        </li>;
      })}</ol>}
      <div className="table-wrap">
        <table className="measure-table data-table">
          <colgroup><col className="col-measure"/>{accounts.map((_, i) => <col key={'v' + i} className="col-value"/>)}
            {accounts.slice(1).map((_, i) => <col key={'d' + i} className="col-diff"/>)}<col className="col-unit"/></colgroup>
          <thead><tr>
            <th scope="col">Measure</th>
            {accounts.map((a, i) => <th key={'v' + i} scope="col" className={'num series-' + i}>{a.name}</th>)}
            {accounts.slice(1).map((a, i) => <th key={'d' + i} scope="col" className="num"
              title={accounts[0].name + ' minus ' + a.name}>Difference</th>)}
            <th scope="col">Unit</th>
          </tr></thead>
          <tbody>{rows.map(m => {
            const peers = peersOf(m);
            const notes = notesOf(m);
            const text = about(m);
            const exact = footnotes.indexOf(text) + 1;
            // A row with its own sentence before a shared note keeps the sentence and points to the note.
            const partial = exact ? {own: '', note: 0} : splitNote(text, footnotes);
            const footnote = exact || partial.note;
            return <tr key={measureKey(m)}>
              <th scope="row" className="measure-name">
                <span className="measure-label">{measureLabel(m.label)}{footnote > 0 && <sup title={footnotes[footnote - 1]}>{footnote}</sup>}
                  <code className="measure-source">{m.sourceClass}</code></span>
                {partial.note > 0 ? <p className="measure-about">{partial.own}</p>
                  : !exact && (m.detail || notes.length > 0) && <p className="measure-about">{m.detail && <span>{m.detail}</span>}
                    {notes.map(note => <span key={note} className="measure-status">{note}</span>)}</p>}
              </th>
              {peers.map((peer, i) => <td key={'v' + i} className={'num' + (!peer || peer.status !== 'ok' ? ' unavailable' : '')}>
                {peer ? readable(peer) : 'Not saved'}
              </td>)}
              {peers.slice(1).map((peer, i) => {
                const text = difference(m, peer);
                return <td key={'d' + i} className={'num difference' + (text === '—' ? ' unavailable' : '')}>{text}</td>;
              })}
              <td><span className="unit-tag">{unitLabel(m.unit)}</span></td>
            </tr>;
          })}</tbody>
        </table>
      </div>
    </details>;
  })}</>;
}

/** Totals for the summary strip above the measure groups. */
export function measureSummary(accounts: Account[]) {
  const maps = peerMaps(accounts);
  const all = accounts[0]?.measures ?? [];
  const missing = all.filter(m => !hasValue(maps, m));
  // Not applicable: the run lacks what the measure needs, such as trades. Anything else has no value this time.
  const notApplicable = missing.filter(m => maps.every(map => (map.get(measureKey(m))?.status ?? 'not_applicable') === 'not_applicable')).length;
  return {total: all.length, available: all.length - missing.length, missing: missing.length, notApplicable,
    noValue: missing.length - notApplicable, groups: new Set(all.map(m => m.group)).size};
}

export function MeasureSummary({accounts}: {accounts: Account[]}) {
  const {total, available, missing, notApplicable, noValue, groups} = measureSummary(accounts);
  const missingNote = !noValue ? 'not applicable to this run' : !notApplicable ? 'undefined for this period'
    : notApplicable + ' not applicable · ' + noValue + ' undefined';
  const cells = [
    {label: 'Measures', value: total, note: 'per portfolio'},
    {label: 'Available', value: available, note: 'calculated from portfolio values'},
    {label: 'Not available', value: missing, note: missingNote},
    {label: 'Groups', value: groups, note: 'by topic'}
  ];
  return <dl className="facts measure-stats">{cells.map(cell => <div key={cell.label}>
    <dt>{cell.label}</dt><dd className="mono">{cell.value}</dd><dd className="fact-note">{cell.note}</dd>
  </div>)}</dl>;
}

export function measureCount(accounts: Account[], query = '', availableOnly = false) {
  const maps = peerMaps(accounts);
  const all = (accounts[0]?.measures ?? []).filter(m => !availableOnly || hasValue(maps, m));
  if (query) return all.filter(m => matches(m, query)).length + ' of ' + all.length + ' measures match.';
  return all.length + (availableOnly ? ' available measures in ' : ' measures in ') + new Set(all.map(m => m.group)).size + ' groups';
}
