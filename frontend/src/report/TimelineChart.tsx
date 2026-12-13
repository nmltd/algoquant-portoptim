import {useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent} from 'react';
import {SectionCard} from '../components/Card';
import {day, month, pct, seriesColors, shortDay} from '../lib/format';
import type {ReportPoint, ReportView} from '../types';
import {rangeTicks, stepDecimals} from './scale';
import {moveWindow, NARROW, pointAt, timelineScale, WIDE, type ChartGeometry, type HistoryAction,
  type TimelineField} from './timeline';

const viewBox = (g: ChartGeometry) => '0 0 ' + g.viewWidth + ' ' + g.viewHeight;
const PHONE = '(max-width: 640px)';

/** Whether the page is phone-width, following the window as it resizes. */
function usePhoneWidth() {
  const [phone, setPhone] = useState(() => window.matchMedia?.(PHONE).matches ?? false);
  useEffect(() => {
    const query = window.matchMedia?.(PHONE);
    if (!query) return;
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return phone;
}
const DRAWDOWN_COLOR = 'var(--drawdown)';

const fieldText = {
  nav: {title: 'Growth of $1', subtitle: 'Value of $1 invested at the start of the test period'},
  drawdown: {title: 'Drawdown', subtitle: 'Decline from the previous high'}
};

/** An axis label with `places` decimals in the value's own scale; drawdown is a fraction shown as a percentage. */
const axisValue = (field: TimelineField, value: number, places: number) =>
  (field === 'nav' ? '$' + value.toFixed(Math.max(2, places)) : (value * 100).toFixed(Math.max(0, places - 2)) + '%').replace('-', '−');
const pointValue = (field: TimelineField, value: number) => field === 'nav' ? '$' + value.toFixed(3) : pct(value);
const lineColor = (field: TimelineField, series: number) =>
  field === 'drawdown' && series === 0 ? DRAWDOWN_COLOR : seriesColors[series % seriesColors.length];

/** A few evenly spaced date labels, as months for long spans and days for short ones. */
function dateTicks(points: ReportPoint[], most: number) {
  const n = points.length, slots = Math.min(most, n);
  const days = (Date.parse(points[n - 1].date) - Date.parse(points[0].date)) / 864e5;
  const label = days > 150 ? month : shortDay;
  const ticks: {index: number; label: string}[] = [];
  for (let i = 0; i < slots; i++) {
    const index = slots === 1 ? 0 : Math.round(i * (n - 1) / (slots - 1));
    const text = label(points[index].date);
    if (!ticks.length || ticks.at(-1)!.label !== text) ticks.push({index, label: text});
  }
  return ticks;
}

interface PlotProps {
  points: ReportPoint[];
  names: string[];
  field: TimelineField;
  /** Index of the hovered point within `points`, for the crosshair and tooltip. */
  hover?: number | null;
  geometry?: ChartGeometry;
  /** Draw the hovered values in a box on the chart. Off on phones, where the line under the chart shows them. */
  tip?: boolean;
}

/** Axes, a shaded area for the first series and one line per series. Shared by the live chart and the HTML export. */
export function TimelinePlot({points, names, field, hover = null, geometry: g = WIDE, tip = true}: PlotProps) {
  const gradient = 'fill' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const {min, max, x, y} = timelineScale(points, field, g);
  const plotRight = g.plotLeft + g.plotWidth;
  const ticks = rangeTicks(min, max);
  const places = stepDecimals(ticks.length > 1 ? ticks[1] - ticks[0] : 1);
  const baseline = field === 'nav' ? 1 : 0;
  const line = (series: number) => points.map((point, k) => x(k) + ',' + y(point[field][series])).join(' ');
  const floor = field === 'nav' ? y(min) : y(Math.min(max, 0));
  const area = line(0) + ' ' + x(points.length - 1) + ',' + floor + ' ' + x(0) + ',' + floor;
  const hovered = hover !== null ? points[hover] : undefined;
  const tipWidth = 260, tipHeight = 34 + names.length * 24;
  const hoverX = hover !== null ? x(hover) : 0;
  const tipX = hoverX > g.plotLeft + g.plotWidth / 2 ? hoverX - 16 - tipWidth : hoverX + 16;
  const areaColor = field === 'nav' ? seriesColors[0] : DRAWDOWN_COLOR;
  return <>
    <defs>
      <linearGradient id={gradient} x1="0" x2="0" y1={field === 'nav' ? '0' : '1'} y2={field === 'nav' ? '1' : '0'}>
        <stop offset="0%" style={{stopColor: areaColor}} stopOpacity=".24"/>
        <stop offset="100%" style={{stopColor: areaColor}} stopOpacity="0"/>
      </linearGradient>
    </defs>
    {ticks.map((tick, i) => <g key={i}>
      <line x1={g.plotLeft} x2={plotRight} y1={y(tick)} y2={y(tick)} className="grid-lines"/>
      <text x={g.plotLeft - 10} y={y(tick) + 4} textAnchor="end" className="axis">{axisValue(field, tick, places)}</text>
    </g>)}
    {baseline >= min && baseline <= max &&
      <line x1={g.plotLeft} x2={plotRight} y1={y(baseline)} y2={y(baseline)} className="baseline"/>}
    {dateTicks(points, g.dateTicks).map(tick => <text key={tick.index} x={x(tick.index)} y={g.plotBottom + 26} className="axis"
      textAnchor={tick.index === 0 ? 'start' : tick.index === points.length - 1 ? 'end' : 'middle'}>{tick.label}</text>)}
    <polygon points={area} fill={'url(#' + gradient + ')'} className="chart-area"/>
    {names.map((_, i) => names.length - 1 - i).map(i =>
      <polyline key={i} points={line(i)} fill="none" style={{stroke: lineColor(field, i)}} strokeWidth={i ? 1.8 : 2.4}
        strokeDasharray={i ? '6 4' : undefined} strokeLinejoin="round" pathLength={i ? undefined : 1}
        className={i ? 'chart-line peer' : 'chart-line main'}/>)}
    {hovered && <g className="crosshair" aria-hidden="true">
      <line x1={hoverX} x2={hoverX} y1={g.plotTop} y2={g.plotBottom}/>
      {names.map((_, i) => <circle key={i} cx={hoverX} cy={y(hovered[field][i])} r={5} style={{fill: lineColor(field, i)}}/>)}
      {tip && <g className="chart-tip" transform={'translate(' + tipX + ',' + (g.plotTop + 6) + ')'}>
        <rect width={tipWidth} height={tipHeight} rx={8}/>
        <text x={14} y={24} className="tip-date">{day(hovered.date)}</text>
        {names.map((name, i) => <g key={i} transform={'translate(14,' + (50 + i * 24) + ')'}>
          <circle cx={5} cy={-5} r={5} style={{fill: lineColor(field, i)}}/>
          <text x={18} y={0}>{name}</text>
          <text x={tipWidth - 28} y={0} textAnchor="end" className="tip-value">{pointValue(field, hovered[field][i])}</text>
        </g>)}
      </g>}
    </g>}
  </>;
}

const chartKeys: Record<string, HistoryAction> = {'+': 'in', '=': 'in', '-': 'out', ArrowLeft: 'left', ArrowRight: 'right', Home: 'reset'};
const historyButtons: [HistoryAction, string, string][] = [
  ['in', 'Zoom in', '+'], ['out', 'Zoom out', '−'], ['left', 'Earlier', '←'], ['right', 'Later', '→'], ['reset', 'Reset view', '↺']
];

function Legend({names, field}: {names: string[]; field: TimelineField}) {
  return <div id="equity-legend" className={'legend' + (field === 'drawdown' ? ' drawdown' : '')}>
    {names.map((name, i) => <span key={i} className={'series-' + i}>{name}</span>)}
  </div>;
}

/** Growth of $1 or drawdown over the test period, with zoom, pan and a hover readout. */
export function TimelineChart({report}: {report: ReportView}) {
  const total = report.points.length;
  const [field, setField] = useState<TimelineField>('nav');
  const [view, setView] = useState({start: 0, size: total});
  const [hover, setHover] = useState<number | null>(null);
  const chart = useRef<SVGSVGElement>(null);
  const phone = usePhoneWidth();
  const geometry = phone ? NARROW : WIDE;
  const points = report.points.slice(view.start, view.start + view.size);

  const change = (action: HistoryAction) => {
    setView(current => moveWindow(current, action, total));
    setHover(null);
  };
  const show = (next: TimelineField) => {
    setField(next);
    setHover(null);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const action = chartKeys[event.key];
    if (!action) return;
    event.preventDefault();
    change(action);
  };
  const onPointerMove = (event: PointerEvent) => {
    const transform = chart.current?.getScreenCTM();
    if (!transform) return;
    const x = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse()).x;
    setHover(pointAt(x, view.size, geometry));
  };
  const hovered = hover !== null ? points[hover] : undefined;
  const readout = hovered
    ? [day(hovered.date), ...report.names.map((name, i) => name + ': ' + pointValue(field, hovered[field][i]))].join(' · ')
    : 'Showing ' + day(points[0].date) + ' – ' + day(points.at(-1)!.date);

  return <SectionCard icon={field === 'nav' ? 'performance' : 'drawdown'} className="market-history" titleId="chart-title"
    title={fieldText[field].title} subtitle={fieldText[field].subtitle}
    actions={<div className="segmented" role="group" aria-label="Chart shows">
      <button type="button" aria-pressed={field === 'nav'} onClick={() => show('nav')}>Growth of $1</button>
      <button type="button" aria-pressed={field === 'drawdown'} onClick={() => show('drawdown')}>Drawdown</button>
    </div>}>
    <div className="chart-toolbar">
      <Legend names={report.names} field={field}/>
      <div className="measure-tools history-tools" role="group" aria-label="History chart controls">
        {historyButtons.map(([action, label, symbol]) => <button key={action} type="button" className="btn small"
          data-history-action={action} title={label} aria-label={label} onClick={() => change(action)}>{symbol}</button>)}
      </div>
    </div>
    <svg id="chart" ref={chart} tabIndex={0} viewBox={viewBox(geometry)} role="img" aria-labelledby="chart-title"
      aria-describedby="history-help" onKeyDown={onKeyDown} onPointerMove={onPointerMove} onPointerLeave={() => setHover(null)}
      onDoubleClick={() => change('reset')}>
      <TimelinePlot points={points} names={report.names} field={field} hover={hover} geometry={geometry} tip={!phone}/>
    </svg>
    <div className="chart-foot">
      <output id="chart-values" className="hint">{readout}</output>
      <p id="history-help" className="hint">Keys: + − zoom · ← → pan · Home reset</p>
    </div>
  </SectionCard>;
}

/** Full-range growth and drawdown charts for the downloadable report. */
export function StaticTimeline({report}: {report: ReportView}) {
  return <>
    <SectionCard icon="performance" className="market-history" titleId="chart-title" title={fieldText.nav.title}
      subtitle={fieldText.nav.subtitle}>
      <Legend names={report.names} field="nav"/>
      <svg id="chart" viewBox={viewBox(WIDE)} role="img" aria-labelledby="chart-title">
        <TimelinePlot points={report.points} names={report.names} field="nav"/>
      </svg>
    </SectionCard>
    <SectionCard icon="drawdown" className="market-history" title={fieldText.drawdown.title} subtitle={fieldText.drawdown.subtitle}>
      <Legend names={report.names} field="drawdown"/>
      <svg id="export-drawdown" viewBox={viewBox(WIDE)} role="img" aria-label="Drawdown">
        <TimelinePlot points={report.points} names={report.names} field="drawdown"/>
      </svg>
    </SectionCard>
  </>;
}
