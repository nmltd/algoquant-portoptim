/**
 * Round, evenly spaced axis values that include zero and cover low..high. An extra step is added beyond a
 * non-zero extreme that sits within `room` of the axis end, so a value label fits past the column's cap.
 */
export function niceTicks(low: number, high: number, target = 4, room = 0.12): number[] {
  const min = Math.min(0, low), max = Math.max(0, high);
  const span = max - min || 1;
  const raw = span / target;
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  const step = (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10) * power;
  let first = Math.floor(min / step + 1e-9), last = Math.ceil(max / step - 1e-9);
  if (max > 0 && last * step - max < room * span) last++;
  if (min < 0 && min - first * step < room * span) first--;
  if (first === last) last++;
  const ticks = [];
  for (let i = first; i <= last; i++) ticks.push(Number((i * step).toFixed(10)));
  return ticks;
}

/**
 * Round, evenly spaced axis values inside low..high, for a line chart whose axis need not start at zero:
 * 0.78..1.73 gives 0.8, 1.0, 1.2, 1.4, 1.6.
 */
export function rangeTicks(low: number, high: number, target = 5): number[] {
  const span = high - low;
  if (!(span > 0)) return [low];
  const raw = span / target;
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  const step = (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10) * power;
  const ticks = [];
  for (let i = Math.ceil(low / step - 1e-9); i <= Math.floor(high / step + 1e-9); i++) ticks.push(Number((i * step).toFixed(10)));
  return ticks;
}

/** The fewest decimal places that print a tick step exactly, e.g. 0.25 needs two. */
export function stepDecimals(step: number): number {
  for (let places = 0; places < 8; places++)
    if (Math.abs(step * 10 ** places - Math.round(step * 10 ** places)) < 1e-9) return places;
  return 8;
}
