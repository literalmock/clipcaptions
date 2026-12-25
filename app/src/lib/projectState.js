/** What a project is waiting for, in the user's terms rather than the schema's. */
export function projectState(video) {
  if (video.status === 'failed') return 'failed';
  const hasCaptions = Array.isArray(video.captionsJson)
    ? video.captionsJson.length > 0
    : Boolean(video.subtitleSrt);
  if (!hasCaptions && video.status !== 'completed') return 'transcribing';
  if (video.outputUrl) return 'exported';
  return 'ready';
}
