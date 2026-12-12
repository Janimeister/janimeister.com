// Prepares an isolated public directory for `build:e2e` (used by Playwright's
// webServer): a copy of public/ with the checked-in e2e fixture as
// videos.json. The e2e build reads it via `vite build --mode e2e`, so fixture
// data never lands in public/videos.json, which production builds reuse as
// their offline fallback, and the e2e build needs no network access.
import { cpSync, copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { basename, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = resolve(root, 'public');
const fixture = resolve(root, 'tests', 'fixtures', 'videos.json');
const E2E_PUBLIC_DIR = resolve(root, '.e2e-public');

rmSync(E2E_PUBLIC_DIR, { recursive: true, force: true });
mkdirSync(E2E_PUBLIC_DIR, { recursive: true });
cpSync(publicDir, E2E_PUBLIC_DIR, {
  recursive: true,
  filter: (src) => basename(src) !== 'videos.json',
});
copyFileSync(fixture, resolve(E2E_PUBLIC_DIR, 'videos.json'));
console.log(`✔ Prepared e2e public directory → ${E2E_PUBLIC_DIR}`);
