import en from './en.js';
import es from './es.js';

/** Add a language: create `src/i18n/xx.js` and register it here. */
export const dictionaries = { en, es };

const FALLBACK = 'en';

function interpolate(value, vars = {}) {
  return value.replace(/\{(\w+)\}/g, (_, key) => String(vars[key] ?? `{${key}}`));
}

function lookup(dict, path) {
  return path.split('.').reduce((node, key) => node?.[key], dict);
}

export function detectBrowserLocale() {
  const candidates = [...(navigator.languages ?? []), navigator.language].filter(Boolean);
  for (const candidate of candidates) {
    const code = String(candidate).slice(0, 2).toLowerCase();
    if (dictionaries[code]) return code;
  }
  return FALLBACK;
}

export function resolveLocale(setting) {
  if (setting && setting !== 'system' && dictionaries[setting]) return setting;
  return detectBrowserLocale();
}

let active = FALLBACK;
let dict = dictionaries[FALLBACK];

export function applyLocale(setting) {
  active = resolveLocale(setting);
  dict = dictionaries[active] ?? dictionaries[FALLBACK];
  document.documentElement.lang = active;
  return active;
}

export function getLocale() {
  return active;
}

export function t(path, vars) {
  const fromActive = lookup(dict, path);
  const fromFallback = lookup(dictionaries[FALLBACK], path);
  const value = fromActive ?? fromFallback;
  if (typeof value !== 'string') return path;
  return vars ? interpolate(value, vars) : value;
}

export const localeChoices = [
  { id: 'system', label: 'settings.languageAuto' },
  { id: 'en', label: 'EN' },
  { id: 'es', label: 'ES' },
];
