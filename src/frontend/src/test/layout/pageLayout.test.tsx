import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { IS_CI, findChrome, makeOutDir, removeOutDir, terminateChildren } from './chrome.mjs';
import { buildPageHarness, openPage, writePageHarness, type PageSession } from './pageChrome.mjs';
import type { ChoiceMeasure, DialogMeasure, EdgeCardMeasure, GardenRowHit, GardenRowsMeasure, GardensMeasure, NoviceMeasure, PageGridMeasure, PageMeasure, PanelFocus, PanelMeasure, PanelText, PlannerLimitMeasure, PlantingMeasure, ScrollMeasure, TitleMeasure, WeatherMeasure } from './pageHarness';
import { CHOICE_SCENES, GARDENS_LIST_KINDS, NOVICE_LONG_NAMES, NOVICE_SCENES, WEATHER_CITY_NAMES, WEATHER_CITY_SCENES, edgesSceneData, gardensSceneData, weatherCitySceneData, type GardensListKind, type WeatherCityScene } from './scenes';
import { DRAWN_AT_REST, VISIBLE_OVERLAP_PX, type CardMeasure } from './measure';
import { COVER_PLANT_INSET, plantInsetPx } from '../../utils/gardenPreview';
import { capabilitiesFor, presetFor } from '../fixtures/formulas';
import { permitsBlock, sizesFor } from '../../constants/dashboardCapabilities';
import { LIVE_REGION_CLEAR_MS } from '../../hooks/useLiveRegion';
import type { DashboardLevel, DashboardSize } from '../../types/Dashboard';
import { contrast, hex, resolveColor } from '../contrast';
import { createAppTheme } from '../../theme';
import fr from '../../i18n/fr.json';
import { ROOMY_DESKTOP_MIN_WIDTH } from '../../pages/gardenPlanner/GridControls';
import { getPlannerTokens } from '../../theme/plannerTokens';

/**
 * SMA-437, lot V39, PR B, step B9 — the compact action bar ON THE WHOLE PAGE,
 * in a real engine (pre-flight, § C.6 n° 2 and 3; technical decision 12).
 *
 * What jsdom cannot prove, proven here: the bar's place under the real site
 * navbar, its stacking, its height; the relay at the scroll position the
 * header's buttons cross the line « navbar + bar », both ways; the real focus
 * moving between the twins through `inert`; `scroll-padding-top` bringing a
 * focused control out from under the two bars; the content that stays still
 * when Edit mode is toggled from the bar; no bar at the Novice formula nor
 * while the layout loads. At five viewports — two phones, a portrait tablet,
 * a desktop, a phone in landscape — at the Gardener and the Expert formulas,
 * out of and in Edit mode; at night and in English at 360 and 1 280 px.
 *
 * SMA-448, lot F2: THE NOVICE PAGE too, as the app
 * mounts it — six scenes at 360, 390, 600, 768, 1 024 and 1 280 px, measured
 * as one card and card by card, where the scenes' harness measured a tree
 * rebuilt beside the page (the last describe).
 *
 * And the PROBES (the rule of SMA-446): the page broken on purpose — the bar
 * over the navbar, a label wider than its half, a save region born filled, a
 * toggle unmounted at the key — each of which the SAME checks must report.
 *
 * SMA-437, lot V3-07, P5: THE CUSTOMIZE DRAWER too, opened from the header —
 * forty cases at the five widths, measured as one card, every text's contrast
 * read on what is painted behind it, the keyboard driven for real — in the
 * Weather group's hook (the second describe). SMA-437: its
 * note and « Réinitialiser » under it, read just after a switch and six
 * seconds later on the page's simulated timers — the button never moves by
 * itself.
 *
 * SMA-448: THE CHOICE SCREEN'S ONE SCROLL — what
 * scrolls while it is open, the page under it locked, and the page given
 * back, where it stood, once the screen is gone — at its four doors: the
 * mandatory screen, the chip, the Customize panel left open under it, and
 * « Voir les formules » of a refused creation.
 *
 * SMA-437, lot V3-06: THE EDGES OF THE PAGE — the title « Mes Jardins », and
 * Tips and To-do in Large with their invitation stuck at the foot of their
 * zone, or Tips' in the middle of the card, at the five widths, by day and by
 * night, in French and in English — in the Weather group's hook too, once
 * the drawer's Chromes have closed.
 *
 * SMA-477: THE PLANNER'S TOAST OVER ITS UNSAVED-CHANGES BAR — a plan
 * modified, its save refused: the toast above the bar, centred over it, at
 * the `bottom` the page asks for, at 1 024 and 1 280 px; above it at a
 * phone's 360 px. What MUI's own `@media (min-width:600px)` rule undid from
 * 600 px up, and jsdom — which applies no such rule — could not see.
 *
 * THE PLANNER'S TOOLBAR — its undo/redo/zoom cluster, in the toolbar from
 * 600 px and in the grid card's pill under it, and its shape pencil, the last
 * control of the exposure row: the order, the lines, the gaps, the pencil's
 * two faces, its text where its line leaves it room and the row's height,
 * which the text never changes, its tooltip under the real pointer and under
 * the keyboard's focus, what overlaps or leaves its card, by day and by
 * night, at rest and in shape mode, at the pre-flight's five widths and on
 * the two sides of ROOMY_DESKTOP_MIN_WIDTH; the row that shape mode adds
 * under the exposure row, the pencil's box and the two rows' compared at rest
 * and in shape mode,
 * two clicks of a real pointer at the pencil's centre; and what holds the
 * focus once a redo has emptied the future, and once an undo has emptied the
 * history, then after the real Tab key; and the outline the keyboard's focus
 * draws on an inert arrow, reached by the real Tab key or left there by an
 * undo made at the keyboard.
 *
 * SMA-432: A GARDEN'S WHOLE ROW OPENS IT AND LIGHTS UP in the Large and in the
 * Full width of the Gardens widget — under a REAL pointer and a REAL keyboard
 * (the launcher's `pointer`, `click` and its Tab key): what the engine finds
 * at every point of a row, what paints the row with the pointer on a data
 * cell, on the chevron, on the pencil, where a real click leads, and the
 * Medium and the Small as they were — at the four sizes, by day and by night,
 * on a phone, in Edit mode; in the Weather group's hook too.
 *
 * Chrome as the scenes' suite finds it: without it the suite is SKIPPED on a
 * workstation and FAILS on CI.
 */

const CHROME = findChrome();

if (!CHROME && IS_CI) {
  throw new Error(
    'No Chrome for the page harness on CI: set CHROME_BIN or install google-chrome — the suite must run there, never skip.'
  );
}

interface PageView {
  id: string;
  width: number;
  height: number;
  /** A device: its scrollbar drawn over the page, as on a phone or a tablet. */
  mobile: boolean;
}

/** The pre-flight's five viewports (§ C.6 n° 2): two phones, a portrait tablet, a desktop, a phone in landscape. */
const VIEWS: PageView[] = [
  { id: '360x780', width: 360, height: 780, mobile: true },
  { id: '390x844', width: 390, height: 844, mobile: true },
  { id: '768x1024', width: 768, height: 1024, mobile: true },
  { id: '1280x800', width: 1280, height: 800, mobile: false },
  { id: '568x320', width: 568, height: 320, mobile: true },
];

const LEVELS = ['gardener', 'expert'] as const;
type Level = (typeof LEVELS)[number];

/** The bar at rest, and in Edit mode from 600 px: 53 px and its 1 px rule (V3-05, `.cb-in`). */
const BAR_HEIGHT = 54;
/** The bar in Edit mode on a phone: two lines (A-10.4), 72.7 px drawn — its `offsetHeight` rounds it. */
const BAR_HEIGHT_PHONE_EDIT = 73;
/** The relay is proven at the computed scroll position, give or take the pre-flight's 2 px step. */
const RELAY_STEP = 2;

/** One scenario of a formula at one viewport: the measurements its steps took. */
interface LevelRun {
  /** The top of the page, before anything. */
  top: PageMeasure;
  /** The plantings of the Gardens widget's thumbnails at the top — contained, their inset in px (U2's control). */
  plantings: PlantingMeasure[];
  /** Out of Edit mode: the scroll position the header's buttons cross the line, and the page just before it, just after it, and back before it. */
  relay: { expected: number; before: PageMeasure; after: PageMeasure; back: PageMeasure };
  /** Mid-page, the header's toggle focused before the scroll. */
  mid: PageMeasure;
  /** Enter on the bar's toggle, mid-page: Edit mode; and where the first card visible under the bars stood before and after. */
  enter: { after: PageMeasure; card: string; before: number; now: number };
  /** In Edit mode: the relay again — the bar two lines tall on a phone —, then back mid-page. */
  editRelay: { expected: number; before: PageMeasure; after: PageMeasure };
  /** A control put under the two bars, then focused: where it ends, and the line it must clear. */
  padding: { top: number; line: number };
  /** A gesture in Edit mode: the save's region while it saves, and once saved. */
  save: { idle: PageMeasure; pending: PageMeasure; saved: PageMeasure };
  /** Enter on the bar's toggle again: out of Edit mode, the content still. */
  leave: { after: PageMeasure; card: string; before: number; now: number };
}

/** What one viewport's session measured, or why it could not. */
interface ViewResult {
  levels: Partial<Record<Level, LevelRun>>;
  novice: { top: PageMeasure; mid: PageMeasure } | null;
  loading: PageMeasure | null;
  night: { rest: PageMeasure; edit: PageMeasure } | null;
  english: { rest: PageMeasure; edit: PageMeasure } | null;
  probes: Record<string, PageMeasure>;
}

const results = new Map<string, ViewResult>();
const failures = new Map<string, unknown>();
let outDir = '';

const selectors = {
  headerToggle: '[data-dashboard-header] [data-page-action="edit"]',
  barToggle: '[data-compact-bar] [data-page-action="edit"]',
  region: '[data-save-status]',
  hide: 'button[aria-label^="Masquer "]',
  drag: 'button[aria-label^="Déplacer "]',
  bar: '[data-compact-bar]',
};

/** A phone: under 600 px wide, the bar in two lines in Edit mode. */
const isPhone = (view: PageView) => view.width < 600;

/** The line the bar relays at, in the window: the navbar's bottom plus the bar's height. */
const lineOf = (m: PageMeasure) => m.navbar.y + m.navbar.h + (m.bar?.height ?? 0);

/** The scroll position the header's repeated buttons cross that line. */
const relayOf = (m: PageMeasure) => m.headerRow.docBottom - lineOf(m);

// ── The Novice page (SMA-448, lot F2) ──────────────────────────────────────

/**
 * One run of the Novice page: the language, the theme and the wall clock the
 * page is told; grouped by viewport below, one Chrome per viewport. The
 * scenes' harness measured the page on a tree rebuilt beside it; the page is
 * measured here, as the app mounts it — the Extension's finding.
 */
interface NoviceRun {
  /** `fr@360`… */
  id: string;
  lang: 'fr' | 'en';
  theme: 'light' | 'dark';
  /** The wall clock the page is told the machine has; inert while `freeze.ts` freezes the harness's instant over it (#8). */
  clockMs?: number;
}

interface NoviceView extends PageView {
  runs: NoviceRun[];
}

/** A day in another month and another year: the wall clock one run is told (#8). */
const ANOTHER_DAY = Date.UTC(2027, 1, 3, 15, 30, 0);

const french = (id: string): NoviceRun => ({ id, lang: 'fr', theme: 'light' });

/**
 * The five widths of the brief — 360, 390, 600, 1 024, 1 280 — and 768, the
 * portrait tablet the bar's scenarios use: the phones, the tablet's lower
 * edge, the portrait and the landscape tablets, the desktop. At 360: the twin
 * run (determinism, #4), English (language parity), the night, and the page
 * told another day (#8); at 1 280: the night.
 */
const NOVICE_VIEWS: NoviceView[] = [
  {
    id: '360x780',
    width: 360,
    height: 780,
    mobile: true,
    runs: [
      french('fr@360'),
      french('fr@360-twin'),
      { id: 'en@360', lang: 'en', theme: 'light' },
      { id: 'dark@360', lang: 'fr', theme: 'dark' },
      { id: 'fr@360-clock', lang: 'fr', theme: 'light', clockMs: ANOTHER_DAY },
    ],
  },
  { id: '390x844', width: 390, height: 844, mobile: true, runs: [french('fr@390')] },
  { id: '600x1024', width: 600, height: 1024, mobile: true, runs: [french('fr@600')] },
  { id: '768x1024', width: 768, height: 1024, mobile: true, runs: [french('fr@768')] },
  { id: '1024x768', width: 1024, height: 768, mobile: true, runs: [french('fr@1024')] },
  { id: '1280x800', width: 1280, height: 800, mobile: false, runs: [french('fr@1280'), { id: 'dark@1280', lang: 'fr', theme: 'dark' }] },
];

/** Every run, with the width of its viewport. */
const NOVICE_RUNS: Array<NoviceRun & { vw: number }> = NOVICE_VIEWS.flatMap((view) =>
  view.runs.map((run) => ({ ...run, vw: view.width }))
);

/** The Novice page, by run then by scene name. */
const noviceCases = new Map<string, Map<string, NoviceMeasure>>();

/**
 * The readiness probe: what `navigate` rejected with when the gardens'
 * aggregate answered 500 — the page shows its load error, and the launcher
 * must say so rather than measure it (the Extension's second draw,
 * `11595896…`). Null when it resolved: the defect the probe exists to see.
 */
let noviceLoadFailure: string | null = null;

/** A run by its id — never by its position. */
const noviceRunOf = (id: string): NoviceRun & { vw: number } => {
  const run = NOVICE_RUNS.find((candidate) => candidate.id === id);
  if (!run) throw new Error(`No Novice run ${id}`);
  return run;
};

/** The query of one scene in one run. */
const noviceQuery = (run: NoviceRun, sceneName: string) =>
  `level=novice&theme=${run.theme}&lang=${run.lang}&scene=${sceneName}${run.clockMs ? `&clock=${run.clockMs}` : ''}`;

/** Every scene of every run of one viewport, in one Chrome — and, at 360 px, the readiness probe. */
async function runNoviceView(view: NoviceView): Promise<Map<string, Map<string, NoviceMeasure>>> {
  const session = await openPage(CHROME!, outDir, { label: `novice-${view.id}`, width: view.width, height: view.height, mobile: view.mobile });
  try {
    const byRun = new Map<string, Map<string, NoviceMeasure>>();
    for (const run of view.runs) {
      const byScene = new Map<string, NoviceMeasure>();
      for (const scene of NOVICE_SCENES) {
        await session.navigate(noviceQuery(run, scene.name));
        byScene.set(scene.name, await session.evaluate<NoviceMeasure>('window.__page.measureNovice()'));
      }
      byRun.set(run.id, byScene);
    }
    if (view.width === 360) {
      noviceLoadFailure = await session.navigate(`${noviceQuery(french('probe'), 'novice-3')}&fail=gardens`).then(
        () => null,
        (error: unknown) => String(error)
      );
    }
    return byRun;
  } finally {
    await session.close();
  }
}

// ── The choice screen and the refusals (SMA-448, lot F3, L7) ───────────────

interface ChoiceRun {
  id: string;
  lang: 'fr' | 'en';
  theme: 'light' | 'dark';
}

interface ChoiceView extends PageView {
  runs: ChoiceRun[];
}

/**
 * The five widths of the brief — 360, 390, 600, 1 024, 1 280 — for the choice
 * screen (V5: a new form of the v3 enters the harness); the night at 360 and
 * 1 280 (the veil), English at 1 280 (language parity).
 */
const CHOICE_VIEWS: ChoiceView[] = [
  { id: '360x780', width: 360, height: 780, mobile: true, runs: [{ id: 'fr@360', lang: 'fr', theme: 'light' }, { id: 'dark@360', lang: 'fr', theme: 'dark' }] },
  { id: '390x844', width: 390, height: 844, mobile: true, runs: [{ id: 'fr@390', lang: 'fr', theme: 'light' }] },
  { id: '600x1024', width: 600, height: 1024, mobile: true, runs: [{ id: 'fr@600', lang: 'fr', theme: 'light' }] },
  { id: '1024x768', width: 1024, height: 768, mobile: true, runs: [{ id: 'fr@1024', lang: 'fr', theme: 'light' }] },
  {
    id: '1280x800',
    width: 1280,
    height: 800,
    mobile: false,
    runs: [
      { id: 'fr@1280', lang: 'fr', theme: 'light' },
      { id: 'dark@1280', lang: 'fr', theme: 'dark' },
      { id: 'en@1280', lang: 'en', theme: 'light' },
    ],
  },
  // SMA-448 (Alexandre, 27/09): the desktop windows
  // where the three « Choisir » must be seen without scrolling — a common
  // laptop's, the browser's bar deducted, and a larger one.
  { id: '1280x720', width: 1280, height: 720, mobile: false, runs: [{ id: 'fr@1280x720', lang: 'fr', theme: 'light' }] },
  { id: '1440x900', width: 1440, height: 900, mobile: false, runs: [{ id: 'fr@1440x900', lang: 'fr', theme: 'light' }] },
];
/** The windows of A2: where the buttons are measured against the fold. */
const FOLD_RUNS = ['fr@1280x720', 'fr@1440x900'];
/** Every run with its viewport's width and its view's id — the key a failed view is recorded under (S4). */
const CHOICE_RUNS: Array<ChoiceRun & { vw: number; viewId: string }> = CHOICE_VIEWS.flatMap((view) =>
  view.runs.map((run) => ({ ...run, vw: view.width, viewId: view.id }))
);
/** The choice screen, by run then by scene name. */
const choiceCases = new Map<string, Map<string, ChoiceMeasure>>();
/** The creation's refusals at the five widths. */
const REFUSAL_VIEWS: PageView[] = CHOICE_VIEWS.map(({ id, width, height, mobile }) => ({ id, width, height, mobile }));
const refusalCases = new Map<string, { limit: DialogMeasure; unauthorized: DialogMeasure }>();
/** The planner's views: 1 024 px, the catalogue in its sheet, and 1 280 px, the catalogue beside the grid. */
const PLANNER_VIEWS: PageView[] = [
  { id: '1024x768', width: 1024, height: 768, mobile: true },
  { id: '1280x800', width: 1280, height: 800, mobile: false },
];
const plannerCases = new Map<string, { limit: PlannerLimitMeasure; refused: DialogMeasure; unauthorized: DialogMeasure }>();

const choiceRunOf = (id: string): ChoiceRun & { vw: number; viewId: string } => {
  const run = CHOICE_RUNS.find((candidate) => candidate.id === id);
  if (!run) throw new Error(`No choice run ${id}`);
  return run;
};

const OFFERS_DRAWN = 'document.querySelectorAll("[data-formula-offer]").length === 3';
/**
 * SMA-452 — the dialog, or the toast, around `anchor` has finished appearing
 * (`atRest` of the page harness): drawn at its size, opaque, nothing in it
 * still moving. Waited on before a dialog or a toast is measured — measured
 * while it fades or grows in, it is the animation that is measured.
 */
const AT_REST = (anchor: string) => `window.__page.atRest(${JSON.stringify(anchor)})`;

/** The choice screen gone: MUI unmounts its root once the closing transition is over. */
const SCREEN_GONE = '!document.querySelector("[data-formula-choice-dialog]")';

/**
 * SMA-448 — the page scrolled a little before the chip is
 * pressed: 16 px, under the 27.7 px at which the compact bar comes down on a
 * desktop (measured), so the chip stays clear of every bar and pressable —
 * and closing gives the focus back to it.
 */
const SCROLLED_BEFORE_CHIP = 16;

/** The screen as it closes (D2): reopened from the chip on a page scrolled a little, closed by its button; mandatory, closed by the first choice. */
interface ChoiceClosing {
  chip: { clear: boolean; before: ScrollMeasure; open: ScrollMeasure; closed: ScrollMeasure };
  mandatory: { open: ScrollMeasure; closed: ScrollMeasure };
  /** From the Customize panel's link, the panel left open under the screen: open; the screen gone, the panel still there; the panel closed too. */
  panel: { open: ScrollMeasure; closed: ScrollMeasure; panelClosed: ScrollMeasure };
  /** From « Voir les formules » of a creation the formula refused — the creation dialog closing as the screen opens: open, then closed by its button. */
  create: { open: ScrollMeasure; closed: ScrollMeasure };
}
/** The closings, by view — one run each: what scrolls follows neither the theme nor the language. */
const choiceClosings = new Map<string, ChoiceClosing>();

/** Every scene of every run of one viewport, in one Chrome: the screen by itself on an account that never chose, from the chip otherwise. */
async function runChoiceView(view: ChoiceView): Promise<Map<string, Map<string, ChoiceMeasure>>> {
  const session = await openPage(CHROME!, outDir, { label: `choice-${view.id}`, width: view.width, height: view.height, mobile: view.mobile });
  try {
    const byRun = new Map<string, Map<string, ChoiceMeasure>>();
    for (const run of view.runs) {
      const byScene = new Map<string, ChoiceMeasure>();
      for (const scene of CHOICE_SCENES) {
        await session.navigate(`choice=${scene.name}&theme=${run.theme}&lang=${run.lang}`);
        if (scene.opened === 'chip') await session.evaluate('window.__page.click("[data-level-chip]")');
        await session.waitFor(OFFERS_DRAWN, `the three offers of ${scene.name}`);
        await session.waitFor(AT_REST('[data-formula-choice]'), `the screen of ${scene.name} at rest`);
        await settle(session);
        byScene.set(scene.name, await session.evaluate<ChoiceMeasure>('window.__page.measureChoice()'));
      }
      byRun.set(run.id, byScene);
    }
    // D2 — the screen as it closes, once per view, after its scenes: its
    // failure recorded on its own, the scenes measured above kept.
    try {
      choiceClosings.set(view.id, await runChoiceClosing(session, view.runs[0]!));
    } catch (error) {
      failures.set(`choice-closing-${view.id}`, error);
    }
    return byRun;
  } finally {
    await session.close();
  }
}

/**
 * SMA-448 — the choice screen as it CLOSES. Reopened from
 * the chip on a page scrolled a little — the chip pressed where a reader can
 * press it —, then closed by its button; and mandatory, closed by the first
 * choice, which the page stamps as the server does. What scrolls before,
 * with the screen open, and once it is gone.
 */
async function runChoiceClosing(session: PageSession, run: ChoiceRun): Promise<ChoiceClosing> {
  const scrollNow = () => session.evaluate<ScrollMeasure>('window.__page.measureScroll()');

  await session.navigate(`choice=choice-change&theme=${run.theme}&lang=${run.lang}`);
  await scroll(session, SCROLLED_BEFORE_CHIP);
  const clear = await session.evaluate<boolean>('window.__page.hit("[data-level-chip]")');
  const before = await scrollNow();
  await call(session, 'click("[data-level-chip]")');
  await session.waitFor(OFFERS_DRAWN, 'the three offers, from the chip');
  await settle(session);
  const open = await scrollNow();
  await call(session, 'click("[data-formula-choice-close]")');
  await session.waitFor(SCREEN_GONE, 'the screen gone, closed by its button');
  await settle(session);
  const closed = await scrollNow();

  await session.navigate(`choice=choice-first&theme=${run.theme}&lang=${run.lang}`);
  await session.waitFor(OFFERS_DRAWN, 'the three offers of the mandatory screen');
  await settle(session);
  const mandatoryOpen = await scrollNow();
  await call(session, `click(${JSON.stringify('[data-formula-offer="gardener"] > button')})`);
  await session.waitFor(SCREEN_GONE, 'the mandatory screen gone, on the first choice');
  await settle(session);
  const mandatoryClosed = await scrollNow();

  // The two doors where an overlay of the page is
  // there as the screen opens, each holding MUI's own lock (neither passes
  // `disableScrollLock`): the Customize panel, left open under the screen;
  // and « Voir les formules » of a refused creation, which closes the
  // creation dialog as it opens the screen. The page scrolled a little first.
  await session.navigate(`choice=choice-change&theme=${run.theme}&lang=${run.lang}`);
  await scroll(session, SCROLLED_BEFORE_CHIP);
  await openPanel(session);
  await call(session, 'click("[data-panel-change-formula]")');
  await session.waitFor(OFFERS_DRAWN, 'the three offers, from the panel');
  await settle(session);
  const panelOpen = await scrollNow();
  await call(session, 'click("[data-formula-choice-close]")');
  await session.waitFor(SCREEN_GONE, 'the screen gone, the panel still open');
  await settle(session);
  const panelScreenGone = await scrollNow();
  // The focus is back on the panel's link: Escape closes the panel.
  await session.press('Escape');
  await session.waitFor('!document.querySelector("[data-panel-widgets]")', 'the panel closed');
  await settle(session);
  const panelClosed = await scrollNow();

  await session.navigate(`level=gardener&theme=${run.theme}&lang=${run.lang}&create=limit`);
  await scroll(session, SCROLLED_BEFORE_CHIP);
  await call(session, 'click("[data-create-garden]")');
  await session.waitFor('document.querySelector("[data-create-name] input")', 'the creation dialog');
  await call(session, 'fill("[data-create-name] input", "Quatrième jardin")');
  await session.waitFor('!document.querySelector("[data-create-submit]").disabled', 'the submit button live');
  await call(session, 'click("[data-create-submit]")');
  await session.waitFor('document.querySelector("[data-create-refusal]")', 'the refusal said');
  await call(session, 'click("[data-create-refusal] button")');
  await session.waitFor(OFFERS_DRAWN, 'the three offers, from « Voir les formules »');
  await settle(session);
  const createOpen = await scrollNow();
  await call(session, 'click("[data-formula-choice-close]")');
  await session.waitFor(SCREEN_GONE, 'the screen gone, opened by « Voir les formules »');
  await settle(session);
  const createClosed = await scrollNow();

  return {
    chip: { clear, before, open, closed },
    mandatory: { open: mandatoryOpen, closed: mandatoryClosed },
    panel: { open: panelOpen, closed: panelScreenGone, panelClosed },
    create: { open: createOpen, closed: createClosed },
  };
}

/** The creation refused by the formula's limit, then by a session that expired, in one Chrome. */
async function runRefusalView(view: PageView): Promise<{ limit: DialogMeasure; unauthorized: DialogMeasure }> {
  const session = await openPage(CHROME!, outDir, { label: `refusal-${view.id}`, width: view.width, height: view.height, mobile: view.mobile });
  try {
    const create = async (outcome: 'limit' | 'unauthorized') => {
      await session.navigate(`level=gardener&theme=light&lang=fr&create=${outcome}`);
      await session.evaluate('window.__page.click("[data-create-garden]")');
      await session.waitFor('document.querySelector("[data-create-name] input")', 'the creation dialog');
      await session.evaluate('window.__page.fill("[data-create-name] input", "Quatrième jardin")');
      await session.waitFor('!document.querySelector("[data-create-submit]").disabled', 'the submit button live');
      await session.evaluate('window.__page.click("[data-create-submit]")');
      await session.waitFor('document.querySelector("[data-create-refusal]")', 'the refusal said');
      await session.waitFor(AT_REST('[data-create-refusal]'), 'the creation dialog at rest');
      await settle(session);
      return session.evaluate<DialogMeasure>('window.__page.measureDialog("[data-create-refusal]")');
    };
    return { limit: await create('limit'), unauthorized: await create('unauthorized') };
  } finally {
    await session.close();
  }
}

const ADD_ROW_TOP = "button[aria-label='Ajouter une ligne en haut']";

/** The shape mode, entered by the toolbar's pencil — in the toolbar at every width. */
async function shapeMode(session: PageSession) {
  await session.waitFor('document.querySelector("[data-shape-pencil]")', 'the shape pencil');
  await session.evaluate('window.__page.click("[data-shape-pencil]")');
}

/** A plan modified — a row added at the top — then saved, the save refused for the plan's size or by a session that expired: the toast, awaited. */
async function saveModifiedPlan(session: PageSession, outcome: 'refused' | 'unauthorized') {
  await session.navigate(`page=planner&save=${outcome}&theme=light&lang=fr`);
  await shapeMode(session);
  await session.waitFor(`document.querySelector("${ADD_ROW_TOP}")`, 'the shape mode');
  await session.evaluate(`window.__page.click("${ADD_ROW_TOP}")`);
  await session.waitFor('!document.querySelector("[data-planner-save]").disabled', 'the save button live');
  await session.evaluate('window.__page.click("[data-planner-save]")');
  await session.waitFor('document.querySelector("[data-planner-toast]")', 'the toast');
  await settle(session);
}

// ── The planner's toast over its unsaved-changes bar (SMA-477) ──────────────

/**
 * SMA-477 — the planner's toast and its unsaved-changes bar, both fixed at
 * the bottom of the window, read on the real page once a refused save has
 * left them there together: the plan is still modified, the error stays. The
 * toast is the Snackbar's ROOT — the box the page lifts; MUI's Grow scales the
 * alert inside it while it appears, never the root.
 */
interface ToastOverBarMeasure {
  toast: LocationBox;
  bar: LocationBox;
  /** The height the page measures of its bar (`offsetHeight`) — what it lifts the toast by, plus 32 px. */
  barOffsetHeight: number;
  /** The `bottom` the engine computed for the toast's root. */
  bottom: string;
}

/** The toast and the bar, by view: 1 024 and 1 280 px from the planner's own session, a phone's true 360 px from the « Réglages » one. */
const toastOverBarCases = new Map<string, ToastOverBarMeasure>();
/** The phone's view: the first of `PLANNER_LOCATION_VIEWS`. */
const TOAST_PHONE_VIEW = '360x780';

/** The toast has finished appearing: Grow has handed its alert back, `transform: none`. */
const TOAST_ENTERED = 'getComputedStyle(document.querySelector("[data-planner-toast]")).transform === "none"';

/** The toast's root and the bar, read in the engine. */
const MEASURE_TOAST_OVER_BAR = `(() => {
  const alert = document.querySelector('[data-planner-toast]');
  const root = alert && alert.closest('.MuiSnackbar-root');
  const bar = document.querySelector('[data-testid="dirty-bar"]');
  if (!root || !bar) throw new Error('No toast or no unsaved-changes bar on the planner.');
  const tenth = (value) => Math.round(value * 10) / 10;
  const box = (element) => {
    const rect = element.getBoundingClientRect();
    return { x: tenth(rect.x), y: tenth(rect.y), w: tenth(rect.width), h: tenth(rect.height) };
  };
  return { toast: box(root), bar: box(bar), barOffsetHeight: bar.offsetHeight, bottom: getComputedStyle(root).bottom };
})()`;

/**
 * Once a refused save has left the bar up and the toast open — played first
 * when the session has not (`play`) —: the toast entered, then both read. A
 * failure is recorded on its own; what the session measured before is kept.
 */
async function readToastOverBar(session: PageSession, viewId: string, play = false) {
  try {
    if (play) await saveModifiedPlan(session, 'refused');
    await session.waitFor(TOAST_ENTERED, 'the toast entered');
    toastOverBarCases.set(viewId, await session.evaluate<ToastOverBarMeasure>(MEASURE_TOAST_OVER_BAR));
  } catch (error) {
    failures.set(`planner-toast-${viewId}`, error);
  }
}

/** The planner at the Novice's limit, then its save refused for the plan's size, then by a session that expired. */
async function runPlannerView(view: PageView): Promise<{ limit: PlannerLimitMeasure; refused: DialogMeasure; unauthorized: DialogMeasure }> {
  const session = await openPage(CHROME!, outDir, { label: `planner-${view.id}`, width: view.width, height: view.height, mobile: view.mobile });
  try {
    await session.navigate('page=planner&theme=light&lang=fr');
    await shapeMode(session);
    await session.waitFor('document.querySelector("[data-planner-limit]")', 'the limit note');
    await settle(session);
    const limit = await session.evaluate<PlannerLimitMeasure>('window.__page.measurePlannerLimit()');
    const save = async (outcome: 'refused' | 'unauthorized') => {
      await saveModifiedPlan(session, outcome);
      // The toast grows in: measured once it has (SMA-452), as `readToastOverBar` reads it.
      await session.waitFor(AT_REST('[data-planner-toast]'), 'the toast at rest');
      return session.evaluate<DialogMeasure>('window.__page.measureDialog("[data-planner-toast]")');
    };
    const refused = await save('refused');
    // SMA-477 — the refused save has left the plan modified: the bar is up, the toast open over it.
    await readToastOverBar(session, view.id);
    return { limit, refused, unauthorized: await save('unauthorized') };
  } finally {
    await session.close();
  }
}

// ── The planner's toolbar: the undo/redo/zoom cluster and the shape pencil ──

