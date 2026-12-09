import type {ReactNode} from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import styles from '../style.css?raw';

const exportStyles = '\n#export-drawdown{display:block;width:100%;margin-top:8px}'
  + '.chart-series-key{margin:0;color:var(--muted);font-size:.82rem}';

/** Renders a component to a self-contained HTML document with the app's styles inlined, for offline viewing. */
export function renderStaticHtml(title: string, content: ReactNode): string {
  const container = document.createElement('div');
  const root = createRoot(container);
  flushSync(() => root.render(content));
  const body = container.innerHTML;
  root.unmount();

  const doc = document.implementation.createHTMLDocument(title);
  doc.documentElement.lang = document.documentElement.lang || 'en';
  const charset = doc.createElement('meta');
  charset.setAttribute('charset', 'utf-8');
  const viewport = doc.createElement('meta');
  viewport.name = 'viewport';
  viewport.content = 'width=device-width,initial-scale=1';
  const style = doc.createElement('style');
  style.textContent = styles + exportStyles;
  doc.head.prepend(charset);
  doc.head.append(viewport, style);
  const main = doc.createElement('main');
  main.innerHTML = body;
  doc.body.append(main);
  return '<!doctype html>\n' + doc.documentElement.outerHTML;
}
