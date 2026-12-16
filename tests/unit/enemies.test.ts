import { describe, expect, it } from 'vitest';
import { TIER_FLOORS, enemyFor } from '../../src/dashboard/enemies';

describe('enemyFor', () => {
  it('uses difficulty tiers when no acceptance rate is available', () => {
    expect(enemyFor({ difficulty: 'Easy', officialTags: ['Array'] }).tier).toBe('grunt');
    expect(enemyFor({ difficulty: 'Medium', officialTags: ['Array'] }).tier).toBe('soldier');
    expect(enemyFor({ difficulty: 'Hard', officialTags: ['Array'] }).tier).toBe('boss');
  });

  it('uses acceptance rate thresholds when provided', () => {
    expect(enemyFor({ difficulty: 'Easy', officialTags: [], acceptanceRate: 80 }).tier).toBe(
      'grunt',
    );
    expect(enemyFor({ difficulty: 'Easy', officialTags: [], acceptanceRate: 55 }).tier).toBe(
      'soldier',
    );
    expect(enemyFor({ difficulty: 'Easy', officialTags: [], acceptanceRate: 45 }).tier).toBe(
      'elite',
    );
    expect(enemyFor({ difficulty: 'Easy', officialTags: [], acceptanceRate: 10 }).tier).toBe(
      'boss',
    );
  });

  it('computes toughness from valid acceptance rates at the boundaries', () => {
    expect(enemyFor({ difficulty: 'Medium', officialTags: [], acceptanceRate: 72 }).toughness).toBe(
      28,
    );
    expect(enemyFor({ difficulty: 'Medium', officialTags: [], acceptanceRate: 0 }).toughness).toBe(
      100,
    );
    expect(
      enemyFor({ difficulty: 'Medium', officialTags: [], acceptanceRate: 100 }).toughness,
    ).toBe(0);
    expect(enemyFor({ difficulty: 'Medium', officialTags: [] }).toughness).toBeNull();
  });

  it('falls back to difficulty for invalid or missing acceptance rates', () => {
    for (const acceptanceRate of [
      120,
      -10,
      Number.NaN,
      Number.NEGATIVE_INFINITY,
      Number.POSITIVE_INFINITY,
    ]) {
      const enemy = enemyFor({ difficulty: 'Hard', officialTags: [], acceptanceRate });
      expect(enemy.tier).toBe('boss');
      expect(enemy.toughness).toBeNull();
    }
    expect(enemyFor({ difficulty: 'Easy', officialTags: [], acceptanceRate: null }).tier).toBe(
      'grunt',
    );
  });

  it('names an enemy from a known tag and falls back cleanly', () => {
    expect(enemyFor({ difficulty: 'Hard', officialTags: ['Dynamic Programming'] }).name).toContain(
      'Labyrinth',
    );
    expect(enemyFor({ difficulty: 'Medium', officialTags: ['Unknown Tag'] }).name).toContain(
      'Shadow',
    );
  });

  it('keeps the documented descending tier floors', () => {
    expect(TIER_FLOORS).toEqual([
      { tier: 'grunt', min: 60 },
      { tier: 'soldier', min: 50 },
      { tier: 'elite', min: 40 },
      { tier: 'boss', min: 0 },
    ]);
  });
});
