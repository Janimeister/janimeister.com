export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/** Minimum fields needed to render a video and construct its watch URL. */
export function isUsableVideo(value: unknown): value is Record<string, unknown> & { id: string; title: string } {
  if (typeof value !== 'object' || value === null) return false;
  const video = value as Record<string, unknown>;
  return isNonEmptyString(video.id) && isNonEmptyString(video.title);
}
