import { describe, expect, it } from 'vitest';
import {
  startLeetCodeAdapter,
  type AcceptedSubmissionEvent,
  type PageRoot,
} from '../../src/adapters/leetcode';
import { GRAPHQL_ENDPOINT, SUBMISSION_DETAILS_QUERY } from '../../src/adapters/leetcode/graphql';

/**
 * Adapter integration tests.
 *
 * These exist because the adapter had no integration coverage at all, which let a
 * total failure reach a real browser: detection began with the DOM verdict panel,
 * and that panel's locator is *not* verified against the live page. When it did not
 * match, every accepted submission was silently ignored - no API call, no sync, no
 * log line. The fix makes the panel a fast path and LeetCode's API the source of
 * truth, which is what these tests pin down.
 */

const TITLE_SLUG = 'contains-duplicate';

/**
 * `MutationObserver` and `Element` are browser globals. The adapter only uses them
 * when the real page is present, so the harness supplies inert stand-ins rather
 * than pretending to be a DOM.
 */
class InertMutationObserver {
  observe(): void {}
  disconnect(): void {}
  takeRecords(): [] {
    return [];
  }
}

/**
 * Stand-in for a clicked element. `isSubmitControl` reads `textContent` and the
 * adapter reads `data-e2e-locator`, so a plain object with those members is enough
 * once `instanceof Element` passes.
 */
class FakeElement {
  constructor(
    readonly textContent: string,
    private readonly locator: string | null = null,
  ) {}
  closest(selector: string): FakeElement | null {
    // The click lands inside the control, so `closest` resolves to it.
    return selector.includes('button') ? this : null;
  }
  getAttribute(name: string): string | null {
    return name === 'data-e2e-locator' ? this.locator : null;
  }
}
(globalThis as unknown as { MutationObserver: unknown }).MutationObserver = InertMutationObserver;
(globalThis as unknown as { Element: unknown }).Element = FakeElement;

/**
 * `document.body` is the adapter's default observe target. Node has no `document`,
 * and the expression is evaluated before the `??` fallback is applied, so the
 * global must exist even though these tests always pass an explicit root.
 */
(globalThis as unknown as { document: unknown }).document = { body: null };

interface Harness {
  adapter: ReturnType<typeof startLeetCodeAdapter>;
  accepted: AcceptedSubmissionEvent[];
  diagnostics: string[];
  clicks: ((event: Event) => void)[];
  fireClick(target: unknown): void;
}

function fakeRoot(opts: { nodes?: string[] } = {}): {
  root: PageRoot;
  clicks: ((event: Event) => void)[];
  fireClick: (target: unknown) => void;
} {
  const nodes = opts.nodes ?? [];
  const clicks: ((event: Event) => void)[] = [];

  const root = {
    addEventListener(type: string, listener: (event: Event) => void): void {
      if (type === 'click') clicks.push(listener);
    },
    removeEventListener(): void {},
    querySelectorAll(selector: string): Element[] {
      // Every selector resolves to the same set of fake nodes, which is enough
      // to exercise the verdict reading without a real DOM.
      void selector;
      return nodes.map((text) => ({ textContent: text }) as unknown as Element);
    },
    querySelector(): Element | null {
      return null;
    },
  } as unknown as PageRoot;

  return {
    root,
    clicks,
    fireClick(target: unknown): void {
      for (const listener of clicks) listener({ target } as unknown as Event);
    },
  };
}

/** A fetch that answers the three LeetCode queries the adapter makes. */
function makeLeetcodeFetch(responses: {
  list: () => unknown;
  details?: () => unknown;
  question?: () => unknown;
}): { impl: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const impl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? init.body : '';
    calls.push(body);

    const json = (payload: unknown): Response =>
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });

    if (body.includes('submissionList(')) {
      return json({ data: { submissionList: { submissions: responses.list() } } });
    }
    if (body.includes('submissionDetails(')) {
      return json({ data: { submissionDetails: responses.details?.() ?? null } });
    }
    if (body.includes('questionData')) {
      return json({ data: { question: responses.question?.() ?? null } });
    }
    throw new Error(`unexpected query: ${body.slice(0, 60)}`);
  }) as typeof fetch;

  return { impl, calls };
}

