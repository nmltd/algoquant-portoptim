import {count, day, weight} from '../lib/format';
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

/** One rebalance's weights as a 100% strip, in the assets' colours. Drawn for long-only weights. */
function Mix({symbols, weights}: {symbols: string[]; weights: number[]}) {
  if (weights.some(w => w < -1e-9)) return <>—</>;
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

/** The weights fitted at each rebalance, in date order: one row per rebalance, one column per asset. */
export function RunningWeights({symbols, rebalances, frequency, training, notes}: Props) {
  return <SectionCard icon="allocation" title="Running weights" id="optimizer-report-section"
    subtitle={count(rebalances.length) + (rebalances.length === 1 ? ' rebalance' : ' rebalances') + ' · refitted ' + frequency
      + ' on the ' + training + ' before · reset to target every period'}>
    <div className="table-wrap">
      <table id="running-weights" className="data-table running-weights">
        <thead><tr>
          <th scope="col">Rebalance date</th>
          <th scope="col">Fitted from</th>
          {symbols.map((symbol, i) => <th key={symbol} scope="col" className="num asset">
            <span className={'dot swatch-' + (i % ASSET_COLORS)} aria-hidden="true"/>{symbol}</th>)}
          <th scope="col">Mix</th>
        </tr></thead>
        <tbody>{rebalances.map(rebalance => <tr key={rebalance.date}>
          <th scope="row">{day(rebalance.date)}</th>
          <td title={count(rebalance.trainingReturns) + ' returns to ' + day(rebalance.date)}>{day(rebalance.windowStart)}</td>
          {rebalance.weights.map((w, i) => <td key={i} className={'num' + (Math.abs(w) < HELD ? ' unavailable' : '')}>{weight(w)}</td>)}
          <td className="mix"><Mix symbols={symbols} weights={rebalance.weights}/></td>
        </tr>)}</tbody>
      </table>
    </div>
    <ul id="notes" className="notes">{notes.map((note, i) => <li key={i}>{note}</li>)}</ul>
  </SectionCard>;
}
