// Updates the version fields of THIRD_PARTY_NOTICES.md from package-lock.json.
//
//   npm run notices:sync           rewrite the file
//   npm run notices:sync -- --check  exit 1 if it is out of date
//
// The built site does not depend on this: vite.config.ts applies the same
// versions when it bundles the notices.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncNoticeVersions } from '../shared/notices.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const noticesPath = resolve(root, 'THIRD_PARTY_NOTICES.md');
const lockfile = JSON.parse(readFileSync(resolve(root, 'package-lock.json'), 'utf8'));
const { markdown, changed, missing } = syncNoticeVersions(readFileSync(noticesPath, 'utf8'), lockfile);

for (const name of missing) console.error(`✖ ${name} is not in package-lock.json`);
for (const { name, from, to } of changed) console.log(`${name}: ${from} → ${to}`);

if (process.argv.includes('--check')) {
  if (changed.length || missing.length) {
    console.error('THIRD_PARTY_NOTICES.md is out of date; run `npm run notices:sync`.');
    process.exit(1);
  }
  console.log('✔ THIRD_PARTY_NOTICES.md matches package-lock.json');
} else {
  writeFileSync(noticesPath, markdown);
  console.log(changed.length ? `✔ Updated ${changed.length} versions` : '✔ Already up to date');
  if (missing.length) process.exit(1);
}
