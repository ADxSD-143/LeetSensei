import type { Difficulty } from './model';
import type { Manifest } from './manifest';
import { isRecord, type ValidationResult } from '../shared/validation';

/**
 * LeetSensei Ranking System v1.0.
 *
 * Lifetime XP is a *derived* value: it is the sum of the XP contributions of the
 * solve ledger, one record per canonical problem. Nothing stores a mutable total,
 * so the rank, the progress bar, the difficulty breakdown and the streak can
 * never disagree with the solves that produced them.
 *
 * Only a reliably detected *accepted solve* creates a ledger record. Reviewing a
 * problem, syncing it, or having it in the repository does not.
 */

/** XP awarded for a solve, by the problem's current difficulty. */
export const SOLVE_XP: Record<Exclude<Difficulty, 'Unknown'>, number> = {
  Easy: 15,
  Medium: 22,
  Hard: 30,
};

export interface Rank {
  name: string;
  /** Cumulative lifetime XP at which this rank starts. */
  minXp: number;
}

/** Locked rank ladder. The highest threshold reached is the current rank. */
export const RANKS: readonly Rank[] = [
  { name: 'Ronin', minXp: 0 },
  { name: 'Ashigaru', minXp: 50 },
  { name: 'Samurai', minXp: 150 },
  { name: 'Hatamoto', minXp: 350 },
  { name: 'Daimyo', minXp: 700 },
  { name: 'Shogun', minXp: 1_200 },
  { name: 'Kage', minXp: 2_000 },
  { name: 'Oni Slayer', minXp: 3_200 },
  { name: 'Ryūjin', minXp: 5_000 },
  { name: 'Phoenix Ronin', minXp: 7_500 },
  { name: 'Moonblade', minXp: 10_000 },
  { name: 'Shadow Shogun', minXp: 15_000 },
];

export type RankName = (typeof RANKS)[number]['name'];

export const SOLVE_LEDGER_SCHEMA_VERSION = 2;
const SUPPORTED_LEDGER_VERSIONS: readonly number[] = [1, 2];

/** Where a record's timestamp came from. `manifest` means: solved, date unknown. */
export type SolveTimestampSource = 'submission' | 'manifest';

export interface SolveRecord {
  /** Canonical problem id, as used by the manifest and the revision store. */
  problemId: string;
  slug: string;
  /** Current difficulty classification. `Unknown` is explicit, never guessed. */
  difficulty: Difficulty;
  /**
   * XP awarded for this solve. Recorded once and never reduced by later
   * difficulty changes, so historical XP cannot silently shrink.
   */
  awardedXp: number;
  /** When the accepted solve happened, or null when no reliable timestamp exists. */
  solvedAt: string | null;
  solvedAtSource: SolveTimestampSource;
}

export interface SolveLedger {
  schemaVersion: number;
  generatedAt: string;
  /** Canonical problem id -> its single accepted-solve record. */
  solves: Record<string, SolveRecord>;
  /**
   * Highest rank index the user has already been shown a rank-up for. This is a
   * notification cursor, not a statistic: it never feeds XP or rank.
   */
  acknowledgedRank: number;
}

export function createEmptyLedger(now: Date): SolveLedger {
  return {
    schemaVersion: SOLVE_LEDGER_SCHEMA_VERSION,
    generatedAt: now.toISOString(),
    solves: {},
    acknowledgedRank: 0,
  };
}

/** XP for a solve at this difficulty. Unknown earns nothing - never a guess. */
export function xpForDifficulty(difficulty: Difficulty): number {
  return difficulty === 'Unknown' ? 0 : SOLVE_XP[difficulty];
}

function awardedXpOf(record: SolveRecord): number {
  return typeof record.awardedXp === 'number' &&
    Number.isFinite(record.awardedXp) &&
    Number.isInteger(record.awardedXp) &&
    record.awardedXp >= 0
    ? record.awardedXp
    : xpForDifficulty(record.difficulty);
}

