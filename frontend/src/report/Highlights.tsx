import {Icon} from '../components/Icon';
import {count, day, decimal, formatValue, money, pct, pp, signedPct} from '../lib/format';
import type {ReportView} from '../types';

interface TileSpec {
  key: string;
  label: string;
  unit: 'fraction' | 'ratio';
  better: 'higher' | 'lower';
  /** Colour the value green or red by its sign, as for returns. */
  signed?: boolean;
  /** What the statistic means, shown as a tooltip. */
  note: string;
}

const tiles: TileSpec[] = [
  {key: 'totalReturn', label: 'Total return', unit: 'fraction', better: 'higher', signed: true,
    note: 'Total gain over the test period'},
  {key: 'annualReturn', label: 'Annualized return', unit: 'fraction', better: 'higher', signed: true,
    note: 'Total return scaled to one year of trading periods'},
  {key: 'volatility', label: 'Volatility', unit: 'fraction', better: 'lower',
    note: 'Annualized standard deviation of returns'},
  {key: 'sharpe', label: 'Sharpe ratio', unit: 'ratio', better: 'higher',
    note: 'Annualized return per unit of volatility, with a zero risk-free rate'},
  {key: 'maxDrawdown', label: 'Max drawdown', unit: 'fraction', better: 'higher', signed: true,
    note: 'Largest fall from a previous high'}
];

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const signClass = (v: number) => v > 0 ? 'pos' : v < 0 ? 'neg' : '';

/** Headline statistics of the strategy, each compared with the benchmark. */
export function KpiTiles({report}: {report: ReportView}) {
  const [strategy, benchmark] = report.stats;
  const [name, benchmarkName] = report.names;
  return <div className="kpis">{tiles.map(tile => {
    const value = strategy?.[tile.key], other = benchmark?.[tile.key];
    let delta = null;
    if (isNumber(value) && isNumber(other) && value !== other) {
      const better = tile.better === 'higher' ? value > other : value < other;
      const text = tile.unit === 'fraction' ? pp(value - other) : (value > other ? '+' : '') + decimal(value - other);
      delta = <span className={'delta ' + (better ? 'good' : 'bad')}
        title={name + ' is ' + (better ? 'better' : 'worse') + ' than ' + benchmarkName}>
        {value > other ? '▲' : '▼'} {text}<span className="visually-hidden">{better ? ', better' : ', worse'}</span>
      </span>;
    }
    return <div key={tile.key} className="card kpi" title={tile.note}>
      <p className="kpi-label">{tile.label}</p>
      <p className={'kpi-value' + (tile.signed && isNumber(value) ? ' ' + signClass(value) : '')}>{formatValue(value, tile.unit)}</p>
      <dl className="kpi-rows">
        <div><dt>{benchmarkName}</dt><dd>{formatValue(other, tile.unit)}</dd></div>
        <div><dt>Difference</dt><dd>{delta ?? '—'}</dd></div>
      </dl>
    </div>;
  })}</div>;
}

/** Facts derived from the daily equity curve of the test period. */
export function testHighlights(report: ReportView) {
  const points = report.points;
  const returns = points.slice(1).map((point, i) => point.nav.map((nav, k) => nav / points[i].nav[k] - 1));
  let best = 0, worst = 0, ahead = 0;
  returns.forEach((r, i) => {
    if (r[0] > returns[best][0]) best = i;
    if (r[0] < returns[worst][0]) worst = i;
    if (r[0] > r[1]) ahead++;
  });
  const last = points.at(-1)!;
  return {
    first: points[0].date, last: last.date, days: returns.length,
    growth: last.nav.map(nav => nav * 10_000),
    excess: last.nav[0] - last.nav[1],
    best: returns.length ? {value: returns[best][0], date: points[best + 1].date} : null,
    worst: returns.length ? {value: returns[worst][0], date: points[worst + 1].date} : null,
    ahead: returns.length ? ahead / returns.length : null,
    drawdown: last.drawdown[0]
  };
}

export function SummaryStrip({report}: {report: ReportView}) {
  const h = testHighlights(report);
  const [name, benchmarkName] = report.names;
  const cells = [
    {label: 'Growth of $10,000', value: money(h.growth[0]), tone: '', sub: benchmarkName + ' ' + money(h.growth[1])},
    {label: 'Excess return', value: pp(h.excess), tone: signClass(h.excess), sub: 'vs ' + benchmarkName.toLowerCase()},
    {label: 'Best day', value: h.best ? signedPct(h.best.value) : 'N/A', tone: 'pos', sub: h.best ? day(h.best.date) : ''},
    {label: 'Worst day', value: h.worst ? signedPct(h.worst.value) : 'N/A', tone: 'neg', sub: h.worst ? day(h.worst.date) : ''},
    {label: 'Days ahead', value: h.ahead === null ? 'N/A' : pct(h.ahead), tone: '',
      sub: 'of ' + count(h.days) + ' days'},
    {label: 'Current drawdown', value: h.drawdown < 0 ? pct(h.drawdown) : 'At high', tone: h.drawdown < 0 ? 'neg' : 'pos',
      sub: h.drawdown < 0 ? 'below previous high' : 'on the last test day'}
  ];
  return <section className="card strip" aria-labelledby="strip-heading">
    <div className="strip-head">
      <h3 id="strip-heading"><Icon name="calendar"/>Test period · {name}</h3>
      <span className="strip-range">{day(h.first)} – {day(h.last)} · {count(h.days)} returns</span>
    </div>
    <dl className="strip-cells">{cells.map(cell => <div key={cell.label} className="strip-cell">
      <dt>{cell.label}</dt>
      <dd className={'mono ' + cell.tone}>{cell.value}</dd>
      <dd className="strip-sub">{cell.sub}</dd>
    </div>)}</dl>
  </section>;
}
