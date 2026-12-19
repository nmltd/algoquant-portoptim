import {vi} from 'vitest';
import type {Analysis, Measure, PriceTable, Run, RunningRun, SocpRun} from '../types';

export const RUN_ID = '0b7c5c1e-9f8a-4b4e-8d1e-2f3a4b5c6d7e';

export function run(overrides: Partial<Run> = {}): Run {
  const curve = Array.from({length: 30}, (_, i) => ({
    date: new Date(Date.UTC(2024, 0, 2 + i)).toISOString().slice(0, 10),
    optimized: 1 + i * .01, equalWeight: 1 + i * .005,
    drawdown: i % 7 === 3 ? -.02 : 0, equalDrawdown: i % 5 === 2 ? -.01 : 0
  }));
  return {
    id: RUN_ID, created: '2026-12-07T10:00:00.123Z',
    request: {source: 'yahoo', symbols: ['AAPL', 'MSFT'], start: '2020-01-01', end: '2024-02-01', risk: 10, trainingShare: .7},
    engine: '3.3.2', methodLabel: 'Markowitz mean–variance', periodsPerYear: 252,
    trainingReturns: 70, testReturns: 29, firstDate: '2020-01-02', trainingEnd: '2024-01-02', lastDate: '2024-01-31',
    weights: [.6, .4],
    optimized: {totalReturn: .29, annualReturn: .4, volatility: .2, sharpe: 1.5, maxDrawdown: -.02},
    equalWeight: {totalReturn: .145, annualReturn: .2, volatility: .15, sharpe: null, maxDrawdown: -.01},
    curve,
    notes: ['Target weights are reset each observation. Trading costs, borrow costs and taxes are excluded.'],
    ...overrides
  };
}

export const RUNNING_ID = '7d2e9a40-3c1b-4f6a-9e2d-5a6b7c8d9e0f';

/** A Running Markowitz report over the same test period, with three rebalances. */
export function runningRun(overrides: Partial<RunningRun> = {}): RunningRun {
  const {created, engine, periodsPerYear, optimized, equalWeight, curve} = run();
  return {
    id: RUNNING_ID, created,
    request: {source: 'yahoo', symbols: ['AAPL', 'MSFT'], start: '2020-01-01', end: '2024-02-01', risk: 10, trainingMonths: 24, rebalanceMonths: 6},
    engine, methodLabel: 'Running Markowitz mean–variance', periodsPerYear,
    testReturns: 29, firstDate: '2020-01-02', testStart: '2024-01-02', lastDate: '2024-01-31',
    rebalances: [
      {date: '2024-01-02', windowStart: '2022-01-03', trainingReturns: 501, weights: [.6, .4]},
      {date: '2024-01-16', windowStart: '2022-01-18', trainingReturns: 500, weights: [.25, .75]},
      {date: '2024-01-30', windowStart: '2022-01-31', trainingReturns: 502, weights: [1, 0]}
    ],
    optimized, equalWeight, curve,
    notes: ['Target weights are refitted on each rebalance date and kept until the next.'],
    ...overrides
  };
}

export const SOCP_ID = '3f1a6c2d-8b7e-4a5f-9c0d-1e2f3a4b5c6d';

/**
 * An SOCP Markowitz report over the same test period: a 130/30 portfolio of four assets with a 60% cap, one
 * asset excluded and two in a sector.
 */
export function socpRun(overrides: Partial<SocpRun> = {}): SocpRun {
  return {
    ...run(), id: SOCP_ID,
    request: {
      source: 'yahoo', symbols: ['AAPL', 'MSFT', 'NVDA', 'TSLA'], start: '2020-01-01', end: '2024-02-01', risk: 10, trainingShare: .7,
      constraints: {
        budget: 'invested', minWeight: -.3, maxWeight: .6, grossExposure: 1.6, impact: 0,
        assets: {AAPL: {sector: 'Tech'}, MSFT: {sector: 'Tech'}, NVDA: {excluded: true}},
        sectors: [{name: 'Tech', maxExposure: 1.2, neutral: false}]
      }
    },
    methodLabel: 'SOCP Markowitz mean–variance',
    weights: [.6, .55, 0, -.15],
    positions: [
      {min: -.3, max: .6, sector: 'Tech', status: 'atMax'}, {min: -.3, max: .6, sector: 'Tech', status: 'inside'},
      {min: 0, max: 0, sector: null, status: 'excluded'}, {min: -.3, max: .6, sector: null, status: 'inside'}
    ],
    checks: [
      {kind: 'budget', name: null, relation: '=', limit: 1, value: 1, binding: true},
      {kind: 'gross', name: null, relation: '≤', limit: 1.6, value: 1.3, binding: false},
      {kind: 'sectorExposure', name: 'Tech', relation: '≤', limit: 1.2, value: 1.15, binding: false}
    ],
    fit: {expectedReturn: .31, volatility: .24},
    markowitz: [.7, .3, 0, 0], markowitzFit: {expectedReturn: .28, volatility: .22},
    notes: ['Target weights are reset each observation. Trading costs, borrow costs and taxes are excluded.',
      'This allocation contains short positions.'],
    ...overrides
  };
}

