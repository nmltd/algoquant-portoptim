import type {Analysis, PriceTable, Run, RunRequest} from '../types';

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

export function getRun(id: string): Promise<Run> {
  return api<Run>(runPath(id));
}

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
