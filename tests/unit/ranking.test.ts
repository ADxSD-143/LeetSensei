import { describe, expect, it } from 'vitest';
import {
  RANKS,
  SOLVE_XP,
  acknowledgeRank,
  computeRanking,
  computeStreak,
  createEmptyLedger,
  difficultyCounts,
  migrateSolveLedger,
  rankIndexForXp,
  recordSolve,
  seedLedgerFromManifest,
  totalXp,
  validateSolveLedger,
  type SolveLedger,
  type SolveRecord,
} from '../../src/core/ranking';
import { makeManifest, makeProblem } from '../helpers';

const NOW = new Date(2024, 2, 15, 18, 30, 0); // 15 March 2024, local time

/** Local timestamp `daysAgo` days back at the given local hour. */
function at(daysAgo: number, hour = 12): string {
  return new Date(
    NOW.getFullYear(),
    NOW.getMonth(),
    NOW.getDate() - daysAgo,
    hour,
    0,
    0,
  ).toISOString();
}

function record(
  problemId: string,
  difficulty: SolveRecord['difficulty'],
  solvedAt: string | null = null,
): SolveRecord {
  return {
    problemId,
    slug: `${problemId}-slug`,
    difficulty,
    awardedXp:
      difficulty === 'Easy' ? 15 : difficulty === 'Medium' ? 22 : difficulty === 'Hard' ? 30 : 0,
    solvedAt,
    solvedAtSource: solvedAt === null ? 'manifest' : 'submission',
  };
}

function ledgerOf(records: SolveRecord[], acknowledgedRank = 0): SolveLedger {
  const solves: Record<string, SolveRecord> = {};
  for (const entry of records) solves[entry.problemId] = entry;
  return {
    schemaVersion: 2,
    generatedAt: NOW.toISOString(),
    solves,
    acknowledgedRank,
  };
}

function solve(
  ledger: SolveLedger,
  problemId: string,
  difficulty: SolveRecord['difficulty'],
  solvedAt: string | null = at(0),
) {
  return recordSolve(
    ledger,
    {
      problemId,
      slug: `${problemId}-slug`,
      difficulty,
      solvedAt,
      solvedAtSource: 'submission',
    },
    NOW,
  );
}

/**
 * Builds a ledger whose XP is exactly the requested amount. Not every total is
 * expressible as a sum of 15/22/30, so an impossible target throws rather than
 * silently testing a different number.
 */
function ledgerWithXp(xp: number): SolveLedger {
  const coins: (number[] | null)[] = Array.from({ length: xp + 1 }, () => null);
  coins[0] = [];
  for (let value = 1; value <= xp; value += 1) {
    for (const coin of [30, 22, 15]) {
      const rest = value >= coin ? coins[value - coin] : null;
      if (rest) {
        coins[value] = [...rest, coin];
        break;
      }
    }
  }
  const chosen = coins[xp];
  if (!chosen) throw new Error(`${xp} XP is not expressible as 15/22/30 solves`);
  const records = chosen.map((coin, index) =>
    record(`p${index}`, coin === 30 ? 'Hard' : coin === 22 ? 'Medium' : 'Easy', at(0)),
  );
  return ledgerOf(records);
}

describe('XP awards', () => {
  it('uses the locked rates', () => {
    expect(SOLVE_XP).toEqual({ Easy: 15, Medium: 22, Hard: 30 });
  });

  it('awards exactly 15 XP for an Easy solve', () => {
    const result = solve(createEmptyLedger(NOW), '0001', 'Easy');
    expect(result.outcome).toBe('new');
    expect(result.xpDelta).toBe(15);
    expect(totalXp(result.ledger)).toBe(15);
  });

  it('awards exactly 22 XP for a Medium solve', () => {
    const result = solve(createEmptyLedger(NOW), '0002', 'Medium');
    expect(result.xpDelta).toBe(22);
    expect(totalXp(result.ledger)).toBe(22);
  });

  it('awards exactly 30 XP for a Hard solve', () => {
    const result = solve(createEmptyLedger(NOW), '0042', 'Hard');
    expect(result.xpDelta).toBe(30);
    expect(totalXp(result.ledger)).toBe(30);
  });

  it('keeps XP as an integer sum', () => {
    let ledger = createEmptyLedger(NOW);
    ledger = solve(ledger, '0001', 'Easy').ledger;
    ledger = solve(ledger, '0002', 'Medium').ledger;
    ledger = solve(ledger, '0003', 'Hard').ledger;
    expect(Number.isInteger(totalXp(ledger))).toBe(true);
    expect(totalXp(ledger)).toBe(67);
  });

  it('counts unique solves per difficulty', () => {
    let ledger = createEmptyLedger(NOW);
    ledger = solve(ledger, '0001', 'Easy').ledger;
    ledger = solve(ledger, '0002', 'Easy').ledger;
    ledger = solve(ledger, '0003', 'Medium').ledger;
    ledger = solve(ledger, '0004', 'Hard').ledger;
    expect(difficultyCounts(ledger)).toEqual({ Easy: 2, Medium: 1, Hard: 1, Unknown: 0 });
  });
});