/** A control of the toolbar: its accessible name — its text when it has none — and its box. */
interface ToolbarControl extends LocationBox {
  name: string;
  pressed?: string;
  ariaDisabled?: string;
}
/** A row of controls, in the order of the document. */
type ToolbarGroup = LocationBox & { controls: ToolbarControl[] };
/** The toolbar card as the engine draws it, and the undo/redo/zoom cluster where it is mounted: in the card from 600 px, in the grid card's pill under it. */
interface ToolbarMeasure {
  viewport: number;
  pageWidth: number;
  fontLoaded: boolean;
  card: LocationBox;
  actions: ToolbarGroup;
  exposure: ToolbarGroup;
  /** The gap the engine computed between the groups of the exposure row. */
  exposureGap: string;
  cluster: ToolbarGroup | null;
  pill: ToolbarGroup | null;
  gridCard: LocationBox;
  compass: LocationBox;
  /** The shape pencil, with the fill and the colour the engine computed. */
  pencil: ToolbarControl & { background: string; color: string };
  /** The pencil's slot, the rest of the pencil's line: null when the pencil has none. */
  pencilSlot: LocationBox | null;
  /** The pencil's text, its `display` and its colour as the engine computed them: null when the pencil holds none. */
  pencilText: (LocationBox & { text: string; display: string; color: string }) | null;
  /** The colour of the toolbar's icons: the one the engine computed for « Zoomer », in the toolbar or in the pill. */
  iconColour: string;
  /** The row of « Tout sélectionner » and « Tout désélectionner », and whether it is the card's last child: null when the card holds no such row. */
  shape: (ToolbarGroup & { last: boolean }) | null;
  /** The shape mode is on: the button that adds a row at the top is drawn. */
  shapeMode: boolean;
}

/**
 * The pre-flight's five widths — 390, 768, 1 024, 1 280, 1 440 — and the two
 * sides of ROOMY_DESKTOP_MIN_WIDTH, where the gaps of the cluster change.
 */
const TOOLBAR_VIEWS: PageView[] = [
  { id: '390x844', width: 390, height: 844, mobile: true },
  { id: '768x1024', width: 768, height: 1024, mobile: true },
  { id: '1024x768', width: 1024, height: 768, mobile: true },
  { id: '1280x800', width: 1280, height: 800, mobile: false },
  { id: `${ROOMY_DESKTOP_MIN_WIDTH - 1}x800`, width: ROOMY_DESKTOP_MIN_WIDTH - 1, height: 800, mobile: false },
  { id: `${ROOMY_DESKTOP_MIN_WIDTH}x800`, width: ROOMY_DESKTOP_MIN_WIDTH, height: 800, mobile: false },
  { id: '1440x900', width: 1440, height: 900, mobile: false },
];
/** The view the redo's focus is played at. */
const TOOLBAR_FOCUS_VIEW = '1440x900';
const TOOLBAR_THEMES = ['light', 'dark'] as const;
const TOOLBAR_MODES = ['rest', 'shape'] as const;
type ToolbarMode = (typeof TOOLBAR_MODES)[number];
/** The toolbar, by view then by reading: `light-rest`, `light-shape`, `dark-rest`, `dark-shape`. */
const toolbarCases = new Map<string, Map<string, ToolbarMeasure>>();
/** What holds the focus once a redo has emptied the future, and the arrow's `aria-disabled`. */
let redoFocus: { active: string | null; ariaDisabled: string | null } | undefined;
/** What holds the focus once an undo has emptied the history, the arrow's `aria-disabled`, and what holds it after the real Tab key. */
let undoFocus: { active: string | null; ariaDisabled: string | null; afterTab: string | null } | undefined;
/** The focused element: its name, its `aria-disabled`, and the outline the engine computed for it. */
interface FocusRing {
  active: string | null;
  ariaDisabled: string | null;
  outline: { style: string; width: string; color: string; offset: string } | null;
}
/**
 * The real Tab key from « Placer » onto the inert undo arrow, then onto the
 * inert redo arrow, nothing edited yet; then, a row removed, the real Tab key
 * onto the live undo arrow and the real Enter key, an undo that empties the
 * history: the focused element after the first Tab, after the second, and
 * after the Enter.
 */
let focusRings: { inertUndo: FocusRing; inertRedo: FocusRing; afterKeyboardUndo: FocusRing } | undefined;
/**
 * Two clicks of a real pointer, both at the point where the pencil's centre
 * was read before the first: the pencil's `aria-pressed` after each, and what
 * the engine finds at that point between the two.
 */
interface PencilClicks {
  point: { x: number; y: number };
  first: string | null;
  between: string;
  second: string | null;
}
/** The two clicks, by view: played by day. */
const pencilClicks = new Map<string, PencilClicks>();

const UNDO = `button[aria-label='${fr.planner.toolbar.undo}']`;
const REDO = `button[aria-label='${fr.planner.toolbar.redo}']`;
const REMOVE_ROW_TOP = `button[aria-label='${fr.planner.shape.removeRowTop}']`;
/** The mode button before the cluster in the tab order: « Infrastructures » and « Sols » are disabled while no type is armed. */
const PLACE = `button[aria-label='${fr.planner.modes.place}']`;
const ZOOM_IN = `button[aria-label='${fr.planner.toolbar.zoomIn}']`;
/** The exposure switch, the control before the pencil in the tab order while the layer is hidden: the presets are disabled. */
const EXPOSURE_SWITCH = `[role='switch'][aria-label='${fr.planner.exposure.toggle}']`;
/** The pencil's tooltip: its text, whether the pencil names it as its description, the pencil's own name, and whether the pencil holds the focus. */
interface PencilTooltip {
  text: string | null;
  describedBy: boolean;
  name: string | null;
  focused: boolean;
}
/** The pencil's tooltip, read in the engine. */
const PENCIL_TOOLTIP = `(() => {
  const pencil = document.querySelector('[data-shape-pencil]');
  const tooltip = document.querySelector('[role="tooltip"]');
  return {
    text: tooltip ? tooltip.textContent : null,
    describedBy: !!tooltip && !!tooltip.id && pencil.getAttribute('aria-describedby') === tooltip.id,
    name: pencil.getAttribute('aria-label'),
    focused: document.activeElement === pencil,
  };
})()`;
/** The pencil's tooltip under the real pointer, by view then by theme: `390x844-light`. */
const pencilTooltips = new Map<string, PencilTooltip>();
/** The pencil's tooltip under the keyboard's focus, the real Tab key brought onto the pencil: at TOOLBAR_FOCUS_VIEW, by day. */
let pencilFocusTooltip: PencilTooltip | undefined;
/** The focused element, read in the engine. */
const FOCUS_RING = `(() => {
  const element = document.activeElement;
  if (!element || element === document.body) return { active: null, ariaDisabled: null, outline: null };
  const style = getComputedStyle(element);
  return {
    active: element.getAttribute('aria-label'),
    ariaDisabled: element.getAttribute('aria-disabled'),
    outline: { style: style.outlineStyle, width: style.outlineWidth, color: style.outlineColor, offset: style.outlineOffset },
  };
})()`;

/**
 * The page launcher loads Inter and no icon font: the one glyph the toolbar
 * draws from Material Symbols — the Soils button's — shows as its ligature
 * word, wider than the glyph. Its box is given the width a glyph has, 1em,
 * before the toolbar is read.
 */
const CLAMP_GLYPHS = `(() => {
  const style = document.createElement('style');
  style.textContent = '.material-symbols-outlined{display:inline-block;width:1em;overflow:hidden;white-space:nowrap}';
  document.head.appendChild(style);
  return true;
})()`;

/** The toolbar card, its two rows and their controls, the cluster, the pill and the pencil, read in the engine. */
const MEASURE_TOOLBAR = `(() => {
  const tenth = (value) => Math.round(value * 10) / 10;
  const box = (element) => {
    const rect = element.getBoundingClientRect();
    return { x: tenth(rect.left), y: tenth(rect.top), w: tenth(rect.width), h: tenth(rect.height) };
  };
  const named = (element) => ({
    name: element.getAttribute('aria-label') || (element.textContent || '').replace(/\\s+/g, ' ').trim(),
    ...box(element),
    ...(element.getAttribute('aria-pressed') ? { pressed: element.getAttribute('aria-pressed') } : {}),
    ...(element.getAttribute('aria-disabled') ? { ariaDisabled: element.getAttribute('aria-disabled') } : {}),
  });
  const card = document.querySelector('[data-planner-toolbar]');
  const grid = document.querySelector('[role="grid"]');
  const pencil = document.querySelector('[data-shape-pencil]');
  if (!card || !grid || !pencil) throw new Error('No toolbar card, no grid or no pencil on the planner.');
  const pencilText = pencil.querySelector('[data-shape-pencil-text]');
  const row = (name) => {
    const element = card.querySelector('[data-toolbar-row="' + name + '"]');
    const controls = [
      ...element.querySelectorAll('button'),
      ...element.querySelectorAll('.MuiSwitch-root'),
      ...element.querySelectorAll('.MuiTypography-caption'),
      ...element.querySelectorAll('label .MuiTypography-root'),
    ];
    return { ...box(element), controls: controls.map(named) };
  };
  const group = (element) => (element ? { ...box(element), controls: [...element.children].map(named) } : null);
  const shapeRow = card.querySelector('[data-toolbar-row="shape"]');
  const pill = document.querySelector('[data-testid="grid-zoom-row"]');
  let gridCard = grid;
  while (gridCard && getComputedStyle(gridCard).borderRadius !== '12px') gridCard = gridCard.parentElement;
  const compass = [...gridCard.children].find((child) => getComputedStyle(child).position === 'absolute' && getComputedStyle(child).pointerEvents === 'none');
  return {
    viewport: innerWidth,
    pageWidth: document.documentElement.scrollWidth,
    fontLoaded: document.fonts.check('16px Inter'),
    card: box(card),
    actions: row('actions'),
    exposure: row('exposure'),
    exposureGap: getComputedStyle(card.querySelector('[data-toolbar-row="exposure"]')).columnGap,
    cluster: group(card.querySelector('[data-toolbar-cluster]')),
    pill: group(pill),
    gridCard: box(gridCard),
    compass: box(compass),
    pencil: { ...named(pencil), background: getComputedStyle(pencil).backgroundColor, color: getComputedStyle(pencil).color },
    pencilSlot: pencil.closest('[data-shape-pencil-slot]') ? box(pencil.closest('[data-shape-pencil-slot]')) : null,
    pencilText: pencilText ? { ...box(pencilText), text: pencilText.textContent, display: getComputedStyle(pencilText).display, color: getComputedStyle(pencilText).color } : null,
    iconColour: getComputedStyle(document.querySelector("${ZOOM_IN}")).color,
    shape: shapeRow ? { ...row('shape'), last: card.lastElementChild === shapeRow } : null,
    shapeMode: !!document.querySelector("${ADD_ROW_TOP}"),
  };
})()`;

/** The centre of the pencil, in the window. */
const PENCIL_CENTRE = `(() => {
  const rect = document.querySelector('[data-shape-pencil]').getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
})()`;
/** The pencil's `aria-pressed`. */
const PENCIL_PRESSED = `document.querySelector('[data-shape-pencil]').getAttribute('aria-pressed')`;
/** What the engine finds at a point of the window: the control it lies in, else the element itself — by its name, else its text — or « nothing ». */
const controlAt = (point: { x: number; y: number }) => `(() => {
  const element = document.elementFromPoint(${point.x}, ${point.y});
  if (!element) return 'nothing';
  const control = element.closest('button, [role="switch"], label') || element;
  const name = control.getAttribute('aria-label') || (control.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 40);
  return name + ' <' + control.tagName.toLowerCase() + (control.hasAttribute('data-shape-pencil') ? ' data-shape-pencil' : '') + '>';
})()`;

/** Two boxes share a line when their vertical extents share more than half of the smaller height. */
const onOneLine = (a: LocationBox, b: LocationBox) => Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > Math.min(a.h, b.h) / 2;
/** The controls grouped by line, each line from left to right, the lines from top to bottom. */
function toolbarLines(controls: ToolbarControl[]): ToolbarControl[][] {
  const lines: ToolbarControl[][] = [];
  for (const control of [...controls].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const line = lines.find((candidate) => onOneLine(candidate[0]!, control));
    if (line) line.push(control);
    else lines.push([control]);
  }
  return lines.map((line) => line.sort((a, b) => a.x - b.x));
}
/** The space between each control and the next, left to right. */
const gapsBetween = (controls: ToolbarControl[]) => controls.slice(1).map((control, index) => Math.round((control.x - (controls[index]!.x + controls[index]!.w)) * 10) / 10);
/** The pairs of controls whose boxes share more than half a pixel each way. */
function toolbarOverlaps(controls: ToolbarControl[]): string[] {
  const pairs: string[] = [];
  controls.forEach((a, i) => {
    for (const b of controls.slice(i + 1)) {
      if (Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5) pairs.push(`${a.name} / ${b.name}`);
    }
  });
  return pairs;
}
/** The controls that reach more than half a pixel outside the box. */
const outsideOf = (frame: LocationBox, controls: ToolbarControl[]) =>
  controls.filter((c) => c.x < frame.x - 0.5 || c.y < frame.y - 0.5 || c.x + c.w > frame.x + frame.w + 0.5 || c.y + c.h > frame.y + frame.h + 0.5).map((c) => c.name);

/**
 * The toolbar of one viewport, in one Chrome: by day then by night, at rest
 * then in shape mode — the pencil clicked, and read once no transition of
 * its own is running —, then the pencil's tooltip under the real pointer,
 * moved to the pencil's centre, then onto the card's padding until the
 * tooltip has gone. Then, by day, two clicks of a real pointer at the
 * pencil's centre, read once before the first. At TOOLBAR_FOCUS_VIEW, then,
 * the pencil's tooltip under the keyboard's focus — the pointer on the
 * card's padding, the real Tab key from the exposure switch —; then
 * the focus of a redo: a row removed in shape mode, undone, and the redo
 * clicked with the focus on it — the one entry of the future, so the arrow
 * turns inert under the focus; and the focus of an undo: a row removed, and
 * the undo clicked with the focus on it — the one entry of the history —,
 * then the real Tab key; and the focus ring: the real Tab key from « Placer »
 * onto the two inert arrows, then a row removed and the undo made at the
 * keyboard — the real Tab key onto the live arrow, the real Enter key.
 */
async function runToolbarView(view: PageView): Promise<Map<string, ToolbarMeasure>> {
  const session = await openPage(CHROME!, outDir, { label: `toolbar-${view.id}`, width: view.width, height: view.height, mobile: view.mobile });
  try {
    const byTheme = new Map<string, ToolbarMeasure>();
    for (const theme of TOOLBAR_THEMES) {
      await session.navigate(`page=planner&theme=${theme}&lang=fr`);
      await session.evaluate(CLAMP_GLYPHS);
      await settle(session);
      byTheme.set(`${theme}-rest`, await session.evaluate<ToolbarMeasure>(MEASURE_TOOLBAR));
      await shapeMode(session);
      await session.waitFor(`document.querySelector("${ADD_ROW_TOP}")`, 'the shape mode');
      await session.waitFor('document.querySelector("[data-shape-pencil]").getAnimations({ subtree: true }).length === 0', 'the pencil at rest');
      await settle(session);
      const shape = await session.evaluate<ToolbarMeasure>(MEASURE_TOOLBAR);
      byTheme.set(`${theme}-shape`, shape);
      try {
        const centre = await session.evaluate<{ x: number; y: number }>(PENCIL_CENTRE);
        await session.pointer(centre.x, centre.y);
        await session.waitFor(`${TOOLTIP_TEXT} !== null`, 'the pencil’s tooltip under the pointer');
        pencilTooltips.set(`${view.id}-${theme}`, await session.evaluate<PencilTooltip>(PENCIL_TOOLTIP));
        await session.pointer(shape.card.x + 4, shape.card.y + 4);
        await session.waitFor(TOOLTIP_GONE, 'the pencil’s tooltip gone, the pointer on the card’s padding');
      } catch (error) {
        failures.set(`toolbar-tooltip-${view.id}-${theme}`, error);
      }
    }
    try {
      await session.navigate('page=planner&theme=light&lang=fr');
      await session.evaluate(CLAMP_GLYPHS);
      await settle(session);
      // Read once: both clicks go to this point.
      const point = await session.evaluate<{ x: number; y: number }>(PENCIL_CENTRE);
      await session.click(point.x, point.y);
      await settle(session);
      const first = await session.evaluate<string | null>(PENCIL_PRESSED);
      const between = await session.evaluate<string>(controlAt(point));
      await session.click(point.x, point.y);
      await settle(session);
      pencilClicks.set(view.id, { point, first, between, second: await session.evaluate<string | null>(PENCIL_PRESSED) });
    } catch (error) {
      failures.set(`toolbar-pointer-${view.id}`, error);
    }
    if (view.id === TOOLBAR_FOCUS_VIEW) {
      try {
        await session.navigate('page=planner&theme=light&lang=fr');
        await settle(session);
        const { card } = await session.evaluate<ToolbarMeasure>(MEASURE_TOOLBAR);
        await session.pointer(card.x + 4, card.y + 4);
        await session.evaluate(`document.querySelector("${EXPOSURE_SWITCH}").focus()`);
        await session.waitFor(TOOLTIP_GONE, 'no tooltip, the pointer on the card’s padding');
        await session.press('Tab');
        await session.waitFor(`${TOOLTIP_TEXT} !== null`, 'the pencil’s tooltip under the keyboard’s focus');
        pencilFocusTooltip = await session.evaluate<PencilTooltip>(PENCIL_TOOLTIP);
      } catch (error) {
        failures.set(`toolbar-pencil-focus-${view.id}`, error);
      }
      try {
        await session.navigate('page=planner&theme=light&lang=fr');
        await shapeMode(session);
        await session.waitFor(`document.querySelector("${REMOVE_ROW_TOP}")`, 'the shape mode');
        await session.evaluate(`window.__page.click("${REMOVE_ROW_TOP}")`);
        await session.waitFor(`!document.querySelector("${UNDO}").hasAttribute("aria-disabled")`, 'the undo arrow live');
        await session.evaluate(`window.__page.click("${UNDO}")`);
        await session.waitFor(`!document.querySelector("${REDO}").hasAttribute("aria-disabled")`, 'the redo arrow live');
        await session.evaluate(`(() => { const redo = document.querySelector("${REDO}"); redo.focus(); redo.click(); return true; })()`);
        await session.waitFor(`document.querySelector("${UNDO}") && !document.querySelector("${UNDO}").hasAttribute("aria-disabled")`, 'the redo played');
        await settle(session);
        redoFocus = await session.evaluate<{ active: string | null; ariaDisabled: string | null }>(
          `(() => ({ active: document.activeElement ? document.activeElement.getAttribute('aria-label') : null, ariaDisabled: document.querySelector("${REDO}").getAttribute('aria-disabled') }))()`
        );
      } catch (error) {
        failures.set(`toolbar-focus-${view.id}`, error);
      }
      try {
        await session.navigate('page=planner&theme=light&lang=fr');
        await shapeMode(session);
        await session.waitFor(`document.querySelector("${REMOVE_ROW_TOP}")`, 'the shape mode');
        await session.evaluate(`window.__page.click("${REMOVE_ROW_TOP}")`);
        await session.waitFor(`!document.querySelector("${UNDO}").hasAttribute("aria-disabled")`, 'the undo arrow live');
        await session.evaluate(`(() => { const undo = document.querySelector("${UNDO}"); undo.focus(); undo.click(); return true; })()`);
        await session.waitFor(`!document.querySelector("${REDO}").hasAttribute("aria-disabled")`, 'the undo played');
        await settle(session);
        const afterUndo = await session.evaluate<{ active: string | null; ariaDisabled: string | null }>(
          `(() => ({ active: document.activeElement ? document.activeElement.getAttribute('aria-label') : null, ariaDisabled: document.querySelector("${UNDO}").getAttribute('aria-disabled') }))()`
        );
        await session.press('Tab');
        await settle(session);
        undoFocus = { ...afterUndo, afterTab: await session.evaluate<string | null>(`document.activeElement ? document.activeElement.getAttribute('aria-label') : null`) };
      } catch (error) {
        failures.set(`toolbar-undo-focus-${view.id}`, error);
      }
      try {
        await session.navigate('page=planner&theme=light&lang=fr');
        await settle(session);
        await session.evaluate(`document.querySelector("${PLACE}").focus()`);
        await session.press('Tab');
        await settle(session);
        const inertUndo = await session.evaluate<FocusRing>(FOCUS_RING);
        await session.press('Tab');
        await settle(session);
        const inertRedo = await session.evaluate<FocusRing>(FOCUS_RING);
        await shapeMode(session);
        await session.waitFor(`document.querySelector("${REMOVE_ROW_TOP}")`, 'the shape mode');
        await session.evaluate(`window.__page.click("${REMOVE_ROW_TOP}")`);
        await session.waitFor(`!document.querySelector("${UNDO}").hasAttribute("aria-disabled")`, 'the undo arrow live');
        await session.evaluate(`document.querySelector("${PLACE}").focus()`);
        await session.press('Tab');
        await session.press('Enter');
        await session.waitFor(`document.querySelector("${UNDO}").getAttribute("aria-disabled") === "true"`, 'the undo played at the keyboard');
        await settle(session);
        focusRings = { inertUndo, inertRedo, afterKeyboardUndo: await session.evaluate<FocusRing>(FOCUS_RING) };
      } catch (error) {
        failures.set(`toolbar-focus-ring-${view.id}`, error);
      }
    }
    return byTheme;
  } finally {
    await session.close();
  }
}

// ── The city of a garden in « Réglages » (SMA-454) ──────────────────────────

/** The five widths of the brief — 360, 390, 600, 1 024, 1 280 — for « Réglages » and the location dialog over it. */
const PLANNER_LOCATION_VIEWS: PageView[] = [
  { id: '360x780', width: 360, height: 780, mobile: true },
  { id: '390x844', width: 390, height: 844, mobile: true },
  { id: '600x1024', width: 600, height: 1024, mobile: true },
  { id: '1024x768', width: 1024, height: 768, mobile: true },
  { id: '1280x800', width: 1280, height: 800, mobile: false },
];

interface PlannerLocationCase {
  id: string;
  theme: 'light' | 'dark';
  lang: 'fr' | 'en';
}

/** By day and by night, in French and in English: four cases at each width, twenty. */
const PLANNER_LOCATION_CASES: PlannerLocationCase[] = (['light', 'dark'] as const).flatMap((theme) =>
  (['fr', 'en'] as const).map((lang) => ({ id: `${theme}/${lang}`, theme, lang }))
);

/** A box in the window, to a tenth of a pixel. */
interface LocationBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One text of the LOCATION section: its words, its computed size and colour, its box, what it cannot show sideways. */
interface LocationText {
  text: string;
  px: number;
  color: string;
  box: LocationBox;
  overflowX: number;
}

/** The LOCATION section of « Réglages », read in the engine: its label, its line and its door, and the dialog's paper painted behind them. */
interface LocationSectionMeasure {
  viewport: number;
  label: string;
  line: LocationText;
  door: LocationText;
  section: LocationBox;
  paper: { box: LocationBox; background: string; backgroundImage: string; overflowX: number };
}

/** The location dialog over « Réglages »: how many dialogs, the location's on top, « Réglages » hidden from assistive technology under it, the focus inside it, its title. */
interface LocationStackMeasure {
  dialogs: number;
  locationOnTop: boolean;
  settingsHidden: boolean;
  focusInside: boolean;
  title: string;
}

/**
 * One case: the dialog that carries the section — « Réglages », or the first
 * setup — as one card, and its section; whether a plan is
 * drawn behind it; the location dialog over it; after Escape, whether the
 * focus is back on the door.
 */
interface PlannerLocationRun {
  settings: DialogMeasure;
  section: LocationSectionMeasure;
  grid: boolean;
  dialog: DialogMeasure;
  stack: LocationStackMeasure;
  focusBack: boolean;
}

/** « Réglages » and the location dialog, by width then by case; the probes, at 1 280 px. */
const plannerLocationCases = new Map<string, Map<string, PlannerLocationRun>>();
/** The first setup of a garden without a plan and the location dialog over it, by width then by case. */
const plannerSetupCases = new Map<string, Map<string, PlannerLocationRun>>();
const plannerLocationProbes = new Map<string, LocationSectionMeasure>();
let plannerLocationStackProbe: { stack: LocationStackMeasure; focusBack: boolean } | null = null;

/** The door of the LOCATION section. */
const LOCATION_DOOR = '[data-config-location] button';

/** The LOCATION section of the open « Réglages », read in the engine. */
const MEASURE_LOCATION_SECTION = `(() => {
  const section = document.querySelector('[data-config-location]');
  const line = section && section.querySelector('[data-location-line]');
  const door = section && section.querySelector('button');
  const paper = section && section.closest('.MuiDialog-paper');
  if (!section || !line || !door || !paper) throw new Error('No LOCATION section in « Réglages ».');
  const tenth = (value) => Math.round(value * 10) / 10;
  const box = (element) => {
    const rect = element.getBoundingClientRect();
    return { x: tenth(rect.x), y: tenth(rect.y), w: tenth(rect.width), h: tenth(rect.height) };
  };
  const text = (element) => {
    const style = getComputedStyle(element);
    return { text: element.textContent, px: parseFloat(style.fontSize), color: style.color, box: box(element), overflowX: element.scrollWidth - element.clientWidth };
  };
  const paperStyle = getComputedStyle(paper);
  const label = section.querySelector('h3');
  return {
    viewport: innerWidth,
    label: label ? label.textContent : '',
    line: text(line),
    door: text(door),
    section: box(section),
    paper: { box: box(paper), background: paperStyle.backgroundColor, backgroundImage: paperStyle.backgroundImage, overflowX: paper.scrollWidth - paper.clientWidth },
  };
})()`;

/** The dialogs on the page once the door has opened the location dialog. */
const MEASURE_LOCATION_STACK = `(() => {
  const roots = [...document.querySelectorAll('.MuiDialog-root')];
  const current = document.querySelector('[data-location-current]');
  const location = current && current.closest('.MuiDialog-root');
  const anchor = document.querySelector('[data-config-location]');
  const settings = anchor && anchor.closest('.MuiDialog-root');
  const title = location && location.querySelector('h2');
  return {
    dialogs: roots.length,
    locationOnTop: !!location && roots[roots.length - 1] === location,
    settingsHidden: !!settings && settings.getAttribute('aria-hidden') === 'true',
    focusInside: !!location && location.contains(document.activeElement),
    title: title ? title.textContent : '',
  };
})()`;

/** The sentence of the section once the place the garden reads has landed: Écully, by the profile (`weatherAll()`). */
const placeLineOf = (locationCase: PlannerLocationCase) =>
  locationCase.lang === 'fr' ? 'Lieu actuel : Écully' : 'Current place: Écully';

/** The planner's page, « Réglages » opened from its button, and the place the garden reads landed in its section. */
async function openPlannerSettings(session: PageSession, locationCase: PlannerLocationCase) {
  await session.navigate(`page=planner&theme=${locationCase.theme}&lang=${locationCase.lang}`);
  await call(session, 'click("[data-planner-settings]")');
  await session.waitFor(`document.querySelector("[data-location-line]")?.textContent === ${JSON.stringify(placeLineOf(locationCase))}`, 'the place the garden reads, landed');
  await session.waitFor(AT_REST('[data-config-location]'), '« Réglages » at rest');
  await settle(session);
}

/** The planner's page on a garden without a plan: its first setup open by itself, and the place the garden reads landed in its section. */
async function openPlannerSetup(session: PageSession, locationCase: PlannerLocationCase) {
  await session.navigate(`page=planner&setup=first&theme=${locationCase.theme}&lang=${locationCase.lang}`);
  await session.waitFor(`document.querySelector("[data-location-line]")?.textContent === ${JSON.stringify(placeLineOf(locationCase))}`, 'the place the garden reads, landed in the first setup');
  await session.waitFor(AT_REST('[data-config-location]'), 'the first setup at rest');
  await settle(session);
}

/** The dialog that carries the section, as one card; its section; whether a plan is drawn behind it. */
async function measureLocationHost(session: PageSession): Promise<Pick<PlannerLocationRun, 'settings' | 'section' | 'grid'>> {
  return {
    settings: await session.evaluate<DialogMeasure>('window.__page.measureDialog("[data-config-location]")'),
    section: await session.evaluate<LocationSectionMeasure>(MEASURE_LOCATION_SECTION),
    grid: (await session.evaluate<number>(`window.__page.count(${JSON.stringify('[role="grid"]')})`)) > 0,
  };
}

/** The door at the keyboard — focused, then Enter —: the location dialog over the dialog that carries the section, measured as one card; Escape, and where the focus went. */
async function measureLocationDoor(session: PageSession): Promise<Pick<PlannerLocationRun, 'dialog' | 'stack' | 'focusBack'>> {
  await call(session, `focus(${JSON.stringify(LOCATION_DOOR)})`);
  await session.press('Enter');
  await session.waitFor('document.querySelector("[data-location-current]")', 'the location dialog open');
  await session.waitFor(AT_REST('[data-location-current]'), 'the location dialog at rest');
  await settle(session);
  const dialog = await session.evaluate<DialogMeasure>('window.__page.measureDialog("[data-location-current]")');
  const stack = await session.evaluate<LocationStackMeasure>(MEASURE_LOCATION_STACK);
  await session.press('Escape');
  await session.waitFor('!document.querySelector("[data-location-current]")', 'the location dialog closed');
  await settle(session);
  const focusBack = await session.evaluate<boolean>(`document.activeElement === document.querySelector(${JSON.stringify(LOCATION_DOOR)})`);
  return { dialog, stack, focusBack };
}

/**
 * Every case of one width, in one Chrome: « Réglages » once the place the
 * garden reads has landed — its paper as one card, its LOCATION section —;
 * the door focused and Enter, the location dialog over « Réglages » measured
 * as one card; Escape, and where the focus went. Then the same for the first
 * setup of a garden without a plan — its failure recorded
 * on its own, « Réglages » measured above kept. At 1 280 px, the probes: the
 * section broken on purpose, then read by the same means.
 */
async function runPlannerLocationView(
  view: PageView
): Promise<{ settings: Map<string, PlannerLocationRun>; setup: Map<string, PlannerLocationRun> }> {
  const session = await openPage(CHROME!, outDir, { label: `planner-location-${view.id}`, width: view.width, height: view.height, mobile: view.mobile });
  try {
    const byCase = new Map<string, PlannerLocationRun>();
    for (const locationCase of PLANNER_LOCATION_CASES) {
      await openPlannerSettings(session, locationCase);
      const host = await measureLocationHost(session);
      byCase.set(locationCase.id, { ...host, ...(await measureLocationDoor(session)) });
    }
    const setupByCase = new Map<string, PlannerLocationRun>();
    try {
      for (const locationCase of PLANNER_LOCATION_CASES) {
        await openPlannerSetup(session, locationCase);
        const host = await measureLocationHost(session);
        setupByCase.set(locationCase.id, { ...host, ...(await measureLocationDoor(session)) });
      }
    } catch (error) {
      failures.set(`planner-setup-${view.id}`, error);
    }
    // SMA-477 — at a phone's true width, where the bar stands two lines tall:
    // the refused save played in this Chrome, the toast and the bar read.
    if (view.id === TOAST_PHONE_VIEW) await readToastOverBar(session, view.id, true);
    if (view.width === 1280) {
      // The probes (SMA-446): a check never shown a defect proves nothing.
      const probes = [
        // The line painted in the paper's own colour.
        [
          'location-unreadable',
          "document.querySelector('[data-location-line]').style.color = getComputedStyle(document.querySelector('[data-config-location]').closest('.MuiDialog-paper')).backgroundColor",
        ],
        // The door squeezed under its words, which cannot wrap.
        [
          'location-squeezed',
          "Object.assign(document.querySelector('[data-config-location] button').style, { width: '64px', minWidth: '0', whiteSpace: 'nowrap', overflow: 'hidden' })",
        ],
      ] as const;
      for (const [probe, breaker] of probes) {
        await openPlannerSettings(session, PLANNER_LOCATION_CASES[0]!);
        await session.evaluate(`(() => { ${breaker}; return true; })()`);
        await settle(session);
        plannerLocationProbes.set(probe, await session.evaluate<LocationSectionMeasure>(MEASURE_LOCATION_SECTION));
      }
      // The stack broken on purpose: « Réglages » left visible to assistive
      // technology under the dialog; then, the dialog closed, the focus put
      // on « Réglages »' own close button instead of the door.
      await openPlannerSettings(session, PLANNER_LOCATION_CASES[0]!);
      await call(session, `focus(${JSON.stringify(LOCATION_DOOR)})`);
      await session.press('Enter');
      await session.waitFor('document.querySelector("[data-location-current]")', 'the location dialog open (probe)');
      await settle(session);
      await session.evaluate("(() => { document.querySelector('[data-config-location]').closest('.MuiDialog-root').removeAttribute('aria-hidden'); return true; })()");
      const stack = await session.evaluate<LocationStackMeasure>(MEASURE_LOCATION_STACK);
      await session.press('Escape');
      await session.waitFor('!document.querySelector("[data-location-current]")', 'the location dialog closed (probe)');
      await settle(session);
      await call(session, `focus(${JSON.stringify('.MuiDialog-paper button[aria-label="Fermer"]')})`);
      plannerLocationStackProbe = {
        stack,
        focusBack: await session.evaluate<boolean>(`document.activeElement === document.querySelector(${JSON.stringify(LOCATION_DOOR)})`),
      };
    }
    return { settings: byCase, setup: setupByCase };
  } finally {
    await session.close();
  }
}

/**
 * The plantings whose drawn box is not the box they owe — their area inset
 * by `inset(cell)` on each side, to `tolerance` —, each with its drawn sizes
 * against the expected ones.
 */
