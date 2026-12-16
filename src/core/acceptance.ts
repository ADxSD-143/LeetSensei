/** Validation for LeetCode's optional acceptance-rate metadata (percent, 0-100). */

export const ACCEPTANCE_RATE_MIN = 0;
export const ACCEPTANCE_RATE_MAX = 100;

function bounded(value: number): number | null {
  if (!Number.isFinite(value)) return null;
  if (value < ACCEPTANCE_RATE_MIN || value > ACCEPTANCE_RATE_MAX) return null;
  return value === 0 ? 0 : value;
}

/**
 * Parses an acceptance rate without inventing a value.
 *
 * LeetCode normally returns `acRate` as a JSON number; numeric strings are
 * accepted defensively for stored or mocked payloads. NaN, Infinity, negative
 * values, values above 100 and non-numeric input all become `null`.
 */
export function parseAcceptanceRate(value: unknown): number | null {
  if (typeof value === 'number') return bounded(value);
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return null;
    return bounded(Number(trimmed));
  }
  return null;
}