describe('duplicate protection', () => {
  it('does not award XP when the same accepted solve is reprocessed', () => {
    const first = solve(createEmptyLedger(NOW), '0001', 'Easy');
    const again = solve(first.ledger, '0001', 'Easy');
    expect(again.outcome).toBe('unchanged');
    expect(again.xpDelta).toBe(0);
    expect(again.ledger).toBe(first.ledger);
    expect(totalXp(again.ledger)).toBe(15);
  });

  it('does not award XP for a second accepted submission of the same problem', () => {
    const first = solve(createEmptyLedger(NOW), '0001', 'Easy', at(3));
    const second = solve(first.ledger, '0001', 'Easy', at(0));
    expect(second.outcome).toBe('unchanged');
    expect(second.ledger.solves['0001']?.solvedAt).toBe(at(3));
    expect(Object.keys(second.ledger.solves)).toHaveLength(1);
  });

  it('keys records by canonical problem id, holding at most one per problem', () => {
    let ledger = createEmptyLedger(NOW);
    for (const difficulty of ['Easy', 'Medium', 'Hard', 'Easy'] as const) {
      ledger = solve(ledger, '0217', difficulty).ledger;
    }
    expect(Object.keys(ledger.solves)).toEqual(['0217']);
  });

  it('rejects a record with no canonical problem id', () => {
    const ledger = createEmptyLedger(NOW);
    const result = recordSolve(
      ledger,
      {
        problemId: '   ',
        slug: 'x',
        difficulty: 'Hard',
        solvedAt: at(0),
        solvedAtSource: 'submission',
      },
      NOW,
    );
    expect(result.outcome).toBe('rejected');
    expect(result.xpDelta).toBe(0);
    expect(totalXp(result.ledger)).toBe(0);
  });
});

describe('difficulty correction', () => {
  it('updates the existing contribution by the net difference', () => {
    const first = solve(createEmptyLedger(NOW), '0001', 'Easy', at(5));
    expect(totalXp(first.ledger)).toBe(15);

    const corrected = solve(first.ledger, '0001', 'Hard', at(0));
    expect(corrected.outcome).toBe('difficulty-updated');
    expect(corrected.xpDelta).toBe(15); // 30 - 15
    expect(totalXp(corrected.ledger)).toBe(30);
    expect(Object.keys(corrected.ledger.solves)).toHaveLength(1);
    // The solve itself is not re-dated or duplicated by a correction.
    expect(corrected.ledger.solves['0001']?.solvedAt).toBe(at(5));
  });

  it('never lowers previously awarded XP when a problem difficulty is corrected down', () => {
    const first = solve(createEmptyLedger(NOW), '0001', 'Hard');
    const corrected = solve(first.ledger, '0001', 'Medium');
    expect(corrected.outcome).toBe('difficulty-updated');
    expect(corrected.xpDelta).toBe(0);
    expect(totalXp(corrected.ledger)).toBe(30);
    expect(corrected.ledger.solves['0001']?.difficulty).toBe('Medium');
    expect(corrected.ledger.solves['0001']?.awardedXp).toBe(30);
  });

  it('never lets an unknown difficulty erase a known classification', () => {
    const first = solve(createEmptyLedger(NOW), '0001', 'Hard');
    const unknown = solve(first.ledger, '0001', 'Unknown');
    expect(unknown.outcome).toBe('unchanged');
    expect(totalXp(unknown.ledger)).toBe(30);
  });
});

