import 'dotenv/config';
import mongoose from 'mongoose';
import Video from './src/models/Video.js';
import { processTranscribeJob } from './src/jobs/transcribeJob.js';

async function test() {
  await mongoose.connect(process.env.MONGODB_URI);
  const videoId = '69bc647b8d140574ac930171';
  const videoDoc = await Video.findById(videoId);

  await Video.findByIdAndUpdate(videoId, {
    audioUrl: null,
    audioPublicId: null
  });
  console.log('Cleared cached audio URLs from DB');
  
  const job = {
    id: 'test',
    data: {
      videoId,
      language: 'hinglish',
      originalUrl: videoDoc.originalUrl
    },
    updateProgress: () => {},
  };
  try {
     await processTranscribeJob(job);
     console.log('SUCCESS');
  } catch(e) {
     console.log('FAIL', e);
  }
  process.exit(0);
}
test();
