// Finished exports shown on the homepage ("Real exports" wall and the hero reel).
//
// To add a reel:
//   1. npm run showcase -- path/to/export.mp4 [more.mp4 ...]
//      (writes public/showcase/<name>.mp4 at 720px wide plus a <name>.webp poster,
//       and prints the entry to paste below)
//   2. Paste the entry into `reels`, then fill in title, style and language.
//
// language decides where a reel appears: 'English' reels show on every language
// of the site; 'Hinglish' reels show on the English site only (other languages
// market English captions).
// The first reel that matches the page's language also plays in the hero frame.
// With no reels listed, the hero keeps its animated caption demo and the
// "Real exports" section is not rendered.
//
// Every reel below was captioned by the ClipCaptions pipeline (AI caption
// splitting + the caption engine's renderer) on Creative Commons footage, with
// no edits after export. Footage is credited in footageCredits and shown in
// the section; keep the credits whenever a reel from these sources is listed.

export type Reel = {
  src: string;       // /showcase/<name>.mp4
  poster: string;    // /showcase/<name>.webp
  title: string;     // shown under the reel: the line being spoken, short
  style: string;     // the template's name as the editor shows it
  language: 'Hinglish' | 'English';
  credit?: keyof typeof footageCredits;
};

export const footageCredits = {
  asap: {
    title: 'Accelerating Science Award Program finalist interviews',
    author: 'Accelerating Science Award Program',
    license: 'CC BY 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
    url: 'https://commons.wikimedia.org/wiki/File:Accelerating_Science_Award_Program_finalist_interviews_-_Open_Access_Media_Importer.ogv',
  },
  microscope: {
    title: 'Smartphone Becomes Microscope',
    author: 'Accelerating Science Award Program',
    license: 'CC BY 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
    url: 'https://commons.wikimedia.org/wiki/File:Smartphone_Becomes_Microscope.webm',
  },
} as const;

export const reels: Reel[] = [
  { src: '/showcase/license.mp4', poster: '/showcase/license.webp', title: 'Open license', style: 'Hormozi', language: 'English', credit: 'asap' },
  { src: '/showcase/cellscope.mp4', poster: '/showcase/cellscope.webp', title: 'A phone as a microscope', style: 'Slab', language: 'English', credit: 'microscope' },
  { src: '/showcase/engage.mp4', poster: '/showcase/engage.webp', title: 'It got published', style: 'Viral', language: 'English', credit: 'microscope' },
  { src: '/showcase/journals.mp4', poster: '/showcase/journals.webp', title: 'Publishing multimedia', style: 'Typecast', language: 'English', credit: 'asap' },
  { src: '/showcase/pets.mp4', poster: '/showcase/pets.webp', title: 'Students and their pets', style: 'Boxed', language: 'English', credit: 'microscope' },
  { src: '/showcase/goal.mp4', poster: '/showcase/goal.webp', title: 'Science at home on the web', style: 'Headline', language: 'English', credit: 'asap' },
  { src: '/showcase/diversity.mp4', poster: '/showcase/diversity.webp', title: 'Way beyond the classroom', style: 'Spotlight', language: 'English', credit: 'microscope' },
  { src: '/showcase/printed.mp4', poster: '/showcase/printed.webp', title: 'Printed in the lab', style: 'Neon', language: 'English', credit: 'microscope' },
];

// LOCAL PREVIEW ONLY. Third-party reference clips (captionrich template
// previews, VEED marketing videos) used to judge the layout on `npm run dev`.
// They are not ClipCaptions output and must never ship: the files live in the
// gitignored .preview/ folder, are served by the dev server only, and this list
// is empty in production builds.
const previewReels: Reel[] = [
  { src: '/_preview/beast.mp4', poster: '/_preview/beast.jpg', title: 'Beast', style: 'Beast', language: 'English' },
  { src: '/_preview/shamani.mp4', poster: '/_preview/shamani.jpg', title: 'Shamani', style: 'Glow', language: 'English' },
  { src: '/_preview/phantom.mp4', poster: '/_preview/phantom.jpg', title: 'Phantom', style: 'Phantom', language: 'English' },
  { src: '/_preview/product-demo.mp4', poster: '/_preview/product-demo.jpg', title: 'Product demo', style: 'Typecast', language: 'English' },
  { src: '/_preview/flow.mp4', poster: '/_preview/flow.jpg', title: 'Flow', style: 'Flow', language: 'English' },
  { src: '/_preview/testimonial.mp4', poster: '/_preview/testimonial.jpg', title: 'Testimonial', style: 'Minimal', language: 'English' },
  { src: '/_preview/mask-slide.mp4', poster: '/_preview/mask-slide.jpg', title: 'Mask slide', style: 'Mask Slide', language: 'English' },
  { src: '/_preview/thought-leadership.mp4', poster: '/_preview/thought-leadership.jpg', title: 'Thought leadership', style: 'Editorial', language: 'English' },
];
const usePreview = import.meta.env.DEV;

export const reelsFor = (lang: string) => {
  const list = usePreview ? previewReels : reels;
  return lang === 'en' ? list : list.filter((r) => r.language === 'English');
};
