import {useState} from 'react';
import {Icon, type IconName} from '../components/Icon';
import {formatValue, seriesColors} from '../lib/format';
import type {Account} from '../types';
import {niceTicks, stepDecimals} from './scale';

type Row = [label: string, ...values: (number | null | undefined)[]];
interface ChartSpec { title: string; icon: IconName; note: string; unit: string; rows: Row[] }

function chartSpecs(accounts: Account[], periodsPerYear: number): ChartSpec[] {
  const metric = (account: Account, sourceClass: string) =>
    account.measures.find(m => m.sourceClass === sourceClass && m.status === 'ok')?.value;
  const stat = (label: string, field: keyof Account['stats']): Row => [label, ...accounts.map(a => a.stats[field])];
  const measure = (label: string, sourceClass: string): Row => [label, ...accounts.map(a => metric(a, sourceClass))];
  return [
    {title: 'Return', icon: 'trendUp', note: 'Higher is better', unit: 'fraction',
      rows: [stat('Total return', 'totalReturn'), stat('Annualized return', 'cagr')]},
    {title: 'Risk', icon: 'risk', note: 'Closer to zero is better', unit: 'fraction',
      rows: [stat('Max drawdown', 'maxDrawdown'), stat('Volatility', 'annualizedVolatility')]},
    {title: 'Risk-adjusted return', icon: 'gauge', note: 'Higher is better', unit: 'ratio',
      rows: [stat('Sharpe (×√' + periodsPerYear + ')', 'sharpe'),
        measure('Sortino (monthly)', 'SortinoRatioMonthlyAnnualized'), measure('Calmar', 'CalmarRatio')]},
    {title: 'Value of $1', icon: 'layers', note: 'Invested at the start of the test', unit: accounts[0].valueUnit || 'USD',
      rows: [stat('Final value', 'finalNav'), stat('Profit', 'pnl')]}
  ];
}

// Plot geometry in viewBox units, close to one unit per pixel at the usual card width.
const WIDTH = 520, HEIGHT = 250;
const LEFT = 52, RIGHT = 8, TOP = 12, BOTTOM = 214;
const COLUMN = 22, SLOT = 66, CORNER = 4;
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** A column from the zero line to its value: rounded at the value end, square at the baseline. */
function columnPath(x: number, zero: number, end: number): string {
  const up = end < zero;
  const tip = up ? Math.min(end, zero - 2) : Math.max(end, zero + 2);
  const r = Math.min(CORNER, Math.abs(tip - zero));
  const shoulder = tip + (up ? r : -r);
  return 'M' + x + ' ' + zero + 'V' + shoulder + 'Q' + x + ' ' + tip + ' ' + (x + r) + ' ' + tip
    + 'H' + (x + COLUMN - r) + 'Q' + (x + COLUMN) + ' ' + tip + ' ' + (x + COLUMN) + ' ' + shoulder + 'V' + zero + 'Z';
}

/**
 * Grouped columns for one set of statistics on a shared value axis. Positive values rise above the zero line
 * and negative ones hang below it.
 */
