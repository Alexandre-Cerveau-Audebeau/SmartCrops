import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PHONE, stubMatchMedia } from '../test/matchMedia';
import '../i18n/i18n';
import { LanguageProvider } from '../contexts/LanguageContext';
import { UnitSystemProvider } from '../contexts/UnitSystemContext';
import { createAppTheme } from '../theme';
import { capabilitiesFor, catalogFor, presetFor } from '../test/fixtures/formulas';
import { dashboardFixture } from '../test/fixtures/dashboard';
import { linkFixture, locationFixture, weatherFixture } from '../test/fixtures/weather';
import { gardens as sceneGardens } from '../test/layout/scenes';
import { emittedRules } from '../test/dashboardDom';
import type { DashboardBlock, DashboardLevel, DashboardSize } from '../types/Dashboard';

vi.mock('../services/gardenApi', () => ({
  createGarden: vi.fn(),
  updateGarden: vi.fn(),
  deleteGarden: vi.fn(),
}));

vi.mock('../services/dashboardApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/dashboardApi')>()),
  fetchDashboardPreferences: vi.fn(),
  saveDashboardPreferences: vi.fn(),
  fetchDashboardData: vi.fn(),
  changeFormula: vi.fn(),
}));

vi.mock('../services/formulasApi', () => ({ fetchFormulas: vi.fn() }));

// NEVER a real provider call: the weather service is mocked whole.
vi.mock('../services/weatherApi', () => ({
  fetchDashboardWeather: vi.fn(),
  searchLocations: vi.fn(),
  saveGardenLocation: vi.fn(),
  clearGardenLocation: vi.fn(),
  saveProfileLocation: vi.fn(),
  clearProfileLocation: vi.fn(),
}));

vi.mock('../services/profileApi', () => ({ fetchProfile: vi.fn() }));

import { fetchDashboardWeather } from '../services/weatherApi';
import { fetchProfile } from '../services/profileApi';
import { fetchFormulas } from '../services/formulasApi';
import GardensDashboard from './GardensDashboard';
import { fetchDashboardData, fetchDashboardPreferences, saveDashboardPreferences } from '../services/dashboardApi';

// SMA-432 — A GARDEN'S WHOLE ROW OPENS IT AND LIGHTS UP, in the Large and in
// the Full width of the Gardens widget (contract v3, A-35). Alexandre, 16/09:
// « pouvoir cliquer partout dans la ligne […] SAUF si le curseur est au-dessus
// du bouton de modification ou de suppression. Il ne faut pas que 2 actions se
// lancent en même temps ». What jsdom can hold of it, and holds here: the
// STRUCTURE that makes it true — a real link over every data zone, none over
// the actions, the row's controls in no link — and the RULES the row emits
// for its highlight. That the links do cover the zones, that the controls stay
// above them and that the rules win the cascade is a layout engine's to say:
// `pageLayout.test.tsx` says it in Chrome.

/**
 * The three gardens of the scenes — Terrasse (described), Balcon sud, Potager
 * du fond —, Balcon sud WITHOUT a city: its MÉTÉO cell carries « Add », the
 * two others the button that changes their place.
 */
const served = () => ({
  gardens: sceneGardens,
  weather: weatherFixture(
    [locationFixture()],
    [
      linkFixture({ gardenId: 'g1' }),
      linkFixture({ gardenId: 'g2', locationKey: null, source: null }),
      linkFixture({ gardenId: 'g3', source: 'garden' }),
    ]
  ),
});

/** The forms a row takes where the whole row opens its garden. */
const FORMS = [
  { form: 'the Large table', level: 'gardener', size: 'large', phone: false },
  { form: 'the Full width’s table', level: 'expert', size: 'wide', phone: false },
  { form: 'the Full width on a phone', level: 'expert', size: 'wide', phone: true },
] as const satisfies ReadonlyArray<{ form: string; level: DashboardLevel; size: DashboardSize; phone: boolean }>;
type Form = (typeof FORMS)[number];

/** Each garden's row controls, by its name: the MÉTÉO cell's button says whether the garden has a city. */
const GARDENS = [
  { name: 'Terrasse', id: 'g1', weather: 'Change the location of Terrasse' },
  { name: 'Balcon sud', id: 'g2', weather: 'Add a city for Balcon sud' },
  { name: 'Potager du fond', id: 'g3', weather: 'Change the location of Potager du fond' },
] as const;

