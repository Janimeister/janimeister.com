import type { ChannelData, Video } from '../types';

const CHANNEL_URL = 'https://www.youtube.com/@janimeister';

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function toVideo(value: unknown): Video | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (!isNonEmptyString(v.id) || !isNonEmptyString(v.title)) return null;
  const fallbackUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}`;
  return {
    id: v.id,
    title: v.title,
    // Only https links are rendered, so a bad feed can never inject another scheme.
    url: isNonEmptyString(v.url) && v.url.startsWith('https://') ? v.url : fallbackUrl,
    thumbnail: isNonEmptyString(v.thumbnail) ? v.thumbnail : '',
    publishedAt: isNonEmptyString(v.publishedAt) ? v.publishedAt : '',
    description: isNonEmptyString(v.description) ? v.description : undefined,
  };
}

/**
 * Validates an untrusted feed payload. Returns `null` when the payload is not a
 * feed at all; individual malformed videos are dropped rather than failing the
 * whole feed.
 */
export function parseChannelData(value: unknown): ChannelData | null {
  if (typeof value !== 'object' || value === null) return null;
  const d = value as Record<string, unknown>;
  if (!Array.isArray(d.videos)) return null;
  return {
    channelId: typeof d.channelId === 'string' ? d.channelId : '',
    channelTitle: isNonEmptyString(d.channelTitle) ? d.channelTitle : 'Janimeister',
    channelUrl: isNonEmptyString(d.channelUrl) && d.channelUrl.startsWith('https://') ? d.channelUrl : CHANNEL_URL,
    fetchedAt: typeof d.fetchedAt === 'string' ? d.fetchedAt : '',
    videos: d.videos.map(toVideo).filter((v): v is Video => v !== null),
  };
}

/** Default deadline for each feed request, including reading its body. */
export const FEED_TIMEOUT_MS = 8_000;

/**
 * Fetches and validates one feed. The request is bounded by `timeoutMs` and
 * by the caller's `signal`, whichever ends first; the race also covers
 * `fetch` implementations that ignore the abort signal.
 */
async function fetchFeed(url: string, init: RequestInit, timeoutMs: number): Promise<ChannelData> {
  const outer = init.signal ?? undefined;
  const controller = new AbortController();
  const abortFromOuter = () => controller.abort(outer?.reason);
  if (outer?.aborted) abortFromOuter();
  else outer?.addEventListener('abort', abortFromOuter, { once: true });
  const timer = setTimeout(
    () => controller.abort(new Error(`Feed timed out after ${timeoutMs} ms from ${url}`)),
    timeoutMs,
  );
  const aborted = new Promise<never>((_, reject) => {
    const fail = () => reject(controller.signal.reason);
    if (controller.signal.aborted) fail();
    else controller.signal.addEventListener('abort', fail, { once: true });
  });
  // Mark handled: the race below is what reports the abort.
  aborted.catch(() => {});

  const load = async () => {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) throw new Error(`Feed HTTP ${res.status} from ${url}`);
    const data = parseChannelData(await res.json());
    if (!data) throw new Error(`Malformed feed from ${url}`);
    return data;
  };

  try {
    return await Promise.race([load(), aborted]);
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', abortFromOuter);
  }
}

export interface FetchChannelOptions {
  /** Build-time `videos.json` bundled with the site. */
  staticUrl: string;
  /** Optional live feed (the Cloudflare Worker). */
  liveUrl?: string;
  /** Cancels both requests, e.g. when a newer attempt starts. */
  signal?: AbortSignal;
  /** Deadline for each request. */
  timeoutMs?: number;
  /**
   * Called as soon as a usable feed is available, and again if a better one
   * arrives later (the static feed first, then a live feed with videos).
   */
  onUpdate?: (data: ChannelData) => void;
}

/**
 * Loads the static and (optional) live feeds in parallel, without letting a
 * slow source hold back a healthy one.
 *
 * Whichever usable feed arrives first is published through `onUpdate`. A live
 * feed with videos always wins and replaces an earlier static result. An
 * empty live feed is never used: the channel has videos, so an empty answer
 * means the upstream is broken.
 *
 * Resolves with the best feed once it is final, and rejects only when
 * neither source produced one.
 */
export function fetchChannelData({
  staticUrl,
  liveUrl,
  signal,
  timeoutMs = FEED_TIMEOUT_MS,
  onUpdate,
}: FetchChannelOptions): Promise<ChannelData> {
  const staticFeed = fetchFeed(staticUrl, { signal, cache: 'no-cache' }, timeoutMs);
  if (!liveUrl) {
    return staticFeed.then((data) => {
      onUpdate?.(data);
      return data;
    });
  }
  const liveFeed = fetchFeed(liveUrl, { signal }, timeoutMs);

  return new Promise<ChannelData>((resolve, reject) => {
    let best: ChannelData | null = null;
    let liveWon = false;
    let staticError: unknown;
    let pending = 2;

    const settle = () => {
      pending -= 1;
      if (pending > 0) return;
      if (best) resolve(best);
      else reject(staticError);
    };

    staticFeed
      .then(
        (data) => {
          if (liveWon) return;
          best = data;
          onUpdate?.(data);
        },
        (err: unknown) => {
          staticError = err;
        },
      )
      .finally(settle);

    liveFeed
      .then(
        (data) => {
          if (data.videos.length === 0) return;
          liveWon = true;
          best = data;
          onUpdate?.(data);
          // Nothing can improve on a live feed with videos.
          resolve(data);
        },
        () => {},
      )
      .finally(settle);
  });
}
