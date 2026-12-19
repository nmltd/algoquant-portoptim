import {limitText} from '../lib/constraints';
import {pct, weight} from '../lib/format';
import type {SocpCheck, SocpPosition, SocpRun} from '../types';
import {ASSET_COLORS, HELD} from './Allocation';
import {SectionCard} from './Card';

const checkNames: Record<SocpCheck['kind'], (name: string | null) => string> = {
  budget: () => 'Budget: sum of weights',
  gross: () => 'Gross exposure: long plus short',
  sectorExposure: name => 'Exposure of ' + name,
  sectorNeutral: name => 'Net weight of ' + name
};

/** Where a weight sits against its limits, in words. A long-only asset on its minimum is simply not held. */
function positionStatus(position: SocpPosition): {text: string; tone: string} | null {
  if (position.status === 'excluded') return {text: 'Excluded', tone: 'excluded'};
  if (position.status === 'atMax') return {text: 'At maximum', tone: 'atMax'};
  if (position.status === 'atMin') return position.min === 0 ? {text: 'Not held', tone: 'none'} : {text: 'At minimum', tone: 'atMin'};
  return null;
}

function checkStatus(check: SocpCheck): {text: string; tone: string} {
  if (check.limit === null) return {text: 'No limit set', tone: 'none'};
  if (check.relation === '=') return {text: 'Met', tone: 'met'};
  return check.binding ? {text: 'On the limit', tone: 'binding'}
    : {text: 'Within limit · ' + pct(check.limit - check.value) + ' spare', tone: 'met'};
}

/**
 * The report section of SOCP Markowitz: each weight beside its limits and beside Basic Markowitz's weight, then
 * every portfolio-wide constraint beside the value the weights give it, so that a reader can check the answer.
 */
export function ConstrainedWeights({run}: {run: SocpRun}) {
  const symbols = run.request.symbols;
  const rows = symbols.map((symbol, index) => ({symbol, index, value: run.weights[index], position: run.positions[index],
    basic: run.markowitz?.[index] ?? null})).sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  const held = rows.filter(row => Math.abs(row.value) >= HELD);
  const longOnly = run.weights.every(w => w > -1e-9);
  const sectors = run.positions.some(position => position.sector);
  const scale = Math.max(1e-9, ...run.weights.map(Math.abs));
  const long = run.weights.reduce((sum, w) => sum + Math.max(0, w), 0);
  const notes = [...run.notes, 'AlgoQuant ' + run.engine + ' · ' + run.periodsPerYear + ' periods per year.'];
  let offset = 0;
  return <SectionCard icon="allocation" title="Portfolio weights" id="optimizer-report-section"
    subtitle={held.length + ' of ' + symbols.length + ' assets held · '
      + (run.request.constraints.budget === 'invested' ? 'fully invested' : 'self-financing') + ' · rebalanced to target every period'}>
    {longOnly && long > 0 && <svg className="allocation-strip" viewBox="0 0 1000 36" preserveAspectRatio="none" role="img"
      aria-label={'Allocation: ' + held.map(row => row.symbol + ' ' + weight(row.value)).join(', ')}>
      {held.map(row => {
        const width = row.value / long * 1000;
        const rect = <rect key={row.symbol} x={offset} y={0} width={Math.max(0, width - 2)} height={36}
          className={'swatch-' + (row.index % ASSET_COLORS)}><title>{row.symbol + ' ' + weight(row.value)}</title></rect>;
        offset += width;
        return rect;
      })}
    </svg>}
    <div className="table-wrap">
      <table id="socp-weights" className="data-table socp-weights">
        <thead><tr>
          <th scope="col">Asset</th>
          {sectors && <th scope="col">Sector</th>}
          <th scope="col" className="num">Weight</th>
          <th scope="col" aria-hidden="true"/>
          <th scope="col">Limits</th>
          <th scope="col">Position</th>
          <th scope="col" className="num" title="Basic Markowitz's weight on the same fit window: fully invested and long only, with no other limit.">Basic Markowitz</th>
        </tr></thead>
        <tbody>{rows.map(row => {
          const out = Math.abs(row.value) < HELD;
          const status = positionStatus(row.position);
          return <tr key={row.symbol} className={out ? 'out' : undefined}>
            <th scope="row"><span className={'dot swatch-' + (row.index % ASSET_COLORS)} aria-hidden="true"/>{row.symbol}</th>
            {sectors && <td>{row.position.sector ?? '—'}</td>}
            <td className={'num' + (out ? ' unavailable' : '')}>{weight(row.value)}</td>
            <td className="bar" aria-hidden="true">{!out && <svg className="weight-bar" viewBox="0 0 100 10" preserveAspectRatio="none">
              <rect x={0} y={0} width={100} height={10} rx={5} className="track"/>
              <rect x={0} y={0} width={Math.max(1.5, Math.abs(row.value) / scale * 100)} height={10} rx={5}
                className={'fill ' + (row.value < 0 ? 'short' : 'swatch-' + (row.index % ASSET_COLORS))}/>
            </svg>}</td>
            <td className="limits">{row.position.status === 'excluded' ? '—'
              : limitText(row.position.min) + ' to ' + (row.position.max === null ? 'no limit' : limitText(row.position.max))}</td>
            <td>{status && <span className={'tag subtle status-' + status.tone}>{status.text}</span>}</td>
            <td className={'num' + (row.basic === null || Math.abs(row.basic) < HELD ? ' unavailable' : '')}>{row.basic === null ? '—' : weight(row.basic)}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>

    <h4 className="subsection">Constraint checks</h4>
    <div className="table-wrap">
      <table id="socp-checks" className="data-table">
        <thead><tr>
          <th scope="col">Constraint</th>
          <th scope="col" className="num">Limit</th>
          <th scope="col" className="num">Portfolio</th>
          <th scope="col">Status</th>
        </tr></thead>
        <tbody>{run.checks.map(check => {
          const status = checkStatus(check);
          return <tr key={check.kind + (check.name ?? '')}>
            <th scope="row">{checkNames[check.kind](check.name)}</th>
            <td className={'num' + (check.limit === null ? ' unavailable' : '')}>{check.limit === null ? '—' : check.relation + ' ' + limitText(check.limit)}</td>
            <td className="num">{weight(check.value)}</td>
            <td><span className={'tag subtle status-' + status.tone}>{status.text}</span></td>
          </tr>;
        })}</tbody>
      </table>
    </div>

    <h4 className="subsection">Fit window</h4>
    <div className="table-wrap">
      <table id="socp-fit" className="data-table">
        <thead><tr>
          <th scope="col">Over the fit window, a year</th>
          <th scope="col" className="num">SOCP Markowitz</th>
          <th scope="col" className="num">Basic Markowitz</th>
        </tr></thead>
        <tbody>
          <tr><th scope="row">Mean return</th><td className="num">{pct(run.fit.expectedReturn)}</td>
            <td className="num">{run.markowitzFit ? pct(run.markowitzFit.expectedReturn) : '—'}</td></tr>
          <tr><th scope="row">Volatility</th><td className="num">{pct(run.fit.volatility)}</td>
            <td className="num">{run.markowitzFit ? pct(run.markowitzFit.volatility) : '—'}</td></tr>
        </tbody>
      </table>
    </div>
    <p className="hint table-note">These are what the optimizer saw in the prices it was fitted on, not a forecast. The test period is in the Performance tab.</p>
    <ul id="notes" className="notes">{notes.map((note, i) => <li key={i}>{note}</li>)}</ul>
  </SectionCard>;
}