function ComparisonChart({spec, names, hidden, live}: {spec: ChartSpec; names: string[]; hidden: ReadonlySet<number>; live: boolean}) {
  const [active, setActive] = useState<string | null>(null);
  const {title, unit, rows} = spec;
  const shown = rows.flatMap(row => row.slice(1).filter((v, k) => !hidden.has(k) && isNumber(v)) as number[]);
  const ticks = niceTicks(Math.min(0, ...shown), Math.max(0, ...shown));
  const low = ticks[0], high = ticks.at(-1)!;
  const y = (v: number) => BOTTOM - (v - low) / (high - low) * (BOTTOM - TOP);
  const decimals = stepDecimals(ticks[1] - ticks[0]);
  const tickText = (v: number) => (unit === 'fraction' ? (v * 100).toFixed(Math.max(0, decimals - 2)) + '%' : v.toFixed(decimals))
    .replace('-', '−');
  const band = (WIDTH - LEFT - RIGHT) / rows.length;
  const slot = Math.min(SLOT, band / names.length);

  return <section className="comparison-chart">
    <div className="comparison-head">
      <h4><Icon name={spec.icon}/>{title}</h4>
      <span className="hint">{spec.note}</span>
    </div>
    <svg viewBox={'0 0 ' + WIDTH + ' ' + HEIGHT} role="img" aria-label={title + ' comparison: ' + names.join(', ')}>
      {ticks.map(tick => <g key={tick}>
        <line x1={LEFT} x2={WIDTH - RIGHT} y1={y(tick)} y2={y(tick)} className={tick === 0 ? 'zero-line' : 'tick-line'}/>
        <text x={LEFT - 8} y={y(tick) + 4} textAnchor="end" className="tick-label">{tickText(tick)}</text>
      </g>)}
      {rows.map(([label, ...values], i) => {
        const centre = LEFT + band * (i + .5);
        return <g key={i}>
          <text x={centre} y={HEIGHT - 12} textAnchor="middle" className="bar-label">{label}</text>
          {values.map((v, k) => {
            if (hidden.has(k)) return null;
            const left = centre - slot * names.length / 2 + slot * k, middle = left + slot / 2;
            if (!isNumber(v)) return <text key={k} x={middle} y={y(0) - 6} textAnchor="middle" className="bar-missing">N/A</text>;
            const id = i + '-' + k, end = y(v), up = v >= 0;
            const tip = names[k] + ' · ' + label + ': ' + formatValue(v, unit);
            return <g key={k} className={active && active !== id ? 'column dim' : 'column'}>
              <path d={columnPath(middle - COLUMN / 2, y(0), end)} style={{fill: seriesColors[k % seriesColors.length]}}
                className={'bar ' + (up ? 'pos' : 'neg')}/>
              <text x={middle} y={up ? Math.min(end, y(0) - 2) - 6 : Math.max(end, y(0) + 2) + 15} textAnchor="middle"
                className="bar-number">{formatValue(v, unit)}</text>
              <rect x={left} y={TOP} width={slot} height={BOTTOM - TOP} className="bar-target" role="img" aria-label={tip}
                tabIndex={live ? 0 : undefined} onPointerEnter={() => setActive(id)} onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(id)} onBlur={() => setActive(null)}><title>{tip}</title></rect>
            </g>;
          })}
        </g>;
      })}
    </svg>
  </section>;
}

/** One legend for all four charts. In the live report each entry also shows or hides its series. */
function Legend({names, hidden, onToggle}: {names: string[]; hidden: ReadonlySet<number>; onToggle?: (k: number) => void}) {
  const key = (k: number) => <svg className="swatch" viewBox="0 0 10 10" aria-hidden="true">
    <rect width={10} height={10} rx={2} style={{fill: seriesColors[k % seriesColors.length]}}/></svg>;
  return <div className="comparison-legend" role={onToggle ? 'group' : undefined} aria-label={onToggle ? 'Portfolios shown' : undefined}>
    {names.map((name, k) => onToggle
      ? <button key={k} type="button" className="chip" aria-pressed={!hidden.has(k)} onClick={() => onToggle(k)}>{key(k)}{name}</button>
      : <span key={k} className="chip">{key(k)}{name}</span>)}
  </div>;
}

export function ComparisonCharts({accounts, periodsPerYear, live}: {accounts: Account[]; periodsPerYear: number; live: boolean}) {
  const [hidden, setHidden] = useState<ReadonlySet<number>>(new Set());
  const names = accounts.map(a => a.name);
  const toggle = (k: number) => setHidden(current => {
    const next = new Set(current);
    if (!next.delete(k)) next.add(k);
    return next;
  });
  return <>
    <Legend names={names} hidden={hidden} onToggle={live ? toggle : undefined}/>
    {chartSpecs(accounts, periodsPerYear).map(spec =>
      <ComparisonChart key={spec.title} spec={spec} names={names} hidden={hidden} live={live}/>)}
  </>;
}
