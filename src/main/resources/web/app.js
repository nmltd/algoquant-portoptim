'use strict';

const $ = id => document.getElementById(id);
const form = $('setup');
const reportLink = $('report-link');
const runIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const statusLine = $('status');
const percent = new Intl.NumberFormat('en', {style: 'percent', maximumFractionDigits: 2});
const sources = {demo: 'Synthetic demo', coinbase: 'Coinbase', yahoo: 'Yahoo Finance'};
let report;
let drawdown = false;
let busy = false;
const newYorkDate = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric'});
const today = newYorkDate.formatToParts(new Date());
const datePart = type => Number(today.find(part => part.type === type).value);
const businessDay = new Date(Date.UTC(datePart('year'), datePart('month') - 1, datePart('day') - 1));
while ([0, 6].includes(businessDay.getUTCDay())) businessDay.setUTCDate(businessDay.getUTCDate() - 1);
const defaultEnd = businessDay.toISOString().slice(0, 10);
const yahooStart = $('start').defaultValue;
let presetStart = yahooStart;
const symbolPresets = {yahoo: $('symbols').defaultValue, coinbase: 'BTC-USD, ETH-USD, SOL-USD'};
const yesterdayUtc = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
$('end').max = yesterdayUtc;
$('start').max = yesterdayUtc;
$('end').value = defaultEnd;

function status(message, error = false) {
  statusLine.textContent = message;
  statusLine.toggleAttribute('data-error', error);
}

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  if (className) node.className = className;
  return node;
}

async function api(path, options) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
}

function localHistory() {
  try { return JSON.parse(localStorage.getItem('portoptim-history') || '[]'); }
  catch { return []; }
}

const historyTimestamp = new Intl.DateTimeFormat(undefined, {
  year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  second: '2-digit', fractionalSecondDigits: 3, timeZoneName: 'short'
});

function renderHistory() {
  $('history').replaceChildren(...localHistory().map(entry => {
    const item = element('li');
    const button = element('button', entry.label);
    button.type = 'button';
    if (entry.created) {
      const timestamp = new Date(entry.created);
      if (Number.isFinite(timestamp.getTime())) {
        const label = historyTimestamp.format(timestamp);
        const time = element('time', label);
        time.dateTime = entry.created;
        button.append(time);
      }
    }
    button.addEventListener('click', () => openRun(entry.id));
    item.append(button);
    return item;
  }));
}

function historyEntry(run) {
  return {id: run.id, label: run.request.symbols.join(', '), created: run.created};
}

function saveHistory(items) {
  try { localStorage.setItem('portoptim-history', JSON.stringify(items)); } catch { /* ID is still displayed. */ }
  renderHistory();
}

function remember(run) {
  const items = [historyEntry(run), ...localHistory().filter(entry => entry.id !== run.id)].slice(0, 8);
  saveHistory(items);
}

async function restoreHistoryTimestamps() {
  const legacy = localHistory().filter(entry => !entry.created && runIdPattern.test(entry.id));
  if (!legacy.length) return;
  const reports = await Promise.allSettled(legacy.map(entry => api('/api/runs/' + encodeURIComponent(entry.id))));
  const updates = new Map();
  for (const result of reports) {
    if (result.status === 'fulfilled' && result.value.created)
      updates.set(result.value.id, historyEntry(result.value));
  }
  if (updates.size) saveHistory(localHistory().map(entry => entry.created ? entry : (updates.get(entry.id) ?? entry)));
}

function setBusy(value) {
  busy = value;
  $('run').disabled = value;
  $('retrieve').querySelector('button').disabled = value;
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy) return;
  const data = new FormData(form);
  const payload = {
    source: data.get('source'),
    symbols: data.get('symbols').trim().toUpperCase().split(/[,\s]+/).filter(Boolean),
    start: data.get('start'), end: data.get('end'),
    risk: Number(data.get('risk')), trainingShare: Number(data.get('train')) / 100
  };
  setBusy(true);
  status('Running Markowitz optimization…');
  try {
    const run = await api('/api/runs', {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)
    });
    show(run);
    status('Optimization complete. Report saved.');
  } catch (error) {
    status(error.message, true);
  } finally {
    setBusy(false);
  }
});

async function openRun(id) {
  if (busy) return;
  const runId = id.trim().toLowerCase();
  if (!runIdPattern.test(runId)) {
    status('Enter a valid run ID.', true);
    return;
  }
  setBusy(true);
  status('Retrieving report…');
  try {
    show(await api('/api/runs/' + encodeURIComponent(runId)));
    status('Saved report loaded.');
  } catch (error) {
    status(error.message, true);
  } finally {
    setBusy(false);
  }
}

$('retrieve').addEventListener('submit', event => {
  event.preventDefault();
  openRun($('code').value);
});

$('source').addEventListener('change', () => {
  const source = $('source').value;
  $('symbols').value = symbolPresets[source];
  if ($('start').value === presetStart) {
    presetStart = yahooStart;
    if (source === 'coinbase') {
      const end = new Date($('end').value || defaultEnd);
      end.setUTCDate(end.getUTCDate() - 270);
      presetStart = end.toISOString().slice(0, 10);
    }
    $('start').value = presetStart;
  }
});

