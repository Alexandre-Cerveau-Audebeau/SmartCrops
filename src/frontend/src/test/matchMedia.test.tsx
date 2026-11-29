/**
 * SMA-452 — the shared `window.matchMedia` stub of the suites (matchMedia.ts).
 *
 * jsdom ships no `matchMedia`, and MUI's `useMediaQuery` reads it: a suite
 * that needs a phone, a width or a preference installs this stub. The suites
 * below lock (1) the stub itself — installed through `vi.stubGlobal`, given
 * back by `vi.unstubAllGlobals()`, answering again and telling its listeners
 * when the answer is set —, (2) the answers the suites use, and (3) that they
 * are the answers MUI asks for: a fragment that stopped matching the query
 * MUI writes for a breakpoint would leave every « phone » test on a desktop,
 * and green.
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import { ThemeProvider, useTheme } from '@mui/material/styles';
import useMediaQuery from '@mui/material/useMediaQuery';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../theme';
import { PHONE, allBut, always, atWidth, only, stubMatchMedia } from './matchMedia';

afterEach(() => {
  // Unmount FIRST: the tree reads the stubbed `matchMedia` until it is gone —
  // only then is the stub dropped.
  cleanup();
  vi.unstubAllGlobals();
});

describe('stubMatchMedia (SMA-452) — the stub', () => {
  it('installs window.matchMedia, which jsdom does not ship, and vi.unstubAllGlobals() takes it away again', () => {
    expect(window.matchMedia).toBeUndefined();

    stubMatchMedia(always(true));

    const list = window.matchMedia('(min-width:900px)');
    expect(list.media).toBe('(min-width:900px)');
    expect(list.matches).toBe(true);

    vi.unstubAllGlobals();

    expect(window.matchMedia).toBeUndefined();
  });

  it('answers each query by the answer it was given, then by the one that is set — on the lists already handed out', () => {
    const media = stubMatchMedia(only('min-width:900px'));
    const desktop = window.matchMedia('(min-width:900px)');
    const phone = window.matchMedia('(max-width:599.95px)');
    expect([desktop.matches, phone.matches]).toEqual([true, false]);

    media.set(only('max-width:599.95px'));

    expect([desktop.matches, phone.matches]).toEqual([false, true]);
  });

  it('tells each listener what ITS query answers now, by either way of listening, and no longer once it is removed', () => {
    const media = stubMatchMedia(atWidth(390));
    const onDesktop = vi.fn();
    const onPhone = vi.fn();
    const desktop = window.matchMedia('(min-width:900px)');
    const phone = window.matchMedia('(max-width:599.95px)');
    desktop.addEventListener('change', onDesktop);
    // The older way, which MUI falls back on.
    phone.addListener(onPhone);

    media.set(atWidth(1280));

    expect(onDesktop.mock.calls).toEqual([[{ matches: true }]]);
    expect(onPhone.mock.calls).toEqual([[{ matches: false }]]);

    desktop.removeEventListener('change', onDesktop);
    phone.removeListener(onPhone);
    media.set(atWidth(390));

    expect(onDesktop).toHaveBeenCalledTimes(1);
    expect(onPhone).toHaveBeenCalledTimes(1);
  });

  it('keeps the listeners of each list apart: one function on two lists is told by each, and leaving one list leaves the other', () => {
    const media = stubMatchMedia(atWidth(390));
    const onChange = vi.fn();
    const desktop = window.matchMedia('(min-width:900px)');
    const phone = window.matchMedia('(max-width:599.95px)');
    desktop.addEventListener('change', onChange);
    phone.addEventListener('change', onChange);

    media.set(atWidth(1280));

    // Once per list, each with what ITS query answers — as a browser does:
    // a listener belongs to the list it was added to.
    expect(onChange.mock.calls).toEqual([[{ matches: true }], [{ matches: false }]]);

    phone.removeEventListener('change', onChange);
    media.set(atWidth(390));

    // The desktop list still tells it; the phone list no longer does.
    expect(onChange.mock.calls).toEqual([[{ matches: true }], [{ matches: false }], [{ matches: false }]]);
  });
});

describe('stubMatchMedia (SMA-452) — the answers', () => {
  it('always: the same answer to every query', () => {
    expect(['(min-width:900px)', '(max-width:599.95px)', '(prefers-reduced-motion: reduce)'].map(always(true))).toEqual([true, true, true]);
    expect(['(min-width:900px)', '(max-width:599.95px)', '(prefers-reduced-motion: reduce)'].map(always(false))).toEqual([false, false, false]);
  });

  it.each([
    { width: 390, expected: [true, false, false, false, false] },
    { width: 600, expected: [false, true, true, false, false] },
    { width: 1024, expected: [false, true, false, true, false] },
    { width: 1280, expected: [false, true, false, true, true] },
  ])('atWidth($width): each query by its own bounds, as a browser of that width', ({ width, expected }) => {
    const queries = [
      '(max-width:599.95px)',
      '(min-width:600px)',
      '(min-width:600px) and (max-width:899.95px)',
      '(min-width:900px)',
      '(min-width:1200px)',
    ];

    expect(queries.map(atWidth(width))).toEqual(expected);
  });

  it('atWidth: a query that states no width is false, whatever the width', () => {
    expect(atWidth(1280)('(prefers-reduced-motion: reduce)')).toBe(false);
    expect(atWidth(390)('(prefers-color-scheme: dark)')).toBe(false);
  });

  it('only and allBut: by a fragment of the query', () => {
    const queries = ['(min-width:900px)', '(prefers-reduced-motion: reduce)'];

    expect(queries.map(only('prefers-reduced-motion'))).toEqual([false, true]);
    expect(queries.map(allBut('prefers-reduced-motion'))).toEqual([true, false]);
  });
});

/** What MUI's `useMediaQuery` answers for the app's own breakpoints. */
function Breakpoints() {
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  const desktop = useMediaQuery(theme.breakpoints.up('md'));
  const wide = useMediaQuery(theme.breakpoints.up('lg'));
  return <p data-testid="breakpoints">{[phone && 'down sm', desktop && 'up md', wide && 'up lg'].filter(Boolean).join(', ') || 'none'}</p>;
}

