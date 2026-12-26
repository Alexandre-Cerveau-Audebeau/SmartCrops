import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { createAppTheme } from '../theme';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n/i18n';
import { LanguageProvider } from '../contexts/LanguageContext';
import { UnitSystemProvider } from '../contexts/UnitSystemContext';
import { SAVE_DEBOUNCE_MS } from '../hooks/useDashboardPreferences';
import { capabilitiesFor, catalogFor, presetFor } from '../test/fixtures/formulas';
import {
  dashboardFixture as dashboardWith,
  gardenFixture,
  varietyFixture,
} from '../test/fixtures/dashboard';
import { placement } from '../test/fixtures/placements';
import { linkFixture, weatherFixture } from '../test/fixtures/weather';
import { packGrid, spanFor } from '../utils/dashboardLayoutGrid';
import type { DashboardBlock, DashboardLevel } from '../types/Dashboard';
import type {
  DashboardData,
  DashboardGardenData,
  DashboardVarietyData,
} from '../types/DashboardData';
import { declaredAtBreakpoint, emittedRules, gridNode, rulesFor, slotOf } from '../test/dashboardDom';
import { hold } from '../test/responses';

vi.mock('../services/gardenApi', () => ({
  createGarden: vi.fn(),
  updateGarden: vi.fn(),
  deleteGarden: vi.fn(),
}));

// SMA-448 — the module's own `refusalOf` stays
// real: it is what turns a refused switch into what the panel says, and a
// mock of it would test nothing.
vi.mock('../services/dashboardApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/dashboardApi')>()),
  fetchDashboardPreferences: vi.fn(),
  saveDashboardPreferences: vi.fn(),
  fetchDashboardData: vi.fn(),
  changeFormula: vi.fn(),
}));

// SMA-336 PR 3b/5 — the weather aggregate and the profile city the Weather
// widget reads. NEVER a real provider call: the service is mocked whole.
vi.mock('../services/weatherApi', () => ({
  fetchDashboardWeather: vi.fn(),
  searchLocations: vi.fn(),
  saveGardenLocation: vi.fn(),
  clearGardenLocation: vi.fn(),
  saveProfileLocation: vi.fn(),
  clearProfileLocation: vi.fn(),
}));

vi.mock('../services/profileApi', () => ({ fetchProfile: vi.fn() }));

vi.mock('../services/formulasApi', () => ({ fetchFormulas: vi.fn() }));

import GardensDashboard from './GardensDashboard';
import {
  changeFormula,
  fetchDashboardData,
  fetchDashboardPreferences,
  saveDashboardPreferences,
} from '../services/dashboardApi';
import { fetchDashboardWeather } from '../services/weatherApi';
import { HttpStatusError } from '../services/httpStatusError';
import { fetchProfile } from '../services/profileApi';
import { fetchFormulas } from '../services/formulasApi';

/**
 * SMA-336 PR 2/5 — the page reads the transport aggregate now, so the fixture
 * builds its shape. `plants: []` became the placement and variety counts the
 * aggregate carries; nothing else about these tests changes.
 */
const garden = (
  id: string,
  name: string,
  over: Partial<DashboardGardenData> = {}
): DashboardGardenData => gardenFixture({ id, name, ...over });

// The two sums DERIVED from the gardens (round 6, Extension #4-15): a builder
// that pins them at zero can express an aggregate that contradicts its own
// gardens. ONE builder for the three page suites since round 7 (S02) — see
// `dashboardFixture`.

/**
 * Round 1 (E14): `blocks` no longer carries a default value, so
 * `blocks === undefined` is a real question — the helper served `isPreset:
 * false` for every case, including the ones the tests name as presets.
 */
function servePreferences(level: DashboardLevel, blocks?: DashboardBlock[]) {
  vi.mocked(fetchDashboardPreferences).mockResolvedValue({
    schemaVersion: 1,
    level,
    capabilities: capabilitiesFor(level),
    isPreset: blocks === undefined,
    formulaChosen: true,
    blocks: blocks ?? presetFor(level),
    updatedAt: null,
  });
}


/**
 * SMA-434 — two tests below date a fixture on « this month ». The fixture used
 * to read the wall clock at construction and the widget reads it again at
 * render (`blockMonth`): either side of midnight on the last day of a month
 * the two named different months, and the assertion failed at random. Both
 * now read ONE instant — mid-month at noon UTC, so the local month is the
 * same in every zone the suite may run in.
 */
const FROZEN_NOW = Date.UTC(2026, 8, 14, 12, 0, 0);

/**
 * Pins `Date` on `FROZEN_NOW` for the rest of the test; the file's `afterEach`
 * puts the real clock back. ONLY `Date` is faked: the timers stay real, so
 * `waitFor` and `findBy…` keep polling on the engine's own `setTimeout`.
 */
function freezeDate() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(FROZEN_NOW);
}

/** The widget keys the grid currently renders, in DOM order. */
const renderedKeys = () =>
  [...document.querySelectorAll('[data-widget]')].map((node) =>
    node.getAttribute('data-widget')
  );

function renderPage() {
  return render(
    <LanguageProvider>
      <UnitSystemProvider>
        <MemoryRouter>
          <GardensDashboard />
        </MemoryRouter>
      </UnitSystemProvider>
    </LanguageProvider>
  );
}

beforeEach(() => {
  localStorage.setItem('smartcrops-language', 'en');
  vi.mocked(fetchDashboardData).mockResolvedValue(dashboardWith([garden('g1', 'Casa Lolo')]));
  vi.mocked(saveDashboardPreferences).mockResolvedValue(undefined);
  // One garden, not located, no profile default: the Weather widget opens on
  // its invitation, which is what these page tests look at.
  vi.mocked(fetchDashboardWeather).mockResolvedValue(
    weatherFixture([], [linkFixture({ gardenId: 'g1', locationKey: null, source: null })])
  );
  vi.mocked(fetchProfile).mockResolvedValue({
    email: 'a@example.test',
    displayName: null,
    firstName: null,
    lastName: null,
    city: null,
    hasPassword: true,
  });
  servePreferences('gardener');
  // The catalogue the choice screen reads when a door opens it (SMA-448).
  vi.mocked(fetchFormulas).mockResolvedValue(catalogFor('gardener', { gardenCount: 1 }));
});

