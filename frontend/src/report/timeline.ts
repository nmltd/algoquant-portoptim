import type {ReportPoint} from '../types';

export type HistoryAction = 'in' | 'out' | 'left' | 'right' | 'reset';
export type TimelineField = 'nav' | 'drawdown';

export interface TimelineWindow {
  start: number;
  size: number;
}

/** Zooms around the centre of the visible window or pans by a third of it, staying inside the series. */
export function moveWindow({start, size}: TimelineWindow, action: HistoryAction, total: number): TimelineWindow {
  const previous = size;
  if (action === 'in') size = Math.max(Math.min(10, total), Math.round(size / 1.5));
  if (action === 'out') size = Math.min(total, Math.round(size * 1.5));
  if (action === 'left') start -= Math.max(1, Math.floor(size / 3));
  if (action === 'right') start += Math.max(1, Math.floor(size / 3));
  if (action === 'reset') size = total;
  start = Math.max(0, Math.min(total - size, start + Math.round((previous - size) / 2)));
  return {start, size};
}

// Chart coordinates. The wide viewBox keeps axis text a readable size when the chart fills a wide panel.
export const VIEW_WIDTH = 1000;
export const VIEW_HEIGHT = 330;
export const PLOT_LEFT = 67;
export const PLOT_WIDTH = 908;
export const PLOT_TOP = 16;
export const PLOT_BOTTOM = 284;

/** The index within the visible points nearest to an x coordinate in chart units. */
export function pointAt(x: number, size: number): number {
  return Math.max(0, Math.min(size - 1, Math.round((x - PLOT_LEFT) / PLOT_WIDTH * (size - 1))));
}

export function timelineScale(points: ReportPoint[], field: TimelineField) {
  const values = points.flatMap(point => point[field]);
  const low = Math.min(...values), high = Math.max(...values);
  const pad = Math.max((high - low) * .08, .001);
  const min = low - pad, max = high + pad;
  return {
    min, max,
    y: (value: number) => PLOT_BOTTOM - (PLOT_BOTTOM - PLOT_TOP) * (value - min) / (max - min),
    x: (index: number) => PLOT_LEFT + PLOT_WIDTH * index / (points.length - 1)
  };
}
