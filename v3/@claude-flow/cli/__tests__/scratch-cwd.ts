// Scratch working directory for suites whose code under test writes
// CWD-relative state: .swarm/ (memory.db, router and Q-learning state),
// .claude-flow/ (neural patterns, metrics, trajectory tree), and agentdb's
// vector stores (ruvector.db / agentdb.rvf, which ignore dbPath). Without
// this those files land in whatever directory the suite was started from.
//
// Call it from vi.hoisted so it runs before the file's static imports:
//
//   await vi.hoisted(async () =>
//     (await import('./scratch-cwd.js')).enterScratchCwd('my-suite'));
//
// process.chdir() throws in worker threads, so a file that uses this must be
// listed in CHDIR_SUITES (v3/vitest.config.ts); the pool-config test enforces
// that.

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isMainThread } from 'node:worker_threads';
import { afterAll } from 'vitest';

// intelligence.ts keeps neural patterns under <cwd>/.claude-flow only when
// that directory exists, and under ~/.claude-flow otherwise. Every directory
// a suite is moved into gets one, so fixtures never reach the real home.
const LOCAL_DATA_DIR = '.claude-flow';

/** Create a scratch directory that the code under test treats as a project. */
export function makeScratchDir(prefix: string): string {
  const scratch = mkdtempSync(join(tmpdir(), `${prefix}-`));
  mkdirSync(join(scratch, LOCAL_DATA_DIR));
  return scratch;
}

/**
 * Leave a scratch CWD and delete it. The process moves to a shared sink
 * directory, not back to where the suite was started: debounced saves (for
 * example ReasoningBank's 100 ms pattern flush) fire after afterAll and are
 * written relative to the CWD at that moment.
 */
export function leaveScratchCwd(scratch: string): void {
  const sink = join(tmpdir(), 'ruflo-test-cwd-sink');
  mkdirSync(join(sink, LOCAL_DATA_DIR), { recursive: true });
  process.chdir(sink);
  rmSync(scratch, { recursive: true, force: true });
}

/**
 * Move this test file's process into a fresh scratch directory laid out like
 * an initialized project. It gets a .swarm/ as well: the memory bridge only
 * opens its stores when that directory exists. Without it the controller
 * registry comes up empty and every caller takes its fallback path, which is
 * not what these suites ran against in a launch directory that had one.
 */
export function enterScratchCwd(prefix: string): { launchCwd: string; scratch: string } {
  if (!isMainThread) {
    throw new Error(
      'enterScratchCwd() needs a forked process (process.chdir() is not available in worker threads): ' +
      'add this test file to CHDIR_SUITES in v3/vitest.config.ts',
    );
  }
  const launchCwd = process.cwd();
  const scratch = makeScratchDir(prefix);
  mkdirSync(join(scratch, '.swarm'));
  process.chdir(scratch);
  // Registered before the file's own hooks, so it runs after them.
  afterAll(() => leaveScratchCwd(scratch));
  return { launchCwd, scratch };
}
