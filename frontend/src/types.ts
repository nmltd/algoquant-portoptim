// JSON shapes returned by the Java server (see Portfolio.java and PerformanceAnalysis.java).

/** Prices sent with a run on the user's own data. Saved reports keep only the name. */
export interface CustomData {
  name: string;
  dates?: string[] | null;
  series?: Record<string, (number | null)[]> | null;
}

/** The price inputs every optimizer takes (Portfolio.Inputs). */
export interface PriceInputs {
  source: string;
  symbols: string[];
  start: string;
  end: string;
  data?: CustomData | null;
}

export interface RunRequest extends PriceInputs {
  risk: number;
  trainingShare: number;
}

export interface RunningRequest extends PriceInputs {
  risk: number;
  /** How much history each refit uses, counted back from its rebalance date. */
  trainingMonths: number;
  /** The time from one refit to the next. */
  rebalanceMonths: number;
}

/** A user's price file as the server read it (PriceTable.java). */
export interface PriceTable {
  name: string;
  dates: string[];
  columns: {name: string; values: (number | null)[]}[];
  warnings: string[];
}

export interface RunStats {
  totalReturn: number;
  annualReturn: number;
  volatility: number;
  sharpe: number | null;
  maxDrawdown: number;
}

export interface CurvePoint {
  date: string;
  optimized: number;
  equalWeight: number;
  drawdown: number;
  equalDrawdown: number;
}

/** A saved Basic Markowitz run (Portfolio.Report). */
export interface Run {
  id: string;
  created: string;
  request: RunRequest;
  engine: string;
  methodLabel: string;
  periodsPerYear: number;
  trainingReturns: number;
  testReturns: number;
  firstDate: string;
  trainingEnd: string;
  lastDate: string;
  weights: number[];
  optimized: RunStats;
  equalWeight: RunStats;
  curve: CurvePoint[];
  notes: string[];
  /** The detailed analysis, which the server sends with the run so the page need not ask for it separately. */
  performance?: Analysis | null;
}

/** The weights fitted at one rebalance, on the returns between windowStart and date (RunningMarkowitz.Rebalance). */
export interface Rebalance {
  date: string;
  windowStart: string;
  trainingReturns: number;
  weights: number[];
}

/** A saved Running Markowitz run (RunningMarkowitz.Report). */
export interface RunningRun {
  id: string;
  created: string;
  request: RunningRequest;
  engine: string;
  methodLabel: string;
  periodsPerYear: number;
  testReturns: number;
  firstDate: string;
  /** The first rebalance date, where the test period starts. */
  testStart: string;
  lastDate: string;
  rebalances: Rebalance[];
  optimized: RunStats;
  equalWeight: RunStats;
  curve: CurvePoint[];
  notes: string[];
  performance?: Analysis | null;
}

/** One AlgoQuant performance measure (AllPerformanceMeasures.Metric). */
export interface Measure {
  group: string;
  label: string;
  sourceClass: string;
  unit: string;
  status: string;
  value?: number | null;
  display?: string | null;
  detail?: string | null;
}

export interface Headline {
  totalReturn: number;
  /** Total return compounded to one year of trading periods; the same figure as RunStats.annualReturn. */
  cagr: number | null;
  maxDrawdown: number;
  annualizedVolatility: number;
  sharpe: number | null;
  finalNav: number;
  pnl: number;
}

export interface Account {
  name: string;
  valueUnit: string;
  stats: Headline;
  measures: Measure[];
}

/** Detailed analysis of a saved run (PerformanceAnalysis.Result). */
export interface Analysis {
  periodsPerYear: number;
  benchmarkName: string;
  accounts: Account[];
}

export interface ReportPoint {
  date: string;
  nav: number[];
  drawdown: number[];
}

/** What any optimizer page hands to the shared performance report. */
export interface ReportView {
  id: string;
  created: string;
  url: string;
  route: string;
  snapshot: unknown;
  analysisUrl: string;
  /** The analysis, when it arrived with the run. Without it the report loads it from `analysisUrl`. */
  analysis?: Analysis | null;
  title: string;
  description: string;
  /** Labelled facts about the run, shown as a row of cells under the title. */
  facts?: {label: string; value: string; note?: string}[];
  names: string[];
  stats: Record<string, number | null>[];
  points: ReportPoint[];
}
