import { describe, expect, it } from 'vitest';
import { buildOverview } from '../../src/background/overview';
import {
  computeRanking,
  createEmptyLedger,
  type SolveLedger,
  type SolveRecord,
} from '../../src/core/ranking';
import { createEmptyRevisionStore, type RevisionStore } from '../../src/core/revisions';
import { emptyAuth, emptySyncState } from '../../src/storage/repository';
import { defaultSettings } from '../../src/storage/settings';
import { IncompatibleOverviewError, readOverviewResponse } from '../../src/ui/overview-guard';
import { makeManifest, makeProblem } from '../helpers';

const NOW = new Date('2024-03-05T06:07:08.000Z');

function at(daysAgo: number): string {
  return new Date(
    NOW.getFullYear(),
    NOW.getMonth(),
    NOW.getDate() - daysAgo,
    12,
    0,
    0,
  ).toISOString();
}

/** A ledger with real solves, so the derived ranking is non-trivial. */
function ledgerWith(records: SolveRecord[]): SolveLedger {
  const solves: Record<string, SolveRecord> = {};
  for (const entry of records) solves[entry.problemId] = entry;
  return { schemaVersion: 2, generatedAt: NOW.toISOString(), solves, acknowledgedRank: 0 };
}

function solveRecord(
  problemId: string,
  difficulty: SolveRecord['difficulty'],
  daysAgo: number | null,
): SolveRecord {
  return {
    problemId,
    slug: `${problemId}-slug`,
    difficulty,
    awardedXp:
      difficulty === 'Easy' ? 15 : difficulty === 'Medium' ? 22 : difficulty === 'Hard' ? 30 : 0,
    solvedAt: daysAgo === null ? null : at(daysAgo),
    solvedAtSource: daysAgo === null ? 'manifest' : 'submission',
  };
}

/** The envelope the background returns, built by the real background code. */
function realResponse(ledger: SolveLedger = ledgerWith([])): {
  overview: Record<string, unknown>;
  pending: null;
  revisions: RevisionStore;
  ledger: SolveLedger;
} {
  const revisions = createEmptyRevisionStore(NOW.toISOString());
  return {
    overview: buildOverview({
      settings: defaultSettings(),
      manifest: makeManifest([makeProblem()]),
      revisions,
      ledger,
      syncState: emptySyncState(),
      auth: emptyAuth(),
      pending: null,
      now: NOW,
      version: '1.0.0',
    }) as unknown as Record<string, unknown>,
    pending: null,
    revisions,
    ledger,
  };
}

