import {useState} from 'react';
import {DOCS_URL} from '../components/Layout';
import {PresetField, RiskField} from '../components/PresetField';
import {RunningWeights} from '../components/RunningWeights';
import {createRunningRun, getRunningRun, runPath} from '../lib/api';
import {saveFile, csv} from '../lib/download';
import {count, day} from '../lib/format';
import type {ReportView, RunningRun} from '../types';
import {sourceName, Workspace} from './Workspace';

const ROUTE = '/markowitz/running';
const HISTORY_KEY = 'portoptim-history-running';
const trainingPresets: [string, string][] = [['6', '6 months'], ['12', '1 year'], ['24', '2 years'], ['36', '3 years']];
const rebalancePresets: [string, string][] = [['1', 'Monthly'], ['3', 'Quarterly'], ['6', 'Half-yearly'], ['12', 'Yearly']];

const months = (n: number) => n === 1 ? '1 month' : count(n) + ' months';
const every = (n: number) => n === 1 ? 'every month' : 'every ' + count(n) + ' months';

/** Converts a saved run into the optimizer-neutral shape the shared report renders. */
export function reportView(run: RunningRun): ReportView {
  const url = new URL(ROUTE, window.location.origin);
  url.searchParams.set('run', run.id);
  // The JSON download adds the analysis under its own name, so the snapshot is the run alone.
  const {performance, ...saved} = run;
  const {trainingMonths, rebalanceMonths} = run.request;
  const rebalances = count(run.rebalances.length) + (run.rebalances.length === 1 ? ' rebalance' : ' rebalances');
  return {
    id: run.id, created: run.created, url: url.href, route: ROUTE, snapshot: saved,
    analysisUrl: runPath(run.id) + '/performance', analysis: performance,
    title: 'Running Markowitz · ' + run.request.symbols.join(', '),
    description: 'Weights were refitted ' + every(rebalanceMonths) + ' on the ' + months(trainingMonths)
      + ' of prices before each rebalance: ' + rebalances + ' from ' + day(run.testStart) + ', tested over '
      + count(run.testReturns) + ' returns to ' + day(run.lastDate) + ' against an equal-weight portfolio.',
    facts: [
      {label: 'Data', value: sourceName(run.request), note: run.request.symbols.length + ' assets'},
      {label: 'Training length', value: months(trainingMonths), note: 'before each rebalance'},
      {label: 'Rebalance', value: 'Every ' + every(rebalanceMonths).slice('every '.length), note: rebalances},
      {label: 'Test window', value: day(run.testStart) + ' – ' + day(run.lastDate), note: count(run.testReturns) + ' returns'},
      {label: 'Risk aversion', value: String(run.request.risk), note: run.periodsPerYear + ' periods per year'}
    ],
    names: ['Markowitz', 'Equal weight'],
    stats: [{...run.optimized}, {...run.equalWeight}],
    points: run.curve.map(point => ({date: point.date, nav: [point.optimized, point.equalWeight],
      drawdown: [point.drawdown, point.equalDrawdown]}))
  };
}

/** The run as rows of a CSV: its inputs, the statistics, the weights of every rebalance, then the dated values. */
export function csvRows(run: RunningRun): unknown[][] {
  return [
    ['Run ID', run.id], ['AlgoQuant', run.engine], ['Method', run.methodLabel],
    ['Source', run.request.source], ['Test start', run.testStart], ['Risk aversion', run.request.risk],
    ['Training length, months', run.request.trainingMonths], ['Rebalance every, months', run.request.rebalanceMonths],
    ['Metric', 'Markowitz', 'Equal weight'],
    ...Object.entries(run.optimized).map(([key, value]) => [key, value, run.equalWeight[key as keyof RunningRun['equalWeight']]]),
    [], ['Rebalance date', 'Window start', 'Training returns', ...run.request.symbols],
    ...run.rebalances.map(rebalance => [rebalance.date, rebalance.windowStart, rebalance.trainingReturns, ...rebalance.weights]),
    [], ['Date', 'Markowitz equity', 'Equal-weight equity', 'Markowitz drawdown', 'Equal-weight drawdown'],
    ...run.curve.map(row => [row.date, row.optimized, row.equalWeight, row.drawdown, row.equalDrawdown])
  ];
}

/** The tool's own report section: the weights of every rebalance. */
export function weightsSection(run: RunningRun) {
  return <RunningWeights symbols={run.request.symbols} rebalances={run.rebalances}
    frequency={every(run.request.rebalanceMonths)} training={months(run.request.trainingMonths)}
    notes={[...run.notes, 'AlgoQuant ' + run.engine + ' · ' + run.periodsPerYear + ' periods per year.']}/>;
}

export function MarkowitzRunning() {
  // The defaults are the example of issue #46: two years of training, refitted every six months.
  const [trainingMonths, setTrainingMonths] = useState('24');
  const [rebalanceMonths, setRebalanceMonths] = useState('6');
  const [risk, setRisk] = useState('10');
  return <Workspace route={ROUTE} name="Running Markowitz" tag="Rolling window" icon="rolling" tutorial={DOCS_URL + 'running.html'}
    historyKey={HISTORY_KEY}
    summary="Refit mean–variance weights on a rolling window of past prices at each rebalance, then test them against an equal-weight portfolio."
    pending="Refitting Markowitz weights…" progress="Refitting the weights at each rebalance, then testing them."
    create={prices => createRunningRun({...prices, risk: Number(risk),
      trainingMonths: Number(trainingMonths), rebalanceMonths: Number(rebalanceMonths)})}
    open={getRunningRun} view={reportView}
    exportCsv={run => saveFile('portoptim-' + run.id + '.csv', csv(csvRows(run)), 'text/csv;charset=utf-8')}
    allocation={weightsSection}
    period={<>
      <PresetField id="trainingMonths" label="Training length, months" value={trainingMonths} onChange={setTrainingMonths}
        min="1" max="120" step="1" title="How much price history each refit uses, counted back from its rebalance date."
        presets={trainingPresets} presetsLabel="Training length presets"/>
      <PresetField id="rebalanceMonths" label="Rebalance every, months" value={rebalanceMonths} onChange={setRebalanceMonths}
        min="1" max="60" step="1" title="The time from one refit of the weights to the next."
        presets={rebalancePresets} presetsLabel="Rebalance frequency presets"/>
    </>}
    model={<RiskField value={risk} onChange={setRisk}/>}/>;
}
