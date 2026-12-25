# Iman Gadzhi reference

Template: `imanGadzhi` in `src/templates.js`.

## Source

kalakar.io's "Iman Gadzhi (Fully customizable)" preview, 1080x1920, 30 fps,
fetched 2026-12-01:
`https://kalakar-cdn.b-cdn.net/Creator%20Templates%20%20Styles/Iman%20Gadzhi%20(Fully%20customizable).mp4`

Only its first 5 seconds (Iman's own footage) are used. The rest of that clip
is a generic demo in a tighter font and would skew the fit.

Iman's own channel was checked first. His long-form videos use orange script
annotations, not subtitles, and the "Iman Gadzhi Shorts" channel uses yellow
condensed italics. The white Montserrat look is what kalakar and other tools
call "Iman style", and it's what this template matches.

## Rebuild the frames

`frames/` and `out/` are gitignored. To recreate them:

```bash
curl -L -o /tmp/iman.mp4 "<source url above>"
ffmpeg -i /tmp/iman.mp4 -vf fps=10 /tmp/f_%03d.png
cp /tmp/f_{006,014,021,032,038,049}.png frames/
```

Each chosen frame is the one where its caption is fully opaque (most pure
white pixels); the others catch it mid-fade.

## Measured

| What | Value | How |
|---|---|---|
| Font | Montserrat ExtraBold (800), uppercase, no tracking | fit over every shipped face, weight and spacing |
| Size | 23.2 cu (cap height ~16 cu, 1.6% of frame height) | grid search, best mean score |
| Position | centre, y = 0.5 | ink box centre |
| Paint | white, no stroke, faint shadow | pixel sampling |
| Grouping | 2 to 4 words, at most 17 characters | all reference captions |
| Entry | blur + fade, 0.4 s, linear | 30 fps frame strip, ~12 frames |
| Exit | plain fade, 0.12 s | ~4 frames |

Score: 0.968 within-1px, 0.77 IoU, over 6 frames (`npm run compare -- references/imanGadzhi`).
Letters are ~30 px tall in the reference, so plain IoU is dominated by
sub-pixel offsets and compression; within-1px is the number to watch.

## Known gaps

- Blur is emulated with stacked copies (node-canvas has no blur filter). It
  is soft, but slightly less smooth than the reference's Gaussian.
- Shadow strength was set by eye; the score only measures the white fill.