export function totalXp(ledger: SolveLedger): number {
  let xp = 0;
  for (const record of Object.values(ledger.solves)) xp += awardedXpOf(record);
  return xp;
}

export interface DifficultyCounts {
  Easy: number;
  Medium: number;
  Hard: number;
  Unknown: number;
}

export function difficultyCounts(ledger: SolveLedger): DifficultyCounts {
  const counts: DifficultyCounts = { Easy: 0, Medium: 0, Hard: 0, Unknown: 0 };
  for (const record of Object.values(ledger.solves)) counts[record.difficulty] += 1;
  return counts;
}

export type RecordOutcome = 'new' | 'difficulty-updated' | 'unchanged' | 'rejected';

export interface RecordSolveInput {
  problemId: string;
  slug: string;
  difficulty: Difficulty;
  solvedAt: string | null;
  solvedAtSource: SolveTimestampSource;
}

export interface RecordSolveResult {
  ledger: SolveLedger;
  outcome: RecordOutcome;
  /** Net XP change, so callers can report the effect without recomputing. */
  xpDelta: number;
}

/**
 * Records an accepted solve, at most once per canonical problem.
 *
 * - A new problem inserts one record and earns its difficulty's XP.
 * - Re-processing the same solve, or a second accepted submission for a problem
 *   already in the ledger, changes nothing (`unchanged`, delta 0).
 * - A genuine difficulty correction rewrites the existing record's
 *   classification without reducing previously awarded XP. A known difficulty
 *   promoted from an earlier `Unknown` awards the difference once; a later
 *   reduction (Hard -> Medium) leaves lifetime XP unchanged.
 * - An unknown difficulty never overwrites a known one and never earns XP.
 *
 * The ledger is immutable: a new object is returned and the input is untouched.
 */
export function recordSolve(
  ledger: SolveLedger,
  input: RecordSolveInput,
  now: Date,
): RecordSolveResult {
  const problemId = input.problemId.trim();
  if (problemId === '') {
    return { ledger, outcome: 'rejected', xpDelta: 0 };
  }

  const existing = ledger.solves[problemId];
  if (existing === undefined) {
    const record: SolveRecord = {
      problemId,
      slug: input.slug,
      difficulty: input.difficulty,
      awardedXp: xpForDifficulty(input.difficulty),
      solvedAt: input.solvedAt,
      solvedAtSource: input.solvedAtSource,
    };
    return {
      ledger: {
        ...ledger,
        generatedAt: now.toISOString(),
        solves: { ...ledger.solves, [problemId]: record },
      },
      outcome: 'new',
      xpDelta: record.awardedXp,
    };
  }

  if (input.difficulty === 'Unknown' || input.difficulty === existing.difficulty) {
    // Nothing to correct. In particular, an unknown difficulty must not erase a
    // known classification and silently delete the XP it earned.
    return { ledger, outcome: 'unchanged', xpDelta: 0 };
  }

  const previousXp = awardedXpOf(existing);
  const nextXp = Math.max(previousXp, xpForDifficulty(input.difficulty));
  const corrected: SolveRecord = {
    ...existing,
    difficulty: input.difficulty,
    awardedXp: nextXp,
  };
  return {
    ledger: {
      ...ledger,
      generatedAt: now.toISOString(),
      solves: { ...ledger.solves, [problemId]: corrected },
    },
    outcome: 'difficulty-updated',
    xpDelta: nextXp - previousXp,
  };
}

/** Index of the highest rank whose threshold the XP has reached. */
export function rankIndexForXp(xp: number): number {
  let index = 0;
  for (let cursor = 0; cursor < RANKS.length; cursor += 1) {
    const candidate = RANKS[cursor];
    if (candidate && xp >= candidate.minXp) index = cursor;
  }
  return index;
}