const renderBreakpoints = () =>
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <Breakpoints />
    </ThemeProvider>
  );

/**
 * The WHOLE text the probe wrote. `toHaveTextContent('down sm')` would also
 * pass on « down sm, up md, up lg »: it looks for a part of the text, and an
 * answer that said yes to every breakpoint would go unseen.
 */
const answered = () => screen.getByTestId('breakpoints').textContent;

describe('stubMatchMedia (SMA-452) — under MUI’s useMediaQuery and the app’s theme', () => {
  it('PHONE is the query MUI writes for down("sm"): that breakpoint alone answers true', () => {
    stubMatchMedia(PHONE);

    renderBreakpoints();

    expect(answered()).toBe('down sm');
  });

  it.each([
    { width: 390, expected: 'down sm' },
    { width: 768, expected: 'none' },
    { width: 1024, expected: 'up md' },
    { width: 1280, expected: 'up md, up lg' },
  ])('atWidth($width) answers the app’s breakpoints as a window of that width does', ({ width, expected }) => {
    stubMatchMedia(atWidth(width));

    renderBreakpoints();

    expect(answered()).toBe(expected);
  });

  it('a width that moves is followed: the handle tells MUI, and the tree re-renders', () => {
    const media = stubMatchMedia(atWidth(390));
    renderBreakpoints();
    expect(answered()).toBe('down sm');

    act(() => media.set(atWidth(1280)));

    expect(answered()).toBe('up md, up lg');
  });

  it('without a stub every breakpoint answers false — what a suite gets when it installs none', () => {
    renderBreakpoints();

    expect(answered()).toBe('none');
  });
});
