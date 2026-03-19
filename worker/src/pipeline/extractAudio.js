import ffmpeg from 'fluent-ffmpeg';
import ffmpegStatic from 'ffmpeg-static';
import path from 'path';

ffmpeg.setFfmpegPath(ffmpegStatic);

/**
 * Extracts the audio track from a video file.
 * We must use `aresample=async=1` to ensure the audio strictly conforms to 
 * the video's Variable Frame Rate (VFR) and Presentation Time Stamps (PTS). 
 * Otherwise, the raw PCM sample dump will linearly drift (lag) over the course of the video.
 *
 * @param {string} videoPath – path to the input video
 * @returns {Promise<string>} – path to the extracted audio file (wav)
 */
export const extractAudio = (videoPath) => {
  const audioPath = videoPath.replace(path.extname(videoPath), '.wav');

  return new Promise((resolve, reject) => {
    ffmpeg(videoPath)
      .noVideo()
      .outputOptions(['-async 1']) // Forces audio to sync mathematically to video timestamps
      .audioCodec('pcm_s16le')
      .audioFrequency(16000)
      .audioChannels(1)
      .audioFilters([
        'aresample=async=1', // Double reinforcement for sample stretching against VFR drift
        'highpass=f=80',
        'lowpass=f=7800',
        'loudnorm=I=-16:TP=-1.5:LRA=11',
      ])
      .output(audioPath)
      .on('end', () => {
        console.log('🎵 Audio extracted:', audioPath);
        resolve(audioPath);
      })
      .on('error', (err) => {
        console.error('❌ Audio extraction failed:', err.message);
        reject(err);
      })
      .run();
  });
};
