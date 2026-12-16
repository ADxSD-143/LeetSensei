import type { Overview } from '../background/overview';
import type { SolveLedger } from '../core/ranking';
import { computeRanking, validateSolveLedger } from '../core/ranking';
import type { RevisionStore } from '../core/revisions';
import type { PendingJob } from '../storage/repository';
import { isRecord } from '../shared/validation';

/**
 * Runtime validation for the `data/overview` response.
 *
 * The UI used to cast that response straight to a type. That hides a real
 * failure mode: an extension page and the background are separate bundles, and a
 * Manifest V3 service worker keeps the code it was started with until the
 * extension is reloaded. Reloading the dashboard tab alone therefore pairs a new
 * page with an older background, and any field the page expects but the older
 * background never sent arrives as `undefined` — which crashed the dashboard on
 * `overview.progress.streakDays`.
 *
 * Two things happen here instead of a crash:
 *   1. The ranking is *derived* when the producer omitted it. That is safe
 *      because XP, rank and streak are a pure projection of the solve ledger
 *      (see `src/core/ranking.ts`); nothing is invented.
 *   2. Anything else that does not match the contract raises a diagnostic that
 *      names the missing field and the action that fixes it.
 */

export class IncompatibleOverviewError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IncompatibleOverviewError';
  }
}

export interface GuardedOverviewResponse {
  overview: Overview;
  pending: PendingJob | null;
  revisions: RevisionStore;
  ledger: SolveLedger;
  /**
   * True when the response carried no usable `progress` and it was recomputed
   * from the solve ledger. The caller should tell the user to reload the
   * extension, because the background is older than the page.
   */
  recoveredProgress: boolean;
}

export const STALE_BUILD_HINT =
  'The dashboard and the extension background are running different builds. ' +
  'Reload LeetSensei from your extensions page (brave://extensions or chrome://extensions), then reopen the dashboard.';

/** Fields the dashboard reads directly from the overview. */
const REQUIRED_OVERVIEW_KEYS = [
  'connected',
  'status',
  'schedule',
  'problems',
  'revisions',
  'settings',
] as const;

/** Every numeric field of `RankingSummary` that the dashboard renders. */
const REQUIRED_PROGRESS_NUMBERS = [
  'xp',
  'rankIndex',
  'level',
  'nextRankXp',
  'xpToNextRank',
  'progressPercent',
  'ratio',
  'solves',
  'streakDays',
] as const;

const DIFFICULTY_KEYS = ['Easy', 'Medium', 'Hard', 'Unknown'] as const;

function usableProgress(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (typeof value.rank !== 'string') return false;
  if (typeof value.maxRank !== 'boolean') return false;
  if (value.nextRank !== null && typeof value.nextRank !== 'string') return false;
  if (value.bestStreakDays !== null && typeof value.bestStreakDays !== 'number') return false;
  if (value.lastSolveAt !== null && typeof value.lastSolveAt !== 'string') return false;
  const byDifficulty = value.byDifficulty;
  if (!isRecord(byDifficulty)) return false;
  if (!DIFFICULTY_KEYS.every((key) => typeof byDifficulty[key] === 'number')) return false;
  return REQUIRED_PROGRESS_NUMBERS.every((key) => typeof value[key] === 'number');
}

function usableStore(value: unknown): value is RevisionStore {
  if (!isRecord(value) || !isRecord(value.problems)) return false;
  // The journal panel walks every record's history, so a malformed record has to
  // be caught here rather than throwing from the middle of rendering.
  return Object.values(value.problems).every(
    (record) => isRecord(record) && Array.isArray(record.history),
  );
}

export function readOverviewResponse(value: unknown, now: Date): GuardedOverviewResponse {
  if (!isRecord(value)) {
    throw new IncompatibleOverviewError(
      `The background worker did not return an overview object. ${STALE_BUILD_HINT}`,
    );
  }

  const rawOverview = value.overview;
  if (!isRecord(rawOverview)) {
    throw new IncompatibleOverviewError(
      `The overview response has no "overview". ${STALE_BUILD_HINT}`,
    );
  }

  const missing = REQUIRED_OVERVIEW_KEYS.filter((key) => rawOverview[key] === undefined);
  if (missing.length > 0) {
    throw new IncompatibleOverviewError(
      `The overview response is missing ${missing.map((key) => `"${key}"`).join(', ')}. ${STALE_BUILD_HINT}`,
    );
  }
  if (!Array.isArray(rawOverview.problems) || !Array.isArray(rawOverview.revisions)) {
    throw new IncompatibleOverviewError(
      `The overview response has malformed "problems" or "revisions" rows. ${STALE_BUILD_HINT}`,
    );
  }

  const revisions = value.revisions;
  if (!usableStore(revisions)) {
    throw new IncompatibleOverviewError(
      `The overview response has no usable revision store. ${STALE_BUILD_HINT}`,
    );
  }

  const ledgerCheck = validateSolveLedger(value.ledger);
  if (!ledgerCheck.ok) {
    throw new IncompatibleOverviewError(
      `The overview response has no usable solve ledger. ${STALE_BUILD_HINT}`,
    );
  }
  const ledger = ledgerCheck.value;

  const pending = value.pending ?? null;
  if (pending !== null && (!isRecord(pending) || !Array.isArray(pending.conflicts))) {
    throw new IncompatibleOverviewError(
      `The overview response has a malformed "pending" job. ${STALE_BUILD_HINT}`,
    );
  }

  const recoveredProgress = !usableProgress(rawOverview.progress);
  // Spread rather than assign: the caller keeps the object it was given. The
  // rank-up notice is suppressed on a recovery path, because the derived rank is
  // not a transition the page can vouch for.
  const overview: Overview = recoveredProgress
    ? {
        ...(rawOverview as unknown as Overview),
        progress: computeRanking(ledger, now),
        rankUp: null,
      }
    : (rawOverview as unknown as Overview);

  return {
    overview,
    pending: pending as PendingJob | null,
    revisions,
    ledger,
    recoveredProgress,
  };
}
