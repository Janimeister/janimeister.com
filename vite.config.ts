import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { buildCsp, renderNoscriptVideoList } from './shared/site-html.mjs';
import { syncNoticeVersions } from './shared/notices.mjs';

// Base path: when deployed to GitHub Pages on a project repo, set
// `BASE_PATH=/<repo>/` in CI. Defaults to "/" for local dev / custom domains.
const base = process.env.BASE_PATH ?? '/';

// Content Security Policy, injected into the built index.html only.
// (Not applied in dev: @vitejs/plugin-react needs inline scripts there.)
function injectCsp(liveApiUrl: string | undefined): Plugin {
  const { csp, warning } = buildCsp(liveApiUrl);
  return {
    name: 'inject-csp',
    apply: 'build',
    buildStart() {
      if (warning) this.warn(warning);
    },
    transformIndexHtml(html) {
      return {
        html,
        tags: [
          {
            tag: 'meta',
            attrs: { 'http-equiv': 'Content-Security-Policy', content: csp },
            injectTo: 'head-prepend',
          },
        ],
      };
    },
  };
}

// Renders the build-time feed as a plain list inside <noscript>, so the
// archive is readable without JavaScript and visible to non-rendering crawlers.
// Skipped when public/videos.json doesn't exist (e.g. `build:ci`).
function injectNoscriptVideos(): Plugin {
  let publicDir = '';
  return {
    name: 'inject-noscript-videos',
    apply: 'build',
    configResolved(config) {
      publicDir = config.publicDir;
    },
    transformIndexHtml(html) {
      if (!publicDir) return html;
      let data: unknown;
      try {
        data = JSON.parse(readFileSync(resolve(publicDir, 'videos.json'), 'utf8'));
      } catch {
        return html;
      }
      const noscript = renderNoscriptVideoList(data);
      return noscript ? html.replace('<div id="root"></div>', `<div id="root"></div>\n${noscript}`) : html;
    },
  };
}

// Serves THIRD_PARTY_NOTICES.md (imported with `?raw`) with the versions
// resolved in package-lock.json, so the published notices never go stale
// when dependencies are bumped without editing the file.
function syncNotices(): Plugin {
  let root = process.cwd();
  return {
    name: 'sync-notice-versions',
    enforce: 'pre',
    configResolved(config) {
      root = config.root;
    },
    load(id) {
      const [file, query] = id.split('?');
      if (query !== 'raw' || !file.endsWith('THIRD_PARTY_NOTICES.md')) return null;
      const lockPath = resolve(root, 'package-lock.json');
      this.addWatchFile(file);
      this.addWatchFile(lockPath);
      const { markdown, missing } = syncNoticeVersions(
        readFileSync(file, 'utf8'),
        JSON.parse(readFileSync(lockPath, 'utf8')),
      );
      if (missing.length) this.warn(`Third-party notices list packages missing from the lockfile: ${missing.join(', ')}`);
      return `export default ${JSON.stringify(markdown)};`;
    },
  };
}

export default defineConfig(({ mode }) => {
  // Fixture builds must ignore live URLs inherited from the shell or .env
  // both in the browser bundle and in the generated connect-src policy.
  const fixtureMode = mode === 'e2e';
  const liveApiUrl = fixtureMode ? undefined : loadEnv(mode, process.cwd(), 'VITE_').VITE_VIDEO_API || undefined;

  return {
    base,
    // `build:e2e` builds from an isolated copy of public/ holding the test
    // fixture (scripts/copy-e2e-fixture.mjs), keeping it out of public/.
    publicDir: fixtureMode ? '.e2e-public' : 'public',
    define: fixtureMode ? { 'import.meta.env.VITE_VIDEO_API': JSON.stringify('') } : {},
    plugins: [syncNotices(), react(), tailwindcss(), injectCsp(liveApiUrl), injectNoscriptVideos()],
    build: {
      target: 'es2022',
      // Source maps aren't published; the source is on GitHub.
      sourcemap: false,
    },
    server: {
      port: 5173,
    },
  };
});
