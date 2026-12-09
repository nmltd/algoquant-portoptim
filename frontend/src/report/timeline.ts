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

/**
 * Chart coordinates. Text is sized in these units, so the viewBox width sets how large it looks: the wide box
 * suits a wide panel, and the narrow one keeps axis text readable when the chart is phone-width.
 */
export interface ChartGeometry {
  viewWidth: number;
  viewHeight: number;
  plotLeft: number;
  plotWidth: number;
  plotTop: number;
  plotBottom: number;
  /** The most date labels under the plot. */
  dateTicks: number;
}

export const WIDE: ChartGeometry = {viewWidth: 1000, viewHeight: 330, plotLeft: 67, plotWidth: 908, plotTop: 16, plotBottom: 284, dateTicks: 6};
export const NARROW: ChartGeometry = {viewWidth: 440, viewHeight: 300, plotLeft: 58, plotWidth: 366, plotTop: 16, plotBottom: 254, dateTicks: 4};

/** The index within the visible points nearest to an x coordinate in chart units. */
export function pointAt(x: number, size: number, g: ChartGeometry = WIDE): number {
  return Math.max(0, Math.min(size - 1, Math.round((x - g.plotLeft) / g.plotWidth * (size - 1))));
}

export function timelineScale(points: ReportPoint[], field: TimelineField, g: ChartGeometry = WIDE) {
  const values = points.flatMap(point => point[field]);
  const low = Math.min(...values), high = Math.max(...values);
  const pad = Math.max((high - low) * .08, .001);
  const min = low - pad, max = high + pad;
  return {
    min, max,
    y: (value: number) => g.plotBottom - (g.plotBottom - g.plotTop) * (value - min) / (max - min),
    // A single point sits at the left edge instead of dividing by zero.
    x: (index: number) => g.plotLeft + (points.length > 1 ? g.plotWidth * index / (points.length - 1) : 0)
  };
}