describe('readOverviewResponse', () => {
  it('passes a response the current background produced through unchanged', () => {
    const ledger = ledgerWith([
      solveRecord('0001', 'Easy', 2),
      solveRecord('0002', 'Easy', 1),
      solveRecord('0003', 'Hard', 0),
    ]);
    const response = realResponse(ledger);
    const guarded = readOverviewResponse(response, NOW);

    expect(guarded.recoveredProgress).toBe(false);
    expect(guarded.overview).toBe(response.overview);
    expect(guarded.pending).toBeNull();
    expect(guarded.revisions).toBe(response.revisions);
    expect(guarded.ledger).toEqual(ledger);
    // 15 + 15 + 30 = 60 XP, three solves over three consecutive days.
    expect(guarded.overview.progress).toMatchObject({
      xp: 60,
      rank: 'Ashigaru',
      rankIndex: 1,
      solves: 3,
      streakDays: 3,
      progressPercent: 10,
    });
  });

  it('derives the ranking when an older background omits it, instead of crashing', () => {
    const ledger = ledgerWith([solveRecord('0001', 'Medium', 0)]);
    const response = realResponse(ledger);
    delete response.overview.progress;
    const guarded = readOverviewResponse(response, NOW);

    expect(guarded.recoveredProgress).toBe(true);
    expect(guarded.overview.progress).toEqual(computeRanking(ledger, NOW));
    expect(guarded.overview.progress).toMatchObject({ xp: 22, rank: 'Ronin', solves: 1 });
    // A recovery must not fabricate a rank-up transition.
    expect(guarded.overview.rankUp).toBeNull();
  });

  it('treats a partially built ranking object as missing', () => {
    const ledger = ledgerWith([solveRecord('0001', 'Hard', 0)]);
    const response = realResponse(ledger);
    response.overview.progress = { xp: 30, rank: 'Ronin' };
    const guarded = readOverviewResponse(response, NOW);
    expect(guarded.recoveredProgress).toBe(true);
    expect(guarded.overview.progress.streakDays).toBe(1);
    expect(guarded.overview.progress.byDifficulty.Hard).toBe(1);
  });

  it('derives a zero state for an empty ledger', () => {
    const response = realResponse(createEmptyLedger(NOW));
    delete response.overview.progress;
    const guarded = readOverviewResponse(response, NOW);
    expect(guarded.overview.progress).toMatchObject({
      xp: 0,
      rank: 'Ronin',
      solves: 0,
      streakDays: 0,
      bestStreakDays: null,
      progressPercent: 0,
    });
  });

  it('does not mutate the response it was given', () => {
    const response = realResponse(ledgerWith([solveRecord('0001', 'Easy', 0)]));
    delete response.overview.progress;
    const before = JSON.stringify(response);
    readOverviewResponse(response, NOW);
    expect(JSON.stringify(response)).toBe(before);
    expect('progress' in response.overview).toBe(false);
  });

  it('names every missing field when the overview is incomplete', () => {
    const response = realResponse();
    delete response.overview.schedule;
    delete response.overview.status;
    expect(() => readOverviewResponse(response, NOW)).toThrow(IncompatibleOverviewError);
    expect(() => readOverviewResponse(response, NOW)).toThrow(/"status"/);
    expect(() => readOverviewResponse(response, NOW)).toThrow(/"schedule"/);
    expect(() => readOverviewResponse(response, NOW)).toThrow(/Reload LeetSensei/);
  });

  it('reports a response with no overview at all', () => {
    expect(() => readOverviewResponse({ pending: null, revisions: {}, ledger: {} }, NOW)).toThrow(
      /no "overview"/,
    );
  });

  it('reports a response that is not an object', () => {
    expect(() => readOverviewResponse(null, NOW)).toThrow(IncompatibleOverviewError);
    expect(() => readOverviewResponse('nope', NOW)).toThrow(/did not return an overview object/);
  });

  it('refuses to guess when the solve ledger is missing', () => {
    const response = realResponse();
    delete response.overview.progress;
    delete (response as { ledger?: unknown }).ledger;
    expect(() => readOverviewResponse(response, NOW)).toThrow(/no usable solve ledger/);
  });

  it('refuses a ledger with an unsupported schema version', () => {
    const response = realResponse();
    delete response.overview.progress;
    response.ledger = { ...response.ledger, schemaVersion: 99 };
    expect(() => readOverviewResponse(response, NOW)).toThrow(/no usable solve ledger/);
  });

  it('refuses to render when the revision store cannot be read', () => {
    const response = realResponse();
    response.revisions = {} as RevisionStore;
    expect(() => readOverviewResponse(response, NOW)).toThrow(/no usable revision store/);
  });

  it('refuses a store whose records are malformed', () => {
    const response = realResponse();
    response.revisions = {
      schemaVersion: 1,
      generatedAt: NOW.toISOString(),
      problems: { '0217': { problemId: '0217' } as never },
    };
    expect(() => readOverviewResponse(response, NOW)).toThrow(/no usable revision store/);
  });

  it('rejects a malformed pending job', () => {
    const response = realResponse();
    const broken = { ...response, pending: { conflicts: 'nope' } };
    expect(() => readOverviewResponse(broken, NOW)).toThrow(/malformed "pending" job/);
  });

  it('accepts a pending job with conflicts', () => {
    const response = realResponse();
    const withConflicts = {
      ...response,
      pending: {
        conflicts: [{ path: 'Array/x/solution.py', state: 'modified', message: 'changed' }],
      },
    };
    const guarded = readOverviewResponse(withConflicts, NOW);
    expect(guarded.pending?.conflicts).toHaveLength(1);
  });

  it('accepts rows-only revisions inside the overview', () => {
    const response = realResponse();
    expect(Array.isArray(response.overview.revisions)).toBe(true);
    expect(() => readOverviewResponse(response, NOW)).not.toThrow();
  });
});