const measures = (scale: number): Measure[] => [
  {group: 'Returns', label: 'Total return', sourceClass: 'TotalReturn', unit: 'fraction', status: 'ok', value: .29 * scale, detail: 'Whole test period'},
  {group: 'Returns', label: 'Average daily return', sourceClass: 'MeanReturn', unit: 'fraction', status: 'ok', value: .001 * scale},
  {group: 'Risk-adjusted', label: 'Sortino ratio', sourceClass: 'SortinoRatioMonthlyAnnualized', unit: 'ratio', status: 'ok', value: 2 * scale},
  {group: 'Risk-adjusted', label: 'Calmar ratio', sourceClass: 'CalmarRatio', unit: 'ratio', status: 'not_applicable', display: 'N/A', detail: 'Needs a full year.'}
];

export function analysis(): Analysis {
  return {
    periodsPerYear: 252, benchmarkName: 'Equal weight',
    accounts: [
      {name: 'Markowitz', valueUnit: 'NAV units', measures: measures(1),
        stats: {totalReturn: .29, cagr: .4, maxDrawdown: -.02, annualizedVolatility: .2, sharpe: 1.5, finalNav: 1.29, pnl: .29}},
      {name: 'Equal weight', valueUnit: 'NAV units', measures: measures(.5),
        stats: {totalReturn: .145, cagr: .2, maxDrawdown: -.01, annualizedVolatility: .15, sharpe: null, finalNav: 1.145, pnl: .145}}
    ]
  };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});

/**
 * Stubs fetch with the Java server's routes. Pass analysisStatus to make the analysis endpoint fail, or
 * embedded: false for a server that sends a run without its analysis.
 */
export function mockServer({analysisStatus = 200, runStatus = 201, embedded = true} = {}) {
  const sent = () => run(embedded ? {performance: analysis()} : {});
  const sentRunning = () => runningRun(embedded ? {performance: analysis()} : {});
  const sentSocp = () => socpRun(embedded ? {performance: analysis()} : {});
  const calls: {url: string; init?: RequestInit}[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({url, init});
    if (url === '/api/runs' && init?.method === 'POST')
      return runStatus === 201 ? json(201, sent()) : json(runStatus, {error: 'Enter 2–8 distinct symbols.'});
    if (url === '/api/runs/running' && init?.method === 'POST')
      return runStatus === 201 ? json(201, sentRunning()) : json(runStatus, {error: 'Choose a training length of 1–120 months.'});
    if (url === '/api/runs/socp' && init?.method === 'POST')
      return runStatus === 201 ? json(201, sentSocp()) : json(runStatus, {error: 'These limits let the weights add up to 40% at most, so the portfolio cannot be fully invested.'});
    if ([RUN_ID, RUNNING_ID, SOCP_ID].some(id => url === '/api/runs/' + id + '/performance'))
      return analysisStatus === 200 ? json(200, analysis()) : json(analysisStatus, {error: 'busy'});
    if (url === '/api/runs/' + RUN_ID) return json(200, sent());
    if (url === '/api/runs/' + RUNNING_ID) return json(200, sentRunning());
    if (url === '/api/runs/' + SOCP_ID) return json(200, sentSocp());
    if (url === '/api/data' && init?.method === 'POST') {
      if (typeof init.body === 'string') {
        const link = JSON.parse(init.body).url as string;
        return link.includes('private')
          ? json(422, {error: 'The link could not be opened (HTTP 403). Share the file so that anyone with the link can view it.'})
          : json(200, priceTable());
      }
      return json(200, priceTable());
    }
    return json(404, {error: 'Run not found.'});
  });
  vi.stubGlobal('fetch', fetch);
  return calls;
}

/** What the server returns for an uploaded file: 100 weekdays of three assets, one with a gap. */
export function priceTable(): PriceTable {
  const dates: string[] = [];
  for (let d = new Date(Date.UTC(2024, 0, 1)); dates.length < 100; d.setUTCDate(d.getUTCDate() + 1))
    if (d.getUTCDay() % 6 !== 0) dates.push(d.toISOString().slice(0, 10));
  return {
    name: 'prices.xlsx', dates, warnings: ['“Gold”: 1 non-numeric cell was treated as missing.'],
    columns: [
      {name: 'Equity Fund', values: dates.map((_, i) => 100 + i)},
      {name: 'Bond Fund', values: dates.map((_, i) => 50 + (i % 5))},
      {name: 'Gold', values: dates.map((_, i) => i === 3 ? null : 20 + i / 10)}
    ]
  };
}
