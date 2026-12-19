import {activePreset, conflict, emptyAsset, presets, usedSectors, type AssetForm, type ConstraintForm, type SectorForm} from '../lib/constraints';
import {Icon} from './Icon';

interface Props {
  /** The assets of the run as the form names them now. */
  symbols: string[];
  value: ConstraintForm;
  onChange: (value: ConstraintForm) => void;
}

const NEW_SECTOR = '+new';

/** The first of “Sector 1”, “Sector 2”… that no sector has yet. */
function nextSectorName(sectors: SectorForm[]): string {
  for (let i = 1; ; i++) if (!sectors.some(sector => sector.name === 'Sector ' + i)) return 'Sector ' + i;
}

/** An id no sector of the form has had: ids are never reused, so an asset cannot join a sector by accident. */
function nextSectorId(form: ConstraintForm): string {
  const taken = [...form.sectors.map(sector => sector.id), ...Object.values(form.assets).map(asset => asset.sector)];
  return String(1 + Math.max(0, ...taken.map(Number).filter(Number.isFinite)));
}

/**
 * The constraints of an SOCP Markowitz run: presets and portfolio-wide limits first, which are all most runs
 * need, then a row per asset for its own limits, its sector and the black list, then the sectors' limits.
 */
export function ConstraintEditor({symbols, value, onChange}: Props) {
  const set = (changes: Partial<ConstraintForm>) => onChange({...value, ...changes});
  const setAsset = (symbol: string, changes: Partial<AssetForm>) =>
    set({assets: {...value.assets, [symbol]: {...emptyAsset, ...value.assets[symbol], ...changes}}});
  const setSector = (id: string, changes: Partial<SectorForm>) =>
    set({sectors: value.sectors.map(sector => sector.id === id ? {...sector, ...changes} : sector)});

  const chooseSector = (symbol: string, choice: string) => {
    if (choice !== NEW_SECTOR) return setAsset(symbol, {sector: choice});
    const sector = {id: nextSectorId(value), name: nextSectorName(value.sectors), cap: '', neutral: false};
    onChange({...value, sectors: [...value.sectors, sector],
      assets: {...value.assets, [symbol]: {...emptyAsset, ...value.assets[symbol], sector: sector.id}}});
  };

  const active = activePreset(value, symbols.length);
  const shown = usedSectors(value, symbols);
  const problem = conflict(value, symbols);
  const custom = symbols.filter(symbol => {
    const row = value.assets[symbol];
    return row && (row.min.trim() || row.max.trim() || row.excluded || shown.some(sector => sector.id === row.sector));
  }).length;
  const number = (id: string, key: 'min' | 'max' | 'gross' | 'impact', label: string, title: string, placeholder?: string) => <div>
    <label htmlFor={id}>{label}</label>
    <input id={id} name={id} type="number" step="any" inputMode="decimal" value={value[key]} placeholder={placeholder} title={title}
      onChange={event => set({[key]: event.target.value})}/>
  </div>;

  return <div className="constraints">
    <div className="segmented wide presets constraint-presets" role="group" aria-label="Constraint presets">
      {presets(symbols.length).map(preset => <button key={preset.id} type="button" aria-pressed={active === preset.id}
        onClick={() => set(preset.values)}><b>{preset.label}</b> <span>{preset.hint}</span></button>)}
    </div>

    <label id="budget-label">Budget</label>
    <div className="segmented wide" role="group" aria-labelledby="budget-label">
      <button type="button" aria-pressed={value.budget === 'invested'} onClick={() => set({budget: 'invested'})}
        title="The weights add up to 100%: all the capital is in the assets.">Fully invested</button>
      <button type="button" aria-pressed={value.budget === 'selfFinancing'} onClick={() => set({budget: 'selfFinancing'})}
        title="The weights add up to 0%: the short positions pay for the long ones.">Self-financing</button>
    </div>
    <p className="hint field-hint">{value.budget === 'invested' ? 'Weights add up to 100%.' : 'Weights add up to 0%: longs are paid for by shorts.'}</p>

    <div className="fields">
      {number('minWeight', 'min', 'Min weight, %', 'The lowest weight of any asset. 0 is long only; -30 lets each asset be sold short up to 30% of capital.')}
      {number('maxWeight', 'max', 'Max weight, %', 'The highest weight of any asset. Leave empty for no limit.', 'No limit')}
    </div>
    <div className="fields">
      {number('grossExposure', 'gross', 'Gross exposure, %', 'A limit on long plus short positions together, as a share of capital. Leave empty for no limit.', 'No limit')}
      {number('impact', 'impact', 'Market impact, bp', 'A cost of trading charged in the fit: this many basis points for a position of 100%, growing with the position to the power 1.5. 0 for none.')}
    </div>

    <details className="constraint-details">
      <summary><Icon name="sliders"/><span>Per-asset limits and sectors</span>
        {custom > 0 && <span className="count-badge">{custom}</span>}<Icon name="chevron" className="chevron"/></summary>
      {symbols.length === 0
        ? <p className="hint">Choose the assets in step 1 to set limits for each.</p>
        : <table className="limits-table">
          <thead><tr>
            <th scope="col">Asset</th>
            <th scope="col" title="This asset's own minimum weight. Empty uses the minimum above.">Min %</th>
            <th scope="col" title="This asset's own maximum weight. Empty uses the maximum above.">Max %</th>
            <th scope="col" title="Assets in the same sector share its exposure limit.">Sector</th>
            <th scope="col" title="Black list: hold none of this asset."><span aria-hidden="true">Skip</span><span className="visually-hidden">Exclude</span></th>
          </tr></thead>
          <tbody>{symbols.map(symbol => {
            const row = value.assets[symbol] ?? emptyAsset;
            const sector = shown.some(item => item.id === row.sector) || value.sectors.some(item => item.id === row.sector) ? row.sector : '';
            return <tr key={symbol} className={row.excluded ? 'excluded' : undefined}>
              <th scope="row" title={symbol}>{symbol}</th>
              <td><input type="number" step="any" inputMode="decimal" aria-label={symbol + ' minimum weight, %'} value={row.min}
                placeholder={row.excluded ? '' : value.min || '0'} disabled={row.excluded} onChange={event => setAsset(symbol, {min: event.target.value})}/></td>
              <td><input type="number" step="any" inputMode="decimal" aria-label={symbol + ' maximum weight, %'} value={row.max}
                placeholder={row.excluded ? '' : value.max || '∞'} disabled={row.excluded} onChange={event => setAsset(symbol, {max: event.target.value})}/></td>
              <td><select aria-label={symbol + ' sector'} value={sector} onChange={event => chooseSector(symbol, event.target.value)}>
                <option value="">None</option>
                {value.sectors.map(item => <option key={item.id} value={item.id}>{item.name || 'Unnamed'}</option>)}
                <option value={NEW_SECTOR}>New sector…</option>
              </select></td>
              <td className="skip"><input type="checkbox" aria-label={'Exclude ' + symbol} checked={row.excluded}
                onChange={event => setAsset(symbol, {excluded: event.target.checked})}/></td>
            </tr>;
          })}</tbody>
        </table>}
      {shown.length > 0 && <ul className="sector-list" aria-label="Sectors">{shown.map((sector, index) => {
        const members = symbols.filter(symbol => value.assets[symbol]?.sector === sector.id);
        return <li key={sector.id}>
          <input className="sector-name" aria-label={'Name of sector ' + (index + 1)} value={sector.name} maxLength={40}
            onChange={event => setSector(sector.id, {name: event.target.value})}/>
          <p className="hint">{members.join(', ')}</p>
          <div className="sector-limits">
            <label htmlFor={'sector-cap-' + sector.id}>Max exposure, %</label>
            <input id={'sector-cap-' + sector.id} type="number" step="any" inputMode="decimal" value={sector.cap} placeholder="No limit"
              title="A limit on the long plus short positions of the sector's assets together."
              onChange={event => setSector(sector.id, {cap: event.target.value})}/>
            <label className="check" title="The sector's long positions equal its short positions: its weights add up to 0%.">
              <input type="checkbox" checked={sector.neutral} onChange={event => setSector(sector.id, {neutral: event.target.checked})}/>Neutral</label>
          </div>
        </li>;
      })}</ul>}
    </details>

    {problem && <p className="constraint-problem" role="alert"><Icon name="info"/>{problem}</p>}
  </div>;
}
