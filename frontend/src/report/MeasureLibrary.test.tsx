import {render, screen} from '@testing-library/react';
import {describe, expect, it} from 'vitest';
import type {Account, Measure} from '../types';
import {MeasureLibrary, MeasureSummary, measureSummary} from './MeasureLibrary';

const NO_TRADES = 'Needs trade or position records.';
const stats = {totalReturn: 0, cagr: 0, maxDrawdown: 0, annualizedVolatility: 0, sharpe: 0, finalNav: 1, pnl: 0};

const missing = (label: string): Measure =>
  ({group: 'Trades', label, sourceClass: label.replace(/\s/g, ''), unit: 'ratio', status: 'not_applicable', display: 'N/A', detail: NO_TRADES});

function accounts(skew: Partial<Measure>): Account[] {
  const measures = (own: Partial<Measure>): Measure[] => [
    missing('Turnover'), missing('Win rate'),
    {group: 'Distribution', label: 'Skewness', sourceClass: 'Skewness', unit: 'ratio', status: 'ok', value: .2, ...own}
  ];
  return [
    {name: 'Markowitz', valueUnit: 'NAV units', stats, measures: measures({})},
    {name: 'Equal weight', valueUnit: 'NAV units', stats, measures: measures(skew)}
  ];
}

describe('MeasureLibrary notes', () => {
  it('states a reason shared by several N/A rows once, as a tagged note', () => {
    const {container} = render(<MeasureLibrary accounts={accounts({})} query="" open version={0}/>);
    const notes = [...container.querySelectorAll('.measure-footnotes li')];
    expect(notes).toHaveLength(1);
    expect(notes[0].querySelector('.note-mark')!.textContent).toBe('1');
    expect(notes[0].querySelector('.tag')!.textContent).toBe('N/A');
    expect(notes[0].querySelector('.note-text')!.textContent).toBe(NO_TRADES);
    // Both rows point to the note, and the N/A cells are not repeated in words.
    expect(container.querySelectorAll('.measure-label sup')).toHaveLength(2);
    expect(screen.queryByText(/not applicable/)).toBeNull();
  });

  it('prints a note once when other explanations end with it', () => {
    const COMMON = 'Simple returns; calendar buckets.';
    const row = (label: string, detail: string): Measure =>
      ({group: 'Monthly returns', label, sourceClass: label.replace(/\s/g, ''), unit: 'ratio', status: 'ok', value: 1, detail});
    const measures = [row('Average return', COMMON), row('Best return', COMMON),
      row('Downside deviation', 'Target = 0. ' + COMMON), row('Sortino ratio', 'Target = 0. ' + COMMON),
      row('Information ratio', 'Benchmark = 0. ' + COMMON)];
    const {container} = render(<MeasureLibrary query="" open version={0}
      accounts={[{name: 'Markowitz', valueUnit: 'NAV units', stats, measures}]}/>);
    const notes = [...container.querySelectorAll('.measure-footnotes .note-text')].map(note => note.textContent);
    expect(notes).toEqual([COMMON, 'Target = 0. Note 1 also applies.']);
    // The row with a sentence of its own keeps that sentence and points to the shared note.
    const row5 = screen.getByText('Information ratio').closest('th')!;
    expect(row5.querySelector('.measure-about')!.textContent).toBe('Benchmark = 0.');
    expect(row5.querySelector('sup')!.textContent).toBe('1');
  });

  it('counts missing measures by reason instead of giving one reason for all', () => {
    const undefinedForBoth = accounts({status: 'undefined', value: null});
    undefinedForBoth[0].measures[2] = {...undefinedForBoth[0].measures[2], status: 'undefined', value: null};
    expect(measureSummary(undefinedForBoth)).toMatchObject({total: 3, available: 0, missing: 3, notApplicable: 2, noValue: 1});
    render(<MeasureSummary accounts={undefinedForBoth}/>);
    expect(screen.getByText('2 not applicable · 1 undefined')).toBeTruthy();
  });

  it('gives the single reason when every missing measure shares it', () => {
    render(<MeasureSummary accounts={accounts({})}/>);
    expect(screen.getByText('not applicable to this run')).toBeTruthy();
  });

  it('still names the account for a status the N/A cell does not explain', () => {
    render(<MeasureLibrary accounts={accounts({status: 'undefined', value: null})} query="" open version={0}/>);
    expect(screen.getByText('Equal weight: undefined.')).toBeTruthy();
  });
});
