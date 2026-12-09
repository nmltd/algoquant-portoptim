import {describe, expect, it} from 'vitest';
import {day, formatValue, measureLabel, month, readable, shortDay, weight} from './format';
import {csv} from './download';

describe('formatValue', () => {
  it('formats by unit', () => {
    expect(formatValue(.12345, 'fraction')).toBe('12.35%');
    expect(formatValue(1234.5, 'USD')).toBe('$1,234.50');
    expect(formatValue(1.5, 'ratio')).toBe('1.50');
  });

  it('shows whole counts without decimals', () => {
    expect(formatValue(17, 'count')).toBe('17');
    expect(formatValue(1232, 'calendar days')).toBe('1,232');
    expect(formatValue(2.5, 'count')).toBe('2.50');
    expect(formatValue(17, 'ratio')).toBe('17.00');
  });

  it('shows N/A for missing or non-finite values', () => {
    expect(formatValue(null, 'ratio')).toBe('N/A');
    expect(formatValue(undefined, 'fraction')).toBe('N/A');
    expect(formatValue(Number.NaN, 'ratio')).toBe('N/A');
  });
});

describe('measureLabel', () => {
  it('turns the library\'s constant names into plain words', () => {
    expect(measureLabel('PNL / PERCENTILE_10')).toBe('P&L / 10th percentile');
    expect(measureLabel('DURATION_IN_MILLISECONDS / STDEV')).toBe('Duration in milliseconds / standard deviation');
    expect(measureLabel('Maximum exposure / LONG')).toBe('Maximum exposure / long');
    expect(measureLabel('RETURN / PERCENTILE_5')).toBe('Return / 5th percentile');
    expect(measureLabel('Average rolling annual return / 1 years')).toBe('Average rolling annual return / 1 year');
  });

  it('leaves ordinary labels alone', () => {
    for (const label of ['Profit / loss (including open positions)', 'Historical VaR / 95%', 'CAPM alpha / monthly',
      'Average rolling annual return / 3 years'])
      expect(measureLabel(label)).toBe(label);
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

describe('dates', () => {
  it('prints three-letter months, September included', () => {
    expect(day('2025-09-04')).toBe('4 Sep 2025');
    expect(month('2025-09-04')).toBe('Sep 2025');
    expect(shortDay('2024-11-04')).toBe('4 Nov');
  });
});

describe('weight', () => {
  it('prints a tiny negative weight as zero, not minus zero', () => {
    expect(weight(-0.00001)).toBe(weight(0));
    expect(weight(0.3243)).toContain('32.43');
    expect(weight(-0.25)).toMatch(/^[-−]25/);
  });

  it('always prints two decimal places, so a column of weights lines up', () => {
    expect(weight(0.098)).toBe('9.80%');
    expect(weight(0)).toBe('0.00%');
  });
});