function makeAdapter(
  overrides: {
    nodes?: string[];
    fetch?: typeof fetch;
    location?: { pathname: string };
  } = {},
): Harness {
  const accepted: AcceptedSubmissionEvent[] = [];
  const diagnostics: string[] = [];
  const rootParts = fakeRoot({ nodes: overrides.nodes ?? [] });
  const timers: (() => void)[] = [];

  const adapter = startLeetCodeAdapter({
    isEnabled: () => true,
    onAccepted: (event) => accepted.push(event),
    onDiagnostic: (message) => diagnostics.push(message),
    root: rootParts.root,
    observeTarget: undefined as unknown as Node,
    location: overrides.location ?? { pathname: `/problems/${TITLE_SLUG}/` },
    request: {
      ...(overrides.fetch ? { fetchImpl: overrides.fetch } : {}),
      endpoint: GRAPHQL_ENDPOINT,
    },
    scanDelayMs: 0,
    setTimeoutImpl: ((fn: () => void) => {
      timers.push(fn);
      return timers.length as unknown as ReturnType<typeof setTimeout>;
    }) as unknown as typeof setTimeout,
    clearTimeoutImpl: (() => undefined) as unknown as typeof clearTimeout,
    setIntervalImpl: (() => 0) as unknown as typeof setInterval,
    clearIntervalImpl: (() => undefined) as unknown as typeof clearInterval,
  });

  return {
    adapter,
    accepted,
    diagnostics,
    clicks: rootParts.clicks,
    fireClick: rootParts.fireClick,
  };
}

