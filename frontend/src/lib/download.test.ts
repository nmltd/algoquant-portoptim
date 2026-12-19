import {describe, expect, it} from 'vitest';
import {csv} from './download';

describe('csv', () => {
  it('quotes every cell and doubles quotes inside it', () => {
    expect(csv([['Asset', 'Weight'], ['A "B", C', .25], [null, undefined]])).toBe('"Asset","Weight"\r\n"A ""B"", C","0.25"\r\n"",""');
  });

  it('shows text that a spreadsheet would run as a formula as text', () => {
    expect(csv([['=HYPERLINK("https://example.test","x")', '+1+1', '-2+3', '@SUM(A1)', '\tcmd']]))
      .toBe('"\'=HYPERLINK(""https://example.test"",""x"")","\'+1+1","\'-2+3","\'@SUM(A1)","\'\tcmd"');
  });

  it('leaves numbers alone, including negative ones given as text', () => {
    expect(csv([[-0.0124, '-0.5', '+3', 'BTC-USD', '2024-01-03']])).toBe('"-0.0124","-0.5","+3","BTC-USD","2024-01-03"');
  });
});