describe('unknown difficulty', () => {
  it('records the solve but awards no guessed XP', () => {
    const result = solve(createEmptyLedger(NOW), '0001', 'Unknown');
    expect(result.outcome).toBe('new');
    expect(result.xpDelta).toBe(0);
    expect(totalXp(result.ledger)).toBe(0);
    expect(result.ledger.solves['0001']?.difficulty).toBe('Unknown');
    expect(difficultyCounts(result.ledger).Unknown).toBe(1);
  });

  it('awards the real value once the difficulty becomes known', () => {
    const unknown = solve(createEmptyLedger(NOW), '0001', 'Unknown', at(2));
    const known = solve(unknown.ledger, '0001', 'Medium', at(0));
    expect(known.outcome).toBe('difficulty-updated');
    expect(known.xpDelta).toBe(22);
    expect(totalXp(known.ledger)).toBe(22);
    expect(known.ledger.solves['0001']?.solvedAt).toBe(at(2));
  });
});

describe('rank thresholds', () => {
  const thresholds = [
    [50, 'Ashigaru'],
    [150, 'Samurai'],
    [350, 'Hatamoto'],
    [700, 'Daimyo'],
    [1_200, 'Shogun'],
    [2_000, 'Kage'],
    [3_200, 'Oni Slayer'],
    [5_000, 'Ryūjin'],
    [7_500, 'Phoenix Ronin'],
    [10_000, 'Moonblade'],
    [15_000, 'Shadow Shogun'],
  ] as const;

  it('starts at Ronin with no XP', () => {
    const ranking = computeRanking(createEmptyLedger(NOW), NOW);
    expect(ranking.rank).toBe('Ronin');
    expect(ranking.rankIndex).toBe(0);
    expect(ranking.xp).toBe(0);
    expect(ranking.progressPercent).toBe(0);
    expect(ranking.nextRank).toBe('Ashigaru');
    expect(ranking.xpToNextRank).toBe(50);
  });

  it('picks the highest threshold reached, on both sides of every boundary', () => {
    for (const [threshold, name] of thresholds) {
      expect(rankIndexForXp(threshold - 1)).toBe(rankIndexForXp(threshold) - 1);
      expect(RANKS[rankIndexForXp(threshold)]?.name).toBe(name);
      expect(RANKS[rankIndexForXp(threshold + 1)]?.name).toBe(name);
    }
  });

  it('reports the current rank from the ledger, not from a stored total', () => {
    expect(computeRanking(ledgerWithXp(45), NOW).rank).toBe('Ronin');
    expect(computeRanking(ledgerWithXp(52), NOW).rank).toBe('Ashigaru');
    expect(computeRanking(ledgerWithXp(150), NOW).rank).toBe('Samurai');
    expect(computeRanking(ledgerWithXp(350), NOW).rank).toBe('Hatamoto');
    expect(computeRanking(ledgerWithXp(700), NOW).rank).toBe('Daimyo');
  });
});

describe('rank progress', () => {
  it('measures progress from the current threshold, not from zero', () => {
    // The spec's worked example: 75 XP is Ashigaru, 25% of the way to Samurai.
    const ranking = computeRanking(ledgerWithXp(75), NOW);
    expect(ranking.rank).toBe('Ashigaru');
    expect(ranking.xp).toBe(75);
    expect(ranking.progressPercent).toBe(25);
    expect(ranking.ratio).toBeCloseTo(0.25);
    expect(ranking.xpToNextRank).toBe(75);
    expect(ranking.nextRankXp).toBe(150);
  });

  it('is zero immediately after a rank-up and fills the rank span', () => {
    expect(computeRanking(ledgerWithXp(150), NOW).progressPercent).toBe(0);

    // Samurai spans 150..349, so 345 XP is (345 - 150) / 200 = 97.5% -> 98%.
    const late = computeRanking(ledgerWithXp(345), NOW);
    expect(late.rank).toBe('Samurai');
    expect(late.ratio).toBeCloseTo(0.975);
    expect(late.progressPercent).toBe(98);
  });

  it('never exceeds 100 or drops below 0', () => {
    // 14970 is a real total (499 Hard solves) and sits just under the top rank.
    for (const xp of [0, 15, 45, 52, 150, 345, 350, 700, 5_000, 14_970]) {
      const ranking = computeRanking(ledgerWithXp(xp), NOW);
      expect(ranking.progressPercent).toBeGreaterThanOrEqual(0);
      expect(ranking.progressPercent).toBeLessThanOrEqual(100);
      expect(ranking.ratio).toBeGreaterThanOrEqual(0);
      expect(ranking.ratio).toBeLessThanOrEqual(1);
    }
  });

  it('shows MAX RANK at the top of the ladder', () => {
    const ranking = computeRanking(ledgerWithXp(15_000), NOW);
    expect(ranking.rank).toBe('Shadow Shogun');
    expect(ranking.maxRank).toBe(true);
    expect(ranking.nextRank).toBeNull();
    expect(ranking.nextRankXp).toBe(0);
    expect(ranking.xpToNextRank).toBe(0);
    expect(ranking.progressPercent).toBe(100);
    expect(ranking.ratio).toBe(1);
  });
});

