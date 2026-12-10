// Extension version = <major>.<minor> from package.json + an automatic patch number: how many
// commits changed the extension (code, dependencies, build config) since the commit that last
// changed package.json's version. So bumping it (to 1.1.0, say) publishes 1.1.0, and the next
// extension commits 1.1.1, 1.1.2… Pushes that only touch the README, tests or the download page
// keep the version, so users aren't told about an "update". Local builds with uncommitted
// extension changes count as the next commit, so they match what GitHub will publish once
// committed. Used by wxt.config.ts and scripts/build-site.mjs.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Paths whose changes produce a new extension build (public/ holds the icons and other static files). */
export const EXTENSION_PATHS = ['src', 'public', 'wxt.config.ts', 'package.json', 'package-lock.json', 'postcss.config.cjs'];

/** "0.1.0" + 7 commits → "0.1.7" (Chrome versions: 1–4 dot-separated integers, each ≤ 65535). */
export function toExtensionVersion(baseVersion, commits, dirty = false) {
  const [major = 0, minor = 0] = String(baseVersion)
    .split('-')[0]
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const patch = Math.min(65535, Math.max(0, commits) + (dirty ? 1 : 0));
  return `${major}.${minor}.${patch}`;
}

/** package.json's version line, as `git log -G` matches it. */
const VERSION_LINE = '^[[:space:]]*"version":';

export function extensionVersion(root = join(import.meta.dirname, '..')) {
  const base = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
  try {
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    // A version bump not committed yet: this build is that version's first.
    const committed = JSON.parse(git('show', 'HEAD:package.json')).version;
    if (toExtensionVersion(committed, 0) !== toExtensionVersion(base, 0)) return toExtensionVersion(base, 0);
    // The commit that last changed the version line starts the count (itself not counted).
    const bump = git('log', '-1', '--format=%H', '-G', VERSION_LINE, '--', 'package.json');
    const range = bump ? `${bump}..HEAD` : 'HEAD';
    const commits = Number.parseInt(git('rev-list', '--count', range, '--', ...EXTENSION_PATHS), 10) || 0;
    const dirty = git('status', '--porcelain', '--', ...EXTENSION_PATHS) !== '';
    return toExtensionVersion(base, commits, dirty);
  } catch {
    return base; // no git (e.g. a source zip): fall back to package.json
  }
}