export interface RankingSummary {
  /** Lifetime XP, an integer. */
  xp: number;
  rank: string;
  /** 0-based position in the ladder. */
  rankIndex: number;
  /** 1-based, for display. */
  level: number;
  maxRank: boolean;
  nextRank: string | null;
  /** Threshold of the next rank (0 at the top rank). */
  nextRankXp: number;
  xpToNextRank: number;
  /** Progress *within the current rank*, 0-100. */
  progressPercent: number;
  /** The same value as 0-1, for ring/meter geometry. */
  ratio: number;
  solves: number;
  byDifficulty: DifficultyCounts;
  /** Consecutive local days with at least one new solve. */
  streakDays: number;
  /** Longest recorded run, or null when no timestamped solve exists. */
  bestStreakDays: number | null;
  lastSolveAt: string | null;
}

const FALLBACK_RANK: Rank = { name: 'Ronin', minXp: 0 };

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Local calendar day, so a streak matches what the user sees on their clock. */
export function localDayKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function shiftDays(date: Date, delta: number): Date {
  // Built from calendar parts, so DST transitions cannot skip or repeat a day.
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + delta);
}

/** Days on which at least one new solve was recorded. Untimestamped solves are ignored. */
export function solveDays(solves: readonly SolveRecord[]): Set<string> {
  const days = new Set<string>();
  for (const solve of solves) {
    if (solve.solvedAt === null) continue;
    const parsed = new Date(solve.solvedAt);
    if (Number.isNaN(parsed.getTime())) continue;
    days.add(localDayKey(parsed));
  }
  return days;
}

export interface StreakSummary {
  current: number;
  best: number | null;
}

/**
 * Current streak: consecutive days with a new solve, ending today or yesterday
 * (a streak that ended yesterday has not been broken yet today).
 * Best streak: the longest run in the recorded days; null when the ledger holds
 * no reliable timestamp, so nothing is ever fabricated.
 */
export function computeStreak(solves: readonly SolveRecord[], now: Date): StreakSummary {
  const days = solveDays(solves);
  if (days.size === 0) return { current: 0, best: null };

  let cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!days.has(localDayKey(cursor))) {
    cursor = shiftDays(cursor, -1);
    if (!days.has(localDayKey(cursor))) {
      return { current: 0, best: longestRun(days) };
    }
  }

  let current = 0;
  while (days.has(localDayKey(cursor))) {
    current += 1;
    cursor = shiftDays(cursor, -1);
  }
  return { current, best: longestRun(days) };
}

function longestRun(days: Set<string>): number {
  const sorted = [...days].sort();
  let best = 0;
  let run = 0;
  let previous: Date | null = null;
  for (const key of sorted) {
    const [year, month, day] = key.split('-').map((part) => Number.parseInt(part, 10));
    const date = new Date(year ?? 0, (month ?? 1) - 1, day ?? 1);
    if (previous !== null && localDayKey(shiftDays(previous, 1)) === key) run += 1;
    else run = 1;
    previous = date;
    if (run > best) best = run;
  }
  return best;
}

export function computeRanking(ledger: SolveLedger, now: Date): RankingSummary {
  const solves = Object.values(ledger.solves);
  const xp = totalXp(ledger);
  const rankIndex = rankIndexForXp(xp);
  const rank = RANKS[rankIndex] ?? FALLBACK_RANK;
  const next = RANKS[rankIndex + 1] ?? null;

  const span = next === null ? 0 : next.minXp - rank.minXp;
  const earned = Math.max(0, xp - rank.minXp);
  // Progress is measured from the current threshold, not from zero.
  const ratio = next === null ? 1 : Math.min(1, Math.max(0, earned / span));
  const progressPercent = Math.round(ratio * 100);

  const streak = computeStreak(solves, now);
  let lastSolveAt: string | null = null;
  for (const solve of solves) {
    if (solve.solvedAt === null) continue;
    if (lastSolveAt === null || solve.solvedAt > lastSolveAt) lastSolveAt = solve.solvedAt;
  }

  return {
    xp,
    rank: rank.name,
    rankIndex,
    level: rankIndex + 1,
    maxRank: next === null,
    nextRank: next?.name ?? null,
    nextRankXp: next?.minXp ?? 0,
    xpToNextRank: next === null ? 0 : Math.max(0, next.minXp - xp),
    progressPercent,
    ratio,
    solves: solves.length,
    byDifficulty: difficultyCounts(ledger),
    streakDays: streak.current,
    bestStreakDays: streak.best,
    lastSolveAt,
  };
}

