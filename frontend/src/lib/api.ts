import type {Analysis, PriceTable, Run, RunRequest, RunningRequest, RunningRun, SocpRequest, SocpRun} from '../types';

export const runIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, options);
  let data: {error?: string} | undefined;
  try { data = await response.json(); } catch { data = undefined; }
  if (!response.ok || data === undefined)
    throw new Error(data?.error || 'The server could not complete the request. Try again shortly.');
  return data as T;
}

export const runPath = (id: string) => '/api/runs/' + encodeURIComponent(id);

export function createRun(request: RunRequest): Promise<Run> {
  return api<Run>('/api/runs', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(request)
  });
}

type AnyRun = Run | RunningRun | SocpRun;
type Tool = 'Basic Markowitz' | 'Running Markowitz' | 'SOCP Markowitz';

/**
 * Saved runs of every tool share one address by ID. Only a Running Markowitz report lists rebalances, and only
 * an SOCP Markowitz report checks its weights against constraints.
 */
const toolOf = (run: AnyRun): Tool => Array.isArray((run as RunningRun).rebalances) ? 'Running Markowitz'
  : Array.isArray((run as SocpRun).checks) ? 'SOCP Markowitz' : 'Basic Markowitz';

/** A saved run of one tool. Refuses another tool's run, which this tool's page cannot show. */
async function getSaved<R extends AnyRun>(id: string, tool: Tool): Promise<R> {
  const run = await api<AnyRun>(runPath(id));
  const made = toolOf(run);
  if (made !== tool) throw new Error('This run ID is a ' + made + ' report. Open it on the ' + made + ' page.');
  return run as R;
}

export const getRun = (id: string) => getSaved<Run>(id, 'Basic Markowitz');

export function createRunningRun(request: RunningRequest): Promise<RunningRun> {
  return api<RunningRun>('/api/runs/running', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(request)
  });
}

export const getRunningRun = (id: string) => getSaved<RunningRun>(id, 'Running Markowitz');

export function createSocpRun(request: SocpRequest): Promise<SocpRun> {
  return api<SocpRun>('/api/runs/socp', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(request)
  });
}

export const getSocpRun = (id: string) => getSaved<SocpRun>(id, 'SOCP Markowitz');

export async function getAnalysis(url: string, signal: AbortSignal): Promise<Analysis> {
  const response = await fetch(url, {signal});
  if (!response.ok) throw new Error('Unable to load performance analysis.');
  return response.json();
}

export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** Sends a CSV or Excel file to the server to be read; nothing is stored. */
export function readPriceFile(file: File): Promise<PriceTable> {
  if (file.size > MAX_FILE_BYTES) return Promise.reject(new Error('Files are limited to 5 MB.'));
  return api<PriceTable>('/api/data', {
    method: 'POST', body: file,
    headers: {'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name)}
  });
}

/** Asks the server to download and read a Google Sheet or a CSV or Excel link. */
export function readPriceLink(url: string): Promise<PriceTable> {
  return api<PriceTable>('/api/data', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({url})
  });
}
