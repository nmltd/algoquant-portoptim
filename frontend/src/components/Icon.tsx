// Line icons drawn as inline SVG: no icon font or image requests, so they work under the strict CSP.
const paths = {
  allocation: 'M12 3a9 9 0 1 0 9 9h-9z M15 3.5A9 9 0 0 1 20.5 9H15z',
  performance: 'M3 17l6-6 4 4 8-8 M15 7h6v6',
  risk: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z M9 12l2 2 4-4',
  table: 'M3 5h18v14H3z M3 10h18 M3 15h18 M9 5v14',
  upload: 'M12 16V4 M7 9l5-5 5 5 M4 20h16',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3z M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6 M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  calendar: 'M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4',
  trendUp: 'M3 17l6-6 4 4 8-8 M15 7h6v6',
  trendDown: 'M3 7l6 6 4-4 8 8 M15 17h6v-6',
  activity: 'M3 12h4l3-8 4 16 3-8h4',
  gauge: 'M4 18a8 8 0 1 1 16 0 M12 18l4-6',
  drawdown: 'M7 7l10 10 M17 9v8H9',
  download: 'M12 4v12 M7 11l5 5 5-5 M4 20h16',
  copy: 'M9 9h11v11H9z M5 15V4h11',
  plus: 'M12 5v14 M5 12h14',
  file: 'M6 3h8l4 4v14H6z M14 3v4h4',
  printer: 'M6 9V3h12v6 M6 18H4v-7h16v7h-2 M8 14h8v7H8z',
  layers: 'M12 3l9 5-9 5-9-5z M3 13l9 5 9-5',
  sliders: 'M4 6h10 M18 6h2 M4 12h4 M12 12h8 M4 18h12 M20 18h0 M14 4v4 M8 10v4 M16 16v4',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M20 20l-4-4',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 11v5 M12 8h0',
  check: 'M5 12l4 4 10-10',
  x: 'M6 6l12 12 M18 6L6 18',
  book: 'M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z M5 17a3 3 0 0 1 3-3h10',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7v5l3 2',
  chevron: 'M9 6l6 6-6 6',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 2v2 M12 20v2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M2 12h2 M20 12h2 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  arrowRight: 'M5 12h14 M13 6l6 6-6 6'
} as const;

// One drawing per optimizer, of the idea behind it, in two tones: the picture in the tile's text colour and the part
// that is the answer in the logo's yellow (see .glyph in style.css). They are drawn on a 32-unit grid.
const glyphs = {
  // Basic Markowitz: risk across, return up, the efficient frontier, and the portfolio chosen on it. The lower half of
  // the curve, which no investor would pick, is dashed.
  frontier: <>
    <path className="dim" d="M5 4v23h23"/>
    <path className="dim" strokeDasharray="2.4 3.2" d="M10 17c0 3.6 5 6.5 15 7.6"/>
    <path d="M27 6.5C16 7.5 10 12 10 17"/>
    <circle className="answer" cx="14.4" cy="10.3" r="2.8"/>
  </>,
  // Running Markowitz: a price history with the training window that slides along it.
  rolling: <>
    <rect className="window" x="11" y="4" width="11" height="18" rx="2.5"/>
    <path d="M4 20l5-5 4 3 5-8 4 3 6-7"/>
    <path className="accent" d="M11 27h11m-3-2.6 3 2.6-3 2.6"/>
  </>,
  // SOCP Markowitz: the second-order cone its constraints are written in, with one level set drawn across it.
  cone: <>
    <path className="dim" d="M10.4 18.6a5.6 2 0 0 0 11.2 0"/>
    <path d="M5 9.5l11 18.5 11-18.5"/>
    <ellipse className="window" cx="16" cy="9.5" rx="11" ry="4"/>
  </>
} as const;

export type IconName = keyof typeof paths | keyof typeof glyphs;

const svgProps = {
  'aria-hidden': true, focusable: false, fill: 'none', stroke: 'currentColor', strokeWidth: 2,
  strokeLinecap: 'round', strokeLinejoin: 'round'
} as const;

export function Icon({name, className}: {name: IconName; className?: string}) {
  const extra = className ? ' ' + className : '';
  if (name in glyphs) {
    return <svg className={'icon glyph' + extra} viewBox="0 0 32 32" {...svgProps}>{glyphs[name as keyof typeof glyphs]}</svg>;
  }
  return <svg className={'icon' + extra} viewBox="0 0 24 24" {...svgProps}><path d={paths[name as keyof typeof paths]}/></svg>;
}
