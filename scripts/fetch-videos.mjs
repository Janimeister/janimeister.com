// Build-time fetch of the YouTube channel feed.
//
// Generates `public/videos.json` so the site has guaranteed static fallback
// data even if the live Cloudflare Worker is unreachable. Runs as `prebuild`.
//
// Uses YouTube Data API v3 when YT_API_KEY is set (up to 200 videos).
// Falls back to the RSS feed (15 videos) when the key is absent.
//
// If the network is unavailable (e.g. offline local dev), keeps the previous
// file when it is a usable real feed and exits 0. Fails the build when the
// fetch fails and there is no previous file (e.g. fresh CI checkout), or when
// that file is empty, malformed or the e2e test fixture.
//
// New feeds are written atomically. VIDEOS_JSON_PATH overrides the output
// path (used by the script's tests).

import { mkdir, readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchViaApi, fetchViaRss } from '../shared/youtube-feed.mjs';
import { snapshotProblem, writeFileAtomic } from '../shared/feed-snapshot.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const CHANNEL_ID = process.env.YT_CHANNEL_ID || 'UCvCde3OAobvTuLdeiCpFDGw';
const CHANNEL_TITLE = 'Janimeister';
const CHANNEL_URL = 'https://www.youtube.com/@janimeister';
const OUT = process.env.VIDEOS_JSON_PATH
  ? resolve(process.env.VIDEOS_JSON_PATH)
  : resolve(__dirname, '..', 'public', 'videos.json');
const USER_AGENT = 'janimeister-site-build/1.0';

/** Why the existing file can't stand in for a fresh fetch, or null if it can. */
async function fallbackProblem(path) {
  let raw;
  try {
    raw = await readFile(path, 'utf8');
  } catch {
    return 'does not exist';
  }
  try {
    return snapshotProblem(JSON.parse(raw));
  } catch {
    return 'is not valid JSON';
  }
}

async function main() {
  await mkdir(dirname(OUT), { recursive: true });
  try {
    const apiKey = process.env.YT_API_KEY;
    let videos;
    if (apiKey) {
      console.log('Using YouTube Data API v3...');
      videos = await fetchViaApi(CHANNEL_ID, apiKey, { userAgent: USER_AGENT });
    } else {
      console.warn('⚠ YT_API_KEY not set; falling back to RSS feed (15 videos max).');
      videos = await fetchViaRss(CHANNEL_ID, { userAgent: USER_AGENT });
    }
    const data = {
      channelId: CHANNEL_ID,
      channelTitle: CHANNEL_TITLE,
      channelUrl: CHANNEL_URL,
      fetchedAt: new Date().toISOString(),
      videos,
    };
    const problem = snapshotProblem(data);
    if (problem) throw new Error(`Fetched feed ${problem}`);
    await writeFileAtomic(OUT, JSON.stringify(data, null, 2));
    console.log(`✔ Wrote ${videos.length} videos to ${OUT}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const problem = await fallbackProblem(OUT);
    if (!problem) {
      console.warn(`⚠ Live fetch failed (${message}); keeping existing ${OUT}.`);
      return;
    }
    // No usable file to fall back to — fail the build so a deploy is never
    // published with an empty or fake video list.
    throw new Error(`Live fetch failed (${message}) and ${OUT} ${problem}.`, { cause: err });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
