import {useState} from 'react';
import {weight} from '../lib/format';
import {SectionCard} from './Card';

/** Colours for assets in the allocation strip and list; distinct from the two report series colours. */
export const ASSET_COLORS = 8;
/** Below this, a weight prints as 0.00% and the asset counts as not held. */
export const HELD = 0.0005;

interface Props {
  symbols: string[];
  weights: number[];
  notes: string[];
}

/** Portfolio weights as a 100% strip and a ranked list. Hovering either one lights the asset in both. */
export function Allocation({symbols, weights, notes}: Props) {
  const [active, setActive] = useState<string | null>(null);
  const rows = symbols.map((symbol, index) => ({symbol, value: weights[index], index}))
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  const held = rows.filter(row => Math.abs(row.value) >= HELD);
  const longOnly = weights.every(w => w > -1e-9);
  const max = Math.max(1e-9, ...weights.map(Math.abs));
  const long = weights.reduce((sum, w) => sum + Math.max(0, w), 0);
  const hover = (symbol: string) => ({onPointerEnter: () => setActive(symbol), onPointerLeave: () => setActive(null)});
  const activeRow = rows.find(row => row.symbol === active);
  let offset = 0;
  return <SectionCard icon="allocation" title="Portfolio weights" id="optimizer-report-section"
    subtitle={held.length + ' of ' + symbols.length + ' assets held · rebalanced to target every period'}>
    {longOnly && <>
      <svg className={'allocation-strip' + (active ? ' has-active' : '')} viewBox="0 0 1000 36" preserveAspectRatio="none"
        role="img" aria-label={'Allocation: ' + held.map(row => row.symbol + ' ' + weight(row.value)).join(', ')}>
        {held.map(row => {
          const width = row.value / long * 1000;
          const rect = <rect key={row.symbol} x={offset} y={0} width={Math.max(0, width - 2)} height={36} data-symbol={row.symbol}
            className={'swatch-' + (row.index % ASSET_COLORS) + (active && active !== row.symbol ? ' dim' : '')}
            {...hover(row.symbol)}/>;
          offset += width;
          return rect;
        })}
      </svg>
      <p className="allocation-readout" role="status">
        {activeRow
          ? <><span className={'dot swatch-' + (activeRow.index % ASSET_COLORS)} aria-hidden="true"/>
            <b>{activeRow.symbol}</b><span className="mono">{weight(activeRow.value)}</span></>
          : <span className="hint">Hover the strip or a row to compare weights.</span>}
      </p>
    </>}
    <ol id="weights" className="weights">{rows.map((row, rank) => {
      const out = Math.abs(row.value) < HELD;
      return <li key={row.symbol} className={'weight' + (out ? ' out' : '') + (active === row.symbol ? ' active' : '')}
        {...hover(row.symbol)}>
        <span className="weight-rank">{rank + 1}</span>
        <span className="weight-name"><span className={'dot swatch-' + (row.index % ASSET_COLORS)} aria-hidden="true"/>{row.symbol}</span>
        {out
          ? <span className="tag subtle">Not held</span>
          : <svg className="weight-bar" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
              <rect x={0} y={0} width={100} height={10} rx={5} className="track"/>
              <rect x={0} y={0} width={Math.max(1.5, Math.abs(row.value) / max * 100)} height={10} rx={5}
                className={'fill ' + (row.value < 0 ? 'short' : 'swatch-' + (row.index % ASSET_COLORS))}/>
            </svg>}
        <strong className="mono">{weight(row.value)}</strong>
      </li>;
    })}</ol>
    <ul id="notes" className="notes">{notes.map((note, i) => <li key={i}>{note}</li>)}</ul>
  </SectionCard>;
}