function plantingFaults(
  plantings: PlantingMeasure[],
  inset: (cell: { w: number; h: number }) => { x: number; y: number },
  tolerance = 0.5
): string[] {
  const tenth = (value: number) => Math.round(value * 10) / 10;
  const share = (drawn: number, expected: number) => `${Math.round((drawn / expected) * 100)} %`;
  const faults: string[] = [];
  for (const { span, cell, area, drawn } of plantings) {
    const by = inset(cell);
    const expected = { x: area.x + by.x, y: area.y + by.y, w: area.w - 2 * by.x, h: area.h - 2 * by.y };
    if ((['x', 'y', 'w', 'h'] as const).every((key) => Math.abs(drawn[key] - expected[key]) <= tolerance)) continue;
    faults.push(
      `${span}: drawn ${drawn.w}×${drawn.h} at (${drawn.x}, ${drawn.y}) for ${tenth(expected.w)}×${tenth(expected.h)} at (${tenth(expected.x)}, ${tenth(expected.y)}) expected — w ${share(drawn.w, expected.w)}, h ${share(drawn.h, expected.h)}`
    );
  }
  return faults;
}

/** What a page or a card must be free of, at every width — named so a failure says which. */
function defects(scene: CardMeasure) {
  return {
    overlaps: scene.overlaps
      .filter((o) => Math.min(o.w, o.h) >= VISIBLE_OVERLAP_PX)
      .map((o) => `${o.a} ∩ ${o.b} = ${o.w}×${o.h} @(${o.x},${o.y})`),
    clipped: scene.clipped
      .filter((c) => !c.scroller)
      .map((c) => `${c.label} by ${c.by}: top ${c.top} right ${c.right} bottom ${c.bottom} left ${c.left}`),
    spills: scene.spills.map((s) => `${s.label}: ${s.textW} px in ${s.container} of ${s.containerW}`),
    beyondCard: scene.body.beyondCard,
  };
}

// ── The checks — the SAME for the scenes and for the probes ────────────────

/** The bar hidden: invisible, inert and silent; the header's buttons live. */
function hiddenFaults(m: PageMeasure): string[] {
  const faults: string[] = [];
  if (!m.bar) return faults;
  if (m.bar.visibility !== 'hidden') faults.push(`the bar is ${m.bar.visibility}`);
  if (m.bar.ariaHidden !== 'true') faults.push('the bar is not aria-hidden');
  if (!m.bar.inert) faults.push('the bar is not inert');
  if (m.headerRow.inert || m.headerRow.ariaHidden !== null) faults.push('the header’s buttons are not live');
  return faults;
}

/**
 * The bar shown where it belongs: visible, live, the header's two buttons
 * inert; right under the navbar and below it in the stacking; over nothing
 * else — what is at its centre is itself —; the window's width; its height.
 */
function placedFaults(m: PageMeasure, height: number): string[] {
  if (!m.bar) return ['no bar on the page'];
  const bar = m.bar;
  const faults: string[] = [];
  const navBottom = m.navbar.y + m.navbar.h;
  if (bar.visibility !== 'visible') faults.push(`the bar is ${bar.visibility}`);
  if (bar.ariaHidden !== null || bar.inert) faults.push('the bar is not live');
  if (!m.headerRow.inert || m.headerRow.ariaHidden !== 'true') faults.push('the header’s buttons are still live');
  if (Math.abs(bar.rect.y - navBottom) > 0.5) faults.push(`the bar’s top at ${bar.rect.y}, the navbar’s bottom at ${navBottom}`);
  if (bar.rect.y < navBottom - 0.5) faults.push(`the bar overlaps the navbar by ${Math.round((navBottom - bar.rect.y) * 10) / 10} px`);
  if (!(bar.zIndex < m.navbar.zIndex)) faults.push(`the bar’s z-index ${bar.zIndex}, the navbar’s ${m.navbar.zIndex}`);
  if (!bar.hitInside) faults.push('something covers the bar’s centre');
  if (Math.abs(bar.rect.w - m.navbar.w) > 0.5) faults.push(`the bar is ${bar.rect.w} px wide, the navbar ${m.navbar.w}`);
  if (Math.abs(bar.height - height) > 0.5) faults.push(`the bar is ${bar.height} px high, not ${height}`);
  return faults;
}

/** Every text of the bar whole, on one line, clear of every other — the scenes' own instrument. */
function textFaults(m: PageMeasure): string[] {
  if (!m.bar) return ['no bar on the page'];
  // A hidden bar is not measured: never a silent pass on nothing.
  if (m.bar.visibility !== 'visible') return [`the bar is ${m.bar.visibility}: nothing measured`];
  const { visibleOverlaps, clipped, spills, ellipsized, wrapped } = m.bar;
  return [
    ...(visibleOverlaps > 0 ? [`${visibleOverlaps} overlap(s)`] : []),
    ...clipped.map((what) => `clipped: ${what}`),
    ...spills.map((what) => `spills: ${what}`),
    ...ellipsized.map((what) => `ellipsized: ${what}`),
    ...wrapped.map((what) => `wrapped: ${what}`),
  ];
}

/** ONE region for the save — the header's, never in an inert row — and none in the bar. */
function regionFaults(m: PageMeasure): string[] {
  const faults: string[] = [];
  if (m.regions.count !== 1) faults.push(`${m.regions.count} save regions`);
  if (!m.regions.inHeader) faults.push('the save region is not in the header');
  if (m.regions.inInert) faults.push('the save region is in an inert row');
  if (m.bar && m.bar.statusRoles > 0) faults.push(`${m.bar.statusRoles} live region(s) in the bar`);
  return faults;
}

/** The focus is on the node marked `mark` — the same node, not a look-alike, and never the body. */
function focusFaults(m: PageMeasure, mark: string): string[] {
  if (m.active.where === 'body') return ['the focus fell to the body'];
  return m.active.mark === mark ? [] : [`the focus is on ${m.active.where} « ${m.active.text} » (${m.active.mark ?? 'unmarked'}), not on ${mark}`];
}

/** The region carrying a state is the node marked before any gesture: born empty, the same node since. */
function sameRegionFaults(m: PageMeasure, text: string): string[] {
  const faults: string[] = [];
  if (m.regions.mark !== 'region') faults.push('the region is not the node that was there before any gesture');
  if (m.regions.text !== text) faults.push(`the region says « ${m.regions.text} », not « ${text} »`);
  return faults;
}

// ── The scenarios ───────────────────────────────────────────────────────────

const measure = (session: PageSession) => session.evaluate<PageMeasure>('window.__page.measure()');
const scroll = (session: PageSession, y: number) => session.evaluate(`window.__page.scrollTo(${Math.max(0, Math.round(y))})`);
const settle = (session: PageSession, frames = 4) => session.evaluate(`window.__page.settle(${frames})`);
const call = (session: PageSession, expression: string) => session.evaluate(`window.__page.${expression}`);

/** The whole scenario of one formula at one viewport. */
async function runLevel(session: PageSession, level: Level): Promise<LevelRun> {
  await session.navigate(`level=${level}&theme=light&lang=fr`);
  await call(session, `mark('header-toggle', ${JSON.stringify(selectors.headerToggle)})`);
  await call(session, `mark('bar-toggle', ${JSON.stringify(selectors.barToggle)})`);
  await call(session, `mark('region', ${JSON.stringify(selectors.region)})`);
  const top = await measure(session);
  const plantings = await session.evaluate<PlantingMeasure[]>('window.__page.measurePlantings()');

  // The relay, out of Edit mode.
  const expected = relayOf(top);
  await scroll(session, expected - RELAY_STEP);
  const before = await measure(session);
  await scroll(session, expected + RELAY_STEP);
  const after = await measure(session);
  await scroll(session, expected - RELAY_STEP);
  const back = await measure(session);

  // The header's toggle focused at the top; mid-page, the focus has followed it into the bar.
  await scroll(session, 0);
  await call(session, `focus(${JSON.stringify(selectors.headerToggle)})`);
  await scroll(session, Math.min(top.maxScroll, top.headerRow.docBottom + 300));
  const mid = await measure(session);

  // Enter, at the keyboard, on the bar's toggle: Edit mode, the content still.
  const anchor = mid.firstCard?.key ?? '';
  const cardSelector = JSON.stringify(`[data-widget="${anchor}"]`);
  const anchorBefore = await session.evaluate<number>(`window.__page.top(${cardSelector})`);
  await session.press('Enter');
  await settle(session);
  const enterAfter = await measure(session);
  const anchorNow = await session.evaluate<number>(`window.__page.top(${cardSelector})`);
  const enter = { after: enterAfter, card: anchor, before: anchorBefore, now: anchorNow };

  // The relay in Edit mode — the phone's bar is two lines tall — and the focus back in the header at the top.
  const editExpected = relayOf(enterAfter);
  await scroll(session, editExpected - RELAY_STEP);
  const editBefore = await measure(session);
  await scroll(session, editExpected + RELAY_STEP);
  const editAfter = await measure(session);

  // scroll-padding-top: a drag handle put 70 px from the top — under the two bars — then focused.
  await scroll(session, Math.min(enterAfter.maxScroll, enterAfter.headerRow.docBottom + 300));
  const handles = await session.evaluate<number>(`window.__page.count(${JSON.stringify(selectors.drag)})`);
  const handle = Math.min(3, handles - 1);
  const handleTop = await session.evaluate<number>(`window.__page.docTop(${JSON.stringify(selectors.drag)}, ${handle})`);
  await scroll(session, handleTop - 70);
  const underBars = await measure(session);
  await call(session, `focus(${JSON.stringify(selectors.drag)}, true, ${handle})`);
  await settle(session);
  const padding = {
    top: await session.evaluate<number>(`window.__page.top(${JSON.stringify(selectors.drag)}, ${handle})`),
    line: lineOf(underBars),
  };

  // A gesture: a widget hidden. The header's region says it, the same node, and the bar's copy with it.
  // The save is HELD: « Enregistrement… » cannot end under the measurement that reads it.
  const idle = await measure(session);
  const writes = await session.evaluate<number>('window.__page.saves()');
  await call(session, 'holdSaves()');
  await call(session, `click(${JSON.stringify(selectors.hide)})`);
  await session.waitFor(`document.querySelector('[data-save-status]').textContent === 'Enregistrement…'`, 'the save starting');
  const pending = await measure(session);
  await session.waitFor(`window.__page.saves() > ${writes}`, 'the save leaving');
  await call(session, 'releaseSaves()');
  await session.waitFor(`document.querySelector('[data-save-status]').textContent === 'Enregistré'`, 'the save ending');
  const saved = await measure(session);

  // Enter on the bar's toggle again: out of Edit mode, the content still.
  await scroll(session, Math.min(saved.maxScroll, saved.headerRow.docBottom + 300));
  await call(session, `focus(${JSON.stringify(selectors.barToggle)})`);
  const leaveMeasure = await measure(session);
  const leaveAnchor = leaveMeasure.firstCard?.key ?? '';
  const leaveSelector = JSON.stringify(`[data-widget="${leaveAnchor}"]`);
  const leaveBefore = await session.evaluate<number>(`window.__page.top(${leaveSelector})`);
  await session.press('Enter');
  await settle(session);
  const leaveAfter = await measure(session);
  const leaveNow = await session.evaluate<number>(`window.__page.top(${leaveSelector})`);

  return {
    top,
    plantings,
    relay: { expected, before, after, back },
    mid,
    enter,
    editRelay: { expected: editExpected, before: editBefore, after: editAfter },
    padding,
    save: { idle, pending, saved },
    leave: { after: leaveAfter, card: leaveAnchor, before: leaveBefore, now: leaveNow },
  };
}

/** Mid-page out of Edit mode, then in it — for the night and for English. */
async function restAndEdit(session: PageSession, query: string) {
  await session.navigate(query);
  const top = await measure(session);
  await scroll(session, Math.min(top.maxScroll, top.headerRow.docBottom + 300));
  const rest = await measure(session);
  await call(session, `focus(${JSON.stringify(selectors.barToggle)})`);
  await session.press('Enter');
  await settle(session);
  return { rest, edit: await measure(session) };
}

/** One probe: the page broken as `probe` breaks it, then measured by the same means. */
async function runProbe(session: PageSession, probe: string): Promise<PageMeasure> {
  await session.navigate('level=expert&theme=light&lang=fr');
  await call(session, `mark('region', ${JSON.stringify(selectors.region)})`);
  await call(session, `mark('bar-toggle', ${JSON.stringify(selectors.barToggle)})`);
  const top = await measure(session);
  await scroll(session, Math.min(top.maxScroll, top.headerRow.docBottom + 300));
  if (probe === 'unmount-toggle') {
    await call(session, `focus(${JSON.stringify(selectors.barToggle)})`);
    await call(session, `probe('unmount-toggle')`);
    await session.press('Enter');
    await settle(session);
    return measure(session);
  }
  if (probe === 'filled-region') {
    // Into Edit mode from the header, at the top — the gesture that follows needs it, not the bar.
    await scroll(session, 0);
    await call(session, `click(${JSON.stringify(selectors.headerToggle)})`);
    await settle(session);
    await call(session, `probe('filled-region')`);
    await call(session, `click(${JSON.stringify(selectors.hide)})`);
    await settle(session, 6);
    return measure(session);
  }
  await call(session, `probe(${JSON.stringify(probe)})`);
  await settle(session);
  return measure(session);
}

/** Every scenario of one viewport, in one Chrome. */
async function runView(view: PageView): Promise<ViewResult> {
  const session = await openPage(CHROME!, outDir, { label: view.id, width: view.width, height: view.height, mobile: view.mobile });
  try {
    const result: ViewResult = { levels: {}, novice: null, loading: null, night: null, english: null, probes: {} };
    for (const level of LEVELS) result.levels[level] = await runLevel(session, level);

    // The Novice formula: no bar at any position (A-9).
    await session.navigate('level=novice&theme=light&lang=fr');
    const noviceTop = await measure(session);
    await scroll(session, Math.min(noviceTop.maxScroll, noviceTop.headerRow.docBottom + 300));
    result.novice = { top: noviceTop, mid: await measure(session) };

    // The layout never arrives: the page scrolled over its skeletons, no bar (A-10.2).
    await session.navigate('level=expert&theme=light&lang=fr&prefs=pending');
    const loadingTop = await measure(session);
    await scroll(session, loadingTop.maxScroll);
    result.loading = await measure(session);

    if (view.width === 360 || view.width === 1280) {
      result.night = await restAndEdit(session, 'level=expert&theme=dark&lang=fr');
    }
    if (view.width === 360) {
      result.english = await restAndEdit(session, 'level=expert&theme=light&lang=en');
      for (const probe of ['bar-top-40', 'wide-label', 'filled-region', 'unmount-toggle']) {
        result.probes[probe] = await runProbe(session, probe);
      }
    }
    return result;
  } finally {
    await session.close();
  }
}

/** The result of a viewport, or a throw that says why it has none. */
const viewOf = (id: string): ViewResult => {
  const result = results.get(id);
  if (!result) throw new Error(`No measurement for ${id}: ${String(failures.get(id) ?? 'not run')}`);
  return result;
};
const levelOf = (id: string, level: Level): LevelRun => {
  const run = viewOf(id).levels[level];
  if (!run) throw new Error(`No scenario ${level} at ${id}`);
  return run;
};

const CASES = VIEWS.flatMap((view) => LEVELS.map((level) => ({ id: view.id, level, view })));

