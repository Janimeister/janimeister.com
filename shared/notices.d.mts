export function packageNameForHeading(heading: string): string;

export function noticedPackages(markdown: string): string[];

export function syncNoticeVersions(
  markdown: string,
  lockfile: { packages?: Record<string, { version?: string }> },
): {
  markdown: string;
  changed: { name: string; from: string; to: string }[];
  missing: string[];
};