const plannerOf = (id: string) => `/gardens/${id}/planner`;

/** The Gardens widget — the frozen design's own `data-widget` handle. */
const widget = () => document.querySelector('[data-widget="gardens"]') as HTMLElement;

/** The garden rows, top to bottom: the table's — never the rule's — or the phone's. */
const rows = () => [...widget().querySelectorAll<HTMLElement>('tbody tr:not([data-gardens-cut]), [data-garden-row]')];

/** The row that names `garden`. */
function rowOf(garden: string): HTMLElement {
  const found = rows().find((row) => within(row).queryByRole('link', { name: `Open ${garden}` }) !== null);
  if (!found) throw new Error(`No row for ${garden}`);
  return found;
}

/** What paints a row's ground: the cells of a table row, the row itself on a phone. */
const groundsOf = (row: HTMLElement): HTMLElement[] => (row.matches('tr') ? ([...row.children] as HTMLElement[]) : [row]);

/** A row's data zones — where a pointer opens the garden: a table row's cells but the last; a phone's row, whole. */
const dataZonesOf = (row: HTMLElement): HTMLElement[] => (row.matches('tr') ? groundsOf(row).slice(0, -1) : [row]);

/** A row's actions zone: the last cell of a table row, the trailing group of a phone's. */
const actionsOf = (row: HTMLElement): HTMLElement =>
  row.matches('tr') ? (row.lastElementChild as HTMLElement) : (row.querySelector('[data-row-actions]') as HTMLElement);

/** The links laid over the data zones, by the handle the widget gives them. */
const coversIn = (node: Element) => [...node.querySelectorAll<HTMLAnchorElement>('a[data-row-cover]')];

function serve({ level, size, phone }: Form) {
  if (phone) stubMatchMedia(PHONE);
  const { gardens, weather } = served();
  const blocks: DashboardBlock[] = presetFor(level).map((block) =>
    block.key === 'gardens' ? { ...block, size, hidden: false } : block
  );
  vi.mocked(fetchDashboardPreferences).mockResolvedValue({
    schemaVersion: 1,
    level,
    capabilities: capabilitiesFor(level),
    isPreset: false,
    formulaChosen: true,
    blocks,
    updatedAt: null,
  });
  vi.mocked(fetchFormulas).mockResolvedValue(catalogFor(level, { gardenCount: gardens.length }));
  vi.mocked(fetchDashboardData).mockResolvedValue(dashboardFixture([...gardens]));
  vi.mocked(fetchDashboardWeather).mockResolvedValue(weather);
}

/** Where the page's router stands: a link followed moves it, a button pressed does not. */
function Probe() {
  const location = useLocation();
  return <div>at:{location.pathname}</div>;
}

/** The page under a router that shows where a navigation lands — under the product's theme when a mode is given. */
async function renderPage(mode?: 'light' | 'dark') {
  const page = (
    <LanguageProvider>
      <UnitSystemProvider>
        <MemoryRouter initialEntries={['/gardens']}>
          <Probe />
          <Routes>
            <Route path="/gardens" element={<GardensDashboard />} />
            <Route path="/gardens/:id/planner" element={<div>planner reached</div>} />
          </Routes>
        </MemoryRouter>
      </UnitSystemProvider>
    </LanguageProvider>
  );
  render(mode ? <ThemeProvider theme={createAppTheme(mode)}>{page}</ThemeProvider> : page);
  await screen.findAllByRole('link', { name: 'Open Terrasse' });
  // The MÉTÉO cells are drawn once the weather has answered.
  await screen.findByRole('button', { name: 'Add a city for Balcon sud' });
}

beforeEach(() => {
  localStorage.setItem('smartcrops-language', 'en');
  vi.mocked(fetchProfile).mockResolvedValue({
    email: 'a@example.test',
    displayName: null,
    firstName: null,
    lastName: null,
    city: null,
    hasPassword: true,
  });
  vi.mocked(saveDashboardPreferences).mockResolvedValue(undefined);
});

