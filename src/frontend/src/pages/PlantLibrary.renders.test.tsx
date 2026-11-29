/**
 * SMA-452 § 1 — typing in the Library's search field re-renders the page (the
 * field is controlled by its state), but neither the open filter panel nor the
 * cards: until the results come back, none of their props changes. Rendering
 * them again for each letter typed is most of what a keystroke costs, for no
 * visible change.
 *
 * Technique — no instrumentation in the sources: two helpers are spied on
 * transparently (each spy calls the real helper and returns its result, so the
 * page renders as in production; the spy only counts). PlantCard sentence-cases
 * its plant's common name once per render (`capitalizeFirst`), and nothing else
 * on this page calls it: those calls ARE the card renders. The panel lays out
 * each slider's track once per render (`sliderDomain`, one call per range
 * facet): those calls ARE the panel renders. A call is a render that ran — a
 * React Profiler around memoized content would also report the commits in
 * which that content was skipped. A mount-time check (every card, every
 * slider) proves the counters see the components before a keystroke is judged;
 * the last two tests prove they still see the renders that must happen.
 */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n/i18n';
import { always, stubMatchMedia } from '../test/matchMedia';
import { LanguageProvider } from '../contexts/LanguageContext';
import { UnitSystemProvider } from '../contexts/UnitSystemContext';
import type { Plant } from '../types/Plant';
import type { PlantType } from '../types/PlantType';
import type { FindPlantsParams } from '../services/plantApi';

// The finder and the plant types are simulated: no request leaves the test.
vi.mock('../services/plantApi', () => ({
  findPlants: vi.fn(),
  fetchPlantTypes: vi.fn(),
}));

vi.mock('../utils/capitalizeFirst', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/capitalizeFirst')>();
  return { ...actual, capitalizeFirst: vi.fn(actual.capitalizeFirst) };
});

vi.mock('../constants/facetVocabularies', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../constants/facetVocabularies')>();
  return { ...actual, sliderDomain: vi.fn(actual.sliderDomain) };
});

import PlantLibrary, { PER_PAGE } from './PlantLibrary';
import { fetchPlantTypes, findPlants } from '../services/plantApi';
import { capitalizeFirst } from '../utils/capitalizeFirst';
import { RANGE_FACETS, sliderDomain } from '../constants/facetVocabularies';

const TYPES: PlantType[] = [
  { id: 1, name: 'Vegetable', description: null },
  { id: 2, name: 'Herb', description: null },
];

// One full page of cards, each plant with its own common name.
const CATALOGUE = Array.from({ length: PER_PAGE }, (_, i) => ({
  id: `id-${i}`,
  commonName: `plant ${String(i).padStart(2, '0')}`,
  scientificName: `Plantus ${String(i).padStart(2, '0')}`,
  plantTypeId: TYPES[i % TYPES.length].id,
  plantType: TYPES[i % TYPES.length],
  sunExposure: null,
  waterNeeds: null,
})) as unknown as Plant[];

// A request filtered on a care level answers the first half of the catalogue.
const FILTERED = PER_PAGE / 2;

// Serves the catalogue the way the finder answers, with fresh objects in every
// response — as a network response is parsed — so new results are new props
// for the cards.
function serveCatalogue() {
  vi.mocked(findPlants).mockImplementation((params: FindPlantsParams) => {
    const items = params.careLevels?.length ? CATALOGUE.slice(0, FILTERED) : CATALOGUE;
    return Promise.resolve({
      items: items.map((plant) => ({ ...plant })),
      found: items.length,
      page: params.page ?? 1,
      perPage: PER_PAGE,
      facetCounts: [],
    });
  });
}

// The card renders since a mark: one call each, with the card's name.
const cardNames = (since = 0) =>
  vi.mocked(capitalizeFirst).mock.calls.slice(since).map(([value]) => value);

// The panel renders since a mark: one call per range facet each.
const sliderKeys = (since = 0) =>
  vi.mocked(sliderDomain).mock.calls.slice(since).map(([facet]) => facet.filterKey);

const cardHeadings = () => screen.getAllByRole('heading', { level: 6 });
const searchField = () => screen.getByRole('textbox', { name: 'Search plants by name...' });

