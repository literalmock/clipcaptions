# Coding standards

Read during review. Each rule is a judgement call a linter can't make; mechanical rules belong in ESLint or `.github/workflows/check.yml` instead.

## Captions change through the Caption document

Caption times, words, text and ids change only through the edits in `packages/caption-engine/src/captionDocument.js`. Editor, server and worker code calls those edits; it never patches a caption's `start`, `end` or `words` directly.

Why: the module is the one place that keeps each caption's words inside `[start, end]`, captions sorted and ids stable. A direct patch skips those invariants, which is how dragged captions ended up with highlights at the old times (#2).

## Say "caption"

New code, tests and docs call a caption a caption, not a "block", "subtitle" or "chunk". Older code still uses all four; rename when you touch it, never introduce a new one.
