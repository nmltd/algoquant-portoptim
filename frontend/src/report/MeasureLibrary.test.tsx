import {render, screen} from '@testing-library/react';
import {describe, expect, it} from 'vitest';
import type {Account, Measure} from '../types';
import {MeasureLibrary} from './MeasureLibrary';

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

  it('still names the account for a status the N/A cell does not explain', () => {
    render(<MeasureLibrary accounts={accounts({status: 'undefined', value: null})} query="" open version={0}/>);
    expect(screen.getByText('Equal weight: undefined.')).toBeTruthy();
  });
});
