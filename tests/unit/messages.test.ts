import { describe, expect, it } from 'vitest';
import { MESSAGE_TYPES, isUiMessage } from '../../src/shared/messages';

/**
 * The message protocol has two halves that must agree: the `UiMessage` union the
 * pages send, and the `MESSAGE_TYPES` list the background uses to decide whether a
 * message is worth handling. They drifted once already - `ranking/acknowledge`
 * was declared and implemented but absent from the routing list, so the dashboard
 * sent it into a silent void and rank-up notices never stuck.
 */
describe('message protocol', () => {
  it('has no duplicate entries', () => {
    expect(new Set(MESSAGE_TYPES).size).toBe(MESSAGE_TYPES.length);
  });

  it('accepts every declared type', () => {
    for (const type of MESSAGE_TYPES) {
      expect(isUiMessage({ type })).toBe(true);
    }
  });

  it('rejects a message without a string type', () => {
    expect(isUiMessage({})).toBe(false);
    expect(isUiMessage({ type: 42 })).toBe(false);
    expect(isUiMessage(null)).toBe(false);
  });

  it('covers the repository creation request the options page sends', () => {
    expect(MESSAGE_TYPES).toContain('github/create-repo');
  });

  it('covers the rank acknowledgement the dashboard sends', () => {
    expect(MESSAGE_TYPES).toContain('ranking/acknowledge');
  });
});
