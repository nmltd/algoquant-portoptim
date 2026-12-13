import {fireEvent, render} from '@testing-library/react';
import {describe, expect, it} from 'vitest';
import type {Rebalance} from '../types';
import {RunningWeights} from './RunningWeights';

const rebalance = (date: string, weights: number[]): Rebalance =>
  ({date, windowStart: '2020-01-01', trainingReturns: 500, weights});
const props = {
  symbols: ['AAA', 'BBB'], frequency: 'every 6 months', training: '24 months', notes: [],
  rebalances: [rebalance('2022-01-03', [0.7, 0.3]), rebalance('2022-07-01', [0.2, 0.8]), rebalance('2023-01-03', [0.5, 0.5])]
};

describe('RunningWeights chart', () => {
  it('draws one column per rebalance and reads out the latest by default', () => {
    const {container} = render(<RunningWeights {...props}/>);
    expect(container.querySelectorAll('.weights-chart .rebalance-column')).toHaveLength(3);
    const readout = container.querySelector('.weights-readout')!.textContent!;
    expect(readout).toContain('3 Jan 2023');
    expect(readout).toContain('50.00%');
  });

  it('reads out a hovered column and marks its table row', () => {
    const {container} = render(<RunningWeights {...props}/>);
    fireEvent.pointerEnter(container.querySelectorAll('.weights-chart .column-target')[1]);
    const readout = container.querySelector('.weights-readout')!.textContent!;
    expect(readout).toContain('1 Jul 2022');
    expect(readout).toContain('80.00%');
    expect(container.querySelector('#running-weights tbody tr.active th')!.textContent).toBe('1 Jul 2022');
  });

  it('follows a hovered table row, and steps through rebalances with the arrow keys', () => {
    const {container} = render(<RunningWeights {...props}/>);
    fireEvent.pointerEnter(container.querySelectorAll('#running-weights tbody tr')[0]);
    expect(container.querySelector('.weights-readout')!.textContent).toContain('3 Jan 2022');
    fireEvent.keyDown(container.querySelector('.weights-chart')!, {key: 'ArrowRight'});
    expect(container.querySelector('.weights-readout')!.textContent).toContain('1 Jul 2022');
  });

  it('keeps one readout entry per asset, so hovering never changes the page layout under the pointer', () => {
    const uneven = {...props, rebalances: [rebalance('2022-01-03', [1, 0]), rebalance('2022-07-01', [0.5, 0.5])]};
    const {container} = render(<RunningWeights {...uneven}/>);
    const entries = () => container.querySelectorAll('.weights-readout li');
    expect(entries()).toHaveLength(2);
    fireEvent.pointerEnter(container.querySelectorAll('.weights-chart .column-target')[0]);
    expect(entries()).toHaveLength(2);
    expect(entries()[1].classList.contains('out')).toBe(true);
  });

  it('leaves the chart out when a rebalance holds a short position', () => {
    const shorts = {...props, rebalances: [rebalance('2022-01-03', [1.2, -0.2])]};
    const {container} = render(<RunningWeights {...shorts}/>);
    expect(container.querySelector('.weights-chart')).toBeNull();
    expect(container.querySelector('#running-weights')).not.toBeNull();
  });
});
