import {fireEvent, render, screen, within} from '@testing-library/react';
import {describe, expect, it} from 'vitest';
import {ConstrainedWeights} from '../components/ConstrainedWeights';
import {renderStaticHtml} from '../report/exportHtml';
import {StaticReport} from '../report/PerformanceReport';
import {pageFor} from '../routes';
import {analysis, mockServer, RUN_ID, SOCP_ID, socpRun} from '../test/fixtures';
import {Home} from './Home';
import {MarkowitzBasic} from './MarkowitzBasic';
import {csvRows, MarkowitzSocp, reportView} from './MarkowitzSocp';

const byId = (id: string) => document.getElementById(id)!;
/** The text of every cell of a table's body, row by row. */
const rowsOf = (id: string, root: ParentNode = document) => [...root.querySelectorAll('#' + id + ' tbody tr')]
  .map(row => [...row.querySelectorAll('th, td')].map(cell => cell.textContent));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), {target: {value}});
const pressed = (name: string) => screen.getByRole('button', {name}).getAttribute('aria-pressed');

describe('SOCP Markowitz page (issue #57)', () => {
  it('starts as Basic Markowitz’s problem and sends it', async () => {
    const calls = mockServer();
    render(<MarkowitzSocp/>);
    expect(pressed('Long only No shorts')).toBe('true');
    expect(pressed('Fully invested')).toBe('true');
    expect(screen.getByLabelText('Min weight, %')).toHaveProperty('value', '0');
    expect(screen.getByLabelText('Max weight, %')).toHaveProperty('value', '');
    expect(screen.queryByRole('alert')).toBeNull();

    type('Assets', ' aapl, msft ');
    fireEvent.click(screen.getByRole('button', {name: 'Run optimization'}));
    await screen.findByText('Optimization complete. Report saved.');
    expect(calls.map(call => call.url)).toEqual(['/api/runs/socp']);
    const body = JSON.parse(String(calls[0].init!.body));
    expect(body).toEqual({source: 'yahoo', symbols: ['AAPL', 'MSFT'], start: '2020-01-01', end: body.end, risk: 10, trainingShare: .7,
      constraints: {budget: 'invested', minWeight: 0, maxWeight: null, grossExposure: null, impact: 0, assets: {}, sectors: []}});
  });

  it('sends the limits, the black list and the sectors set in the form', async () => {
    const calls = mockServer();
    render(<MarkowitzSocp/>);
    type('Assets', 'AAPL, MSFT, NVDA, TSLA');
    // A row per asset follows the Assets box as it is typed.
    expect(rowsOf('setup').length).toBe(4);

    fireEvent.click(screen.getByRole('button', {name: '130/30 Shorts to 30%'}));
    expect(screen.getByLabelText('Min weight, %')).toHaveProperty('value', '-30');
    expect(screen.getByLabelText('Gross exposure, %')).toHaveProperty('value', '160');
    type('Max weight, %', '60');
    // The form no longer matches a preset once a limit is changed by hand.
    expect(pressed('130/30 Shorts to 30%')).toBe('false');

    fireEvent.click(screen.getByLabelText('Exclude NVDA'));
    expect(screen.getByLabelText('NVDA minimum weight, %')).toHaveProperty('disabled', true);
    type('TSLA maximum weight, %', '25');
    // The first asset starts a sector; the second joins it.
    fireEvent.change(screen.getByLabelText('AAPL sector'), {target: {value: '+new'}});
    expect(screen.getByLabelText('Name of sector 1')).toHaveProperty('value', 'Sector 1');
    fireEvent.change(screen.getByLabelText('MSFT sector'), {target: {value: '1'}});
    type('Name of sector 1', 'Tech');
    const sector = within(screen.getByRole('list', {name: 'Sectors'}));
    expect(sector.getByText('AAPL, MSFT')).toBeTruthy();
    fireEvent.change(sector.getByLabelText('Max exposure, %'), {target: {value: '120'}});
    type('Market impact, bp', '25');

    fireEvent.click(screen.getByRole('button', {name: 'Run optimization'}));
    await screen.findByText('Optimization complete. Report saved.');
    expect(JSON.parse(String(calls[0].init!.body)).constraints).toEqual({
      budget: 'invested', minWeight: -.3, maxWeight: .6, grossExposure: 1.6, impact: .0025,
      assets: {AAPL: {sector: 'Tech'}, MSFT: {sector: 'Tech'}, NVDA: {excluded: true}, TSLA: {max: .25}},
      sectors: [{name: 'Tech', maxExposure: 1.2, neutral: false}]
    });
  });

  it('shows each weight beside its limits and each constraint beside its value', async () => {
    mockServer();
    render(<MarkowitzSocp/>);
    fireEvent.click(screen.getByRole('button', {name: 'Run optimization'}));
    await screen.findByText('Optimization complete. Report saved.');

    expect(byId('report-title').textContent).toBe('SOCP Markowitz · AAPL, MSFT, NVDA, TSLA');
    // Largest position first. The bar column has no text.
    expect(rowsOf('socp-weights')).toEqual([
      ['AAPL', 'Tech', '60.00%', '', '-30% to 60%', 'At maximum', '70.00%'],
      ['MSFT', 'Tech', '55.00%', '', '-30% to 60%', '', '30.00%'],
      ['TSLA', '—', '-15.00%', '', '-30% to 60%', '', '0.00%'],
      ['NVDA', '—', '0.00%', '', '—', 'Excluded', '0.00%']
    ]);
    expect(rowsOf('socp-checks')).toEqual([
      ['Budget: sum of weights', '= 100%', '100.00%', 'Met'],
      ['Gross exposure: long plus short', '≤ 160%', '130.00%', 'Within limit · 30.00% spare'],
      ['Exposure of Tech', '≤ 120%', '115.00%', 'Within limit · 5.00% spare']
    ]);
    expect(rowsOf('socp-fit')).toEqual([['Mean return', '31.00%', '28.00%'], ['Volatility', '24.00%', '22.00%']]);
    // A long–short portfolio is not drawn as a 100% strip.
    expect(document.querySelector('.allocation-strip')).toBeNull();
    expect(byId('notes').textContent).toContain('short positions');

    const facts = within(document.querySelector<HTMLElement>('.facts')!);
    expect(facts.getByText('Fully invested')).toBeTruthy();
    expect(facts.getByText('at least -30% each · at most 60% each · gross exposure up to 160% · 1 excluded · 1 sector')).toBeTruthy();
    expect(byId('details').textContent).toContain('fitted under constraints (fully invested, at least -30% each');
    expect(window.location.pathname + window.location.search).toBe('/markowitz/socp?run=' + SOCP_ID);

    // Its recent runs are listed apart from the other tools', whose pages cannot show them.
    expect(JSON.parse(localStorage.getItem('portoptim-history-socp')!)[0]).toMatchObject({id: SOCP_ID, label: 'AAPL, MSFT, NVDA, TSLA'});
    expect(localStorage.getItem('portoptim-history')).toBeNull();

    // Profit, loss and statistics come from the report every optimizer shares.
    expect(document.querySelectorAll('.kpi')).toHaveLength(5);
    expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['Allocation', 'Performance', 'Risk & return', 'All measures (4)']);
    expect(within(byId('report-panel-allocation')).getByText('Constraint checks')).toBeTruthy();
  });

  it('draws a long-only portfolio as a strip and marks a limit that binds', () => {
    const run = socpRun({
      weights: [.5, .3, 0, .2],
      positions: [{min: 0, max: .5, sector: null, status: 'atMax'}, {min: 0, max: .5, sector: null, status: 'inside'},
        {min: 0, max: .5, sector: null, status: 'atMin'}, {min: .2, max: .5, sector: null, status: 'atMin'}],
      checks: [{kind: 'budget', name: null, relation: '=', limit: 1, value: 1, binding: true},
        {kind: 'gross', name: null, relation: '≤', limit: null, value: 1, binding: false},
        {kind: 'sectorExposure', name: 'Tech', relation: '≤', limit: .8, value: .8, binding: true},
        {kind: 'sectorNeutral', name: 'Pairs', relation: '=', limit: 0, value: 0, binding: true}],
      markowitz: null, markowitzFit: null
    });
    render(<ConstrainedWeights run={run}/>);
    expect(screen.getByRole('img', {name: 'Allocation: AAPL 50.00%, MSFT 30.00%, TSLA 20.00%'})).toBeTruthy();
    // No sector column without sectors. An asset on a zero minimum is not held; on its own minimum it is at minimum.
    expect(rowsOf('socp-weights')).toEqual([
      ['AAPL', '50.00%', '', '0% to 50%', 'At maximum', '—'],
      ['MSFT', '30.00%', '', '0% to 50%', '', '—'],
      ['TSLA', '20.00%', '', '20% to 50%', 'At minimum', '—'],
      ['NVDA', '0.00%', '', '0% to 50%', 'Not held', '—']
    ]);
    expect(rowsOf('socp-checks')).toEqual([
      ['Budget: sum of weights', '= 100%', '100.00%', 'Met'],
      ['Gross exposure: long plus short', '—', '100.00%', 'No limit set'],
      ['Exposure of Tech', '≤ 80%', '80.00%', 'On the limit'],
      ['Net weight of Pairs', '= 0%', '0.00%', 'Met']
    ]);
    expect(rowsOf('socp-fit')[0]).toEqual(['Mean return', '31.00%', '—']);
  });

  it('warns while limits that cannot be met are typed, and shows the server’s reason if they are sent', async () => {
    mockServer({runStatus: 422});
    render(<MarkowitzSocp/>);
    type('Assets', 'AAPL, MSFT, NVDA, TSLA');
    type('Max weight, %', '10');
    expect(screen.getByRole('alert').textContent).toBe('The maximum weights add up to 40%, so the portfolio cannot be fully invested.');
    fireEvent.click(screen.getByRole('button', {name: 'Self-financing'}));
    expect(screen.getByRole('alert').textContent).toBe('A self-financing portfolio needs short positions. Set a negative minimum weight.');
    fireEvent.click(screen.getByRole('button', {name: 'Market neutral Long = short'}));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Weights add up to 0%: longs are paid for by shorts.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', {name: 'Run optimization'}));
    const status = await screen.findByText('These limits let the weights add up to 40% at most, so the portfolio cannot be fully invested.');
    expect(status.hasAttribute('data-error')).toBe(true);
    expect(byId('result').hidden).toBe(true);
  });

  it('does not send a box that holds no number', async () => {
    const calls = mockServer();
    render(<MarkowitzSocp/>);
    type('Min weight, %', '');
    fireEvent.click(screen.getByRole('button', {name: 'Run optimization'}));
    const status = await screen.findByText('Enter the minimum weight: 0 for long only.', {selector: '#status'});
    expect(status.hasAttribute('data-error')).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('reopens a saved run from its link', async () => {
    window.history.replaceState(null, '', '/markowitz/socp?run=' + SOCP_ID);
    const calls = mockServer();
    render(<MarkowitzSocp/>);
    await screen.findByText('Saved report loaded.');
    expect(rowsOf('socp-weights')).toHaveLength(4);
    expect(calls.map(call => call.url)).toEqual(['/api/runs/' + SOCP_ID]);
    expect(screen.getByRole('link', {name: /^Excel/}).getAttribute('href')).toBe('/api/runs/' + SOCP_ID + '/performance.xlsx');
  });

  it('opens only its own runs, and is kept off the Basic Markowitz page', async () => {
    window.history.replaceState(null, '', '/markowitz/socp?run=' + RUN_ID);
    mockServer();
    const {unmount} = render(<MarkowitzSocp/>);
    const status = await screen.findByText('This run ID is a Basic Markowitz report. Open it on the Basic Markowitz page.');
    expect(status.hasAttribute('data-error')).toBe(true);
    unmount();

    window.history.replaceState(null, '', '/markowitz/basic?run=' + SOCP_ID);
    render(<MarkowitzBasic/>);
    await screen.findByText('This run ID is a SOCP Markowitz report. Open it on the SOCP Markowitz page.');
    expect(byId('result').hidden).toBe(true);
  });
});

describe('SOCP Markowitz exports', () => {
  it('lists the constraints, each weight with its limits and each check in the CSV', () => {
    const rows = csvRows(socpRun());
    expect(rows).toContainEqual(['Budget', 'invested']);
    expect(rows).toContainEqual(['Minimum weight', -.3]);
    expect(rows).toContainEqual(['Gross exposure limit', 1.6]);
    const header = rows.findIndex(row => row[0] === 'Asset');
    expect(rows.slice(header + 1, header + 5)).toEqual([
      ['AAPL', 'Tech', .6, -.3, .6, 'atMax', .7], ['MSFT', 'Tech', .55, -.3, .6, 'inside', .3],
      ['NVDA', null, 0, 0, 0, 'excluded', 0], ['TSLA', null, -.15, -.3, .6, 'inside', 0]]);
    expect(rows).toContainEqual(['gross', null, '≤', 1.6, 1.3, false]);
    expect(rows).toContainEqual(['sectorExposure', 'Tech', '≤', 1.2, 1.15, false]);
    expect(rows).toContainEqual(['Mean return', .31, .28]);
    const last = socpRun().curve.at(-1)!;
    expect(rows.at(-1)).toEqual([last.date, last.optimized, last.equalWeight, last.drawdown, last.equalDrawdown]);
  });

  it('carries the weights and the constraint checks into the HTML report', () => {
    const run = socpRun();
    const html = renderStaticHtml('Report', <StaticReport report={reportView(run)} analysis={analysis()}><ConstrainedWeights run={run}/></StaticReport>);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(rowsOf('socp-weights', doc)).toHaveLength(4);
    expect(rowsOf('socp-checks', doc)).toHaveLength(3);
    expect(doc.body.textContent).toContain('SOCP Markowitz');
  });
});

describe('Finding the optimizer', () => {
  it('serves the page at its path, with or without a trailing slash', () => {
    expect(pageFor('/markowitz/socp')).toBe(MarkowitzSocp);
    expect(pageFor('/markowitz/socp/')).toBe(MarkowitzSocp);
  });

  it('is listed on the home page with its tutorial', () => {
    render(<Home/>);
    const card = screen.getAllByRole('listitem').find(item => item.querySelector('h3')?.textContent === 'SOCP Markowitz')!;
    expect(within(card).getByRole('link', {name: 'Open optimizer'}).getAttribute('href')).toBe('/markowitz/socp');
    expect(within(card).getByRole('link', {name: 'Read tutorial'}).getAttribute('href')).toMatch(/socp\.html$/);
  });
});