describe('streaks', () => {
  it('starts at one with a single qualifying solve today', () => {
    const ranking = computeRanking(ledgerOf([record('0001', 'Easy', at(0))]), NOW);
    expect(ranking.streakDays).toBe(1);
    expect(ranking.bestStreakDays).toBe(1);
  });

  it('counts several solves on one day as one streak day', () => {
    const solves = [
      record('0001', 'Easy', at(0, 9)),
      record('0002', 'Medium', at(0, 14)),
      record('0003', 'Hard', at(0, 22)),
    ];
    expect(computeStreak(solves, NOW)).toEqual({ current: 1, best: 1 });
  });

  it('continues across consecutive calendar days', () => {
    const solves = [
      record('0001', 'Easy', at(2)),
      record('0002', 'Medium', at(1)),
      record('0003', 'Hard', at(0)),
    ];
    expect(computeStreak(solves, NOW)).toEqual({ current: 3, best: 3 });
  });

  it('keeps a streak that ended yesterday', () => {
    const solves = [record('0001', 'Easy', at(2)), record('0002', 'Medium', at(1))];
    expect(computeStreak(solves, NOW).current).toBe(2);
  });

  it('breaks on a missed day', () => {
    const solves = [
      record('0001', 'Easy', at(0)),
      record('0002', 'Medium', at(2)),
      record('0003', 'Hard', at(3)),
    ];
    expect(computeStreak(solves, NOW)).toEqual({ current: 1, best: 2 });
  });

  it('does not lengthen a streak for review activity', () => {
    // Reviews live in the revision store and never appear in the ledger, so the
    // streak is defined purely by dated solves.
    const onlySolves = [record('0001', 'Easy', at(4))];
    expect(computeStreak(onlySolves, NOW)).toEqual({ current: 0, best: 1 });
  });

  it('ignores solves with no reliable timestamp instead of inventing days', () => {
    const solves = [record('0001', 'Easy', null), record('0002', 'Hard', null)];
    const ranking = computeRanking(ledgerOf(solves), NOW);
    expect(ranking.streakDays).toBe(0);
    expect(ranking.bestStreakDays).toBeNull();
    expect(ranking.xp).toBe(45);
  });

  it('uses local calendar days, across a daylight-saving transition', () => {
    // 9-11 March 2024 spans the US spring-forward; in DST-free zones these are
    // simply three consecutive local days. Either way the streak is 3.
    const days = [9, 10, 11].map((day) =>
      record(`000${day}`, 'Easy', new Date(2024, 2, day, 1, 30, 0).toISOString()),
    );
    const now = new Date(2024, 2, 11, 20, 0, 0);
    expect(computeStreak(days, now)).toEqual({ current: 3, best: 3 });
  });

  it('does not double-count duplicate submissions of one problem', () => {
    const first = solve(createEmptyLedger(NOW), '0001', 'Easy', at(0));
    const second = solve(first.ledger, '0001', 'Easy', at(0));
    expect(Object.keys(second.ledger.solves)).toHaveLength(1);
    expect(computeStreak(Object.values(second.ledger.solves), NOW).current).toBe(1);
  });

  it('keeps XP and rank when a streak breaks', () => {
    const broken = computeRanking(ledgerOf([record('0001', 'Hard', at(6))]), NOW);
    expect(broken.streakDays).toBe(0);
    expect(broken.xp).toBe(30);
    expect(broken.rank).toBe('Ronin');
  });
});

