import {useState} from 'react';
import {Allocation} from '../components/Allocation';
import {DOCS_URL} from '../components/Layout';
import {RiskField} from '../components/PresetField';
import {createRun, getRun, runPath} from '../lib/api';
import {saveFile, csv} from '../lib/download';
import {count, day} from '../lib/format';
import type {ReportView, Run} from '../types';
import {sourceName, Workspace} from './Workspace';

export {previousWeekday} from './Workspace';

const ROUTE = '/markowitz/basic';

/** Converts a saved run into the optimizer-neutral shape the shared report renders. */
function reportView(run: Run): ReportView {
  const url = new URL(ROUTE, window.location.origin);
  url.searchParams.set('run', run.id);
  // The JSON download adds the analysis under its own name, so the snapshot is the run alone.
  const {performance, ...saved} = run;
  return {
    id: run.id, created: run.created, url: url.href, route: ROUTE, snapshot: saved,
    analysisUrl: runPath(run.id) + '/performance', analysis: performance,
    title: 'Basic Markowitz · ' + run.request.symbols.join(', '),
    description: 'Weights were fitted on ' + day(run.firstDate) + ' – ' + day(run.trainingEnd) + ' (' + count(run.trainingReturns)
      + ' returns), then tested on the next ' + count(run.testReturns) + ' returns to ' + day(run.lastDate)
      + ' against an equal-weight portfolio.',
    facts: [
      {label: 'Data', value: sourceName(run.request), note: run.request.symbols.length + ' assets'},
      {label: 'Fit window', value: day(run.firstDate) + ' – ' + day(run.trainingEnd), note: count(run.trainingReturns) + ' returns'},
      {label: 'Test window', value: day(run.trainingEnd) + ' – ' + day(run.lastDate), note: count(run.testReturns) + ' returns'},
      {label: 'Risk aversion', value: String(run.request.risk), note: Math.round(run.request.trainingShare * 100) + '% training share'},
      {label: 'Annualization', value: String(run.periodsPerYear), note: 'periods per year'}
    ],
    names: ['Markowitz', 'Equal weight'],
    stats: [{...run.optimized}, {...run.equalWeight}],
    points: run.curve.map(point => ({date: point.date, nav: [point.optimized, point.equalWeight],
      drawdown: [point.drawdown, point.equalDrawdown]}))
  };
}

function exportCsv(run: Run) {
  const rows = [
    ['Run ID', run.id], ['AlgoQuant', run.engine], ['Method', run.methodLabel],
    ['Source', run.request.source], ['Training end', run.trainingEnd], ['Risk aversion', run.request.risk],
    ['Metric', 'Markowitz', 'Equal weight'],
    ...Object.entries(run.optimized).map(([key, value]) => [key, value, run.equalWeight[key as keyof Run['equalWeight']]]),
    [], ['Asset', 'Weight'], ...run.request.symbols.map((symbol, i) => [symbol, run.weights[i]]),
    [], ['Date', 'Markowitz equity', 'Equal-weight equity', 'Markowitz drawdown', 'Equal-weight drawdown'],
    ...run.curve.map(row => [row.date, row.optimized, row.equalWeight, row.drawdown, row.equalDrawdown])
  ];
  saveFile('portoptim-' + run.id + '.csv', csv(rows), 'text/csv;charset=utf-8');
}

export function MarkowitzBasic() {
  const [train, setTrain] = useState('70');
  const [risk, setRisk] = useState('10');
  return <Workspace route={ROUTE} name="Basic Markowitz" tag="Mean–variance" icon="frontier" tutorial={DOCS_URL + 'markowitz.html'}
    summary="Fit mean–variance weights on past prices, then test them against an equal-weight portfolio."
    pending="Running Markowitz optimization…" progress="Fitting the weights, then testing them on later prices."
    create={prices => createRun({...prices, risk: Number(risk), trainingShare: Number(train) / 100})}
    open={getRun} view={reportView} exportCsv={exportCsv}
    allocation={run => <Allocation symbols={run.request.symbols} weights={run.weights}
      notes={[...run.notes, 'AlgoQuant ' + run.engine + ' · ' + run.periodsPerYear + ' periods per year.']}/>}
    period={<>
      <div className="field-row">
        <label htmlFor="train">Training share</label>
        <output htmlFor="train" className="split-readout"><b>{train}%</b> fit · <b>{100 - Number(train)}%</b> test</output>
      </div>
      <input id="train" name="train" value={train} onChange={event => setTrain(event.target.value)}
        type="range" min="50" max="85" step="1"
        title="The earlier part of the period fits the weights; the rest tests them."/>
    </>}
    model={<RiskField value={risk} onChange={setRisk}/>}/>;
}
