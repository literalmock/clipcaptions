// JSON-LD builders. No ratings or reviews: none exist yet.
import { SITE, BRAND, SOCIAL, plans, abs } from './site';

export const organization = () => ({
  '@context': 'https://schema.org',
  '@type': 'Organization',
  '@id': `${SITE}/#organization`,
  name: BRAND,
  url: `${SITE}/`,
  logo: `${SITE}/brand/png/icon-512.png`,
  email: 'hello@clipcaptions.video',
  ...(SOCIAL.length ? { sameAs: SOCIAL } : {}),
});

export const website = (inLanguage = 'en-IN') => ({
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  '@id': `${SITE}/#website`,
  name: BRAND,
  url: `${SITE}/`,
  inLanguage,
  publisher: { '@id': `${SITE}/#organization` },
});

export const softwareApplication = (
  description = 'A browser based Hinglish caption generator that turns short videos into animated word by word captions for Instagram Reels, YouTube Shorts and TikTok.',
) => ({
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: BRAND,
  url: `${SITE}/`,
  applicationCategory: 'MultimediaApplication',
  operatingSystem: 'Web',
  description,
  inLanguage: ['en-IN', 'hi-Latn'],
  publisher: { '@id': `${SITE}/#organization` },
  // Only plans people can get today; coming-soon plans join once they can be bought.
  offers: plans.filter((p) => !p.comingSoon).map((p) => ({
    '@type': 'Offer',
    name: `${p.name} plan`,
    price: p.priceValue,
    priceCurrency: 'INR',
    url: `${SITE}/pricing`,
    ...(p.priceValue !== '0'
      ? { priceSpecification: { '@type': 'UnitPriceSpecification', price: p.priceValue, priceCurrency: 'INR', unitText: 'MONTH' } }
      : {}),
  })),
});

export const faqPage = (items: { q: string; a: string }[]) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: items.map((f) => ({
    '@type': 'Question',
    name: f.q,
    acceptedAnswer: { '@type': 'Answer', text: f.a },
  })),
});

export const breadcrumbs = (trail: { name: string; path: string }[], homeName = 'Home', homePath = '/') => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [{ name: homeName, path: homePath }, ...trail].map((c, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name: c.name,
    item: abs(c.path),
  })),
});
