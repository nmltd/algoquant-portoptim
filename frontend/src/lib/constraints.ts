import type {AssetLimit, Budget, SocpConstraints} from '../types';

// The constraint form of SOCP Markowitz. The form keeps what was typed, in percent, so that a half-typed
// number such as "-" is not rewritten under the cursor. A request carries fractions of capital.

/** One asset's row. An empty limit takes the default for every asset. */
export interface AssetForm {
  min: string;
  max: string;
  excluded: boolean;
  /** The id of its sector, or '' for none. */
  sector: string;
}

export interface SectorForm {
  /** Stays the same when the sector is renamed, so its assets stay in it. */
  id: string;
  name: string;
  /** Exposure limit in percent, or '' for none. */
  cap: string;
  neutral: boolean;
}

export interface ConstraintForm {
  budget: Budget;
  /** Lowest weight of any asset, in percent. */
  min: string;
  /** Highest weight of any asset, in percent, or '' for none. */
  max: string;
  /** Gross exposure limit in percent, or '' for none. */
  gross: string;
  /** Market impact in basis points: 100 bp is a coefficient of 0.01. */
  impact: string;
  assets: Record<string, AssetForm>;
  sectors: SectorForm[];
}

export const emptyAsset: AssetForm = {min: '', max: '', excluded: false, sector: ''};

export const initialForm: ConstraintForm = {budget: 'invested', min: '0', max: '', gross: '', impact: '0', assets: {}, sectors: []};

/** The portfolio-wide settings a preset fills in. Per-asset limits, sectors and market impact are left as they are. */
type PresetValues = Pick<ConstraintForm, 'budget' | 'min' | 'max' | 'gross'>;

export interface Preset {
  id: string;
  label: string;
  /** A few words under the label. */
  hint: string;
  values: PresetValues;
}

/**
 * Usual sets of portfolio-wide constraints, for a number of assets.
 *
 * The cap of “Diversified” leaves room to be fully invested: twice an equal share, rounded up to 5%, so that
 * seven assets get 30% each and two get 100%.
 */
export function presets(assets: number): Preset[] {
  const cap = Math.min(100, Math.ceil(200 / Math.max(2, assets) / 5) * 5);
  return [
    {id: 'longOnly', label: 'Long only', hint: 'No shorts', values: {budget: 'invested', min: '0', max: '', gross: ''}},
    {id: 'diversified', label: 'Diversified', hint: 'Max ' + cap + '% each', values: {budget: 'invested', min: '0', max: String(cap), gross: ''}},
    {id: 'extension', label: '130/30', hint: 'Shorts to 30%', values: {budget: 'invested', min: '-30', max: '', gross: '160'}},
    {id: 'neutral', label: 'Market neutral', hint: 'Long = short', values: {budget: 'selfFinancing', min: '-50', max: '50', gross: '100'}}
  ];
}

/** The preset whose values the form has now, if any. */
export function activePreset(form: ConstraintForm, assets: number): string | null {
  const same = (a: string, b: string) => a.trim() === b || (a.trim() !== '' && b !== '' && Number(a) === Number(b));
  return presets(assets).find(({values}) => form.budget === values.budget && same(form.min, values.min)
    && same(form.max, values.max) && same(form.gross, values.gross))?.id ?? null;
}

/** A typed percentage as a fraction, or null when the box is empty. Throws naming the box when it is not a number. */
function fraction(text: string, what: string, divisor = 100): number | null {
  if (text.trim() === '') return null;
  const value = Number(text);
  if (!Number.isFinite(value)) throw new Error('Enter a number for ' + what + '.');
  // Twelve significant digits hide the binary noise of the division: 30 / 100 is sent as 0.3.
  return Number((value / divisor).toPrecision(12));
}

/** The sectors that hold at least one of the assets, in the order they were added. */
export function usedSectors(form: ConstraintForm, symbols: string[]): SectorForm[] {
  const used = new Set(symbols.map(symbol => form.assets[symbol]?.sector).filter(Boolean));
  return form.sectors.filter(sector => used.has(sector.id));
}

/**
 * The form as the constraints of a request, for the assets of this run. Limits typed for an asset that is no
 * longer chosen, and sectors left without assets, are not sent.
 */
