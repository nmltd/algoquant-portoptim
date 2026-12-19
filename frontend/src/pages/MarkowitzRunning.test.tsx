import {fireEvent, render, screen, within} from '@testing-library/react';
import {describe, expect, it} from 'vitest';
import {renderStaticHtml} from '../report/exportHtml';
import {StaticReport} from '../report/PerformanceReport';
import {pageFor} from '../routes';
import {analysis, mockServer, priceTable, RUN_ID, RUNNING_ID, runningRun} from '../test/fixtures';
import {Home} from './Home';
import {MarkowitzBasic} from './MarkowitzBasic';
import {csvRows, MarkowitzRunning, reportView, weightsSection} from './MarkowitzRunning';

const byId = (id: string) => document.getElementById(id)!;
/** The text of every cell of the running-weights table, row by row. */
const weightRows = (root: ParentNode = document) => [...root.querySelectorAll('#running-weights tbody tr')]
  .map(row => [...row.querySelectorAll('th, td')].map(cell => cell.textContent));

describe('Running Markowitz page (issue #46)', () => {
  it('sends the training length and rebalance frequency and prints the weights of every rebalance', async () => {
    const calls = mockServer();
    render(<MarkowitzRunning/>);
    // The issue's example: two years of training, refitted every six months.
    expect(screen.getByLabelText('Training length, months')).toHaveProperty('value', '24');
    expect(screen.getByLabelText('Rebalance every, months')).toHaveProperty('value', '6');
    expect(screen.queryByLabelText('Training share')).toBeNull();

    fireEvent.change(screen.getByLabelText('Assets'), {target: {value: ' aapl, msft '}});
    fireEvent.click(screen.getByRole('button', {name: '12 1 year'}));
    fireEvent.change(screen.getByLabelText('Rebalance every, months'), {target: {value: '3'}});
    expect(screen.getByRole('button', {name: '3 Quarterly'}).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', {name: '100 Cautious'}));
    fireEvent.click(screen.getByRole('button', {name: 'Run optimization'}));
    await screen.findByText('Optimization complete. Report saved.');

    expect(calls.map(call => call.url)).toEqual(['/api/runs/running']);
    const body = JSON.parse(String(calls[0].init!.body));
    expect(body).toEqual({source: 'yahoo', symbols: ['AAPL', 'MSFT'], start: '2020-01-01', end: body.end,
      risk: 100, trainingMonths: 12, rebalanceMonths: 3});

    expect(byId('report-title').textContent).toBe('Running Markowitz · AAPL, MSFT');
    expect(weightRows()).toEqual([
      ['2 Jan 2024', '3 Jan 2022', '60.00%', '40.00%', ''],
      ['16 Jan 2024', '18 Jan 2022', '25.00%', '75.00%', ''],
      ['30 Jan 2024', '31 Jan 2022', '100.00%', '0.00%', '']
    ]);
    expect(byId('details').textContent).toContain('refitted every 6 months on the 24 months of prices before each rebalance');
    const facts = within(document.querySelector<HTMLElement>('.facts')!);
    expect(facts.getByText('24 months')).toBeTruthy();
    expect(facts.getByText('Every 6 months')).toBeTruthy();
    expect(facts.getByText('2 Jan 2024 – 31 Jan 2024')).toBeTruthy();
    expect(window.location.pathname + window.location.search).toBe('/markowitz/running?run=' + RUNNING_ID);

    // Its recent runs are listed apart from Basic Markowitz's, whose page cannot show them.
    expect(JSON.parse(localStorage.getItem('portoptim-history-running')!)[0]).toMatchObject({id: RUNNING_ID, label: 'AAPL, MSFT'});
    expect(localStorage.getItem('portoptim-history')).toBeNull();

    // Profit, loss and statistics come from the report every optimizer shares.
    expect(document.querySelectorAll('.kpi')).toHaveLength(5);
    expect(byId('library-measures').querySelectorAll('details')).toHaveLength(2);
    expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['Allocation', 'Performance', 'Risk & return', 'All measures (4)']);
    expect(within(byId('report-panel-allocation')).getByText('Running weights')).toBeTruthy();
  });

  it('reopens a saved run from its link', async () => {
    window.history.replaceState(null, '', '/markowitz/running?run=' + RUNNING_ID);
    const calls = mockServer();
    render(<MarkowitzRunning/>);
    await screen.findByText('Saved report loaded.');
    expect(weightRows()).toHaveLength(3);
    expect(calls.map(call => call.url)).toEqual(['/api/runs/' + RUNNING_ID]);
    expect(screen.getByRole('link', {name: /^Excel/}).getAttribute('href')).toBe('/api/runs/' + RUNNING_ID + '/performance.xlsx');
  });

  it('runs on an uploaded file', async () => {
    const calls = mockServer();
    render(<MarkowitzRunning/>);
    fireEvent.click(screen.getByRole('radio', {name: 'Upload file'}));
    fireEvent.change(screen.getByLabelText('Price file'), {target: {files: [new File(['Date,A,B\n'], 'prices.xlsx')]}});
    await screen.findByText('prices.xlsx');
    fireEvent.click(screen.getByRole('button', {name: 'Run optimization'}));
    await screen.findByText('Optimization complete. Report saved.');
    const body = JSON.parse(String(calls.find(call => call.url === '/api/runs/running')!.init!.body));
    expect(body).toMatchObject({source: 'custom', symbols: ['Equity Fund', 'Bond Fund', 'Gold'], trainingMonths: 24, rebalanceMonths: 6});
    expect(body.data.dates).toHaveLength(priceTable().dates.length);
  });

  it('shows the server error when a run is rejected', async () => {
    mockServer({runStatus: 422});
    render(<MarkowitzRunning/>);
    fireEvent.click(screen.getByRole('button', {name: 'Run optimization'}));
    const status = await screen.findByText('Choose a training length of 1–120 months.');
    expect(status.hasAttribute('data-error')).toBe(true);
    expect(byId('result').hidden).toBe(true);
  });

  it('does not open a Basic Markowitz run, and says where it belongs', async () => {
    window.history.replaceState(null, '', '/markowitz/running?run=' + RUN_ID);
    mockServer();
    render(<MarkowitzRunning/>);
    const status = await screen.findByText('This run ID is a Basic Markowitz report. Open it on the Basic Markowitz page.');
    expect(status.hasAttribute('data-error')).toBe(true);
    expect(byId('result').hidden).toBe(true);
  });

  it('is kept off the Basic Markowitz page, which could not show its weights', async () => {
    window.history.replaceState(null, '', '/markowitz/basic?run=' + RUNNING_ID);
    mockServer();
    render(<MarkowitzBasic/>);
    const status = await screen.findByText('This run ID is a Running Markowitz report. Open it on the Running Markowitz page.');
    expect(status.hasAttribute('data-error')).toBe(true);
    expect(byId('result').hidden).toBe(true);
  });
});

