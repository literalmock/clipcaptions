import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { splitAudioIntoChunks } from './src/pipeline/audioChunker.js';
import ffprobeStatic from 'ffprobe-static';
import { promisify } from 'util';
import { execFile } from 'child_process';
const execFileAsync = promisify(execFile);

async function check() {
  const { chunks, chunkDir } = await splitAudioIntoChunks('test.wav', 29, 0); 
  
  for (const c of chunks) {
    const { stdout } = await execFileAsync(ffprobeStatic.path || 'ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', c.file,
    ]);
    console.log(path.basename(c.file), 'offset property:', c.offset, 'True Physical duration:', Number(String(stdout || '').trim()));
  }
}
check();
