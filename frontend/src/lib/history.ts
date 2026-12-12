import {getRun, runIdPattern} from './api';

// The browser remembers recent run IDs only. Reports themselves stay on the server. Each optimizer page keeps
// its own list under its own key, because a page can only open its own kind of run.
const STORAGE_KEY = 'portoptim-history';
const LIMIT = 8;

/** What the list reads from a saved run, whichever optimizer made it. */
export interface SavedRun {
  id: string;
  created: string;
  request: {symbols: string[]};
}

export interface HistoryEntry {
  id: string;
  label: string;
  created?: string;
}

export function loadHistory(key = STORAGE_KEY): HistoryEntry[] {
  try { return JSON.parse(localStorage.getItem(key) || '[]'); }
  catch { return []; }
}

export function saveHistory(items: HistoryEntry[], key = STORAGE_KEY) {
  try { localStorage.setItem(key, JSON.stringify(items)); } catch { /* The run ID is still displayed. */ }
}

export function historyEntry(run: SavedRun): HistoryEntry {
  return {id: run.id, label: run.request.symbols.join(', '), created: run.created};
}

export function remember(run: SavedRun, key = STORAGE_KEY): HistoryEntry[] {
  const items = [historyEntry(run), ...loadHistory(key).filter(entry => entry.id !== run.id)].slice(0, LIMIT);
  saveHistory(items, key);
  return items;
}

/** Older entries were saved without a creation time. Fetches it once and returns the updated list. */
export async function restoreTimestamps(key = STORAGE_KEY,
    get: (id: string) => Promise<SavedRun> = getRun): Promise<HistoryEntry[] | null> {
  const legacy = loadHistory(key).filter(entry => !entry.created && runIdPattern.test(entry.id));
  if (!legacy.length) return null;
  const reports = await Promise.allSettled(legacy.map(entry => get(entry.id)));
  const updates = new Map<string, HistoryEntry>();
  for (const result of reports) {
    if (result.status === 'fulfilled' && result.value.created)
      updates.set(result.value.id, historyEntry(result.value));
  }
  if (!updates.size) return null;
  const items = loadHistory(key).map(entry => entry.created ? entry : (updates.get(entry.id) ?? entry));
  saveHistory(items, key);
  return items;
}