function show(data) {
  report = data;
  $('empty').hidden = true;
  $('result').hidden = false;
  $('details').textContent = [
    sources[data.request.source], 'Fit ' + data.firstDate + ' to ' + data.trainingEnd,
    data.testReturns + ' test returns through ' + data.lastDate
  ].join(' · ');
  const metrics = [['Total return', data.optimized.totalReturn], ['Annualized volatility', data.optimized.volatility],
    ['Max drawdown', data.optimized.maxDrawdown]];
  $('metrics').replaceChildren(...metrics.map(([label, value]) => {
    const card = element('div', undefined, 'metric');
    card.append(element('span', label), element('strong', percent.format(value)));
    return card;
  }));
  const max = Math.max(1, ...data.weights.map(Math.abs));
  $('weights').replaceChildren(...data.weights.map((weight, index) => {
    const meter = element('meter');
    meter.max = max;
    meter.value = Math.abs(weight);
    meter.setAttribute('aria-label', data.request.symbols[index] + ' absolute weight');
    const row = element('div', undefined, 'weight');
    row.append(element('span', data.request.symbols[index]), meter, element('strong', percent.format(weight)));
    return row;
  }));
  const stats = [['Total return', 'totalReturn'], ['Annualized return', 'annualReturn'],
    ['Annualized volatility', 'volatility'], ['Sharpe ratio (zero risk-free rate)', 'sharpe'], ['Max drawdown', 'maxDrawdown']];
  $('stats').replaceChildren(...stats.map(([label, key]) => {
    const row = element('tr');
    const heading = element('th', label);
    heading.scope = 'row';
    row.append(heading);
    for (const values of [data.optimized, data.equalWeight]) {
      const value = values[key];
      row.append(element('td', value === null ? '—' : key === 'sharpe' ? value.toFixed(2) : percent.format(value)));
    }
    return row;
  }));
  $('notes').replaceChildren(...data.notes.map(note => element('li', note)),
    element('li', 'AlgoQuant ' + data.engine + ' · ' + data.periodsPerYear + ' periods per year.'));
  $('run-id').textContent = data.id;
  $('code').value = data.id;
  const url = new URL('/markowitz/basic', window.location.origin);
  url.searchParams.set('run', data.id);
  reportLink.href = url.href;
  reportLink.textContent = url.href;
  window.history.replaceState(null, '', url);
  remember(data);
  renderChart();
}

function svg(tag, attributes, label) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (label !== undefined) node.textContent = label;
  return node;
}

function renderChart() {
  const keys = drawdown ? ['drawdown', 'equalDrawdown'] : ['optimized', 'equalWeight'];
  const values = report.curve.flatMap(point => keys.map(key => point[key]));
  const low = Math.min(...values), high = Math.max(...values);
  const pad = Math.max((high - low) * .08, .001);
  const min = low - pad, max = high + pad;
  const y = value => 220 - 200 * (value - min) / (max - min);
  const x = index => 67 + 592 * index / (report.curve.length - 1);
  const chart = $('chart');
  chart.replaceChildren();
  for (let i = 0; i <= 4; i++) {
    const value = min + (max - min) * i / 4;
    const height = y(value);
    chart.append(svg('line', {x1: 67, x2: 659, y1: height, y2: height, class: 'grid-lines'}),
      svg('text', {x: 56, y: height + 4, 'text-anchor': 'end', class: 'axis'},
        drawdown ? percent.format(value) : value.toFixed(2)));
  }
  for (const [i, key] of keys.entries()) {
    const points = report.curve.map((point, index) => x(index) + ',' + y(point[key])).join(' ');
    chart.append(svg('polyline', {points, class: i ? 'line benchmark' : 'line'}));
  }
  chart.append(svg('text', {x: 67, y: 246, class: 'axis'}, report.curve[0].date),
    svg('text', {x: 659, y: 246, 'text-anchor': 'end', class: 'axis'}, report.curve.at(-1).date));
}

$('toggle').addEventListener('click', () => {
  drawdown = !drawdown;
  $('toggle').setAttribute('aria-pressed', String(drawdown));
  $('toggle').textContent = drawdown ? 'Show equity' : 'Show drawdown';
  $('chart-title').textContent = drawdown ? 'Test drawdown' : 'Test equity';
  renderChart();
});

$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(report.id);
    status('Run ID copied.');
  } catch {
    $('code').select();
    status('Select and copy the run ID from the field.');
  }
});

$('copy-report-link').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(reportLink.href);
    status('Report URL copied.');
  } catch {
    reportLink.focus();
    status('Use the report link to copy its address.');
  }
});

$('download').addEventListener('click', () => {
  const rows = [
    ['Run ID', report.id], ['AlgoQuant', report.engine], ['Method', report.methodLabel],
    ['Source', report.request.source], ['Training end', report.trainingEnd], ['Risk aversion', report.request.risk],
    ['Metric', 'Markowitz', 'Equal weight'],
    ...Object.entries(report.optimized).map(([key, value]) => [key, value, report.equalWeight[key]]),
    [], ['Asset', 'Weight'], ...report.request.symbols.map((symbol, i) => [symbol, report.weights[i]]),
    [], ['Date', 'Markowitz equity', 'Equal-weight equity', 'Markowitz drawdown', 'Equal-weight drawdown'],
    ...report.curve.map(row => [row.date, row.optimized, row.equalWeight, row.drawdown, row.equalDrawdown])
  ];
  const body = rows.map(row => row.join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([body], {type: 'text/csv;charset=utf-8'}));
  const link = element('a');
  link.href = url;
  link.download = 'portoptim-' + report.id + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

renderHistory();
const linkedRun = new URLSearchParams(window.location.search).get('run');
if (linkedRun !== null) openRun(linkedRun);
restoreHistoryTimestamps();
