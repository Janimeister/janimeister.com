import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { noticedPackages, packageNameForHeading, syncNoticeVersions } from '../notices.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (file) => readFileSync(resolve(root, file), 'utf8');

describe('third-party notices', () => {
  test('maps display headings to package names', () => {
    assert.equal(packageNameForHeading('Tailwind CSS'), 'tailwindcss');
    assert.equal(packageNameForHeading('React'), 'react');
    assert.equal(packageNameForHeading('@types/node'), '@types/node');
  });

  test('rewrites versions from the lockfile and ignores code blocks', () => {
    const md = [
      '## React',
      '',
      '**Version:** 1.0.0  ',
      '```',
      '## not-a-package',
      '**Version:** 9.9.9',
      '```',
      '## Tailwind CSS',
      '**Version:** 4.0.0',
    ].join('\n');
    const lock = { packages: { 'node_modules/react': { version: '19.3.1' }, 'node_modules/tailwindcss': { version: '4.0.0' } } };
    const result = syncNoticeVersions(md, lock);
    assert.match(result.markdown, /^\*\*Version:\*\* 19\.3\.1 {2}$/m);
    assert.match(result.markdown, /\*\*Version:\*\* 9\.9\.9/);
    assert.deepEqual(result.changed, [{ name: 'react', from: '1.0.0', to: '19.3.1' }]);
    assert.deepEqual(result.missing, []);
  });

  test('reports packages missing from the lockfile', () => {
    const result = syncNoticeVersions('## gone\n**Version:** 1.0.0', { packages: {} });
    assert.deepEqual(result.missing, ['gone']);
  });

  test('covers every direct dependency, each found in the lockfile', () => {
    const pkg = JSON.parse(read('package.json'));
    const direct = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).sort();
    const notices = read('THIRD_PARTY_NOTICES.md');
    assert.deepEqual([...noticedPackages(notices)].sort(), direct);
    assert.deepEqual(syncNoticeVersions(notices, JSON.parse(read('package-lock.json'))).missing, []);
  });
});
