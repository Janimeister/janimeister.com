// Keeps the version fields of THIRD_PARTY_NOTICES.md in step with
// package-lock.json. Used by vite.config.ts, so the published notices always
// show the bundled versions, and by `npm run notices:sync`, which rewrites
// the checked-in file. Plain JavaScript; types live in `notices.d.mts`.

/**
 * Package name for a notices section heading: headings are either the package
 * name itself (`@types/node`) or its display name (`Tailwind CSS`).
 *
 * @param {string} heading
 */
export function packageNameForHeading(heading) {
  return heading.trim().toLowerCase().replace(/\s+/g, '');
}

/**
 * Package names of the `## ` sections, in document order. Code blocks
 * (license texts) are skipped.
 *
 * @param {string} markdown
 */
export function noticedPackages(markdown) {
  const names = [];
  let inCode = false;
  for (const line of markdown.split('\n')) {
    if (line.startsWith('```')) inCode = !inCode;
    if (inCode) continue;
    const match = line.match(/^## (.+)$/);
    if (match) names.push(packageNameForHeading(match[1]));
  }
  return names;
}

/**
 * Rewrites each section's `**Version:**` line with the version resolved in
 * the lockfile.
 *
 * @param {string} markdown THIRD_PARTY_NOTICES.md
 * @param {{ packages?: Record<string, { version?: string }> }} lockfile parsed package-lock.json
 * @returns {{ markdown: string, changed: { name: string, from: string, to: string }[], missing: string[] }}
 */
export function syncNoticeVersions(markdown, lockfile) {
  const packages = lockfile.packages ?? {};
  const changed = [];
  const missing = [];
  let current = null;
  let inCode = false;
  const lines = markdown.split('\n').map((line) => {
    if (line.startsWith('```')) inCode = !inCode;
    if (inCode) return line;
    const heading = line.match(/^## (.+)$/);
    if (heading) {
      current = packageNameForHeading(heading[1]);
      return line;
    }
    const version = line.match(/^(\*\*Version:\*\* )(\S+)(.*)$/);
    if (!version || !current) return line;
    const resolved = packages[`node_modules/${current}`]?.version;
    if (!resolved) {
      missing.push(current);
      return line;
    }
    if (resolved !== version[2]) changed.push({ name: current, from: version[2], to: resolved });
    return `${version[1]}${resolved}${version[3]}`;
  });
  return { markdown: lines.join('\n'), changed, missing };
}
