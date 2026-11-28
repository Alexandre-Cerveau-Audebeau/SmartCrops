import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createTheme } from '@mui/material/styles';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../i18n/i18n';
import { LanguageProvider } from '../contexts/LanguageContext';
import { catalogFor } from '../test/fixtures/formulas';
import { deferred } from '../test/responses';
import type { GardenLayoutData } from '../services/gardenLayoutApi';
import type { DashboardLevel, FormulasCatalog } from '../types/Dashboard';
import type { Garden } from '../types/Garden';

vi.mock('../services/plantApi', () => ({ fetchPlants: vi.fn() }));
vi.mock('../services/gardenSettingsApi', () => ({
  openGarden: vi.fn(() => Promise.resolve()),
  saveGardenOrder: vi.fn(),
}));

vi.mock('../services/gardenApi', () => ({
  fetchGarden: vi.fn(),
  updateGarden: vi.fn(),
  deleteGarden: vi.fn(),
}));
vi.mock('../services/gardenLayoutApi', () => ({
  fetchLayout: vi.fn(),
  saveLayout: vi.fn(),
}));
vi.mock('../services/formulasApi', () => ({ fetchFormulas: vi.fn() }));

// SMA-452: the settings dialog carries the garden's LOCATION section
// (SMA-454), which reads the weather aggregate while the dialog is open
// (`useDashboardWeather`). The service is mocked whole, the way
// GardenPlanner.location.test.tsx — whose subject it is — mocks it; served
// here as an account with no place stored, so nothing this suite pins
// changes, and no request ever leaves.
vi.mock('../services/weatherApi', async () => {
  const { weatherFixture } = await import('../test/fixtures/weather');
  return {
    fetchDashboardWeather: vi.fn(async () => weatherFixture([], [])),
    searchLocations: vi.fn(),
    saveGardenLocation: vi.fn(),
    clearGardenLocation: vi.fn(),
    saveProfileLocation: vi.fn(),
    clearProfileLocation: vi.fn(),
  };
});

import GardenPlanner from './GardenPlanner';
import { fetchGarden } from '../services/gardenApi';
import { fetchLayout, saveLayout } from '../services/gardenLayoutApi';
import { HttpStatusError } from '../services/httpStatusError';
import { fetchFormulas } from '../services/formulasApi';
import { fetchPlants } from '../services/plantApi';

// SMA-448, lot F3, step L3 — THE PLANNER BOUNDED BY THE SERVED FORMULA (V3:
// the planner shows the limit and disables what exceeds it; pre-flight,
// constat 5: the four add buttons had no bound at all). The bound of each
// dimension is the server's own rule: the larger of the formula's limit and
// the size the garden is stored at — a garden already beyond its formula
// keeps its size, shrinks freely, never grows (Alexandre, 22/09 18:02).

const EMPTY_CONFIG = { orientation: null, gardenType: null, lightSchedule: null, hemisphere: null, latitudeBand: null };

function serve(level: DashboardLevel, width: number, height: number) {
  vi.mocked(fetchGarden).mockResolvedValue({ id: 'g1', name: 'Test garden', layoutWidth: width, layoutHeight: height } as unknown as Garden);
  const layout: GardenLayoutData = { width, height, cellSize: '50cm', cellsJson: null, config: EMPTY_CONFIG, placements: [] };
  vi.mocked(fetchLayout).mockResolvedValue(layout);
  vi.mocked(fetchPlants).mockResolvedValue([]);
  vi.mocked(fetchFormulas).mockResolvedValue(catalogFor(level, { gardenCount: 1, largestGardenSize: { width, height } }));
}

/** Where « See the formulas » and « Sign in again » lead: `/gardens` with the choice asked for, or the login page. */
function GardensStub() {
  const location = useLocation();
  const state = location.state as { formulas?: boolean } | null;
  return <div>{state?.formulas ? 'gardens — formulas open' : 'gardens'}</div>;
}

