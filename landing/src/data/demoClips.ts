// Background footage for the landing demos (hero reel, live editor, alpha export):
// uncaptioned 9:16 cuts of the Creative Commons interviews credited in
// footageCredits (src/data/showcase.ts), 720x1280, no audio.
//   cc-hero   Daniel Mietchen, ASAP finalist interviews
//   cc-editor Saber Khan, "Smartphone Becomes Microscope"
//   cc-alpha  Eva Schmid, "Smartphone Becomes Microscope"

const clip = (name: string) => ({ src: `/demo/${name}.mp4`, poster: `/demo/${name}.jpg` });

export const demoClips = {
  hero: clip('cc-hero'),
  editor: clip('cc-editor'),
  alpha: clip('cc-alpha'),
};
