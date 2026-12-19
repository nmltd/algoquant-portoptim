export function saveFile(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], {type}));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Text that a spreadsheet would run as a formula when the file is opened: it starts with =, +, -, @, a tab or a
 * carriage return. Sector names, symbols and column names come from the person who made the run, and a report can
 * be opened by anyone with its link. Text that is only a number, such as "-0.5", is left alone.
 */
const FORMULA = /^[=+\-@\t\r]/;

/**
 * Quotes every cell, so commas, quotes and line breaks in values survive, and puts an apostrophe before text a
 * spreadsheet would read as a formula, so it is shown as text.
 */
export function csv(rows: unknown[][]): string {
  const safe = (value: unknown) => typeof value === 'string' && FORMULA.test(value) && !Number.isFinite(Number(value))
    ? "'" + value : String(value ?? '');
  const cell = (value: unknown) => '"' + safe(value).replaceAll('"', '""') + '"';
  return rows.map(row => row.map(cell).join(',')).join('\r\n');
}
