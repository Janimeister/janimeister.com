import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Runs scripts/fetch-videos.mjs in a child process with `fetch` stubbed, to
// check what a refresh does to an existing videos.json.

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const script = join(root, 'scripts', 'fetch-videos.mjs');
const fixture = readFileSync(join(root, 'tests', 'fixtures', 'videos.json'), 'utf8');

const RSS = `<feed><entry>
  <yt:videoId>abc123</yt:videoId>
  <title>Malenia</title>
  <link rel="alternate" href="https://www.youtube.com/watch?v=abc123"/>
  <published>2024-03-15T10:00:00+00:00</published>
</entry></feed>`;

const stub = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const OFFLINE = stub('globalThis.fetch = async () => { throw new TypeError("fetch failed"); };');
const ONLINE = stub(`globalThis.fetch = async () => new Response(${JSON.stringify(RSS)});`);

const realFeed = JSON.stringify({
  channelId: 'UCvCde3OAobvTuLdeiCpFDGw',
  fetchedAt: '2026-12-01T00:00:00.000Z',
  videos: [{ id: 'realVideo01', title: 'Real boss', url: 'https://www.youtube.com/watch?v=realVideo01' }],
});

let dir;
let out;

function run(fetchStub) {
  const env = { ...process.env, VIDEOS_JSON_PATH: out };
  delete env.YT_API_KEY;
  return spawnSync(process.execPath, ['--import', fetchStub, script], { env, encoding: 'utf8' });
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fetch-videos-'));
  out = join(dir, 'videos.json');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('fetch-videos refresh', () => {
  test('writes a fresh feed atomically, leaving no temporary file', () => {
    const result = run(ONLINE);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(readFileSync(out, 'utf8')).videos[0].id, 'abc123');
    assert.deepEqual(readdirSync(dir), ['videos.json']);
  });

  test('keeps a previous real feed when offline', () => {
    writeFileSync(out, realFeed);
    const result = run(OFFLINE);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(out, 'utf8'), realFeed);
  });

  test('keeps a usable snapshot when every new title is blank', () => {
    writeFileSync(out, realFeed);
    const blankTitle = RSS.replace('Malenia', '   ');
    const result = run(stub(`globalThis.fetch = async () => new Response(${JSON.stringify(blankTitle)});`));
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /has no usable videos/);
    assert.equal(readFileSync(out, 'utf8'), realFeed);
  });

  test('refuses to reuse the e2e fixture as a production fallback', () => {
    writeFileSync(out, fixture);
    const result = run(OFFLINE);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /contains e2e fixture data/);
  });

  test('refuses to reuse an empty or corrupt feed', () => {
    for (const [contents, reason] of [
      [JSON.stringify({ videos: [] }), /has no videos/],
      [JSON.stringify({ videos: [null, {}, { id: 'abc', title: '  ' }] }), /has no usable videos/],
      ['{"videos": [', /is not valid JSON/],
    ]) {
      writeFileSync(out, contents);
      const result = run(OFFLINE);
      assert.equal(result.status, 1);
      assert.match(result.stderr, reason);
    }
  });

  test('fails when offline with no previous feed', () => {
    const result = run(OFFLINE);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /does not exist/);
  });
});
