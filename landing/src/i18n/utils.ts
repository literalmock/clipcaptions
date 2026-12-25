import { languages, defaultLang, showDefaultLang, LOCALIZED_PATHS, type Lang } from './ui';
import en, { type Dict } from './en';
import es from './es';
import ja from './ja';
import fr from './fr';
import de from './de';
import pt from './pt';
import ko from './ko';
import it from './it';

const dicts: Record<Lang, Partial<Dict>> = { en, es, ja, fr, de, pt, ko, it };

// At build time a page can report its path as the output file (/es.html, /es/faq.html)
// rather than its URL (/es, /es/faq); normalise before reading the language.
const cleanPath = (pathname: string) => pathname.replace(/\.html$/, '').replace(/\/index$/, '').replace(/\/$/, '') || '/';

/** First path segment if it is a language code, else the default language. */
export function getLangFromUrl(url: URL): Lang {
  const [, first] = cleanPath(url.pathname).split('/');
  return first in languages ? (first as Lang) : defaultLang;
}

/** The English path of the current page: /es/pricing → /pricing, /es → /. */
export function getRouteFromUrl(url: URL): string {
  const lang = getLangFromUrl(url);
  const path = cleanPath(url.pathname);
  if (lang === defaultLang) return path;
  return path.slice(lang.length + 1) || '/';
}

/** Path of an English route in a given language. */
export function localizePath(path: string, lang: Lang): string {
  if (!showDefaultLang && lang === defaultLang) return path;
  return path === '/' ? `/${lang}` : `/${lang}${path}`;
}

/** Path helper bound to a language; leaves English-only routes un-prefixed. */
export function useTranslatedPath(lang: Lang) {
  return (path: string) => {
    const [base, hash] = path.split('#');
    const route = base || '/';
    const localized = isLocalized(route) ? localizePath(route, lang) : route;
    return hash !== undefined ? `${localized}#${hash}` : localized;
  };
}

export const isLocalized = (path: string) => (LOCALIZED_PATHS as readonly string[]).includes(path);

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const merge = <T>(base: T, over: unknown): T => {
  if (!isObject(base) || !isObject(over)) return (over ?? base) as T;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = merge((base as Record<string, unknown>)[k], v);
  return out as T;
};

/** The dictionary for a language; anything it is missing falls back to English. */
export function useTranslations(lang: Lang): Dict {
  return lang === defaultLang ? en : merge(en, dicts[lang]);
}

/** Replace {name} placeholders in a string. */
export const fill = (s: string, vars: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
