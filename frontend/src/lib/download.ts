export function saveFile(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], {type}));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Quotes every cell, so commas, quotes and line breaks in values survive. */
export function csv(rows: unknown[][]): string {
  const cell = (value: unknown) => '"' + String(value ?? '').replaceAll('"', '""') + '"';
  return rows.map(row => row.map(cell).join(',')).join('\r\n');
}
