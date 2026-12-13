import {useCallback, useEffect, useState} from 'react';

export type Theme = 'light' | 'dark';
export const THEME_KEY = 'portoptim-theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

/**
 * How the theme works: the stylesheet gives every colour as `light-dark(…)`, so with no choice stored the page
 * follows the system from the first paint, with no script. A choice sets `data-theme` on <html>, which the
 * stylesheet turns into `color-scheme: light` or `dark`. The strict CSP blocks inline scripts, so a stored choice
 * is applied by `initTheme` when the app starts.
 */
function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

const systemTheme = (): Theme => window.matchMedia?.(DARK_QUERY).matches ? 'dark' : 'light';

function apply(theme: Theme) {
  const root = document.documentElement;
  // Hold every transition for two frames, so cards and buttons switch colour at once instead of fading one by one.
  root.classList.add('theme-switching');
  root.dataset.theme = theme;
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
}

/** Applies a stored choice to the page. Called once, before the app renders. */
export function initTheme() {
  const theme = storedTheme();
  if (theme) document.documentElement.dataset.theme = theme;
}

/** The theme on screen, and a toggle that switches to the other one and remembers it. */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => storedTheme() ?? systemTheme());

  // Until the visitor picks a theme, follow the system as it changes, for example at sunset.
  useEffect(() => {
    const query = window.matchMedia?.(DARK_QUERY);
    if (!query) return;
    const follow = () => { if (!storedTheme()) setTheme(query.matches ? 'dark' : 'light'); };
    query.addEventListener('change', follow);
    return () => query.removeEventListener('change', follow);
  }, []);

  const toggle = useCallback(() => setTheme(current => {
    const next: Theme = current === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(THEME_KEY, next); } catch { /* private browsing: the choice lasts for this page */ }
    apply(next);
    return next;
  }), []);

  return {theme, toggle};
}
