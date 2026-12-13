import {fireEvent, render, screen} from '@testing-library/react';
import {describe, expect, it} from 'vitest';
import {Allocation} from './Allocation';

const props = {symbols: ['AAA', 'BBB', 'CCC'], weights: [0.6, 0.4, 0], notes: []};

describe('Allocation', () => {
  it('names the hovered strip segment and marks its row', () => {
    const {container} = render(<Allocation {...props}/>);
    const segment = container.querySelector('.allocation-strip [data-symbol="BBB"]')!;
    fireEvent.pointerEnter(segment);
    expect(screen.getByRole('status').textContent).toContain('BBB');
    expect(screen.getByRole('status').textContent).toContain('40.00%');
    expect(container.querySelector('#weights li.active')!.textContent).toContain('BBB');
    expect(segment.classList.contains('dim')).toBe(false);
    expect(container.querySelector('.allocation-strip [data-symbol="AAA"]')!.classList.contains('dim')).toBe(true);
  });

  it('lights the strip segment when its row is hovered, and clears on leave', () => {
    const {container} = render(<Allocation {...props}/>);
    const row = [...container.querySelectorAll('#weights li')].find(li => li.textContent!.includes('AAA'))!;
    fireEvent.pointerEnter(row);
    expect(container.querySelector('.allocation-strip [data-symbol="BBB"]')!.classList.contains('dim')).toBe(true);
    fireEvent.pointerLeave(row);
    expect(container.querySelector('.allocation-strip .dim')).toBeNull();
    expect(container.querySelector('#weights li.active')).toBeNull();
  });
});
