/**
 * SMA-452 — no request leaves a test that did not simulate it.
 *
 * A suite that mocks a service in part (`importOriginal`), or that leaves one
 * real, runs the real function, and the real function calls `fetch`. Under
 * vitest Node refused the relative URL before sending anything (« Failed to
 * parse URL from /api/… »), the rejection landed in the `catch` the product
 * already has, and the test stayed green on a request nobody had decided an
 * answer for.
 *
 * `setup.ts` puts this guard in `fetch`'s place for every test file, by a
 * direct assignment — NOT through `vi.stubGlobal`, so that a suite's
 * `vi.unstubAllGlobals()` gives the guard back, never Node's `fetch`. The
 * guard notes the method and the URL of each request and rejects it; the
 * `afterEach` of `setup.ts` then fails the test that let it leave, and names
 * it. A test that is ABOUT the wire replaces `fetch` for itself
 * (`vi.stubGlobal('fetch', …)`): its requests never reach the guard, and its
 * `vi.unstubAllGlobals()` puts the guard back for the tests after it.
 * Locked by src/test/requestGuard.test.ts.
 */

/** A request the guard saw leave: nobody had simulated its answer. */
export interface StrayRequest {
  method: string;
  url: string;
}

/** The requests noted since the record was last taken. */
const strays: StrayRequest[] = [];

const urlOf = (input: RequestInfo | URL): string => {
  if (typeof input === 'string') return input;
  return 'href' in input ? input.href : input.url;
};

const methodOf = (input: RequestInfo | URL, init?: RequestInit): string => {
  const ofRequest = typeof input === 'object' && 'method' in input ? input.method : undefined;
  return (init?.method ?? ofRequest ?? 'GET').toUpperCase();
};

/**
 * `fetch`, as a test gets it when it replaced nothing: the request is noted,
 * and rejected. A `TypeError`, as `fetch` itself rejects when no server
 * answers — the code under test takes the path it took before the guard, the
 * one of a network failure, which the product tells from a refusal by the
 * error's name.
 */
export function unsimulatedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request: StrayRequest = { method: methodOf(input, init), url: urlOf(input) };
  strays.push(request);
  return Promise.reject(
    new TypeError(
      `Unsimulated request: ${request.method} ${request.url} — a test never reaches the network. ` +
        'Mock the service that sends it, or replace fetch for the test.'
    )
  );
}

/** Puts the guard in `fetch`'s place — called once per test file, by `setup.ts`. */
export function installRequestGuard(): void {
  globalThis.fetch = unsimulatedFetch;
}

/**
 * The requests noted so far — and the record emptied: a request counts
 * against ONE test, never against the test after it.
 */
export function takeStrayRequests(): StrayRequest[] {
  return strays.splice(0);
}

/**
 * Throws when a request left since the record was last taken, and names each
 * one; the record is emptied either way. The `afterEach` of `setup.ts`.
 */
export function failOnStrayRequests(): void {
  const left = takeStrayRequests();
  if (left.length === 0) return;
  throw new Error(
    [
      `${left.length} unsimulated request${left.length === 1 ? '' : 's'} left this test:`,
      ...left.map(({ method, url }) => `  ${method} ${url}`),
      'Mock the service that sends it (vi.mock of its module, as the suites beside this one do), ' +
        "or replace fetch for the test (vi.stubGlobal('fetch', …)). The code under test usually " +
        'catches the rejection: without this failure the test would pass on an answer nobody chose.',
    ].join('\n')
  );
}
