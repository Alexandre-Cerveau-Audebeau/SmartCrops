import '@testing-library/jest-dom';
import { afterEach } from 'vitest';
import { failOnStrayRequests, installRequestGuard } from './requestGuard';

// SMA-426 — jsdom ships no ResizeObserver, and the planner (GardenPlanner.tsx)
// constructs one from a passive effect. A per-file `vi.stubGlobal` dropped by
// `vi.unstubAllGlobals()` in an `afterEach` raced Testing Library's auto-cleanup:
// with vitest's default `sequence.hooks = 'stack'` the file's afterEach runs
// FIRST, and React 19 flushes every still-pending passive effect before it
// processes the unmount — "ReferenceError: ResizeObserver is not defined".
// One inert stub, installed straight on `globalThis` (NOT through
// `vi.stubGlobal`, so no `vi.unstubAllGlobals()` can ever remove it), shared by
// every test file and never removed. A file may still `vi.stubGlobal` its own
// ResizeObserver for a test; `vi.unstubAllGlobals()` then restores THIS one.
// Locked by src/test/resizeObserverStub.test.tsx.
class InertResizeObserver implements ResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

globalThis.ResizeObserver = InertResizeObserver;

// SMA-452 — no request leaves a test that did not simulate it. The guard
// stands in `fetch`'s place the way the stub above stands in ResizeObserver's:
// assigned straight on `globalThis` (requestGuard.ts), so a suite that replaces
// `fetch` with `vi.stubGlobal` finds the guard again after its
// `vi.unstubAllGlobals()`. It notes each request and rejects it.
installRequestGuard();

// The test that let a request leave fails here, with the request named.
// Registered before any hook of a test file, so — hooks run as a stack — it
// runs LAST: after the file's own `afterEach` and after Testing Library's
// unmount. A request the page sends while it is torn down still counts
// against the test that mounted it, and the record is empty for the next one.
afterEach(failOnStrayRequests);