beforeEach(() => {
  // Desktop: the panel opens as a rail beside the cards.
  stubMatchMedia(always(true));
  localStorage.setItem('smartcrops-language', 'en');
});

afterEach(() => {
  // Unmount FIRST: the tree is torn down with the stubs and mocks it ran on.
  cleanup();
  vi.clearAllMocks();
  localStorage.clear();
  vi.unstubAllGlobals();
});

// The scene of every test: the panel open as a rail beside a full page of
// cards, the plant types in, the focus in the search field.
async function openLibrary() {
  serveCatalogue();
  vi.mocked(fetchPlantTypes).mockResolvedValue(TYPES);
  const user = userEvent.setup();
  render(
    <LanguageProvider>
      <UnitSystemProvider>
        <MemoryRouter initialEntries={['/library']}>
          <PlantLibrary />
        </MemoryRouter>
      </UnitSystemProvider>
    </LanguageProvider>
  );
  await screen.findByRole('heading', { name: 'Plant 00' });
  // The quick type row appears with the types — the cards show theirs then.
  await screen.findByRole('button', { name: 'Vegetable' });
  await user.click(screen.getByRole('button', { name: 'Filters · 0' }));
  const rail = screen.getByRole('complementary', { name: 'Filters' });
  expect(cardHeadings()).toHaveLength(PER_PAGE);
  await user.click(searchField());
  return { user, rail };
}

describe('PlantLibrary — typing in the search field', () => {
  // A card's props — its plant, its type name — do not change with the search
  // text: a keystroke leaves every card of the page as it is. The letter in
  // the field shows that the page itself rendered the keystroke.
  it('a keystroke re-renders none of the cards on screen', async () => {
    const { user } = await openLibrary();
    // Mount-time check: the counter saw every card of the page, and nothing else.
    expect(new Set(cardNames())).toEqual(new Set(CATALOGUE.map((plant) => plant.commonName)));
    const mark = cardNames().length;

    await user.keyboard('l');

    expect(searchField()).toHaveValue('l');
    expect(cardNames(mark)).toEqual([]);
  });

  // Every prop of the panel keeps its identity across a keystroke — the page
  // holds its handlers with useCallback, the panel is memoized — so the open
  // rail and its dozens of controls are not rendered again for a letter typed.
  it('a keystroke does not re-render the open filter panel', async () => {
    const { user } = await openLibrary();
    // Mount-time check: the counter saw every slider of the open panel.
    expect(new Set(sliderKeys())).toEqual(new Set(RANGE_FACETS.map((facet) => facet.filterKey)));
    const mark = sliderKeys().length;

    await user.keyboard('l');

    expect(searchField()).toHaveValue('l');
    expect(sliderKeys(mark)).toEqual([]);
  });

  // The counterpart for the panel: a filter click changes its props, and the
  // panel shows it at once — the chip turns selected. The counter sees that
  // render, so its silence on a keystroke is not blindness.
  it('a filter click re-renders the panel', async () => {
    const { user, rail } = await openLibrary();
    const mark = sliderKeys().length;

    await user.click(within(rail).getByRole('button', { name: 'Easy' }));

    expect(within(rail).getByRole('button', { name: 'Easy' })).toHaveAttribute('aria-pressed', 'true');
    expect(new Set(sliderKeys(mark))).toEqual(new Set(RANGE_FACETS.map((facet) => facet.filterKey)));
    // The filtered results land before the test ends.
    await waitFor(() => expect(cardHeadings()).toHaveLength(FILTERED));
  });

  // The counterpart for the cards: new results are new plants, and every card
  // left on screen renders its own.
  it('new results re-render the cards left on screen', async () => {
    const { user, rail } = await openLibrary();
    const mark = cardNames().length;

    await user.click(within(rail).getByRole('button', { name: 'Easy' }));
    await waitFor(() => expect(cardHeadings()).toHaveLength(FILTERED));

    expect(cardNames(mark)).toEqual(
      expect.arrayContaining(CATALOGUE.slice(0, FILTERED).map((plant) => plant.commonName))
    );
  });
});
