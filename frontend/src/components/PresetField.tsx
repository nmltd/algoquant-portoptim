interface Props {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  min: string;
  max: string;
  step: string;
  /** Explains the input when the pointer rests on it. */
  title: string;
  /** Usual values offered as buttons: each value and a word for it. */
  presets: [string, string][];
  /** Accessible name of the row of buttons. */
  presetsLabel: string;
}

/** A number input with a row of buttons for its usual values. */
export function PresetField({id, label, value, onChange, presets, presetsLabel, ...input}: Props) {
  return <>
    <div className="field-row">
      <label htmlFor={id}>{label}</label>
      <input id={id} name={id} value={value} onChange={event => onChange(event.target.value)}
        className="compact" type="number" required {...input}/>
    </div>
    <div className="segmented wide presets" role="group" aria-label={presetsLabel}>
      {presets.map(([preset, name]) => <button key={preset} type="button"
        aria-pressed={value === preset} onClick={() => onChange(preset)}><b>{preset}</b> <span>{name}</span></button>)}
    </div>
  </>;
}

const riskPresets: [string, string][] = [['1', 'Aggressive'], ['10', 'Balanced'], ['100', 'Cautious']];

/** Risk aversion, which every Markowitz optimizer takes. */
export function RiskField({value, onChange}: {value: string; onChange: (value: string) => void}) {
  return <PresetField id="risk" label="Risk aversion" value={value} onChange={onChange} min="0.0001" max="10000" step="any"
    title="Higher values favour steadier portfolios; lower values favour return."
    presets={riskPresets} presetsLabel="Risk aversion presets"/>;
}
