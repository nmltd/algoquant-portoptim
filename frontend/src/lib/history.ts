import type {Run} from '../types';
import {getRun, runIdPattern} from './api';

// The browser remembers recent run IDs only. Reports themselves stay on the server.
const STORAGE_KEY = 'portoptim-history';
const LIMIT = 8;

export interface HistoryEntry {
  id: string;
  label: string;
  created?: string;
}

export function loadHistory(): HistoryEntry[] {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); }
  catch { return []; }
}

export function saveHistory(items: HistoryEntry[]) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(items)); } catch { /* The run ID is still displayed. */ }
}

export function historyEntry(run: Run): HistoryEntry {
  return {id: run.id, label: run.request.symbols.join(', '), created: run.created};
}

export function remember(run: Run): HistoryEntry[] {
  const items = [historyEntry(run), ...loadHistory().filter(entry => entry.id !== run.id)].slice(0, LIMIT);
  saveHistory(items);
  return items;
}

/** Older entries were saved without a creation time. Fetches it once and returns the updated list. */
export async function restoreTimestamps(): Promise<HistoryEntry[] | null> {
  const legacy = loadHistory().filter(entry => !entry.created && runIdPattern.test(entry.id));
  if (!legacy.length) return null;
  const reports = await Promise.allSettled(legacy.map(entry => getRun(entry.id)));
  const updates = new Map<string, HistoryEntry>();
  for (const result of reports) {
    if (result.status === 'fulfilled' && result.value.created)
      updates.set(result.value.id, historyEntry(result.value));
  }
  if (!updates.size) return null;
  const items = loadHistory().map(entry => entry.created ? entry : (updates.get(entry.id) ?? entry));
  saveHistory(items);
  return items;
}
