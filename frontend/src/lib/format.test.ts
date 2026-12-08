import {describe, expect, it} from 'vitest';
import {formatValue, readable, weight} from './format';
import {csv} from './download';

describe('formatValue', () => {
  it('formats by unit', () => {
    expect(formatValue(.12345, 'fraction')).toBe('12.35%');
    expect(formatValue(1234.5, 'USD')).toBe('$1,234.50');
    expect(formatValue(1.5, 'ratio')).toBe('1.50');
  });

  it('shows N/A for missing or non-finite values', () => {
    expect(formatValue(null, 'ratio')).toBe('N/A');
    expect(formatValue(undefined, 'fraction')).toBe('N/A');
    expect(formatValue(Number.NaN, 'ratio')).toBe('N/A');
  });
});

describe('readable', () => {
  it('keeps the status text of unsupported measures', () => {
    expect(readable({group: 'g', label: 'l', sourceClass: 'c', unit: '—', status: 'not_applicable', display: 'N/A'})).toBe('N/A');
    expect(readable({group: 'g', label: 'l', sourceClass: 'c', unit: 'fraction', status: 'ok', value: .5})).toBe('50.00%');
  });
});

describe('csv', () => {
  it('quotes every cell and escapes quotes', () => {
    expect(csv([['a', 'say "hi"'], [1, null]])).toBe('"a","say ""hi"""\r\n"1",""');
  });
});

describe('weight', () => {
  it('prints a tiny negative weight as zero, not minus zero', () => {
    expect(weight(-0.00001)).toBe(weight(0));
    expect(weight(0.3243)).toContain('32.43');
    expect(weight(-0.25)).toMatch(/^[-−]25/);
  });
});