afterEach(() => {
  // Unmount FIRST (SMA-452): this hook runs before
  // Testing Library's automatic cleanup (vitest's `sequence.hooks = 'stack'`),
  // and the page sends its pending layout save as it unmounts — cleared first,
  // the mocks would record that write for the next test.
  cleanup();
  // The clock a test simulated goes back to the engine's own — after the
  // unmount, which runs on the clock the test ran on.
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('GardensDashboard — grid from the stored preferences (SMA-336)', () => {
  it('renders the nine widgets of the Expert preset: the Key figures band first, then the Gardens and the Weather, Tips, To-do and Harvest, then This month, Counts and Statistics', async () => {
    // SMA-437 lot 1, PR B, step B1 — « en tête du preset Expert »; lot V3-08,
    // step S5 (A-15) — the Gardens, then the Weather, the preset without a
    // hole; then the alternative B (Alexandre, 29/09).
    servePreferences('expert');

    renderPage();

    await waitFor(() => expect(renderedKeys()).toHaveLength(9));
    expect(renderedKeys()).toEqual([
      'keyfigures',
      'gardens',
      'weather',
      'tips',
      'todo',
      'harvest',
      'month',
      'counters',
      'stats',
    ]);
  });

  // SMA-437 lot 1, PR B, step B4 — the band has its own body: its four
  // figures, as tiles, on the page's own aggregates. Without it the block fell
  // to the generic « Coming soon » shell.
  it('draws the Key figures band as its four tiles — on the page’s gardens — not as a « Coming soon » shell', async () => {
    servePreferences('expert');

    renderPage();

    const band = await waitFor(() => {
      const node = document.querySelector('[data-widget="keyfigures"]') as HTMLElement | null;
      expect(node).not.toBeNull();
      return node!;
    });
    const list = await within(band).findByRole('list', { name: 'Your four key figures' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
    // Casa Lolo, 4 × 3, nothing planted: twelve free cells.
    expect(within(band).getByText('Free cells: 12 — where to plant next')).toBeInTheDocument();
    expect(within(band).queryByText('Coming soon')).toBeNull();
  });

  // REWRITTEN by SMA-437's size stepper: it pinned « NO corner grip » by the
  // grip's name. What the one-size band does not get is the size pill now.
  it('gives the band three Edit-mode controls — hide, move, options — and NO size pill: it has one size (C28)', async () => {
    servePreferences('expert');

    renderPage();
    // « Edit » is drawn, DISABLED, while the layout loads: a click then is lost.
    const edit = await screen.findByRole('button', { name: 'Edit' });
    await waitFor(() => expect(edit).toBeEnabled());
    fireEvent.click(edit);

    expect(await screen.findByRole('button', { name: 'Hide Key figures' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move Key figures' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Key figures options' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: /^Size of Key figures/ })).toBeNull();
    expect(document.querySelector('[data-widget="keyfigures"]')!.parentElement!.querySelector('[data-size-step]')).toBeNull();
    // …while a widget with several sizes has its pill.
    expect(screen.getByRole('group', { name: /^Size of Weather/ })).toBeInTheDocument();
  });

  it('leaves the level’s hidden widgets out of the grid', async () => {
    servePreferences('gardener');

    renderPage();

    await waitFor(() => expect(renderedKeys()).toHaveLength(6));
    expect(renderedKeys()).toEqual([
      'weather',
      'gardens',
      'tips',
      'month',
      'todo',
      'counters',
    ]);
    expect(
      screen.queryByRole('heading', { level: 2, name: 'Statistics' })
    ).toBeNull();
    // By ROLE, not by text (round 3, E″7). « Harvest » is a widget title AND a
    // column label of the Gardens table, so a page-wide text query answers on
    // either — and this assertion means « the widget is off the grid ».
    expect(
      screen.queryByRole('heading', { level: 2, name: 'Harvest' })
    ).toBeNull();
  });

  it('applies the STORED order, not the preset order', async () => {
    const blocks = presetFor('gardener');
    const [weather, gardens] = [blocks[0]!, blocks[1]!];
    blocks[0] = gardens;
    blocks[1] = weather;
    servePreferences('gardener', blocks);

    renderPage();

    await waitFor(() => expect(renderedKeys()).toHaveLength(6));
    expect(renderedKeys().slice(0, 2)).toEqual(['gardens', 'weather']);
  });

  it('renders the Gardens widget at the stored SIZE — Medium is the compact list', async () => {
    // A stored Gardener layout with Gardens in Medium — what the Novice
    // preset used to show, before the Novice had a page of its own (SMA-448,
    // lot F2).
    servePreferences(
      'gardener',
      presetFor('gardener').map((block) => (block.key === 'gardens' ? { ...block, size: 'medium' } : block))
    );

    renderPage();

    // Gardens in Medium: one-line link rows, not the Large comparison table.
    //
    // ADAPTED by round 2 (V12). This used to read the ABSENCE of the Delete
    // button as the sign of a Medium widget, because the frozen design put
    // rename and delete on the table only. That is exactly the defect V12
    // names: Novice is the preset that shows this widget in Medium, so it was
    // the one account with no way to rename or delete a garden at all. Both
    // buttons are on both sizes now, and what separates the sizes is the
    // table — which is what this asserts instead.
    await screen.findByRole('link', { name: 'Open Casa Lolo' });
    const widget = document.querySelector('[data-widget="gardens"]')!;
    expect(widget.querySelector('table')).toBeNull();
    expect(
      within(widget as HTMLElement).getByRole('button', {
        name: 'Delete Casa Lolo',
      })
    ).toBeInTheDocument();
  });

  it('renders the Gardens widget at Large as the comparison table', async () => {
    servePreferences('gardener');

    renderPage();

    expect(
      await screen.findByRole('button', { name: 'Delete Casa Lolo' })
    ).toBeInTheDocument();
    expect(
      document.querySelector('[data-widget="gardens"] table')
    ).toBeInTheDocument();
  });
});

describe('GardensDashboard — header (SMA-336)', () => {
  it('shows the page title, the WHOLE meta line and the level chip', async () => {
    // ROUND 4 (A3). `Main.dc.html` writes three figures under the title —
    // `<div class="meta">3 jardins · 128 plantes · 42,5 m²</div>` — and the
    // page printed the first alone. The fixture garden is 4 × 3 at 50 cm, so
    // 12 active cells at 0.25 m² make 3 m², and it holds no placement.
    //
    // Scoped to the header: the Gardens widget's own chip carries the garden
    // count too, and both saying "1 garden" is the point, not an ambiguity.
    renderPage();

    const heading = await screen.findByRole('heading', { name: 'My Gardens' });
    await waitFor(() =>
      expect(
        within(heading.parentElement!).getByText('1 garden · 0 plants · 3.0 m²')
      ).toBeInTheDocument()
    );
    expect(await screen.findByText('Gardener view')).toBeInTheDocument();
  });

  it('derives the surface from the plans, and each figure agrees with its own number', async () => {
    // Three cardinalities in one sentence: i18next selects a plural form from
    // ONE `count`, so a single string could only ever agree with the first —
    // « 2 gardens · 1 plants ». Each figure is its own plural-aware fragment.
    //
    // The surface is DERIVED here (decision D9): the aggregate transports
    // plans, not areas, and `totals` carries no surface at all. Two gardens of
    // 4 × 3 at 50 cm make 6 m².
    // The placement sits on a GARDEN and the totals follow (round 7, S19 —
    // Extension #6-16): the fixture used to pin `placementCount: 1` over two
    // gardens holding none, an aggregate the server never emits, on which the
    // test passed even if the page derived the figure from the gardens.
    vi.mocked(fetchDashboardData).mockResolvedValue(
      dashboardWith([
        garden('g1', 'Terrasse', { placementCount: 1, varietyCount: 1 }),
        garden('g2', 'Balcon'),
      ])
    );

    renderPage();

    const heading = await screen.findByRole('heading', { name: 'My Gardens' });
    await waitFor(() =>
      expect(
        within(heading.parentElement!).getByText('2 gardens · 1 plant · 6.0 m²')
      ).toBeInTheDocument()
    );
  });

  // SMA-437 lot 1, PR A, step A6 (A-N16) — « 2,66 ha », never « 26 642 m² »:
  // hectares beyond 10 000 m², two decimals at most, no useless zero.
  it('writes the surface in hectares beyond 10 000 m² — « 1.01 ha » (SMA-437, A-N16)', async () => {
    // 101 × 100 cells of 1 m: 10 100 m² — beyond 10 000, so « 1.01 ha ».
    vi.mocked(fetchDashboardData).mockResolvedValue(
      dashboardWith([garden('g1', 'Domaine', { width: 101, height: 100, cellSize: '1m' })])
    );

    renderPage();

    const heading = await screen.findByRole('heading', { name: 'My Gardens' });
    const meta = await within(heading.parentElement!).findByText('1 garden · 0 plants · 1.01 ha');
    expect(meta.textContent).toContain('1.01\u00a0ha');
  });

  it('never lets a figure and its unit part at a line end: a NO-BREAK space before « m² » (SMA-437, pre-flight constat 19)', async () => {
    // The contract (§ 5.3): « espace insécable […] avant m² ». The meta line
    // wrote an ordinary space, which a line may break at.
    renderPage();

    const heading = await screen.findByRole('heading', { name: 'My Gardens' });
    const meta = await within(heading.parentElement!).findByText('1 garden · 0 plants · 3.0 m²');
    expect(meta.textContent).toContain('3.0\u00a0m²');
    expect(meta.textContent).not.toContain('3.0 m²');
  });

  it('marks the chip « adjusted » when the layout diverges from its preset', async () => {
    const blocks = presetFor('gardener');
    blocks[0]!.size = 'large';
    servePreferences('gardener', blocks);

    renderPage();

    expect(
      await screen.findByText('Gardener view · adjusted')
    ).toBeInTheDocument();
  });

  it('puts the artboard’s own glyph in front of the level chip (A10-11)', async () => {
    // `Main.dc.html` writes `<span class="lvl"><svg class="ic" …/>Vue
    // Jardinier</span>`, and gives each of the four header elements a glyph;
    // this was the one without. The path matches `@mui/icons-material`'s `Tune`
    // attribute for attribute.
    renderPage();

    const chip = (await screen.findByText('Gardener view')).closest(
      '.MuiChip-root'
    )!;
    expect(
      chip.querySelector('svg[data-testid="TuneOutlinedIcon"]')
    ).not.toBeNull();
  });

  it('draws the level chip at `.lvl`’s 32 px, and the two buttons with the artboard’s glyphs (N5-5 / N5-6 / N5-7)', async () => {
    // `.lvl { height: 32px; padding: 0 13px 0 10px; border-radius: 16px; gap:
    // 7px; font-size: 13px; font-weight: 600 }` — a `size="small"` chip was
    // 24 px. « Modifier » draws `EditOutlined`, « Créer un jardin » draws
    // `Add`, both matched attribute for attribute in `Main.dc.html`.
    renderPage();

    const chip = (await screen.findByText('Gardener view')).closest('.MuiChip-root')!;
    const rules = rulesFor(chip).replace(/\s+/g, '');
    expect(rules).toContain('height:32px');
    expect(rules).toContain('border-radius:16px');
    expect(rules).toContain('font-size:13px');
    expect(rules).toContain('font-weight:600');

    const edit = screen.getByRole('button', { name: 'Edit' });
    expect(edit.querySelector('svg[data-testid="EditOutlinedIcon"]')).not.toBeNull();
    const create = screen.getByRole('button', { name: 'Create Garden' });
    expect(create.querySelector('svg[data-testid="AddIcon"]')).not.toBeNull();
  });

  it('keeps the four header glyphs distinct from one another (A10-11)', async () => {
    // The sliders of `Tune` belong to the level chip; the artboard puts the
    // four squares of `DashboardCustomizeOutlined` on « Personnaliser », and
    // the page had the two swapped. Restoring the chip's glyph without moving
    // this one would have drawn the same sliders twice, side by side.
    renderPage();

    const customize = await screen.findByRole('button', { name: 'Customize' });
    expect(
      customize.querySelector(
        'svg[data-testid="DashboardCustomizeOutlinedIcon"]'
      )
    ).not.toBeNull();
    expect(
      customize.querySelector('svg[data-testid="TuneOutlinedIcon"]')
    ).toBeNull();
  });

  it('offers Edit, Customize and Create Garden outside the Edit mode', async () => {
    renderPage();

    // ENABLED is a state the page reaches one render after the preferences
    // land, not a property of the first paint — `findByRole` resolves on that
    // first paint, so the enabled state is WAITED for, as `openPanel` does.
    // Edit and Customize share one `disabled` expression: once Edit is
    // enabled, the same render enabled Customize.
    const edit = await screen.findByRole('button', { name: 'Edit' });
    await waitFor(() => expect(edit).toBeEnabled());
    expect(screen.getByRole('button', { name: 'Customize' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Create Garden' })).toBeEnabled();
  });
});

describe('GardensDashboard — page states (SMA-336)', () => {
  it('shows a skeleton grid while the preferences load, then the widgets', async () => {
    let resolve!: (value: unknown) => void;
    vi.mocked(fetchDashboardPreferences).mockReturnValue(
      new Promise((r) => {
        resolve = r as (value: unknown) => void;
      }) as ReturnType<typeof fetchDashboardPreferences>
    );

    const { container } = renderPage();

    expect(container.querySelectorAll('.MuiSkeleton-root').length).toBeGreaterThan(0);
    expect(renderedKeys()).toHaveLength(0);

    resolve({
      schemaVersion: 1,
      level: 'gardener',
      capabilities: capabilitiesFor('gardener'),
      isPreset: true,
      formulaChosen: true,
      blocks: presetFor('gardener'),
      updatedAt: null,
    });

    await waitFor(() => expect(renderedKeys()).toHaveLength(6));
  });

  it('never shows a blank page: a failed load offers a retry that reloads', async () => {
    vi.mocked(fetchDashboardPreferences)
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({
        schemaVersion: 1,
        level: 'gardener',
        capabilities: capabilitiesFor('gardener'),
        isPreset: true,
        formulaChosen: true,
        blocks: presetFor('gardener'),
        updatedAt: null,
      });

    renderPage();

    expect(
      await screen.findByText('Couldn’t load your dashboard.')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(renderedKeys()).toHaveLength(6));
    expect(fetchDashboardPreferences).toHaveBeenCalledTimes(2);
  });

  it('a widget’s Retry says a request is out, instead of taking a click that changes nothing (round 7, S33 — Extension #7-17)', async () => {
    // The aggregate fails; the three data widgets show their error and a
    // Retry. `loading` never returns to `true` (a refetch keeps the figures —
    // or the error — on screen, SMA-288 / SMA-421) and `loadError` is cleared
    // only by an answer, so the click used to change nothing a widget could
    // read until the response landed. The button now disables itself while
    // the replacement is in flight, and comes back with the answer.
    let answer: (data: DashboardData) => void = () => {};
    vi.mocked(fetchDashboardData)
      .mockRejectedValueOnce(new Error('boom'))
      .mockImplementationOnce(
        () =>
          new Promise<DashboardData>((resolve) => {
            answer = resolve;
          })
      );
    servePreferences('gardener');

    // The layout HELD, then landed inside `act` — the aggregate's failure lands
    // with it —: the errors are read without a wait.
    const landLayout = hold(fetchDashboardPreferences);
    renderPage();
    await landLayout();
    const counters = () =>
      within(document.querySelector('[data-widget="counters"]') as HTMLElement);
    // More than one widget shows a Retry button here: the Counters one is the witness.
    const button = counters().getByRole('button', { name: 'Try again' });
    expect(button).toBeEnabled();

    fireEvent.click(button);

    // Still the error, still the button — disabled, because the request is out.
    await waitFor(() => expect(counters().getByRole('button', { name: 'Try again' })).toBeDisabled());
    expect(counters().getByText('Couldn’t load your dashboard.')).toBeInTheDocument();
    expect(fetchDashboardData).toHaveBeenCalledTimes(2);

    answer(dashboardWith([garden('g1', 'Casa Lolo')]));

    await waitFor(() => expect(counters().queryByRole('button', { name: 'Try again' })).toBeNull());
    expect(await screen.findByText('Casa Lolo')).toBeInTheDocument();
  });

  it('disables Edit and Customize while the layout is unavailable', async () => {
    vi.mocked(fetchDashboardPreferences).mockRejectedValue(new Error('boom'));

    renderPage();

    await screen.findByText('Couldn’t load your dashboard.');
    expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Customize' })).toBeDisabled();
  });
});

describe('GardensDashboard — the widget shells still waiting for data (SMA-336)', () => {
  const INVITATIONS_EN: Array<[string, string]> = [
    // Weather LEFT this list in PR 3b/5: it carries the weather aggregate now,
    // and its invitation has a field behind it — see the two tests below.
    // Tips LEFT it in PR 4b/5: it derives its advice from the plans, the
    // catalog and the weather — `TipsBlock.test.tsx` covers what it shows,
    // and the test below what it says on a page with nothing planted.
    // To do today LEFT this list in PR 3b/5 (step 8): it derives its tasks
    // from the weather aggregate — `TodoBlock.test.tsx` covers what it shows.
    // This month LEFT it in PR 4a/5: it carries the calendar of the placed
    // varieties now — `MonthBlock.test.tsx` covers what it shows.
    // Counts by variety and Statistics LEFT this list in PR 2/5: they carry
    // real data now, and their own tests cover what they show.
    [
      'Harvest',
      'Your plants have no growth stage yet — the estimate can’t count them.',
    ],
  ];

  it.each(INVITATIONS_EN)(
    'the %s widget states honestly that its data is not here yet',
    async (title, sentence) => {
      servePreferences('expert');

      renderPage();

      // By ROLE: since PR 2/5 the Gardens table labels WEATHER and HARVEST
      // columns, so those two words match a column header as well as a title.
      expect(
        await screen.findByRole('heading', { level: 2, name: title })
      ).toBeInTheDocument();
      expect(screen.getByText(sentence)).toBeInTheDocument();
    }
  );

  it('every invitation carries the « Coming soon » mention', async () => {
    servePreferences('expert');

    renderPage();

    await waitFor(() => expect(renderedKeys()).toHaveLength(9));
    // ONE shell — Harvest, and Harvest alone: Gardens, Counts by variety,
    // Statistics, Weather and To do today carry data, This month joined them
    // in PR 4a/5, Tips in PR 4b/5 and the Key figures band in SMA-437 lot 1
    // (PR B, step B4).
    expect(screen.getAllByText('Coming soon')).toHaveLength(1);
    expect(screen.queryByText('Coming soon', { selector: '[data-widget="tips"] *' })).toBeNull();
  });

  it('the Tips widget carries its own body (PR 4b/5): with nothing planted, its honest sentence, not « Coming soon »', async () => {
    servePreferences('expert');

    renderPage();

    expect(await screen.findByRole('heading', { level: 2, name: 'Tips' })).toBeInTheDocument();
    const card = document.querySelector('[data-widget="tips"]') as HTMLElement;
    expect(card).toHaveTextContent('No plant placed yet — tips arrive with your plantings.');
    expect(within(card).queryByText('Coming soon')).toBeNull();
  });

  it('the Weather widget offers the city field and « Use » in its invitation (PR 3b/5, decision R4 lifted)', async () => {
    // R4 held while no endpoint stood behind the field; the geocoding and
    // location endpoints of PR 3a/5 do now, so the frozen design's field is
    // drawn — disabled « Use » until a place is picked from the list.
    servePreferences('expert');

    renderPage();

    await screen.findByText('The weather needs to know where your gardens are.');
    expect(screen.getByLabelText('City')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use' })).toBeDisabled();
    expect(screen.queryByText('Coming soon', { selector: '[data-widget="weather"] *' })).toBeNull();
  });

  it('the Weather widget has NO title row: the place stands as its title (arbitrage Q1)', async () => {
    servePreferences('expert');

    renderPage();

    await screen.findByText('The weather needs to know where your gardens are.');
    const card = document.querySelector('[data-widget="weather"]') as HTMLElement;
    expect(within(card).queryByRole('heading', { level: 2 })).toBeNull();
    expect(card).toHaveAttribute('role', 'region');
    expect(card).toHaveAttribute('aria-label', 'Weather');
    // The seven others keep their h2 (amendments A1 / A2, untouched).
    expect(screen.getByRole('heading', { level: 2, name: 'Gardens' })).toBeInTheDocument();
  });

  it('renders the invitations in French too', async () => {
    localStorage.setItem('smartcrops-language', 'fr');
    servePreferences('expert');

    renderPage();

    expect(
      await screen.findByText(
        'La météo a besoin de savoir où se trouvent vos jardins.'
      )
    ).toBeInTheDocument();
    // Tips carries its own body since PR 4b/5 — its French empty sentence,
    // where its « bientôt » shell used to be.
    expect(
      screen.getByText('Aucune plante placée — les conseils arrivent avec vos plantations.')
    ).toBeInTheDocument();
    expect(screen.getAllByText('Bientôt disponible')).toHaveLength(1);
    expect(screen.getByLabelText('Ville')).toBeInTheDocument();
  });
});

describe('GardensDashboard — invitation layout (SMA-336 round 1, V3)', () => {
  it('gives the invitation an intrinsic height instead of stretching it', async () => {
    // V3: the tinted panel used to fill a Large card top to bottom. It now
    // takes the height of what it says and sits in the middle.
    servePreferences('expert');

    renderPage();

    await screen.findByText('The weather needs to know where your gardens are.');
    const panel = document.querySelector('[data-invite-panel]') as HTMLElement;
    const style = getComputedStyle(panel);

    expect(style.flexGrow).not.toBe('1');
    expect(style.height).not.toBe('100%');
    expect(style.margin).toBe('auto');
    expect(style.maxWidth).toBe('360px');
  });

  it('stays compact on a phone, where the grid row is 200px at least (round 2, V5)', async () => {
    // V3 held on a desktop and not on a phone, and the breakpoint-conditioned
    // rule behind that is `DashboardGrid`'s `gridAutoRows: {xs: minmax(200px,
    // auto), sm: 273px}`. A 200px card leaves about 128px of body once its
    // 20px padding, its title row and its 12px gap are taken; the stacked
    // panel — 44px disc ABOVE the sentence above « Bientôt disponible » —
    // needed about 164px, so it overflowed and the card's `overflow: hidden`
    // clipped a dashed frame edge to edge. The frozen artboards draw `.inv` as
    // a ROW (disc beside the text): the same words then need about 119px. No
    // media query is involved, which is what makes the rule hold at EVERY
    // width — the mobile lot let the phone row GROW past 200px, it did not
    // let a panel need it.
    servePreferences('gardener');

    renderPage();

    await screen.findByText('The weather needs to know where your gardens are.');
    const panel = document.querySelector('[data-invite-panel]') as HTMLElement;

    // The phone geometry the panel has to fit inside: one column, rows of
    // 200px at least (SMA-336 mobile lot, D1).
    const gridRules = emittedRules(gridNode());
    expect(gridRules.some((text) => text.includes('grid-template-columns:1fr'))).toBe(true);
    expect(gridRules.some((text) => text.includes('grid-auto-rows:minmax(200px, auto)'))).toBe(true);

    const panelRules = emittedRules(panel);
    expect(panelRules.length).toBeGreaterThan(0);
    // Not stacked: that is the ~56px the phone card does not have.
    expect(panelRules.some((text) => text.includes('flex-direction:column'))).toBe(false);
    // And nothing keyed on a breakpoint, so no width restores the stretch.
    expect(panelRules.some((text) => text.includes('@media'))).toBe(false);
  });

  it('gives the invitation icon a fixed disc that never squeezes the text', async () => {
    servePreferences('gardener');

    renderPage();

    await screen.findByText('The weather needs to know where your gardens are.');
    const panel = document.querySelector('[data-invite-panel]') as HTMLElement;
    const disc = panel.firstElementChild as HTMLElement;

    // `.inv-ic` of the frozen artboards: 34px, `flex-shrink: 0` — the sentence
    // wraps beside it instead of the disc collapsing on a narrow card.
    expect(getComputedStyle(disc).width).toBe('34px');
    expect(getComputedStyle(disc).flexShrink).toBe('0');
  });


  it('draws the tinted ground and the dashed border around the content only', async () => {
    servePreferences('expert');

    renderPage();

    await screen.findByText('The weather needs to know where your gardens are.');
    const panel = document.querySelector('[data-invite-panel]') as HTMLElement;

    expect(getComputedStyle(panel).border).toContain('dashed');
  });

  it('gives every garden one comparable row in the Large table', async () => {
    // The V3 rule was written for the card grid: two gardens must not leave
    // half a Large card empty. The Large body is the comparison table now, and
    // the equivalent statement is stronger — one row per garden, each carrying
    // the same labelled columns, so two gardens are actually comparable.
    vi.mocked(fetchDashboardData).mockResolvedValue(
      dashboardWith([garden('g1', 'Casa Lolo'), garden('g2', 'Le Potager')])
    );
    servePreferences('gardener');

    renderPage();

    await screen.findByText('Casa Lolo');
    const widget = document.querySelector('[data-widget="gardens"]')!;
    const table = widget.querySelector('table');

    expect(table).not.toBeNull();
    expect(table!.querySelectorAll('tbody tr')).toHaveLength(2);
    // SIX labelled columns plus the actions cell — the frozen design's own
    // arbitration, measured: seven labelled columns need 590 px and a Large
    // card offers 516. WEATHER is among them because the Gardener preset shows
    // the Weather widget; HARVEST is not, because it hides the Harvest one.
    //
    // Round 1 (E18): the RAW list, blanks included. The `.filter(Boolean)` this
    // replaces discarded a seventh, empty `th` that the production headers
    // array emitted — so the assertion read as « six columns and an Actions
    // header » while the table declared one more column than any row filled.
    // A blank header is exactly what this test has to be able to see.
    const headerTexts = [...table!.querySelectorAll('thead th')].map(
      (th) => th.textContent?.trim() ?? ''
    );
    expect(headerTexts).toEqual([
      'Garden',
      'Plants',
      'Occupancy',
      'Exposure',
      'Weather',
      'Modified',
      'Actions',
    ]);

    // The ACTIONS header is screen-reader-only — it names a column of icon
    // buttons — and it uses MUI's shared `visuallyHidden` since round 1 (E11 /
    // G3) instead of a local copy of the same six declarations. Still hidden by
    // clip, still announced.
    const actionsHeader = [...table!.querySelectorAll('thead th')].at(-1)!;
    expect(actionsHeader.textContent).toBe('Actions');
    const label = actionsHeader.querySelector('span')!;
    const hidden = getComputedStyle(label);
    expect(hidden.position).toBe('absolute');
    expect(hidden.overflow).toBe('hidden');
    expect(hidden.whiteSpace).toBe('nowrap');
    expect(hidden.width).toBe('1px');
    expect(hidden.height).toBe('1px');

    // And the invariant the blank header broke (round 1, E9 / G2): every body
    // row fills exactly as many cells as the head declares columns. Without it
    // the ACTIONS header sat one column right of the actions cells, and
    // assistive technology announced « Modified » over the edit and delete
    // buttons.
    // Cells, not `td`s: the identity cell is the row's `th` since round 7
    // (S31), and it fills a column like the others.
    const bodyRows = [...table!.querySelectorAll('tbody tr')];
    expect(bodyRows).not.toHaveLength(0);
    for (const row of bodyRows) {
      expect(row.querySelectorAll('th, td')).toHaveLength(headerTexts.length);
      expect(row.querySelectorAll('th[scope="row"]')).toHaveLength(1);
    }
  });
});

describe('GardensDashboard — headings and dialogs (SMA-336 round 1)', () => {
  it('makes the page title the h1 and the widget titles h2', async () => {
    // Round 1 (E16 / G5).
    servePreferences('gardener');

    renderPage();

    const title = await screen.findByRole('heading', { level: 1 });
    expect(title).toHaveTextContent('My Gardens');
    const widgetTitles = await screen.findAllByRole('heading', { level: 2 });
    expect(widgetTitles.map((node) => node.textContent)).toContain('Gardens');
  });

  it('resets the create form on every close path', async () => {
    // Round 1 (E15): the name and the error used to survive a cancel.
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Create Garden' }));
    const name = await screen.findByLabelText(/Name/);
    fireEvent.change(name, { target: { value: 'Half-typed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    // The dialog unmounts after its exit transition; the header button is
    // behind the modal until then.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByDisplayValue('Half-typed')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Create Garden' }));
    expect(await screen.findByLabelText(/Name/)).toHaveValue('');
  });

  it('keeps every control out of the row link', async () => {
    // Round 1 (E7), kept through PR 2/5: a <button> nested in an <a> is invalid
    // HTML that assistive technology cannot resolve into two targets. The
    // « See more » toggle it was written for went with the card body — the Large
    // widget is a table and shows no description — but the rule outlived it: the
    // row still puts a link and two buttons side by side.
    vi.mocked(fetchDashboardData).mockResolvedValue(
      dashboardWith([garden('g1', 'Casa Lolo', { description: 'x'.repeat(120) })])
    );
    servePreferences('gardener');

    renderPage();

    const link = await screen.findByRole('link', { name: /Casa Lolo/ });
    expect(link.querySelector('button')).toBeNull();

    for (const name of ['Edit Casa Lolo', 'Delete Casa Lolo']) {
      expect(screen.getByRole('button', { name }).closest('a')).toBeNull();
    }
  });
});

describe('GardensDashboard — the widget header (round 4, A1 / A2)', () => {
  it('opens every widget title on a primary-coloured glyph', async () => {
    // The artboards put one before every `<span class="hd-t">`:
    //   <div class="hd"><svg class="ic" width="18" …/><span class="hd-t">…
    //   .hd .ic { color: var(--prim); }
    // The implementation had none at all — Alexandre: « il n'y a pas les logos
    // non plus ».
    renderPage();
    await screen.findByText('Gardener view');

    for (const card of document.querySelectorAll('[data-widget]')) {
      if (card.getAttribute('data-widget') === 'weather') {
        // The declared exception (PR 3b/5, arbitrage Q1): the one widget the
        // artboards do not title has no title row at all — the place line is
        // its title — and names itself as a region instead.
        expect(card.querySelector('h2')).toBeNull();
        expect(card).toHaveAttribute('role', 'region');
        continue;
      }
      const heading = card.querySelector('h2')!;
      const glyph = heading.previousElementSibling;
      expect(glyph, `${card.getAttribute('data-widget')} has no title glyph`)
        .not.toBeNull();
      expect(glyph!.tagName.toLowerCase()).toBe('svg');
      // Decorative: the h2 beside it already names the widget, so the glyph is
      // not announced a second time.
      expect(glyph).toHaveAttribute('aria-hidden', 'true');
    }
  });

  it('writes the title at 15 px, not the artboard’s 13 (amendment A1)', async () => {
    // Alexandre, 10/09: « les titres en haut des widgets doivent être un peu
    // plus gros, avec une plus grande police ». Everything else about `.hd-t`
    // is the artboard's — 800, uppercase, .06em of tracking, muted.
    renderPage();
    await screen.findByText('Gardener view');

    const heading = document.querySelector('[data-widget] h2')!;
    const rules = rulesFor(heading).replace(/\s+/g, '');
    expect(rules).toContain('font-size:15px');
    expect(rules).toContain('font-weight:800');
    expect(rules).toContain('text-transform:uppercase');
    expect(rules).toContain('letter-spacing:0.06em');
  });

  it('gives each widget the glyph its artboard draws', async () => {
    // Identified rather than chosen (round 4, A2): every `<svg class="ic">` of
    // a `.hd` was matched path-for-path against `@mui/icons-material`, and four
    // entries moved — Tips, Today, Counts and Statistics were near-enough
    // guesses. MUI stamps the icon name in `data-testid`, which is what makes
    // the identification assertable rather than a comment.
    servePreferences('expert');
    renderPage();
    await screen.findByText('Expert view');

    const glyphOf = (key: string) =>
      document
        .querySelector(`[data-widget="${key}"] h2`)!
        .previousElementSibling!.getAttribute('data-testid');

    expect(glyphOf('gardens')).toBe('YardOutlinedIcon');
    expect(glyphOf('tips')).toBe('TipsAndUpdatesOutlinedIcon');
    expect(glyphOf('month')).toBe('CalendarMonthOutlinedIcon');
    expect(glyphOf('todo')).toBe('TaskAltOutlinedIcon');
    expect(glyphOf('counters')).toBe('LocalFloristOutlinedIcon');
    expect(glyphOf('stats')).toBe('InsightsOutlinedIcon');
    expect(glyphOf('harvest')).toBe('AgricultureOutlinedIcon');
    // Weather is the one widget the artboards do not title: since PR 3b/5
    // (arbitrage Q1) its card has no header at all — it opens on the place
    // line's pin, and its hero glyph is the condition's own (WeatherBlock's
    // tests). `BLOCK_ICONS.weather` still serves the Customize list.
    expect(document.querySelector('[data-widget="weather"] h2')).toBeNull();
  });
});

describe('GardensDashboard — Customize panel (SMA-336)', () => {
  const openPanel = async () => {
    renderPage();
    const customize = await screen.findByRole('button', { name: 'Customize' });
    // ENABLED, not merely present — the same trap `enterEditMode` and
    // `openCountersOptions` already guard against (round 1, E17). The page
    // renders Customize `disabled={loading || loadError}` from its very first
    // paint, and `findByRole` resolves on its first, synchronous check, so it
    // can hand back the disabled button; the enabling re-render is one
    // macrotask away, and so is the `setTimeout(0)` `findByRole` drains before
    // returning. Whichever fires first decides whether the click is swallowed.
    // CI run 34626480539 lost that race on two tests of this describe.
    await waitFor(() => expect(customize).toBeEnabled());
    fireEvent.click(customize);
    return await screen.findByRole('heading', { name: 'Customize' });
  };

  // SMA-448 — Alexandre, 27/09: « Pourquoi on peut
  // quand même switch de formule depuis le menu Personnaliser ? Il faut
  // centraliser cette fonctionnalité. » The panel used to offer the three
  // levels as radios with their taglines, and choosing one switched the
  // account's formula on the server (lot F1, S5). The choice screen is the one
  // place that switches now: the panel NAMES the formula and opens the screen.
  it('names the formula the page is on, with its tagline, and offers « Change formula » — no level to choose here (A1)', async () => {
    await openPanel();
    const panel = screen.getByRole('dialog', { name: 'Customize' });

    expect(within(panel).getByText('Gardener')).toBeInTheDocument();
    expect(within(panel).getByText('weather, tasks and counts')).toBeInTheDocument();
    expect(within(panel).queryAllByRole('radio')).toEqual([]);
    expect(within(panel).queryByText('the essentials, nothing more')).toBeNull();
    expect(within(panel).queryByText('everything, in large')).toBeNull();
    expect(within(panel).getByRole('button', { name: 'Change formula' })).toHaveAttribute('aria-haspopup', 'dialog');
  });

  // SMA-437, lot V3-07, P1 (contract A-16, Alexandre 28/09: « deux lignes par
  // widget (A) ») — the panel LISTS the formula's widgets, every one of them,
  // in the page's order: a hidden widget keeps its place, switched off. The
  // gallery of hidden widgets it replaces showed only those, as thumbnails.
  it('lists every widget of the formula in the page’s order — a hidden one at its place, switched off — as a reorderable list (A-16)', async () => {
    const blocks = presetFor('gardener');
    blocks.find((block) => block.key === 'tips')!.hidden = true;
    servePreferences('gardener', blocks);

    await openPanel();
    const panel = screen.getByRole('dialog', { name: 'Customize' });
    const list = within(panel).getByRole('list', { name: 'Your widgets' });
    const rows = within(list).getAllByRole('listitem');

    expect(rows.map((row) => row.querySelector('[data-panel-widget]')?.getAttribute('data-panel-widget'))).toEqual([
      'weather',
      'gardens',
      'tips',
      'month',
      'todo',
      'counters',
      'harvest',
    ]);
    expect(within(rows[2]!).getByRole('switch', { name: 'Show — Tips' })).not.toBeChecked();
    expect(within(rows[0]!).getByRole('switch', { name: 'Show — Weather' })).toBeChecked();
    expect(within(rows[6]!).getByRole('switch', { name: 'Show — Harvest' })).not.toBeChecked();
  });

  it('names the drawer for assistive technology', async () => {
    // Round 1 (E5): the heading was a plain Typography with nothing tying it
    // to the dialog, so it was announced unnamed. The level group it also
    // named is gone (A1): there is no group to name.
    await openPanel();

    expect(screen.getByRole('dialog', { name: 'Customize' })).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  // SMA-448, lot F1, S5 — this test used to pin « choosing a level applies its
  // preset and persists it »: the page wrote the Expert preset over the layout
  // it left (V4, fact F1 of the contract). Since lot F1 the choice switches the
  // account's formula on the server, and it is made on the
  // choice screen the panel's link opens; the page draws what the server then
  // holds — here the Expert preset, for a formula never visited.
  it('« Change formula » opens the choice screen; choosing Expert there switches the formula on the server, then the page draws the layout the server holds', async () => {
    vi.mocked(changeFormula).mockResolvedValue(undefined);
    await openPanel();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Customize' })).getByRole('button', { name: 'Change formula' }));
    const choice = await screen.findByRole('dialog', { name: 'Choose your formula' });
    // What the server holds once the account is Expert.
    servePreferences('expert');

    fireEvent.click(await within(choice).findByRole('button', { name: 'Choose Expert' }));

    // The Expert preset: the Key figures band, then the eight (PR B, B1).
    await waitFor(() => expect(renderedKeys()).toHaveLength(9));
    expect(await screen.findByText('Expert view')).toBeInTheDocument();
    expect(changeFormula).toHaveBeenCalledWith('expert');
    expect(saveDashboardPreferences).not.toHaveBeenCalled();
  });

  it('the reset names the current formula and restores its preset’s layout', async () => {
    const blocks = presetFor('gardener');
    blocks[2]!.hidden = true;
    servePreferences('gardener', blocks);

    await openPanel();
    expect(
      await screen.findByText('Gardener view · adjusted')
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Reset the Gardener layout' })
    );

    await waitFor(() => expect(renderedKeys()).toHaveLength(6));
    expect(await screen.findByText('Gardener view')).toBeInTheDocument();
  });

  // SMA-437, lot V3-07, P2 (contract A-17; V3-07 § 6, « (a) inerte ») — on
  // the preset the reset has nothing to put back: inert, and it says why.
  // Once the layout moves it puts it back, the region says so, and the focus
  // stays on the button that has just turned inert.
  it('the reset is inert on the starting layout and says why; once the layout moves, it puts it back, says so, and keeps the focus', async () => {
    await openPanel();
    const reset = screen.getByRole('button', { name: 'Reset the Gardener layout' });
    expect(reset).toHaveAttribute('aria-disabled', 'true');
    expect(reset).toBeEnabled();
    expect(within(screen.getByRole('dialog', { name: 'Customize' })).getByText('This is already the starting layout.')).toBeInTheDocument();
    fireEvent.click(reset);
    expect(panelSaid().textContent).toBe('');

    fireEvent.click(within(panelRow('tips')).getByRole('switch', { name: 'Show — Tips' }));
    await waitFor(() => expect(reset).not.toHaveAttribute('aria-disabled'));
    expect(
      within(screen.getByRole('dialog', { name: 'Customize' })).getByText(
        'Puts this formula’s widgets back in their starting layout: the order, the sizes, what is shown. Each widget’s own settings (key figures, sorts, columns, photos) are kept.'
      )
    ).toBeInTheDocument();

    reset.focus();
    fireEvent.click(reset);

    await waitFor(() => expect(renderedKeys()).toContain('tips'));
    expect(panelSaid().textContent).toBe('The Gardener layout is restored.');
    expect(reset).toHaveAttribute('aria-disabled', 'true');
    expect(document.activeElement).toBe(reset);
  });

  it('puts a glyph in front of the reset, as the artboard has it (A10-12)', async () => {
    // `A7Personnaliser.dc.html` draws this control as a `.lnk` opening on an
    // 18 px `<svg class="ic">` whose path is `RestartAltOutlined`.
    await openPanel();

    const reset = screen.getByRole('button', {
      name: 'Reset the Gardener layout',
    });
    expect(
      reset.querySelector('svg[data-testid="RestartAltOutlinedIcon"]')
    ).not.toBeNull();
  });

  /** The panel's own live region — by its attribute: dnd-kit renders a silenced one of its own. */
  const panelSaid = () =>
    screen.getByRole('dialog', { name: 'Customize' }).querySelector('[data-customize-said]') as HTMLElement;
  /** A row of the panel's list, by its widget. */
  const panelRow = (key: string) =>
    screen.getByRole('dialog', { name: 'Customize' }).querySelector(`[data-panel-widget="${key}"]`)!.closest('li') as HTMLElement;

  // SMA-437, lot V3-07, P1 (A-16) — what the list changes, the PAGE shows:
  // the list writes the layout the grid draws, the Edit mode's own state.
  it('▲ in the list moves the widget on the page too — the focus stays on ▲, and the region says the new place', async () => {
    await openPanel();
    const up = within(panelRow('gardens')).getByRole('button', { name: 'Move “Gardens” up' });
    up.focus();

    fireEvent.click(up);

    await waitFor(() => expect(renderedKeys().slice(0, 2)).toEqual(['gardens', 'weather']));
    expect(document.activeElement).toBe(within(panelRow('gardens')).getByRole('button', { name: 'Move “Gardens” up' }));
    expect(panelSaid().textContent).toBe('“Gardens” moves to 1st place.');
  });

  it('the switch shows a hidden widget on the page AT ITS PLACE, and hides it again — its row never moves', async () => {
    const blocks = presetFor('gardener');
    blocks.find((block) => block.key === 'tips')!.hidden = true;
    servePreferences('gardener', blocks);
    await openPanel();
    expect(renderedKeys()).not.toContain('tips');

    fireEvent.click(within(panelRow('tips')).getByRole('switch', { name: 'Show — Tips' }));

    await waitFor(() => expect(renderedKeys()).toEqual(['weather', 'gardens', 'tips', 'month', 'todo', 'counters']));
    expect(panelSaid().textContent).toBe('“Tips” shown.');

    fireEvent.click(within(panelRow('tips')).getByRole('switch', { name: 'Show — Tips' }));

    await waitFor(() => expect(renderedKeys()).not.toContain('tips'));
    expect(panelSaid().textContent).toBe('“Tips” hidden.');
    const list = within(screen.getByRole('dialog', { name: 'Customize' })).getByRole('list', { name: 'Your widgets' });
    expect(within(list).getAllByRole('listitem').indexOf(panelRow('tips'))).toBe(2);
  });

  it('a size chosen in the list is the widget’s size on the page — the Weather from Medium to Large, two rows', async () => {
    await openPanel();
    expect(rulesFor(slotOf('weather'))).toContain('grid-row:span 1');

    fireEvent.click(within(within(panelRow('weather')).getByRole('group', { name: 'Size of “Weather”' })).getByRole('button', { name: 'Large' }));

    await waitFor(() => expect(rulesFor(slotOf('weather'))).toContain('grid-row:span 2'));
    expect(panelSaid().textContent).toBe('“Weather” set to Large.');
  });

  it('what the Edit mode changes, the list shows: a widget hidden on the page is switched off in the list, at its place — one state (§ 4.9)', async () => {
    renderPage();
    const edit = await screen.findByRole('button', { name: 'Edit' });
    await waitFor(() => expect(edit).toBeEnabled());
    fireEvent.click(edit);
    fireEvent.click(await screen.findByRole('button', { name: 'Hide Tips' }));
    await waitFor(() => expect(renderedKeys()).not.toContain('tips'));

    fireEvent.click(screen.getByRole('button', { name: 'Customize' }));
    await screen.findByRole('dialog', { name: 'Customize' });

    expect(within(panelRow('tips')).getByRole('switch', { name: 'Show — Tips' })).not.toBeChecked();
    const list = within(screen.getByRole('dialog', { name: 'Customize' })).getByRole('list', { name: 'Your widgets' });
    expect(within(list).getAllByRole('listitem').indexOf(panelRow('tips'))).toBe(2);
  });

  // SMA-448, lot F1, S5 — the panel offers the widgets of the FORMULA, as the
  // served capabilities list them: a block they do not permit is never
  // offered, whatever the layout carries — and never moved, never dropped.
  it('lists only the widgets the served capabilities permit — never a block they do not (R1)', async () => {
    servePreferences('gardener', [
      ...presetFor('gardener'),
      { key: 'stats', size: 'large', hidden: true },
    ]);

    await openPanel();
    const panel = screen.getByRole('dialog', { name: 'Customize' });

    expect(within(panel).getByText('Harvest')).toBeInTheDocument();
    expect(within(panel).queryByText('Statistics')).toBeNull();
    expect(panel.querySelector('[data-panel-widget="stats"]')).toBeNull();
    expect(within(panel).queryByRole('switch', { name: 'Show — Statistics' })).toBeNull();
  });

  // SMA-448 — the panel chooses no formula any
  // more: its « Change formula » opens the choice screen, where the choice is
  // made. What lot F1 pinned on the panel's radios — the switch
  // on the server, the panel inert while it flies, the panel closed when the
  // layout cannot be read back, the refusal said where the user acted —
  // holds through the screen the link opens.
  const openChoiceFromPanel = async () => {
    await openPanel();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Customize' })).getByRole('button', { name: 'Change formula' }));
    return await screen.findByRole('dialog', { name: 'Choose your formula' });
  };
  const chooseOnScreen = async (choice: HTMLElement, name: string) =>
    fireEvent.click(await within(choice).findByRole('button', { name }));
  /** The panel while the screen stands over it: MUI hides a modal's siblings from assistive technology. */
  const panelUnderTheScreen = () => screen.getByRole('dialog', { name: 'Customize', hidden: true });

  // SMA-448, lot F1, S5 — V4 on the page: choosing a formula — on the screen
  // the panel's link opens — switches it on the server, which keeps every
  // formula's layout; the page never writes the chosen formula's preset over
  // what the user arranged.
  it('choosing another formula from the panel — on the choice screen — switches it on the server; the page never writes its preset', async () => {
    vi.mocked(changeFormula).mockResolvedValue(undefined);
    const choice = await openChoiceFromPanel();
    // The offer found BEFORE the clock is simulated: no `findBy` advances under it.
    const expert = await within(choice).findByRole('button', { name: 'Choose Expert' });

    // From here the pause a write would wait is ADVANCED, never waited: only
    // `setTimeout` and `clearTimeout` are simulated, once the page is up.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(expert);
    // The switch leaves one step after the gesture, and lands: both inside `act`.
    await act(async () => {});
    expect(changeFormula).toHaveBeenCalledWith('expert');

    // Past the pause a write of the preset would have waited — and past the
    // exit of the screen the switch closed.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS + 100);
    });
    expect(
      vi.mocked(saveDashboardPreferences).mock.calls.filter(([saved]) => saved.level === 'expert')
    ).toEqual([]);
  });

  // SMA-448: while a switch is on the wire the
  // panel takes no gesture, so none can be made and then lost — its link to
  // the choice, its list and its reset are disabled until the page stands at
  // the new formula; the screen's own buttons with them. The list took the
  // gallery's « + » over (SMA-437, lot V3-07, A-16).
  it('while a switch is in flight the panel takes no gesture: its link, its list and its reset are disabled until the new formula stands', async () => {
    let release!: () => void;
    vi.mocked(changeFormula).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        })
    );
    const choice = await openChoiceFromPanel();

    await chooseOnScreen(choice, 'Choose Expert');
    await waitFor(() => expect(changeFormula).toHaveBeenCalledWith('expert'));

    expect(within(choice).getByRole('button', { name: 'Keep Gardener' })).toBeDisabled();
    expect(within(choice).getByRole('button', { name: 'Choose Novice' })).toBeDisabled();
    const panel = panelUnderTheScreen();
    expect(within(panel).getByRole('button', { name: 'Change formula', hidden: true })).toBeDisabled();
    expect(within(panel).getByRole('button', { name: 'Reset the Gardener layout', hidden: true })).toBeDisabled();
    expect(within(panel).getByRole('switch', { name: 'Show — Harvest', hidden: true })).toBeDisabled();
    expect(within(panel).getByRole('button', { name: 'Move “Harvest” up', hidden: true })).toBeDisabled();
    for (const pill of within(panel).getAllByRole('button', { name: 'Large', hidden: true })) expect(pill).toBeDisabled();

    servePreferences('expert');
    release();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Choose your formula' })).toBeNull());
    const panelAfter = screen.getByRole('dialog', { name: 'Customize' });
    expect(within(panelAfter).getByText('Expert')).toBeInTheDocument();
    expect(within(panelAfter).getByRole('button', { name: 'Change formula' })).toBeEnabled();
    expect(within(panelAfter).getByRole('button', { name: 'Reset the Expert layout' })).toBeEnabled();
  });

  // SMA-448: the switch lands but its layout
  // cannot be read back. The page used to keep the formula left on screen,
  // under its name, the panel still open on it; it shows its load error and
  // its retry — the panel and the screen closed, no « Changes not saved » for
  // a layout that was saved — and the retry brings the new formula.
  it('a switch whose layout cannot be read back closes the panel and the screen on the load error and its retry, which brings the new formula', async () => {
    vi.mocked(changeFormula).mockResolvedValue(undefined);
    const choice = await openChoiceFromPanel();
    vi.mocked(fetchDashboardPreferences).mockRejectedValueOnce(new Error('network'));

    await chooseOnScreen(choice, 'Choose Expert');

    expect(await screen.findByText('Couldn’t load your dashboard.')).toBeInTheDocument();
    // While the panel or the screen closes, the page behind is hidden from the
    // accessibility tree, and « Try again » with it. `hidden: true`, because
    // under the screen the panel is hidden too: a plain query would not see
    // it, and the wait would pass while it is still closing.
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Customize', hidden: true })).toBeNull());
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Choose your formula', hidden: true })).toBeNull());
    expect(renderedKeys()).toEqual([]);
    expect(screen.queryByText('Changes not saved')).toBeNull();

    servePreferences('expert');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(renderedKeys()).toHaveLength(9));
    expect(await screen.findByText('Expert view')).toBeInTheDocument();
  });

  // SMA-448 (Alexandre's visual finding, 26/09):
  // a formula the server refused showed « Changes not saved » in the header —
  // false, nothing was unsaved — and nothing else. The refusal and each
  // reason the server served are said where the user just acted — on the
  // choice screen —; the indicator says nothing false;
  // the formula and the layout stay.
  const refuseNovice = () =>
    vi.mocked(changeFormula).mockRejectedValue(
      new HttpStatusError('Request failed (409)', 409, {
        status: 409,
        code: 'formula.tooSmall',
        formula: 'novice',
        reasons: [
          { kind: 'gardens', have: 5, limit: 3 },
          { kind: 'size', gardenId: 'g1', width: 30, height: 30, maxWidth: 20, maxHeight: 20 },
        ],
      })
    );

  it('a formula the server refuses is said on the choice screen the panel opened, with each reason served — never « Changes not saved » — and the formula stays', async () => {
    refuseNovice();
    const choice = await openChoiceFromPanel();

    await chooseOnScreen(choice, 'Choose Novice');

    const said = await within(choice).findByText(
      'Can’t switch to Novice: 5 gardens for 3 at most and a garden of 30 × 30 cells for 20 × 20 at most'
    );
    expect(said).toHaveAttribute('role', 'status');
    expect(said).toHaveAttribute('aria-live', 'polite');
    expect(screen.queryByText('Changes not saved')).toBeNull();
    expect(screen.queryByText('Couldn’t load your dashboard.')).toBeNull();
    expect(within(choice).getByRole('button', { name: 'Keep Gardener' })).toBeInTheDocument();
    expect(within(choice).getByRole('button', { name: 'Choose Novice' })).toBeEnabled();
    expect(within(panelUnderTheScreen()).getByText('Gardener')).toBeInTheDocument();
    expect(renderedKeys()).toHaveLength(6);
  });

  // SMA-437, lot V3-07 — the panel has ONE region again, its list's (A-6,
  // A-16): born empty, polite. The refusal of a formula is still said on the
  // choice screen, in the screen's own region.
  it('the panel’s one region is its list’s, born empty; the screen’s is born empty and stays mounted, so what it then says is announced', async () => {
    await openPanel();
    const panel = screen.getByRole('dialog', { name: 'Customize' });
    const own = panel.querySelectorAll('[data-customize-said]');
    expect(own).toHaveLength(1);
    expect(own[0]).toHaveAttribute('aria-live', 'polite');
    expect(own[0]!.childNodes).toHaveLength(0);

    fireEvent.click(within(panel).getByRole('button', { name: 'Change formula' }));
    const choice = await screen.findByRole('dialog', { name: 'Choose your formula' });

    const region = choice.querySelector('[data-formula-chooser-refusal]')!;
    expect(region).toHaveAttribute('role', 'status');
    expect(region).toHaveTextContent('');
    expect(region).not.toHaveAttribute('aria-live', 'assertive');
  });

  it('dit le refus en français, avec chaque raison servie — sur l’écran de choix', async () => {
    localStorage.setItem('smartcrops-language', 'fr');
    refuseNovice();
    renderPage();
    const customize = await screen.findByRole('button', { name: 'Personnaliser' });
    await waitFor(() => expect(customize).toBeEnabled());
    fireEvent.click(customize);
    const panel = await screen.findByRole('dialog', { name: 'Personnaliser' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Changer de formule' }));
    const choice = await screen.findByRole('dialog', { name: 'Choisissez votre formule' });

    await chooseOnScreen(choice, 'Choisir Novice');

    expect(
      await within(choice).findByText(
        'Impossible de passer en Novice : 5 jardins pour 3 au plus et un jardin de 30 × 30 cases pour 20 × 20 au plus'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText('Modifications non enregistrées')).toBeNull();
  });

  // SMA-448 — after a switch whose layout cannot be read back:
  // the panel was hidden by its condition while `panelOpen` stayed
  // true, so it came back by itself once « Try again » had succeeded, and its
  // closing never ran the effect that gives the focus back. The handler that
  // sees the failure closes the panel (and the screen);
  // the focus goes to « Try again », the one action the page offers while its
  // layout is unavailable.
  it('after a switch whose layout cannot be read back, the focus goes to « Try again », and the panel does not come back by itself once the retry succeeds', async () => {
    vi.mocked(changeFormula).mockResolvedValue(undefined);
    const choice = await openChoiceFromPanel();
    vi.mocked(fetchDashboardPreferences).mockRejectedValueOnce(new Error('network'));

    await chooseOnScreen(choice, 'Choose Expert');

    // The error first, then the drawer and the screen gone: while they close,
    // the page behind them is still hidden from the accessibility tree, and
    // its buttons with it.
    expect(await screen.findByText('Couldn’t load your dashboard.')).toBeInTheDocument();
    // `hidden: true`, because under the screen the drawer is hidden too: a
    // plain query would not see it, and the wait would pass while it is still
    // closing.
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Customize', hidden: true })).toBeNull());
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Choose your formula', hidden: true })).toBeNull());
    const retry = screen.getByRole('button', { name: 'Try again' });
    await waitFor(() => expect(document.activeElement).toBe(retry));

    servePreferences('expert');
    fireEvent.click(retry);

    await waitFor(() => expect(renderedKeys()).toHaveLength(9));
    expect(screen.queryByRole('dialog', { name: 'Customize' })).toBeNull();
    expect(await screen.findByText('Expert view')).toBeInTheDocument();
  });

  // Rule 4 of the design contract (R5): a missing datum is an invitation,
  // never a page blanche and never a misleading zero. The gallery said
  // « Soon » on Harvest's thumbnail; the list says it under the row's name,
  // where a hidden widget says « Hidden » (SMA-437, lot V3-07, A-16).
  it('a hidden Harvest says « Coming soon » in the list, never a zero', async () => {
    await openPanel();

    expect(panelRow('harvest')).toHaveTextContent('Coming soon');
    expect(within(panelRow('harvest')).getByRole('switch', { name: 'Show — Harvest' })).not.toBeChecked();
    expect(panelRow('harvest')).not.toHaveTextContent(/\b0\b/);
  });

  it('mentions no price, no quota and no plan anywhere on the page', async () => {
    localStorage.setItem('smartcrops-language', 'fr');
    servePreferences('expert');

    renderPage();
    // The French twin of `openPanel`: same button, same `disabled` while the
    // preferences are in flight, same wait for ENABLED before the click.
    const personnaliser = await screen.findByRole('button', { name: 'Personnaliser' });
    await waitFor(() => expect(personnaliser).toBeEnabled());
    fireEvent.click(personnaliser);
    await screen.findByRole('heading', { name: 'Personnaliser' });

    expect(document.body.textContent).not.toMatch(
      /tarif|abonnement|limite|premium|€/i
    );
  });
});

// ── Round 3, phase D: the breakpoints, locked. The column count is a product
// decision (09/09), and it is what the drag model reads to know where a widget
// lands — so it is asserted on the DEFINITION the browser resolves, not on a
// rendered width.
describe('GardensDashboard — responsive breakpoints (SMA-336 round 3)', () => {
  /**
   * The `grid-template-columns` declared inside a given media query. Sliced,
   * not matched with a built regular expression: a dynamic pattern needs its
   * parentheses escaped, and an unescaped one turns the media query into a
   * capture group that silently matches nothing.
   */
  function columnsAt(css: string, minWidth: string): string {
    const marker = `@media (min-width:${minWidth})`;
    const at = css.indexOf(marker);
    if (at < 0) throw new Error(`No ${marker} block in: ${css}`);
    const block = css.slice(at, css.indexOf('}}', at));
    const declared = /grid-template-columns:([^;}]+)/.exec(block);
    if (!declared) throw new Error(`No grid-template-columns in ${marker}: ${block}`);
    return declared[1]!.trim();
  }

  async function gridCss() {
    servePreferences('gardener');
    renderPage();
    // By ROLE, not by text: the Gardens table now labels a WEATHER column, so
    // the bare word matches both a widget title and a column header. On the
    // Gardens heading since PR 3b/5 — the Weather card has no h2 (Q1).
    await screen.findByRole('heading', { level: 2, name: 'Gardens' });
    return rulesFor(gridNode());
  }

  it('one column on a phone, and rows of 200px at least that grow with their card', async () => {
    // SMA-336 mobile lot (D1). Measured on `5282852` in Chrome at 360 px: the
    // fixed 200 px row gave a Medium To-do card 120 px of body for 220 px of
    // tasks (V34), the Tips card 120 for 192 (V37). In one column a fixed
    // track protects no tiling — every card is alone on its row — so the
    // phone row is `minmax(200px, auto)`: the frozen minimum, then the
    // content's own height.
    const css = await gridCss();

    expect(columnsAt(css, '0px')).toBe('1fr');
    expect(declaredAt(css, '0px', 'grid-auto-rows')).toBe('minmax(200px, auto)');
    // Never a bare 200px on the phone any more, at any breakpoint.
    expect(css).not.toContain('grid-auto-rows:200px');
  });

  it('two columns on a tablet, and auto rows from 600px — the 273px are pinned on the cards (SMA-437, A-N10)', async () => {
    // A-N10: a Full-width row takes the height of its content, with no floor,
    // while the three other sizes keep 273 / 566 px — so the TRACK is `auto`
    // and the height is declared on each card (the test below). The pre-flight
    // measured it: 0 gap on seven layouts at four widths.
    const css = await gridCss();

    expect(columnsAt(css, '600px')).toBe('repeat(2, 1fr)');
    expect(declaredAt(css, '600px', 'grid-auto-rows')).toBe('auto');
    // No floor from 600px up: neither the 273px track nor a `minmax` (A-N10).
    expect(declaredAt(css, '600px', 'grid-auto-rows')).not.toContain('minmax');
    expect(css).not.toContain('grid-auto-rows:273px');
  });

  it('four columns from 1200px', async () => {
    const css = await gridCss();

    expect(columnsAt(css, '1200px')).toBe('repeat(4, 1fr)');
  });

  it('four columns means TWO Medium widgets per row, two columns means one', async () => {
    // The consequence the four columns exist for, stated on the model the drag
    // preview packs with — the same `spanFor` the widget CSS is built from.
    const two = [
      { key: 'a', ...spanFor('medium', 4) },
      { key: 'b', ...spanFor('medium', 4) },
    ];
    const desktop = packGrid(two, 4);
    expect(desktop.get('a')!.row).toBe(desktop.get('b')!.row);

    const tablet = packGrid(
      [
        { key: 'a', ...spanFor('medium', 2) },
        { key: 'b', ...spanFor('medium', 2) },
      ],
      2
    );
    expect(tablet.get('a')!.row).toBe(0);
    expect(tablet.get('b')!.row).toBe(1);
  });

  it('a Medium and a Large are one column wide on a phone', async () => {
    expect(spanFor('medium', 1)).toEqual({ cols: 1, rows: 1 });
    expect(spanFor('large', 1)).toEqual({ cols: 1, rows: 2 });
  });

  /**
   * The value a property takes inside one media-query block. Sliced rather
   * than matched with a built pattern, for the same reason `columnsAt` slices.
   */
  function declaredAt(css: string, minWidth: string, property: string): string {
    const marker = `@media (min-width:${minWidth})`;
    const at = css.indexOf(marker);
    if (at < 0) throw new Error(`No ${marker} block in: ${css}`);
    const block = css.slice(at, css.indexOf('}}', at));
    const start = block.indexOf(`${property}:`);
    if (start < 0) throw new Error(`No ${property} in ${marker}: ${block}`);
    return block
      .slice(start + property.length + 1)
      .split(/[;}]/)[0]!
      .trim();
  }


  it('every widget declares the span spanFor gives it at each breakpoint', async () => {
    // Round 4 (E'''1). `DashboardGrid` packs with 1, then 2, then 4 columns;
    // the widget CSS must name the SAME footprint at each of those, or the
    // drag preview is computed on a grid the browser is not drawing. Asserted
    // against `spanFor` itself — the one table both sides read — and not
    // against literals, so a change to the table moves both together or fails.
    const blocks = presetFor('gardener');
    blocks[0]!.size = 'small';
    blocks[1]!.size = 'medium';
    blocks[2]!.size = 'large';
    servePreferences('gardener', blocks);
    renderPage();
    // By ROLE (round 3, E″7). The Gardens table's MÉTÉO column header carries
    // the same word as the Weather widget's title, so a page-wide
    // `findByText('Weather')` answers on whichever the layout happens to
    // render — here Gardens is Medium and there is no table, which is the only
    // reason it resolved. One fixture change away from failing on « found
    // multiple elements ». Waited on the Gardens heading since PR 3b/5: the
    // Weather card has no h2 (Q1).
    await screen.findByRole('heading', { level: 2, name: 'Gardens' });

    for (const block of blocks.slice(0, 3)) {
      const css = rulesFor(slotOf(block.key));

      expect(declaredAt(css, '0px', 'grid-column')).toBe(
        `span ${spanFor(block.size, 1).cols}`
      );
      expect(declaredAt(css, '600px', 'grid-column')).toBe(
        `span ${spanFor(block.size, 2).cols}`
      );
      expect(declaredAt(css, '1200px', 'grid-column')).toBe(
        `span ${spanFor(block.size, 4).cols}`
      );
      // `grid-row` is not responsive: `spanFor` never changes the row span, so
      // the one declaration outside any media query has to match all three.
      expect(css).toContain(`grid-row:span ${spanFor(block.size, 4).rows}`);
    }
  });

  it('pins Small and Medium at 273px and Large at 566px from 600px up, and nothing on a phone (SMA-437, A-N10)', async () => {
    // Written by hand, not derived: one row is 273px, a Large two rows and
    // the 20px gutter between them. The track is `auto` from 600px up, so
    // these heights are what keeps the tiling — and what clips a widget
    // taller than its card instead of letting it stretch its row.
    const blocks = presetFor('gardener');
    blocks[0]!.size = 'small';
    blocks[1]!.size = 'medium';
    blocks[2]!.size = 'large';
    servePreferences('gardener', blocks);
    renderPage();
    await screen.findByRole('heading', { level: 2, name: 'Gardens' });

    const pinned = { small: '273px', medium: '273px', large: '566px' } as const;
    for (const block of blocks.slice(0, 3)) {
      const slot = slotOf(block.key);
      expect(declaredAtBreakpoint(slot, '600px', 'height'), block.key).toBe(
        pinned[block.size as keyof typeof pinned]
      );
      // The phone keeps `minmax(200px, auto)` and cards sized by their content.
      expect(declaredAtBreakpoint(slot, '0px', 'height'), block.key).toBeNull();
    }
  });
});

// ── V7: a widget's content stays in its card, at every size. Asserted on the
// DECLARATIONS the browser resolves — jsdom lays nothing out, so a measured
// height would be zero here and would prove nothing either way.
describe('GardensDashboard — no widget draws outside its card (V7)', () => {

  async function renderExpert() {
    servePreferences('expert');
    renderPage();
    await screen.findByRole('heading', { level: 2, name: 'Statistics' });
  }

  it('every grid item declares min-height:0, so a fixed row can clip it', async () => {
    // The defect: a grid item's automatic minimum size in the block axis is its
    // content's min-content height, and this grid's rows are FIXED tracks. An
    // item taller than its track therefore grew past it instead of being
    // clipped by it — the Statistics card's last line was drawn under its own
    // border and over the header of the widget below.
    await renderExpert();

    for (const widget of ['gardens', 'counters', 'stats']) {
      const rules = rulesFor(slotOf(widget));
      expect(rules).toContain('min-height:0');
    }
  });

  it('every widget card hides what does not fit, rather than letting it out', async () => {
    await renderExpert();

    for (const widget of ['gardens', 'counters', 'stats']) {
      const card = document.querySelector(`[data-widget="${widget}"]`)!;
      expect(rulesFor(card)).toContain('overflow:hidden');
    }
  });

  it('the fed widgets bound their body instead of growing it', async () => {
    // The other half of the same rule: inside the card, a list that outgrows
    // the space scrolls in place. `min-height:0` on the flex child is what lets
    // `overflow` apply at all — without it the child refuses to shrink and the
    // scrollbar never appears.
    await renderExpert();

    for (const widget of ['gardens', 'counters', 'stats']) {
      const card = document.querySelector(`[data-widget="${widget}"]`)!;
      const bodies = [...card.querySelectorAll('*')]
        .map((node) => getComputedStyle(node))
        .filter((style) => style.flex === '1' || style.flexGrow === '1');

      expect(bodies.length).toBeGreaterThan(0);
      expect(bodies.some((style) => style.minHeight === '0px')).toBe(true);
    }
  });
});

// ── Round 3 (E″7): two labels of this page are not unique ────────────────────
// The Gardens table's column headers reuse the widget titles, so on a layout
// that shows both, a page-wide text query has two answers. The collision is
// stated here rather than left for the next test to discover: it is a property
// of the frozen design (« MÉTÉO » and « RÉCOLTE » are column labels AND widget
// names), not a defect — what has to change is how tests select.
//
// The sweep this finding asked for: three call sites carried one of the two
// words. Two were page-wide and are role-based now (« the Harvest widget is off
// the grid », line 189, and the span assertion's wait, line 822); the third is
// scoped to the Customize drawer, which the table is not part of, so it stays
// as it is.
//
// REWRITTEN by SMA-482 (D3): RÉCOLTE was the second of the two words — the
// table's HARVEST column is withdrawn until harvest data exists (SMA-335), so
// « Harvest » names the widget alone now. « Weather » still names two things.
describe('GardensDashboard — Weather names two things, and Harvest one since SMA-482 (E″7)', () => {
  it('at Expert, the widget and the table column carry the same word, Weather — Harvest is the widget’s heading alone', async () => {
    // The Gardens widget in LARGE, the table whose columns reuse the widget
    // titles: the Expert preset puts it in the Full width (SMA-448, lot F5-b),
    // whose seven columns carry no RÉCOLTE (C.4).
    servePreferences(
      'expert',
      presetFor('expert').map((block) => (block.key === 'gardens' ? { ...block, size: 'large' } : block))
    );

    renderPage();
    await screen.findByRole('heading', { level: 2, name: 'Harvest' });

    const gardensWidget = () =>
      document.querySelector('[data-widget="gardens"]') as HTMLElement;

    // Harvest: the widget's heading, and no column header any more — the
    // Large table of the Expert, the Harvest widget on the page, ends on
    // MODIFIED (SMA-482, D3).
    expect(screen.getAllByText('Harvest')).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 2, name: 'Harvest' })).toBeInTheDocument();
    expect(within(gardensWidget()).queryByText('Harvest')).toBeNull();

    // Weather, since PR 3b/5 (Q1): the widget is a REGION named « Weather »
    // (or by its place once located), with no h2 — so the word appears as
    // text once, on the column header, and the widget is reached by its role.
    expect(screen.getByRole('region', { name: 'Weather' })).toHaveAttribute(
      'data-widget',
      'weather'
    );
    const weatherHeader = within(gardensWidget()).getByText('Weather');
    expect(weatherHeader.tagName).toBe('TH');
    expect(weatherHeader).toHaveAttribute('scope', 'col');
  });
});

// ROUND 6 (N6-4) — the outlined chips carry the artboards' own border token.
describe('GardensDashboard — outlined chips draw `--chip-bd` (round 6, N6-4)', () => {
  it.each([
    ['light', '#b4c1b4'],
    ['dark', '#2c3f63'],
  ])('borders the level chip with the %s token', async (mode, border) => {
    // `.lvl { border: 1px solid var(--chip-bd) }` — `#B4C1B4` by day,
    // `#2C3F63` by night, where MUI's outlined chip draws `grey[400]` and
    // `grey[700]`. Under the product theme, so the token is the one that
    // resolves.
    render(
      <ThemeProvider theme={createAppTheme(mode as 'light' | 'dark')}>
        <LanguageProvider><UnitSystemProvider>
          <MemoryRouter>
            <GardensDashboard />
          </MemoryRouter>
        </UnitSystemProvider></LanguageProvider>
      </ThemeProvider>
    );

    const chip = (await screen.findByText('Gardener view')).closest('.MuiChip-root')!;
    expect(rulesFor(chip).toLowerCase().replace(/\s+/g, '')).toContain(`border-color:${border}`);
  });
});

// PR 4b/5 round 1 (S-2) — the same two statuses for the Tips block: the
// gardens' failure empties it, the weather's is said in one line with a retry.
describe('GardensDashboard — a weather outage is said in « Conseils », with its retry (round 1, S-2)', () => {
  it('keeps the exposure tips, says the watering tips are out, and « Try again » refetches the weather', async () => {
    // A shade lover in full sun on an oriented garden: ONE exposure tip, from
    // the plans alone (the C4 thumbnail test's scene).
    const hydrangea = varietyFixture({ plantId: 'hydrangea', scientificName: 'hydrangea', commonName: 'Hydrangea', sunlightHoursMin: 4, sunlightHoursMax: 6 });
    vi.mocked(fetchDashboardData).mockResolvedValue({
      gardens: [
        garden('g1', 'Terrasse', {
          config: { orientation: 'S', gardenType: null, lightSchedule: null, hemisphere: 'N', latitudeBand: 'mid' },
          placements: [placement({ id: 'h', plantId: 'hydrangea', startRow: 0, startCol: 0 })],
          placementCount: 1,
          varietyCount: 1,
        }),
      ],
      varieties: [hydrangea],
      totals: { gardenCount: 1, placementCount: 1, varietyCount: 1, catalogPlantCount: 536 },
    });
    // The provider is down. The plans are not.
    vi.mocked(fetchDashboardWeather).mockRejectedValue(new Error('provider down'));

    renderPage();

    const tips = (await screen.findByRole('heading', { level: 2, name: 'Tips' })).closest('[data-widget="tips"]') as HTMLElement;
    await waitFor(() =>
      expect(tips.querySelector('[data-tips-weather-note]')).toHaveTextContent(
        'Weather unavailable — the watering tips can’t be checked for now.'
      )
    );
    // The family that never needed a forecast is still there…
    expect(tips.querySelector('[data-tips-tip="shadeLover"]')).toHaveTextContent('Your Hydrangea (A1, Terrasse) prefers part shade');
    // …and the fatal branch, which the gardens' failure alone selects, is not.
    expect(tips).not.toHaveTextContent('Couldn’t load the tips.');
    // Round 2, S-4: the note's sentence reached the card's ONE live region —
    // and no region above the card would say it a second time.
    const regions = tips.querySelectorAll('[aria-live], [role="status"], [role="alert"]');
    expect(regions).toHaveLength(1);
    expect(regions[0]!.textContent).toBe('Weather unavailable — the watering tips can’t be checked for now.');
    expect(tips.parentElement!.closest('[aria-live], [role="status"], [role="alert"]')).toBeNull();

    // The retry reaches the weather half of the page's `onRetry`.
    expect(fetchDashboardWeather).toHaveBeenCalledTimes(1);
    fireEvent.click(within(tips.querySelector('[data-tips-weather-note]') as HTMLElement).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(fetchDashboardWeather).toHaveBeenCalledTimes(2));
  });
});

// ROUND 1 (C2) — the page hands the To-do block TWO statuses, not their union.
describe('GardensDashboard — a weather outage no longer empties « À faire » (round 1, C2)', () => {
  it('keeps the calendar tasks and says the watering half is out', async () => {
    // A hedge pruned THIS month — the frozen instant's, which « À faire »
    // reads too (SMA-434): the row must exist whatever day the suite runs.
    freezeDate();
    const MONTHS = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ];
    const hedge: DashboardVarietyData = {
      ...varietyFixture({ plantId: 'hedge', commonName: 'Hedge', gardenIds: ['g1'] }),
      pruningMonths: MONTHS[new Date(FROZEN_NOW).getMonth()]!,
    };
    vi.mocked(fetchDashboardData).mockResolvedValue(
      dashboardWith(
        [
          garden('g1', 'Terrasse', {
            placements: [placement({ id: 'h-0', plantId: 'hedge' })],
            placementCount: 1,
            varietyCount: 1,
          }),
        ],
        { varieties: [hedge] }
      )
    );
    // The provider is down. The plans are not.
    vi.mocked(fetchDashboardWeather).mockRejectedValue(new Error('provider down'));

    renderPage();

    const todo = (await screen.findByRole('heading', { level: 2, name: 'To do today' })).closest(
      '[data-widget="todo"]'
    ) as HTMLElement;
    await waitFor(() =>
      expect(todo.querySelector('[data-todo-weather-note]')).toHaveTextContent(
        'Weather unavailable — watering is not planned for now.'
      )
    );
    // The half that never needed a forecast is still there…
    expect(todo.querySelector('[data-todo-task="prune"]')).toHaveTextContent(/^Prune — Hedge \(\w+\)$/);
    // …and the fatal branch, which the union used to select, is not.
    expect(todo).not.toHaveTextContent('Couldn’t load today’s tasks.');
  });
});
