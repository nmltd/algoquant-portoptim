import {describe as suite, expect, it} from 'vitest';
import {activePreset, conflict, describe, initialForm, presets, toConstraints, type ConstraintForm} from './constraints';

const symbols = ['AAPL', 'MSFT', 'NVDA', 'TSLA'];
const form = (changes: Partial<ConstraintForm> = {}): ConstraintForm => ({...initialForm, ...changes});

suite('The constraint form as a request', () => {
  it('starts as Basic Markowitz’s problem: fully invested and long only', () => {
    expect(toConstraints(initialForm, symbols)).toEqual(
      {budget: 'invested', minWeight: 0, maxWeight: null, grossExposure: null, impact: 0, assets: {}, sectors: []});
  });

  it('sends percentages as fractions and basis points as a coefficient', () => {
    const sent = toConstraints(form({min: '-30', max: '60', gross: '160', impact: '25'}), symbols);
    expect(sent).toMatchObject({minWeight: -.3, maxWeight: .6, grossExposure: 1.6, impact: .0025});
  });

  it('sends an asset’s own limits, its sector by name and the black list', () => {
    const sent = toConstraints(form({
      assets: {
        AAPL: {min: '5', max: '', excluded: false, sector: '1'}, MSFT: {min: '', max: '12.5', excluded: false, sector: '1'},
        NVDA: {min: '', max: '', excluded: true, sector: ''}, TSLA: {min: '', max: '', excluded: false, sector: ''}
      },
      sectors: [{id: '1', name: ' Tech ', cap: '50', neutral: false}]
    }), symbols);
    expect(sent.assets).toEqual({AAPL: {min: .05, sector: 'Tech'}, MSFT: {max: .125, sector: 'Tech'}, NVDA: {excluded: true}});
    expect(sent.sectors).toEqual([{name: 'Tech', maxExposure: .5, neutral: false}]);
  });

  it('leaves out limits of assets no longer chosen and sectors left empty', () => {
    const sent = toConstraints(form({
      assets: {META: {min: '', max: '20', excluded: false, sector: '2'}, AAPL: {min: '', max: '', excluded: false, sector: '1'}},
      sectors: [{id: '1', name: 'Tech', cap: '', neutral: true}, {id: '2', name: 'Media', cap: '30', neutral: false}]
    }), symbols);
    expect(Object.keys(sent.assets)).toEqual(['AAPL']);
    expect(sent.sectors).toEqual([{name: 'Tech', maxExposure: null, neutral: true}]);
  });

  it('names the box that does not hold a number', () => {
    expect(() => toConstraints(form({min: ''}), symbols)).toThrow('Enter the minimum weight: 0 for long only.');
    expect(() => toConstraints(form({gross: 'lots'}), symbols)).toThrow('Enter a number for the gross exposure limit.');
    expect(() => toConstraints(form({assets: {TSLA: {min: '', max: 'x', excluded: false, sector: ''}}}), symbols))
      .toThrow('Enter a number for the maximum weight of TSLA.');
    expect(() => toConstraints(form({assets: {TSLA: {min: '', max: '', excluded: false, sector: '1'}},
      sectors: [{id: '1', name: ' ', cap: '', neutral: false}]}), symbols)).toThrow('Give every sector a name.');
  });
});

suite('Constraint presets', () => {
  it('caps a diversified portfolio at twice an equal share, rounded up to 5%', () => {
    const cap = (assets: number) => presets(assets).find(preset => preset.id === 'diversified')!.values.max;
    expect([2, 3, 4, 7, 8].map(cap)).toEqual(['100', '70', '50', '30', '25']);
  });

  it('gives sets of limits that can each be met', () => {
    for (const assets of [2, 5, 8])
      for (const preset of presets(assets))
        expect(conflict(form(preset.values), symbols.concat('META', 'AMZN', 'GOOGL', 'JPM').slice(0, assets)), preset.label).toBeNull();
  });

  it('recognises the preset the form matches, however the numbers are typed', () => {
    expect(activePreset(initialForm, 4)).toBe('longOnly');
    expect(activePreset(form({min: '-30.0', gross: '160'}), 4)).toBe('extension');
    expect(activePreset(form({max: '50'}), 4)).toBe('diversified');
    expect(activePreset(form({max: '50'}), 7)).toBeNull();
    expect(activePreset(form({budget: 'selfFinancing', min: '-50', max: '50', gross: '100'}), 4)).toBe('neutral');
  });
});

suite('Constraints that cannot be met', () => {
  it('says when the maximum weights cannot hold the whole portfolio', () => {
    expect(conflict(form({max: '10'}), symbols)).toBe('The maximum weights add up to 40%, so the portfolio cannot be fully invested.');
    expect(conflict(form({max: '25'}), symbols)).toBeNull();
    // An excluded asset holds nothing, so three assets at 30% reach 90%.
    expect(conflict(form({max: '30', assets: {TSLA: {min: '', max: '', excluded: true, sector: ''}}}), symbols))
      .toBe('The maximum weights add up to 90%, so the portfolio cannot be fully invested.');
    // One asset without a maximum can take up the rest.
    expect(conflict(form({assets: {AAPL: {min: '', max: '10', excluded: false, sector: ''}}}), symbols)).toBeNull();
  });

  it('says when the other limits clash with the budget', () => {
    expect(conflict(form({min: '30'}), symbols)).toBe('The minimum weights add up to 120%, above the 100% the portfolio must hold.');
    expect(conflict(form({budget: 'selfFinancing'}), symbols)).toBe('A self-financing portfolio needs short positions. Set a negative minimum weight.');
    expect(conflict(form({gross: '80'}), symbols)).toBe('A fully invested portfolio has a gross exposure of at least 100%.');
    expect(conflict(form({assets: {AAPL: {min: '20', max: '10', excluded: false, sector: ''}}}), symbols))
      .toBe('The maximum weight of AAPL must be above its minimum weight.');
  });

  it('waits for the assets before judging', () => {
    expect(conflict(form({max: '10'}), [])).toBeNull();
  });
});

suite('Constraints in words', () => {
  it('describes the usual sets', () => {
    expect(describe(toConstraints(initialForm, symbols))).toEqual(['Fully invested', 'long only']);
    expect(describe(toConstraints(form({min: '-30', gross: '160'}), symbols)))
      .toEqual(['Fully invested', 'at least -30% each', 'gross exposure up to 160%']);
    expect(describe(toConstraints(form({budget: 'selfFinancing', min: '-50', max: '50', gross: '100', impact: '25'}), symbols)))
      .toEqual(['Self-financing', 'at least -50% each', 'at most 50% each', 'gross exposure up to 100%', 'market impact 25 bp']);
  });

  it('counts the per-asset limits, the black list and the sectors', () => {
    const constraints = toConstraints(form({
      max: '40',
      assets: {AAPL: {min: '', max: '20', excluded: false, sector: '1'}, MSFT: {min: '', max: '', excluded: false, sector: '1'},
        NVDA: {min: '', max: '', excluded: true, sector: ''}},
      sectors: [{id: '1', name: 'Tech', cap: '50', neutral: false}]
    }), symbols);
    expect(describe(constraints)).toEqual(['Fully invested', 'long only', 'at most 40% each', '1 asset with its own limits', '1 excluded', '1 sector']);
  });
});
