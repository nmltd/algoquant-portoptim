import {fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {describe, expect, it} from 'vitest';
import {analysis, mockServer, priceTable, run, RUN_ID} from '../test/fixtures';
import {renderStaticHtml} from '../report/exportHtml';
import {testHighlights} from '../report/Highlights';
import {StaticReport} from '../report/PerformanceReport';
import {MarkowitzBasic, previousWeekday} from './MarkowitzBasic';
import sampleFile from '../../public/samples/portoptim-sample.csv?raw';
import {SAMPLE_CSV_URL, SAMPLE_XLSX_URL} from './PriceSource';

const byId = (id: string) => document.getElementById(id)!;

async function openLinkedRun(options?: Parameters<typeof mockServer>[0]) {
  window.history.replaceState(null, '', '/markowitz/basic?run=' + RUN_ID);
  const calls = mockServer(options);
  render(<MarkowitzBasic/>);
  await screen.findByText('Saved report loaded.');
  return calls;
}

describe('previousWeekday', () => {
  it('skips back over the weekend in New York', () => {
    // Tuesday 8 December 2026, 09:00 in New York.
    expect(previousWeekday(new Date('2026-12-08T14:00:00Z'))).toBe('2026-12-07');
    // Monday 7 December 2026: the previous weekday is Friday.
    expect(previousWeekday(new Date('2026-12-07T14:00:00Z'))).toBe('2026-12-04');
  });
});

describe('Basic Markowitz page', () => {
  it('submits market-data inputs and shows weights, headline tiles and the analysis', async () => {
    const calls = mockServer();
    render(<MarkowitzBasic/>);
    expect(screen.getByLabelText('Assets')).toHaveProperty('value', 'AAPL, MSFT, NVDA, AMZN, GOOGL, META, TSLA');
    expect(screen.getByText('Ready')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Assets'), {target: {value: ' aapl, msft '}});
    fireEvent.change(screen.getByLabelText('Training share'), {target: {value: '80'}});
    fireEvent.click(screen.getByRole('button', {name: '100 Cautious'}));
    fireEvent.click(screen.getByRole('button', {name: 'Run optimization'}));

    await screen.findByText('Optimization complete. Report saved.');
    const body = JSON.parse(String(calls[0].init!.body));
    expect(body).toMatchObject({source: 'yahoo', symbols: ['AAPL', 'MSFT'], start: '2020-01-01', risk: 100, trainingShare: .8});
    expect(body.data).toBeUndefined();

    expect(document.getElementById('empty')).toBeNull();
    expect(screen.getByText('Report saved')).toBeTruthy();
    expect(byId('report-title').textContent).toBe('Basic Markowitz · AAPL, MSFT');
    // The page already names the optimizer and the assets, so the title is kept for printed copies only.
    expect(byId('report-title').className).toBe('pdf-only');
    expect(screen.getByRole('heading', {name: 'Backtest report'})).toBeTruthy();
    expect(byId('details').textContent).toContain('tested on the next 29 returns to 31 Jan 2024');
    expect(within(byId('weights')).getByText('60.00%')).toBeTruthy();
    expect(window.location.search).toBe('?run=' + RUN_ID);
    expect(JSON.parse(localStorage.getItem('portoptim-history')!)[0]).toMatchObject({id: RUN_ID, label: 'AAPL, MSFT'});

    // Headline tiles compare with equal weight: higher return is better, higher volatility is worse.
    const tiles = [...document.querySelectorAll('.kpi')];
    expect(tiles).toHaveLength(5);
    expect(tiles[0].querySelector('.kpi-value')!.textContent).toBe('29.00%');
    expect(tiles[0].querySelector('.delta')!.className).toContain('good');
    expect(tiles[0].querySelector('.delta')!.textContent).toContain('+14.50 pp');
    expect(tiles[2].querySelector('.delta')!.className).toContain('bad');
    // The arrow follows the sign of the difference; the colour says whether that is good.
    expect(tiles[2].querySelector('.delta')!.textContent).toContain('▲ +');

    // The analysis arrived with the run, so it is on screen at once and nothing more is requested.
    expect(byId('analysis-status').textContent).toBe('');
    expect(byId('comparison-charts').querySelectorAll('.comparison-chart')).toHaveLength(4);
    expect(byId('library-measures').querySelectorAll('details')).toHaveLength(2);
    expect(document.getElementById('fallback-measures')).toBeNull();
    expect((byId('download-measures') as HTMLButtonElement).disabled).toBe(false);
    expect(calls.map(call => call.url)).toEqual(['/api/runs']);
  });

  it('shows a saved run with its analysis from one request', async () => {
    const calls = await openLinkedRun();
    expect(screen.queryByText('Loading performance analysis…')).toBeNull();
    expect(byId('library-measures').querySelectorAll('details')).toHaveLength(2);
    expect(calls.map(call => call.url)).toEqual(['/api/runs/' + RUN_ID]);
  });

  it('asks for the analysis separately when the run arrives without it', async () => {
    const calls = await openLinkedRun({embedded: false});
    await waitFor(() => expect(byId('library-measures').querySelectorAll('details')).toHaveLength(2));
    expect(byId('analysis-status').textContent).toBe('');
    expect(calls.map(call => call.url)).toEqual(['/api/runs/' + RUN_ID, '/api/runs/' + RUN_ID + '/performance']);
  });

  it('switches the symbol preset with the provider', () => {
    mockServer();
    render(<MarkowitzBasic/>);
    fireEvent.change(screen.getByLabelText('Provider'), {target: {value: 'coinbase'}});
    expect(screen.getByLabelText('Assets')).toHaveProperty('value', 'BTC-USD, ETH-USD, SOL-USD');
  });

  it('shows the server error when a run is rejected', async () => {
    mockServer({runStatus: 422});
    render(<MarkowitzBasic/>);
    fireEvent.click(screen.getByRole('button', {name: 'Run optimization'}));
    const status = await screen.findByText('Enter 2–8 distinct symbols.');
    expect(status.hasAttribute('data-error')).toBe(true);
    expect(byId('result').hidden).toBe(true);
  });

  it('falls back to the saved statistics when the analysis cannot be loaded', async () => {
    await openLinkedRun({analysisStatus: 503, embedded: false});
    await screen.findByText('The detailed analysis could not be loaded. The saved statistics are shown instead.');
    expect(byId('stats').querySelectorAll('tr')).toHaveLength(5);
    expect(document.getElementById('comparison-charts')).toBeNull();
    expect((byId('download-html') as HTMLButtonElement).disabled).toBe(false);
    expect((byId('download-measures') as HTMLButtonElement).disabled).toBe(true);
  });

  it('rejects a malformed run ID without calling the server', () => {
    const calls = mockServer();
    render(<MarkowitzBasic/>);
    fireEvent.change(screen.getByLabelText('Run ID'), {target: {value: 'not-a-run'}});
    fireEvent.submit(byId('retrieve'));
    expect(screen.getByText('Enter a valid run ID.')).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it('filters measures and expands or collapses every group', async () => {
    await openLinkedRun();
    await waitFor(() => expect(byId('library-measures').querySelectorAll('details')).toHaveLength(2));
    fireEvent.click(screen.getByRole('tab', {name: 'All measures (4)'}));
    const groups = () => [...byId('library-measures').querySelectorAll('details')];

    fireEvent.click(screen.getByRole('button', {name: 'Expand all'}));
    expect(groups().every(group => group.open)).toBe(true);
    fireEvent.click(screen.getByRole('button', {name: 'Collapse all'}));
    expect(groups().some(group => group.open)).toBe(false);

    // Calmar is N/A for both accounts: the reason is shown once, and the N/A cells are not repeated in words.
    expect(within(byId('library-measures')).getAllByText('Needs a full year.')).toHaveLength(1);
    expect(within(byId('library-measures')).queryByText(/not applicable/)).toBeNull();

    fireEvent.change(screen.getByLabelText('Filter performance measures'), {target: {value: 'sortino'}});
    expect(byId('measure-count').textContent).toBe('1 of 4 measures match.');
    expect(groups()).toHaveLength(1);
    expect(groups()[0].open).toBe(true);
    fireEvent.click(screen.getByRole('button', {name: 'Clear search'}));
    expect(groups()).toHaveLength(2);
  });

  it('splits the report into tabs that keep their state', async () => {
    await openLinkedRun();
    await screen.findByRole('tab', {name: 'All measures (4)'});
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map(tab => tab.textContent)).toEqual(['Allocation', 'Performance', 'Risk & return', 'All measures (4)']);
    const panel = (name: string) => byId(screen.getByRole('tab', {name}).getAttribute('aria-controls')!);
    expect(panel('Allocation').hidden).toBe(false);
    expect(within(panel('Allocation')).getByText('Portfolio weights')).toBeTruthy();
    expect(panel('Performance').hidden).toBe(true);

    // Arrow keys move between tabs and wrap around; only the selected tab is in the tab order.
    fireEvent.keyDown(tabs[0], {key: 'ArrowLeft'});
    expect(tabs[3].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[3]);
    expect(tabs.map(tab => tab.tabIndex)).toEqual([-1, -1, -1, 0]);
    fireEvent.keyDown(tabs[3], {key: 'Home'});
    expect(panel('Allocation').hidden).toBe(false);

    // A zoomed chart stays zoomed after visiting another tab.
    fireEvent.click(tabs[1]);
    fireEvent.click(screen.getByRole('button', {name: 'Zoom in'}));
    fireEvent.click(tabs[2]);
    expect(within(panel('Risk & return')).getAllByRole('img').length).toBeGreaterThan(0);
    fireEvent.click(tabs[1]);
    expect(byId('chart-values').textContent).toBe('Showing 7 Jan 2024 – 26 Jan 2024');
  });

  it('keeps every download in the report header menu', async () => {
    await openLinkedRun();
    await screen.findByRole('tab', {name: 'All measures (4)'});
    const group = screen.getByRole('group', {name: 'Download report'});
    const title = (element: Element) => element.querySelector('.menu-item-title')!.textContent;
    expect(within(group).getAllByRole('button').map(title)).toEqual(['PDF', 'HTML', 'CSV', 'Measures CSV', 'JSON']);
    expect(within(group).getByRole('link', {name: /^Excel/}).getAttribute('href')).toBe('/api/runs/' + RUN_ID + '/performance.xlsx');
  });

  it('zooms the history chart and switches to drawdown', async () => {
    await openLinkedRun();
    fireEvent.click(screen.getByRole('tab', {name: 'Performance'}));
    expect(byId('chart-values').textContent).toBe('Showing 2 Jan 2024 – 31 Jan 2024');
    fireEvent.click(screen.getByRole('button', {name: 'Zoom in'}));
    expect(byId('chart-values').textContent).toBe('Showing 7 Jan 2024 – 26 Jan 2024');
    fireEvent.keyDown(byId('chart'), {key: 'Home'});
    expect(byId('chart-values').textContent).toBe('Showing 2 Jan 2024 – 31 Jan 2024');
    fireEvent.click(screen.getByRole('button', {name: 'Drawdown'}));
    expect(byId('chart-title').textContent).toBe('Drawdown');
    expect(byId('chart').textContent).toContain('%');
  });
});

describe('Your own data (issue #19)', () => {
  it('uploads a file, previews its columns and runs on the chosen ones', async () => {
    const calls = mockServer();
    render(<MarkowitzBasic/>);
    fireEvent.click(screen.getByRole('radio', {name: 'Upload file'}));
    expect(screen.queryByLabelText('Assets')).toBeNull();

    const file = new File(['Date,A,B\n'], 'prices.xlsx');
    fireEvent.change(screen.getByLabelText('Price file'), {target: {files: [file]}});
    await screen.findByText('prices.xlsx');
    const upload = calls.find(call => call.url === '/api/data')!;
    expect(upload.init!.body).toBe(file);
    expect((upload.init!.headers as Record<string, string>)['X-File-Name']).toBe('prices.xlsx');

    // Every column starts selected; the date range follows the file.
    const picks = screen.getAllByRole('checkbox') as HTMLInputElement[];
    expect(picks.map(p => p.checked)).toEqual([true, true, true]);
    expect(screen.getByText('99%')).toBeTruthy();
    expect(screen.getByText('1 note about this file')).toBeTruthy();
    expect(screen.getByLabelText('Start date')).toHaveProperty('value', '2024-01-01');
    expect(screen.getByLabelText('End date')).toHaveProperty('value', '2024-05-17');

    fireEvent.click(picks[2]);
    fireEvent.change(screen.getByLabelText('Start date'), {target: {value: '2024-01-08'}});
    fireEvent.click(screen.getByRole('button', {name: 'Run optimization'}));
    await screen.findByText('Optimization complete. Report saved.');

    const body = JSON.parse(String(calls.find(call => call.url === '/api/runs')!.init!.body));
    expect(body.source).toBe('custom');
    expect(body.symbols).toEqual(['Equity Fund', 'Bond Fund']);
    expect(body.data.name).toBe('prices.xlsx');
    expect(Object.keys(body.data.series)).toEqual(['Equity Fund', 'Bond Fund']);
    expect(body.data.dates[0]).toBe('2024-01-08');
    expect(body.data.dates).toHaveLength(priceTable().dates.length - 5);
    expect(body.data.series['Equity Fund'][0]).toBe(105);
  });

  it('needs at least two assets before running', async () => {
    const calls = mockServer();
    render(<MarkowitzBasic/>);
    fireEvent.click(screen.getByRole('radio', {name: 'Upload file'}));
    fireEvent.click(screen.getByRole('button', {name: 'Run optimization'}));
    expect(screen.getByText('Upload a price file first.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Price file'), {target: {files: [new File(['x'], 'p.csv')]}});
    await screen.findByText('prices.xlsx');
    const picks = screen.getAllByRole('checkbox');
    fireEvent.click(picks[0]);
    fireEvent.click(picks[1]);
    fireEvent.click(screen.getByRole('button', {name: 'Run optimization'}));
    expect(screen.getByText('Choose 2 to 8 assets from your file.')).toBeTruthy();
    expect(calls.filter(call => call.url === '/api/runs')).toHaveLength(0);
  });

  it('loads a link and explains a link that cannot be opened', async () => {
    const calls = mockServer();
    render(<MarkowitzBasic/>);
    fireEvent.click(screen.getByRole('radio', {name: 'Link'}));
    const input = screen.getByLabelText('Link to a sheet or file');
    fireEvent.change(input, {target: {value: 'https://docs.google.com/spreadsheets/d/private/edit'}});
    fireEvent.click(screen.getByRole('button', {name: 'Load'}));
    expect((await screen.findByRole('alert')).textContent).toContain('anyone with the link');

    fireEvent.change(input, {target: {value: 'https://example.com/prices.csv'}});
    fireEvent.keyDown(input, {key: 'Enter'});
    await screen.findByText('prices.xlsx');
    expect(JSON.parse(String(calls.at(-1)!.init!.body))).toEqual({url: 'https://example.com/prices.csv'});
    fireEvent.click(screen.getByRole('button', {name: 'Change'}));
    expect(screen.getByLabelText('Link to a sheet or file')).toBeTruthy();
  });

  it('keeps an uploaded file out of the Link tab', async () => {
    mockServer();
    render(<MarkowitzBasic/>);
    fireEvent.click(screen.getByRole('radio', {name: 'Upload file'}));
    fireEvent.change(screen.getByLabelText('Price file'), {target: {files: [new File(['x'], 'p.csv')]}});
    await screen.findByText('prices.xlsx');

    fireEvent.click(screen.getByRole('radio', {name: 'Link'}));
    expect(screen.queryByText('prices.xlsx')).toBeNull();
    expect(screen.getByLabelText('Link to a sheet or file')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name: 'Run optimization'}));
    expect(screen.getByText('Load a link first.')).toBeTruthy();

    fireEvent.click(screen.getByRole('radio', {name: 'Upload file'}));
    expect(screen.getByText('prices.xlsx')).toBeTruthy();
    expect(screen.getByLabelText('Start date')).toHaveProperty('value', '2024-01-01');
  });

  it('moves between price sources with the arrow keys, as one tab stop', () => {
    mockServer();
    render(<MarkowitzBasic/>);
    const market = screen.getByRole('radio', {name: 'Market data'});
    expect(screen.getAllByRole('radio').map(r => r.tabIndex)).toEqual([0, -1, -1]);
    fireEvent.keyDown(market, {key: 'ArrowRight'});
    const upload = screen.getByRole('radio', {name: 'Upload file'});
    expect(upload.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(upload);
    fireEvent.keyDown(upload, {key: 'ArrowLeft'});
    fireEvent.keyDown(screen.getByRole('radio', {name: 'Market data'}), {key: 'ArrowLeft'});
    expect(screen.getByRole('radio', {name: 'Link'}).getAttribute('aria-checked')).toBe('true');
  });

  it('does not let the start date pass the end date', () => {
    mockServer();
    render(<MarkowitzBasic/>);
    fireEvent.change(screen.getByLabelText('End date'), {target: {value: '2023-06-30'}});
    fireEvent.change(screen.getByLabelText('Start date'), {target: {value: '2021-03-01'}});
    expect(screen.getByLabelText('Start date').getAttribute('max')).toBe('2023-06-30');
    expect(screen.getByLabelText('End date').getAttribute('min')).toBe('2021-03-01');
  });

  it('starts the Link box on the public sample file, which loads as is', async () => {
    const calls = mockServer();
    render(<MarkowitzBasic/>);
    fireEvent.click(screen.getByRole('radio', {name: 'Link'}));
    expect(screen.getByLabelText('Link to a sheet or file')).toHaveProperty('value', SAMPLE_CSV_URL);
    expect(screen.getByText('File format · same for upload and link')).toBeTruthy();
    expect(screen.getByRole('link', {name: 'Excel'}).getAttribute('href')).toBe(SAMPLE_XLSX_URL);
    fireEvent.click(screen.getByRole('button', {name: 'Load'}));
    await screen.findByText('prices.xlsx');
    expect(JSON.parse(String(calls.at(-1)!.init!.body))).toEqual({url: SAMPLE_CSV_URL});
  });

  it('shows the same format example on the Upload tab', () => {
    mockServer();
    render(<MarkowitzBasic/>);
    fireEvent.click(screen.getByRole('radio', {name: 'Upload file'}));
    expect(screen.getByText('File format · same for upload and link')).toBeTruthy();
    expect(screen.getByRole('link', {name: 'CSV'}).getAttribute('href')).toBe(SAMPLE_CSV_URL);
  });

  it('ships a sample file in the expected layout', () => {
    const lines = sampleFile.trim().split('\n');
    expect(lines[0]).toBe('Date,Global Equity,Bond Fund,Gold');
    expect(lines).toHaveLength(401);
    expect(lines[1]).toMatch(/^2023-01-02,\d+\.\d\d,\d+\.\d\d,\d+\.\d\d$/);
  });
});

describe('report highlights', () => {
  it('summarizes the test period from the equity curve', () => {
    const points = run().curve.map(p => ({date: p.date, nav: [p.optimized, p.equalWeight], drawdown: [p.drawdown, p.equalDrawdown]}));
    const h = testHighlights({points, names: ['Markowitz', 'Equal weight']} as never);
    expect(h.growth[0]).toBeCloseTo(12_900);
    expect(h.excess).toBeCloseTo(.145);
    expect(h.days).toBe(29);
    expect(h.best!.date).toBe('2024-01-03');
    expect(h.ahead).toBe(1);
  });
});

describe('HTML report export', () => {
  const view = {
    id: RUN_ID, created: run().created, url: 'https://example.test/markowitz/basic?run=' + RUN_ID, route: '/markowitz/basic',
    snapshot: run(), analysisUrl: '/api/runs/' + RUN_ID + '/performance', title: 'Basic Markowitz · AAPL, MSFT',
    description: 'Yahoo Finance', names: ['Markowitz', 'Equal weight'],
    stats: [{...run().optimized}, {...run().equalWeight}],
    points: run().curve.map(p => ({date: p.date, nav: [p.optimized, p.equalWeight], drawdown: [p.drawdown, p.equalDrawdown]}))
  };
  const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

  it('writes a self-contained report without controls', () => {
    const doc = parse(renderStaticHtml(view.title, <StaticReport report={view} analysis={analysis()}><p id="extra">Weights</p></StaticReport>));
    expect(doc.title).toBe(view.title);
    expect(doc.querySelector('#report-title')!.textContent).toBe(view.title);
    expect(doc.querySelector('#report-title')!.classList.contains('pdf-only')).toBe(false);
    expect(doc.querySelector('style')!.textContent).toContain('#export-drawdown');
    expect(doc.querySelector('#result #extra')).not.toBeNull();
    expect(doc.querySelectorAll('button, input, .measure-tools, .comparison-hover, [tabindex], [role=tablist]')).toHaveLength(0);
    expect(doc.querySelectorAll('.kpi')).toHaveLength(5);
    expect(doc.querySelector('#export-drawdown polyline')).not.toBeNull();
    expect([...doc.querySelectorAll('details')].every(group => group.open)).toBe(true);
    expect(doc.querySelector<HTMLAnchorElement>('#pdf-report-url a')!.href).toBe(view.url);
    expect(doc.querySelector('#analysis-status')).toBeNull();
  });

  it('includes the saved statistics when the analysis was unavailable', () => {
    const doc = parse(renderStaticHtml(view.title, <StaticReport report={view} analysis={null}/>));
    expect(doc.querySelector('#analysis-status')!.textContent).toContain('detailed analysis was unavailable');
    expect(doc.querySelectorAll('#fallback-measures tbody tr')).toHaveLength(5);
  });
});