describe.skipIf(!CHROME)('the compact action bar on the whole page, in a real engine (SMA-437, lot V39, B9)', () => {
  beforeAll(async () => {
    outDir = makeOutDir();
    try {
      await buildPageHarness(outDir);
      writePageHarness(outDir);
      const settled = await Promise.allSettled(VIEWS.map((view) => runView(view)));
      settled.forEach((outcome, index) => {
        if (outcome.status === 'fulfilled') results.set(VIEWS[index]!.id, outcome.value);
        else failures.set(VIEWS[index]!.id, outcome.reason);
      });
      // The Novice page's viewports after the bar's: one Chrome per viewport, six at once at most.
      const noviceSettled = await Promise.allSettled(NOVICE_VIEWS.map((view) => runNoviceView(view)));
      noviceSettled.forEach((outcome, index) => {
        if (outcome.status === 'fulfilled') for (const [id, byScene] of outcome.value) noviceCases.set(id, byScene);
        else failures.set(`novice-${NOVICE_VIEWS[index]!.id}`, outcome.reason);
      });
      // The choice screen (SMA-448, lot F3, L7): one Chrome per viewport, five at once.
      const choiceSettled = await Promise.allSettled(CHOICE_VIEWS.map((view) => runChoiceView(view)));
      choiceSettled.forEach((outcome, index) => {
        if (outcome.status === 'fulfilled') for (const [id, byScene] of outcome.value) choiceCases.set(id, byScene);
        else failures.set(`choice-${CHOICE_VIEWS[index]!.id}`, outcome.reason);
      });
      // The refusals of the creation and of the planner's save.
      const refusalSettled = await Promise.allSettled([
        ...REFUSAL_VIEWS.map((view) => runRefusalView(view).then((measured) => refusalCases.set(view.id, measured))),
        ...PLANNER_VIEWS.map((view) => runPlannerView(view).then((measured) => plannerCases.set(view.id, measured))),
      ]);
      refusalSettled.forEach((outcome, index) => {
        if (outcome.status === 'rejected') {
          const label = index < REFUSAL_VIEWS.length ? `refusal-${REFUSAL_VIEWS[index]!.id}` : `planner-${PLANNER_VIEWS[index - REFUSAL_VIEWS.length]!.id}`;
          failures.set(label, outcome.reason);
        }
      });
      // SMA-454 — « Réglages » and the location dialog over it, on the
      // planner's page: one Chrome per width, five at once, once the
      // refusals' have closed — in this same hook, no bound of its own.
      const locationSettled = await Promise.allSettled(PLANNER_LOCATION_VIEWS.map((view) => runPlannerLocationView(view)));
      locationSettled.forEach((outcome, index) => {
        const viewId = PLANNER_LOCATION_VIEWS[index]!.id;
        if (outcome.status === 'fulfilled') {
          plannerLocationCases.set(viewId, outcome.value.settings);
          plannerSetupCases.set(viewId, outcome.value.setup);
        } else failures.set(`planner-location-${viewId}`, outcome.reason);
      });
      // The planner's toolbar: one Chrome per width, seven at once, once the
      // « Réglages » ones have closed — in this same hook, no bound of its own.
      const toolbarSettled = await Promise.allSettled(TOOLBAR_VIEWS.map((view) => runToolbarView(view)));
      toolbarSettled.forEach((outcome, index) => {
        const viewId = TOOLBAR_VIEWS[index]!.id;
        if (outcome.status === 'fulfilled') toolbarCases.set(viewId, outcome.value);
        else failures.set(`toolbar-${viewId}`, outcome.reason);
      });
    } finally {
      await terminateChildren();
    }
  }, 240_000);

  afterAll(async () => {
    // Still tried when a browser outlived its kills; `removeOutDir` never throws.
    try {
      await terminateChildren();
    } finally {
      if (outDir) removeOutDir(outDir);
    }
  });

  it('ran every viewport to its end, in Inter, at the viewport it claims', () => {
    expect([...failures.entries()].map(([id, reason]) => `${id}: ${String(reason)}`)).toEqual([]);
    for (const view of VIEWS) {
      const top = levelOf(view.id, 'expert').top;
      expect(top.viewport, view.id).toEqual({ w: view.width, h: view.height });
      expect(top.fontLoaded, view.id).toBe(true);
    }
  });

  describe('at the top of the page', () => {
    it.each(CASES)('$id $level: no bar — hidden, inert, aria-hidden — and the header’s buttons live', ({ id, level }) => {
      expect(hiddenFaults(levelOf(id, level).top)).toEqual([]);
    });

    it.each(CASES)('$id $level: the Gardens widget’s thumbnails, contained — every planting inset by `plantInsetPx` of its cell, in whole px, exactly: nothing of the cover’s share reaches them (U2, control)', ({ id, level }) => {
      // The other use of `TemplatePreview` on a page: the 48 × 40 and 40 × 34
      // thumbnails of the Gardens widget, drawn unscaled at 2 and 3 px a cell
      // — a cell too small to keep an inset (`TINY_CELL_PX`), so the box is
      // the area itself. Read at a tenth of a pixel: a share of a cell leaking
      // in here would show.
      const { plantings } = levelOf(id, level);
      expect(plantings.length, 'no planting drawn in the Gardens widget').toBeGreaterThan(0);
      expect(
        plantingFaults(
          plantings,
          (cell) => {
            const px = plantInsetPx(cell.w);
            return { x: px, y: px };
          },
          0.1
        )
      ).toEqual([]);
    });
  });

  describe('the relay at the same place (A-10.1)', () => {
    it.each(CASES)('$id $level: shows as the header’s buttons pass under the navbar plus the bar, and leaves as they come back — out of Edit mode', ({ id, level }) => {
      const { relay } = levelOf(id, level);
      expect({
        before: hiddenFaults(relay.before),
        after: placedFaults(relay.after, BAR_HEIGHT),
        back: hiddenFaults(relay.back),
      }).toEqual({ before: [], after: [], back: [] });
    });

    it.each(CASES)('$id $level: does the same in Edit mode, at the line of its own Edit-mode height', ({ id, level, view }) => {
      const { editRelay } = levelOf(id, level);
      expect({
        before: hiddenFaults(editRelay.before),
        after: placedFaults(editRelay.after, isPhone(view) ? BAR_HEIGHT_PHONE_EDIT : BAR_HEIGHT),
      }).toEqual({ before: [], after: [] });
    });
  });

  describe('mid-page (A-10.2, A-10.3, A-10.7, A-10.8)', () => {
    it.each(CASES)('$id $level: sits right under the navbar, below it, over nothing, the window’s width, 54 px — « Modifier » and « Personnaliser », nothing else', ({ id, level }) => {
      const { mid } = levelOf(id, level);
      expect(placedFaults(mid, BAR_HEIGHT)).toEqual([]);
      expect(mid.bar?.buttons).toEqual(['Modifier', 'Personnaliser']);
    });

    it.each(CASES)('$id $level: in Edit mode, « Mode Modifier », « Terminé » and « Personnaliser », tinted, 73 px on a phone and 54 above', ({ id, level, view }) => {
      const { after } = levelOf(id, level).enter;
      expect(placedFaults(after, isPhone(view) ? BAR_HEIGHT_PHONE_EDIT : BAR_HEIGHT)).toEqual([]);
      expect(after.bar?.buttons).toEqual(['Terminé', 'Personnaliser']);
      expect(after.bar?.label).toBe('Mode Modifier');
      expect(after.bar?.backgroundImage).toContain('linear-gradient');
    });

    it.each(CASES)('$id $level: clips, wraps, overlaps nothing — out of and in Edit mode, while it saves', ({ id, level }) => {
      const run = levelOf(id, level);
      expect({
        rest: textFaults(run.mid),
        edit: textFaults(run.enter.after),
        pending: textFaults(run.save.pending),
      }).toEqual({ rest: [], edit: [], pending: [] });
    });

    it.each(CASES)('$id $level: the bar does not grow at the first gesture — the state’s place is kept', ({ id, level }) => {
      const { save } = levelOf(id, level);
      // The bar is there in each state measured: without it,
      // the two heights below were `undefined` and `undefined`, and passed.
      expect(save.idle.bar, 'idle').not.toBeNull();
      expect(save.pending.bar, 'pending').not.toBeNull();
      expect(save.saved.bar, 'saved').not.toBeNull();
      expect(save.pending.bar?.height).toBe(save.idle.bar?.height);
      expect(save.saved.bar?.height).toBe(save.idle.bar?.height);
    });
  });

  describe('one announcement (A-10.6)', () => {
    it.each(CASES)('$id $level: one region for the save, the header’s — empty before any gesture, the same node carrying « Enregistrement… » then « Enregistré », copied in the bar', ({ id, level }) => {
      const run = levelOf(id, level);
      expect({
        top: [...regionFaults(run.top), ...sameRegionFaults(run.top, '')],
        mid: regionFaults(run.mid),
        idle: sameRegionFaults(run.save.idle, ''),
        pending: [...regionFaults(run.save.pending), ...sameRegionFaults(run.save.pending, 'Enregistrement…')],
        saved: [...regionFaults(run.save.saved), ...sameRegionFaults(run.save.saved, 'Enregistré')],
      }).toEqual({ top: [], mid: [], idle: [], pending: [], saved: [] });
      expect([run.save.pending.bar?.copy, run.save.saved.bar?.copy]).toEqual(['Enregistrement…', 'Enregistré']);
    });
  });

  describe('the focus (A-10.5, A-10.6)', () => {
    it.each(CASES)('$id $level: follows its twin into the bar as the header’s buttons go, stays on the same node through Enter, and comes back to the header at the top', ({ id, level }) => {
      const run = levelOf(id, level);
      expect({
        mid: focusFaults(run.mid, 'bar-toggle'),
        enter: focusFaults(run.enter.after, 'bar-toggle'),
        top: focusFaults(run.editRelay.before, 'header-toggle'),
        leave: focusFaults(run.leave.after, 'bar-toggle'),
      }).toEqual({ mid: [], enter: [], top: [], leave: [] });
      expect([run.enter.after.active.text, run.leave.after.active.text]).toEqual(['Terminé', 'Modifier']);
    });

    it.each(CASES)('$id $level: brings a control focused under the two bars out from under them — scroll-padding-top (WCAG 2.4.11)', ({ id, level }) => {
      const { padding, mid } = levelOf(id, level);
      expect(mid.scrollPaddingTop).toBe(`${lineOf(mid) + 8}px`);
      expect(padding.top).toBeGreaterThanOrEqual(padding.line - 0.5);
    });
  });

  describe('the content stays still (technical decision 11)', () => {
    it.each(CASES)('$id $level: toggling Edit mode from the bar mid-page moves the first card visible under the bars by less than a pixel — in and out', ({ id, level }) => {
      const { enter, leave } = levelOf(id, level);
      expect({
        enter: `${enter.card} ${Math.round((enter.now - enter.before) * 10) / 10} px`,
        leave: `${leave.card} ${Math.round((leave.now - leave.before) * 10) / 10} px`,
      }).toEqual({ enter: `${enter.card} 0 px`, leave: `${leave.card} 0 px` });
      expect(Math.abs(enter.now - enter.before)).toBeLessThan(1);
      expect(Math.abs(leave.now - leave.before)).toBeLessThan(1);
    });
  });

  describe('where there is no bar', () => {
    it.each(VIEWS.map((view) => view.id))('%s: none at the Novice formula, at the top nor mid-page (A-9)', (id) => {
      const { novice } = viewOf(id);
      expect([novice?.top.bar, novice?.mid.bar]).toEqual([null, null]);
      // Scrolled past the header — or to the page's end where the Novice
      // page, its three cards and their warning, stops before that (SMA-448,
      // lot F2: the page of cards is shorter than the grid was).
      expect(novice!.mid.scrollY).toBeGreaterThanOrEqual(
        Math.min(novice!.top.headerRow.docBottom, novice!.top.maxScroll) - 1
      );
    });

    it.each(VIEWS.map((view) => view.id))('%s: none while the layout loads, the page scrolled as far as it goes (A-10.2)', (id) => {
      const { loading } = viewOf(id);
      expect(hiddenFaults(loading!)).toEqual([]);
      expect(loading!.bar).not.toBeNull();
    });
  });

  describe('at night and in English, at 360 and 1 280 px', () => {
    it.each(['360x780', '1280x800'])('%s at night: in place and clean, out of and in Edit mode — the Edit-mode ground `invBg`', (id) => {
      const { night } = viewOf(id);
      const phone = id === '360x780';
      expect({
        rest: [...placedFaults(night!.rest, BAR_HEIGHT), ...textFaults(night!.rest)],
        edit: [...placedFaults(night!.edit, phone ? BAR_HEIGHT_PHONE_EDIT : BAR_HEIGHT), ...textFaults(night!.edit)],
      }).toEqual({ rest: [], edit: [] });
      expect(night!.edit.bar?.backgroundImage).toContain('rgba(76, 180, 124, 0.07)');
    });

    it('360x780 in English: « Edit » and « Customize », then « Edit mode », « Done » and « Customize », in place and clean', () => {
      const { english } = viewOf('360x780');
      expect({
        rest: [...placedFaults(english!.rest, BAR_HEIGHT), ...textFaults(english!.rest)],
        edit: [...placedFaults(english!.edit, BAR_HEIGHT_PHONE_EDIT), ...textFaults(english!.edit)],
      }).toEqual({ rest: [], edit: [] });
      expect([english!.rest.bar?.buttons, english!.edit.bar?.buttons, english!.edit.bar?.label]).toEqual([
        ['Edit', 'Customize'],
        ['Done', 'Customize'],
        'Edit mode',
      ]);
    });
  });

  // SMA-448, lot F2, step N5 (V5: « toute forme nouvelle de la v3 entre dans
  // le harnais comme une scène ») — THE NOVICE PAGE, as the app mounts it:
  // the header in its cards form, one card per
  // garden, the foot message and the warning, with 0, 1, 3 and 5 gardens,
  // very long names and a garden without a city — at 360 and 390 (the
  // phones), 600, 768 and 1 024 (the tablets), 1 280 (the desktop), in French
  // and in English, by day and by night. The page is measured as one card —
  // every atom against every other — and card by card: zero overlap, zero
  // clipped text, zero spill, nothing beyond; the one ellipsis a source
  // allows is the garden name (SMA-436), the task and the plants wrap.
  describe('the Novice page, as the app mounts it (SMA-448, lot F2, N5 — PR #296, fix round 1, S1)', () => {
    const pageOf = (run: NoviceRun, name: string): NoviceMeasure => {
      const measure = noviceCases.get(run.id)?.get(name);
      if (!measure) throw new Error(`No measurement for the Novice scene ${name} in ${run.id}`);
      return measure;
    };
    const SCENE_NAMES = NOVICE_SCENES.map((scene) => scene.name);
    const clean = { overlaps: [], clipped: [], spills: [], beyondCard: 0 };

    it('draws the six scenes: 0, 1, 3 and 5 gardens, the long names, the garden without a city — in every run, at the viewport it claims, in Inter', () => {
      expect(SCENE_NAMES).toEqual(['novice-0', 'novice-1', 'novice-3', 'novice-5', 'novice-3-long', 'novice-3-partial']);
      for (const run of NOVICE_RUNS) {
        expect(noviceCases.get(run.id)?.size, run.id).toBe(NOVICE_SCENES.length);
        for (const scene of NOVICE_SCENES) {
          const page = pageOf(run, scene.name);
          expect(page.cards, `${run.id} ${scene.name}`).toHaveLength(scene.count);
          expect(page.viewport, `${run.id} ${scene.name}`).toBe(run.vw);
          expect(page.fontLoaded, `${run.id} ${scene.name}: Inter not loaded`).toBe(true);
        }
      }
    });

    it.each(NOVICE_RUNS.map((run) => run.id))('%s: every scene is clean — the page as one card, and each card: no overlap, nothing clipped, nothing spilled, nothing beyond; the header’s texts on one line', (id) => {
      const run = noviceRunOf(id);
      for (const name of SCENE_NAMES) {
        const page = pageOf(run, name);
        expect({ ...defects(page), wrapped: page.wrapped }, `${id} ${name}`).toEqual({ ...clean, wrapped: [] });
        for (const card of page.cards) {
          expect(defects(card), `${id} ${name} ${card.id}`).toEqual(clean);
        }
      }
    });

    it.each(NOVICE_RUNS.map((run) => run.id))('%s: measures the gardens’ zone as the page’s body — every card inside it, the warning outside it', (id) => {
      // The Extension's second draw (`04a18a9d…`): measured as one card, the
      // page's `body` was its LAST child — the warning, when it showed. It is
      // the gardens' zone now, whatever follows it.
      const run = noviceRunOf(id);
      for (const scene of NOVICE_SCENES) {
        const page = pageOf(run, scene.name);
        expect(page.body.h, `${id} ${scene.name}`).toBe(page.content.h);
        for (const card of page.cards) {
          expect(card.box.y, `${id} ${scene.name} ${card.id}`).toBeGreaterThanOrEqual(page.content.y - 0.5);
          expect(card.box.y + card.box.h, `${id} ${scene.name} ${card.id}`).toBeLessThanOrEqual(page.content.y + page.content.h + 0.5);
        }
      }
    });

    it.each(NOVICE_RUNS.map((run) => run.id))('%s: ellipsizes nothing but a garden name — none on the short names, the long names alone on the long scene (V5, SMA-436)', (id) => {
      const run = noviceRunOf(id);
      for (const scene of NOVICE_SCENES) {
        const cut = pageOf(run, scene.name).ellipsized.map((ellipsis) => ellipsis.text);
        if (!scene.long) {
          expect(cut, `${id} ${scene.name}`).toEqual([]);
          continue;
        }
        expect(cut.length, `${id} ${scene.name}`).toBeGreaterThan(0);
        for (const text of cut) {
          expect(
            NOVICE_LONG_NAMES.some((name) => name.startsWith(text.replace(/^"|"$/g, '').slice(0, 12))),
            `${id} ${scene.name}: ${text}`
          ).toBe(true);
        }
      }
    });

    it('lays the cards in one column on a phone, as wide as the page (328 / 358 px), two from 600 to 1 199 px, three from 1 200 px — the five gardens on two rows', () => {
      for (const run of NOVICE_RUNS) {
        const expected = run.vw < 600 ? 1 : run.vw < 1200 ? 2 : 3;
        for (const scene of NOVICE_SCENES.filter((candidate) => candidate.count > 0)) {
          const page = pageOf(run, scene.name);
          expect(page.columns, `${run.id} ${scene.name}`).toBe(Math.min(expected, scene.count));
          if (run.vw < 600) {
            for (const card of page.cards) expect(card.card.w, `${run.id} ${scene.name} ${card.id}`).toBe(run.vw - 32);
          }
        }
        const five = pageOf(run, 'novice-5');
        expect(five.cards[expected]!.box.y, `${run.id} novice-5`).toBeGreaterThan(five.cards[0]!.box.y);
      }
    });

    it.each(NOVICE_RUNS.map((run) => run.id))('%s: the plan fills its band from edge to edge, cropped — every card, at every width (V1, Alexandre 27/09, V3-00 B)', (id) => {
      // Alexandre's finding on 8a9b1b9: the plan « en tout petit et centrée
      // au milieu », where the mock-up's touches every edge of its slot.
      const run = noviceRunOf(id);
      for (const scene of NOVICE_SCENES) {
        for (const card of pageOf(run, scene.name).cards) {
          expect(card.plan, `${id} ${scene.name} ${card.id}: no plan drawn in the band`).not.toBeNull();
          expect(
            { covered: card.plan!.covered, frame: card.plan!.frame, drawn: card.plan!.drawn },
            `${id} ${scene.name} ${card.id}`
          ).toEqual({ covered: true, frame: card.plan!.frame, drawn: card.plan!.drawn });
        }
      }
    });

    it.each(NOVICE_RUNS.map((run) => run.id))('%s: every planting keeps its shape under the crop — its box is its cells’ area inset by 7 % of ONE cell on each side, whatever it spans: 1 × 3, 1 × 7, 7 × 1, 4 × 4 and the 1 × 1 (U2, GitHub 4115367541)', (id) => {
      // GitHub `4115367541`: a percentage margin resolves on the grid AREA's
      // inline size — a planting wider than tall lost its height with its
      // span, to nothing from 1 × 7. The greenhouse of `novice-5` carries the
      // four elongated shapes; every card's 1 × 1 are the control.
      const run = noviceRunOf(id);
      const spans = new Set<string>();
      for (const scene of NOVICE_SCENES) {
        for (const card of pageOf(run, scene.name).cards) {
          for (const planting of card.plantings) spans.add(planting.span);
          expect(
            plantingFaults(card.plantings, (cell) => ({ x: COVER_PLANT_INSET * cell.w, y: COVER_PLANT_INSET * cell.h })),
            `${id} ${scene.name} ${card.id}`
          ).toEqual([]);
        }
      }
      expect([...spans].sort()).toEqual(expect.arrayContaining(['1x1', '1x3', '1x7', '4x4', '7x1']));
    });

    it('aligns the feet of the cards of one row: the cards of a row share one height, and their feet one top and one bottom (V3-00, `flex: 1` — S3)', () => {
      // GitHub `4112917722`: the heights alone let a foot sit lower than its
      // row's while the cards still stretched to one height.
      for (const run of NOVICE_RUNS) {
        for (const scene of NOVICE_SCENES.filter((candidate) => candidate.count > 1)) {
          const rows = new Map<number, Array<{ id: string; h: number; footTop: number; footBottom: number }>>();
          for (const card of pageOf(run, scene.name).cards) {
            rows.set(card.box.y, [
              ...(rows.get(card.box.y) ?? []),
              { id: card.id, h: card.box.h, footTop: card.foot.y, footBottom: card.foot.y + card.foot.h },
            ]);
          }
          for (const [y, row] of rows) {
            const label = `${run.id} ${scene.name} row at ${y}: ${row.map((card) => `${card.id} h ${card.h} foot ${card.footTop}–${card.footBottom}`).join(', ')}`;
            expect(new Set(row.map((card) => card.h)).size, label).toBe(1);
            expect(new Set(row.map((card) => card.footTop)).size, label).toBe(1);
            expect(new Set(row.map((card) => card.footBottom)).size, label).toBe(1);
          }
        }
      }
    });

    it.each(NOVICE_RUNS.map((run) => run.id))('%s: no two cards meet — their boxes compared two by two, as the grid’s are (S3)', (id) => {
      // GitHub `4112917722`: `measureCard` skips a pair of painted boxes
      // — two cards could overlap without a text of theirs meeting.
      const run = noviceRunOf(id);
      for (const scene of NOVICE_SCENES) {
        expect(pageOf(run, scene.name).cardOverlaps, `${id} ${scene.name}`).toEqual([]);
      }
    });

    it('draws the warning under the cards when a card shows a temperature — every scene but the empty one (V1) — and the chip as the button of N3 on all', () => {
      for (const run of NOVICE_RUNS) {
        for (const scene of NOVICE_SCENES) {
          const page = pageOf(run, scene.name);
          expect(page.warning, `${run.id} ${scene.name}`).toBe(scene.count > 0);
          expect(page.chipButton, `${run.id} ${scene.name}`).toBe(true);
        }
      }
    });

    it('keeps every text at 14 px or more — the chips, the pills and the missing-data marks alone at 13 (V11): a 13 px text outside them is refused (S2)', () => {
      for (const run of NOVICE_RUNS) {
        for (const scene of NOVICE_SCENES) {
          const page = pageOf(run, scene.name);
          const under = page.smallFonts.filter((font) => font.px < (font.chip ? 13 : 14));
          expect(under, `${run.id} ${scene.name}`).toEqual([]);
        }
      }
    });

    it('reads the same measurements twice: two identical runs agree on every scene, box for box (#4)', () => {
      const twin = noviceCases.get('fr@360-twin');
      for (const [name, page] of noviceCases.get('fr@360') ?? []) {
        expect(twin?.get(name), name).toEqual(page);
      }
    });

    it('does not follow the machine’s date: told another day, the same run measures the same, box for box (#8)', () => {
      const other = noviceCases.get('fr@360-clock');
      for (const [name, page] of noviceCases.get('fr@360') ?? []) {
        expect(other?.get(name), name).toEqual(page);
      }
    });

    it('draws the same card frame in both languages and at night: fr@360, en@360 and dark@360 share the card columns and widths — the heights follow the texts (language parity)', () => {
      for (const id of ['en@360', 'dark@360']) {
        const other = noviceCases.get(id);
        for (const [name, page] of noviceCases.get('fr@360') ?? []) {
          expect(other?.get(name)?.cards.map((card) => [card.box.x, card.box.w]), `${id} ${name}`).toEqual(page.cards.map((card) => [card.box.x, card.box.w]));
        }
      }
    });

    it('never takes a page showing its load error for ready: the gardens answered 500, and `navigate` says so at once (the Extension’s second draw, `11595896…`)', () => {
      expect(noviceLoadFailure).toContain('failed before it was ready');
      expect(noviceLoadFailure).toContain('data-novice-error');
    });
  });

  // SMA-448, lot F3, step L7 (V5) — THE CHOICE SCREEN as the app opens it,
  // in its five situations (V3-01, and the kept formula it left undrawn), at
  // 360, 390, 600, 1 024 and 1 280 px, by day and by night, in French and in
  // English: the panel measured as one card — zero overlap, zero clipped
  // text, zero spill, nothing beyond, no ellipsis, every text at 14 px or
  // more (the tags at 13, as chips) —, and what each situation draws.
  describe('the choice screen, as the app opens it (SMA-448, lot F3, L7 — V3-01)', () => {
    const choiceOf = (runId: string, name: string): ChoiceMeasure => {
      const measure = choiceCases.get(runId)?.get(name);
      // The failure of a view is recorded under `choice-${view.id}` (SMA-448): looked up by that id, so the message says the real cause, not the list of keys.
      if (!measure) throw new Error(`No measurement for the choice scene ${name} in ${runId}: ${String(failures.get(`choice-${choiceRunOf(runId).viewId}`) ?? [...failures.keys()].join(', '))}`);
      return measure;
    };
    const SCENE_NAMES = CHOICE_SCENES.map((scene) => scene.name);
    const clean = { overlaps: [], clipped: [], spills: [], beyondCard: 0 };
    const tagsOf = (measure: ChoiceMeasure, key: string) => measure.offers.find((offer) => offer.key === key)?.tags ?? ['no such offer'];
    const buttonOf = (measure: ChoiceMeasure, key: string) => measure.offers.find((offer) => offer.key === key)?.button ?? { text: '', disabled: true };

    it('draws the five situations in every run, at the viewport it claims, in Inter — three offers each, in the catalogue’s order', () => {
      expect(SCENE_NAMES).toEqual(['choice-first', 'choice-change', 'choice-five', 'choice-twelve', 'choice-kept']);
      for (const run of CHOICE_RUNS) {
        expect(choiceCases.get(run.id)?.size, run.id).toBe(CHOICE_SCENES.length);
        for (const name of SCENE_NAMES) {
          const screen = choiceOf(run.id, name);
          expect(screen.viewport, `${run.id} ${name}`).toBe(run.vw);
          expect(screen.drawn, `${run.id} ${name}: the screen measured before it is at rest`).toEqual(DRAWN_AT_REST);
          expect(screen.fontLoaded, `${run.id} ${name}: Inter not loaded`).toBe(true);
          expect(screen.offers.map((offer) => offer.key), `${run.id} ${name}`).toEqual(['novice', 'gardener', 'expert']);
        }
      }
    });

    it.each(CHOICE_RUNS.map((run) => run.id))('%s: every situation is clean — no overlap, nothing clipped, nothing spilled, nothing beyond, no ellipsis; every text at 14 px or more, the tags alone at 13 (V5, V11)', (id) => {
      for (const name of SCENE_NAMES) {
        const screen = choiceOf(id, name);
        expect(defects(screen), `${id} ${name}`).toEqual(clean);
        expect(screen.ellipsized.map((cut) => cut.text), `${id} ${name}`).toEqual([]);
        expect(screen.smallFonts.filter((font) => font.px < (font.chip ? 13 : 14)), `${id} ${name}`).toEqual([]);
      }
    });

    it('a first visit: mandatory — no close button —, three « Choisir » live, Novice recommended, no formula of its own yet', () => {
      for (const run of CHOICE_RUNS) {
        const screen = choiceOf(run.id, 'choice-first');
        expect({ mandatory: screen.mandatory, closeButton: screen.closeButton }, run.id).toEqual({ mandatory: true, closeButton: false });
        expect(screen.offers.map((offer) => offer.tags), run.id).toEqual([['recommended'], [], []]);
        expect(screen.offers.map((offer) => offer.button.disabled), run.id).toEqual([false, false, false]);
        expect(screen.offers.every((offer) => !offer.kept && !offer.why), run.id).toBe(true);
      }
    });

    it('a change from the chip: closable, the dashboard veiled behind — the scrim token and its blur —, the title seen above the panel, « Garder » on the current formula, no recommendation (decision 3)', () => {
      for (const run of CHOICE_RUNS) {
        const screen = choiceOf(run.id, 'choice-change');
        expect({ mandatory: screen.mandatory, closeButton: screen.closeButton }, run.id).toEqual({ mandatory: false, closeButton: true });
        expect(screen.offers.map((offer) => offer.tags), run.id).toEqual([[], ['current'], []]);
        expect(buttonOf(screen, 'gardener').text, run.id).toMatch(run.lang === 'en' ? /^Keep Gardener$/ : /^Garder Jardinier$/);
        expect(screen.backdrop.color, run.id).toBe(run.theme === 'dark' ? 'rgba(3, 10, 20, 0.58)' : 'rgba(24, 46, 34, 0.42)');
        expect(screen.backdrop.filter, run.id).toContain('blur(2.5px)');
        expect({ title: screen.title, clear: screen.titleClear }, `${run.id}: the panel at ${screen.rect.y}, the title at ${JSON.stringify(screen.title)}`).toMatchObject({ clear: true });
      }
    });

    it('a mandatory screen veils the page with its own ground — nothing of the dashboard to see behind', () => {
      for (const run of CHOICE_RUNS) {
        const screen = choiceOf(run.id, 'choice-first');
        expect(screen.backdrop.color, run.id).toBe(run.theme === 'dark' ? 'rgb(13, 30, 52)' : 'rgb(250, 253, 247)');
      }
    });

    it('five gardens: Novice unavailable, its reason in words, its button inert; Gardener current and recommended, « Garder » live', () => {
      for (const run of CHOICE_RUNS) {
        const screen = choiceOf(run.id, 'choice-five');
        expect(tagsOf(screen, 'novice'), run.id).toEqual(['unavailable']);
        expect(buttonOf(screen, 'novice').disabled, run.id).toBe(true);
        expect(screen.offers[0]!.why, run.id).toMatch(/5/);
        expect(screen.offers[0]!.why, run.id).toMatch(/3/);
        expect(tagsOf(screen, 'gardener'), run.id).toEqual(['current', 'recommended']);
        expect(buttonOf(screen, 'gardener').disabled, run.id).toBe(false);
        expect(tagsOf(screen, 'expert'), run.id).toEqual([]);
      }
    });

    it('twelve gardens on Expert: Novice and Gardener unavailable, each with its count; Expert current and recommended', () => {
      for (const run of CHOICE_RUNS) {
        const screen = choiceOf(run.id, 'choice-twelve');
        expect(screen.offers.map((offer) => offer.tags), run.id).toEqual([['unavailable'], ['unavailable'], ['current', 'recommended']]);
        expect(screen.offers.map((offer) => offer.button.disabled), run.id).toEqual([true, true, false]);
        expect(screen.offers[0]!.why, run.id).toMatch(/12/);
        expect(screen.offers[1]!.why, run.id).toMatch(/10/);
      }
    });

    it('twelve gardens still on Gardener: « Votre formule — conservée », what it keeps said, « Garder » live; Novice unavailable; Expert recommended', () => {
      for (const run of CHOICE_RUNS) {
        const screen = choiceOf(run.id, 'choice-kept');
        expect(screen.offers.map((offer) => offer.tags), run.id).toEqual([['unavailable'], ['currentKept'], ['recommended']]);
        expect(screen.offers.map((offer) => offer.button.disabled), run.id).toEqual([true, false, false]);
        expect(screen.offers[1]!.kept, run.id).toMatch(/12/);
        expect(screen.offers[1]!.why, run.id).toBeNull();
      }
    });

    it('the comparison is a table from 900 px and one list per formula under it — never a horizontal scroll', () => {
      for (const run of CHOICE_RUNS) {
        for (const name of SCENE_NAMES) {
          const screen = choiceOf(run.id, name);
          expect(screen.compare, `${run.id} ${name}`).toBe(run.vw >= 900 ? 'table' : 'lists');
          expect(screen.scrollers.filter((scroller) => scroller.overflowX > 0), `${run.id} ${name}`).toEqual([]);
        }
      }
    });

    it('never a weather warning on the screen (V1), never a price above 0 (V2), never Récolte promised (R7)', () => {
      for (const run of CHOICE_RUNS) {
        for (const name of SCENE_NAMES) {
          const screen = choiceOf(run.id, name);
          expect(screen.warning, `${run.id} ${name}`).toBe(false);
          expect(screen.text, `${run.id} ${name}`).not.toMatch(/[1-9]\d*\s?€|€\s?[1-9]|\$/);
          expect(screen.text, `${run.id} ${name}`).not.toMatch(/\bRécolte\b|\bHarvest\b/);
        }
      }
    });

    // SMA-448 (Alexandre, 27/09): « un poil plus haut
    // d'un cran, histoire que les boutons "Choisir Novice / Jardinier / Expert"
    // soient visibles dès le début dans la vue desktop » — measured against
    // the fold of a common laptop's window (1 280 × 720, the browser's bar
    // deducted) and of a larger one (1 440 × 900), in every situation.
    it.each(FOLD_RUNS)('%s: the three « Choisir » / « Garder » buttons are seen entirely without scrolling, in every situation (A2)', (id) => {
      for (const name of SCENE_NAMES) {
        const screen = choiceOf(id, name);
        const fold = screen.viewportHeight;
        const below = screen.offers
          .map((offer) => ({ key: offer.key, top: offer.button.rect.y, bottom: offer.button.rect.y + offer.button.rect.h }))
          .filter((button) => button.top < 0 || button.bottom > fold);
        expect(below, `${id} ${name}: the fold at ${fold} px, the panel at ${screen.rect.y}, the buttons at ${JSON.stringify(screen.offers.map((offer) => offer.button.rect))}`).toEqual([]);
      }
    });

    // SMA-448 (Alexandre, 01/10: « Oui on peut la
    // rendre plus visible, ça me va bien »): the line of the Terms in the
    // colour of the lead it follows — no longer the secondary grey, in
    // which a visual pass once missed it —, « les lire » as it was. Read on
    // what is painted behind it, by day and by night, on every screen that
    // draws it.
    it('the line of the Terms on every mandatory screen: in the colour of the lead it follows, by day and by night, read at 4.5:1 or more — and none from the chip (L1)', () => {
      const LEADS = { fr: 'Trois façons de jardiner avec SmartCrops.', en: 'Three ways to garden with SmartCrops.' } as const;
      for (const run of CHOICE_RUNS) {
        for (const scene of CHOICE_SCENES) {
          const { terms } = choiceOf(run.id, scene.name);
          const label = `${run.id} ${scene.name}`;
          if (scene.opened === 'chip') {
            expect(terms, label).toBeNull();
            continue;
          }
          if (!terms) throw new Error(`${label}: no line of the Terms on the mandatory screen`);
          expect(terms.lead?.text, `${label}: the lead`).toMatch(LEADS[run.lang]);
          expect(terms.color, `${label}: the line, against the lead`).toBe(terms.lead?.color);
          expect(terms.ratio, `${label}: ${terms.color} on ${terms.background}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    // SMA-448 (Alexandre's visual pass, 01/10: « il
    // y a 2 scrollbars sur le côté de l'écran quand ce dialog container
    // s'ouvre […] on peut voir la page de fond scroller quand on scrolle plus
    // bas que le maximum ou plus haut que le max »): while the screen is
    // open, ONE thing scrolls — its container —, the page under it does not,
    // and a wheel at either end of the screen stays there. In every
    // situation: the first visit and the others mandatory, and the chip.
    it.each(CHOICE_RUNS.map((run) => run.id))('%s: one scroll while the screen is open — its container, the wheel held at its ends —, the page under it locked, in every situation (D2)', (id) => {
      for (const name of SCENE_NAMES) {
        const { scroll } = choiceOf(id, name);
        const label = `${id} ${name}: ${JSON.stringify(scroll)}`;
        // Never a pass on nothing: the page under the screen is taller than the window.
        expect(scroll.page.maxScroll, label).toBeGreaterThan(0);
        expect([...(scroll.page.scrollable ? ['the page'] : []), ...scroll.screen.map((scroller) => scroller.label)], label).toEqual(['MuiDialog-container']);
        expect(scroll.page.overflowY, label).toBe('hidden');
        expect(scroll.screen[0]?.overscroll, label).toBe('contain');
      }
    });

    it.each(CHOICE_VIEWS.map((view) => view.id))('%s: the page given back once the screen is gone — scrollable again, where it stood: reopened from the chip on a page scrolled a little and closed by its button; mandatory, closed by the first choice (D2)', (viewId) => {
      const closing = choiceClosings.get(viewId);
      if (!closing) throw new Error(`No closing of the choice screen at ${viewId}: ${String(failures.get(`choice-closing-${viewId}`) ?? failures.get(`choice-${viewId}`) ?? 'not run')}`);
      const { chip, mandatory } = closing;
      // The chip pressed where a reader can press it: the page scrolled, nothing drawn over the chip.
      expect({ clear: chip.clear, scrollY: chip.before.page.scrollY, scrollable: chip.before.page.scrollable }, `${viewId} before the chip`).toEqual({ clear: true, scrollY: SCROLLED_BEFORE_CHIP, scrollable: true });
      // Open: locked, where it stood.
      expect({ scrollable: chip.open.page.scrollable, scrollY: chip.open.page.scrollY }, `${viewId} from the chip, open`).toEqual({ scrollable: false, scrollY: SCROLLED_BEFORE_CHIP });
      expect(mandatory.open.page.scrollable, `${viewId} mandatory, open`).toBe(false);
      // Gone: the page scrolls again, from where it stood.
      const given = (measure: ScrollMeasure) => ({ overflowY: measure.page.overflowY, scrollable: measure.page.scrollable, scrollY: measure.page.scrollY, screen: measure.screen });
      expect(given(chip.closed), `${viewId} from the chip, closed`).toEqual({ overflowY: 'scroll', scrollable: true, scrollY: SCROLLED_BEFORE_CHIP, screen: [] });
      expect(given(mandatory.closed), `${viewId} mandatory, closed by the first choice`).toEqual({ overflowY: 'scroll', scrollable: true, scrollY: 0, screen: [] });
    });

    // The screen's own lock meets MUI's: the
    // Customize panel and the creation dialog lock the page themselves (they
    // do not pass `disableScrollLock`). Over the panel left open, the screen
    // must give the page back to the panel's lock — still locked — and the
    // panel, once closed, to the reader; from « Voir les formules », the page
    // comes back once the screen is gone. Where it stood, each time.
    it.each(CHOICE_VIEWS.map((view) => view.id))('%s: the two doors where another overlay holds the page — the Customize panel left open under the screen, and « Voir les formules » of a refused creation —: one scroll while the screen is open, the page given back where it stood once the last overlay is gone (D2)', (viewId) => {
      const closing = choiceClosings.get(viewId);
      if (!closing) throw new Error(`No closing of the choice screen at ${viewId}: ${String(failures.get(`choice-closing-${viewId}`) ?? failures.get(`choice-${viewId}`) ?? 'not run')}`);
      const { panel, create } = closing;
      const state = (measure: ScrollMeasure) => ({ overflowY: measure.page.overflowY, scrollable: measure.page.scrollable, scrollY: measure.page.scrollY, screen: measure.screen });
      const OPEN = { overflowY: 'hidden', scrollable: false, scrollY: SCROLLED_BEFORE_CHIP, screen: [{ label: 'MuiDialog-container', overscroll: 'contain' }] };
      const GIVEN_BACK = { overflowY: 'scroll', scrollable: true, scrollY: SCROLLED_BEFORE_CHIP, screen: [] };
      expect(state(panel.open), `${viewId} from the panel, open`).toEqual(OPEN);
      expect(state(panel.closed), `${viewId} from the panel, the screen gone, the panel still open`).toEqual({ ...OPEN, screen: [] });
      expect(state(panel.panelClosed), `${viewId} from the panel, the panel closed too`).toEqual(GIVEN_BACK);
      expect(state(create.open), `${viewId} from « Voir les formules », open`).toEqual(OPEN);
      expect(state(create.closed), `${viewId} from « Voir les formules », closed`).toEqual(GIVEN_BACK);
    });

    // SMA-448: the tone of a cell of
    // the comparison comes from its MEANING, never from its text. Read from
    // the text, « No limit » — the best value of its row — was drawn in the
    // muted tone of a « No », and the two languages looked different.
    it('colours the comparison by meaning, not by text: « No limit » / « Sans limite » in the tone of a yes, unlike a « No » / « Non »; a figure in neither (S3)', () => {
      const WORDS = {
        'en@1280': { yes: 'Yes', no: 'No', unlimited: 'No limit', figure: 'Up to 3' },
        'fr@1280': { yes: 'Oui', no: 'Non', unlimited: 'Sans limite', figure: 'Jusqu’à 3' },
      } as const;
      for (const [id, words] of Object.entries(WORDS)) {
        const screen = choiceOf(id, 'choice-change');
        const cell = (text: string) => screen.compareCells.find((candidate) => candidate.text === text) ?? { text, color: 'no such cell', weight: 'no such cell', tone: null };
        const [yes, no, unlimited, figure] = [cell(words.yes), cell(words.no), cell(words.unlimited), cell(words.figure)];
        expect({ color: unlimited.color, weight: unlimited.weight }, `${id}: ${JSON.stringify({ yes, no, unlimited })}`).toEqual({ color: yes.color, weight: yes.weight });
        expect(unlimited.color, `${id}: ${JSON.stringify({ no, unlimited })}`).not.toBe(no.color);
        expect(yes.color, `${id}: a yes and a no alike — ${JSON.stringify({ yes, no })}`).not.toBe(no.color);
        expect(figure.color, `${id}: ${JSON.stringify({ figure, yes })}`).not.toBe(yes.color);
        expect(figure.color, `${id}: ${JSON.stringify({ figure, no })}`).not.toBe(no.color);
      }
    });

    it('reads the same screen in French and in English at 1 280 px: the same tags, the same buttons live, box widths alike (language parity)', () => {
      for (const name of SCENE_NAMES) {
        const fr = choiceOf('fr@1280', name);
        const en = choiceOf('en@1280', name);
        expect(en.offers.map((offer) => [offer.tags, offer.button.disabled]), name).toEqual(fr.offers.map((offer) => [offer.tags, offer.button.disabled]));
        expect(en.rect.w, name).toBe(fr.rect.w);
      }
    });
  });

  // SMA-448, lot F3, step L7 — THE REFUSALS said on the real pages (R3-E1):
  // the creation's dialog, at the five widths; the planner's shape mode at
  // the Novice's limit and its save refused, at the desktop widths.
  describe('the refusals said on the real pages (SMA-448, lot F3, L7 — R3-E1)', () => {
    const refusalOf = (id: string) => {
      const measured = refusalCases.get(id);
      if (!measured) throw new Error(`No measurement for the creation refusals at ${id}: ${String(failures.get(`refusal-${id}`) ?? 'not run')}`);
      return measured;
    };
    const plannerOf = (id: string) => {
      const measured = plannerCases.get(id);
      if (!measured) throw new Error(`No measurement for the planner at ${id}: ${String(failures.get(`planner-${id}`) ?? 'not run')}`);
      return measured;
    };
    const clean = { overlaps: [], clipped: [], spills: [], beyondCard: 0 };
    const names = (dialog: DialogMeasure) => dialog.buttons.map((button) => button.text);

    it.each(REFUSAL_VIEWS.map((view) => view.id))('%s: a fourth garden refused — the creation dialog says the limit with its numbers and offers « Voir les formules », clean', (id) => {
      const { limit } = refusalOf(id);
      expect(limit.drawn, `${id}: the dialog measured before it is at rest`).toEqual(DRAWN_AT_REST);
      expect(defects(limit), id).toEqual(clean);
      expect(limit.ellipsized, id).toEqual([]);
      expect(limit.text, id).toMatch(/Novice/);
      expect(limit.text, id).toMatch(/3 jardins au plus/);
      expect(names(limit), id).toContain('Voir les formules');
      expect(limit.text, id).not.toMatch(/réessayer/i);
    });

    it.each(REFUSAL_VIEWS.map((view) => view.id))('%s: a session that expired on the creation — « Se reconnecter », never « réessayer », clean', (id) => {
      const { unauthorized } = refusalOf(id);
      expect(unauthorized.drawn, `${id}: the dialog measured before it is at rest`).toEqual(DRAWN_AT_REST);
      expect(defects(unauthorized), id).toEqual(clean);
      expect(unauthorized.text, id).toMatch(/Votre session a expiré/);
      expect(names(unauthorized), id).toContain('Se reconnecter');
      expect(names(unauthorized), id).not.toContain('Voir les formules');
      expect(unauthorized.text, id).not.toMatch(/réessayer/i);
    });

    it.each(PLANNER_VIEWS.map((view) => view.id))('%s: the planner at the Novice’s 20 × 20 — the four add buttons inert, the four remove buttons live, the note says the limit, whole and clear of the row', (id) => {
      const { limit } = plannerOf(id);
      expect(limit.fontLoaded, id).toBe(true);
      expect(limit.adds.map((button) => button.disabled), id).toEqual([true, true, true, true]);
      expect(limit.removes.map((button) => button.disabled), id).toEqual([false, false, false, false]);
      expect(limit.note, id).not.toBeNull();
      expect(limit.note!.text, id).toMatch(/Novice/);
      expect(limit.note!.text, id).toMatch(/20 × 20/);
      expect({ x: limit.note!.overflowX, y: limit.note!.overflowY }, id).toEqual({ x: 0, y: 0 });
      expect(limit.gap, id).toBeGreaterThanOrEqual(0);
    });

    it.each(PLANNER_VIEWS.map((view) => view.id))('%s: a plan the server refuses for its size — the toast says the formula, its limit and the size asked, with « Voir les formules », clean', (id) => {
      const { refused } = plannerOf(id);
      expect(refused.drawn, `${id}: the toast measured before it is at rest`).toEqual(DRAWN_AT_REST);
      expect(defects(refused), id).toEqual(clean);
      expect(refused.ellipsized, id).toEqual([]);
      expect(refused.text, id).toMatch(/Novice/);
      expect(refused.text, id).toMatch(/20 × 20/);
      expect(refused.text, id).toMatch(/20 × 21/);
      expect(names(refused), id).toContain('Voir les formules');
    });

    it.each(PLANNER_VIEWS.map((view) => view.id))('%s: a session that expired on the save — « Se reconnecter », clean', (id) => {
      const { unauthorized } = plannerOf(id);
      expect(unauthorized.drawn, `${id}: the toast measured before it is at rest`).toEqual(DRAWN_AT_REST);
      expect(defects(unauthorized), id).toEqual(clean);
      expect(unauthorized.text, id).toMatch(/Votre session a expiré/);
      expect(names(unauthorized), id).toContain('Se reconnecter');
    });
  });

  // SMA-477 — THE PLANNER'S TOAST OVER ITS UNSAVED-CHANGES BAR, on the real
  // page. Since R5 the toast is lifted above the bar by the bar's measured
  // height + 32 px, and from 600 px it was not: MUI's Snackbar re-sets its
  // root's `bottom` under `@media (min-width:600px)`, a rule emotion writes
  // AFTER the class's plain declarations, so the lift held on a phone only
  // and the toast lay 24 px from the bottom, over the bar. jsdom applies no
  // `@media` rule that carries a feature: the unit suite could not see it,
  // and cannot see its fix. Read here in the engine, in the state the
  // refusals' scenario already reaches — a plan modified, its save refused:
  // the bar up, the error staying — at 1 024 and 1 280 px, and at a phone's
  // true 360 px in the « Réglages » session of that width.
  describe('the planner’s toast over its unsaved-changes bar, on the real page (SMA-477)', () => {
    const toastOf = (id: string): ToastOverBarMeasure => {
      const measured = toastOverBarCases.get(id);
      if (!measured) throw new Error(`No measurement of the toast over the bar at ${id}: ${String(failures.get(`planner-toast-${id}`) ?? 'not run')}`);
      return measured;
    };
    /** What a failure says: the two boxes, and the `bottom` the engine computed. */
    const said = (id: string, { toast, bar, barOffsetHeight, bottom }: ToastOverBarMeasure) =>
      `${id}: toast ${JSON.stringify(toast)}, bar ${JSON.stringify(bar)} (offsetHeight ${barOffsetHeight}), computed bottom ${bottom}`;
    const DESKTOP = PLANNER_VIEWS.map((view) => view.id);

    it.each([TOAST_PHONE_VIEW, ...DESKTOP])('%s: the toast of a refused save ends above the bar — no overlap', (id) => {
      const measured = toastOf(id);
      // Two boxes that are drawn: an empty one would pass the comparison for nothing.
      expect(Math.min(measured.toast.h, measured.bar.h), said(id, measured)).toBeGreaterThan(0);
      expect(measured.toast.y + measured.toast.h, said(id, measured)).toBeLessThanOrEqual(measured.bar.y);
    });

    it.each(DESKTOP)('%s: the toast stays centred over the bar — MUI’s own `left: 50%` and transform, untouched', (id) => {
      const measured = toastOf(id);
      // Against the bar's middle, never the window's: a desktop keeps a 10 px
      // gutter for its scrollbar, and a fixed box is laid in what is left.
      const offCentre = measured.toast.x + measured.toast.w / 2 - (measured.bar.x + measured.bar.w / 2);
      expect(Math.abs(offCentre), said(id, measured)).toBeLessThanOrEqual(1);
    });

    it.each(DESKTOP)('%s: the engine computes the lift the page asks for — the bar’s measured height + 32 px', (id) => {
      const measured = toastOf(id);
      expect(measured.bottom, said(id, measured)).toBe(`${measured.barOffsetHeight + 32}px`);
    });
  });

  // THE PLANNER'S TOOLBAR, on the real page: the undo/redo/zoom cluster, the
  // shape pencil and the shape row, at the pre-flight's five widths and on the
  // two sides of ROOMY_DESKTOP_MIN_WIDTH, by day and by night, at rest and in
  // shape mode. jsdom lays nothing out: what shares a line, what overlaps,
  // what moves when the mode changes, what a real pointer meets and what the
  // focus does when a control turns inert are read here, in the engine.
  // Measured in this describe's hook, once the « Réglages » Chromes have
  // closed — no bound of its own.
  describe('the planner’s toolbar, on the real page: the undo/redo/zoom cluster, the shape pencil and the shape row', () => {
    const toolbarOf = (id: string, theme: string, mode: ToolbarMode = 'rest'): ToolbarMeasure => {
      const measured = toolbarCases.get(id)?.get(`${theme}-${mode}`);
      if (!measured) throw new Error(`No measurement of the toolbar at ${id} (${theme}, ${mode}): ${String(failures.get(`toolbar-${id}`) ?? 'not run')}`);
      return measured;
    };
    const ALL = TOOLBAR_VIEWS.map((view) => view.id);
    /** From 600 px the toolbar hosts the cluster; under it, the grid card's pill does. */
    const IN_TOOLBAR = TOOLBAR_VIEWS.filter((view) => view.width >= 600);
    /** The four readings of a view: by day and by night, at rest and in shape mode. */
    const EVERY = TOOLBAR_THEMES.flatMap((theme) => TOOLBAR_MODES.map((mode) => ({ theme, mode })));
    const names = (controls: ToolbarControl[]) => controls.map((control) => control.name);
    const TOOLBAR_ORDER = [fr.planner.toolbar.undo, fr.planner.toolbar.redo, fr.planner.toolbar.zoomOut, '100%', fr.planner.toolbar.zoomIn];
    const PILL_ORDER = [fr.planner.toolbar.undo, fr.planner.toolbar.redo, '100%', fr.planner.toolbar.zoomOut, fr.planner.toolbar.zoomIn];
    /** The `lg` breakpoint: from it up, the catalogue and the detail lane sit beside the grid. */
    const LG = createAppTheme('light').breakpoints.values.lg;
    /** The `sm` breakpoint: under it, the card's vertical steps are 10 px instead of 12. */
    const SM = createAppTheme('light').breakpoints.values.sm;
    /**
     * The views where the pencil's line leaves it room for its text — read on
     * the real page, at rest as in shape mode: at the three others the
     * pencil's line leaves it less than the pencil with its text needs.
     */
    const TEXT_SHOWN = new Set(['390x844', '768x1024', '1024x768', '1440x900']);
    /** The exposure row's height with the pencil 30 × 30 and no text: two lines on a phone, one at the six other widths. */
    const exposureHeightOf = (id: string) => (id === '390x844' ? 79.6 : 37.6);

    it('ran every width to its end, by day and by night, at rest and in shape mode, in Inter, at the viewport it claims', () => {
      for (const view of TOOLBAR_VIEWS) {
        for (const { theme, mode } of EVERY) {
          const measured = toolbarOf(view.id, theme, mode);
          expect(measured.viewport, `${view.id} ${theme} ${mode}`).toBe(view.width);
          expect(measured.fontLoaded, `${view.id} ${theme} ${mode}`).toBe(true);
          expect(measured.shapeMode, `${view.id} ${theme} ${mode}`).toBe(mode === 'shape');
        }
      }
    });

    it.each(IN_TOOLBAR.map((view) => view.id))('%s: the cluster reads undo, redo, zoom out, percentage, zoom in on one line, in the toolbar’s first row; the two arrows are 30 × 30', (id) => {
      const { cluster, pill, actions } = toolbarOf(id, 'light');
      expect(pill, id).toBeNull();
      expect(cluster, id).not.toBeNull();
      expect(names(cluster!.controls), id).toEqual(TOOLBAR_ORDER);
      expect(toolbarLines(cluster!.controls), id).toHaveLength(1);
      expect(outsideOf(actions, cluster!.controls), id).toEqual([]);
      expect(cluster!.controls.slice(0, 2).map(({ w, h }) => ({ w, h })), id).toEqual([{ w: 30, h: 30 }, { w: 30, h: 30 }]);
    });

    it.each(IN_TOOLBAR.map((view) => [view.id, view.width >= ROOMY_DESKTOP_MIN_WIDTH ? 2 : 4] as const))('%s: the five controls of the cluster are %d px apart', (id, gap) => {
      expect(gapsBetween(toolbarOf(id, 'light').cluster!.controls), id).toEqual([gap, gap, gap, gap]);
    });

    it('1440x900: the first row is one line — the cluster on the line of the four mode buttons', () => {
      const { actions } = toolbarOf('1440x900', 'light');
      const lines = toolbarLines(actions.controls);
      expect(lines.map((line) => names(line)), JSON.stringify(actions)).toEqual([
        [fr.planner.modes.selection, fr.planner.modes.place, fr.planner.modes.infrastructure, fr.planner.modes.soils, ...TOOLBAR_ORDER],
      ]);
    });

    it('390x844: the pill reads undo, redo, percentage, zoom out, zoom in on one line, 4 px apart; it lies inside the grid card and ends 8 px left of the compass', () => {
      const { cluster, pill, gridCard, compass } = toolbarOf('390x844', 'light');
      expect(cluster).toBeNull();
      expect(pill).not.toBeNull();
      expect(names(pill!.controls)).toEqual(PILL_ORDER);
      expect(toolbarLines(pill!.controls)).toHaveLength(1);
      expect(gapsBetween(pill!.controls)).toEqual([4, 4, 4, 4]);
      expect(outsideOf(pill!, pill!.controls)).toEqual([]);
      expect(pill!.x, JSON.stringify({ pill, gridCard })).toBeGreaterThanOrEqual(gridCard.x);
      expect(pill!.x + pill!.w, JSON.stringify({ pill, gridCard })).toBeLessThanOrEqual(gridCard.x + gridCard.w);
      expect(Math.round((compass.x - (pill!.x + pill!.w)) * 10) / 10, JSON.stringify({ pill, compass })).toBe(8);
    });

    it.each(ALL)('%s: the pencil is 30 px high and ends the last line of the exposure row, its right edge on the row’s — at rest and in shape mode, by day and by night', (id) => {
      for (const { theme, mode } of EVERY) {
        const { exposure, pencil } = toolbarOf(id, theme, mode);
        const said = `${id} ${theme} ${mode}: ${JSON.stringify({ exposure, pencil })}`;
        expect(pencil.name, said).toBe(fr.planner.shapeEditMode);
        expect(pencil.h, said).toBe(30);
        const lines = toolbarLines(exposure.controls);
        const last = lines[lines.length - 1]!;
        expect(last[last.length - 1]!.name, said).toBe(fr.planner.shapeEditMode);
        expect(Math.abs(pencil.x + pencil.w - (exposure.x + exposure.w)), said).toBeLessThanOrEqual(0.5);
      }
    });

    it.each(ALL.map((id) => [id, TEXT_SHOWN.has(id) ? 'shows' : 'does not show'] as const))('%s: the pencil %s its text « Modifier » — where it does, after its icon, inside the pencil, the pencil inside its slot; where it does not, the pencil is 30 × 30 — at rest and in shape mode, by day and by night', (id, shows) => {
      for (const { theme, mode } of EVERY) {
        const { pencil, pencilSlot, pencilText } = toolbarOf(id, theme, mode);
        const said = `${id} ${theme} ${mode}: ${JSON.stringify({ pencil, pencilSlot, pencilText })}`;
        expect(pencilSlot, said).not.toBeNull();
        expect(pencilText, said).not.toBeNull();
        expect(pencilText!.text, said).toBe(fr.planner.toolbar.editShape);
        if (shows === 'shows') {
          expect(pencilText!.display, said).not.toBe('none');
          // The icon is the pencil's first 25 px: its 5 px of padding, then 20.
          expect(pencilText!.x, said).toBeGreaterThanOrEqual(pencil.x + 25);
          expect(pencilText!.x + pencilText!.w, said).toBeLessThanOrEqual(pencil.x + pencil.w);
          expect(pencil.x, said).toBeGreaterThanOrEqual(pencilSlot!.x - 0.5);
        } else {
          expect(pencilText!.display, said).toBe('none');
          expect({ w: pencil.w, h: pencil.h }, said).toEqual({ w: 30, h: 30 });
        }
      }
    });

    it.each(ALL.map((id) => [id, exposureHeightOf(id)] as const))('%s: the exposure row is %s px high, as with the pencil alone, 30 × 30: the text adds no line — at rest and in shape mode, by day and by night', (id, height) => {
      for (const { theme, mode } of EVERY) {
        const { exposure } = toolbarOf(id, theme, mode);
        // Boxes are read to a tenth of a pixel.
        expect(Math.abs(exposure.h - height), `${id} ${theme} ${mode}: ${JSON.stringify(exposure)}`).toBeLessThanOrEqual(0.1);
      }
    });

    it.each(ALL.map((id) => [id, id === '390x844' ? 2 : 1] as const))('%s: the exposure row holds its seven controls and the pencil on %d line(s) — at rest and in shape mode, by day and by night', (id, count) => {
      for (const { theme, mode } of EVERY) {
        const { exposure } = toolbarOf(id, theme, mode);
        expect(exposure.controls, `${id} ${theme} ${mode}`).toHaveLength(8);
        expect(toolbarLines(exposure.controls).map((line) => names(line)), `${id} ${theme} ${mode}`).toHaveLength(count);
      }
    });

    it.each(TOOLBAR_VIEWS.map((view) => [view.id, view.width >= LG && view.width < ROOMY_DESKTOP_MIN_WIDTH ? '8px' : '16px'] as const))('%s: the groups of the exposure row are %s apart', (id, gap) => {
      for (const { theme, mode } of EVERY) expect(toolbarOf(id, theme, mode).exposureGap, `${id} ${theme} ${mode}`).toBe(gap);
    });

    it.each(ALL)('%s: at rest the pencil says not pressed and has no fill, its icon and its text in the colour of the toolbar’s icons; in shape mode it says pressed, filled with the theme’s `--prim`, its icon and its text white — by day and by night', (id) => {
      for (const theme of TOOLBAR_THEMES) {
        const rest = toolbarOf(id, theme, 'rest');
        const shape = toolbarOf(id, theme, 'shape');
        // The icon is drawn in the pencil's colour (`currentColor`).
        expect({ pressed: rest.pencil.pressed, background: rest.pencil.background, color: rest.pencil.color, text: rest.pencilText?.color }, `${id} ${theme}`).toEqual({
          pressed: 'false',
          background: 'rgba(0, 0, 0, 0)',
          color: rest.iconColour,
          text: rest.iconColour,
        });
        expect({ pressed: shape.pencil.pressed, background: shape.pencil.background, color: shape.pencil.color, text: shape.pencilText?.color }, `${id} ${theme}`).toEqual({
          pressed: 'true',
          background: `rgb(${hex(getPlannerTokens(theme).prim).join(', ')})`,
          color: 'rgb(255, 255, 255)',
          text: 'rgb(255, 255, 255)',
        });
      }
    });

    it.each(ALL)('%s: entering shape mode moves neither the pencil nor the two rows: the pencil’s box and the top and height of the rows « actions » and « exposure » are those of rest — by day and by night', (id) => {
      const still = ({ pencil, actions, exposure }: ToolbarMeasure) => ({
        pencil: { x: pencil.x, y: pencil.y, w: pencil.w, h: pencil.h },
        actions: { y: actions.y, h: actions.h },
        exposure: { y: exposure.y, h: exposure.h },
      });
      for (const theme of TOOLBAR_THEMES) {
        const rest = still(toolbarOf(id, theme, 'rest'));
        const shape = still(toolbarOf(id, theme, 'shape'));
        expect(shape, `${id} ${theme}: at rest ${JSON.stringify(rest)} ; in shape mode ${JSON.stringify(shape)}`).toEqual(rest);
      }
    });

    it.each(TOOLBAR_VIEWS.map((view) => [view.id, view.width < SM ? 10 : 12] as const))('%s: in shape mode the card’s last row holds « Tout sélectionner » then « Tout désélectionner » on one line, 8 px apart, %d px under the exposure row, its right edge on that row’s and the second button’s on the pencil’s; at rest the card holds no such row — by day and by night', (id, step) => {
      for (const theme of TOOLBAR_THEMES) {
        expect(toolbarOf(id, theme, 'rest').shape, `${id} ${theme} at rest`).toBeNull();
        const { shape, exposure, pencil } = toolbarOf(id, theme, 'shape');
        const said = `${id} ${theme}: ${JSON.stringify({ shape, exposure, pencil })}`;
        expect(shape, said).not.toBeNull();
        expect(shape!.last, said).toBe(true);
        expect(names(shape!.controls), said).toEqual([fr.planner.shape.selectAll, fr.planner.shape.deselectAll]);
        expect(toolbarLines(shape!.controls), said).toHaveLength(1);
        // Boxes are read to a tenth of a pixel: a gap or a step computed from three such values is known to ±0.1 px.
        expect(Math.abs(gapsBetween(shape!.controls)[0]! - 8), said).toBeLessThanOrEqual(0.1);
        expect(Math.abs(shape!.y - (exposure.y + exposure.h) - step), said).toBeLessThanOrEqual(0.1);
        expect(Math.abs(shape!.x + shape!.w - (exposure.x + exposure.w)), said).toBeLessThanOrEqual(0.5);
        const second = shape!.controls[1]!;
        expect(Math.abs(second.x + second.w - (pencil.x + pencil.w)), said).toBeLessThanOrEqual(0.5);
      }
    });

    it.each(ALL)('%s: under a real pointer, a click at the pencil’s centre enters shape mode, and a second click at the same point, not read again, leaves it — by day', (id) => {
      const clicks = pencilClicks.get(id);
      if (!clicks) throw new Error(`No reading of the two clicks at ${id}: ${String(failures.get(`toolbar-pointer-${id}`) ?? failures.get(`toolbar-${id}`) ?? 'not run')}`);
      expect({ first: clicks.first, second: clicks.second }, JSON.stringify(clicks)).toEqual({ first: 'true', second: 'false' });
    });

    it.each(ALL)('%s: no two controls of the toolbar overlap, none reaches outside the card, and the page is no wider than its viewport — at rest and in shape mode, by day and by night', (id) => {
      for (const { theme, mode } of EVERY) {
        const { actions, exposure, shape, card, pageWidth, viewport } = toolbarOf(id, theme, mode);
        const controls = [...actions.controls, ...exposure.controls, ...(shape?.controls ?? [])];
        const said = `${id} ${theme} ${mode}`;
        // The rows hold what the comparisons below read: the four mode buttons, the exposure row's eight controls — and, in shape mode, the shape row's two « select all » buttons.
        expect(actions.controls.length, said).toBeGreaterThanOrEqual(4);
        expect(exposure.controls, said).toHaveLength(8);
        expect(shape?.controls ?? [], said).toHaveLength(mode === 'shape' ? 2 : 0);
        expect(toolbarOverlaps(controls), said).toEqual([]);
        expect(outsideOf(card, controls), said).toEqual([]);
        expect(pageWidth, said).toBeLessThanOrEqual(viewport);
      }
    });

    it.each(ALL)('%s: the night draws the boxes of the day, at rest and in shape mode', (id) => {
      // The colours follow the theme — the pencil's two, its text's and the icons': read by the test above, left out here.
      const boxes = (measured: ToolbarMeasure) => ({
        ...measured,
        pencil: { ...measured.pencil, background: '', color: '' },
        pencilText: measured.pencilText && { ...measured.pencilText, color: '' },
        iconColour: '',
      });
      for (const mode of TOOLBAR_MODES) expect(boxes(toolbarOf(id, 'dark', mode)), `${id} ${mode}`).toEqual(boxes(toolbarOf(id, 'light', mode)));
    });

    it.each(ALL)('%s: under the real pointer the pencil’s tooltip shows « Modifier la forme du jardin », and the pencil takes it as its description, its name unchanged — by day and by night', (id) => {
      for (const theme of TOOLBAR_THEMES) {
        const tip = pencilTooltips.get(`${id}-${theme}`);
        if (!tip) throw new Error(`No reading of the pencil's tooltip at ${id} (${theme}): ${String(failures.get(`toolbar-tooltip-${id}-${theme}`) ?? failures.get(`toolbar-${id}`) ?? 'not run')}`);
        expect({ text: tip.text, describedBy: tip.describedBy, name: tip.name }, `${id} ${theme}`).toEqual({
          text: fr.planner.toolbar.editShapeTooltip,
          describedBy: true,
          name: fr.planner.shapeEditMode,
        });
      }
    });

    it(`${TOOLBAR_FOCUS_VIEW}: the real Tab key brought onto the pencil shows its tooltip too, the pencil’s description, its name unchanged`, () => {
      if (!pencilFocusTooltip) throw new Error(`No reading of the pencil's tooltip under the keyboard's focus: ${String(failures.get(`toolbar-pencil-focus-${TOOLBAR_FOCUS_VIEW}`) ?? failures.get(`toolbar-${TOOLBAR_FOCUS_VIEW}`) ?? 'not run')}`);
      expect(pencilFocusTooltip).toEqual({ text: fr.planner.toolbar.editShapeTooltip, describedBy: true, name: fr.planner.shapeEditMode, focused: true });
    });

    it(`${TOOLBAR_FOCUS_VIEW}: the redo that empties the future leaves the focus on the arrow, which says aria-disabled`, () => {
      if (!redoFocus) throw new Error(`No reading of the redo's focus: ${String(failures.get(`toolbar-focus-${TOOLBAR_FOCUS_VIEW}`) ?? failures.get(`toolbar-${TOOLBAR_FOCUS_VIEW}`) ?? 'not run')}`);
      expect(redoFocus).toEqual({ active: fr.planner.toolbar.redo, ariaDisabled: 'true' });
    });

    it(`${TOOLBAR_FOCUS_VIEW}: the undo that empties the history leaves the focus on the arrow, which says aria-disabled; the real Tab key then takes it to the redo arrow`, () => {
      if (!undoFocus) throw new Error(`No reading of the undo's focus: ${String(failures.get(`toolbar-undo-focus-${TOOLBAR_FOCUS_VIEW}`) ?? failures.get(`toolbar-${TOOLBAR_FOCUS_VIEW}`) ?? 'not run')}`);
      expect(undoFocus).toEqual({ active: fr.planner.toolbar.undo, ariaDisabled: 'true', afterTab: fr.planner.toolbar.redo });
    });

    /** The house's focus ring: a solid 2 px outline in the theme's primary colour, 2 px off the control. */
    const RING = { style: 'solid', width: '2px', color: `rgb(${hex(createAppTheme('light').palette.primary.main).join(', ')})`, offset: '2px' };
    const ringsOf = () => {
      if (!focusRings) throw new Error(`No reading of the arrows' focus ring: ${String(failures.get(`toolbar-focus-ring-${TOOLBAR_FOCUS_VIEW}`) ?? failures.get(`toolbar-${TOOLBAR_FOCUS_VIEW}`) ?? 'not run')}`);
      return focusRings;
    };

    it(`${TOOLBAR_FOCUS_VIEW}: the real Tab key brought onto an inert arrow draws a solid 2 px outline in the primary colour, 2 px off it — on the undo arrow, then on the redo arrow`, () => {
      const { inertUndo, inertRedo } = ringsOf();
      expect(inertUndo).toEqual({ active: fr.planner.toolbar.undo, ariaDisabled: 'true', outline: RING });
      expect(inertRedo).toEqual({ active: fr.planner.toolbar.redo, ariaDisabled: 'true', outline: RING });
    });

    it(`${TOOLBAR_FOCUS_VIEW}: the undo made at the keyboard that empties the history leaves that outline on the undo arrow, which says aria-disabled`, () => {
      expect(ringsOf().afterKeyboardUndo).toEqual({ active: fr.planner.toolbar.undo, ariaDisabled: 'true', outline: RING });
    });
  });

  // SMA-454 — THE CITY OF A GARDEN IN « RÉGLAGES », on the planner's page:
  // the dialog its « Réglages » button opens, by day and by night, in French
  // and in English, at the five widths — its LOCATION section once the place
  // the garden reads has landed, then the dashboard's location dialog opened
  // from it at the keyboard, over « Réglages », and Escape. « Réglages »
  // scrolls by design on every viewport (its paper is shorter than its
  // content): what lies below its fold is the scroll, not a cut — so the
  // dialog is held to what is true of it whole, and the section to its own
  // facts. Measured in this describe's hook, once the refusals' Chromes have
  // closed — no bound of its own.
  describe('the city of a garden in « Réglages », on the planner’s page (SMA-454)', () => {
    const runOf = (viewId: string, caseId: string): PlannerLocationRun => {
      const measured = plannerLocationCases.get(viewId)?.get(caseId);
      if (!measured) throw new Error(`No measurement of « Réglages » ${caseId} at ${viewId}: ${String(failures.get(`planner-location-${viewId}`) ?? 'not run')}`);
      return measured;
    };
    const caseOf = (id: string) => PLANNER_LOCATION_CASES.find((candidate) => candidate.id === id)!;
    const VIEW_IDS = PLANNER_LOCATION_VIEWS.map((view) => view.id);
    const CASE_IDS = PLANNER_LOCATION_CASES.map((locationCase) => locationCase.id);
    const clean = { overlaps: [], clipped: [], spills: [], beyondCard: 0 };
    const WORDS = {
      fr: { label: 'LOCALISATION', place: 'Lieu actuel : Écully', door: 'Modifier la localisation', title: 'Localiser Terrasse' },
      en: { label: 'LOCATION', place: 'Current place: Écully', door: 'Change the location', title: 'Locate Terrasse' },
    } as const;
    /** A text's ratio on the paper painted behind it — a paper with a veil is reported beside. */
    const ratioOf = (color: string, paper: string) => {
      const ground = resolveColor(paper, [255, 255, 255]);
      const ink = ground && resolveColor(color, ground);
      return ground && ink ? Math.floor(contrast(ink, ground) * 100) / 100 : 0;
    };
    /**
     * What the section must be free of — the SAME checks for every case and
     * for the probes: a text cut sideways or out of the paper, the paper
     * scrolling sideways or veiled, a text under 4.5:1 on it.
     */
    const sectionFaults = (section: LocationSectionMeasure): string[] => {
      const faults: string[] = [];
      const { paper } = section;
      const inside = (box: LocationBox) => box.x >= paper.box.x - 0.5 && box.x + box.w <= paper.box.x + paper.box.w + 0.5;
      for (const [name, text] of [['line', section.line], ['door', section.door]] as const) {
        if (text.overflowX > 0) faults.push(`the ${name} « ${text.text} » cut sideways by ${text.overflowX} px`);
        if (!inside(text.box)) faults.push(`the ${name} at ${JSON.stringify(text.box)}, out of the paper at ${JSON.stringify(paper.box)}`);
        const ratio = ratioOf(text.color, paper.background);
        if (ratio < 4.5) faults.push(`the ${name} ${text.color} on ${paper.background}: ${ratio}:1`);
      }
      if (!inside(section.section)) faults.push(`the section at ${JSON.stringify(section.section)}, out of the paper at ${JSON.stringify(paper.box)}`);
      if (paper.overflowX > 0) faults.push(`the paper scrolls sideways by ${paper.overflowX} px`);
      if (paper.backgroundImage !== 'none') faults.push(`a veil over the paper: ${paper.backgroundImage}`);
      return faults;
    };
    /**
     * What the location dialog over « Réglages » must be free of — the SAME
     * checks for every case and for the probe: not two dialogs, not on top,
     * « Réglages » still heard under it, the focus outside it, another title;
     * and, once it is closed, the focus not back on the door.
     */
    const stackFaults = (stack: LocationStackMeasure, focusBack: boolean, title: string): string[] => [
      ...(stack.dialogs !== 2 ? [`${stack.dialogs} dialog(s) on the page`] : []),
      ...(!stack.locationOnTop ? ['the location dialog is not on top'] : []),
      ...(!stack.settingsHidden ? ['« Réglages » is not hidden from assistive technology under the dialog'] : []),
      ...(!stack.focusInside ? ['the focus is not in the location dialog'] : []),
      ...(stack.title !== title ? [`the title says « ${stack.title} », not « ${title} »`] : []),
      ...(!focusBack ? ['the focus is not back on the door once the dialog is closed'] : []),
    ];

    it('ran every width to its end: four cases each — by day and by night, in French and in English —, twenty in all, in Inter, at the viewport they claim', () => {
      expect([...failures.entries()].filter(([id]) => id.startsWith('planner-location-')).map(([id, reason]) => `${id}: ${String(reason)}`)).toEqual([]);
      for (const view of PLANNER_LOCATION_VIEWS) {
        expect([...(plannerLocationCases.get(view.id)?.keys() ?? [])], view.id).toEqual(CASE_IDS);
        for (const id of CASE_IDS) {
          const run = runOf(view.id, id);
          expect(run.section.viewport, `${view.id} ${id}`).toBe(view.width);
          expect(run.settings.fontLoaded, `${view.id} ${id}: Inter not loaded`).toBe(true);
          expect(run.dialog.fontLoaded, `${view.id} ${id}: Inter not loaded`).toBe(true);
          expect(run.settings.drawn, `${view.id} ${id}: « Réglages » measured before it is at rest`).toEqual(DRAWN_AT_REST);
          expect(run.dialog.drawn, `${view.id} ${id}: the location dialog measured before it is at rest`).toEqual(DRAWN_AT_REST);
        }
      }
    });

    it.each(VIEW_IDS)('%s: « Réglages » carries LOCATION — the place the garden reads, and the door —, its texts whole and inside the paper, each at 4.5:1 or more on it by day and by night; nothing scrolls sideways', (viewId) => {
      for (const id of CASE_IDS) {
        const { section } = runOf(viewId, id);
        const said = WORDS[caseOf(id).lang];
        const label = `${viewId} ${id}`;
        expect({ label: section.label, line: section.line.text, door: section.door.text }, label).toEqual({ label: said.label, line: said.place, door: said.door });
        expect(sectionFaults(section), label).toEqual([]);
      }
    });

    it.each(VIEW_IDS)('%s: « Réglages » as one card — nothing overlapping, spilled nor ellipsized, the LOCATION section in it', (viewId) => {
      for (const id of CASE_IDS) {
        const { settings } = runOf(viewId, id);
        const found = defects(settings);
        expect({ overlaps: found.overlaps, spills: found.spills, ellipsized: settings.ellipsized.map((cut) => cut.text) }, `${viewId} ${id}`).toEqual({ overlaps: [], spills: [], ellipsized: [] });
        expect(settings.text, `${viewId} ${id}`).toContain(WORDS[caseOf(id).lang].door);
      }
    });

    it.each(VIEW_IDS)('%s: the door, at the keyboard, opens THE location dialog over « Réglages » — its title and the place, clean, « Réglages » hidden under it, the focus in it —; Escape closes it, and the focus is back on the door', (viewId) => {
      for (const id of CASE_IDS) {
        const { dialog, stack, focusBack } = runOf(viewId, id);
        const said = WORDS[caseOf(id).lang];
        const label = `${viewId} ${id}`;
        expect(stackFaults(stack, focusBack, said.title), label).toEqual([]);
        expect(dialog.text, label).toContain(said.place);
        expect(defects(dialog), label).toEqual(clean);
        expect(dialog.hardClipped, label).toBe(0);
        expect(dialog.ellipsized, label).toEqual([]);
      }
    });

    describe('the probes — the same checks see a section broken on purpose (SMA-446)', () => {
      const probe = (name: string) => {
        const measured = plannerLocationProbes.get(name);
        if (!measured) throw new Error(`No measurement for the probe ${name}: ${String(failures.get('planner-location-1280x800') ?? 'not run')}`);
        return measured;
      };

      it('the line painted in the paper’s own colour: reported, at 1:1', () => {
        expect(sectionFaults(probe('location-unreadable')).filter((fault) => fault.startsWith('the line'))).toEqual([
          'the line rgb(255, 255, 255) on rgb(255, 255, 255): 1:1',
        ]);
      });

      it('the door squeezed under its words: reported, cut sideways', () => {
        expect(sectionFaults(probe('location-squeezed')).some((fault) => fault.startsWith('the door « Modifier la localisation » cut sideways by'))).toBe(true);
      });

      it('« Réglages » left visible to assistive technology under the dialog, then the focus put elsewhere once it is closed: both reported', () => {
        if (!plannerLocationStackProbe) throw new Error(`No measurement for the stack probe: ${String(failures.get('planner-location-1280x800') ?? 'not run')}`);
        const { stack, focusBack } = plannerLocationStackProbe;
        expect(stackFaults(stack, focusBack, 'Localiser Terrasse')).toEqual([
          '« Réglages » is not hidden from assistive technology under the dialog',
          'the focus is not back on the door once the dialog is closed',
        ]);
      });
    });

    // Fix round 1, R2 (Alexandre's decision: the city was not offered at the
    // creation of a garden) — THE FIRST SETUP of a garden without a plan, on
    // the same page: the same section, its door to the same dialog, measured
    // by the same means and held to the same checks, by day and by night, in
    // French and in English, at the five widths. Measured in the same Chrome
    // as « Réglages », after it — no bound of its own.
    describe('at the first setup of a garden too (SMA-454, fix round 1, R2)', () => {
      const setupOf = (viewId: string, caseId: string): PlannerLocationRun => {
        const measured = plannerSetupCases.get(viewId)?.get(caseId);
        if (!measured) throw new Error(`No measurement of the first setup ${caseId} at ${viewId}: ${String(failures.get(`planner-setup-${viewId}`) ?? failures.get(`planner-location-${viewId}`) ?? 'not run')}`);
        return measured;
      };
      const DANGER = ['Supprimer ce jardin', 'Delete this garden'];
      /** The dialog measured is the first setup — no plan drawn behind it, no danger zone in it: the SAME check for every case and for the control. */
      const firstSetupFaults = (run: PlannerLocationRun): string[] => [
        ...(run.grid ? ['a plan is drawn behind the dialog: not the first setup'] : []),
        ...run.settings.buttons.filter((button) => DANGER.includes(button.text)).map((button) => `the danger zone in the dialog: « ${button.text} »`),
      ];

      it('ran every width to its end: four cases each — by day and by night, in French and in English —, twenty in all, in Inter, at the viewport they claim', () => {
        expect([...failures.entries()].filter(([id]) => id.startsWith('planner-setup-')).map(([id, reason]) => `${id}: ${String(reason)}`)).toEqual([]);
        for (const view of PLANNER_LOCATION_VIEWS) {
          expect([...(plannerSetupCases.get(view.id)?.keys() ?? [])], view.id).toEqual(CASE_IDS);
          for (const id of CASE_IDS) {
            const run = setupOf(view.id, id);
            expect(run.section.viewport, `${view.id} ${id}`).toBe(view.width);
            expect(run.settings.fontLoaded, `${view.id} ${id}: Inter not loaded`).toBe(true);
            expect(run.dialog.fontLoaded, `${view.id} ${id}: Inter not loaded`).toBe(true);
            expect(run.settings.drawn, `${view.id} ${id}: the first setup measured before it is at rest`).toEqual(DRAWN_AT_REST);
            expect(run.dialog.drawn, `${view.id} ${id}: the location dialog measured before it is at rest`).toEqual(DRAWN_AT_REST);
          }
        }
      });

      it.each(VIEW_IDS)('%s: the first setup — no plan behind it, no danger zone — carries LOCATION: the place the garden reads and the door, its texts whole and inside the paper, each at 4.5:1 or more on it by day and by night; nothing scrolls sideways', (viewId) => {
        for (const id of CASE_IDS) {
          const run = setupOf(viewId, id);
          const said = WORDS[caseOf(id).lang];
          const label = `${viewId} ${id}`;
          expect(firstSetupFaults(run), label).toEqual([]);
          expect({ label: run.section.label, line: run.section.line.text, door: run.section.door.text }, label).toEqual({ label: said.label, line: said.place, door: said.door });
          expect(sectionFaults(run.section), label).toEqual([]);
        }
      });

      it.each(VIEW_IDS)('%s: the first setup as one card — nothing overlapping, spilled nor ellipsized, the LOCATION section in it', (viewId) => {
        for (const id of CASE_IDS) {
          const { settings } = setupOf(viewId, id);
          const found = defects(settings);
          expect({ overlaps: found.overlaps, spills: found.spills, ellipsized: settings.ellipsized.map((cut) => cut.text) }, `${viewId} ${id}`).toEqual({ overlaps: [], spills: [], ellipsized: [] });
          expect(settings.text, `${viewId} ${id}`).toContain(WORDS[caseOf(id).lang].door);
        }
      });

      it.each(VIEW_IDS)('%s: the door, at the keyboard, opens THE location dialog over the first setup — its title and the place, clean, the first setup hidden under it, the focus in it —; Escape closes it, and the focus is back on the door', (viewId) => {
        for (const id of CASE_IDS) {
          const { dialog, stack, focusBack } = setupOf(viewId, id);
          const said = WORDS[caseOf(id).lang];
          const label = `${viewId} ${id}`;
          expect(stackFaults(stack, focusBack, said.title), label).toEqual([]);
          expect(dialog.text, label).toContain(said.place);
          expect(defects(dialog), label).toEqual(clean);
          expect(dialog.hardClipped, label).toBe(0);
          expect(dialog.ellipsized, label).toEqual([]);
        }
      });

      it('the control — the same check sees « Réglages » where the first setup should be: the plan behind it and its danger zone, both reported', () => {
        expect(firstSetupFaults(runOf('1280x800', 'light/fr'))).toEqual([
          'a plan is drawn behind the dialog: not the first setup',
          'the danger zone in the dialog: « Supprimer ce jardin »',
        ]);
      });
    });
  });

  describe('the probes — the same checks see a page broken on purpose (SMA-446)', () => {
    const probe = (name: string) => {
      const measured = viewOf('360x780').probes[name];
      if (!measured) throw new Error(`No measurement for the probe ${name}`);
      return measured;
    };

    it('a bar pinned at 40 px, over the navbar: reported', () => {
      expect(placedFaults(probe('bar-top-40'), BAR_HEIGHT)).toEqual([
        'the bar’s top at 40, the navbar’s bottom at 56',
        'the bar overlaps the navbar by 16 px',
      ]);
    });

    it('« Personnaliser » wider than its half: reported', () => {
      expect(textFaults(probe('wide-label'))).not.toEqual([]);
    });

    it('a save region born filled, in place of the one that was there: reported', () => {
      expect(sameRegionFaults(probe('filled-region'), 'Enregistrement…')).toEqual([
        'the region is not the node that was there before any gesture',
      ]);
    });

    it('a toggle unmounted at the key: reported — the focus falls to the body', () => {
      expect(focusFaults(probe('unmount-toggle'), 'bar-toggle')).toEqual(['the focus fell to the body']);
    });
  });
});

// ── The Weather widget by formula, on the real page (SMA-448, lot F4, W5) ──

/** The five widths of the brief — 360, 390, 600, 1 024, 1 280 — for the Weather widget by formula. */
const WEATHER_VIEWS: PageView[] = [
  { id: '360x780', width: 360, height: 780, mobile: true },
  { id: '390x844', width: 390, height: 844, mobile: true },
  { id: '600x1024', width: 600, height: 1024, mobile: true },
  { id: '1024x768', width: 1024, height: 768, mobile: true },
  { id: '1280x800', width: 1280, height: 800, mobile: false },
];

interface WeatherCase {
  id: string;
  level: DashboardLevel;
  size: DashboardSize;
  kind: WeatherCityScene;
}

/** Each formula that has the widget, at each size its served capabilities permit, with each set of cities. */
const WEATHER_CASES: WeatherCase[] = (['gardener', 'expert'] as const).flatMap((level) =>
  (sizesFor('weather', capabilitiesFor(level)) ?? []).flatMap((size) =>
    WEATHER_CITY_SCENES.map((kind) => ({ id: `${level}/${size}/${kind}`, level, size, kind }))
  )
);

/** The Weather widget, by viewport then by case. */
const weatherCases = new Map<string, Map<string, WeatherMeasure>>();
const weatherFailures = new Map<string, unknown>();
let weatherOutDir = '';

/** Every case of one viewport, in one Chrome. */
async function runWeatherView(view: PageView): Promise<Map<string, WeatherMeasure>> {
  const session = await openPage(CHROME!, weatherOutDir, { label: `weather-${view.id}`, width: view.width, height: view.height, mobile: view.mobile });
  try {
    const byCase = new Map<string, WeatherMeasure>();
    for (const weatherCase of WEATHER_CASES) {
      await session.navigate(`level=${weatherCase.level}&theme=light&lang=fr&weather=${weatherCase.kind}&wsize=${weatherCase.size}`);
      byCase.set(weatherCase.id, await session.evaluate<WeatherMeasure>('window.__page.measureWeather()'));
    }
    return byCase;
  } finally {
    await session.close();
  }
}

/** The Gardens widget in the Full width, by viewport then by case — `<kind>/rest`, and `<kind>/unfolded` where the foot offered it (SMA-448, lot F5-b, W4). */
const gardensCases = new Map<string, Map<string, GardensMeasure>>();

/** The page at the Expert preset, as served — its grid's cells, by viewport (SMA-437, lot V3-08, S5). */
const presetGrids = new Map<string, PageGridMeasure>();

/**
 * Every Gardens case of one viewport, in one Chrome: each list at rest, then
 * unfolded where « + N autres jardins » stands — and, in the same Chrome, the
 * page at the Expert preset as served, its grid read cell by cell (SMA-437,
 * lot V3-08, S5).
 */
async function runGardensView(view: PageView): Promise<Map<string, GardensMeasure>> {
  const session = await openPage(CHROME!, weatherOutDir, { label: `gardens-${view.id}`, width: view.width, height: view.height, mobile: view.mobile });
  try {
    const byCase = new Map<string, GardensMeasure>();
    for (const kind of GARDENS_LIST_KINDS) {
      await session.navigate(`level=expert&theme=light&lang=fr&gsize=wide&gardens=${kind}`);
      byCase.set(`${kind}/rest`, await session.evaluate<GardensMeasure>('window.__page.measureGardens()'));
      if (await session.evaluate<boolean>('window.__page.unfoldGardens()')) {
        byCase.set(`${kind}/unfolded`, await session.evaluate<GardensMeasure>('window.__page.measureGardens()'));
      }
    }
    await session.navigate('level=expert&theme=light&lang=fr');
    presetGrids.set(view.id, await session.evaluate<PageGridMeasure>('window.__page.measureGrid()'));
    return byCase;
  } finally {
    await session.close();
  }
}

const gardensOf = (viewId: string, caseId: string): GardensMeasure => {
  const measured = gardensCases.get(viewId)?.get(caseId);
  if (!measured) throw new Error(`No measurement for the Gardens case ${caseId} at ${viewId}`);
  return measured;
};

const weatherOf = (viewId: string, caseId: string): WeatherMeasure => {
  const measured = weatherCases.get(viewId)?.get(caseId);
  if (!measured) throw new Error(`No measurement for the Weather case ${caseId} at ${viewId}`);
  return measured;
};

/** The grid's width at a viewport: the page's 1 200 px cap less its 24 px sides, or the viewport less its 16 px sides on a phone. */
const weatherGridWidth = (vw: number) => (vw < 600 ? vw - 32 : Math.min(vw, 1200) - 48);

/** The width a size takes at a viewport: a phone's one column; two columns from 600, four from 1 200 (a Small takes one, the others all). */
const widthOfSize = (vw: number, size: DashboardSize) => {
  const grid = weatherGridWidth(vw);
  if (vw < 600) return grid;
  const columns = vw >= 1200 ? 4 : 2;
  const column = (grid - 20 * (columns - 1)) / columns;
  if (size === 'small') return column;
  if (size === 'wide') return grid;
  return columns === 4 ? column * 2 + 20 : grid;
};

/** The pinned height of a size from 600 px up (A-N10): 273 px a row, 566 on two; none for the Full width. */
const WEATHER_PINNED: Partial<Record<DashboardSize, number>> = { small: 273, medium: 273, large: 566 };

// ── The Customize drawer, on the real page (SMA-437, lot V3-07, P5) ─────────

interface PanelCase {
  id: string;
  level: 'gardener' | 'expert';
  theme: 'light' | 'dark';
  lang: 'fr' | 'en';
}

/**
 * The combinations of V3-07's own audit (the mockups' report, § 3.2): the
 * two formulas, by day and by night, in French and in English — eight at
 * each of the five widths, forty.
 */
const PANEL_CASES: PanelCase[] = (['gardener', 'expert'] as const).flatMap((level) =>
  (['light', 'dark'] as const).flatMap((theme) =>
    (['fr', 'en'] as const).map((lang) => ({ id: `${level}/${theme}/${lang}`, level, theme, lang }))
  )
);

/** One case: the drawer as it opens, and once its region has said a switch — the widget of the longest name, hidden. */
interface PanelRun {
  rest: PanelMeasure;
  said: PanelMeasure;
}

/** One key of the keyboard's scenario: what the region says, how many sentences it was handed, where the focus stands, the drawer still open, the page's order. */
interface PanelStep {
  said: string;
  writes: number;
  focus: PanelFocus;
  open: boolean;
  grid: string[];
}

interface PanelKeyboard {
  pickedUp: PanelStep;
  cancelled: PanelStep;
  moved: PanelStep;
  hidden: PanelStep;
  sized: PanelStep & { pressed: number };
}

/**
 * SMA-437 — the drawer just after a switch, and six seconds
 * later on the page's simulated timers: what its note says, where
 * « Réinitialiser » stands in the window, and the layouts the page had
 * written — the save the switch set off leaves within those six seconds,
 * which shows the simulated clock drove the page.
 */
interface PanelStay {
  said: [string, string];
  reset: [number, number];
  saves: [number, number];
}

/** The drawer, by viewport then by case; its keyboard's scenario and its note six seconds on, by viewport; its probes, at 360 px. */
const panelCases = new Map<string, Map<string, PanelRun>>();
const panelKeyboards = new Map<string, PanelKeyboard>();
const panelStays = new Map<string, PanelStay>();
const panelProbes = new Map<string, PanelMeasure>();
const panelFailures = new Map<string, unknown>();

/** The drawer open, its slide over: its paper no longer moves. */
const PANEL_OPEN =
  "(() => { const paper = document.querySelector('[data-panel-widgets]')?.closest('.MuiDrawer-paper'); return !!paper && getComputedStyle(paper).transform === 'none'; })()";
/** What the drawer's one region says. */
const PANEL_SAID = "(document.querySelector('[data-customize-said]')?.textContent ?? '')";
/** « Réinitialiser la disposition X »: the one button of the list's column — the others are in the rows. */
const PANEL_RESET = '[data-panel-widgets] > button';

/** « Personnaliser » in the header, and the drawer open. */
async function openPanel(session: PageSession) {
  await call(session, `click(${JSON.stringify('[data-dashboard-header] [data-page-action="customize"]')})`);
  await session.waitFor(PANEL_OPEN, 'the Customize drawer open');
  await settle(session);
}

/**
 * One key of the keyboard's scenario, pressed on a control of a widget's row
 * — focused first, but for Escape, which goes where the focus already is —;
 * the region's sentence waited for, then what the step left.
 */
async function panelStep(
  session: PageSession,
  key: string,
  control: string,
  press: 'Space' | 'Enter' | 'Escape',
  said: string,
  what: string
): Promise<PanelStep> {
  if (press !== 'Escape' && !(await session.evaluate<boolean>(`window.__page.focusPanel(${JSON.stringify(key)}, ${JSON.stringify(control)})`))) {
    throw new Error(`The ${control} of ${key} did not take the focus.`);
  }
  await session.press(press);
  await session.waitFor(`${PANEL_SAID}.includes(${JSON.stringify(said)})`, what);
  await settle(session);
  return {
    said: await session.evaluate<string>(PANEL_SAID),
    writes: await session.evaluate<number>('window.__page.panelRegionWrites()'),
    focus: await session.evaluate<PanelFocus>('window.__page.panelFocus()'),
    open: await session.evaluate<boolean>(PANEL_OPEN),
    grid: (await session.evaluate<PageGridMeasure>('window.__page.measureGrid()')).keys,
  };
}

/**
 * The keyboard in a real engine, at the Gardener, in French: the handle of
 * « Conseils » picks the row up — where it would land said from the real
 * geometry, which jsdom does not have — and Escape cancels; its ▲ moves it;
 * its switch hides it; the Weather's « Grand » pill sizes it.
 */
async function runPanelKeyboard(session: PageSession): Promise<PanelKeyboard> {
  await session.navigate('level=gardener&theme=light&lang=fr');
  await openPanel(session);
  await call(session, 'watchPanelRegion()');
  const pickedUp = await panelStep(session, 'tips', 'handle', 'Space', 'en cours de déplacement', 'the row picked up, said');
  const cancelled = await panelStep(session, 'tips', 'handle', 'Escape', 'annulé', 'the drag cancelled, said');
  const moved = await panelStep(session, 'tips', 'up', 'Enter', 'passe en', 'the move said');
  const hidden = await panelStep(session, 'tips', 'switch', 'Space', 'masqué', 'the switch said');
  const sized = await panelStep(session, 'weather', 'pill:2', 'Enter', 'en Grand', 'the size said');
  const weather = (await session.evaluate<PanelMeasure>('window.__page.measurePanel()')).rows.find((row) => row.key === 'weather');
  return { pickedUp, cancelled, moved, hidden, sized: { ...sized, pressed: weather?.pressed ?? -1 } };
}

/**
 * SMA-437 — the Gardener's drawer, in French: the page's
 * timers simulated once it is open, « Compteurs par variété » hidden by its
 * switch; the note and « Réinitialiser » read once the region has said it,
 * then six seconds later — past the five after which the note used to be
 * emptied —, the simulated clock moved on and the page settled.
 */
async function runPanelStay(session: PageSession): Promise<PanelStay> {
  await session.navigate('level=gardener&theme=light&lang=fr');
  await openPanel(session);
  await call(session, 'fakeTimers()');
  await call(session, 'clickPanel("counters", "switch")');
  await session.waitFor(`${PANEL_SAID} !== ''`, 'the switch said');
  await settle(session);
  const reset = JSON.stringify(PANEL_RESET);
  const said = await session.evaluate<string>(PANEL_SAID);
  const top = await session.evaluate<number>(`window.__page.top(${reset})`);
  const saves = await session.evaluate<number>('window.__page.saves()');
  await call(session, `advanceTimers(${LIVE_REGION_CLEAR_MS + 1000})`);
  await settle(session);
  return {
    said: [said, await session.evaluate<string>(PANEL_SAID)],
    reset: [top, await session.evaluate<number>(`window.__page.top(${reset})`)],
    saves: [saves, await session.evaluate<number>('window.__page.saves()')],
  };
}

/**
 * Every case of one viewport, in one Chrome: the drawer as it opens, then
 * « Compteurs par variété » — the longest name — hidden by its switch; the
 * keyboard's scenario; and, at 360 px, the probes.
 */
async function runPanelView(view: PageView): Promise<Map<string, PanelRun>> {
  const session = await openPage(CHROME!, weatherOutDir, { label: `panel-${view.id}`, width: view.width, height: view.height, mobile: view.mobile });
  try {
    const byCase = new Map<string, PanelRun>();
    for (const panelCase of PANEL_CASES) {
      await session.navigate(`level=${panelCase.level}&theme=${panelCase.theme}&lang=${panelCase.lang}`);
      await openPanel(session);
      const rest = await session.evaluate<PanelMeasure>('window.__page.measurePanel()');
      await call(session, 'clickPanel("counters", "switch")');
      await session.waitFor(`${PANEL_SAID} !== ''`, 'the switch said');
      await settle(session);
      byCase.set(panelCase.id, { rest, said: await session.evaluate<PanelMeasure>('window.__page.measurePanel()') });
    }
    panelKeyboards.set(view.id, await runPanelKeyboard(session));
    panelStays.set(view.id, await runPanelStay(session));
    if (view.width === 360) {
      const probes = [
        ['panel-veil', 'level=expert&theme=dark&lang=fr'],
        ['panel-long-word', 'level=expert&theme=light&lang=fr'],
      ] as const;
      for (const [probe, query] of probes) {
        await session.navigate(query);
        await openPanel(session);
        if (!(await session.evaluate<boolean>(`window.__page.probe(${JSON.stringify(probe)})`))) throw new Error(`The probe ${probe} found nothing to break.`);
        await settle(session);
        panelProbes.set(probe, await session.evaluate<PanelMeasure>('window.__page.measurePanel()'));
      }
    }
    return byCase;
  } finally {
    await session.close();
  }
}

// ── The edges of the page, on the real page (SMA-437, lot V3-06 — A-21 to A-25) ──

/** One run of the edges: by day or by night, in French or in English — four at each of the five widths, V3-06's own audit. */
interface EdgeRun {
  id: string;
  theme: 'light' | 'dark';
  lang: 'fr' | 'en';
}

const EDGE_RUNS: EdgeRun[] = (['light', 'dark'] as const).flatMap((theme) =>
  (['fr', 'en'] as const).map((lang) => ({ id: `${theme}/${lang}`, theme, lang }))
);

/** WCAG 2.4.11: the zone's controls focused in turn — how many, and the ones the foot still hid wholly. */
interface FocusUnderFoot {
  focused: number;
  hidden: string[];
}

/**
 * What one run of the edges measured: the page's title (E1); Tips in Large
 * (E3) — the `full` scene at rest and with its zone scrolled to its end, the
 * `empty` scene —; To-do in Large (E4) — the `full` scene, the same two ways.
 */
interface EdgeMeasure {
  title: TitleMeasure;
  tips: { rest: EdgeCardMeasure; end: EdgeCardMeasure; empty: EdgeCardMeasure; focus: FocusUnderFoot };
  todo: { rest: EdgeCardMeasure; end: EdgeCardMeasure; focus: FocusUnderFoot };
}

/** The edges of the page, by viewport then by run. */
const edgeCases = new Map<string, Map<string, EdgeMeasure>>();
const edgeFailures = new Map<string, unknown>();
/** The probe of the foot (SMA-446): the Tips foot made static, at 1 280 px, at rest. */
let edgeProbe: EdgeCardMeasure | null = null;

/**
 * Every run of one viewport, in one Chrome: the Expert's page, its title
 * read; then the edges scenes with Tips and To-do in Large — `full`, each
 * card at rest, its zone scrolled to its end, its controls focused in turn;
 * `empty`, Tips —; at 1 280 px, the probe of the foot.
 */
async function runEdgesView(view: PageView): Promise<Map<string, EdgeMeasure>> {
  const session = await openPage(CHROME!, weatherOutDir, { label: `edges-${view.id}`, width: view.width, height: view.height, mobile: view.mobile });
  const edges = (key: 'tips' | 'todo') => session.evaluate<EdgeCardMeasure>(`window.__page.measureEdges(${JSON.stringify(key)})`);
  /** A card of the `full` scene: at rest, its zone scrolled to its end, its controls focused in turn. */
  const full = async (key: 'tips' | 'todo') => {
    const rest = await edges(key);
    await call(session, `scrollZoneToEnd(${JSON.stringify(key)})`);
    const end = await edges(key);
    const focus = await session.evaluate<FocusUnderFoot>(`window.__page.focusUnderFoot(${JSON.stringify(key)})`);
    return { rest, end, focus };
  };
  try {
    const byRun = new Map<string, EdgeMeasure>();
    for (const run of EDGE_RUNS) {
      const page = `level=expert&theme=${run.theme}&lang=${run.lang}`;
      await session.navigate(page);
      const title = await session.evaluate<TitleMeasure>('window.__page.measureTitle()');
      await session.navigate(`${page}&edges=full`);
      const tips = await full('tips');
      const todo = await full('todo');
      await session.navigate(`${page}&edges=empty`);
      const empty = await edges('tips');
      byRun.set(run.id, { title, tips: { ...tips, empty }, todo });
    }
    if (view.width === 1280) {
      await session.navigate('level=expert&theme=light&lang=fr&edges=full');
      if (!(await session.evaluate<boolean>('window.__page.probe("foot-static")'))) throw new Error('The probe foot-static found no foot to break.');
      await settle(session);
      edgeProbe = await edges('tips');
    }
    return byRun;
  } finally {
    await session.close();
  }
}

// ── The rows of the Gardens widget, under a real pointer and a real keyboard (SMA-432 — A-35) ──

/** A window the rows are read in, the theme they are drawn in there, and the sizes of the widget read in it. */
interface RowsView extends PageView {
  theme: 'light' | 'dark';
  sizes: DashboardSize[];
}

/**
 * The four sizes at 1 280 px, by day and by night; on a phone, the two whose
 * whole row opens its garden: the Large keeps its table there, the Full
 * width draws its rows.
 */
const ROWS_VIEWS: RowsView[] = [
  { id: 'day@1280', width: 1280, height: 800, mobile: false, theme: 'light', sizes: ['small', 'medium', 'large', 'wide'] },
  { id: 'night@1280', width: 1280, height: 800, mobile: false, theme: 'dark', sizes: ['small', 'medium', 'large', 'wide'] },
  { id: 'day@360', width: 360, height: 780, mobile: true, theme: 'light', sizes: ['large', 'wide'] },
];

/** The window where the Large and the Full width are read again in Edit mode. */
const ROWS_EDIT_VIEW = 'day@1280';

/** The page's own route, and a route no page answers: pushed after a gesture, to read what the gesture left under it. */
const DASHBOARD_ROUTE = '/gardens';
const ROUTE_MARK = '/sma-432-mark';
const ROUTE_NOW = 'window.__page.route()';

/**
 * The rows the gestures go to — the edges' `full` scene, five gardens:
 * Terrasse, the first, has a description and a city; Balcon sud, the second,
 * has no city, and its MÉTÉO cell carries « Ajouter ».
 */
const DESCRIBED_ROW = 0;
const UNLOCATED_ROW = 1;

const TOOLTIP_TEXT = "(document.querySelector('[role=\"tooltip\"]')?.textContent ?? null)";
const TOOLTIP_GONE = "!document.querySelector('[role=\"tooltip\"]')";
const DIALOG_TITLE = "(document.querySelector('.MuiDialog-paper h2')?.textContent ?? null)";

/** What a real click left: the title of the dialog it opened, or none; and the route the page stood at once it was done. */
interface RowGesture {
  dialog: string | null;
  route: string;
}

/** The rows of the widget at one size in one window — whatever its form draws of them. */
interface RowsRun {
  rest: GardenRowsMeasure;
  /** What the engine finds across the data zones of every row. */
  hits: GardenRowHit[][];
  /** What it finds at the middle of a control, of the chevron — and of the garden's name, where the row has cells or is a phone's. */
  parts: Record<string, Pick<GardenRowHit, 'kind' | 'what'>>;
  /** Each row's MÉTÉO button once its table has scrolled it under the frozen column. */
  underFrozen: string[];
  /** The rows with the real pointer on a part. */
  pointer: Record<string, GardenRowsMeasure>;
  /** The description's tooltip, under the pointer and under the keyboard's focus. */
  tooltip: { pointer: string | null; keyboard: string | null };
  /**
   * The real Tab key from the first row's link to the second's: where the
   * focus stood after each press; the rows with it on the first row's pencil,
   * then on the second row's link — and, the focus still there, with the real
   * pointer brought onto that row's pencil (`yielded`), then taken away (`back`).
   */
  keyboard: {
    stops: Array<GardenRowsMeasure['focus']>;
    pencil: GardenRowsMeasure | null;
    link: GardenRowsMeasure | null;
    yielded: GardenRowsMeasure | null;
    back: GardenRowsMeasure | null;
  };
  /** A real click on each part. */
  clicks: Record<string, RowGesture>;
  /** Where the focus stood once each real click was done. */
  pressed: Record<string, GardenRowsMeasure['focus']>;
}

/** The rows, by window then by case: a size, or a size in Edit mode (`large/edit`). */
const rowsCases = new Map<string, Map<string, RowsRun>>();
const rowsFailures = new Map<string, unknown>();

/** The garden a row's exposed link names: « Ouvrir Terrasse » → « Terrasse ». */
const gardenOf = (label: string) => label.slice(fr.dashboard.blocks.gardens.open.replace('{{name}}', '').length);

/**
 * The real pointer at a point of the window: the engine has it there, and the
 * Gardens widget is at rest again — a button's hover fade is over. Sent to a
 * part of a row (`on`), it must have arrived ON that part: a tooltip still
 * closing over it would take the pointer, be hovered in its place, and the
 * row would be read with the pointer elsewhere.
 */
async function pointerTo(session: PageSession, point: { x: number; y: number }, what: string, on?: { row: number; part: string }) {
  await session.pointer(point.x, point.y);
  const arrived = on
    ? `window.__page.pointerOnRowPart(${on.row}, ${JSON.stringify(on.part)}, ${point.x}, ${point.y})`
    : `window.__page.pointerOn(${point.x}, ${point.y})`;
  await session.waitFor(`${arrived} && window.__page.gardensAtRest()`, `the pointer on ${what}, the widget at rest`);
}

/**
 * The route a gesture left the page at, read from the router's own history:
 * a mark pushed after the gesture, then one entry back — the garden the
 * gesture opened, or the dashboard when it opened none. A navigation is
 * drawn some frames after its click; its entry is in the history at once.
 * The router is brought back to the dashboard for the next gesture.
 */
async function routeUnderMark(session: PageSession): Promise<string> {
  await call(session, `routeTo(${JSON.stringify(ROUTE_MARK)})`);
  await session.waitFor(`${ROUTE_NOW} === ${JSON.stringify(ROUTE_MARK)}`, 'the mark on the router');
  await call(session, 'routeBack()');
  await session.waitFor(`${ROUTE_NOW} !== ${JSON.stringify(ROUTE_MARK)}`, 'the router back under the mark');
  const route = await session.evaluate<string>(ROUTE_NOW);
  if (route !== DASHBOARD_ROUTE) {
    await call(session, `routeTo(${JSON.stringify(DASHBOARD_ROUTE)})`);
    await session.waitFor(`${ROUTE_NOW} === ${JSON.stringify(DASHBOARD_ROUTE)}`, 'the router back on the dashboard');
  }
  return route;
}

/**
 * A real click at a point of the window: where it led, and the dialog it
 * opened — named by its title, a text and no measure, then closed and waited
 * out: its veil would take the next click.
 */
async function rowGesture(session: PageSession, point: { x: number; y: number }): Promise<RowGesture> {
  await session.click(point.x, point.y);
  const route = await routeUnderMark(session);
  // A dialog the click opened is mounted by now: the router has answered twice since.
  const dialog = await session.evaluate<string | null>(DIALOG_TITLE);
  if (dialog !== null) {
    await session.press('Escape');
    await session.waitFor("!document.querySelector('.MuiDialog-paper')", 'the dialog gone');
  }
  return { dialog, route };
}

/**
 * The rows of the Gardens widget at `query`'s size, out of or in Edit mode:
 * at rest; what the engine finds across them; then a real pointer, the real
 * Tab key and real clicks, on the parts the form draws.
 */
async function runRows(session: PageSession, query: string, editing: boolean): Promise<RowsRun> {
  const rowsNow = () => session.evaluate<GardenRowsMeasure>('window.__page.measureGardenRows()');
  const pointOf = (row: number, part: string) =>
    session.evaluate<{ x: number; y: number }>(`window.__page.gardenRowPoint(${row}, ${JSON.stringify(part)})`);

  await session.navigate(query);
  if (editing) {
    await call(session, `click(${JSON.stringify(selectors.headerToggle)})`);
    await session.waitFor(`document.querySelector(${JSON.stringify(selectors.drag)}) !== null`, 'Edit mode');
  }
  const run: RowsRun = {
    rest: await rowsNow(),
    hits: [],
    parts: {},
    underFrozen: [],
    pointer: {},
    tooltip: { pointer: null, keyboard: null },
    keyboard: { stops: [], pencil: null, link: null, yielded: null, back: null },
    clicks: {},
    pressed: {},
  };
  const { form } = run.rest;

  if (form === 'none') {
    // A Small card has no row: its one link, then its middle.
    for (const [key, selector] of [['link', '[data-widget="gardens"] a'], ['card', '[data-widget="gardens"]']] as const) {
      await pointerTo(session, await session.evaluate<{ x: number; y: number }>(`window.__page.pointAt(${JSON.stringify(selector)})`), `the Small card’s ${key}`);
      run.pointer[key] = await rowsNow();
    }
    return run;
  }

  for (let row = 0; row < run.rest.rows.length; row += 1) {
    run.hits.push(await session.evaluate<GardenRowHit[]>(`window.__page.gardenRowHits(${row})`));
  }
  /** The Medium's row is its link; the other forms carry a MÉTÉO cell and a description beside their data zones. */
  const list = form === 'list';
  /** A data zone that holds no control: the second cell of a table row, the one zone of a phone's. */
  const zone = form === 'table' ? 1 : 0;

  const controls: Array<[string, number, string]> = [
    ['pencil', UNLOCATED_ROW, 'pencil'],
    ['bin', UNLOCATED_ROW, 'bin'],
    ...(list ? [] : ([['add', UNLOCATED_ROW, 'weather'], ['located', DESCRIBED_ROW, 'weather']] as Array<[string, number, string]>)),
  ];
  for (const [key, row, part] of [...controls, ['chevron', UNLOCATED_ROW, 'chevron'] as [string, number, string]]) {
    run.parts[key] = await session.evaluate<Pick<GardenRowHit, 'kind' | 'what'>>(`window.__page.gardenRowHit(${row}, ${JSON.stringify(part)})`);
  }
  // The name is its own target where a link is laid over its zone; a Medium row's zone IS its name.
  if (!list) run.parts.name = await session.evaluate<Pick<GardenRowHit, 'kind' | 'what'>>(`window.__page.gardenRowHit(${UNLOCATED_ROW}, "name")`);
  if (form === 'table') {
    for (let row = 0; row < run.rest.rows.length; row += 1) {
      run.underFrozen.push(await session.evaluate<string>(`window.__page.gardenRowUnderFrozen(${row})`));
    }
  }

  // The real pointer, part by part — the description last: its tooltip opens over its neighbours.
  const opening: Array<[string, number, string]> = [
    ['zone', UNLOCATED_ROW, list ? 'zone:0' : `blank:${zone}`],
    ...(list ? [] : ([['name', UNLOCATED_ROW, 'name']] as Array<[string, number, string]>)),
    ['chevron', UNLOCATED_ROW, 'chevron'],
  ];
  for (const [key, row, part] of [...opening, ...controls]) {
    await pointerTo(session, await pointOf(row, part), `the ${part} of the row ${row}`, { row, part });
    run.pointer[key] = await rowsNow();
  }
  if (!list) {
    await pointerTo(session, await pointOf(DESCRIBED_ROW, 'description'), 'the description', { row: DESCRIBED_ROW, part: 'description' });
    await session.waitFor(`${TOOLTIP_TEXT} !== null`, 'the description’s tooltip, the pointer on it');
    run.tooltip.pointer = await session.evaluate<string | null>(TOOLTIP_TEXT);
    run.pointer.description = await rowsNow();
  }
  await session.pointer(1, 1);
  await session.waitFor(TOOLTIP_GONE, 'no tooltip left, the pointer away');

  // The real Tab key, from the first row's link to the second's.
  const pencilOfFirst = `${fr.gardens.edit} ${gardenOf(run.rest.rows[DESCRIBED_ROW]!.name)}`;
  if (!(await session.evaluate<boolean>(`window.__page.focusGardenRow(${DESCRIBED_ROW})`))) throw new Error('The first row’s link did not take the focus.');
  for (let press = 0; press < 8; press += 1) {
    await session.press('Tab');
    const now = await rowsNow();
    run.keyboard.stops.push(now.focus);
    if (now.focus.on === 'description') {
      await session.waitFor(`${TOOLTIP_TEXT} !== null`, 'the description’s tooltip, the focus on it');
      run.tooltip.keyboard = await session.evaluate<string | null>(TOOLTIP_TEXT);
    }
    if (now.focus.row === DESCRIBED_ROW && now.focus.on === pencilOfFirst) run.keyboard.pencil = now;
    if (now.focus.row === UNLOCATED_ROW && now.focus.on === 'name') {
      run.keyboard.link = now;
      break;
    }
  }
  if (!list && run.keyboard.link) {
    // The focus still on the second row's link: the real pointer onto that
    // row's pencil, then away — once the tooltip the keyboard opened on the
    // first row's description has gone: on a phone it closes over this pencil.
    await session.waitFor(TOOLTIP_GONE, 'no tooltip left, the focus gone from the description');
    await pointerTo(session, await pointOf(UNLOCATED_ROW, 'pencil'), 'the pencil of the row the keyboard lit', { row: UNLOCATED_ROW, part: 'pencil' });
    run.keyboard.yielded = await rowsNow();
    await pointerTo(session, { x: 1, y: 1 }, 'the corner of the window');
    run.keyboard.back = await rowsNow();
  }
  await session.evaluate('(document.activeElement instanceof HTMLElement && document.activeElement.blur(), true)');
  await session.waitFor(TOOLTIP_GONE, 'no tooltip left, the focus let go');

  // Real clicks — the description last, for its tooltip.
  const click = async (key: string, row: number, part: string) => {
    run.clicks[key] = await rowGesture(session, await pointOf(row, part));
    run.pressed[key] = (await rowsNow()).focus;
  };
  await click('zone', UNLOCATED_ROW, list ? 'zone:0' : `blank:${zone}`);
  if (!list) await click('name', UNLOCATED_ROW, 'name');
  await click('chevron', UNLOCATED_ROW, 'chevron');
  for (const [key, row, part] of controls) await click(key, row, part);
  if (!list) await click('description', DESCRIBED_ROW, 'description');
  return run;
}

/** One Chrome of the rows: a window, and the cases read in it one after the other. */
interface RowsSession {
  view: RowsView;
  label: string;
  cases: Array<{ id: string; size: DashboardSize; editing: boolean }>;
}

/**
 * The Chromes of the rows — ten at once. A case where the whole row opens its
 * garden (the Large, the Full width; in the window of {@link ROWS_EDIT_VIEW},
 * each again in Edit mode) has a Chrome of its own: its gestures wait on the
 * page's own fades, not on the processor. The Small and the Medium of a
 * window share one.
 */
const ROWS_SESSIONS: RowsSession[] = ROWS_VIEWS.flatMap((view) => {
  const whole = view.sizes
    .filter((size) => size === 'large' || size === 'wide')
    .flatMap((size) => [
      { view, label: size as string, cases: [{ id: size as string, size, editing: false }] },
      ...(view.id === ROWS_EDIT_VIEW ? [{ view, label: `${size}-edit`, cases: [{ id: `${size}/edit`, size, editing: true }] }] : []),
    ]);
  const cards = view.sizes
    .filter((size) => size === 'small' || size === 'medium')
    .map((size) => ({ id: size as string, size, editing: false }));
  return [...whole, ...(cards.length > 0 ? [{ view, label: 'cards', cases: cards }] : [])];
});

/** The cases of one session, in one Chrome. A case that fails is recorded on its own; the others are kept. */
async function runRowsSession({ view, label, cases }: RowsSession): Promise<Map<string, RowsRun>> {
  const session = await openPage(CHROME!, weatherOutDir, { label: `rows-${view.id}-${label}`, width: view.width, height: view.height, mobile: view.mobile });
  try {
    const byCase = new Map<string, RowsRun>();
    for (const { id, size, editing } of cases) {
      try {
        byCase.set(id, await runRows(session, `level=expert&theme=${view.theme}&lang=fr&edges=full&gsize=${size}`, editing));
      } catch (error) {
        rowsFailures.set(`rows-${view.id} ${id}`, error);
      }
    }
    return byCase;
  } finally {
    await session.close();
  }
}

describe.skipIf(!CHROME)('the Weather widget by formula, as the app mounts it (SMA-448, lot F4, W5 — V3-02)', () => {
  beforeAll(async () => {
    weatherOutDir = makeOutDir();
    try {
      await buildPageHarness(weatherOutDir);
      writePageHarness(weatherOutDir);
      // One Chrome per viewport, five at once.
      const settled = await Promise.allSettled(WEATHER_VIEWS.map((view) => runWeatherView(view)));
      settled.forEach((outcome, index) => {
        if (outcome.status === 'fulfilled') weatherCases.set(WEATHER_VIEWS[index]!.id, outcome.value);
        else weatherFailures.set(`weather-${WEATHER_VIEWS[index]!.id}`, outcome.reason);
      });
      // SMA-448, lot F5-b, W4 — the Gardens widget in the Full width, in this
      // same hook: five more Chromes, one per viewport, once the Weather's
      // have closed.
      const gardensSettled = await Promise.allSettled(WEATHER_VIEWS.map((view) => runGardensView(view)));
      gardensSettled.forEach((outcome, index) => {
        if (outcome.status === 'fulfilled') gardensCases.set(WEATHER_VIEWS[index]!.id, outcome.value);
        else weatherFailures.set(`gardens-${WEATHER_VIEWS[index]!.id}`, outcome.reason);
      });
      // SMA-437, lot V3-07, P5 — the Customize drawer, in this same hook:
      // five more Chromes, one per viewport, once the Gardens' have closed.
      const panelSettled = await Promise.allSettled(WEATHER_VIEWS.map((view) => runPanelView(view)));
      panelSettled.forEach((outcome, index) => {
        if (outcome.status === 'fulfilled') panelCases.set(WEATHER_VIEWS[index]!.id, outcome.value);
        else panelFailures.set(`panel-${WEATHER_VIEWS[index]!.id}`, outcome.reason);
      });
      // SMA-437, lot V3-06 — the edges of the page, in this same hook: five
      // more Chromes, one per viewport, once the drawer's have closed.
      const edgesSettled = await Promise.allSettled(WEATHER_VIEWS.map((view) => runEdgesView(view)));
      edgesSettled.forEach((outcome, index) => {
        if (outcome.status === 'fulfilled') edgeCases.set(WEATHER_VIEWS[index]!.id, outcome.value);
        else edgeFailures.set(`edges-${WEATHER_VIEWS[index]!.id}`, outcome.reason);
      });
      // SMA-432 — the rows of the Gardens widget under a real pointer and a
      // real keyboard, in this same hook: ten more Chromes at once, once the
      // edges' have closed — no bound of its own.
      const rowsSettled = await Promise.allSettled(ROWS_SESSIONS.map((rows) => runRowsSession(rows)));
      rowsSettled.forEach((outcome, index) => {
        const { view, cases } = ROWS_SESSIONS[index]!;
        if (outcome.status === 'rejected') {
          // A Chrome that did not open, or did not close: the reason under
          // each case it kept from being read — the key `rowsOf` looks under
          // —, never over the reason a case recorded for itself.
          for (const { id } of cases) {
            const key = `rows-${view.id} ${id}`;
            if (!rowsFailures.has(key)) rowsFailures.set(key, outcome.reason);
          }
          return;
        }
        const byCase = rowsCases.get(view.id) ?? new Map<string, RowsRun>();
        for (const [id, run] of outcome.value) byCase.set(id, run);
        rowsCases.set(view.id, byCase);
      });
    } finally {
      await terminateChildren();
    }
  }, 240_000);

  afterAll(async () => {
    try {
      await terminateChildren();
    } finally {
      if (weatherOutDir) removeOutDir(weatherOutDir);
    }
  });

  const clean = { overlaps: [], clipped: [], spills: [], beyondCard: 0 };
  const CASE_IDS = WEATHER_CASES.map((weatherCase) => weatherCase.id);
  const caseOf = (id: string) => WEATHER_CASES.find((candidate) => candidate.id === id)!;

  it('ran every viewport to its end: twenty-eight cases each — the Gardener at three sizes, the Expert at four, with one, two, five and long-named cities — in Inter, at the viewport it claims', () => {
    expect([...weatherFailures.entries()].map(([id, reason]) => `${id}: ${String(reason)}`)).toEqual([]);
    expect(WEATHER_CASES).toHaveLength(28);
    for (const view of WEATHER_VIEWS) {
      expect(weatherCases.get(view.id)?.size, view.id).toBe(WEATHER_CASES.length);
      for (const id of CASE_IDS) {
        const measured = weatherOf(view.id, id);
        expect(measured.viewport, `${view.id} ${id}`).toBe(view.width);
        expect(measured.fontLoaded, `${view.id} ${id}: Inter not loaded`).toBe(true);
      }
    }
  });

  it.each(WEATHER_VIEWS.map((view) => view.id))('%s: every case is clean — no overlap, nothing clipped, nothing spilled, nothing beyond the card, no scrolling zone', (viewId) => {
    for (const id of CASE_IDS) {
      const measured = weatherOf(viewId, id);
      expect(defects(measured), `${viewId} ${id}`).toEqual(clean);
      expect(measured.scrollers, `${viewId} ${id}`).toEqual([]);
    }
  });

  it.each(WEATHER_VIEWS.map((view) => view.id))('%s: the card takes its size’s width, its pinned height from 600 px — and the Full width the height of its content', (viewId) => {
    const view = WEATHER_VIEWS.find((candidate) => candidate.id === viewId)!;
    for (const id of CASE_IDS) {
      const { size } = caseOf(id);
      const measured = weatherOf(viewId, id);
      expect(measured.card.w, `${viewId} ${id}`).toBeCloseTo(widthOfSize(view.width, size), 0);
      const pinned = WEATHER_PINNED[size];
      if (view.width >= 600 && pinned) expect(measured.card.h, `${viewId} ${id}`).toBe(pinned);
      if (size === 'wide') {
        expect(
          measured.body.scrollH,
          `${viewId} ${id}: card ${measured.card.h} px, parts ${JSON.stringify(measured.parts)}`
        ).toBeLessThanOrEqual(measured.body.h + 1);
      }
    }
  });

  it.each(WEATHER_VIEWS.map((view) => view.id))('%s: the Gardener shows ONE city at every size — no navigator, no tab, no column — with its honest line on Medium and Large when a city is left out, its link on Large alone', (viewId) => {
    for (const weatherCase of WEATHER_CASES.filter((candidate) => candidate.level === 'gardener')) {
      const measured = weatherOf(viewId, weatherCase.id);
      const label = `${viewId} ${weatherCase.id}`;
      expect(measured.nav, label).toBe(false);
      expect(measured.tabs, label).toEqual([]);
      expect(measured.summary, label).toBeNull();
      expect(measured.columns, label).toBe(0);
      expect(measured.placeLines, label).toBe(1);
      expect(measured.region, label).toBe(WEATHER_CITY_NAMES[weatherCase.kind][0]);
      const leftOut = weatherCase.kind !== 'one' && weatherCase.size !== 'small';
      expect(measured.honest !== null, label).toBe(leftOut);
      expect(measured.honestLink, label).toBe(leftOut && weatherCase.size === 'large');
      if (leftOut) {
        for (const name of WEATHER_CITY_NAMES[weatherCase.kind].slice(1)) expect(measured.honest, label).toContain(name);
      }
    }
  });

  it.each(WEATHER_VIEWS.map((view) => view.id))('%s: the Expert with several cities — the navigator on Small and Medium (the dots on Medium alone), the tabs on Large, the columns in the Full width; one city — the place line, or the full reading', (viewId) => {
    const view = WEATHER_VIEWS.find((candidate) => candidate.id === viewId)!;
    for (const weatherCase of WEATHER_CASES.filter((candidate) => candidate.level === 'expert')) {
      const measured = weatherOf(viewId, weatherCase.id);
      const label = `${viewId} ${weatherCase.id}`;
      const names = WEATHER_CITY_NAMES[weatherCase.kind];
      const several = names.length > 1;
      expect(measured.honest, label).toBeNull();
      if (weatherCase.size === 'small' || weatherCase.size === 'medium') {
        expect(measured.nav, label).toBe(several);
        expect(measured.tabs, label).toEqual([]);
        expect(measured.placeLines, label).toBe(1);
        expect(measured.rank, label).toBe(several ? `1 / ${names.length}` : null);
        expect(measured.dots, label).toBe(several && weatherCase.size === 'medium' ? names.length : 0);
        expect(measured.region, label).toBe(names[0]);
      } else if (weatherCase.size === 'large') {
        expect(measured.nav, label).toBe(false);
        expect(measured.tabs.length, label).toBe(several ? names.length : 0);
        expect(measured.placeLines, label).toBe(several ? 0 : 1);
        expect(measured.region, label).toBe(names[0]);
      } else {
        expect(measured.nav, label).toBe(false);
        expect(measured.tabs, label).toEqual([]);
        expect(measured.placeLines, label).toBe(0);
        expect(measured.summary, label).not.toBeNull();
        expect(measured.columns, label).toBe(several ? names.length : 0);
        if (several) {
          const perRow = view.width >= 900 ? 4 : view.width >= 600 ? 2 : 1;
          expect(measured.columnsPerRow, label).toBe(Math.min(perRow, names.length));
          expect(measured.columnRows, label).toBe(Math.ceil(names.length / perRow));
          expect(measured.region, label).toBe('Météo');
        } else {
          expect(measured.region, label).toBe(names[0]);
        }
      }
    }
  });

  it('writes the summary of the Full width as the aggregate counts: « 5 villes · 5 jardins », « 2 villes · 3 jardins », « 1 ville · 3 jardins » — the garden names in full in every column, never an ellipsis', () => {
    for (const view of WEATHER_VIEWS) {
      for (const kind of WEATHER_CITY_SCENES) {
        const served = weatherCitySceneData(kind);
        const measured = weatherOf(view.id, `expert/wide/${kind}`);
        const label = `${view.id} ${kind}`;
        expect(measured.summary, label).toBe(`${served.cities} ville${served.cities > 1 ? 's' : ''} · ${served.gardens} jardins`);
        if (served.cities > 1) {
          expect(measured.columnGardens.filter((names) => names.length > 0), label).toHaveLength(served.cities);
          const gardenNames = served.data.gardens.map((garden) => garden.name);
          for (const cut of measured.ellipsized) {
            expect(gardenNames.includes(cut.text.replace(/^"|"$/g, '')), `${label}: garden name ellipsized — ${cut.text}`).toBe(false);
          }
        }
      }
    }
  });

  it('ellipsizes nothing but a city’s name — in a navigator, a tab, a column head — and only where the name is long or the tabs many; the honest line and the garden lists wrap instead', () => {
    for (const view of WEATHER_VIEWS) {
      for (const weatherCase of WEATHER_CASES) {
        const measured = weatherOf(view.id, weatherCase.id);
        const names = WEATHER_CITY_NAMES[weatherCase.kind];
        // The Medium honest line ellipsizes its TAIL — the names, after the statement — wherever the names outrun the card.
        const isHonestTail = (text: string) => weatherCase.size === 'medium' && text.startsWith('Non affichés ici :');
        const cityNameCuts: string[] = [];
        for (const cut of measured.ellipsized) {
          const text = cut.text.replace(/^"|"$/g, '');
          const isCityName = names.some((name) => text.startsWith(name.slice(0, 8)));
          expect(isCityName || isHonestTail(text), `${view.id} ${weatherCase.id}: ellipsized — ${cut.text} at ${cut.where}`).toBe(true);
          if (isCityName) cityNameCuts.push(cut.text);
        }
        // A short city name is cut nowhere — but in the five tabs of a phone's Large card.
        if (weatherCase.kind !== 'long' && (weatherCase.size !== 'large' || weatherCase.kind !== 'five' || view.width >= 600)) {
          expect(cityNameCuts, `${view.id} ${weatherCase.id}`).toEqual([]);
        }
      }
    }
  });

  it('draws the weather warning under every case — the widget shows a figure in each', () => {
    for (const view of WEATHER_VIEWS) {
      for (const id of CASE_IDS) expect(weatherOf(view.id, id).warning, `${view.id} ${id}`).toBe(true);
    }
  });

  /** The six hour labels of the head — « 14 h », « 2 PM » — are 13 px by the frozen artboard (SMA-336, `DASHBOARD_WEATHER.hourLabel`): before lot F4, and not its to change. */
  const isHourLabel = (label: string) => /^"\d{1,2} (h|AM|PM)"$/.test(label);

  it('keeps every text at 14 px or more — the chips and the pills alone at 13 (V11), and the head’s six hour labels, 13 px since SMA-336', () => {
    for (const view of WEATHER_VIEWS) {
      for (const id of CASE_IDS) {
        const under = weatherOf(view.id, id).smallFonts.filter((font) => font.px < (font.chip || isHourLabel(font.label) ? 13 : 14));
        expect(under, `${view.id} ${id}`).toEqual([]);
      }
    }
  });

  // SMA-448, lot F5-b, step W4 — THE GARDENS WIDGET IN THE FULL WIDTH, as the
  // app mounts it (V3-03, V3-04): the Expert's stored layout with Gardens at
  // `wide`; one, five, twelve, sixty and very-long-named gardens served, every
  // one located; at the five viewports; at rest and, where the foot offers
  // « + N autres jardins », unfolded in place. Measured in this group's own
  // hook, once the Weather's Chromes have closed — no bound of its own.
  describe('the Gardens widget in the Full width, as the app mounts it (SMA-448, lot F5-b, W4 — V3-03, V3-04)', () => {
    const CASES = [...GARDENS_LIST_KINDS.map((kind) => `${kind}/rest`), 'twelve/unfolded', 'sixty/unfolded'];
    const kindOf = (id: string) => id.split('/')[0] as GardensListKind;
    /** The rows a list leaves at rest: every garden up to the count — eight on a desktop, five on a phone. */
    const rowsAtRest = (kind: GardensListKind, phone: boolean) => Math.min(gardensSceneData(kind).gardens.length, phone ? 5 : 8);
    const FR_HEADERS = ['Jardin', 'Type', 'Plantes', 'Occupation', 'Exposition', 'Météo', 'Actions'];

    it('ran every viewport to its end: five lists at rest, the twelve and the sixty unfolded — seven cases —, in Inter, at the viewport it claims', () => {
      expect([...weatherFailures.entries()].filter(([id]) => id.startsWith('gardens-')).map(([id, reason]) => `${id}: ${String(reason)}`)).toEqual([]);
      for (const view of WEATHER_VIEWS) {
        expect([...(gardensCases.get(view.id)?.keys() ?? [])].sort(), view.id).toEqual([...CASES].sort());
        for (const id of CASES) {
          const measured = gardensOf(view.id, id);
          expect(measured.viewport, `${view.id} ${id}`).toBe(view.width);
          expect(measured.fontLoaded, `${view.id} ${id}: Inter not loaded`).toBe(true);
        }
      }
    });

    it.each(WEATHER_VIEWS.map((view) => view.id))('%s: every case is clean — no overlap, nothing cut for good, nothing spilled, nothing beyond the card — and the actions inside the card', (viewId) => {
      for (const id of CASES) {
        const measured = gardensOf(viewId, id);
        expect(defects(measured), `${viewId} ${id}`).toEqual(clean);
        expect(measured.hardClipped, `${viewId} ${id}`).toBe(0);
        expect(measured.actionsOutside, `${viewId} ${id}`).toBe(0);
      }
    });

    it.each(WEATHER_VIEWS.map((view) => view.id))('%s: the card takes the whole grid and the height of its content — no vertical scroll, and no sideways scroll at 1 280 px', (viewId) => {
      const view = WEATHER_VIEWS.find((candidate) => candidate.id === viewId)!;
      for (const id of CASES) {
        const measured = gardensOf(viewId, id);
        const label = `${viewId} ${id}`;
        expect(measured.card.w, label).toBeCloseTo(widthOfSize(view.width, 'wide'), 0);
        expect(measured.body.scrollH, label).toBeLessThanOrEqual(measured.body.h + 1);
        expect(measured.scrollers.filter((scroller) => scroller.axis.includes('y')), label).toEqual([]);
        if (view.width >= 1200) expect(measured.scrollers, label).toEqual([]);
      }
    });

    it.each(WEATHER_VIEWS.map((view) => view.id))('%s: the seven columns from 600 px and the rows of the form on a phone; the rows the count leaves, « + N autres jardins » and the search while a garden is hidden, the rule once unfolded', (viewId) => {
      const view = WEATHER_VIEWS.find((candidate) => candidate.id === viewId)!;
      const phone = view.width < 600;
      for (const id of CASES) {
        const measured = gardensOf(viewId, id);
        const label = `${viewId} ${id}`;
        const kind = kindOf(id);
        const served = gardensSceneData(kind).gardens.length;
        expect(measured.table, label).toBe(!phone);
        expect(measured.headers, label).toEqual(phone ? [] : FR_HEADERS);
        if (id.endsWith('/rest')) {
          const shown = rowsAtRest(kind, phone);
          expect(measured.rows, label).toBe(shown);
          expect(measured.cut, label).toBe(false);
          expect(measured.fold !== null, label).toBe(served > shown);
          expect(measured.search, label).toBe(served > shown);
        } else {
          expect(measured.rows, label).toBe(served);
          expect(measured.cut, label).toBe(true);
          expect(measured.fold, label).not.toBeNull();
          expect(measured.search, label).toBe(true);
        }
      }
    });

    it('ellipsizes nothing but a garden’s description (V33) — the names and the sub-lines wrap (V5) — and draws the weather warning under every case', () => {
      for (const view of WEATHER_VIEWS) {
        for (const id of CASES) {
          const measured = gardensOf(view.id, id);
          expect(measured.ellipsized.filter((cut) => !cut.where.startsWith('garden-description')), `${view.id} ${id}`).toEqual([]);
          expect(measured.warning, `${view.id} ${id}`).toBe(true);
        }
      }
    });
  });

  // SMA-437, lot V3-08, step S5 (A-15) — THE PAGE AT THE EXPERT PRESET, as the
  // app mounts it: no cell of its grid left empty, between two cards or after
  // the last, at the five widths. The preset before it left 566 × 566 px empty
  // right of the Weather at 1 280 px. Measured in the Gardens' Chrome, in this
  // group's own hook — no bound of its own.
  describe('the page at the Expert preset, without a hole (SMA-437, lot V3-08, S5 — A-15)', () => {
    it.each(WEATHER_VIEWS.map((view) => view.id))('%s: the preset as served — its nine widgets in its order — leaves no cell empty, none between two cards, none after the last', (viewId) => {
      const measured = presetGrids.get(viewId);
      if (!measured) throw new Error(`No measurement of the page at the Expert preset at ${viewId}`);
      expect(measured.viewport).toBe(WEATHER_VIEWS.find((view) => view.id === viewId)!.width);
      expect(measured.keys).toEqual(presetFor('expert').filter((block) => !block.hidden).map((block) => block.key));
      expect({ between: measured.between, trailing: measured.trailing }, JSON.stringify(measured.placed)).toEqual({
        between: [],
        trailing: [],
      });
    });
  });

  // SMA-437, lot V3-07, step P5 (A-16, A-18, A-19; V3-07 § 7) — THE
  // CUSTOMIZE DRAWER as the app opens it from the header: its forty cases —
  // the Gardener's seven widgets and the Expert's nine, by day and by night,
  // in French and in English, at the five widths —, as it opens and once its
  // region has said a switch. The longest names (« Compteurs par variété »,
  // « À faire aujourd’hui ») wrap, never cut. Every text's contrast is read
  // on what is painted behind it; the keyboard is driven for real. Measured
  // in this group's own hook, once the Gardens' Chromes have closed — no
  // bound of its own.
  describe('the Customize drawer, as the app opens it (SMA-437, lot V3-07, P5 — A-16, A-18, A-19)', () => {
    const CASE_IDS = PANEL_CASES.map((panelCase) => panelCase.id);
    const caseOf = (id: string) => PANEL_CASES.find((candidate) => candidate.id === id)!;
    const panelOf = (viewId: string, caseId: string): PanelRun => {
      const measured = panelCases.get(viewId)?.get(caseId);
      if (!measured) throw new Error(`No measurement of the Customize drawer ${caseId} at ${viewId}: ${String(panelFailures.get(`panel-${viewId}`) ?? 'not run')}`);
      return measured;
    };
    const statesOf = (run: PanelRun) => [['rest', run.rest], ['said', run.said]] as const;
    /** The texts read under their floor — 4.5:1, or 3:1 for large text (WCAG 1.4.3) —, or on a ground that could not be read. */
    const contrastFaults = (measured: PanelMeasure) =>
      measured.texts
        .filter((text) => text.background === 'unreadable' || text.ratio < (text.large ? 3 : 4.5))
        .map((text) => `${text.label} ${text.color} on ${text.background}: ${text.ratio}:1`);
    /** Every run of white space as one space — the French no-break spaces included. */
    const plain = (text: string) => text.replace(/\s+/g, ' ');

    it('ran every viewport to its end: eight cases each — two formulas, by day and by night, in French and in English —, forty in all, as the drawer opens and once it speaks; in Inter, at the viewport it claims', () => {
      expect([...panelFailures.entries()].map(([id, reason]) => `${id}: ${String(reason)}`)).toEqual([]);
      expect(PANEL_CASES).toHaveLength(8);
      for (const view of WEATHER_VIEWS) {
        expect([...(panelCases.get(view.id)?.keys() ?? [])], view.id).toEqual(CASE_IDS);
        for (const id of CASE_IDS) {
          for (const [state, measured] of statesOf(panelOf(view.id, id))) {
            expect(measured.viewport, `${view.id} ${id} ${state}`).toBe(view.width);
            expect(measured.fontLoaded, `${view.id} ${id} ${state}: Inter not loaded`).toBe(true);
          }
        }
      }
    });

    it.each(WEATHER_VIEWS.map((view) => view.id))('%s: every case is clean, as it opens and once it speaks — no overlap, nothing clipped, nothing spilled, nothing beyond, no ellipsis; every text at 14 px or more, the size pills alone at 13 (V11)', (viewId) => {
      for (const id of CASE_IDS) {
        for (const [state, measured] of statesOf(panelOf(viewId, id))) {
          const label = `${viewId} ${id} ${state}`;
          expect(defects(measured), label).toEqual(clean);
          expect(measured.hardClipped, label).toBe(0);
          expect(measured.ellipsized, label).toEqual([]);
          expect(measured.smallFonts.filter((font) => font.px < (font.chip ? 13 : 14)), label).toEqual([]);
        }
      }
    });

    it.each(WEATHER_VIEWS.map((view) => view.id))('%s: the drawer takes the whole window under 600 px and 380 px from 600; nothing in it scrolls sideways', (viewId) => {
      const view = WEATHER_VIEWS.find((candidate) => candidate.id === viewId)!;
      for (const id of CASE_IDS) {
        for (const [state, measured] of statesOf(panelOf(viewId, id))) {
          const label = `${viewId} ${id} ${state}`;
          expect(measured.paper.rect.w, label).toBe(view.width < 600 ? view.width : 380);
          expect(measured.paper.overflowX, label).toBe(0);
          expect(measured.scrollers, label).toEqual([]);
        }
      }
    });

    it('lists every widget of the formula in the page’s order — seven at the Gardener, nine at the Expert —, the lock on Gardens and a switch on every other, the sizes the formula serves each, its own pressed (A-16)', () => {
      for (const view of WEATHER_VIEWS) {
        for (const id of CASE_IDS) {
          const { level } = caseOf(id);
          const capabilities = capabilitiesFor(level);
          const blocks = presetFor(level).filter((block) => permitsBlock(capabilities, block.key));
          const { rest } = panelOf(view.id, id);
          const label = `${view.id} ${id}`;
          expect(rest.rows.map((row) => row.key), label).toEqual(blocks.map((block) => block.key));
          expect(rest.rows, label).toHaveLength(level === 'expert' ? 9 : 7);
          rest.rows.forEach((row, index) => {
            const block = blocks[index]!;
            const sizes: readonly DashboardSize[] = sizesFor(block.key, capabilities) ?? [];
            expect(
              { control: row.control, shown: row.shown, pills: row.pills, pressed: row.pressed },
              `${label} ${row.key}`
            ).toEqual({
              control: block.key === 'gardens' ? 'lock' : 'switch',
              shown: !block.hidden,
              pills: sizes.length > 1 ? sizes.length : 0,
              pressed: sizes.length > 1 ? sizes.indexOf(block.size) : -1,
            });
          });
        }
      }
    });

    it('says the switch in its one region, on the note’s tint — « Compteurs par variété » masqué. / “Counts by variety” hidden. —, empty until then; the row stays where it was, switched off (A-19)', () => {
      for (const view of WEATHER_VIEWS) {
        for (const id of CASE_IDS) {
          const { lang } = caseOf(id);
          const { rest, said } = panelOf(view.id, id);
          const label = `${view.id} ${id}`;
          expect(rest.said, label).toBe('');
          expect(plain(said.said), label).toBe(lang === 'fr' ? '« Compteurs par variété » masqué.' : '“Counts by variety” hidden.');
          expect(said.rows.map((row) => row.key), label).toEqual(rest.rows.map((row) => row.key));
          expect(said.rows.find((row) => row.key === 'counters')?.shown, label).toBe(false);
        }
      }
    });

    it.each(WEATHER_VIEWS.map((view) => view.id))('%s: every text reads at 4.5:1 or more on what is painted behind it — 3:1 for large text —, by day and by night: the night drawer paints no veil (A-18, V14)', (viewId) => {
      for (const id of CASE_IDS) {
        const run = panelOf(viewId, id);
        for (const [state, measured] of statesOf(run)) {
          const label = `${viewId} ${id} ${state}`;
          expect(contrastFaults(measured), label).toEqual([]);
          // Never a pass on nothing: the drawer's secondary texts were read.
          expect(measured.texts.filter((text) => text.secondary).length, label).toBeGreaterThan(0);
        }
        expect(run.rest.paper.backgroundImage, `${viewId} ${id}`).toBe('none');
      }
    });

    it.each(WEATHER_VIEWS.map((view) => view.id))('%s: the keyboard, in a real engine — Space on a handle picks the row up and says where it would land; Escape cancels and leaves the drawer open; ▲ moves the widget on the page too; Space on a switch hides it, Enter on a pill sizes it — each said ONCE, the focus kept on the control', (viewId) => {
      const keyboard = panelKeyboards.get(viewId);
      if (!keyboard) throw new Error(`No keyboard scenario at ${viewId}: ${String(panelFailures.get(`panel-${viewId}`) ?? 'not run')}`);
      const step = ({ said, writes, focus, open }: PanelStep) => ({ said: plain(said), writes, focus, open });
      expect(step(keyboard.pickedUp), 'picked up').toEqual({
        said: '« Conseils » en cours de déplacement — relâchez pour le placer en 3ᵉ place, après « Jardins ».',
        writes: 1,
        focus: { key: 'tips', control: 'handle' },
        open: true,
      });
      expect(step(keyboard.cancelled), 'cancelled').toEqual({
        said: 'Déplacement de « Conseils » annulé.',
        writes: 1,
        focus: { key: 'tips', control: 'handle' },
        open: true,
      });
      expect(step(keyboard.moved), 'moved').toEqual({
        said: '« Conseils » passe en 2ᵉ place.',
        writes: 1,
        focus: { key: 'tips', control: 'up' },
        open: true,
      });
      expect(keyboard.moved.grid, 'moved: the page').toEqual(['weather', 'tips', 'gardens', 'month', 'todo', 'counters']);
      expect(step(keyboard.hidden), 'hidden').toEqual({
        said: '« Conseils » masqué.',
        writes: 1,
        focus: { key: 'tips', control: 'switch' },
        open: true,
      });
      expect(keyboard.hidden.grid, 'hidden: the page').toEqual(['weather', 'gardens', 'month', 'todo', 'counters']);
      expect(step(keyboard.sized), 'sized').toEqual({
        said: '« Météo » en Grand.',
        writes: 1,
        focus: { key: 'weather', control: 'pill:2' },
        open: true,
      });
      expect(keyboard.sized.pressed, 'sized: the pill pressed').toBe(2);
    });

    // SMA-437 — Alexandre, 30/09:
    // « un bouton ne change jamais de place sous le doigt ». Emptied 5 s after
    // its sentence, the note folded, and « Réinitialiser » under it moved up
    // with no gesture. The note now stays until the next sentence or until
    // the drawer closes; the button stays with it.
    it.each(WEATHER_VIEWS.map((view) => view.id))('%s: « Réinitialiser » never moves by itself — just after a switch and six seconds later, the note still says it and the button stands where it stood (PR #303, fix round 1, R1)', (viewId) => {
      const stay = panelStays.get(viewId);
      if (!stay) throw new Error(`No note-stays scenario at ${viewId}: ${String(panelFailures.get(`panel-${viewId}`) ?? 'not run')}`);
      const [top] = stay.reset;
      expect({ said: stay.said.map(plain), reset: stay.reset }).toEqual({
        said: ['« Compteurs par variété » masqué.', '« Compteurs par variété » masqué.'],
        reset: [top, top],
      });
      // The simulated clock drove the page: the save the switch set off left within the six seconds.
      expect(stay.saves[1], `saves ${JSON.stringify(stay.saves)}`).toBeGreaterThan(stay.saves[0]);
    });

    describe('the probes — the same checks see a drawer broken on purpose (SMA-446)', () => {
      const probe = (name: string) => {
        const measured = panelProbes.get(name);
        if (!measured) throw new Error(`No measurement for the probe ${name}: ${String(panelFailures.get('panel-360x780') ?? 'not run')}`);
        return measured;
      };

      it('the elevation veil put back on the night drawer: its secondary texts fall under 4.5:1 — reported', () => {
        const veiled = probe('panel-veil');
        expect(veiled.paper.backgroundImage).toContain('linear-gradient');
        expect(contrastFaults(veiled)).not.toEqual([]);
        expect(veiled.texts.filter((text) => text.secondary && text.ratio < 4.5).length).toBeGreaterThan(0);
      });

      it('a name no row can hold: reported — spilled, overlapping or clipped', () => {
        const found = defects(probe('panel-long-word'));
        expect([...found.overlaps, ...found.clipped, ...found.spills]).not.toEqual([]);
      });
    });
  });

  // SMA-437, lot V3-06 (A-21 to A-25; V3-06 § 6) — THE EDGES OF THE PAGE, as
  // the app mounts them, at the five widths, by day and by night, in French
  // and in English: the title « Mes Jardins » (A-24); Tips and To-do in
  // Large, their invitation stuck at the foot of their zone — at rest, and
  // with the zone scrolled to its end — or, for Tips, in the middle of the
  // card; the contrast of its every text; the focus kept above it (A-21 to
  // A-23, A-26). Measured in this group's own hook, once the drawer's Chromes
  // have closed — no bound of its own.
  describe('the edges of the page, as the app mounts them (SMA-437, lot V3-06 — A-21 to A-25)', () => {
    const RUN_IDS = EDGE_RUNS.map((run) => run.id);
    const edgesOf = (viewId: string, runId: string): EdgeMeasure => {
      const measured = edgeCases.get(viewId)?.get(runId);
      if (!measured) throw new Error(`No measurement of the edges ${runId} at ${viewId}: ${String(edgeFailures.get(`edges-${viewId}`) ?? 'not run')}`);
      return measured;
    };
    const tenth = (value: number) => Math.round(value * 10) / 10;
    /**
     * The foot's ground, as the engine computes it: the card at 92 %, the
     * invitation tint over it (V3-06's `.pin`). The engine keeps a colour's
     * alpha on eight bits: the day tint's 0.045 is painted 11/255, which it
     * writes 0.043; 0.92 and 0.07 come back as they were written.
     */
    const GROUND = {
      light: { colour: 'rgba(255, 255, 255, 0.92)', tint: 'rgba(41, 123, 77, 0.043)' },
      dark: { colour: 'rgba(22, 41, 74, 0.92)', tint: 'rgba(76, 180, 124, 0.07)' },
    } as const;

    /**
     * The checks of a foot — the SAME for the scenes and for the probe (the
     * rule of SMA-446): the card (b) at the foot, the zone's last child, seen
     * in the zone's view with its bottom on the zone's — stuck while the zone
     * scrolls, in the flow at its end —; once the zone is scrolled to its
     * end, after the last group, covering nothing.
     */
    const footFaults = (measured: EdgeCardMeasure, at: 'rest' | 'end'): string[] => {
      const { invite, zone } = measured;
      if (!invite) return ['no invitation drawn'];
      if (!zone) return ['no zone drawn'];
      const faults: string[] = [];
      if (invite.place !== 'foot') faults.push(`the invitation is the ${invite.place} card, not the foot`);
      if (!measured.last) faults.push('the foot is not the zone’s last child');
      const zoneBottom = tenth(zone.rect.y + zone.rect.h);
      const footBottom = tenth(invite.rect.y + invite.rect.h);
      if (invite.rect.y < zone.rect.y - 0.5 || footBottom > zoneBottom + 0.5) {
        faults.push(`the foot, ${invite.rect.y}–${footBottom}, leaves the zone’s view, ${zone.rect.y}–${zoneBottom}`);
      }
      if (Math.abs(footBottom - zoneBottom) > 0.5) faults.push(`the foot’s bottom at ${footBottom}, the zone’s at ${zoneBottom}`);
      if (at === 'end') {
        if (zone.scrollTop < zone.scrollH - zone.clientH - 1) faults.push(`the zone scrolled to ${zone.scrollTop} of ${zone.scrollH - zone.clientH}`);
        if (measured.lastGroupBottom !== null && invite.rect.y < measured.lastGroupBottom - 0.5) {
          faults.push(`at the end of the zone, the foot at ${invite.rect.y} covers the last group, down to ${measured.lastGroupBottom}`);
        }
      }
      return faults;
    };
    /** The texts read under their floor — 4.5:1, or 3:1 for large text (WCAG 1.4.3) —, or on a ground that could not be read. */
    const contrastFaults = (texts: PanelText[]) =>
      texts
        .filter((text) => text.background === 'unreadable' || text.ratio < (text.large ? 3 : 4.5))
        .map((text) => `${text.label} ${text.color} on ${text.background}: ${text.ratio}:1`);
    /**
     * What the product names and may cut, as the scenes' harness admits it:
     * a widget's title before its chip, a garden's name in its group's header
     * (`A3Expert.dc.html`, `.tips-gh b` — nowrap, ellipsis). Any other
     * ellipsis is a fault — the invitation's own texts wrap, never cut.
     */
    const ADMITTED_CUTS = new Set([
      'Conseils',
      'Tips',
      'À faire aujourd’hui',
      'To do today',
      ...edgesSceneData('full').data.gardens.map((garden) => garden.name),
    ]);
    /** Clean as every card of the page: no overlap, nothing cut for good, nothing spilled, nothing beyond, no ellipsis but the admitted ones. */
    const cardFaults = (measured: EdgeCardMeasure) => ({
      ...defects(measured),
      hardClipped: measured.hardClipped,
      ellipsized: measured.ellipsized.map((cut) => cut.text.replace(/^"|"$/g, '')).filter((text) => !ADMITTED_CUTS.has(text)),
    });
    const cardClean = { ...clean, hardClipped: 0, ellipsized: [] };
    /** The invitation's texts under 14 px (V11) — none: its title is 16, its body and its gesture 14. */
    const smallTexts = (measured: EdgeCardMeasure) => (measured.invite?.texts ?? []).filter((text) => text.px < 14).map((text) => `${text.label} ${text.px} px`);

    it('ran every viewport to its end: four runs each — by day and by night, in French and in English —, twenty in all; in Inter, at the viewport it claims', () => {
      expect([...edgeFailures.entries()].map(([id, reason]) => `${id}: ${String(reason)}`)).toEqual([]);
      expect(EDGE_RUNS).toHaveLength(4);
      for (const view of WEATHER_VIEWS) {
        expect([...(edgeCases.get(view.id)?.keys() ?? [])], view.id).toEqual(RUN_IDS);
        for (const id of RUN_IDS) {
          const { title, tips } = edgesOf(view.id, id);
          expect(title.viewport, `${view.id} ${id}`).toBe(view.width);
          expect(title.fontLoaded, `${view.id} ${id}: Inter not loaded`).toBe(true);
          const { todo } = edgesOf(view.id, id);
          for (const [state, measured] of [['tips rest', tips.rest], ['tips end', tips.end], ['tips empty', tips.empty], ['todo rest', todo.rest], ['todo end', todo.end]] as const) {
            expect(measured.viewport, `${view.id} ${id} ${state}`).toBe(view.width);
            expect(measured.fontLoaded, `${view.id} ${id} ${state}: Inter not loaded`).toBe(true);
          }
        }
      }
    });

    it.each(WEATHER_VIEWS.map((view) => view.id))('%s: Tips in Large names Balcon sud in ONE card (b) at the foot of its zone — the zone’s last child, seen at its bottom at rest and after the last group once scrolled to its end —, on the invitation tint over the card at 92 %, blurred 7 px; the card clean both ways; by day and by night, in French and in English (A-21)', (viewId) => {
      for (const run of EDGE_RUNS) {
        const { rest, end } = edgesOf(viewId, run.id).tips;
        const label = `${viewId} ${run.id}`;
        expect({ rest: footFaults(rest, 'rest'), end: footFaults(end, 'end') }, label).toEqual({ rest: [], end: [] });
        const invite = rest.invite!;
        const ground = GROUND[run.theme];
        expect(
          { position: invite.position, bottom: invite.bottom, backgroundColor: invite.backgroundColor, backgroundImage: invite.backgroundImage, backdropFilter: invite.backdropFilter },
          label
        ).toEqual({
          position: 'sticky',
          bottom: '0px',
          backgroundColor: ground.colour,
          backgroundImage: `linear-gradient(${ground.tint}, ${ground.tint})`,
          backdropFilter: 'blur(7px)',
        });
        expect(invite.texts[0]?.label, label).toContain(run.lang === 'fr' ? 'Sans l’orientation de « Balcon sud »' : 'Without the orientation of “Balcon sud”');
        expect({ rest: cardFaults(rest), end: cardFaults(end) }, label).toEqual({ rest: cardClean, end: cardClean });
        expect(smallTexts(rest), label).toEqual([]);
      }
    });

    it.each(WEATHER_VIEWS.map((view) => view.id))('%s: To-do in Large names Balcon sud in ONE card (b) at the foot of its zone — the zone’s last child, seen at its bottom at rest and after the last group once scrolled to its end —, on the same ground as Tips’ foot; the card clean both ways; by day and by night, in French and in English (A-22)', (viewId) => {
      for (const run of EDGE_RUNS) {
        const { rest, end } = edgesOf(viewId, run.id).todo;
        const label = `${viewId} ${run.id}`;
        expect({ rest: footFaults(rest, 'rest'), end: footFaults(end, 'end') }, label).toEqual({ rest: [], end: [] });
        const invite = rest.invite!;
        const ground = GROUND[run.theme];
        expect(
          { position: invite.position, bottom: invite.bottom, backgroundColor: invite.backgroundColor, backgroundImage: invite.backgroundImage, backdropFilter: invite.backdropFilter },
          label
        ).toEqual({
          position: 'sticky',
          bottom: '0px',
          backgroundColor: ground.colour,
          backgroundImage: `linear-gradient(${ground.tint}, ${ground.tint})`,
          backdropFilter: 'blur(7px)',
        });
        expect(invite.texts[0]?.label, label).toContain(run.lang === 'fr' ? 'Sans la météo de Balcon sud, ses arrosages' : 'Without the weather of Balcon sud, its water');
        expect({ rest: cardFaults(rest), end: cardFaults(end) }, label).toEqual({ rest: cardClean, end: cardClean });
        expect(smallTexts(rest), label).toEqual([]);
      }
    });

    it('both zones scroll at rest wherever the card is pinned, from 600 px, in this scene — the case the foot exists for, seen at every such width —, never on a phone, where the Large card takes its height and the foot follows the last group in the flow', () => {
      for (const key of ['tips', 'todo'] as const) {
        const scrolling = new Set<string>();
        for (const view of WEATHER_VIEWS) {
          for (const run of EDGE_RUNS) {
            const { zone, invite, lastGroupBottom } = edgesOf(view.id, run.id)[key].rest;
            const label = `${key} ${view.id} ${run.id}: the zone ${zone?.scrollH} px of content for ${zone?.clientH}`;
            const scrolls = zone !== null && zone.scrollH > zone.clientH + 1;
            if (view.width < 600) {
              expect(scrolls, label).toBe(false);
              expect(invite!.rect.y, label).toBeGreaterThanOrEqual(lastGroupBottom! - 0.5);
            } else {
              expect(scrolls, label).toBe(true);
              scrolling.add(view.id);
            }
          }
        }
        expect([...scrolling], key).toEqual(['600x1024', '1024x768', '1280x800']);
      }
    });

    it.each(WEATHER_VIEWS.map((view) => view.id))('%s: Tips with nothing to say names its three gardens in ONE card (b) in the MIDDLE of the card — 520 px at most, centred in the space above the foot —, the card clean; by day and by night, in French and in English (A-23)', (viewId) => {
      for (const run of EDGE_RUNS) {
        const { empty } = edgesOf(viewId, run.id).tips;
        const label = `${viewId} ${run.id}`;
        expect(empty.zone, label).toBeNull();
        expect(empty.invite?.place, label).toBe('middle');
        expect(empty.invite!.rect.w, label).toBeLessThanOrEqual(520);
        const { left, right, top, bottom } = empty.middle!;
        expect({ across: tenth(Math.abs(left - right)) <= 1, down: tenth(Math.abs(top - bottom)) <= 1 }, `${label}: ${JSON.stringify(empty.middle)}`).toEqual({ across: true, down: true });
        expect(empty.invite!.texts[0]?.label, label).toContain(run.lang === 'fr' ? 'Sans l’orientation de « Terrasse », « Balcon' : 'Without the orientation of “Terrasse”, “Balc');
        expect(cardFaults(empty), label).toEqual(cardClean);
        expect(smallTexts(empty), label).toEqual([]);
      }
    });

    it.each(WEATHER_VIEWS.map((view) => view.id))('%s: every text of the invitation — its title, its body, its gesture — reads at 4.5:1 or more on what is painted behind it: the two feet over the card at 92 %, the middle card on its ground; by day and by night (A-21 [P])', (viewId) => {
      for (const run of EDGE_RUNS) {
        const { tips, todo } = edgesOf(viewId, run.id);
        for (const [form, measured] of [['tips foot', tips.rest], ['tips middle', tips.empty], ['todo foot', todo.rest]] as const) {
          const texts = measured.invite?.texts ?? [];
          const label = `${viewId} ${run.id} ${form}`;
          expect(texts.length, label).toBe(3);
          expect(contrastFaults(texts), label).toEqual([]);
        }
      }
    });

    // WCAG 2.4.11 (Focus Not Obscured), the criterion the page's sticky bar
    // holds with its `scroll-padding-top`: measured in this engine before
    // the zone had its own, a « Voir la case » under the foot took the focus
    // and stayed wholly hidden — it was « in view » of the zone, which did
    // not move.
    it.each(WEATHER_VIEWS.map((view) => view.id))('%s: a control of the zone focused at the keyboard — a link of Tips, a checkbox of To-do — is never wholly hidden under the foot: the zone’s scroll-padding brings it above (WCAG 2.4.11)', (viewId) => {
      for (const run of EDGE_RUNS) {
        for (const key of ['tips', 'todo'] as const) {
          const { focus } = edgesOf(viewId, run.id)[key];
          const label = `${viewId} ${run.id} ${key}`;
          expect(focus.focused, label).toBeGreaterThan(0);
          expect(focus.hidden, label).toEqual([]);
        }
      }
    });

    it('the probe — the foot made static, the last row of a zone that scrolls —: at rest it leaves the zone’s view, reported by the same check (SMA-446)', () => {
      if (!edgeProbe) throw new Error(`No measurement of the probe foot-static: ${String(edgeFailures.get('edges-1280x800') ?? 'not run')}`);
      expect(edgeProbe.invite?.position).toBe('static');
      expect(footFaults(edgeProbe, 'rest')).not.toEqual([]);
    });

    it.each(WEATHER_VIEWS.map((view) => view.id))('%s: the title — « Mes Jardins », « My Gardens » — at 28 px under 600 px and 34 px from 600, the h4’s line of 1.235, bold, on one line; by day and by night (A-24)', (viewId) => {
      const view = WEATHER_VIEWS.find((candidate) => candidate.id === viewId)!;
      const px = view.width < 600 ? 28 : 34;
      for (const run of EDGE_RUNS) {
        const { title } = edgesOf(viewId, run.id);
        expect(
          { text: title.text, px: title.px, line: title.line, weight: title.weight, lines: title.lines },
          `${viewId} ${run.id}`
        ).toEqual({ text: run.lang === 'fr' ? 'Mes Jardins' : 'My Gardens', px, line: Math.round(px * 1.235 * 10) / 10, weight: 700, lines: 1 });
      }
    });
  });

  // SMA-432 (contract v3, A-35) — A GARDEN'S WHOLE ROW OPENS IT AND LIGHTS UP,
  // in the Large and in the Full width of the Gardens widget. Alexandre,
  // 16/09: « cliquer partout dans la ligne […] SAUF si le curseur est
  // au-dessus du bouton de modification ou de suppression. Il ne faut pas que
  // 2 actions se lancent en même temps […] pas d'effet hover de la ligne quand
  // le user est au-dessus des boutons, juste des effets sur les boutons ».
  // jsdom holds the structure and the rules the row emits
  // (`GardensDashboard.gardensRows.test.tsx`); what only an engine can say is
  // said here, under a REAL pointer and a REAL keyboard: which element takes
  // the pointer at each point of a row, what paints the row then, where a
  // click leads. The scene is the edges' `full` one — five gardens, the first
  // described and located, the second without a city. Measured in this
  // group's own hook, once the edges' Chromes have closed — no bound of its
  // own.
  describe('a garden’s whole row opens it and lights up, under a real pointer and a real keyboard (SMA-432 — A-35)', () => {
    /** The theme's `surfaceSubtle`, as the engine computes a colour. */
    const tokenOf = (viewId: string) => `rgb(${hex(createAppTheme(viewOfRows(viewId).theme).palette.surfaceSubtle).join(', ')})`;
    /** The fade before the frozen actions cell, as the engine computes it when it ends on `color`. */
    const fadeTo = (color: string) => `linear-gradient(to right, rgba(0, 0, 0, 0), ${color})`;
    const viewOfRows = (viewId: string) => ROWS_VIEWS.find((view) => view.id === viewId)!;
    const rowsOf =(viewId: string, caseId: string): RowsRun => {
      const run = rowsCases.get(viewId)?.get(caseId);
      if (!run) {
        const why = rowsFailures.get(`rows-${viewId} ${caseId}`) ?? rowsFailures.get(`rows-${viewId}`) ?? 'not run';
        throw new Error(`No measurement of the rows for ${caseId} at ${viewId}: ${String(why)}`);
      }
      return run;
    };
    /** Where the whole row opens its garden: the Large and the Full width in every window, and again in Edit mode. */
    const WHOLE_ROW = ROWS_VIEWS.flatMap((view) => [
      ...(['large', 'wide'] as const).map((size) => ({ id: `${view.id} ${size}`, viewId: view.id, caseId: size as string })),
      ...(view.id === ROWS_EDIT_VIEW
        ? (['large', 'wide'] as const).map((size) => ({ id: `${view.id} ${size}, in Edit mode`, viewId: view.id, caseId: `${size}/edit` }))
        : []),
    ]);
    /** The windows where the Medium and the Small are read. */
    const FOUR_SIZES = ROWS_VIEWS.filter((view) => view.sizes.includes('medium')).map((view) => view.id);
    /** The data zones of a row: a table row's cells but its actions cell; the one zone of the other forms. */
    const zonesOf = (rest: GardenRowsMeasure, row: number) => (rest.form === 'table' ? rest.rows[row]!.grounds.length - 1 : 1);
    /** The names the controls of a garden's row carry, and the titles of the dialogs they open. */
    const namesOf = (garden: string) => ({
      pencil: `${fr.gardens.edit} ${garden}`,
      bin: `${fr.gardens.delete} ${garden}`,
      add: fr.dashboard.blocks.weather.cellAddNamed.replace('{{name}}', garden),
      located: fr.dashboard.blocks.weather.cellEditNamed.replace('{{name}}', garden),
      location: fr.dashboard.location.titleGarden.replace('{{name}}', garden),
    });

    /**
     * The rows as measured `now`, held against the rows at `rest`: the row
     * `lit` — none when null — must carry the token on everything that paints
     * its ground, the fade before its frozen cell ending on it; every other
     * row must be painted as it was at rest.
     */
    function litFaults(now: GardenRowsMeasure | null | undefined, rest: GardenRowsMeasure, lit: number | null, token: string): string[] {
      if (!now) return ['not measured'];
      // The same rows, each with as many grounds as at rest, BEFORE any colour:
      // a measure that lost the lit row would otherwise have nothing to fault.
      const shape = (measure: GardenRowsMeasure) => measure.rows.map((row) => `${row.name} (${row.grounds.length})`);
      if (shape(now).join(' | ') !== shape(rest).join(' | ')) {
        return [`measured [${shape(now).join(' | ')}], where the rest had [${shape(rest).join(' | ')}]`];
      }
      const faults: string[] = [];
      now.rows.forEach((row, index) => {
        row.grounds.forEach((ground, rank) => {
          const was = rest.rows[index]!.grounds[rank]!;
          const where = `${row.name}, <${ground.tag}> #${rank}${ground.actions ? ', the actions' : ''}`;
          if (index === lit) {
            if (ground.color !== token) faults.push(`${where}: ${ground.color}, not the token ${token}`);
            if (ground.fade !== null && ground.fade !== fadeTo(token)) faults.push(`${where}: its fade is ${ground.fade}`);
          } else {
            if (ground.color !== was.color) faults.push(`${where}: ${ground.color}, where it was ${was.color} at rest`);
            if (ground.fade !== was.fade) faults.push(`${where}: its fade is ${ground.fade}, where it was ${was.fade} at rest`);
          }
        });
      });
      return faults;
    }

    it('ran every window to its end: the four sizes at 1 280 px by day and by night, the Large and the Full width on a phone and in Edit mode — a table, a phone’s rows, a Medium list, a Small card without a row', () => {
      expect([...rowsFailures.entries()].map(([id, reason]) => `${id}: ${String(reason)}`)).toEqual([]);
      for (const view of ROWS_VIEWS) {
        const expected: Record<string, { form: string; rows: number }> = {
          small: { form: 'none', rows: 0 },
          medium: { form: 'list', rows: 3 },
          large: { form: 'table', rows: 5 },
          wide: { form: view.width < 600 ? 'rows' : 'table', rows: 5 },
        };
        for (const size of view.sizes) {
          const { rest } = rowsOf(view.id, size);
          expect({ viewport: rest.viewport, form: rest.form, rows: rest.rows.length }, `${view.id} ${size}`).toEqual({ viewport: view.width, ...expected[size] });
        }
      }
      for (const size of ['large', 'wide']) expect(rowsOf(ROWS_EDIT_VIEW, `${size}/edit`).rest.form, `${size}, in Edit mode`).toBe('table');
    });

    it.each(WHOLE_ROW)('$id: every point of a row’s data zone opens that row’s garden — the middle, the four corners and the very edge of each zone, in every row: no strip is dead before the actions —, and a point that lies on a control is the control’s', ({ viewId, caseId }) => {
      const { rest, hits } = rowsOf(viewId, caseId);
      expect(hits).toHaveLength(rest.rows.length);
      hits.forEach((row, index) => {
        const { name } = rest.rows[index]!;
        const data = row.filter((hit) => hit.zone >= 0);
        expect(data, name).toHaveLength(zonesOf(rest, index) * 6);
        expect(
          data.filter((hit) => hit.kind !== (hit.onControl ? 'control' : 'opens')).map((hit) => `zone ${hit.zone}, ${hit.at}: ${hit.kind} (${hit.what})`),
          name
        ).toEqual([]);
      });
    });

    it.each(WHOLE_ROW)('$id: the pencil, the bin, « Ajouter » and the MÉTÉO button of a located garden each take the pointer at their middle; the chevron opens the garden; and the garden’s name is ITSELF under the pointer — the row’s one exposed link, not a hidden one laid over it', ({ viewId, caseId }) => {
      const { rest, parts } = rowsOf(viewId, caseId);
      const unlocated = namesOf(gardenOf(rest.rows[UNLOCATED_ROW]!.name));
      const described = namesOf(gardenOf(rest.rows[DESCRIBED_ROW]!.name));
      expect(parts).toEqual({
        pencil: { onControl: true, kind: 'control', what: unlocated.pencil },
        bin: { onControl: true, kind: 'control', what: unlocated.bin },
        add: { onControl: true, kind: 'control', what: unlocated.add },
        located: { onControl: true, kind: 'control', what: described.located },
        chevron: { onControl: false, kind: 'opens', what: 'chevron' },
        name: { onControl: false, kind: 'opens', what: 'name' },
      });
    });

    it.each(WHOLE_ROW)('$id: one link per row is told to assistive technology and stands in the tab order; every other is hidden and out of it; all lead to the row’s garden — and in the actions zone the pointer finds no link but the chevron', ({ viewId, caseId }) => {
      const { rest, hits } = rowsOf(viewId, caseId);
      rest.rows.forEach((row, index) => {
        expect(row.links.filter((link) => !link.hidden || link.tabIndex >= 0), row.name).toEqual([{ href: row.href, hidden: false, tabIndex: 0, chevron: false }]);
        expect(row.links.filter((link) => link.href !== row.href), row.name).toEqual([]);
        expect(row.links.filter((link) => link.chevron), row.name).toHaveLength(1);
        // The middle and the four corners of the actions zone: a link laid
        // over it would take the clicks meant for the pencil and the bin.
        const actions = hits[index]!.filter((hit) => hit.zone === -1);
        expect(actions, row.name).toHaveLength(5);
        expect(actions.filter((hit) => hit.kind === 'opens' && hit.what !== 'chevron').map((hit) => `${hit.at}: ${hit.what}`), row.name).toEqual([]);
      });
    });

    it.each(WHOLE_ROW)('$id: the real pointer on a data cell, on the name, on the chevron or on the description lights the whole row — every cell at the theme’s `surfaceSubtle`, the frozen actions cell and its fade with them — and no other row', ({ viewId, caseId }) => {
      const { rest, pointer } = rowsOf(viewId, caseId);
      const token = tokenOf(viewId);
      // At rest nothing that paints a row's ground is at the token: a lit row is told from one at rest.
      expect(rest.rows.flatMap((row) => row.grounds).filter((ground) => ground.color === token)).toEqual([]);
      for (const [part, lit] of [['zone', UNLOCATED_ROW], ['name', UNLOCATED_ROW], ['chevron', UNLOCATED_ROW], ['description', DESCRIBED_ROW]] as const) {
        expect(litFaults(pointer[part], rest, lit, token), `the pointer on the ${part}`).toEqual([]);
      }
    });

    it.each(WHOLE_ROW)('$id: the real pointer on the pencil, on the bin or on a MÉTÉO button leaves every row at rest — the button’s own effects alone', ({ viewId, caseId }) => {
      const { rest, pointer } = rowsOf(viewId, caseId);
      for (const part of ['pencil', 'bin', 'add', 'located']) {
        expect(litFaults(pointer[part], rest, null, tokenOf(viewId)), `the pointer on ${part}`).toEqual([]);
      }
    });

    it.each(WHOLE_ROW)('$id: the highlight is immediate — nothing that paints a row’s ground declares a transition, at rest nor lit', ({ viewId, caseId }) => {
      const { rest, pointer } = rowsOf(viewId, caseId);
      for (const measured of [rest, pointer.zone]) {
        expect(measured?.rows.flatMap((row) => row.grounds.map((ground) => ground.transition)).filter((duration) => duration !== '0s')).toEqual([]);
      }
    });

    it.each(WHOLE_ROW)('$id: the real Tab key goes from a row’s link through its description, its MÉTÉO button, its pencil and its bin to the next row’s link — the one link of a row in the tab order', ({ viewId, caseId }) => {
      const { rest, keyboard } = rowsOf(viewId, caseId);
      const first = namesOf(gardenOf(rest.rows[DESCRIBED_ROW]!.name));
      // On a phone the MÉTÉO cell stands among the row's chips, before its description.
      const between = rest.form === 'rows' ? [first.located, 'description', first.pencil, first.bin] : ['description', first.located, first.pencil, first.bin];
      expect(keyboard.stops.map((stop) => `${stop.row}: ${stop.on}`)).toEqual([...between.map((on) => `${DESCRIBED_ROW}: ${on}`), `${UNLOCATED_ROW}: name`]);
    });

    it.each(WHOLE_ROW)('$id: the row’s link focused at the keyboard lights its row as the pointer does and keeps its focus ring; a button focused lights no row', ({ viewId, caseId }) => {
      const { rest, keyboard } = rowsOf(viewId, caseId);
      const token = tokenOf(viewId);
      expect(keyboard.link?.focus).toEqual({ row: UNLOCATED_ROW, on: 'name', visible: true, outline: 'auto' });
      expect(litFaults(keyboard.link, rest, UNLOCATED_ROW, token), 'the focus on the row’s link').toEqual([]);
      expect(keyboard.pencil?.focus.visible, 'the focus on a pencil').toBe(true);
      expect(litFaults(keyboard.pencil, rest, null, token), 'the focus on a pencil').toEqual([]);
    });

    it.each(WHOLE_ROW)('$id: the row the keyboard lit is at rest while the real pointer is on its pencil — the button’s own effects alone, the name keeping its focus ring — and lit again once the pointer has left', ({ viewId, caseId }) => {
      const { rest, keyboard } = rowsOf(viewId, caseId);
      const token = tokenOf(viewId);
      const onName = { row: UNLOCATED_ROW, on: 'name', visible: true, outline: 'auto' };
      expect(keyboard.yielded?.focus, 'the pointer on the pencil').toEqual(onName);
      expect(litFaults(keyboard.yielded, rest, null, token), 'the pointer on the pencil').toEqual([]);
      expect(keyboard.back?.focus, 'the pointer away').toEqual(onName);
      expect(litFaults(keyboard.back, rest, UNLOCATED_ROW, token), 'the pointer away').toEqual([]);
    });

    it.each(WHOLE_ROW)('$id: a real click on a row’s data — a data cell, the name, the description, the chevron — leads to its garden’s planner and opens no dialog', ({ viewId, caseId }) => {
      const { rest, clicks } = rowsOf(viewId, caseId);
      const opened = { dialog: null, route: rest.rows[UNLOCATED_ROW]!.href };
      expect(opened.route).toMatch(/^\/gardens\/[^/]+\/planner$/);
      expect({ zone: clicks.zone, name: clicks.name, chevron: clicks.chevron, description: clicks.description }).toEqual({
        zone: opened,
        name: opened,
        chevron: opened,
        description: { dialog: null, route: rest.rows[DESCRIBED_ROW]!.href },
      });
    });

    it.each(WHOLE_ROW)('$id: no link hidden from assistive technology holds the focus after a real click — on a data cell, the chevron or the description it stays where it was; on the name it goes to the name', ({ viewId, caseId }) => {
      const { rest, pressed } = rowsOf(viewId, caseId);
      const described = namesOf(gardenOf(rest.rows[DESCRIBED_ROW]!.name));
      // `cover` and `chevron` are the row's hidden links: an element a screen
      // reader is not told of must never be where the focus stands.
      for (const part of ['zone', 'chevron', 'description']) {
        expect(['cover', 'chevron'], `a click on the ${part}`).not.toContain(pressed[part]?.on);
        expect(pressed[part], `a click on the ${part}`).toBeDefined();
      }
      // The first click finds the focus on nothing, and leaves it there.
      expect(pressed.zone).toMatchObject({ row: -1, on: 'nothing' });
      expect(pressed.name).toMatchObject({ row: UNLOCATED_ROW, on: 'name' });
      // The chevron is clicked after the name, the description after the MÉTÉO
      // button of a located garden: each leaves the focus where the click
      // before it had put it — not merely off the hidden links.
      expect(pressed.chevron, 'a click on the chevron').toEqual(pressed.name);
      // Its dialog closed, the MÉTÉO button has the focus back: the
      // description's click is held against a focus that stands on a control —
      // two clicks that both left it on nothing would be equal too.
      expect(pressed.located, 'a click on the MÉTÉO button of a located garden').toMatchObject({ row: DESCRIBED_ROW, on: described.located });
      expect(pressed.description, 'a click on the description').toEqual(pressed.located);
    });

    it.each(WHOLE_ROW)('$id: a real click on the pencil opens the rename dialog, on the bin the deletion, on a MÉTÉO button the location of that garden — and the route does not move', ({ viewId, caseId }) => {
      const { rest, clicks } = rowsOf(viewId, caseId);
      const unlocated = namesOf(gardenOf(rest.rows[UNLOCATED_ROW]!.name));
      const described = namesOf(gardenOf(rest.rows[DESCRIBED_ROW]!.name));
      expect({ pencil: clicks.pencil, bin: clicks.bin, add: clicks.add, located: clicks.located }).toEqual({
        pencil: { dialog: fr.gardens.editDialogTitle, route: DASHBOARD_ROUTE },
        bin: { dialog: fr.gardens.deleteDialog.title, route: DASHBOARD_ROUTE },
        add: { dialog: unlocated.location, route: DASHBOARD_ROUTE },
        located: { dialog: described.location, route: DASHBOARD_ROUTE },
      });
    });

    it.each(WHOLE_ROW)('$id: the description keeps its tooltip — under the real pointer, and under the keyboard’s focus', ({ viewId, caseId }) => {
      const { rest, tooltip } = rowsOf(viewId, caseId);
      const garden = gardenOf(rest.rows[DESCRIBED_ROW]!.name);
      const description = edgesSceneData('full').data.gardens.find((candidate) => candidate.name === garden)?.description;
      expect(description).toBeTruthy();
      expect(tooltip).toEqual({ pointer: description, keyboard: description });
    });

    it.each(WHOLE_ROW)('$id: a MÉTÉO button scrolled under the frozen actions column is covered by it — the column takes the pointer there; on a phone the Large’s table brings every row’s button under it', ({ viewId, caseId }) => {
      const { rest, underFrozen } = rowsOf(viewId, caseId);
      if (rest.form !== 'table') {
        expect(underFrozen).toEqual([]);
        return;
      }
      expect(underFrozen).toHaveLength(rest.rows.length);
      // `none`: the table does not scroll far enough to bring the button there.
      expect(underFrozen.filter((found) => found !== 'frozen' && found !== 'none')).toEqual([]);
      // Never a guard that guards nothing: in a phone's 328 px card it does.
      if (viewOfRows(viewId).width < 600) expect(underFrozen).toEqual(rest.rows.map(() => 'frozen'));
    });

    it.each(FOUR_SIZES)('%s: the Medium is as it was — the pointer on a row lights that row’s link at the token, and no other; on the chevron, the pencil or the bin, none; the keyboard’s focus, none; no transition; two links a row; a click on the row or on the chevron opens the garden, on the pencil and the bin their dialogs', (viewId) => {
      const { rest, hits, parts, pointer, keyboard, clicks } = rowsOf(viewId, 'medium');
      const token = tokenOf(viewId);
      const unlocated = namesOf(gardenOf(rest.rows[UNLOCATED_ROW]!.name));
      const first = namesOf(gardenOf(rest.rows[DESCRIBED_ROW]!.name));
      const opened = { dialog: null, route: rest.rows[UNLOCATED_ROW]!.href };
      expect(rest.rows.map((row) => row.links)).toEqual(
        rest.rows.map((row) => [
          { href: row.href, hidden: false, tabIndex: 0, chevron: false },
          { href: row.href, hidden: true, tabIndex: -1, chevron: true },
        ])
      );
      expect(hits.flat().filter((hit) => (hit.zone >= 0 ? hit.kind !== 'opens' : hit.kind === 'opens' && hit.what !== 'chevron'))).toEqual([]);
      expect(parts).toEqual({
        pencil: { onControl: true, kind: 'control', what: unlocated.pencil },
        bin: { onControl: true, kind: 'control', what: unlocated.bin },
        chevron: { onControl: false, kind: 'opens', what: 'chevron' },
      });
      expect(rest.rows.flatMap((row) => row.grounds).filter((ground) => ground.color === token || ground.transition !== '0s')).toEqual([]);
      expect(litFaults(pointer.zone, rest, UNLOCATED_ROW, token), 'the pointer on the row').toEqual([]);
      for (const part of ['chevron', 'pencil', 'bin']) expect(litFaults(pointer[part], rest, null, token), `the pointer on the ${part}`).toEqual([]);
      expect(keyboard.stops.map((stop) => `${stop.row}: ${stop.on}`)).toEqual([`${DESCRIBED_ROW}: ${first.pencil}`, `${DESCRIBED_ROW}: ${first.bin}`, `${UNLOCATED_ROW}: name`]);
      expect(litFaults(keyboard.link, rest, null, token), 'the focus on the row’s link').toEqual([]);
      expect(clicks).toEqual({
        zone: opened,
        chevron: opened,
        pencil: { dialog: fr.gardens.editDialogTitle, route: DASHBOARD_ROUTE },
        bin: { dialog: fr.gardens.deleteDialog.title, route: DASHBOARD_ROUTE },
      });
    });

    it.each(FOUR_SIZES)('%s: the Medium’s chevron, hidden from assistive technology there too, does not hold the focus after a real click — it stays on the row’s link, clicked before it', (viewId) => {
      const { pressed } = rowsOf(viewId, 'medium');
      expect(pressed.zone).toMatchObject({ row: UNLOCATED_ROW, on: 'name' });
      expect(pressed.chevron).toMatchObject({ row: UNLOCATED_ROW, on: 'name' });
    });

    it.each(FOUR_SIZES)('%s: the Small lights nothing — the pointer on its link, then on its card, puts the token on no element of it', (viewId) => {
      const { rest, pointer } = rowsOf(viewId, 'small');
      const token = tokenOf(viewId);
      for (const part of ['link', 'card']) {
        expect(pointer[part]?.painted[token] ?? 0, `the pointer on the ${part}`).toBe(rest.painted[token] ?? 0);
      }
      expect(Object.keys(rest.painted).length).toBeGreaterThan(0);
    });
  });
});
