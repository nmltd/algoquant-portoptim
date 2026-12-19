import {useState} from 'react';
import {ConstrainedWeights} from '../components/ConstrainedWeights';
import {ConstraintEditor} from '../components/ConstraintEditor';
import {DOCS_URL} from '../components/Layout';
import {RiskField} from '../components/PresetField';
import {createSocpRun, getSocpRun, runPath} from '../lib/api';
import {describe, initialForm, toConstraints} from '../lib/constraints';
import {saveFile, csv} from '../lib/download';
import {count, day} from '../lib/format';
import type {ReportView, SocpRun} from '../types';
import {sourceName, Workspace} from './Workspace';

const ROUTE = '/markowitz/socp';
const HISTORY_KEY = 'portoptim-history-socp';

/** Converts a saved run into the optimizer-neutral shape the shared report renders. */
export function reportView(run: SocpRun): ReportView {
  const url = new URL(ROUTE, window.location.origin);
  url.searchParams.set('run', run.id);
  // The JSON download adds the analysis under its own name, so the snapshot is the run alone.
  const {performance, ...saved} = run;
  const [budget, ...limits] = describe(run.request.constraints);
  return {
    id: run.id, created: run.created, url: url.href, route: ROUTE, snapshot: saved,
    analysisUrl: runPath(run.id) + '/performance', analysis: performance,
    title: 'SOCP Markowitz · ' + run.request.symbols.join(', '),
    description: 'Weights were fitted under constraints (' + [budget.toLowerCase(), ...limits].join(', ') + ') on ' + day(run.firstDate)
      + ' – ' + day(run.trainingEnd) + ' (' + count(run.trainingReturns) + ' returns), then tested on the next '
      + count(run.testReturns) + ' returns to ' + day(run.lastDate) + ' against an equal-weight portfolio.',
    facts: [
      {label: 'Data', value: sourceName(run.request), note: run.request.symbols.length + ' assets'},
      {label: 'Fit window', value: day(run.firstDate) + ' – ' + day(run.trainingEnd), note: count(run.trainingReturns) + ' returns'},
      {label: 'Test window', value: day(run.trainingEnd) + ' – ' + day(run.lastDate), note: count(run.testReturns) + ' returns'},
      {label: 'Constraints', value: budget, note: limits.join(' · ')},
      {label: 'Risk aversion', value: String(run.request.risk), note: Math.round(run.request.trainingShare * 100) + '% training share'}
    ],
    names: ['SOCP Markowitz', 'Equal weight'],
    stats: [{...run.optimized}, {...run.equalWeight}],
    points: run.curve.map(point => ({date: point.date, nav: [point.optimized, point.equalWeight],
      drawdown: [point.drawdown, point.equalDrawdown]}))
  };
}

/** The run as rows of a CSV: its inputs, the statistics, each weight with its limits, the constraint checks, then the dated values. */
export function csvRows(run: SocpRun): unknown[][] {
  const {constraints} = run.request;
  return [
    ['Run ID', run.id], ['AlgoQuant', run.engine], ['Method', run.methodLabel],
    ['Source', run.request.source], ['Training end', run.trainingEnd], ['Risk aversion', run.request.risk],
    ['Budget', constraints.budget], ['Minimum weight', constraints.minWeight], ['Maximum weight', constraints.maxWeight],
    ['Gross exposure limit', constraints.grossExposure], ['Market impact', constraints.impact],
    ['Metric', 'SOCP Markowitz', 'Equal weight'],
    ...Object.entries(run.optimized).map(([key, value]) => [key, value, run.equalWeight[key as keyof SocpRun['equalWeight']]]),
    [], ['Asset', 'Sector', 'Weight', 'Minimum weight', 'Maximum weight', 'Position', 'Basic Markowitz weight'],
    ...run.request.symbols.map((symbol, i) => [symbol, run.positions[i].sector, run.weights[i], run.positions[i].min,
      run.positions[i].max, run.positions[i].status, run.markowitz?.[i]]),
    [], ['Constraint', 'Sector', 'Relation', 'Limit', 'Portfolio', 'On the limit'],
    ...run.checks.map(check => [check.kind, check.name, check.relation, check.limit, check.value, check.limit === null ? null : check.binding]),
    [], ['Fit window, annualized', 'SOCP Markowitz', 'Basic Markowitz'],
    ['Mean return', run.fit.expectedReturn, run.markowitzFit?.expectedReturn],
    ['Volatility', run.fit.volatility, run.markowitzFit?.volatility],
    [], ['Date', 'SOCP Markowitz equity', 'Equal-weight equity', 'SOCP Markowitz drawdown', 'Equal-weight drawdown'],
    ...run.curve.map(row => [row.date, row.optimized, row.equalWeight, row.drawdown, row.equalDrawdown])
  ];
}

export function MarkowitzSocp() {
  const [train, setTrain] = useState('70');
  const [risk, setRisk] = useState('10');
  const [constraints, setConstraints] = useState(initialForm);
  return <Workspace route={ROUTE} name="SOCP Markowitz" tag="Constrained mean–variance" icon="cone" tutorial={DOCS_URL + 'socp.html'}
    historyKey={HISTORY_KEY}
    summary="Fit mean–variance weights under position, sector and exposure limits with a second-order cone solver, then test them against an equal-weight portfolio."
    pending="Running SOCP optimization…" progress="Fitting the weights under the constraints, then testing them on later prices."
    create={prices => createSocpRun({...prices, risk: Number(risk), trainingShare: Number(train) / 100,
      constraints: toConstraints(constraints, prices.symbols)})}
    open={getSocpRun} view={reportView}
    exportCsv={run => saveFile('portoptim-' + run.id + '.csv', csv(csvRows(run)), 'text/csv;charset=utf-8')}
    allocation={run => <ConstrainedWeights run={run}/>}
    period={<>
      <div className="field-row">
        <label htmlFor="train">Training share</label>
        <output htmlFor="train" className="split-readout"><b>{train}%</b> fit · <b>{100 - Number(train)}%</b> test</output>
      </div>
      <input id="train" name="train" value={train} onChange={event => setTrain(event.target.value)}
        type="range" min="50" max="85" step="1"
        title="The earlier part of the period fits the weights; the rest tests them."/>
    </>}
    model={<RiskField value={risk} onChange={setRisk}/>}
    constraints={assets => <ConstraintEditor symbols={assets} value={constraints} onChange={setConstraints}/>}/>;
}