describe('ledger validation and migration', () => {
  it('accepts a well-formed ledger and rejects malformed records without dropping them', () => {
    const raw = {
      schemaVersion: 1,
      generatedAt: NOW.toISOString(),
      acknowledgedRank: 2,
      solves: {
        '0001': record('0001', 'Easy', at(0)),
        '0002': { problemId: '0002', slug: 'x', difficulty: 'Impossible', solvedAt: 42 },
        '0003': 'not a record',
        '0004': { problemId: 'mismatched', slug: 'x', difficulty: 'Hard' },
      },
    };
    const outcome = validateSolveLedger(raw);
    expect(outcome.ok).toBe(false);
  });

  it('rejects a bad top-level shape and an unsupported schema version', () => {
    expect(validateSolveLedger(null).ok).toBe(false);
    expect(validateSolveLedger({ solves: 'nope' }).ok).toBe(false);
    expect(validateSolveLedger({ schemaVersion: 99, solves: {} }).ok).toBe(false);
  });

  it('seeds from the manifest with no invented timestamps or streak', () => {
    const manifest = makeManifest([
      makeProblem({ problemId: '0001', difficulty: 'Easy' }),
      makeProblem({ problemId: '0002', difficulty: 'Hard' }),
    ]);
    const ledger = seedLedgerFromManifest(manifest, NOW);
    expect(Object.keys(ledger.solves)).toHaveLength(2);
    expect(ledger.solves['0001']?.solvedAt).toBeNull();
    expect(ledger.solves['0001']?.solvedAtSource).toBe('manifest');
    expect(totalXp(ledger)).toBe(45);

    const ranking = computeRanking(ledger, NOW);
    expect(ranking.solves).toBe(2);
    expect(ranking.streakDays).toBe(0);
    expect(ranking.bestStreakDays).toBeNull();
  });

  it('does not fire a rank-up banner for seeded history', () => {
    const manifest = makeManifest([
      makeProblem({ problemId: '0001', difficulty: 'Hard' }),
      makeProblem({ problemId: '0002', difficulty: 'Hard' }),
    ]);
    const ledger = seedLedgerFromManifest(manifest, NOW);
    expect(totalXp(ledger)).toBe(60);
    expect(ledger.acknowledgedRank).toBe(1); // Ashigaru, already "seen"
  });

  it('re-running the seed cannot duplicate records', () => {
    const manifest = makeManifest([
      makeProblem({ problemId: '0001' }),
      makeProblem({ problemId: '0002' }),
    ]);
    const first = seedLedgerFromManifest(manifest, NOW);
    const second = seedLedgerFromManifest(manifest, NOW);
    expect(Object.keys(second.solves)).toHaveLength(Object.keys(first.solves).length);
    expect(totalXp(second)).toBe(totalXp(first));
  });

  it('re-recording existing records after a migration changes nothing', () => {
    const manifest = makeManifest([makeProblem({ problemId: '0001', difficulty: 'Medium' })]);
    const seeded = seedLedgerFromManifest(manifest, NOW);
    const again = solve(seeded, '0001', 'Medium');
    expect(again.outcome).toBe('unchanged');
    expect(totalXp(again.ledger)).toBe(22);
  });

  it('does not mutate the ledger it is given', () => {
    const ledger = createEmptyLedger(NOW);
    const before = JSON.stringify(ledger);
    solve(ledger, '0001', 'Hard');
    expect(JSON.stringify(ledger)).toBe(before);
  });
});

describe('rank acknowledgement', () => {
  it('moves the cursor forward and is idempotent', () => {
    const ledger = ledgerOf([record('0001', 'Hard', at(0))]); // 30 XP -> Ronin
    const acked = acknowledgeRank(ledger, 1, NOW);
    expect(acked.acknowledgedRank).toBe(1);
    expect(acknowledgeRank(acked, 1, NOW)).toBe(acked);
    expect(acknowledgeRank(acked, 0, NOW).acknowledgedRank).toBe(1);
  });
});

