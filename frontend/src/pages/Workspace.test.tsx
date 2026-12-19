import {fireEvent, render, screen} from '@testing-library/react';
import {useState} from 'react';
import {describe, expect, it} from 'vitest';
import {getRun} from '../lib/api';
import {mockServer, RUN_ID} from '../test/fixtures';
import type {ReportView, Run} from '../types';
import {Workspace} from './Workspace';

const view = (run: Run): ReportView => ({
  id: run.id, created: run.created, url: 'https://example.test/?run=' + run.id, route: '/markowitz/basic', snapshot: run,
  analysisUrl: '/api/runs/' + run.id + '/performance', analysis: run.performance, title: 'A run', description: '',
  names: ['Markowitz', 'Equal weight'], stats: [{...run.optimized}, {...run.equalWeight}],
  points: run.curve.map(p => ({date: p.date, nav: [p.optimized, p.equalWeight], drawdown: [p.drawdown, p.equalDrawdown]}))
});

/** An optimizer page that writes its functions inline, so the shell gets new ones each time the page renders. */
function InlinePage() {
  const [risk, setRisk] = useState('10');
  return <Workspace route="/markowitz/basic" name="An optimizer" tag="Test" icon="allocation" summary="" tutorial="#"
    pending="" progress="" create={() => getRun(RUN_ID)} open={id => getRun(id)}
    view={run => view(run)} exportCsv={() => {}} allocation={() => null}
    model={<input aria-label="Risk" value={risk} onChange={event => setRisk(event.target.value)}/>}/>;
}

describe('Optimizer page shell', () => {
  it('does not fetch a linked run again when the page changes one of its own inputs', async () => {
    window.history.replaceState(null, '', '/markowitz/basic?run=' + RUN_ID);
    const calls = mockServer();
    render(<InlinePage/>);
    await screen.findByText('Saved report loaded.');
    fireEvent.change(screen.getByLabelText('Risk'), {target: {value: '20'}});
    await new Promise(resolve => setTimeout(resolve, 60));
    expect(calls.filter(call => call.url === '/api/runs/' + RUN_ID)).toHaveLength(1);
    expect(screen.getByText('Saved report loaded.')).toBeTruthy();
  });

  it('links back to the list in the same tab and opens the forum in a new one', () => {
    window.history.replaceState(null, '', '/markowitz/basic');
    mockServer();
    render(<InlinePage/>);
    const back = screen.getByRole('link', {name: 'Back'});
    expect(back.getAttribute('href')).toBe('/');
    expect(back.getAttribute('target')).toBeNull();
    const forum = screen.getByRole('link', {name: /Ask the forum/});
    expect(forum.getAttribute('target')).toBe('_blank');
    expect(forum.getAttribute('rel')).toContain('noopener');
  });
});
