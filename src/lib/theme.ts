import { getSetting, setSetting } from './store.ts';

export type ThemeChoice = 'system' | 'light' | 'dark';

export function getTheme(): ThemeChoice {
  return getSetting<ThemeChoice>('theme', 'system');
}

export function applyTheme(choice: ThemeChoice = getTheme()) {
  const dark = choice === 'dark' || (choice === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

export function setTheme(choice: ThemeChoice) {
  setSetting('theme', choice);
  applyTheme(choice);
}

window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme());