describe('Running Markowitz exports', () => {
  it('lists every rebalance and its weights in the CSV', () => {
    const rows = csvRows(runningRun());
    const header = rows.findIndex(row => row[0] === 'Rebalance date');
    expect(rows[header]).toEqual(['Rebalance date', 'Window start', 'Training returns', 'AAPL', 'MSFT']);
    expect(rows.slice(header + 1, header + 4)).toEqual([
      ['2024-01-02', '2022-01-03', 501, .6, .4], ['2024-01-16', '2022-01-18', 500, .25, .75], ['2024-01-30', '2022-01-31', 502, 1, 0]]);
    expect(rows).toContainEqual(['Training length, months', 24]);
    expect(rows).toContainEqual(['Rebalance every, months', 6]);
    const last = runningRun().curve.at(-1)!;
    expect(rows.at(-1)).toEqual([last.date, last.optimized, last.equalWeight, last.drawdown, last.equalDrawdown]);
  });

  it('carries the running weights into the HTML report', () => {
    const run = runningRun();
    const html = renderStaticHtml('Report', <StaticReport report={reportView(run)} analysis={analysis()}>{weightsSection(run)}</StaticReport>);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(weightRows(doc)).toHaveLength(3);
    expect(doc.querySelector('#notes')!.textContent).toContain('refitted on each rebalance date');
  });
});

describe('Finding the optimizer', () => {
  it('serves the page at its path, with or without a trailing slash', () => {
    expect(pageFor('/markowitz/running')).toBe(MarkowitzRunning);
    expect(pageFor('/markowitz/running/')).toBe(MarkowitzRunning);
    expect(pageFor('/markowitz/basic')).toBe(MarkowitzBasic);
  });

  it('is listed on the home page beside Basic Markowitz', () => {
    render(<Home/>);
    const cards = screen.getAllByRole('listitem').filter(item => item.classList.contains('optimizer'));
    expect(cards.map(card => card.querySelector('h3')!.textContent)).toEqual(['Basic Markowitz', 'Running Markowitz', 'SOCP Markowitz']);
    expect(within(cards[1]).getByRole('link', {name: 'Open optimizer'}).getAttribute('href')).toBe('/markowitz/running');
  });
});
