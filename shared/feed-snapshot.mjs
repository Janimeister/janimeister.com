// Checks for a saved videos.json before the build reuses it, and atomic
// writes for new snapshots. Plain JavaScript; types in `feed-snapshot.d.mts`.

import { rename, rm, writeFile } from 'node:fs/promises';
import { isUsableVideo } from './video.ts';

const FIXTURE_ID = /^fixture\d+$/;

/**
 * Why a saved feed must not be published, or `null` when it is usable.
 * Rejects malformed and empty feeds, and the e2e test fixture.
 *
 * @param {unknown} data parsed videos.json
 * @returns {string | null}
 */
export function snapshotProblem(data) {
  if (typeof data !== 'object' || data === null || !Array.isArray(data.videos)) return 'is not a feed';
  if (data.videos.length === 0) return 'has no videos';
  if (data.fixture === true || data.videos.some((v) => typeof v?.id === 'string' && FIXTURE_ID.test(v.id))) {
    return 'contains e2e fixture data';
  }
  if (!data.videos.some(isUsableVideo)) return 'has no usable videos';
  return null;
}

/**
 * Writes `contents` to `path` through a temporary file and a rename, so an
 * interrupted build never leaves a truncated file behind.
 *
 * @param {string} path
 * @param {string} contents
 */
export async function writeFileAtomic(path, contents) {
  const temp = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(temp, contents, 'utf8');
    await rename(temp, path);
  } catch (err) {
    await rm(temp, { force: true });
    throw err;
  }
}
