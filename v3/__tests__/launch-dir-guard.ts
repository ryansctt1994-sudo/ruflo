/**
 * Vitest globalSetup: fail the run if it leaves anything behind in the
 * directory it was started from.
 *
 * Code under test defaults to CWD-relative state (.swarm/, .claude-flow/,
 * ruvector.db, agentdb.rvf, tmp/). A suite that does not move itself to a
 * scratch directory writes that state here, where it changes what the next
 * run sees. Every such path is gitignored, so `git status` never shows it.
 *
 * The check compares untracked and ignored files under the vitest root
 * before and after the run. Tracked files are left out so that editing
 * source during a run is not reported, and watch mode is skipped for the
 * same reason. To find the suite responsible, run the suspect files one at
 * a time: the failure names the paths.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { TestProject } from 'vitest/node';

// Tool output, not test state: dependency and vitest caches, VCS data,
// build output, and the coverage report this config writes.
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage']);

function trackedFiles(root: string): Set<string> | null {
  try {
    const out = execFileSync('git', ['ls-files', '-z'], { cwd: root, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
    return new Set(out.toString('utf8').split('\0').filter(Boolean));
  } catch {
    return null; // not a git checkout: nothing to tell source from artifacts
  }
}

function snapshot(root: string, tracked: Set<string>): Map<string, string> {
  const seen = new Map<string, string>();
  const walk = (rel: string): void => {
    let entries;
    try { entries = readdirSync(join(root, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const child = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        // Existence only: a directory's mtime moves whenever an entry in it
        // is replaced, including tracked source saved by an editor.
        seen.set(`${child}/`, 'dir');
        walk(child);
      } else if (!tracked.has(child)) {
        try {
          const st = statSync(join(root, child));
          seen.set(child, `${st.size}:${st.mtimeMs}`);
        } catch { /* removed while walking, or a dangling symlink */ }
      }
    }
  };
  walk('');
  return seen;
}

export function diffSnapshots(before: Map<string, string>, after: Map<string, string>): string[] {
  const changes: string[] = [];
  for (const [path, sig] of after) {
    if (!before.has(path)) changes.push(`created  ${path}`);
    else if (before.get(path) !== sig) changes.push(`modified ${path}`);
  }
  for (const path of before.keys()) if (!after.has(path)) changes.push(`deleted  ${path}`);
  return changes.sort();
}

let armed = false;

export default function setup(project: TestProject): (() => void) | void {
  // One guard per run, however many projects inherit this setup.
  if (armed || project.vitest.config.watch) return;
  const root = project.vitest.config.root;
  const tracked = trackedFiles(root);
  if (!tracked) return;
  armed = true;
  const before = snapshot(root, tracked);

  return () => {
    const changes = diffSnapshots(before, snapshot(root, tracked));
    if (changes.length === 0) return;
    const shown = changes.slice(0, 40).map((c) => `  ${c}`).join('\n');
    const more = changes.length > 40 ? `\n  ... and ${changes.length - 40} more` : '';
    // Vitest only logs a teardown error ("error during close"); the exit
    // code is what makes the run fail.
    process.exitCode = 1;
    throw new Error(
      `The test run wrote into its launch directory (${root}):\n${shown}${more}\n` +
      'A suite is writing CWD-relative state. Give it a scratch CWD ' +
      '(see @claude-flow/cli/__tests__/scratch-cwd.ts) or an explicit temp path.',
    );
  };
}
