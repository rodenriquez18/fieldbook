import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { buildReleaseV2, RELEASE_GENERATOR_V2, type ReleaseSnapshotV2 } from '@fieldbook/domain';
import { describe, expect, it } from 'vitest';
import type { JobContext } from '../runner.js';
import { decodeSnapshot, encodeSnapshot, releaseRebuildHandler } from './release-v2.js';

const snapshot: ReleaseSnapshotV2 = {
  release: {
    version: '1.0',
    kind: 'commercial',
    rulesVersion: 'anonymise/v1',
    intendedUses: ['evaluation'],
    compromisedLabel: false,
  },
  program: { code: '101', name: 'Coating durability', type: 'real' },
  protocols: [
    {
      version: 1,
      acceptanceCriteria: '',
      safetyStop: '',
      photoProtocol: '',
      variables: [],
      conditions: [],
      sampleGroups: [],
      observationTemplates: [],
    },
  ],
  runs: [],
  samples: [],
  observations: [],
  evidence: [],
  annotations: [],
  predictions: [],
  instrumentSeries: [],
  attachments: [{ runCode: 'R001', n: 1, bytes: new Uint8Array([84, 105, 109, 101, 10]) }],
};

function fakeDb(source: Uint8Array, sha: string, recorded: string[]) {
  return {
    from: () => ({
      select: () => ({
        eq: async () => ({
          data: [
            {
              generator_version: RELEASE_GENERATOR_V2,
              source_path: 'sources/r1.json',
              source_sha256: sha,
            },
          ],
          error: null,
        }),
      }),
    }),
    storage: {
      from: () => ({ download: async () => ({ data: new Blob([source]), error: null }) }),
    },
    rpc: async (_fn: string, args: { p_manifest_sha256: string }) => {
      recorded.push(args.p_manifest_sha256);
      return { data: true, error: null };
    },
  } as unknown as SupabaseClient;
}
const ctx = { job: { payload: { release_id: 'r1' } } } as unknown as JobContext;

describe('pinned build input (QA-036, QA-055)', () => {
  it('round-trips byte arrays exactly', () => {
    const back = decodeSnapshot<ReleaseSnapshotV2>(encodeSnapshot(snapshot));
    expect(back).toEqual(snapshot);
    expect(back.attachments[0]?.bytes).toBeInstanceOf(Uint8Array);
  });

  it('rebuilds from the stored input with the pinned generator and records the checksum', async () => {
    const source = encodeSnapshot(snapshot);
    const recorded: string[] = [];
    await releaseRebuildHandler(
      fakeDb(source, createHash('sha256').update(source).digest('hex'), recorded),
    )(ctx);
    expect(recorded).toEqual([(await buildReleaseV2(snapshot)).manifestSha256]);
  });

  it('refuses a stored input that no longer matches its checksum', async () => {
    await expect(
      releaseRebuildHandler(fakeDb(encodeSnapshot(snapshot), 'f'.repeat(64), []))(ctx),
    ).rejects.toThrow('does not match its checksum');
  });
});
