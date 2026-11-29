/**
 * SMA-452 — the request guard `setup.ts` puts in `fetch`'s place.
 *
 * A test that leaves a service real sends a real request, and the product's
 * own `catch` hides it: the test passes on an answer nobody chose. The guard
 * (requestGuard.ts) notes such a request and rejects it, and the `afterEach`
 * of `setup.ts` fails the test that let it leave.
 *
 * The suites below lock (1) the guard is what `fetch` is before any test
 * replaces it, (2) it notes each request and rejects it by name, (3) the
 * check `setup.ts` runs after each test names what left and leaves an empty
 * record, (4) a suite's own `vi.stubGlobal('fetch', …)` wins while it stands
 * and `vi.unstubAllGlobals()` gives the guard back — the gesture of every
 * suite that replaces `fetch`.
 *
 * Each test here that provokes a request takes it back from the record
 * itself: left there, it would fail this very test through the `afterEach`
 * of `setup.ts`.
 */
import { describe, expect, it, vi } from 'vitest';
import { failOnStrayRequests, takeStrayRequests, unsimulatedFetch } from './requestGuard';

describe('the request guard (SMA-452) — in the place of fetch', () => {
  it('is what fetch is before any test replaces it, under both of its names', () => {
    expect(globalThis.fetch).toBe(unsimulatedFetch);
    expect(window.fetch).toBe(unsimulatedFetch);
  });

  it('notes the method and the URL of a request, and rejects it with an error that names it', async () => {
    const refused = fetch('/api/dashboard/weather?lang=en');

    // A TypeError, as fetch rejects when no server answers: the code under
    // test takes its network-failure path, as it did before the guard.
    await expect(refused).rejects.toBeInstanceOf(TypeError);
    await expect(refused).rejects.toThrow('Unsimulated request: GET /api/dashboard/weather?lang=en');
    expect(takeStrayRequests()).toEqual([{ method: 'GET', url: '/api/dashboard/weather?lang=en' }]);
  });

  it('reads the method from the init or from the Request, and the URL from a string, a URL or a Request', async () => {
    await expect(fetch('/api/gardens/g1', { method: 'delete' })).rejects.toThrow('DELETE /api/gardens/g1');
    await expect(fetch(new URL('https://example.test/api/plants?page=2'))).rejects.toThrow(
      'GET https://example.test/api/plants?page=2'
    );
    await expect(
      fetch(new Request('https://example.test/api/contact', { method: 'POST' }))
    ).rejects.toThrow('POST https://example.test/api/contact');

    expect(takeStrayRequests()).toEqual([
      { method: 'DELETE', url: '/api/gardens/g1' },
      { method: 'GET', url: 'https://example.test/api/plants?page=2' },
      { method: 'POST', url: 'https://example.test/api/contact' },
    ]);
  });

  it('hands the record over once: a request counts against one test, never against the next', async () => {
    await expect(fetch('/api/gardens')).rejects.toThrow();

    expect(takeStrayRequests()).toHaveLength(1);
    expect(takeStrayRequests()).toEqual([]);
  });
});

describe('the request guard (SMA-452) — the check after each test', () => {
  it('throws, naming each request that left in its order, and leaves the record empty', async () => {
    await expect(fetch('/api/dashboard/weather?lang=en')).rejects.toThrow();
    await expect(fetch('/api/gardens/order', { method: 'PUT' })).rejects.toThrow();

    expect(() => failOnStrayRequests()).toThrow(
      /^2 unsimulated requests left this test:\n {2}GET \/api\/dashboard\/weather\?lang=en\n {2}PUT \/api\/gardens\/order\n/
    );
    // Emptied by the failure itself: the test after a red one starts clean.
    expect(() => failOnStrayRequests()).not.toThrow();
    expect(takeStrayRequests()).toEqual([]);
  });

  it('says « 1 unsimulated request » for one', async () => {
    await expect(fetch('/api/gardens')).rejects.toThrow();

    expect(() => failOnStrayRequests()).toThrow(/^1 unsimulated request left this test:\n {2}GET \/api\/gardens\n/);
  });

  it('passes when nothing left', () => {
    expect(() => failOnStrayRequests()).not.toThrow();
  });
});

describe('the request guard (SMA-452) — a suite that replaces fetch', () => {
  it('gives way to the suite’s own vi.stubGlobal while it stands, and is back after vi.unstubAllGlobals()', async () => {
    const served = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', served);

    const response = await fetch('/api/gardens/g1/open', { method: 'POST' });

    expect(response.status).toBe(204);
    expect(served).toHaveBeenCalledTimes(1);
    // Nothing reached the guard: the request was the test's own to answer.
    expect(takeStrayRequests()).toEqual([]);

    vi.unstubAllGlobals();

    expect(globalThis.fetch).toBe(unsimulatedFetch);
    await expect(fetch('/api/gardens/g1/open', { method: 'POST' })).rejects.toThrow(
      'Unsimulated request: POST /api/gardens/g1/open'
    );
    expect(takeStrayRequests()).toEqual([{ method: 'POST', url: '/api/gardens/g1/open' }]);
  });

  it('survives a bare vi.unstubAllGlobals() with nothing stubbed', () => {
    vi.unstubAllGlobals();

    expect(globalThis.fetch).toBe(unsimulatedFetch);
  });
});
