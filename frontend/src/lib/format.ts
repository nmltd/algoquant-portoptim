import type {Measure} from '../types';

/**
 * Report series colours, as CSS variables so they follow the light or dark theme (see style.css). Charts set them
 * through React's `style`, which the strict CSP allows, rather than SVG attributes, where `var()` is not reliable.
 */
export const seriesColors = ['--s0', '--s1', '--s2', '--s3', '--s4', '--s5'].map(name => 'var(' + name + ')');

const usdFormat = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', maximumFractionDigits: 2});
const weightFormat = new Intl.NumberFormat('en', {style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2});

export const decimal = (n: number) => n.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
export const pct = (n: number) => (n * 100).toFixed(2) + '%';
export const usd = (n: number) => usdFormat.format(n);
/** A portfolio weight as a percentage to two places. A tiny negative weight that rounds to zero prints as 0.00%, not −0.00%. */
export const weight = (n: number) => weightFormat.format(n).replace(/^[-−](?=0(\.0+)?%$)/, '');

export const timestamp = new Intl.DateTimeFormat(undefined, {
  year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  second: '2-digit', fractionalSecondDigits: 3, timeZoneName: 'short'
});

/** Units that count things: a whole value is shown without decimals, as 17 and not 17.00. */
const countUnits = new Set(['count', 'calendar days']);

/** Formats a number in the unit the server reports: a fraction as a percentage, USD as currency. */
export function formatValue(n: number | null | undefined, unit: string): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return 'N/A';
  if (countUnits.has(unit) && Number.isInteger(n)) return count(n);
  return unit === 'fraction' ? pct(n) : unit === 'USD' ? usd(n) : decimal(n);
}

const constantWords: Record<string, string> = {PNL: 'P&L', STDEV: 'standard deviation'};
const ordinal = (n: number) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');

/**
 * A measure's label as shown on screen. The library names some measures by its constants, such as
 * "PNL / PERCENTILE_10" or "Maximum exposure / LONG"; those parts become plain words. Downloads keep the
 * library's own labels.
 */
export function measureLabel(label: string): string {
  const text = label.split(' / ').map(part => {
    if (!/^[A-Z][A-Z0-9_]+$/.test(part)) return part;
    const percentile = /^PERCENTILE_(\d+)$/.exec(part);
    return percentile ? ordinal(Number(percentile[1])) + ' percentile'
      : constantWords[part] ?? part.toLowerCase().replaceAll('_', ' ');
  }).join(' / ').replace(/ \/ 1 years$/, ' / 1 year');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function readable(m: Measure): string {
  return m.status !== 'ok' || typeof m.value !== 'number' || !Number.isFinite(m.value)
    ? m.display || 'N/A' : formatValue(m.value, m.unit);
}

export const measureKey = (m: Measure) => [m.group, m.label, m.sourceClass, m.unit].join('|');

// Month names are spelled out here because browsers disagree on the short form of September (Sep or Sept).
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function dateParts(iso: string) {
  const date = new Date(iso + 'T00:00:00Z');
  return {day: date.getUTCDate(), month: MONTHS[date.getUTCMonth()], year: date.getUTCFullYear()};
}
const integer = new Intl.NumberFormat('en-US', {maximumFractionDigits: 0});

/** 2024-11-04 → 4 Nov 2024. */
export const day = (iso: string) => { const d = dateParts(iso); return d.day + ' ' + d.month + ' ' + d.year; };
/** 2024-11-04 → Nov 2024. */
export const month = (iso: string) => { const d = dateParts(iso); return d.month + ' ' + d.year; };
/** 2024-11-04 → 4 Nov. */
export const shortDay = (iso: string) => { const d = dateParts(iso); return d.day + ' ' + d.month; };
export const count = (n: number) => integer.format(n);
export const money = (n: number) => '$' + integer.format(Math.round(n));

/** A fraction as a percentage with an explicit sign: 0.0263 → +2.63%. */
export const signedPct = (n: number) => (n > 0 ? '+' : '') + pct(n);
/** A difference of two fractions in percentage points: 0.0263 → +2.63 pp. */
export const pp = (n: number) => (n > 0 ? '+' : '') + decimal(n * 100) + ' pp';
