import type {Measure} from '../types';

export const seriesColors = ['#188663', '#cf9647', '#426db4', '#9a5ca8', '#d16b57', '#608864', '#796f4f',
  '#4e97a2', '#8b5964', '#646aaf', '#9a7b35'];

const usdFormat = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', maximumFractionDigits: 2});
const weightFormat = new Intl.NumberFormat('en', {style: 'percent', maximumFractionDigits: 2});

export const decimal = (n: number) => n.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
export const pct = (n: number) => (n * 100).toFixed(2) + '%';
export const usd = (n: number) => usdFormat.format(n);
/** A portfolio weight as a percentage. A tiny negative weight that rounds to zero prints as 0%, not −0%. */
export const weight = (n: number) => weightFormat.format(n).replace(/^[-−](?=0(\.0+)?%$)/, '');

export const timestamp = new Intl.DateTimeFormat(undefined, {
  year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  second: '2-digit', fractionalSecondDigits: 3, timeZoneName: 'short'
});

/** Formats a number in the unit the server reports: a fraction as a percentage, USD as currency. */
export function formatValue(n: number | null | undefined, unit: string): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return 'N/A';
  return unit === 'fraction' ? pct(n) : unit === 'USD' ? usd(n) : decimal(n);
}

export function readable(m: Measure): string {
  return m.status !== 'ok' || typeof m.value !== 'number' || !Number.isFinite(m.value)
    ? m.display || 'N/A' : formatValue(m.value, m.unit);
}

export const measureKey = (m: Measure) => [m.group, m.label, m.sourceClass, m.unit].join('|');

const dayFormat = new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'});
const monthFormat = new Intl.DateTimeFormat('en-GB', {month: 'short', year: 'numeric', timeZone: 'UTC'});
const shortDayFormat = new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short', timeZone: 'UTC'});
const integer = new Intl.NumberFormat('en-US', {maximumFractionDigits: 0});

/** 2024-11-04 → 4 Nov 2024. */
export const day = (iso: string) => dayFormat.format(new Date(iso + 'T00:00:00Z'));
/** 2024-11-04 → Nov 2024. */
export const month = (iso: string) => monthFormat.format(new Date(iso + 'T00:00:00Z'));
/** 2024-11-04 → 4 Nov. */
export const shortDay = (iso: string) => shortDayFormat.format(new Date(iso + 'T00:00:00Z'));
export const count = (n: number) => integer.format(n);
export const money = (n: number) => '$' + integer.format(Math.round(n));

/** A fraction as a percentage with an explicit sign: 0.0263 → +2.63%. */
export const signedPct = (n: number) => (n > 0 ? '+' : '') + pct(n);
/** A difference of two fractions in percentage points: 0.0263 → +2.63 pp. */
export const pp = (n: number) => (n > 0 ? '+' : '') + decimal(n * 100) + ' pp';