export function toConstraints(form: ConstraintForm, symbols: string[]): SocpConstraints {
  const min = fraction(form.min, 'the minimum weight');
  if (min === null) throw new Error('Enter the minimum weight: 0 for long only.');
  const sectors = usedSectors(form, symbols);
  for (const sector of sectors)
    if (!sector.name.trim()) throw new Error('Give every sector a name.');
  const names = new Map(sectors.map(sector => [sector.id, sector.name.trim()]));
  const assets: Record<string, AssetLimit> = {};
  for (const symbol of symbols) {
    const row = form.assets[symbol];
    if (!row) continue;
    const limit: AssetLimit = {};
    const low = fraction(row.min, 'the minimum weight of ' + symbol), high = fraction(row.max, 'the maximum weight of ' + symbol);
    if (low !== null) limit.min = low;
    if (high !== null) limit.max = high;
    if (row.excluded) limit.excluded = true;
    if (names.has(row.sector)) limit.sector = names.get(row.sector);
    if (Object.keys(limit).length) assets[symbol] = limit;
  }
  return {
    budget: form.budget, minWeight: min, maxWeight: fraction(form.max, 'the maximum weight'),
    grossExposure: fraction(form.gross, 'the gross exposure limit'),
    impact: fraction(form.impact, 'market impact', 10000) ?? 0,
    assets,
    sectors: sectors.map(sector => ({name: sector.name.trim(), maxExposure: fraction(sector.cap, 'the exposure limit of ' + sector.name.trim()),
      neutral: sector.neutral}))
  };
}

/**
 * A reason the constraints cannot be met that the form can see without the server, or null. The server checks
 * again and checks more; this catches the usual slip, limits too tight to hold the whole portfolio, while it
 * is being typed.
 */
export function conflict(form: ConstraintForm, symbols: string[]): string | null {
  let constraints: SocpConstraints;
  try { constraints = toConstraints(form, symbols); } catch (error) { return (error as Error).message; }
  if (symbols.length < 2) return null;
  const budget = constraints.budget === 'invested' ? 1 : 0;
  let least = 0, most = 0, unbounded = false, shorts = false;
  for (const symbol of symbols) {
    const asset = constraints.assets[symbol];
    if (asset?.excluded) continue;
    const low = asset?.min ?? constraints.minWeight, high = asset?.max ?? constraints.maxWeight;
    if (high !== null && high <= low) return 'The maximum weight of ' + symbol + ' must be above its minimum weight.';
    least += low;
    shorts ||= low < 0;
    if (high === null) unbounded = true; else most += high;
  }
  if (budget === 0 && !shorts) return 'A self-financing portfolio needs short positions. Set a negative minimum weight.';
  if (least > budget + 1e-9) return 'The minimum weights add up to ' + whole(least) + ', above the ' + whole(budget) + ' the portfolio must hold.';
  if (!unbounded && budget > most + 1e-9)
    return 'The maximum weights add up to ' + whole(most) + ', so the portfolio cannot be fully invested.';
  if (budget === 1 && constraints.grossExposure !== null && constraints.grossExposure < 1)
    return 'A fully invested portfolio has a gross exposure of at least 100%.';
  return null;
}

const whole = (fraction: number) => Math.round(fraction * 100) + '%';

/** A limit as it was typed: 30%, -12.5%. */
export const limitText = (fraction: number) => Number((fraction * 100).toPrecision(6)) + '%';

/** Constraints in words, most general first: for the report's facts and its description. */
export function describe(constraints: SocpConstraints): string[] {
  const parts = [constraints.budget === 'invested' ? 'Fully invested' : 'Self-financing'];
  parts.push(constraints.minWeight === 0 ? 'long only' : 'at least ' + limitText(constraints.minWeight) + ' each');
  if (constraints.maxWeight !== null) parts.push('at most ' + limitText(constraints.maxWeight) + ' each');
  if (constraints.grossExposure !== null) parts.push('gross exposure up to ' + limitText(constraints.grossExposure));
  const own = Object.values(constraints.assets);
  const limited = own.filter(asset => asset.min != null || asset.max != null).length;
  const excluded = own.filter(asset => asset.excluded).length;
  if (limited) parts.push(limited + (limited === 1 ? ' asset with its own limits' : ' assets with their own limits'));
  if (excluded) parts.push(excluded + ' excluded');
  if (constraints.sectors.length) parts.push(constraints.sectors.length + (constraints.sectors.length === 1 ? ' sector' : ' sectors'));
  if (constraints.impact > 0) parts.push('market impact ' + Number((constraints.impact * 10000).toPrecision(6)) + ' bp');
  return parts;
}
