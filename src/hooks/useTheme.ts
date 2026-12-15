import { useCallback, useEffect, useState } from 'react';

/**
 * Light/dark theme state shared by the app and Glisse surfaces.
 *
 * Backed by the `dark` class on <html>. The initial value is whatever
 * index.html applies before first paint; explicit choices use "music-theme",
 * and until then the OS preference keeps being followed. Glisse reads the
 * matching `data-theme` value on <html>.
 */
export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'music-theme';
const LEGACY_STORAGE_KEY = 'memoria-theme';
const THEME_COLOR: Record<Theme, string> = { light: '#c8c8cd', dark: '#0a0a0c' };

function readTheme(): Theme {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

function readStoredTheme(): Theme | null {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'light' || saved === 'dark') return saved;
  const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
  return legacy === 'light' || legacy === 'dark' ? legacy : null;
}

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.toggle('dark', theme === 'dark');
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
}

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>(readTheme);

  useEffect(() => {
    let saved: Theme | null = null;
    try {
      saved = readStoredTheme();
    } catch {
      // storage blocked: just follow the OS
    }
    if (saved) return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = (e: MediaQueryListEvent) => {
      try {
        if (readStoredTheme()) return;
      } catch {
        // storage blocked: keep following the OS
      }
      const next: Theme = e.matches ? 'light' : 'dark';
      applyTheme(next);
      setThemeState(next);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const setTheme = useCallback((next: Theme) => {
    applyTheme(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // storage blocked: the choice lasts for this session only
    }
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => setTheme(readTheme() === 'dark' ? 'light' : 'dark'), [setTheme]);

  return { theme, setTheme, toggleTheme };
}