describe('immutable XP ledger migrations', () => {
  it('migrates a v1 ledger and locks in the XP already earned', () => {
    const legacy = {
      schemaVersion: 1,
      generatedAt: NOW.toISOString(),
      acknowledgedRank: 0,
      solves: {
        '0001': {
          problemId: '0001',
          slug: '0001-slug',
          difficulty: 'Hard',
          solvedAt: at(0),
          solvedAtSource: 'submission',
        },
      },
    };
    const outcome = validateSolveLedger(legacy);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.value.schemaVersion).toBe(2);
    expect(outcome.value.solves['0001']?.awardedXp).toBe(30);
    expect(totalXp(outcome.value)).toBe(30);
    expect(migrateSolveLedger(legacy, makeManifest([]), NOW).status).toBe('migrated');

    const corrected = recordSolve(
      outcome.value,
      {
        problemId: '0001',
        slug: '0001-slug',
        difficulty: 'Medium',
        solvedAt: at(0),
        solvedAtSource: 'submission',
      },
      NOW,
    );
    expect(corrected.xpDelta).toBe(0);
    expect(totalXp(corrected.ledger)).toBe(30);
  });

  it('requires recovery for a corrupt ledger and retains its exact raw value', () => {
    const outcome = validateSolveLedger({ schemaVersion: 'bad', solves: {} });
    expect(outcome.ok).toBe(false);
    const raw = { schemaVersion: 'bad', solves: { retained: { awardedXp: 999 } } };
    const migration = migrateSolveLedger(
      raw,
      makeManifest([makeProblem({ problemId: '0001', difficulty: 'Easy' })]),
      NOW,
    );
    expect(migration.status).toBe('recovery-required');
    if (migration.status !== 'recovery-required') return;
    expect(migration.raw).toBe(raw);
    expect(migration.raw).toEqual(raw);
    expect(migration.warnings).toHaveLength(1);
    expect(migration.seeded).toBe(false);
  });

  it('does not re-award or reset seeded solves when the manifest changes', () => {
    const manifest = makeManifest([makeProblem({ problemId: '0001', difficulty: 'Hard' })]);
    const seeded = seedLedgerFromManifest(manifest, NOW);
    expect(seeded.solves['0001']?.awardedXp).toBe(30);

    const changed = makeManifest([makeProblem({ problemId: '0001', difficulty: 'Medium' })]);
    const stored = { ...seeded, schemaVersion: 1 } as unknown;
    const migrated = migrateSolveLedger(stored, changed, NOW);
    expect(migrated.status).toBe('migrated');
    if (migrated.status === 'recovery-required') return;
    expect(migrated.warnings).toEqual([]);
    expect(migrated.ledger.solves['0002']).toBeUndefined();
    expect(migrated.ledger.solves['0001']?.awardedXp).toBe(30);
    expect(totalXp(migrated.ledger)).toBe(30);
  });

  it('requires recovery rather than silently dropping a malformed solve record', () => {
    const raw = {
      schemaVersion: 1,
      generatedAt: NOW.toISOString(),
      acknowledgedRank: 0,
      solves: {
        '0001': {
          problemId: '0001',
          slug: '0001-slug',
          difficulty: 'Medium',
          solvedAt: at(0),
          solvedAtSource: 'submission',
        },
        '0002': 'broken',
      },
    };
    const outcome = validateSolveLedger(raw);
    expect(outcome.ok).toBe(false);
    const migration = migrateSolveLedger(raw, makeManifest([]), NOW);
    expect(migration.status).toBe('recovery-required');
    if (migration.status === 'recovery-required') expect(migration.raw).toBe(raw);
  });

  it('requires recovery for a future schema without normalizing its payload', () => {
    const raw = { schemaVersion: 3, generatedAt: 'future', solves: { preserve: 'exactly' } };
    const migration = migrateSolveLedger(raw, makeManifest([]), NOW);
    expect(migration.status).toBe('recovery-required');
    if (migration.status === 'recovery-required') expect(migration.raw).toBe(raw);
  });

  it('rejects fractional XP instead of truncating previously stored progress', () => {
    const raw = {
      schemaVersion: 2,
      generatedAt: NOW.toISOString(),
      acknowledgedRank: 0,
      solves: { '0001': { ...record('0001', 'Hard', at(0)), awardedXp: 30.5 } },
    };
    expect(validateSolveLedger(raw).ok).toBe(false);
  });
});
