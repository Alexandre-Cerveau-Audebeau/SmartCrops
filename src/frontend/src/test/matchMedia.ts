/**
 * SMA-452 — `window.matchMedia` for the suites, in ONE place.
 *
 * jsdom ships no `matchMedia`, and MUI's `useMediaQuery` reads it: without a
 * stub every breakpoint answers `false`. Each suite that needed a width, a
 * phone or a preference wrote its own stub — the same ten lines, six ways to
 * answer, two ways to install them. Here is the stub once, and the answers
 * the suites use.
 *
 * `stubMatchMedia(answer)` installs it through `vi.stubGlobal`, so that the
 * `vi.unstubAllGlobals()` of a suite's `afterEach` takes it away again —
 * AFTER the suite's `cleanup()`: the tree reads the stub until it is gone.
 * The handle it returns answers again (`set`) and tells whoever listens, the
 * way a resized window or a rotated tablet does: `useMediaQuery` follows.
 *
 * A module under `src/test/` rather than a helper exported from a test file:
 * importing from a `*.test.ts` would run that file's suite as a side effect.
 * Locked by src/test/matchMedia.test.tsx.
 */

import { vi } from 'vitest';

/** What decides `matches` for one media query. */
export type MediaAnswer = (query: string) => boolean;

/** The same answer to every query. */
export const always = (matches: boolean): MediaAnswer => () => matches;

/**
 * A window `width` px wide: each query is answered by its own bounds —
 * `min-width`, `max-width` or both —, as a browser of that width answers it.
 * A query that states no width is false.
 */
export const atWidth =
  (width: number): MediaAnswer =>
  (query) => {
    const min = /min-width:\s*([\d.]+)px/.exec(query);
    const max = /max-width:\s*([\d.]+)px/.exec(query);
    return Boolean(min || max) && (!min || width >= Number(min[1])) && (!max || width <= Number(max[1]));
  };

/** True for the queries that hold `fragment`, false for every other. */
export const only =
  (fragment: string): MediaAnswer =>
  (query) =>
    query.includes(fragment);

/** True for every query but those that hold `fragment`. */
export const allBut =
  (fragment: string): MediaAnswer =>
  (query) =>
    !query.includes(fragment);

/** Under 600 px: MUI's `useMediaQuery(theme.breakpoints.down('sm'))` answers true, and nothing else does. */
export const PHONE: MediaAnswer = only('max-width:599.95px');

type MediaListener = (event: { matches: boolean }) => void;

/**
 * Installs `window.matchMedia`, answering each query by `answer`. `set`
 * changes the answer and tells the listeners of every list handed out what
 * the query of THAT list answers now. Given back by `vi.unstubAllGlobals()`.
 *
 * A listener belongs to the list it was added to, as in a browser: the same
 * function added to two lists is told by each, and removing it from one
 * leaves the other.
 */
export function stubMatchMedia(answer: MediaAnswer): { set(next: MediaAnswer): void } {
  let current = answer;
  const lists: { query: string; listeners: Set<MediaListener> }[] = [];
  vi.stubGlobal('matchMedia', (query: string) => {
    const listeners = new Set<MediaListener>();
    lists.push({ query, listeners });
    return {
      get matches() {
        return current(query);
      },
      media: query,
      onchange: null,
      addListener: (listener: MediaListener) => {
        listeners.add(listener);
      },
      removeListener: (listener: MediaListener) => {
        listeners.delete(listener);
      },
      addEventListener: (_type: string, listener: MediaListener) => {
        listeners.add(listener);
      },
      removeEventListener: (_type: string, listener: MediaListener) => {
        listeners.delete(listener);
      },
      dispatchEvent: () => false,
    };
  });
  return {
    set(next) {
      current = next;
      // Copies: a listener may stop listening, or ask for a new list, while it is told.
      [...lists].forEach(({ query, listeners }) => [...listeners].forEach((listener) => listener({ matches: current(query) })));
    },
  };
}
