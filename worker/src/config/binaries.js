// Where ffprobe lives. ffprobe-static 3.1.0 ships empty folders for some
// platforms (darwin/arm64 for Apple Silicon Macs, linux/x64), and its `path`
// points there anyway, so spawning it fails with ENOENT. Resolve in order:
//   1. FFPROBE_PATH env var, when set
//   2. the bundled ffprobe-static binary, only if the file really exists
//   3. "ffprobe" on PATH (Homebrew, apt, or the container image)
import fs from 'fs';
import ffprobeStatic from 'ffprobe-static';

const isExecutable = (p) => {
  try {
    fs.accessSync(p, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

const resolveFfprobe = () => {
  if (process.env.FFPROBE_PATH) return { path: process.env.FFPROBE_PATH, source: 'FFPROBE_PATH' };
  if (ffprobeStatic?.path && isExecutable(ffprobeStatic.path)) return { path: ffprobeStatic.path, source: 'ffprobe-static' };
  return { path: 'ffprobe', source: 'system PATH' };
};

const ffprobe = resolveFfprobe();
console.log(`🔎 ffprobe: ${ffprobe.path} (${ffprobe.source})`);

export const FFPROBE_BIN = ffprobe.path;
