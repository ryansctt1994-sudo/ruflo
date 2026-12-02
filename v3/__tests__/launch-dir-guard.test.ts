/**
 * The launch-directory guard (launch-dir-guard.ts) runs as a globalSetup, so
 * nothing fails if it is unwired or its comparison stops reporting. This
 * pins both.
 */
import { describe, it, expect } from 'vitest';
import config from '../vitest.config';
import { diffSnapshots } from './launch-dir-guard';

describe('launch-directory guard', () => {
  it('is wired into the root config as a globalSetup', () => {
    expect(config.test?.globalSetup).toEqual(['./__tests__/launch-dir-guard.ts']);
  });

  it('reports files that were created, modified or deleted', () => {
    const before = new Map([['.swarm/memory.db', '100:1'], ['ruvector.db', '200:1'], ['tmp/old.json', '5:1']]);
    const after = new Map([['.swarm/memory.db', '100:1'], ['ruvector.db', '200:2'], ['agentdb.rvf', '162:3']]);
    expect(diffSnapshots(before, after)).toEqual([
      'created  agentdb.rvf',
      'deleted  tmp/old.json',
      'modified ruvector.db',
    ]);
  });

  it('reports nothing when the directory is unchanged', () => {
    const state = new Map([['.swarm/memory.db', '100:1']]);
    expect(diffSnapshots(state, new Map(state))).toEqual([]);
  });
});
