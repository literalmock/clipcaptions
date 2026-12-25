// Site-wide facts for SEO and links. Free plan limits mirror server/src/config/plans.js.

// Where this site is served. Change it here, in astro.config.mjs and in
// public/robots.txt when the landing page moves to the root domain.
export const SITE = 'https://landing.clipcaptions.video';
export const APP_URL = import.meta.env.PUBLIC_APP_URL || 'https://app.clipcaptions.video';
// Set PUBLIC_APP_LIVE=true at build time once the app is deployed. Until then
// sign-up buttons open an early access email and login links are hidden.
export const APP_LIVE = import.meta.env.PUBLIC_APP_LIVE === 'true';
// The Express API (server/). Required for the contact form; set PUBLIC_API_URL at build time.
export const API_URL = import.meta.env.PUBLIC_API_URL || '';
export const BRAND = 'ClipCaptions';
export const OG_IMAGE = `${SITE}/brand/png/og-image.png`;
// Shared by every language, so it names no language.
export const OG_IMAGE_ALT = 'ClipCaptions logo with word by word captions on a dark background';

// [INSTAGRAM_URL] [TWITTER_URL]: add real profile URLs here; they feed Organization.sameAs.
export const SOCIAL: string[] = [];

// Business details for the legal pages. ClipCaptions is not a registered company
// yet: it is run by its founder from India. When it is registered, set legalName
// and address and the privacy policy and terms pick them up.
export const COMPANY = {
  brand: 'ClipCaptions',
  operator: 'ClipCaptions, an early-stage product run by its founder in India',
  legalName: '',
  address: '',
  jurisdiction: 'India',
  email: 'hello@clipcaptions.video',
  effective: '12 December 2026',
};

export const LOGIN_URL = `${APP_URL}/login`;
export const SIGNUP_URL = APP_LIVE ? `${APP_URL}/signup` : `mailto:${COMPANY.email}?subject=ClipCaptions%20early%20access`;

export const abs = (path: string) => (path === '/' ? `${SITE}/` : `${SITE}${path}`);

// Limits mirror server/src/config/plans.js. comingSoon plans show their price but cannot be bought yet.
export const plans = [
  {
    name: 'Free',
    price: '₹0',
    priceValue: '0',
    was: null,
    discount: null,
    note: 'free forever',
    popular: true,
    comingSoon: false,
    cta: 'Start free',
    features: [
      '10 minutes of captions every month',
      'Videos up to 2 minutes',
      'Every caption template',
      'Projects kept for 7 days',
    ],
  },
  {
    name: 'Editor',
    price: '₹50',
    priceValue: '50',
    was: '₹499',
    discount: '90% off',
    note: 'per month',
    popular: false,
    comingSoon: true,
    cta: 'Get Editor',
    features: [
      '2 hours of transcription',
      '20 GB cloud storage',
      'Videos up to 5 minutes',
      'Every caption template',
    ],
  },
  {
    name: 'Creator',
    price: '₹100',
    priceValue: '100',
    was: '₹999',
    discount: '90% off',
    note: 'per month',
    popular: false,
    comingSoon: true,
    cta: 'Get Creator',
    features: [
      '5 hours of transcription',
      '50 GB cloud storage',
      'Videos up to 10 minutes',
      'Every caption template',
    ],
  },
];

// Keyword pages. `ready: false` pages are placeholders: noindex and left out of the sitemap
// until they have real copy. Titles and H1s follow the SEO guide's phase 1 table.
export const keywordPages = [
  {
    slug: 'hinglish-captions',
    ready: false,
    title: 'Hinglish Caption Generator for Reels | ClipCaptions',
    description: 'Turn Hinglish videos into accurate word by word captions in seconds. Built for Reels and Shorts, styled and ready to post. Try ClipCaptions free.',
    h1: 'Hinglish captions, word by word, in seconds',
    crumb: 'Hinglish captions',
  },
  {
    slug: 'word-by-word-captions',
    ready: false,
    title: 'Word by Word Animated Captions Generator | ClipCaptions',
    description: 'Make animated word by word captions that highlight each word as it is spoken. Built for Reels, Shorts and TikTok, right in your browser. Try it free.',
    h1: 'Word-by-word captions that keep viewers watching',
    crumb: 'Word by word captions',
  },
  {
    slug: 'instagram-reels-captions',
    ready: false,
    title: 'Auto Captions for Instagram Reels | ClipCaptions',
    description: 'Add auto captions to Instagram Reels in Hinglish or English. Animated word by word styles, burned into an MP4 that is ready to post. Try ClipCaptions free.',
    h1: 'Auto captions for Instagram Reels',
    crumb: 'Instagram Reels captions',
  },
  {
    slug: 'youtube-shorts-captions',
    ready: false,
    title: 'YouTube Shorts Captions Generator | ClipCaptions',
    description: 'Auto captions for YouTube Shorts in Hinglish or English. Export a captioned MP4 or an SRT file in seconds, straight from your browser. Try ClipCaptions free.',
    h1: 'Auto captions for YouTube Shorts',
    crumb: 'YouTube Shorts captions',
  },
];