/** Moves the notification cursor forward. It never moves backwards. */
export function acknowledgeRank(ledger: SolveLedger, rankIndex: number, now: Date): SolveLedger {
  const target = Math.max(ledger.acknowledgedRank, Math.max(0, Math.trunc(rankIndex)));
  if (target === ledger.acknowledgedRank) return ledger;
  return { ...ledger, generatedAt: now.toISOString(), acknowledgedRank: target };
}

const DIFFICULTIES: readonly Difficulty[] = ['Easy', 'Medium', 'Hard', 'Unknown'];

function readDifficulty(value: unknown): Difficulty | null {
  return typeof value === 'string' && (DIFFICULTIES as readonly string[]).includes(value)
    ? (value as Difficulty)
    : null;
}

/** Validates the complete stored ledger without silently dropping solve data. */
export function validateSolveLedger(value: unknown): ValidationResult<SolveLedger> {
  if (!isRecord(value)) return { ok: false, errors: ['The solve ledger is not an object.'] };
  const sourceVersion = value.schemaVersion === undefined ? 1 : value.schemaVersion;
  if (
    typeof sourceVersion !== 'number' ||
    !Number.isInteger(sourceVersion) ||
    !SUPPORTED_LEDGER_VERSIONS.includes(sourceVersion)
  ) {
    return {
      ok: false,
      errors: [`Unsupported solve ledger schema version: ${String(sourceVersion)}.`],
    };
  }
  if (!isRecord(value.solves)) {
    return { ok: false, errors: ['The solve ledger has no solve records.'] };
  }

  const solves: Record<string, SolveRecord> = {};
  for (const [key, raw] of Object.entries(value.solves)) {
    if (!isRecord(raw)) {
      return { ok: false, errors: [`Solve record ${key} is not an object.`] };
    }
    const problemId = typeof raw.problemId === 'string' ? raw.problemId : '';
    if (problemId === '' || problemId !== key) {
      return { ok: false, errors: [`Solve record ${key} has a mismatched problem id.`] };
    }
    const difficulty = readDifficulty(raw.difficulty);
    if (difficulty === null) {
      return { ok: false, errors: [`Solve record ${key} has an invalid difficulty.`] };
    }
    if (typeof raw.slug !== 'string' || raw.slug === '') {
      return { ok: false, errors: [`Solve record ${key} has an invalid slug.`] };
    }
    const rawAwarded = raw.awardedXp;
    if (sourceVersion === SOLVE_LEDGER_SCHEMA_VERSION && rawAwarded === undefined) {
      return { ok: false, errors: [`Solve record ${key} is missing awarded XP.`] };
    }
    if (
      rawAwarded !== undefined &&
      (typeof rawAwarded !== 'number' ||
        !Number.isFinite(rawAwarded) ||
        !Number.isInteger(rawAwarded) ||
        rawAwarded < 0)
    ) {
      return { ok: false, errors: [`Solve record ${key} has invalid awarded XP.`] };
    }
    if (
      raw.solvedAt !== null &&
      (typeof raw.solvedAt !== 'string' || Number.isNaN(new Date(raw.solvedAt).getTime()))
    ) {
      return { ok: false, errors: [`Solve record ${key} has an invalid solve timestamp.`] };
    }
    if (raw.solvedAt === undefined) {
      return { ok: false, errors: [`Solve record ${key} is missing its solve timestamp.`] };
    }
    if (raw.solvedAtSource !== 'submission' && raw.solvedAtSource !== 'manifest') {
      return { ok: false, errors: [`Solve record ${key} has an invalid timestamp source.`] };
    }
    solves[problemId] = {
      problemId,
      slug: raw.slug,
      difficulty,
      awardedXp: rawAwarded === undefined ? xpForDifficulty(difficulty) : rawAwarded,
      solvedAt: raw.solvedAt,
      solvedAtSource: raw.solvedAtSource,
    };
  }

  const acknowledgedRank =
    typeof value.acknowledgedRank === 'number' &&
    Number.isFinite(value.acknowledgedRank) &&
    Number.isInteger(value.acknowledgedRank) &&
    value.acknowledgedRank >= 0
      ? value.acknowledgedRank
      : 0;

  return {
    ok: true,
    value: {
      schemaVersion: SOLVE_LEDGER_SCHEMA_VERSION,
      generatedAt:
        typeof value.generatedAt === 'string' ? value.generatedAt : new Date(0).toISOString(),
      solves,
      acknowledgedRank,
    },
  };
}

