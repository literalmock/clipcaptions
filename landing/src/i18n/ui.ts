// Languages of the marketing site. English is the default and has no URL prefix
// (clipcaptions.video/pricing); every other language lives under its code
// (clipcaptions.video/es/pricing). Pattern from https://docs.astro.build/en/recipes/i18n/

export const languages = {
  en: 'English',
  es: 'Español',
  ja: '日本語',
  fr: 'Français',
  de: 'Deutsch',
  pt: 'Português',
  ko: '한국어',
  it: 'Italiano',
} as const;

export type Lang = keyof typeof languages;
export const defaultLang: Lang = 'en';
export const showDefaultLang = false;
export const LANGS = Object.keys(languages) as Lang[];
export const OTHER_LANGS = LANGS.filter((l) => l !== defaultLang);

// Used in hreflang and <html lang>.
export const htmlLang: Record<Lang, string> = {
  en: 'en-IN', es: 'es', ja: 'ja', fr: 'fr', de: 'de', pt: 'pt', ko: 'ko', it: 'it',
};
export const ogLocale: Record<Lang, string> = {
  en: 'en_IN', es: 'es_ES', ja: 'ja_JP', fr: 'fr_FR', de: 'de_DE', pt: 'pt_BR', ko: 'ko_KR', it: 'it_IT',
};

// Pages that exist in every language. Everything else (legal pages, keyword
// pages, errors) is English only and gets no hreflang alternates.
export const LOCALIZED_PATHS = ['/', '/pricing', '/faq', '/about', '/contact'] as const;
