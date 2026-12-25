// sitemap.xml, generated at build time from the public routes.
// Translated pages get one <url> per language, each listing every language
// version as <xhtml:link rel="alternate" hreflang> (matches the <head> tags).
// English-only pages (legal) are listed once; placeholder keyword pages
// (ready: false) are left out until they have real copy.
import { SITE, keywordPages } from '../data/site';
import { LANGS, LOCALIZED_PATHS, defaultLang, htmlLang } from '../i18n/ui';
import { localizePath } from '../i18n/utils';

const abs = (p: string) => (p === '/' ? `${SITE}/` : SITE + p);

export function GET() {
  const lastmod = new Date().toISOString().slice(0, 10);
  const rows: string[] = [];

  for (const path of LOCALIZED_PATHS) {
    const links = [
      ...LANGS.map((l) => `    <xhtml:link rel="alternate" hreflang="${htmlLang[l]}" href="${abs(localizePath(path, l))}"/>`),
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${abs(localizePath(path, defaultLang))}"/>`,
    ].join('\n');
    for (const l of LANGS) {
      rows.push(`  <url>\n    <loc>${abs(localizePath(path, l))}</loc>\n    <lastmod>${lastmod}</lastmod>\n${links}\n  </url>`);
    }
  }

  const englishOnly = ['/privacy', '/terms', ...keywordPages.filter((p) => p.ready).map((p) => `/${p.slug}`)];
  for (const path of englishOnly) rows.push(`  <url>\n    <loc>${abs(path)}</loc>\n    <lastmod>${lastmod}</lastmod>\n  </url>`);

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${rows.join('\n')}\n</urlset>\n`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml' } });
}