/**
 * Seeds a ledger from the manifest.
 *
 * A manifest entry is LeetSensei's own record that an *accepted* submission was
 * synced for that problem, so the solve and its difficulty are trustworthy. Its
 * `updatedAt` is a sync time, not necessarily the solve time, so no timestamp is
 * invented: those records are "solved, date unknown" and therefore never
 * contribute to a streak. The notification cursor starts at the seeded rank, so
 * historical solves never fire a rank-up banner.
 */
export function seedLedgerFromManifest(manifest: Manifest, now: Date): SolveLedger {
  const solves: Record<string, SolveRecord> = {};
  for (const [problemId, problem] of Object.entries(manifest.problems)) {
    const difficulty = readDifficulty(problem.difficulty) ?? 'Unknown';
    solves[problemId] = {
      problemId,
      slug: problem.slug,
      difficulty,
      awardedXp: xpForDifficulty(difficulty),
      solvedAt: null,
      solvedAtSource: 'manifest',
    };
  }
  const ledger: SolveLedger = {
    schemaVersion: SOLVE_LEDGER_SCHEMA_VERSION,
    generatedAt: now.toISOString(),
    solves,
    acknowledgedRank: 0,
  };
  return { ...ledger, acknowledgedRank: rankIndexForXp(totalXp(ledger)) };
}

export type LedgerMigration =
  | {
      status: 'valid' | 'migrated';
      ledger: SolveLedger;
      warnings: string[];
      /** True when the ledger was built from the manifest rather than loaded. */
      seeded: boolean;
    }
  | {
      status: 'recovery-required';
      raw: unknown;
      reason: string;
      warnings: string[];
      seeded: false;
    };

/*
 * Loads stored ledger data, seeding from the manifest the first time only.
 * Invalid data is returned verbatim for recovery; callers must not use a
 * replacement ledger or persist over it.
 */
export function migrateSolveLedger(value: unknown, manifest: Manifest, now: Date): LedgerMigration {
  if (value === undefined) {
    return {
      status: 'migrated',
      ledger: seedLedgerFromManifest(manifest, now),
      warnings: [],
      seeded: true,
    };
  }
  const outcome = validateSolveLedger(value);
  if (!outcome.ok) {
    const reason = outcome.errors[0] ?? 'Unknown ledger validation error.';
    return {
      status: 'recovery-required',
      raw: value,
      reason,
      warnings: [`Stored solve ledger requires recovery: ${reason}`],
      seeded: false,
    };
  }
  return {
    status:
      isRecord(value) && value.schemaVersion === SOLVE_LEDGER_SCHEMA_VERSION ? 'valid' : 'migrated',
    ledger: outcome.value,
    warnings: [],
    seeded: false,
  };
}
