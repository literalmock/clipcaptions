import fs from 'fs';
import 'dotenv/config';
import { splitAudioIntoChunks } from './src/pipeline/audioChunker.js';
import { extractAudio } from './src/pipeline/extractAudio.js';
import FormData from 'form-data';
import axios from 'axios';

async function test() {
  const { chunks } = await splitAudioIntoChunks('dummy_speech.wav', 29, 0); // Need real audio. Let's use R2 URL
}
test();