afterEach(() => {
  // Unmount FIRST: this hook runs before Testing Library's automatic cleanup,
  // and the page sends its pending layout save as it unmounts — cleared
  // first, the mocks would record that write for the next test. The stubbed
  // `matchMedia` goes after the tree that reads it.
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  localStorage.clear();
});

describe('a garden’s whole row opens it — the links, in the Large and in the Full width (SMA-432, A-35)', () => {
  it.each(FORMS)('$form: every data zone of a row holds a link to THAT garden’s planner, hidden from assistive technology and out of the tab order; the actions zone holds the chevron alone', async (form) => {
    serve(form);
    await renderPage();

    expect(rows()).toHaveLength(GARDENS.length);
    for (const garden of GARDENS) {
      const row = rowOf(garden.name);
      for (const zone of dataZonesOf(row)) {
        const covers = coversIn(zone);
        expect(covers.length, `${garden.name}: a data zone without its link`).toBeGreaterThanOrEqual(1);
        for (const cover of covers) {
          expect(cover).toHaveAttribute('href', plannerOf(garden.id));
          // A second door to the same place: a pointer's, never a tab stop
          // nor a second link read out — the row's name is that.
          expect(cover).toHaveAttribute('aria-hidden', 'true');
          expect(cover).toHaveAttribute('tabindex', '-1');
        }
      }
      // No link of a row leads anywhere else: whatever is pressed in it opens ITS garden.
      expect([...row.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual(
        [...row.querySelectorAll('a')].map(() => plannerOf(garden.id))
      );
      // The actions zone is the buttons' and the chevron's: a link laid over
      // it would take the clicks meant for the pencil and the bin.
      const actions = actionsOf(row);
      expect([...actions.querySelectorAll('a')].map((link) => link.hasAttribute('data-row-chevron'))).toEqual([true]);
    }
  });

  it.each(FORMS)('$form: a link laid over a data zone, clicked, leads to the planner of its row’s garden', async (form) => {
    serve(form);
    await renderPage();

    fireEvent.click(coversIn(dataZonesOf(rowOf('Balcon sud')).at(-1)!)[0]!);

    expect(await screen.findByText('planner reached')).toBeInTheDocument();
    expect(screen.getByText(`at:${plannerOf('g2')}`)).toBeInTheDocument();
  });

  it.each(FORMS)('$form: a link laid over a data zone is a REAL link, as the name is — a click with Ctrl, Cmd or Shift held, or of another button than the main one, is left to the browser, and the page’s own router does not move', async (form) => {
    serve(form);
    await renderPage();
    const row = rowOf('Balcon sud');
    const name = within(row).getByRole('link', { name: 'Open Balcon sud' });
    const cover = coversIn(dataZonesOf(row).at(-1)!)[0]!;
    /**
     * Whether the page's router took a click on `link`: it prevents the
     * default of the clicks it takes, and leaves the others to the browser,
     * which follows the `href` — into another tab. Read once the page's own
     * handlers have run; the default is then prevented here, jsdom having no
     * tab to open.
     */
    const routerTook = (link: Element, init: MouseEventInit) => {
      let took: boolean | null = null;
      const after = (event: Event) => {
        took = event.defaultPrevented;
        event.preventDefault();
      };
      document.addEventListener('click', after);
      fireEvent.click(link, init);
      document.removeEventListener('click', after);
      return took;
    };

    for (const link of [name, cover]) {
      expect(link).toHaveAttribute('href', plannerOf('g2'));
      expect(routerTook(link, { ctrlKey: true }), 'Ctrl held').toBe(false);
      expect(routerTook(link, { metaKey: true }), 'Cmd held').toBe(false);
      expect(routerTook(link, { shiftKey: true }), 'Shift held').toBe(false);
      expect(routerTook(link, { button: 1 }), 'another button').toBe(false);
    }
    expect(screen.getByText('at:/gardens')).toBeInTheDocument();

    // The plain click of the main button is the router's, on the cover as on the name.
    expect(routerTook(cover, {})).toBe(true);
    expect(await screen.findByText(`at:${plannerOf('g2')}`)).toBeInTheDocument();
  });

  it.each(FORMS)('$form: ONE link per row is told to assistive technology and stands in the tab order — the garden’s name, named as before', async (form) => {
    serve(form);
    await renderPage();

    for (const garden of GARDENS) {
      const row = rowOf(garden.name);
      const exposed = within(row).getAllByRole('link');
      expect(exposed).toHaveLength(1);
      expect(exposed[0]).toHaveAccessibleName(`Open ${garden.name}`);
      expect([...row.querySelectorAll('a')].filter((link) => link.tabIndex >= 0)).toEqual(exposed);
    }
  });

  it.each(FORMS)('$form: the garden’s name stands above the link laid over its zone — a pointer on the name presses the row’s one exposed link, not a hidden one', async (form) => {
    serve(form);
    await renderPage();

    for (const garden of GARDENS) {
      const name = within(rowOf(garden.name)).getByRole('link', { name: `Open ${garden.name}` });
      // The cover of the zone is positioned, and comes after the name: a name
      // left in the flow would be drawn under it. Whether it IS above is a
      // layout engine's to say (`pageLayout.test.tsx`); the declaration is here.
      const declared = emittedRules(name).map((text) => text.replace(/\s+/g, ''));
      expect(declared.some((text) => text.includes('position:relative')), `${garden.name}: the name is not positioned`).toBe(true);
      expect(declared.some((text) => text.includes('z-index:1')), `${garden.name}: the name has no rank above its zone’s link`).toBe(true);
    }
  });

  it.each(FORMS)('$form: a press on a hidden link — a cover, the chevron — never takes the focus, which stays where it was; a press on the name gives it to the name', async (form) => {
    serve(form);
    await renderPage();
    const user = userEvent.setup();
    const row = rowOf('Balcon sud');
    const pencil = within(row).getByRole('button', { name: 'Edit Balcon sud' });
    const hidden = [coversIn(dataZonesOf(row).at(-1)!)[0]!, row.querySelector('a[data-row-chevron]') as HTMLElement];

    for (const door of hidden) {
      pencil.focus();
      // The press alone, held: a link hidden from assistive technology that
      // took the focus would leave a screen reader on an element it is not
      // told of — when the page stays, under Ctrl+click or the middle button.
      await user.pointer({ keys: '[MouseLeft>]', target: door });
      expect(document.activeElement, door.hasAttribute('data-row-chevron') ? 'the chevron' : 'a cover').toBe(pencil);
      await user.pointer({ keys: '[/MouseLeft]', target: document.body });
    }

    const name = within(row).getByRole('link', { name: 'Open Balcon sud' });
    await user.pointer({ keys: '[MouseLeft>]', target: name });
    expect(document.activeElement).toBe(name);
  });

  it.each(FORMS)('$form: the keyboard goes through a row as before — its name, its description, its MÉTÉO button, its pencil, its bin — and through no other link', async (form) => {
    serve(form);
    await renderPage();
    const user = userEvent.setup();
    const terrasse = rowOf('Terrasse');
    const balcon = rowOf('Balcon sud');

    within(terrasse).getByRole('link', { name: 'Open Terrasse' }).focus();
    const stops: Element[] = [];
    // Bounded: the next row's name is five stops away.
    for (let press = 0; press < 8 && document.activeElement !== within(balcon).getByRole('link'); press += 1) {
      await user.tab();
      stops.push(document.activeElement!);
    }

    const weather = within(terrasse).getByRole('button', { name: 'Change the location of Terrasse' });
    const description = terrasse.querySelector('[data-garden-description]')!;
    const pencil = within(terrasse).getByRole('button', { name: 'Edit Terrasse' });
    const bin = within(terrasse).getByRole('button', { name: 'Delete Terrasse' });
    // On a phone the MÉTÉO cell stands among the chips, before the description.
    const inRow = form.phone ? [weather, description, pencil, bin] : [description, weather, pencil, bin];
    expect(stops).toEqual([...inRow, within(balcon).getByRole('link', { name: 'Open Balcon sud' })]);
  });
});

describe('each control of a row keeps its one action (SMA-432, A-35)', () => {
  it.each(FORMS)('$form: the pencil, the bin and the MÉTÉO cell’s button are in no link, and keep their names', async (form) => {
    serve(form);
    await renderPage();

    for (const garden of GARDENS) {
      const row = rowOf(garden.name);
      for (const name of [`Edit ${garden.name}`, `Delete ${garden.name}`, garden.weather]) {
        // A button inside an anchor is invalid content, and one gesture on it
        // would start two actions.
        expect(within(row).getByRole('button', { name }).closest('a'), name).toBeNull();
      }
    }
  });

  it.each(FORMS)('$form: a click on the pencil opens the rename dialog and the page stays where it is', async (form) => {
    serve(form);
    await renderPage();

    fireEvent.click(within(rowOf('Balcon sud')).getByRole('button', { name: 'Edit Balcon sud' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('textbox', { name: /^Name/ })).toHaveValue('Balcon sud');
    expect(screen.getByText('at:/gardens')).toBeInTheDocument();
    expect(screen.queryByText('planner reached')).toBeNull();
  });

  it.each(FORMS)('$form: a click on the bin opens the deletion and the page stays where it is', async (form) => {
    serve(form);
    await renderPage();

    fireEvent.click(within(rowOf('Balcon sud')).getByRole('button', { name: 'Delete Balcon sud' }));

    expect(await screen.findByRole('dialog', { name: 'Delete this garden?' })).toBeInTheDocument();
    expect(screen.getByText('at:/gardens')).toBeInTheDocument();
    expect(screen.queryByText('planner reached')).toBeNull();
  });

  it.each(FORMS)('$form: a click on a MÉTÉO cell’s button — « Add » on a garden without a city, the place of a located one — opens the location dialog on that garden and the page stays where it is', async (form) => {
    serve(form);
    await renderPage();

    fireEvent.click(within(rowOf('Balcon sud')).getByRole('button', { name: 'Add a city for Balcon sud' }));
    const add = await screen.findByRole('dialog');
    expect(within(add).getByRole('heading', { name: 'Locate Balcon sud' })).toBeInTheDocument();
    expect(screen.getByText('at:/gardens')).toBeInTheDocument();

    cleanup();
    await renderPage();
    fireEvent.click(within(rowOf('Terrasse')).getByRole('button', { name: 'Change the location of Terrasse' }));
    const change = await screen.findByRole('dialog');
    expect(within(change).getByRole('heading', { name: 'Locate Terrasse' })).toBeInTheDocument();
    expect(screen.getByText('at:/gardens')).toBeInTheDocument();
    expect(screen.queryByText('planner reached')).toBeNull();
  });

  it.each(FORMS)('$form: the description keeps its tooltip and its place in the tab order, and opens the garden — its own link carries the pointer to it', async (form) => {
    serve(form);
    await renderPage();
    const text = 'Terrasse plein sud, potager en carrés surélevés';
    const line = rowOf('Terrasse').querySelector('[data-garden-description]') as HTMLElement;

    // The whole text for a keyboard and a screen reader, as before.
    expect(line).toHaveTextContent(text);
    expect(line).toHaveAttribute('tabindex', '0');
    expect(line).toHaveAttribute('title', text);
    // The tooltip listens on the line: a link laid over the line from outside
    // it would take the pointer away from it. The line holds its own.
    const door = coversIn(line);
    expect(door).toHaveLength(1);
    expect(door[0]).toHaveAttribute('href', plannerOf('g1'));

    fireEvent.mouseOver(door[0]!);

    expect(await screen.findByRole('tooltip')).toHaveTextContent(text);
  });
});

/** A rule the row emits: its selectors, and what it declares — without the spaces. */
interface Rule {
  selectors: string[];
  body: string;
}

/** The row's rules that hold `state` — a pseudo-class of the row, written as the row writes it. */
function rulesWith(row: HTMLElement, state: string): Rule[] {
  return emittedRules(row)
    .map((text) => text.replace(/\s+/g, ''))
    .filter((text) => text.includes(state))
    .map((text) => {
      const open = text.indexOf('{');
      return { selectors: text.slice(0, open).split(','), body: text.slice(open + 1, text.lastIndexOf('}')) };
    });
}

/**
 * Whether one of the rule's selectors holding `state` reaches `node` once the
 * state holds: the state — and the pseudo-element of the fade — taken out of
 * the selector, what is left is a plain selector jsdom can match.
 */
const reaches = (rule: Rule, state: string, node: Element) =>
  rule.selectors
    .filter((selector) => selector.includes(state))
    .some((selector) => node.matches(selector.replace(state, '').replace('::before', '')));

/** The link of a row hovered by the pointer, and focused at the keyboard: what lights the row. */
const STATES = [':has(a:hover)', ':has(a:focus-visible)'];

describe('the row lights up — the rules it emits, by day and by night (SMA-432, A-35)', () => {
  const CASES = FORMS.flatMap((form) => (['light', 'dark'] as const).map((mode) => ({ ...form, mode })));

  it.each(CASES)('$form, $mode: a link of the row hovered, or focused at the keyboard, gives EVERY cell of the row the theme’s `surfaceSubtle` — the frozen actions cell with the others', async ({ mode, ...form }) => {
    serve(form);
    await renderPage(mode);
    const token = createAppTheme(mode).palette.surfaceSubtle.toLowerCase();

    for (const garden of GARDENS) {
      const row = rowOf(garden.name);
      for (const state of STATES) {
        const lit = rulesWith(row, state).filter((rule) => rule.body.toLowerCase() === `background-color:${token};`);
        expect(lit.length, `${garden.name} ${state}: no rule gives the token`).toBeGreaterThanOrEqual(1);
        // A cell left out keeps the card's colour: a band of it across a lit row.
        for (const ground of groundsOf(row)) {
          expect(lit.some((rule) => reaches(rule, state, ground)), `${garden.name} ${state}: <${ground.tagName.toLowerCase()}> is left out`).toBe(true);
        }
      }
    }
  });

  it.each(CASES.filter((form) => !form.phone))('$form, $mode: the fade before the frozen actions cell follows — it ends on the token, on that cell alone', async ({ mode, ...form }) => {
    serve(form);
    await renderPage(mode);
    const token = createAppTheme(mode).palette.surfaceSubtle.toLowerCase();

    for (const garden of GARDENS) {
      const row = rowOf(garden.name);
      for (const state of STATES) {
        const fades = rulesWith(row, state).filter((rule) => rule.selectors.some((selector) => selector.includes(state) && selector.endsWith('::before')));
        expect(fades.length, `${garden.name} ${state}: no rule for the fade`).toBeGreaterThanOrEqual(1);
        for (const fade of fades) {
          expect(fade.body.toLowerCase()).toBe(`background:linear-gradient(toright,transparent,${token});`);
          expect(groundsOf(row).filter((ground) => reaches(fade, state, ground))).toEqual([actionsOf(row)]);
        }
      }
    }
  });

  it.each(CASES)('$form, $mode: the keyboard’s highlight yields to a pointer on a button of the row — every selector under the focus is closed by « no button of the row hovered », the cells’ and the fade’s alike', async ({ mode, ...form }) => {
    serve(form);
    await renderPage(mode);

    for (const garden of GARDENS) {
      const focused = rulesWith(rowOf(garden.name), ':has(a:focus-visible)').flatMap((rule) =>
        rule.selectors.filter((selector) => selector.includes(':has(a:focus-visible)'))
      );
      expect(focused.length, garden.name).toBeGreaterThanOrEqual(1);
      // Alexandre's rule — on a button, the button's effects alone — whatever
      // lit the row: the name focused at the keyboard, then the pointer
      // brought onto the pencil, leaves the row at rest.
      expect(focused.filter((selector) => !selector.includes(':has(a:focus-visible):not(:has(button:hover))')), garden.name).toEqual([]);
    }
  });

  it.each(CASES)('$form, $mode: the row is lit by its LINKS, never by itself — a pointer on the pencil, the bin or a MÉTÉO button is on no link', async ({ mode, ...form }) => {
    serve(form);
    await renderPage(mode);
    const token = createAppTheme(mode).palette.surfaceSubtle.toLowerCase();

    for (const garden of GARDENS) {
      const row = rowOf(garden.name);
      const giving = emittedRules(row)
        .map((text) => text.replace(/\s+/g, '').toLowerCase())
        .filter((text) => text.includes(token));
      expect(giving.length, garden.name).toBeGreaterThanOrEqual(1);
      for (const text of giving) {
        // Every selector that gives the token is conditioned on a link of the row.
        const selectors = text.slice(0, text.indexOf('{')).split(',');
        expect(selectors.filter((selector) => !STATES.some((state) => selector.includes(state))), garden.name).toEqual([]);
      }
    }
  });
});
