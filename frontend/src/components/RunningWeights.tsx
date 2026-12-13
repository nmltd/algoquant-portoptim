import {useState, type KeyboardEvent} from 'react';
import {count, day, month, weight} from '../lib/format';
import type {Rebalance} from '../types';
import {ASSET_COLORS, HELD} from './Allocation';
import {SectionCard} from './Card';

interface Props {
  symbols: string[];
  rebalances: Rebalance[];
  /** In words, such as “every 6 months”. */
  frequency: string;
  /** In words, such as “24 months”. */
  training: string;
  notes: string[];
}

const longOnly = (weights: number[]) => weights.every(w => w > -1e-9);

/** One rebalance's weights as a 100% strip, in the assets' colours. Drawn for long-only weights. */
function Mix({symbols, weights}: {symbols: string[]; weights: number[]}) {
  if (!longOnly(weights)) return <>—</>;
  const total = weights.reduce((sum, w) => sum + Math.max(0, w), 0);
  let offset = 0;
  return <svg className="mix-strip" viewBox="0 0 100 10" preserveAspectRatio="none" role="img"
    aria-label={symbols.flatMap((symbol, i) => weights[i] >= HELD ? [symbol + ' ' + weight(weights[i])] : []).join(', ')}>
    {weights.map((w, i) => {
      const width = Math.max(0, w) / total * 100;
      const rect = <rect key={i} x={offset} y={0} width={width} height={10} className={'swatch-' + (i % ASSET_COLORS)}/>;
      offset += width;
      return rect;
    })}
  </svg>;
}

// Chart geometry in viewBox units.
const WIDTH = 1000, HEIGHT = 240, LEFT = 46, RIGHT = 6, TOP = 8, BOTTOM = 206;
const PLOT = WIDTH - LEFT - RIGHT;

interface ChartProps {
  symbols: string[];
  rebalances: Rebalance[];
  active: number;
  onActive: (index: number | null) => void;
}

/** Each rebalance as a stacked column of its weights, so the drift of the allocation shows at a glance. */
function WeightsChart({symbols, rebalances, active, onActive}: ChartProps) {
  const n = rebalances.length, slot = PLOT / n, gap = n <= 60 ? Math.min(6, slot * .18) : 0;
  const y = (share: number) => BOTTOM - share * (BOTTOM - TOP);
  const labels = [...new Set([0, Math.floor((n - 1) / 2), n - 1])];
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    onActive(Math.min(n - 1, Math.max(0, active + step)));
  };
  return <svg className="weights-chart" viewBox={'0 0 ' + WIDTH + ' ' + HEIGHT} tabIndex={0} role="img"
    aria-label={'Weights at each of ' + n + ' rebalances. Use the left and right arrow keys to step through them.'}
    onKeyDown={onKeyDown} onPointerLeave={() => onActive(null)}>
    {[0, .25, .5, .75, 1].map(share => <g key={share}>
      <line x1={LEFT} x2={WIDTH - RIGHT} y1={y(share)} y2={y(share)} className="tick-line"/>
      <text x={LEFT - 8} y={y(share) + 4} textAnchor="end" className="tick-label">{share * 100}%</text>
    </g>)}
    {rebalances.map((rebalance, i) => {
      const total = rebalance.weights.reduce((sum, w) => sum + Math.max(0, w), 0) || 1;
      const x = LEFT + i * slot + gap / 2, width = Math.max(.5, slot - gap);
      let below = 0;
      return <g key={rebalance.date} className={'rebalance-column' + (i === active ? ' active' : '')}>
        {rebalance.weights.map((w, k) => {
          const share = Math.max(0, w) / total, top = y(below + share), bottom = y(below);
          below += share;
          return share > 0 ? <rect key={k} x={x} y={top} width={width} height={bottom - top} className={'swatch-' + (k % ASSET_COLORS)}/> : null;
        })}
        <rect x={LEFT + i * slot} y={TOP} width={slot} height={BOTTOM - TOP} className="column-target"
          onPointerEnter={() => onActive(i)}><title>{day(rebalance.date)}</title></rect>
      </g>;
    })}
    {labels.map(i => <text key={i} x={LEFT + (i + .5) * slot} y={HEIGHT - 10} className="tick-label"
      textAnchor={n === 1 ? 'middle' : i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>{month(rebalances[i].date)}</text>)}
    <title>{'Weights at each rebalance: ' + symbols.join(', ')}</title>
  </svg>;
}

/** The weights fitted at each rebalance, in date order: one row per rebalance, one column per asset. */
export function RunningWeights({symbols, rebalances, frequency, training, notes}: Props) {
  const [hovered, setHovered] = useState<number | null>(null);
  const active = hovered ?? rebalances.length - 1;
  const shown = rebalances[active];
  const chart = rebalances.length > 0 && rebalances.every(r => longOnly(r.weights));
  return <SectionCard icon="allocation" title="Running weights" id="optimizer-report-section"
    subtitle={count(rebalances.length) + (rebalances.length === 1 ? ' rebalance' : ' rebalances') + ' · refitted ' + frequency
      + ' on the ' + training + ' before · reset to target every period'}>
    {chart && <div className="weights-figure">
      <WeightsChart symbols={symbols} rebalances={rebalances} active={active} onActive={setHovered}/>
      <div className="weights-readout" aria-live="polite">
        <p className="readout-date"><b>{day(shown.date)}</b>
          <span className="hint">{hovered === null ? 'latest rebalance' : 'fitted from ' + day(shown.windowStart)}</span></p>
        {/* Every asset, held or not: a list that changed length would move the page under the pointer and end the hover. */}
        <ul>{symbols.map((symbol, i) => <li key={symbol} className={shown.weights[i] < HELD ? 'out' : undefined}>
          <span className={'dot swatch-' + (i % ASSET_COLORS)} aria-hidden="true"/>{symbol}
          <span className="mono">{weight(shown.weights[i])}</span>
        </li>)}</ul>
      </div>
    </div>}
    <div className="table-wrap">
      <table id="running-weights" className="data-table running-weights">
        <thead><tr>
          <th scope="col">Rebalance date</th>
          <th scope="col">Fitted from</th>
          {symbols.map((symbol, i) => <th key={symbol} scope="col" className="num asset">
            <span className={'dot swatch-' + (i % ASSET_COLORS)} aria-hidden="true"/>{symbol}</th>)}
          <th scope="col">Mix</th>
        </tr></thead>
        <tbody onPointerLeave={() => setHovered(null)}>{rebalances.map((rebalance, i) =>
          <tr key={rebalance.date} className={chart && hovered === i ? 'active' : undefined} onPointerEnter={() => setHovered(i)}>
            <th scope="row">{day(rebalance.date)}</th>
            <td title={count(rebalance.trainingReturns) + ' returns to ' + day(rebalance.date)}>{day(rebalance.windowStart)}</td>
            {rebalance.weights.map((w, k) => <td key={k} className={'num' + (Math.abs(w) < HELD ? ' unavailable' : '')}>{weight(w)}</td>)}
            <td className="mix"><Mix symbols={symbols} weights={rebalance.weights}/></td>
          </tr>)}</tbody>
      </table>
    </div>
    <ul id="notes" className="notes">{notes.map((note, i) => <li key={i}>{note}</li>)}</ul>
  </SectionCard>;
}