function renderPlanner() {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={['/gardens/g1/planner']}>
        <Routes>
          <Route path="/gardens/:id/planner" element={<GardenPlanner />} />
          <Route path="/gardens" element={<GardensStub />} />
          <Route path="/login" element={<div>login page</div>} />
        </Routes>
      </MemoryRouter>
    </LanguageProvider>
  );
}

const ADD = ['Add row at top', 'Add row at bottom', 'Add column on left', 'Add column on right'];
const REMOVE = ['Remove top row', 'Remove bottom row', 'Remove left column', 'Remove right column'];

async function enterShapeMode() {
  await screen.findByRole('grid');
  await waitFor(() => expect(fetchFormulas).toHaveBeenCalled());
  fireEvent.click(screen.getByText('Edit shape'));
  await screen.findByRole('button', { name: ADD[0]! });
}

beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem('smartcrops-language', 'en');
  await i18n.changeLanguage('en');
});

afterEach(() => {
  // Unmount FIRST (SMA-452 § 13): this hook runs before Testing Library's
  // automatic cleanup (vitest's `sequence.hooks = 'stack'`); what it puts
  // back below stays in place until the tree that reads it is gone.
  cleanup();
  vi.clearAllMocks();
});

describe('the planner bounded by the formula (SMA-448, lot F3, L3)', () => {
  it('a Novice plan at 20 × 20: in shape mode the four add buttons are disabled and the limit is said; the four remove buttons stay live', async () => {
    serve('novice', 20, 20);
    renderPlanner();
    await enterShapeMode();

    await waitFor(() => {
      for (const name of ADD) expect(screen.getByRole('button', { name })).toBeDisabled();
    });
    for (const name of REMOVE) expect(screen.getByRole('button', { name })).toBeEnabled();
    const note = document.querySelector('[data-planner-limit]');
    expect(note).not.toBeNull();
    expect(note!.textContent).toContain('20 × 20');
    expect(note!.textContent).toContain('Novice');
  });

  it('a Novice plan at 10 × 8: the add buttons are live, and nothing is said', async () => {
    serve('novice', 10, 8);
    // The catalogue HELD, then landed inside `act` (SMA-452 § 12): until it
    // lands the planner has no bound at all, and draws live buttons and no
    // note then too — `enterShapeMode` only waits for the request to leave.
    const catalogue = deferred<FormulasCatalog>();
    vi.mocked(fetchFormulas).mockReturnValue(catalogue.promise);
    renderPlanner();
    await enterShapeMode();
    await act(async () =>
      catalogue.resolve(catalogFor('novice', { gardenCount: 1, largestGardenSize: { width: 10, height: 8 } }))
    );

    for (const name of ADD) expect(screen.getByRole('button', { name })).toBeEnabled();
    expect(document.querySelector('[data-planner-limit]')).toBeNull();
  });

  // The smallest scene that crosses a formula's bound in both dimensions: 21 ×
  // 21 for the Novice's 20 × 20 — 441 cells, drawn three times here (the
  // plan, a row removed, the row added back). The rule has no branch per
  // formula (`planSizeBound`: the larger of the limit and the stored size),
  // and the Gardener's own kept plan, 60 × 60, is read once by the settings
  // dialog below: 3 600 cells drawn three times cost this test 6 s alone and
  // 13 s under the whole suite's load, for the same proof.
  it('a Novice plan already at 21 × 21 keeps its size: no growth beyond 21, a row removed may be added back, and the note says the plan is beyond the formula', async () => {
    serve('novice', 21, 21);
    renderPlanner();
    await enterShapeMode();

    await waitFor(() => expect(screen.getByRole('button', { name: 'Add row at top' })).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Add column on right' })).toBeDisabled();
    expect(document.querySelector('[data-planner-limit]')!.textContent).toContain('21 × 21');

    fireEvent.click(screen.getByRole('button', { name: 'Remove top row' }));
    expect(screen.getByRole('button', { name: 'Add row at top' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Add row at bottom' })).toBeEnabled();
    // The columns are still at 21.
    expect(screen.getByRole('button', { name: 'Add column on left' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Add row at top' }));
    expect(screen.getByRole('button', { name: 'Add row at top' })).toBeDisabled();
  });

  it('the settings dialog bounds the columns and rows to the formula: a Novice typing 30 gets 20, and reads why', async () => {
    serve('novice', 10, 8);
    renderPlanner();
    await screen.findByRole('grid');
    await waitFor(() => expect(fetchFormulas).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const columns = await screen.findByLabelText('Columns');
    await waitFor(() => expect(columns).toHaveAttribute('max', '20'));
    expect(document.querySelector('[data-config-limit]')!.textContent).toContain('20 × 20');

    fireEvent.change(columns, { target: { value: '30' } });
    expect(columns).toHaveValue(20);
  });

  it('the settings dialog of a Gardener plan already at 60 × 60 bounds at 60, and says the plan is kept beyond the formula', async () => {
    serve('gardener', 60, 60);
    renderPlanner();
    await screen.findByRole('grid');
    await waitFor(() => expect(fetchFormulas).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const columns = await screen.findByLabelText('Columns');
    await waitFor(() => expect(columns).toHaveAttribute('max', '60'));
    expect(document.querySelector('[data-config-limit]')!.textContent).toContain('60 × 60');
  });

  it('the catalogue could not be read: the buttons stay live and nothing is said — the server remains the judge', async () => {
    serve('novice', 20, 20);
    // Held, then failed inside `act` (SMA-452 § 12): a catalogue still on its
    // way draws the same live buttons, so the failure must have landed first.
    const catalogue = deferred<FormulasCatalog>();
    vi.mocked(fetchFormulas).mockReturnValue(catalogue.promise);
    renderPlanner();
    await enterShapeMode();
    await act(async () => catalogue.reject(new Error('down')));

    for (const name of ADD) expect(screen.getByRole('button', { name })).toBeEnabled();
    expect(document.querySelector('[data-planner-limit]')).toBeNull();
  });
});

// SMA-448, lot F3, step L4 (R3-E1) — THE SAVE THAT DOES NOT GO THROUGH, each
// outcome its own truth: a plan the server refuses for its size says the
// formula's limit and the plan's size, with a door to the choice of
// formula; a session that expired says so and how to sign in again; a right
// the account lacks says the right; a failure proposes to try again.
/** The server's refusal of a 21st row on a Novice plan of 20 × 20. */
const refusedBySize = () =>
  new HttpStatusError('Request failed (403)', 403, {
    status: 403,
    code: 'formula.gardenSize',
    formula: 'novice',
    limit: { width: 20, height: 20 },
    current: { width: 20, height: 20 },
    requested: { width: 20, height: 21 },
  });

/** A dirty plan: the catalogue unreadable — the server the judge — and one row added, then saved: the planner's one toast, by its mark. */
async function growAndSave() {
  serve('novice', 20, 20);
  vi.mocked(fetchFormulas).mockRejectedValue(new Error('down'));
  renderPlanner();
  await enterShapeMode();
  fireEvent.click(screen.getByRole('button', { name: 'Add row at top' }));
  fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]!);
  await waitFor(() => expect(saveLayout).toHaveBeenCalled());
  // The planner's one toast, by its mark: the page has other alerts.
  await waitFor(() => expect(document.querySelector('[data-planner-toast]')).not.toBeNull());
  return document.querySelector<HTMLElement>('[data-planner-toast]')!;
}

describe('the save refused or failed, said truthfully (SMA-448, lot F3, L4 — R3-E1)', () => {
  it('a plan beyond the formula: the toast says the limit and the size asked, and — the refused change undone, nothing unsaved left — « See the formulas » leads to Mes Jardins with the choice open', async () => {
    vi.mocked(saveLayout).mockRejectedValue(refusedBySize());

    const alert = await growAndSave();

    expect(alert.textContent).toContain('Novice');
    expect(alert.textContent).toContain('20 × 20');
    expect(alert.textContent).toContain('20 × 21');
    expect(alert.textContent).not.toMatch(/failed to save/i);
    // The row the server refused, undone: the plan is as it was saved — the
    // reducer's undo restores the captured `isDirty`, so nothing unsaved is
    // left to lose (SMA-437, review of the v3, M9) and the door leads
    // straight to Mes Jardins, as it always did.
    fireEvent.click(screen.getByRole('button', { name: 'Undo last action' }));
    expect(screen.queryByTestId('dirty-bar')).toBeNull();
    fireEvent.click(within(alert).getByRole('button', { name: 'See the formulas' }));
    expect(await screen.findByText('gardens — formulas open')).toBeInTheDocument();
  });

  it('a session that expired: the toast says so, and « Sign in again » leads to the login page — never « try again »', async () => {
    vi.mocked(saveLayout).mockRejectedValue(new HttpStatusError('Request failed (401)', 401));

    const alert = await growAndSave();

    expect(alert.textContent).toContain('Your session has expired. Sign in again to continue.');
    expect(alert.textContent).not.toMatch(/try again/i);
    fireEvent.click(within(alert).getByRole('button', { name: 'Sign in again' }));
    expect(await screen.findByText('login page')).toBeInTheDocument();
  });

  it('a right the account lacks: the toast says the right, not a retry', async () => {
    vi.mocked(saveLayout).mockRejectedValue(new HttpStatusError('Request failed (403)', 403));

    const alert = await growAndSave();

    expect(alert.textContent).toContain('Your account is not allowed to do this.');
    expect(within(alert).queryByRole('button', { name: 'See the formulas' })).toBeNull();
  });

  it('a failure: « Failed to save layout. » as before — the Save button the retry', async () => {
    vi.mocked(saveLayout).mockRejectedValue(new TypeError('Failed to fetch'));

    const alert = await growAndSave();

    expect(alert.textContent).toContain('Failed to save layout.');
    expect(within(alert).queryByRole('button', { name: 'See the formulas' })).toBeNull();
    expect(within(alert).queryByRole('button', { name: 'Sign in again' })).toBeNull();
  });
});

// SMA-437, review of the v3, M9 — « See the formulas » on a plan with UNSAVED
// changes, the only case it shows in practice (it follows a refused save):
// the door used to leave the planner at once and throw the draft away,
// placements included, without a word. It now asks first — the bar's own
// state, `isDirty` (SMA-309), the one source of truth of « modifié » — and a
// plan with nothing unsaved (the undo above) keeps today's direct way.
describe('« See the formulas » on a modified plan asks before leaving (SMA-437, review of the v3, M9)', () => {
  const LEAVE = { name: 'Leave without saving?' };

  it('the click opens the confirmation — the unsaved changes would be lost — and nothing navigates', async () => {
    vi.mocked(saveLayout).mockRejectedValue(refusedBySize());
    const alert = await growAndSave();
    expect(screen.getByTestId('dirty-bar')).toBeInTheDocument();

    fireEvent.click(within(alert).getByRole('button', { name: 'See the formulas' }));

    const dialog = await screen.findByRole('dialog', LEAVE);
    expect(dialog).toHaveAccessibleDescription(/unsaved changes will be lost/i);
    expect(screen.queryByText('gardens — formulas open')).toBeNull();
    expect(screen.getByTestId('dirty-bar')).toBeInTheDocument();
  });

  it('« Stay » keeps everything: the dialog closes, the plan stays modified on the planner, the toast and its door stay', async () => {
    vi.mocked(saveLayout).mockRejectedValue(refusedBySize());
    const alert = await growAndSave();
    fireEvent.click(within(alert).getByRole('button', { name: 'See the formulas' }));
    const dialog = await screen.findByRole('dialog', LEAVE);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Stay' }));

    await waitFor(() => expect(screen.queryByRole('dialog', LEAVE)).toBeNull());
    expect(screen.getByTestId('dirty-bar')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add row at top' })).toBeInTheDocument();
    expect(within(alert).getByRole('button', { name: 'See the formulas' })).toBeInTheDocument();
    expect(screen.queryByText('gardens — formulas open')).toBeNull();
  });

  // SMA-457, PR #319, fix round 3 — E9 (the Extension's minor on the dialog
  // above): MUI paints snackbars (1400) above modals (1300), and the refusal
  // toast stays open under the question — on purpose, « Rester » finds it
  // again. On a short viewport its box covered « Rester » / « Quitter sans
  // enregistrer » and took their clicks. While the question is open the
  // toast steps under the modal; « Stay » puts it back above the page. The
  // tiers are MUI's defaults — the suite renders no theme of its own, and the
  // app's theme customizes no zIndex (CookieBanner.test.tsx reads them the
  // same way) — and jsdom resolves the computed z-index from emotion's
  // styles: a value that is not a number fails here, it never passes.
  it('while the question is open the toast rides under the modal — and back above the page once « Stay » closes it', async () => {
    vi.mocked(saveLayout).mockRejectedValue(refusedBySize());
    const alert = await growAndSave();
    const snackbar = alert.closest('.MuiSnackbar-root') as HTMLElement | null;
    expect(snackbar).not.toBeNull();
    const { modal } = createTheme().zIndex;
    const zIndexOf = (el: Element) => {
      const z = getComputedStyle(el).zIndex;
      expect(z).toMatch(/^\d+$/);
      return Number(z);
    };

    fireEvent.click(within(alert).getByRole('button', { name: 'See the formulas' }));
    const dialog = await screen.findByRole('dialog', LEAVE);
    expect(zIndexOf(snackbar!)).toBeLessThan(modal);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Stay' }));

    await waitFor(() => expect(screen.queryByRole('dialog', LEAVE)).toBeNull());
    expect(zIndexOf(snackbar!)).not.toBeLessThan(modal);
    expect(within(alert).getByRole('button', { name: 'See the formulas' })).toBeInTheDocument();
  });

  it('« Leave without saving » leads to Mes Jardins with the choice open', async () => {
    vi.mocked(saveLayout).mockRejectedValue(refusedBySize());
    const alert = await growAndSave();
    fireEvent.click(within(alert).getByRole('button', { name: 'See the formulas' }));
    const dialog = await screen.findByRole('dialog', LEAVE);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Leave without saving' }));

    expect(await screen.findByText('gardens — formulas open')).toBeInTheDocument();
  });

  // The contract of « Rester » beyond its button (the commit's own words): the
  // initial focus — so Enter loses nothing — and Escape, as `RemovePlacementDialog`
  // pins them for its Cancel. Each is one attribute of the dialog, and nothing
  // else held it.
  it('« Stay » has the initial focus — the safe default', async () => {
    vi.mocked(saveLayout).mockRejectedValue(refusedBySize());
    const alert = await growAndSave();
    fireEvent.click(within(alert).getByRole('button', { name: 'See the formulas' }));
    const dialog = await screen.findByRole('dialog', LEAVE);

    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Stay' })).toHaveFocus());
  });

  it('Escape stays: the dialog closes, the plan stays modified on the planner, nothing navigates', async () => {
    vi.mocked(saveLayout).mockRejectedValue(refusedBySize());
    const alert = await growAndSave();
    fireEvent.click(within(alert).getByRole('button', { name: 'See the formulas' }));
    const dialog = await screen.findByRole('dialog', LEAVE);

    fireEvent.keyDown(dialog, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog', LEAVE)).toBeNull());
    expect(screen.getByTestId('dirty-bar')).toBeInTheDocument();
    expect(within(alert).getByRole('button', { name: 'See the formulas' })).toBeInTheDocument();
    expect(screen.queryByText('gardens — formulas open')).toBeNull();
  });
});
