// Lazy Clayzo players: a canvas[data-clayzo] boots when it nears the viewport.
//   data-clayzo="/anim/step-upload.json"   document to play
//   data-poster-tick="560"                 frame shown (paused) under reduced motion
// The page keeps its static markup behind the canvas; `.is-live` on the parent fades the canvas in.

let fontBytes: Promise<Uint8Array> | null = null;
let playerModule: Promise<typeof import('@clayzo/webgl-player')> | null = null;

const font = () =>
  (fontBytes ??= fetch('/fonts/Montserrat-ExtraBold.subset.ttf')
    .then((r) => r.arrayBuffer())
    .then((b) => new Uint8Array(b)));
const player = () => (playerModule ??= import('@clayzo/webgl-player'));

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

async function boot(canvas: HTMLCanvasElement) {
  const src = canvas.dataset.clayzo!;
  try {
    const [{ createPlayer }, doc, bytes] = await Promise.all([
      player(),
      fetch(src).then((r) => r.json()),
      font(),
    ]);
    const handle = await createPlayer({
      canvas,
      document: doc,
      loop: true,
      maxPixelRatio: 2,
      loaders: { fontAssetLoader: () => bytes },
      onError: (e) => console.warn('[clayzo]', src, e),
    });
    if (reduce) {
      await handle.seek(Number(canvas.dataset.posterTick ?? 0));
      handle.pause();
    } else {
      handle.play();
    }
    canvas.parentElement?.classList.add('is-live');
  } catch (err) {
    console.warn('[clayzo] static fallback for', src, err);
  }
}

const io = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      boot(e.target as HTMLCanvasElement);
    }
  },
  { rootMargin: '300px 0px' },
);
document.querySelectorAll<HTMLCanvasElement>('canvas[data-clayzo]').forEach((c) => io.observe(c));