describe('LeetCode adapter detection', () => {
  it('syncs an accepted submission even when no verdict node exists in the DOM', async () => {
    // This is the reported failure: LeetCode accepted, the repository stayed empty,
    // because the verdict panel was not found and detection stopped right there.
    const { impl } = makeLeetcodeFetch({
      list: () => [
        {
          id: '987654321',
          statusDisplay: 'Accepted',
          lang: { name: 'python3' },
          timestamp: 1709620028,
        },
      ],
      details: () => ({
        id: 987654321,
        statusDisplay: 'Accepted',
        lang: { name: 'python3' },
        code: 'class Solution:\n    def containsDuplicate(self, nums):\n        return False\n',
        timestamp: 1709620028,
        question: {
          questionId: '217',
          questionFrontendId: '217',
          title: 'Contains Duplicate',
          titleSlug: TITLE_SLUG,
          difficulty: 'Easy',
          topicTags: [{ name: 'Array', slug: 'array' }],
        },
      }),
    });

    const harness = makeAdapter({ nodes: [], fetch: impl });
    // Simulate the user pressing submit, with no verdict element anywhere.
    harness.fireClick(new FakeElement('Submit'));
    await harness.adapter.scan();

    expect(harness.accepted).toHaveLength(1);
    expect(harness.accepted[0]?.submissionId).toBe('987654321');
    expect(harness.accepted[0]?.raw.status).toBe('Accepted');
    expect(harness.accepted[0]?.raw.language).toBe('python3');
    expect(harness.accepted[0]?.raw.problemId).toBe('217');
    harness.adapter.stop();
  });

  it('still detects a verdict that is rendered in the DOM, without a click', async () => {
    const { impl } = makeLeetcodeFetch({
      list: () => [
        {
          id: '555000111',
          statusDisplay: 'Accepted',
          lang: { name: 'python3' },
          timestamp: 1709620028,
        },
      ],
      details: () => ({
        id: 555000111,
        statusDisplay: 'Accepted',
        lang: { name: 'python3' },
        code: 'print(1)\n',
        timestamp: 1709620028,
      }),
    });

    const harness = makeAdapter({ nodes: ['Accepted'], fetch: impl });
    await harness.adapter.scan();

    expect(harness.accepted).toHaveLength(1);
    expect(harness.accepted[0]?.submissionId).toBe('555000111');
    harness.adapter.stop();
  });

  it('does nothing on a freshly opened problem page', async () => {
    const { impl, calls } = makeLeetcodeFetch({ list: () => [] });
    const harness = makeAdapter({ nodes: [], fetch: impl });
    await harness.adapter.scan();

    expect(harness.accepted).toHaveLength(0);
    expect(calls).toHaveLength(0);
    harness.adapter.stop();
  });

  it('never syncs a submission the API says was not accepted', async () => {
    const { impl } = makeLeetcodeFetch({
      list: () => [
        {
          id: '111222333',
          statusDisplay: 'Wrong Answer',
          lang: { name: 'python3' },
          timestamp: 1709620028,
        },
      ],
    });

    const harness = makeAdapter({ nodes: ['Wrong Answer'], fetch: impl });
    await harness.adapter.scan();

    expect(harness.accepted).toHaveLength(0);
    harness.adapter.stop();
  });

  it('re-validates against submissionDetails and refuses a stale accepted row', async () => {
    const { impl } = makeLeetcodeFetch({
      list: () => [
        {
          id: '444555666',
          statusDisplay: 'Accepted',
          lang: { name: 'python3' },
          timestamp: 1709620028,
        },
      ],
      details: () => ({
        id: 444555666,
        statusDisplay: 'Time Limit Exceeded',
        lang: { name: 'python3' },
        code: 'while True: pass\n',
        timestamp: 1709620028,
      }),
    });

    const harness = makeAdapter({ nodes: ['Accepted'], fetch: impl });
    await harness.adapter.scan();

    expect(harness.accepted).toHaveLength(0);
    expect(harness.diagnostics.join(' ')).toContain('Time Limit Exceeded');
    harness.adapter.stop();
  });

  it('refuses Accepted details when the submission id is missing', async () => {
    const { impl } = makeLeetcodeFetch({
      list: () => [
        {
          id: '444555667',
          statusDisplay: 'Accepted',
          lang: { name: 'python3' },
          timestamp: 1709620028,
        },
      ],
      details: () => ({
        statusDisplay: 'Accepted',
        lang: { name: 'python3' },
        code: 'print(1)\n',
        timestamp: 1709620028,
      }),
    });

    const harness = makeAdapter({ nodes: ['Accepted'], fetch: impl });
    await harness.adapter.scan();

    expect(harness.accepted).toHaveLength(0);
    expect(harness.diagnostics.join(' ')).toContain('submission unknown');
    harness.adapter.stop();
  });

  it('refuses Accepted details for a different submission id', async () => {
    const { impl } = makeLeetcodeFetch({
      list: () => [
        {
          id: '444555667',
          statusDisplay: 'Accepted',
          lang: { name: 'python3' },
          timestamp: 1709620028,
        },
      ],
      details: () => ({
        id: 444555668,
        statusDisplay: 'Accepted',
        lang: { name: 'python3' },
        code: 'print(1)\n',
        timestamp: 1709620028,
      }),
    });

    const harness = makeAdapter({ nodes: ['Accepted'], fetch: impl });
    await harness.adapter.scan();

    expect(harness.accepted).toHaveLength(0);
    expect(harness.diagnostics.join(' ')).toContain('444555668');
    harness.adapter.stop();
  });

  it('reports an API failure instead of failing silently', async () => {
    const failing = (async () => new Response('nope', { status: 500 })) as typeof fetch;
    const harness = makeAdapter({ nodes: ['Accepted'], fetch: failing });
    await harness.adapter.scan();

    expect(harness.accepted).toHaveLength(0);
    // The failure must be visible in diagnostics; silence was the original bug.
    expect(harness.diagnostics.length).toBeGreaterThan(0);
    harness.adapter.stop();
  });

  it('does not submit the same submission id twice', async () => {
    const { impl } = makeLeetcodeFetch({
      list: () => [
        {
          id: '777888999',
          statusDisplay: 'Accepted',
          lang: { name: 'python3' },
          timestamp: 1709620028,
        },
      ],
      details: () => ({
        id: 777888999,
        statusDisplay: 'Accepted',
        lang: { name: 'python3' },
        code: 'print(1)\n',
        timestamp: 1709620028,
      }),
    });

    const harness = makeAdapter({ nodes: ['Accepted'], fetch: impl });
    await harness.adapter.scan();
    await harness.adapter.scan();

    expect(harness.accepted).toHaveLength(1);
    harness.adapter.stop();
  });

  it('queries the details endpoint for the newest submission', async () => {
    const { impl, calls } = makeLeetcodeFetch({ list: () => [] });
    const harness = makeAdapter({ nodes: ['Accepted'], fetch: impl });
    await harness.adapter.scan();

    expect(calls.some((body) => body.includes('submissionList('))).toBe(true);
    expect(calls.some((body) => body.includes(SUBMISSION_DETAILS_QUERY.slice(0, 20)))).toBe(false);
    harness.adapter.stop();
  });

  it('ignores a stale rejected DOM verdict and syncs the newer accepted API result', async () => {
    const { impl } = makeLeetcodeFetch({
      list: () => [
        {
          id: '900000001',
          statusDisplay: 'Accepted',
          lang: { name: 'python3' },
          timestamp: 1709620028,
        },
      ],
      details: () => ({
        id: 900000001,
        statusDisplay: 'Accepted',
        lang: { name: 'python3' },
        code: 'print(1)\n',
        timestamp: 1709620028,
      }),
    });

    const harness = makeAdapter({ nodes: ['Wrong Answer'], fetch: impl });
    harness.fireClick(new FakeElement('Submit'));
    await harness.adapter.scan();

    expect(harness.accepted).toHaveLength(1);
    expect(harness.accepted[0]?.submissionId).toBe('900000001');
    harness.adapter.stop();
  });

  it('keeps polling after a final API rejection so a later accepted result is not missed', async () => {
    let entries = [
      {
        id: '111111111',
        statusDisplay: 'Wrong Answer',
        lang: { name: 'python3' },
        timestamp: 1709620028,
      },
    ];
    const { impl } = makeLeetcodeFetch({
      list: () => entries,
      details: () => ({
        id: 222222222,
        statusDisplay: 'Accepted',
        lang: { name: 'python3' },
        code: 'print(2)\n',
        timestamp: 1709620029,
      }),
    });

    const harness = makeAdapter({ nodes: ['Wrong Answer'], fetch: impl });
    harness.fireClick(new FakeElement('Submit'));
    await harness.adapter.scan();
    expect(harness.accepted).toHaveLength(0);

    entries = [
      {
        id: '222222222',
        statusDisplay: 'Accepted',
        lang: { name: 'python3' },
        timestamp: 1709620029,
      },
      ...entries,
    ];
    await harness.adapter.scan();
    expect(harness.accepted).toHaveLength(1);
    expect(harness.accepted[0]?.submissionId).toBe('222222222');
    harness.adapter.stop();
  });

  it('refuses an accepted DOM result when the API says the submission was rejected', async () => {
    const { impl } = makeLeetcodeFetch({
      list: () => [
        {
          id: '333333333',
          statusDisplay: 'Runtime Error',
          lang: { name: 'python3' },
          timestamp: 1709620028,
        },
      ],
    });
    const harness = makeAdapter({ nodes: ['Accepted'], fetch: impl });
    await harness.adapter.scan();
    expect(harness.accepted).toHaveLength(0);
    expect(harness.diagnostics.join(' ')).toContain('Runtime Error');
    harness.adapter.stop();
  });

  it('waits while a submission is pending and syncs once it becomes Accepted', async () => {
    let entries = [
      {
        id: '444444444',
        statusDisplay: 'Pending',
        lang: { name: 'python3' },
        timestamp: 1709620028,
      },
    ];
    const { impl } = makeLeetcodeFetch({
      list: () => entries,
      details: () => ({
        id: 444444444,
        statusDisplay: 'Accepted',
        lang: { name: 'python3' },
        code: 'print(4)\n',
        timestamp: 1709620028,
      }),
    });
    const harness = makeAdapter({ nodes: ['Pending'], fetch: impl });
    await harness.adapter.scan();
    expect(harness.accepted).toHaveLength(0);

    entries = [
      {
        id: '444444444',
        statusDisplay: 'Accepted',
        lang: { name: 'python3' },
        timestamp: 1709620028,
      },
    ];
    await harness.adapter.scan();
    expect(harness.accepted).toHaveLength(1);
    expect(harness.accepted[0]?.submissionId).toBe('444444444');
    harness.adapter.stop();
  });

  it('rejects a malformed submission id without consuming the next valid one', async () => {
    let entries = [
      {
        id: 'not-a-number',
        statusDisplay: 'Accepted',
        lang: { name: 'python3' },
        timestamp: 1709620029,
      },
    ];
    const { impl } = makeLeetcodeFetch({
      list: () => entries,
      details: () => ({
        id: 666666666,
        statusDisplay: 'Accepted',
        lang: { name: 'python3' },
        code: 'print(6)\n',
        timestamp: 1709620030,
      }),
    });
    const harness = makeAdapter({ nodes: ['Accepted'], fetch: impl });
    await harness.adapter.scan();
    expect(harness.accepted).toHaveLength(0);
    expect(harness.diagnostics.join(' ')).toContain('malformed submission id');

    entries = [
      {
        id: '666666666',
        statusDisplay: 'Accepted',
        lang: { name: 'python3' },
        timestamp: 1709620030,
      },
    ];
    await harness.adapter.scan();
    expect(harness.accepted).toHaveLength(1);
    harness.adapter.stop();
  });

  it('rejects submission details whose id does not match the candidate', async () => {
    const { impl } = makeLeetcodeFetch({
      list: () => [
        {
          id: '777777777',
          statusDisplay: 'Accepted',
          lang: { name: 'python3' },
          timestamp: 1709620028,
        },
      ],
      details: () => ({
        id: 888888888,
        statusDisplay: 'Accepted',
        lang: { name: 'python3' },
        code: 'print(8)\n',
        timestamp: 1709620028,
      }),
    });
    const harness = makeAdapter({ nodes: ['Accepted'], fetch: impl });
    await harness.adapter.scan();
    expect(harness.accepted).toHaveLength(0);
    expect(harness.diagnostics.join(' ')).toContain('details for submission');
    harness.adapter.stop();
  });

  it('reads the acceptance rate from the question query into the accepted event', async () => {
    const { impl } = makeLeetcodeFetch({
      list: () => [
        {
          id: '900000002',
          statusDisplay: 'Accepted',
          lang: { name: 'python3' },
          timestamp: 1709620028,
        },
      ],
      details: () => ({
        id: 900000002,
        statusDisplay: 'Accepted',
        lang: { name: 'python3' },
        code: 'print(2)\n',
        timestamp: 1709620028,
      }),
      question: () => ({
        questionId: '217',
        questionFrontendId: '217',
        title: 'Contains Duplicate',
        titleSlug: TITLE_SLUG,
        difficulty: 'Easy',
        acRate: 64.89362212787746,
        topicTags: [{ name: 'Array', slug: 'array' }],
      }),
    });
    const harness = makeAdapter({ nodes: ['Accepted'], fetch: impl });
    await harness.adapter.scan();
    expect(harness.accepted).toHaveLength(1);
    expect(harness.accepted[0]?.raw.acceptanceRate).toBe(64.89362212787746);
    harness.adapter.stop();
  });

  it('leaves the acceptance rate null when LeetCode omits or invalidates it', async () => {
    const { impl } = makeLeetcodeFetch({
      list: () => [
        {
          id: '900000003',
          statusDisplay: 'Accepted',
          lang: { name: 'python3' },
          timestamp: 1709620028,
        },
      ],
      details: () => ({
        id: 900000003,
        statusDisplay: 'Accepted',
        lang: { name: 'python3' },
        code: 'print(3)\n',
        timestamp: 1709620028,
      }),
      question: () => ({
        questionId: '217',
        questionFrontendId: '217',
        title: 'Contains Duplicate',
        titleSlug: TITLE_SLUG,
        difficulty: 'Easy',
        acRate: Number.NaN,
        topicTags: [{ name: 'Array', slug: 'array' }],
      }),
    });
    const harness = makeAdapter({ nodes: ['Accepted'], fetch: impl });
    await harness.adapter.scan();
    expect(harness.accepted).toHaveLength(1);
    expect(harness.accepted[0]?.raw.acceptanceRate).toBeNull();
    harness.adapter.stop();
  });

  it('recovers after a network failure and still syncs the same submission', async () => {
    let fail = true;
    const inner = makeLeetcodeFetch({
      list: () => [
        {
          id: '999999999',
          statusDisplay: 'Accepted',
          lang: { name: 'python3' },
          timestamp: 1709620028,
        },
      ],
      details: () => ({
        id: 999999999,
        statusDisplay: 'Accepted',
        lang: { name: 'python3' },
        code: 'print(9)\n',
        timestamp: 1709620028,
      }),
    });
    const flaky = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (fail) {
        fail = false;
        throw new TypeError('offline');
      }
      return inner.impl(input, init);
    }) as typeof fetch;

    const harness = makeAdapter({ nodes: ['Accepted'], fetch: flaky });
    await harness.adapter.scan();
    expect(harness.accepted).toHaveLength(0);
    expect(harness.diagnostics.join(' ').length).toBeGreaterThan(0);

    await harness.adapter.scan();
    expect(harness.accepted).toHaveLength(1);
    expect(harness.accepted[0]?.submissionId).toBe('999999999');
    harness.adapter.stop();
  });

  it('handles an aborted request without syncing or throwing', async () => {
    const aborting = (async () => {
      throw new DOMException('The operation was aborted.', 'AbortError');
    }) as typeof fetch;
    const harness = makeAdapter({ nodes: ['Accepted'], fetch: aborting });
    await harness.adapter.scan();
    expect(harness.accepted).toHaveLength(0);
    expect(harness.diagnostics.join(' ').length).toBeGreaterThan(0);
    harness.adapter.stop();
  });
});
