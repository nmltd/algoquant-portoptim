import {act, renderHook} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {initTheme, THEME_KEY, useTheme} from './theme';

/** Pretends the operating system prefers dark or light, as `prefers-color-scheme` reports it. */
function systemPrefers(dark: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('dark') ? dark : !dark, media: query,
    addEventListener: () => {}, removeEventListener: () => {}
  }));
}

describe('theme', () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.theme;
  });
  afterEach(() => vi.unstubAllGlobals());

  it('applies a stored choice to the page before it renders', () => {
    localStorage.setItem(THEME_KEY, 'dark');
    initTheme();
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('leaves the page to follow the system when nothing is stored', () => {
    localStorage.setItem(THEME_KEY, 'purple');
    initTheme();
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it('reports the system theme until the visitor picks one', () => {
    systemPrefers(true);
    const {result} = renderHook(() => useTheme());
    expect(result.current.theme).toBe('dark');
  });

  it('toggles to the opposite of what is shown and remembers it', () => {
    systemPrefers(true);
    const {result} = renderHook(() => useTheme());
    act(() => result.current.toggle());
    expect(result.current.theme).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem(THEME_KEY)).toBe('light');
  });
});
