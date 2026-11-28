import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACTIONS_SCENES, GRID_SCENES, HEADER_SCENES, LAYOUT_SCENES, PANEL_SCENES, gardensListOf, wideVarietiesOf } from './scenes';
import { monthCalendar } from '../../components/Dashboard/blocks/plantCalendar';
import { EMPTY_WEATHER_DATA } from '../../types/DashboardWeather';
import { ACTIONS_PROBES, FORCED_ACTION_LABEL, PROBE_SCENES, WIDE_LINE, WIDE_SHORT_HEIGHT } from './probes';
import type { ActionsMeasure, GridMeasure, HeaderMeasure, PanelMeasure, SceneMeasure } from './harness';
import type { FocusMeasure } from './focusProbe';
import { DRAWN_AT_REST, VISIBLE_OVERLAP_PX, type CardMeasure } from './measure';
import { sizesFor } from '../fixtures/formulas';
import type { DashboardBlockKey } from '../../types/Dashboard';
import en from '../../i18n/en.json';
import fr from '../../i18n/fr.json';
import {
  IS_CI,
  buildHarness,
  findChrome,
  makeOutDir,
  measureRun,
  removeOutDir,
  terminateChildren,
  writePage,
  type LayoutRun,
} from './chrome.mjs';

/**
 * SMA-336 mobile lot, step 7 (pre-flight D7) — the dashboard's LAYOUT, measured
 * in a real engine.
 *
 * jsdom lays nothing out: every rect it answers is zero, so the design-freeze
 * suites can pin what the CSS DECLARES and never what it DRAWS. The visual
 * pass of 20/09 found four defects the declarations could not see — six hour
 * slots printed on one another, an invitation over a tip, « +N tâches → » over
 * the last task, month labels over month labels — and the pre-flight measured
 * them with this harness before fixing them. It stays, so they cannot return.
 *
 * How: `harness.tsx` is bundled ONCE with Vite into a single script (no
 * server, no new dependency — `vite` is what builds the app), written into a
 * `file://` page with the app's own Inter faces, and opened in Chrome headless
 * with `--dump-dom` (`chrome.mjs`). The page mounts the thirty scenes of
 * `scenes.tsx` through the real `DashboardGrid`, one after the other, and
 * measures each card with `measure.ts`; the dump is one `<pre>` of results.
 * Six runs, in parallel: French at 360 and 390 px (the two phone widths of
 * the visual pass; the phone is emulated on the `#page` width because
 * headless Chrome opens no window under 500 px, and 500 is still under the
 * 600 px breakpoint), French at 1280 px (the desktop — its 24 scenes at zero
 * on `5282852` are pinned here, and the four this lot corrected), English at
 * 360, where « 2 PM » is wider than « 14 h » — and, for the harness's own
 * guards (fix round 1, #4 and #8), French at 360 a SECOND time, identical,
 * and French at 360 with the wall clock told another day. Day and night were
 * measured identical on 290 runs by the pre-flight, so the light theme alone
 * runs.
 *
 * What it asserts, scene by scene, at every width: NO visible overlap between
 * two atoms of a card, NOTHING clipped by the card or by an `overflow:
 * hidden` ancestor (an ellipsis is not a clip; a scrolling zone's fold is not
 * a clip), NO text drawn past its block, NOTHING below the card's edge.
 * Contacts under {@link VISIBLE_OVERLAP_PX} — line boxes touching without a
 * glyph under another — are reported, not failed.
 *
 * The instrument is checked too (fix round 2, #11; fix round 3, #12; SMA-446,
 * #13): five PROBES of `probes.tsx` — synthetic cards with a known cut — are
 * measured in every run, apart from the scenes, and the suite asserts what
 * the measure must see in them: a line a scrolling zone holds but the card
 * cuts is a clip by the card, a line under a zone's fold is not, a zone that
 * hides one axis beside a scrolling one cuts for good on the hidden axis, a
 * card that scrolls whole still cuts for good — and the computed `overflow`
 * the widgets' zones rely on is read from the engine.
 *
 * SMA-437 lot 1, PR A, step A7 (pre-flight D19) — the fourth size needs
 * more of the instrument: two TABLET runs, French at 600 px (the lower edge
 * of the two-column grid) and at 1 024 px, their viewport calibrated
 * (`windowFrame`) and asserted; GRID scenes — the Gardener and Expert
 * presets, at rest and in Edit mode — measured card by card AND as a grid
 * (the tracks the engine resolves, no two cards meeting, the Edit-mode
 * controls inside their card and over none of its text); and two probes of
 * the tracks: a pinned card taller than its row is CUT at 273 px (the pinning
 * exists), a short Full-width card takes the height of its content (no
 * floor, A-N10) across every column (A-N12).
 *
 * SMA-437, lot V39, PR B, step T0 — a third tablet run, French at 768 px (the
 * portrait tablet, between the two), and the header's actions zone measured
 * UNDER THE HEADER'S REAL LAYOUT, beside the page's title (finding E3 of
 * #291): where « Terminé » stands from 600 px up, state for state.
 *
 * Chrome: `CHROME_BIN`, else the usual names on the PATH, else the usual
 * install paths. Without Chrome the suite is SKIPPED on a workstation and
 * FAILS on CI (`CI` is set there): the workflow's own step checks the browser
 * first, and a layout suite that skips on CI would guard nothing. Every run is
 * bounded (S1): a browser past its delay is killed, and every browser still
 * running is killed before the temp folder goes, whether the setup passed or
 * threw.
 */

const PHONE_WIDTHS = [360, 390] as const;
/**
 * The tablet runs (SMA-437, D19): the lower edge of the two-column grid, and a
 * landscape tablet — and, since lot V39's T0, a portrait tablet between them.
 * In all three the header's zone has its own line under the title.
 */
const TABLET_WIDTHS = [600, 768, 1024] as const;
const DESKTOP_WIDTH = 1280;
/** A day in another month and another year: the wall clock the sixth run is told (#8). */
const ANOTHER_DAY = Date.UTC(2027, 1, 3, 15, 30, 0);

const RUNS: LayoutRun[] = [
  { id: 'fr@360', lang: 'fr', vw: 360 },
  // The twin of `fr@360`: the same language, the same width — the
  // determinism guard compares the two, box for box (#4).
  { id: 'fr@360-twin', lang: 'fr', vw: 360 },
  { id: 'fr@390', lang: 'fr', vw: 390 },
  ...TABLET_WIDTHS.map((vw) => ({ id: `fr@${vw}`, lang: 'fr' as const, vw })),
  { id: `fr@${DESKTOP_WIDTH}`, lang: 'fr', vw: DESKTOP_WIDTH },
  { id: 'en@360', lang: 'en', vw: 360 },
  // `fr@360` again, with the page told the machine's clock says February
  // 2027: the harness freezes its own instant over it, so the measurements
  // must be the same (#8).
  { id: 'fr@360-clock', lang: 'fr', vw: 360, clockMs: ANOTHER_DAY },
];

/** A run by its id — never by its position, which the list above does not promise. */
const runOf = (id: string): LayoutRun => {
  const run = RUNS.find((candidate) => candidate.id === id);
  if (!run) throw new Error(`No layout run ${id}`);
  return run;
};

const CHROME = findChrome();

if (!CHROME && IS_CI) {
  throw new Error(
    'No Chrome for the layout harness on CI: set CHROME_BIN or install google-chrome — the suite must run there, never skip.'
  );
}

const results = new Map<string, Map<string, SceneMeasure>>();
/** The probes' measurements, by run then by probe name — apart from the scenes, which must be clean; a probe must not be. */
const probes = new Map<string, Map<string, SceneMeasure>>();
/** The grid scenes' measurements, by run then by scene name (SMA-437, D19). */
const grids = new Map<string, Map<string, GridMeasure>>();
/** Where the reorderable list leaves the focus, by run then by case (SMA-437 lot 1, PR B, round 1, S1). */
const focusCases = new Map<string, Map<string, FocusMeasure>>();
/** The header's actions zone, by run then by scene name (SMA-437, lot V39). */
const actionsCases = new Map<string, Map<string, ActionsMeasure>>();
/** The zone's probes, by run then by probe name — apart from its scenes, which must be clean; a probe must not be. */
const actionsProbes = new Map<string, Map<string, ActionsMeasure>>();
/** The zone under the header's real layout, by run then by scene name (SMA-437, lot V39, PR B, T0). */
const headerCases = new Map<string, Map<string, HeaderMeasure>>();
/** The Gardens widget's gear panel, by run then by scene name (SMA-448, lot F5-a). */
const panelCases = new Map<string, Map<string, PanelMeasure>>();
let outDir = '';

/** The runs whose grid has two or four columns — the tablets and the desktop — where the rows are `auto` and the cards pinned. */
const WIDE_RUNS = RUNS.filter((run) => run.vw >= 600);

/** The grid's width at a run of 600 px or more: the page's 1 200 px cap less its 24 px sides, or the viewport less them. */
const gridWidthAt = (vw: number) => Math.min(vw, 1200) - 48;

/** The pinned height of a size from 600 px up (A-N10), by hand: 273 px a row, 566 on two. */
const PINNED: Record<string, number> = { small: 273, medium: 273, large: 566 };

/** What a scene must be free of, at every width — named so a failure says which. */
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
    // Named only when something IS beyond the card, so a failure says which
    // atom — and a clean scene keeps the four keys the expectation lists.
    ...(scene.body.beyondCard > 0 ? { lowest: scene.body.lowest } : {}),
  };
}

/** The measurement of one scene in one run, or a throw that names both. */
const sceneOf = (run: LayoutRun, name: string): SceneMeasure => {
  const scene = results.get(run.id)?.get(name);
  if (!scene) throw new Error(`No measurement for ${name} in ${run.id}`);
  return scene;
};

/** Every scene of a run, keyed by name. */
const scenesOf = (run: LayoutRun): Map<string, SceneMeasure> => {
  const scenes = results.get(run.id);
  if (!scenes) throw new Error(`No measurements for ${run.id}`);
  return scenes;
};

/** The measurement of one probe in one run, or a throw that names both. */
const probeOf = (run: LayoutRun, name: string): SceneMeasure => {
  const probe = probes.get(run.id)?.get(name);
  if (!probe) throw new Error(`No measurement for the probe ${name} in ${run.id}`);
  return probe;
};

/** The measurement of one grid scene in one run, or a throw that names both. */
const gridOf = (run: LayoutRun, name: string): GridMeasure => {
  const grid = grids.get(run.id)?.get(name);
  if (!grid) throw new Error(`No measurement for the grid scene ${name} in ${run.id}`);
  return grid;
};

describe.skipIf(!CHROME)('dashboard layout in a real engine (SMA-336 mobile lot, D7)', () => {
  beforeAll(async () => {
    outDir = makeOutDir();
    try {
      await buildHarness(outDir);
      writePage(outDir);
      // Every run settles — measured, or killed past its delay — before the
      // first failure is raised: no browser is left behind a thrown hook.
      const settled = await Promise.allSettled(RUNS.map((run) => measureRun(CHROME!, outDir, run)));
      settled.forEach((outcome, index) => {
        if (outcome.status === 'fulfilled') {
          const byName = (measured: SceneMeasure[]) => new Map(measured.map((scene) => [scene.scene, scene]));
          const { scenes, grids: measuredGrids, focus, actions, headers, panels } = outcome.value;
          results.set(RUNS[index]!.id, byName(scenes.filter((scene) => scene.probe === null)));
          probes.set(RUNS[index]!.id, byName(scenes.filter((scene) => scene.probe !== null)));
          grids.set(RUNS[index]!.id, new Map(measuredGrids.map((grid) => [grid.scene, grid])));
          focusCases.set(RUNS[index]!.id, new Map(focus.map((measure) => [measure.probe, measure])));
          actionsCases.set(RUNS[index]!.id, new Map(actions.filter((zone) => zone.probe === null).map((zone) => [zone.scene, zone])));
          actionsProbes.set(RUNS[index]!.id, new Map(actions.filter((zone) => zone.probe !== null).map((zone) => [zone.scene, zone])));
          headerCases.set(RUNS[index]!.id, new Map(headers.map((header) => [header.scene, header])));
          panelCases.set(RUNS[index]!.id, new Map(panels.map((panel) => [panel.scene, panel])));
        }
      });
      const failed = settled.find((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected');
      if (failed) throw failed.reason;
    } finally {
      // Whether the setup passed or threw: nothing of Chrome survives it.
      await terminateChildren();
    }
  }, 180_000);

  afterAll(async () => {
    // The profiles are deleted once every browser has exited — and still tried
    // when one outlived its kills: `removeOutDir` never throws, so the error
    // of `terminateChildren` stands.
    try {
      await terminateChildren();
    } finally {
      if (outDir) removeOutDir(outDir);
    }
  });

  it('measured every scene and every probe, in Inter, in every run', () => {
    for (const run of RUNS) {
      const scenes = scenesOf(run);
      expect(scenes.size, run.id).toBe(LAYOUT_SCENES.length);
      for (const scene of scenes.values()) {
        expect(scene.fontLoaded, `${run.id} ${scene.scene}: Inter not loaded`).toBe(true);
      }
      expect(probes.get(run.id)?.size, run.id).toBe(PROBE_SCENES.length);
      expect(grids.get(run.id)?.size, run.id).toBe(GRID_SCENES.length);
      expect(actionsCases.get(run.id)?.size, run.id).toBe(ACTIONS_SCENES.length);
      expect(actionsProbes.get(run.id)?.size, run.id).toBe(ACTIONS_PROBES.length);
      for (const zone of actionsCases.get(run.id)?.values() ?? []) {
        expect(zone.fontLoaded, `${run.id} ${zone.scene}: Inter not loaded`).toBe(true);
      }
      expect(headerCases.get(run.id)?.size, run.id).toBe(HEADER_SCENES.length);
      expect(panelCases.get(run.id)?.size, run.id).toBe(PANEL_SCENES.length);
      for (const panel of panelCases.get(run.id)?.values() ?? []) {
        expect(panel.fontLoaded, `${run.id} ${panel.scene}: Inter not loaded`).toBe(true);
      }
    }
  });

  // SMA-448, lot F5-a (V5: « toute forme nouvelle devient une scène ») — the
  // Gardens widget under its settings, on twelve gardens, and its gear panel
  // with 60 and 100 gardens, at every width of the runs: zero overlap, zero
  // text cut, the rows the cut leaves, the search and its states, the
  // panel's internal scroll.
  describe('the Gardens widget’s settings (SMA-448, lot F5-a)', () => {
    const phoneOf = (run: LayoutRun) => run.vw < 600;

    it('cuts the twelve at the count — eight on a desktop, five on a phone — with the search bar and a foot on one line, in every run', () => {
      for (const run of RUNS) {
        const scene = sceneOf(run, 'gardens-large-twelve');
        expect(scene.gardenRows, run.id).toBe(phoneOf(run) ? 5 : 8);
        expect(scene.gardensSearch, run.id).toBe(true);
        expect(scene.gardensEmptySearch, run.id).toBe(false);
        expect(scene.gardensFootWrapped, run.id).toEqual([]);
      }
    });

    it('unfolded in place, draws every one of the twelve, the search bar kept', () => {
      for (const run of RUNS) {
        const scene = sceneOf(run, 'gardens-large-unfolded');
        expect(scene.gardenRows, run.id).toBe(12);
        expect(scene.gardensSearch, run.id).toBe(true);
        expect(scene.gardensFootWrapped, run.id).toEqual([]);
      }
    });

    it('a search for « verger » finds two, the one beyond the cut marked — two beyond it on a phone, where the cut is five', () => {
      for (const run of RUNS) {
        const scene = sceneOf(run, 'gardens-large-search');
        expect(scene.gardenRows, run.id).toBe(2);
        expect(scene.gardensBeyond, run.id).toBe(phoneOf(run) ? 2 : 1);
        expect(scene.gardensEmptySearch, run.id).toBe(false);
      }
    });

    it('a search without a result draws its state, no table', () => {
      for (const run of RUNS) {
        const scene = sceneOf(run, 'gardens-large-search-empty');
        expect(scene.gardenRows, run.id).toBe(0);
        expect(scene.gardensEmptySearch, run.id).toBe(true);
      }
    });

    it('« Tous » draws the twelve and no search bar', () => {
      for (const run of RUNS) {
        const scene = sceneOf(run, 'gardens-large-all');
        expect(scene.gardenRows, run.id).toBe(12);
        expect(scene.gardensSearch, run.id).toBe(false);
      }
    });

    it('the Medium list keeps its three rows on twelve gardens', () => {
      for (const run of RUNS) {
        const scene = sceneOf(run, 'gardens-medium-twelve');
        expect(scene.gardenRows, run.id).toBe(0);
        expect(scene.gardenNameWidths, run.id).toHaveLength(3);
        expect(scene.gardensSearch, run.id).toBe(false);
      }
    });

    const panelOf = (run: LayoutRun, name: string): PanelMeasure => {
      const panel = panelCases.get(run.id)?.get(name);
      if (!panel) throw new Error(`No measurement for the panel scene ${name} in ${run.id}`);
      return panel;
    };

    it.each(PANEL_SCENES.map((scene) => scene.name))('%s: every row of the order, nothing overlapping, nothing cut, nothing spilled, the count labels on one line, in every run', (name) => {
      const scene = PANEL_SCENES.find((candidate) => candidate.name === name)!;
      for (const run of RUNS) {
        const panel = panelOf(run, name);
        // Read at rest, or the boxes below are those of an animation (SMA-452).
        expect(panel.paper.drawn, `${run.id}: the paper measured before it is at rest`).toEqual(DRAWN_AT_REST);
        expect(panel.rows, run.id).toBe(scene.gardens);
        expect(panel.newChips, run.id).toBeGreaterThan(0);
        expect(defects(panel), run.id).toEqual({ overlaps: [], clipped: [], spills: [], beyondCard: 0 });
        expect(panel.countWrapped, run.id).toEqual([]);
      }
    });

    it.each(PANEL_SCENES.map((scene) => scene.name))('%s: the Popover’s paper fits the screen and SCROLLS inside it, down to the last row, in every run', (name) => {
      for (const run of RUNS) {
        const panel = panelOf(run, name);
        // At rest: a paper still growing in is drawn at 56 % of its height, and would fit any screen (SMA-452).
        expect(panel.paper.drawn, `${run.id}: the paper measured before it is at rest`).toEqual(DRAWN_AT_REST);
        expect(panel.paper.top + panel.paper.h, `${run.id}: the paper past the screen`).toBeLessThanOrEqual(panel.paper.viewportH);
        expect(panel.paper.scrollH, `${run.id}: the paper does not scroll`).toBeGreaterThan(panel.paper.clientH);
        expect(panel.lastRowReachable, `${run.id}: the last row out of reach`).toBe(true);
      }
    });

    // SMA-482 (D2, V5) — the gear's « Colonnes » section, in the three panel
    // scenes — the widget in the Expert's Full width, a size whose table has
    // the MÉTÉO column: its heading, the weather switch ON by default, its
    // help drawn whole; the panel's own rules above hold with it in.
    it.each(PANEL_SCENES.map((scene) => scene.name))('%s: the « Colonnes » section — the weather switch on by default, its help drawn whole — in every run (SMA-482)', (name) => {
      for (const run of RUNS) {
        const texts = (run.lang === 'en' ? en : fr).dashboard.blocks.gardens.options;
        const columns = panelOf(run, name).columns;
        expect(columns, run.id).not.toBeNull();
        expect({ ...columns!, help: columns!.help.join(' ') }, run.id).toEqual({
          heading: texts.columnsSection,
          label: texts.weatherColumn,
          checked: true,
          help: texts.weatherColumnHelp,
        });
      }
    });
  });

  // SMA-448, lot F5-b (V5: « toute forme nouvelle devient une scène ») — the
  // Gardens widget in the FULL WIDTH, the Expert's (V3-03, V3-04): eleven
  // scenes — one, five, twelve (at rest, unfolded, a search on, a search
  // without a result, « Tous », in Edit mode), sixty (at rest, unfolded) and
  // three very long names — at every width of the runs: zero overlap, zero
  // text cut for good, the rows the count leaves, the rule under the unfolded
  // lists, the actions inside the card, the table scrolling sideways under
  // its frozen actions where the card is too narrow (600 to 1 024 px), never
  // at 1 280 px; on a phone the rows of the A9 form. And the grid scene of a
  // Full-width Gardens BETWEEN two pinned rows.
  describe('the Gardens widget in the Full width (SMA-448, lot F5-b)', () => {
    const phoneOf = (run: LayoutRun) => run.vw < 600;
    const WIDE_SCENES = LAYOUT_SCENES.filter((scene) => scene.key === 'gardens' && scene.size === 'wide').map((scene) => scene.name);
    /** The garden rows each scene draws: the count's cut — eight on a desktop, five on a phone — where more gardens than it are served. */
    const rowsOf = (name: string, phone: boolean): number => {
      const cut = phone ? 5 : 8;
      switch (name) {
        case 'gardens-wide-one':
          return 1;
        case 'gardens-wide-five':
          return 5;
        case 'gardens-wide-twelve':
        case 'gardens-wide-edit':
        case 'gardens-wide-sixty':
          return cut;
        case 'gardens-wide-unfolded':
        case 'gardens-wide-all':
          return 12;
        case 'gardens-wide-sixty-unfolded':
          return 60;
        case 'gardens-wide-search':
          return 2;
        case 'gardens-wide-search-empty':
          return 0;
        case 'gardens-wide-long':
          return 3;
        default:
          throw new Error(`No row count for ${name}`);
      }
    };
    const UNFOLDED = ['gardens-wide-unfolded', 'gardens-wide-sixty-unfolded'];
    /** The scenes where a garden is hidden by the count — the search exists (A-N3). */
    const SEARCHABLE = [
      'gardens-wide-twelve',
      'gardens-wide-edit',
      'gardens-wide-sixty',
      'gardens-wide-unfolded',
      'gardens-wide-sixty-unfolded',
      'gardens-wide-search',
      'gardens-wide-search-empty',
    ];
    /** As tall as its content (A-N10): the body holds all of it, nothing below its fold. */
    const holdsItsContent = (scene: SceneMeasure, label: string) =>
      expect(scene.body.scrollH, label).toBeLessThanOrEqual(scene.body.h + 1);

    it('measures its eleven scenes in every run — one, five, twelve at rest, unfolded, searched, searched in vain, « Tous », sixty at rest and unfolded, three very long names, twelve in Edit mode', () => {
      expect(WIDE_SCENES).toEqual([
        'gardens-wide-one',
        'gardens-wide-five',
        'gardens-wide-twelve',
        'gardens-wide-unfolded',
        'gardens-wide-search',
        'gardens-wide-search-empty',
        'gardens-wide-all',
        'gardens-wide-sixty',
        'gardens-wide-sixty-unfolded',
        'gardens-wide-long',
        'gardens-wide-edit',
      ]);
      for (const run of RUNS) {
        for (const name of WIDE_SCENES) expect(sceneOf(run, name).size, `${run.id} ${name}`).toBe('wide');
      }
    });

    it('draws the rows the count leaves — the cut at eight on a desktop, five on a phone —, the rule « Au-delà des N affichés » under the unfolded lists alone, the search while a garden is hidden, the foot on one line, in every run', () => {
      for (const run of RUNS) {
        for (const name of WIDE_SCENES) {
          const scene = sceneOf(run, name);
          const label = `${run.id} ${name}`;
          expect(scene.gardenRows, label).toBe(rowsOf(name, phoneOf(run)));
          expect(scene.gardensCut, label).toBe(UNFOLDED.includes(name));
          expect(scene.gardensSearch, label).toBe(SEARCHABLE.includes(name));
          expect(scene.gardensEmptySearch, label).toBe(name === 'gardens-wide-search-empty');
          expect(scene.gardensFootWrapped, label).toEqual([]);
        }
        expect(sceneOf(run, 'gardens-wide-search').gardensBeyond, run.id).toBe(phoneOf(run) ? 2 : 1);
      }
    });

    it(`at ${DESKTOP_WIDTH} px: the whole grid (${gridWidthAt(DESKTOP_WIDTH)} px), as tall as its content — no scrolling zone, nothing cut, the actions inside the card, the table in every scene but the search without a result`, () => {
      const run = runOf(`fr@${DESKTOP_WIDTH}`);
      for (const name of WIDE_SCENES) {
        const scene = sceneOf(run, name);
        expect(scene.card.w, name).toBe(gridWidthAt(DESKTOP_WIDTH));
        holdsItsContent(scene, name);
        expect(scene.scrollers, name).toEqual([]);
        expect(scene.hardClipped, name).toBe(0);
        expect(scene.gardenActionsOutside, name).toBe(0);
        expect(scene.gardensTable, name).toBe(name !== 'gardens-wide-search-empty');
      }
    });

    it.each(TABLET_WIDTHS)('at %i px: both columns (A-N12), as tall as its content; the table may scroll sideways under its frozen actions — nothing cut for good, the actions inside the card', (width) => {
      const run = runOf(`fr@${width}`);
      for (const name of WIDE_SCENES) {
        const scene = sceneOf(run, name);
        expect(scene.card.w, name).toBe(gridWidthAt(width));
        holdsItsContent(scene, name);
        expect(scene.scrollers.filter((scroller) => scroller.axis.includes('y')), name).toEqual([]);
        expect(scene.hardClipped, name).toBe(0);
        expect(scene.gardenActionsOutside, name).toBe(0);
      }
    });

    it.each(PHONE_WIDTHS)('at %i px: the rows of the A9 form — no table, no scrolling zone —, each name 130 px at least, the actions inside the card, the card 200 px at least', (width) => {
      const run = runOf(`fr@${width}`);
      for (const name of WIDE_SCENES) {
        const scene = sceneOf(run, name);
        expect(scene.gardensTable, name).toBe(false);
        expect(scene.card.w, name).toBe(width - 32);
        expect(scene.card.h, name).toBeGreaterThanOrEqual(200);
        expect(scene.scrollers, name).toEqual([]);
        expect(scene.gardenActionsOutside, name).toBe(0);
        expect(scene.gardenNameWidths, name).toHaveLength(rowsOf(name, true));
        for (const nameWidth of scene.gardenNameWidths) expect(nameWidth, name).toBeGreaterThanOrEqual(130);
      }
    });

    it('ellipsizes nothing but a garden’s description (V33) — the names, the sub-lines and the foot wrap (V5) — in every run', () => {
      for (const run of RUNS) {
        for (const name of WIDE_SCENES) {
          const cuts = sceneOf(run, name).ellipsized.filter((cut) => !cut.where.startsWith('garden-description'));
          expect(cuts, `${run.id} ${name}`).toEqual([]);
        }
      }
    });

    it.each(WIDE_RUNS.map((run) => run.id))('the grid scene: the Gardens in Full width BETWEEN two pinned rows — the whole grid wide, its row as tall as it, the rows around it 273 px — %s', (id) => {
      const run = runOf(id);
      for (const editing of [false, true]) {
        const name = `grid-expert-gardens-wide${editing ? '-edit' : ''}`;
        const measured = gridOf(run, name);
        const gardens = measured.cards.find((card) => card.key === 'gardens')!;
        expect(gardens.size, `${id} ${name}`).toBe('wide');
        expect(gardens.box.w, `${id} ${name}`).toBe(gridWidthAt(run.vw));
        expect(measured.cardOverlaps, `${id} ${name}`).toEqual([]);
        const tracks = measured.rows.split(' ').map(parseFloat);
        // Weather M, Tips S and This month S above, To-do M and Counters M below: pinned rows on both sides of the Gardens' own.
        expect(tracks.filter((track) => track === 273).length, `${id} ${name}`).toBeGreaterThanOrEqual(2);
        expect(tracks.some((track) => Math.abs(track - gardens.box.h) < 1), `${id} ${name}: ${measured.rows}`).toBe(true);
      }
    });
  });

  // SMA-437, lot V3-08, step S2 — the Statistics bars, at every width of the
  // runs. The mock-ups (V3-08, § 4.2 of their report) measured the phone's
  // Large with its occupancy bar at 0 px at 360 and 12 px at 390: the row's
  // tracks — 160 + 14 + 1fr + 14 + 116 — leave the bar nothing on a 280 px
  // card, « the bar collapses first ». A bar is drawn when it is at least as
  // wide as the figure it illustrates; narrower, it says nothing.
  describe('the Statistics bars (SMA-437, lot V3-08, S2)', () => {
    const STATS_SCENES = LAYOUT_SCENES.filter((scene) => scene.key === 'stats' && scene.size !== 'small').map((scene) => scene.name);

    it('measures bars in every Statistics scene that draws rows, in every run — never a pass on nothing', () => {
      for (const run of RUNS) {
        for (const name of STATS_SCENES) {
          const kinds = new Set(sceneOf(run, name).statBars.map((bar) => bar.kind));
          expect(kinds.has('occupancy'), `${run.id} ${name}`).toBe(true);
        }
      }
    });

    it.each(RUNS.map((run) => run.id))('%s: every bar of every Statistics row is drawn, at least as wide as its own figure — the occupancy and the exposure alike', (id) => {
      const run = runOf(id);
      const faults = STATS_SCENES.flatMap((name) =>
        sceneOf(run, name)
          .statBars.filter((bar) => !(bar.bar > 0 && bar.bar >= bar.value))
          .map((bar) => `${name}: the ${bar.kind} bar ${bar.bar} px beside a figure of ${bar.value} px`)
      );
      expect(faults).toEqual([]);
    });
  });

  // SMA-437, lot V3-08, step S6 (V5) — STATISTICS, COUNTS AND THIS MONTH IN
  // THE FULL WIDTH (A-14), on one, five, twelve and sixty gardens and three
  // very long names, at rest and unfolded, in every run — the defects of
  // `measureCard` are the four rules every scene answers below (no overlap,
  // nothing clipped, nothing spilled, nothing beyond the card). Here: the
  // whole grid wide and as tall as its content, never a scrolling zone
  // (A-N10); ten lines at rest and every one unfolded; the form of each width;
  // and no ellipsis but the ones the product names.
  describe('Statistics, Counts and This month in the Full width (SMA-437, lot V3-08, S6 — A-14)', () => {
    const FULL_SCENES = LAYOUT_SCENES.filter((scene) => scene.wide !== undefined);
    const fullOf = (key: DashboardBlockKey) => FULL_SCENES.filter((scene) => scene.key === key);
    /** The gardens a scene serves, and its varieties. */
    const gardensIn = (scene: (typeof FULL_SCENES)[number]) => gardensListOf(scene.wide!.list);
    const varietiesIn = (scene: (typeof FULL_SCENES)[number]) => wideVarietiesOf(scene.wide!.list);

    /**
     * The ellipses the product NAMES, and only those (V5; the mock-ups'
     * `data-ellipsis-ok`): a variety's name in a Counts column; a garden's
     * name in a Counts filter chip (MUI's `Chip`); a variety's name in This
     * month's name column (the tooltip of V32); a garden's name in the
     * Statistics' 160 px column, from 600 px under 900 — the one-line form
     * and the phone wrap it; and a widget's title yielding to its chip
     * (`.hd-t`, `DashboardBlock`), which the Large does as well on a phone.
     */
    const TITLES = ['Statistiques', 'Statistics', 'Compteurs par variété', 'Counts by variety', 'Ce mois-ci', 'This month'];
    const admitted = (cut: { text: string; where: string }, vw: number) =>
      cut.where === 'variety-row=true' ||
      cut.where === 'chip' ||
      cut.where === 'month-name=true' ||
      (cut.where === 'stat-name=true' && vw >= 600 && vw < 900) ||
      (cut.where === '' && TITLES.includes(cut.text.replace(/^"|"$/g, '')));

    it('holds its nineteen scenes — five lists for each of the three, and the unfolded ones — measured as Full widths in every run', () => {
      expect(FULL_SCENES).toHaveLength(19);
      for (const run of RUNS) {
        for (const scene of FULL_SCENES) expect(sceneOf(run, scene.name).wideWidget, `${run.id} ${scene.name}`).not.toBeNull();
      }
    });

    it.each(RUNS.map((run) => run.id))('%s: every scene takes the whole grid and the height of its content — no scrolling zone, nothing under the fold of its body', (id) => {
      const run = runOf(id);
      for (const scene of FULL_SCENES) {
        const measured = sceneOf(run, scene.name);
        expect(measured.card.w, scene.name).toBe(run.vw < 600 ? run.vw - 32 : gridWidthAt(run.vw));
        expect(measured.scrollers, scene.name).toEqual([]);
        expect(measured.body.scrollH, scene.name).toBeLessThanOrEqual(measured.body.h + 1);
      }
    });

    it.each(RUNS.map((run) => run.id))('%s: Statistics — one line per garden from 900 px, the Large’s two lists below; ten gardens at rest, every one unfolded, the fold while one is hidden', (id) => {
      const run = runOf(id);
      for (const scene of fullOf('stats')) {
        const drawn = sceneOf(run, scene.name).wideWidget!;
        const gardens = gardensIn(scene).length;
        const shown = scene.wide!.expanded ? gardens : Math.min(gardens, 10);
        const oneLine = run.vw >= 900;
        expect(drawn.form, scene.name).toBe(oneLine ? 'one-line' : 'lists');
        expect(drawn.rows, scene.name).toBe(oneLine ? shown : shown * 2);
        expect(drawn.fold !== null, scene.name).toBe(gardens > 10);
      }
    });

    it.each(RUNS.map((run) => run.id))('%s: Counts — four columns from 1 200 px, three from 900, two below; 37, 28 or 19 varieties at rest, every one unfolded, the fold while one is hidden', (id) => {
      const run = runOf(id);
      const columns = run.vw >= 1200 ? 4 : run.vw >= 900 ? 3 : 2;
      const atRest = columns === 4 ? 37 : columns === 3 ? 28 : 19;
      for (const scene of fullOf('counters')) {
        const drawn = sceneOf(run, scene.name).wideWidget!;
        const kinds = varietiesIn(scene).length;
        expect(drawn.form, scene.name).toBe(String(columns));
        expect(drawn.counterColumns, scene.name).toBe(columns);
        expect(drawn.rows, scene.name).toBe(scene.wide!.expanded ? kinds : Math.min(kinds, atRest));
        expect(drawn.fold !== null, scene.name).toBe(kinds > atRest);
      }
    });

    it.each(RUNS.map((run) => run.id))('%s: This month — the name column of 200, 160, 108 or 84 px, the months in full from 1 200 px, short from 600, initials below; ten rows at rest, every one unfolded', (id) => {
      const run = runOf(id);
      const nameColumn = run.vw >= 1200 ? 200 : run.vw >= 900 ? 160 : run.vw >= 600 ? 108 : 84;
      const axis = run.vw >= 1200 ? 'long' : run.vw >= 600 ? 'short' : 'initial';
      for (const scene of fullOf('month')) {
        const drawn = sceneOf(run, scene.name).wideWidget!;
        // The varieties with a calendar — whatever the month, the rows of the grid.
        const known = monthCalendar(gardensIn(scene), varietiesIn(scene), EMPTY_WEATHER_DATA).known.length;
        expect(drawn.form, scene.name).toBe('grid');
        expect(drawn.monthNameColumn, scene.name).toBeCloseTo(nameColumn, 0);
        expect(drawn.monthAxis, scene.name).toBe(axis);
        expect(drawn.rows, scene.name).toBe(scene.wide!.expanded ? known : Math.min(known, 10));
        expect(drawn.fold !== null, scene.name).toBe(known > 10);
      }
    });

    it.each(RUNS.map((run) => run.id))('%s: ellipsizes nothing but what the product names — a variety’s name, a filter chip, a garden’s name in the Statistics’ 160 px column, a widget’s title before its chip', (id) => {
      const run = runOf(id);
      const unnamed = FULL_SCENES.flatMap((scene) =>
        sceneOf(run, scene.name)
          .ellipsized.filter((cut) => !admitted(cut, run.vw))
          .map((cut) => `${scene.name}: ${cut.text} at ${cut.where}`)
      );
      expect(unnamed).toEqual([]);
    });
  });

  // PR #301, fix round 1, R3 — THE BARS OF THIS MONTH IN THE FULL WIDTH,
  // CENTRED IN THEIR ROW (Alexandre, 29/09: « Je suis ok avec ton point 3 »;
  // P-S4-2 reversed). A plant with one bar saw it on its lane's own slot — a
  // pruning on the top one —, nearer the name above than its own. Each row's
  // bars now stand centred on its name, one bar or four, at every width of the
  // Full width; the Large keeps its four lanes in their places.
  describe('This month in the Full width — each row’s bars centred on its name (PR #301, fix round 1, R3)', () => {
    const MONTH_WIDE = LAYOUT_SCENES.filter((scene) => scene.key === 'month' && scene.size === 'wide').map((scene) => scene.name);
    /** A few pixels: the half pixels two centred boxes may round to — never the 10 px of a lane. */
    const CENTRED_WITHIN_PX = 2;

    it('measures one-bar rows and a four-bar row in every run — never a pass on nothing', () => {
      for (const run of RUNS) {
        const rows = MONTH_WIDE.flatMap((name) => sceneOf(run, name).monthBars);
        expect(rows.filter((row) => row.lanes === 1).length, run.id).toBeGreaterThan(0);
        expect(rows.filter((row) => row.lanes === 4).length, run.id).toBeGreaterThan(0);
      }
    });

    it.each(RUNS.map((run) => run.id))('%s: every row’s bars are centred on its name, within 2 px — one bar or four', (id) => {
      const run = runOf(id);
      const faults = MONTH_WIDE.flatMap((name) =>
        sceneOf(run, name)
          .monthBars.filter((row) => Math.abs(row.offset) > CENTRED_WITHIN_PX)
          .map((row) => `${name}: ${row.plant}, ${row.lanes} lane(s), ${row.offset} px from its name’s centre`)
      );
      expect(faults).toEqual([]);
    });
  });

  // SMA-437, lot V3-08, step S5 (A-15) — THE EXPERT PRESET WITHOUT A HOLE: in
  // every run, no cell of the preset's grid is left empty — between two cards
  // or after the last —, read in the engine, cell by cell (`gridCellsOf`). And
  // the instrument is shown the hole it exists to see (SMA-446): the preset as
  // PR #300 left it, 566 × 566 px empty right of the Weather at 1 280 px.
  describe('the Expert preset without a hole (SMA-437, lot V3-08, S5 — A-15)', () => {
    it.each(RUNS.map((run) => run.id))('%s: the Expert preset leaves no cell empty — none between two cards, none after the last — at rest and in Edit mode', (id) => {
      const run = runOf(id);
      for (const name of ['grid-expert', 'grid-expert-edit']) {
        const { cells } = gridOf(run, name);
        expect(Object.keys(cells.placed), `${id} ${name}`).toHaveLength(9);
        expect({ between: cells.between, trailing: cells.trailing }, `${id} ${name}: ${JSON.stringify(cells.placed)}`).toEqual({
          between: [],
          trailing: [],
        });
      }
    });

    it('sees the hole it exists to see: the preset of PR #300 leaves four cells empty right of the Weather at 1 280 px — 566 × 566 px, between two cards — and none on two columns or one', () => {
      for (const run of RUNS) {
        const { cells } = gridOf(run, 'grid-expert-hole-probe');
        if (run.vw < 1200) {
          expect(cells.between, run.id).toEqual([]);
          continue;
        }
        expect(cells.between.map((cell) => cell.split(' ')[0]), run.id).toEqual(['2,1', '3,1', '2,2', '3,2']);
        const boxes = cells.between.map((cell) => /@([\d.]+),([\d.]+) ([\d.]+)×([\d.]+)/.exec(cell)!.slice(1).map(Number));
        const width = Math.max(...boxes.map(([x, , w]) => x! + w!)) - Math.min(...boxes.map(([x]) => x!));
        const height = Math.max(...boxes.map(([, y, , h]) => y! + h!)) - Math.min(...boxes.map(([, y]) => y!));
        expect(width, run.id).toBeCloseTo(566, 0);
        expect(height, run.id).toBeCloseTo(566, 0);
      }
    });

    // PR #301, fix round 1, R2 — the Gardener preset too, since To-do takes
    // the Large: the half row four columns left at the end of its page is
    // gone, read in the engine as the Expert's grid is.
    it.each(RUNS.map((run) => run.id))('%s: the Gardener preset leaves no cell empty either — no half row at the end of the page — at rest and in Edit mode (PR #301, fix round 1, R2)', (id) => {
      const run = runOf(id);
      for (const name of ['grid-gardener', 'grid-gardener-edit']) {
        const { cells } = gridOf(run, name);
        expect(Object.keys(cells.placed), `${id} ${name}`).toHaveLength(6);
        expect({ between: cells.between, trailing: cells.trailing }, `${id} ${name}: ${JSON.stringify(cells.placed)}`).toEqual({
          between: [],
          trailing: [],
        });
      }
    });
  });

  describe.each(RUNS)('$id', (run) => {
    it.each(LAYOUT_SCENES.map((scene) => scene.name))('%s: no overlap, nothing clipped, nothing beyond the card', (name) => {
      const scene = sceneOf(run, name);
      expect(defects(scene)).toEqual({ overlaps: [], clipped: [], spills: [], beyondCard: 0 });
    });

    // SMA-437 (D19): every card of a whole grid, the same four rules — and
    // no two cards meeting, and in Edit mode every control inside its card,
    // over none of its text, with the size pill on every card that has more
    // than one size at its formula — the corner grip's place until SMA-437's
    // size stepper: every one but the Key figures band, whose one size is the
    // Full width (PR B, step B1 — A-N11, C28).
    it.each(GRID_SCENES.map((grid) => grid.name))('%s: every card clean, no two cards meeting, the Edit controls clear of the text', (name) => {
      const grid = gridOf(run, name);
      const scene = GRID_SCENES.find((candidate) => candidate.name === name)!;
      for (const card of grid.cards) {
        expect(defects(card), card.scene).toEqual({ overlaps: [], clipped: [], spills: [], beyondCard: 0 });
        expect(card.fontLoaded, `${card.scene}: Inter not loaded`).toBe(true);
      }
      expect(grid.cardOverlaps).toEqual([]);
      if (grid.editing) {
        expect(grid.controls.map((card) => card.key)).toEqual(grid.cards.map((card) => card.key));
        for (const { key, controls } of grid.controls) {
          expect(controls.filter((control) => !control.inside).map((control) => control.label), key).toEqual([]);
          expect(controls.flatMap((control) => control.covers.map((text) => `${control.label} over ${text}`)), key).toEqual([]);
          const pills = sizesFor(key as DashboardBlockKey, scene.level).length > 1 ? 1 : 0;
          expect(controls.filter((control) => control.sizePill), key).toHaveLength(pills);
        }
      } else {
        expect(grid.controls).toEqual([]);
      }
    });

    // SMA-437's size stepper (Alexandre, 05/10, validated on 26/11) — the
    // pill stands in the top band the card reserves for its controls in Edit
    // mode (`DashboardBlock`: 34 px, 38 in Large and in Full width), where the
    // corner grip stood over the card's bottom corner; and no two controls of
    // a card meet, the pill beside the gear included.
    it.each(GRID_SCENES.filter((grid) => grid.editing).map((grid) => grid.name))('%s: the size pill within the top band, and no Edit control over another', (name) => {
      const grid = gridOf(run, name);
      for (const { key, controls } of grid.controls) {
        const card = grid.cards.find((candidate) => candidate.key === key)!;
        const band = card.size === 'large' || card.size === 'wide' ? 38 : 34;
        for (const pill of controls.filter((control) => control.sizePill)) {
          expect(pill.y + pill.h, `${key}: ${pill.label} at (${pill.x}, ${pill.y}) ${pill.w} × ${pill.h}`).toBeLessThanOrEqual(band);
        }
        const meeting = controls.flatMap((a, index) =>
          controls
            .slice(index + 1)
            .filter((b) => Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x) && Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y))
            .map((b) => `${a.label} (${a.x}, ${a.y}) ${a.w} × ${a.h} ∩ ${b.label} (${b.x}, ${b.y}) ${b.w} × ${b.h}`)
        );
        expect(meeting, key).toEqual([]);
      }
    });
  });

  describe('the phone (360 and 390 px)', () => {
    it.each(PHONE_WIDTHS)('is one column of 328 / 358 px cards, on rows of 200px at least (D1) — at %i px', (width) => {
      const run = runOf(`fr@${width}`);
      for (const scene of scenesOf(run).values()) {
        expect(scene.gridAutoRows, `${run.id} ${scene.scene}`).toBe('minmax(200px, auto)');
        expect(scene.card.w, `${run.id} ${scene.scene}`).toBe(width - 32);
        expect(scene.card.h, `${run.id} ${scene.scene}`).toBeGreaterThanOrEqual(200);
      }
    });

    it.each(PHONE_WIDTHS)('gives each garden name 130 px at least on the Medium row at %i px (N1, arbitrage 5)', (width) => {
      const scene = sceneOf(runOf(`fr@${width}`), 'gardens-medium');
      expect(scene.gardenNameWidths).toHaveLength(3);
      for (const nameWidth of scene.gardenNameWidths) expect(nameWidth).toBeGreaterThanOrEqual(130);
    });

    it('draws the six hour slots at 360 px with room for each (V36, arbitrage 1)', () => {
      const scene = sceneOf(runOf('fr@360'), 'weather-medium');
      expect(scene.card.h).toBeGreaterThan(300);
      expect(scene.scrollers).toEqual([]);
    });

    it('shows the ten calendar rows and the twelve month initials at 360 px (V38, arbitrage 2)', () => {
      const scene = sceneOf(runOf('fr@360'), 'month-large');
      expect(scene.scrollers.filter((s) => s.axis.includes('y'))).toEqual([]);
      expect(scene.ellipsized.filter((e) => e.where.startsWith('month-axis'))).toEqual([]);
    });
  });

  describe('the tablet (600, 768 and 1 024 px) — two columns, the cards pinned (SMA-437, D19)', () => {
    it.each(TABLET_WIDTHS)('measures the viewport it claims: %i px, the window calibrated for its frame', (width) => {
      for (const scene of scenesOf(runOf(`fr@${width}`)).values()) {
        expect(scene.viewport, scene.scene).toBe(width);
      }
    });

    it.each(TABLET_WIDTHS)('draws two columns, and every card at its pinned height — at %i px', (width) => {
      const grid = gridWidthAt(width);
      const column = (grid - 20) / 2;
      for (const scene of scenesOf(runOf(`fr@${width}`)).values()) {
        // A Small takes one column; a Medium, a Large and a Full width both
        // (spanFor, two columns — A-N12). The Full width has no pinned height:
        // its own describe below measures it.
        const expectedWidth = scene.size === 'small' ? column : grid;
        if (scene.size === 'wide') {
          expect(scene.card.w, scene.scene).toBe(expectedWidth);
          continue;
        }
        expect([scene.card.w, scene.card.h], scene.scene).toEqual([expectedWidth, PINNED[scene.size]]);
      }
    });
  });

  describe('the grid scenes — the tracks the engine resolves (SMA-437, A-N10)', () => {
    it.each(WIDE_RUNS.map((run) => run.id))('from 600 px up, every resolved row is 273 px and every card its pinned height — but a Full-width row, as tall as its card — %s', (id) => {
      const run = runOf(id);
      for (const grid of GRID_SCENES) {
        const measured = gridOf(run, grid.name);
        // The tracks are `auto` now: a row of 273 px is the PINNED cards' doing,
        // and a Full-width row — the Key figures band of the Expert preset
        // (PR B, step B1) — the height of its one card (A-N10), no floor.
        const free = measured.cards.filter((card) => PINNED[card.size] === undefined);
        const unpinnedTracks = measured.rows.split(' ').filter((track) => track !== '273px').map(parseFloat);
        expect(unpinnedTracks, `${id} ${grid.name}`).toHaveLength(free.length);
        free.forEach((card, index) => {
          expect(unpinnedTracks[index], `${id} ${card.scene}`).toBeCloseTo(card.box.h, 0);
        });
        for (const card of measured.cards.filter((candidate) => PINNED[candidate.size] !== undefined)) {
          expect(card.box.h, `${id} ${card.scene}`).toBe(PINNED[card.size]);
        }
      }
    });

    it.each(PHONE_WIDTHS)('on a phone, one column of cards of 200 px at least, one above the other — at %i px', (width) => {
      for (const grid of GRID_SCENES) {
        const measured = gridOf(runOf(`fr@${width}`), grid.name);
        for (const card of measured.cards) {
          expect(card.box.w, card.scene).toBe(width - 32);
          expect(card.box.h, card.scene).toBeGreaterThanOrEqual(200);
        }
      }
    });
  });

  describe(`the desktop (${DESKTOP_WIDTH} px) — pinned as the pre-flight measured it`, () => {
    const desktop = runOf(`fr@${DESKTOP_WIDTH}`);

    it('keeps the card sizes of the 273px grid: 273 × 273, 566 × 273, 566 × 566', () => {
      // The Full width — the Key figures band — is no card of that grid: as
      // tall as its content (A-N10), measured in its own describe below.
      for (const scene of [...scenesOf(desktop).values()].filter((candidate) => candidate.size !== 'wide')) {
        const expected = scene.size === 'small' ? [273, 273] : scene.size === 'medium' ? [566, 273] : [566, 566];
        expect([scene.card.w, scene.card.h], scene.scene).toEqual(expected);
      }
    });

    it('lets the days yield WHOLE rows to the partial invitation (constat 12): two of five hidden, none cut', () => {
      const scene = sceneOf(desktop, 'weather-large-partial');
      expect(scene.hiddenRows).toBe(2);
    });

    it('caps the four two-line tasks of the long-named gardens by measure (V34, arbitrage 3): one row hidden, « +N » whole', () => {
      const scene = sceneOf(desktop, 'todo-medium-long');
      expect(scene.hiddenRows).toBe(1);
    });

    it('hides a row only where the rows do not fit whole: one on the short-named To-do (a sentence wraps), none on the two-task partial card, none on a located week', () => {
      // Five tasks, four listed: three one-line rows of 30 px (the disc) and
      // « Protéger du froid — 3 plantes sensibles sous 8° (Terrasse), 9° mardi
      // soir » on two lines, 158 px with the gaps for the 150 the list has
      // beside « +N ». On 5282852 the fourth ran 8 px into the gap under the
      // list; clipped by D4 it would be cut, so the measure hides it whole.
      expect(sceneOf(desktop, 'todo-medium').hiddenRows).toBe(1);
      expect(sceneOf(desktop, 'todo-medium-partial').hiddenRows).toBe(0);
      expect(sceneOf(desktop, 'weather-large').hiddenRows).toBe(0);
    });

    it('measures the Medium tips too (#2): two tips that fit whole hide nothing, on the short and the long garden names', () => {
      expect(sceneOf(desktop, 'tips-medium').hiddenRows).toBe(0);
      expect(sceneOf(desktop, 'tips-medium-long').hiddenRows).toBe(0);
    });
  });

  // SMA-437 lot 1, PR B, step B7 (pre-flight C.8, D19) — the Key figures band:
  // one card in its one size, the Full width, as tall as its content (A-N10);
  // its four tiles four in a row from 900 px and two by two below (arbitrage
  // 2); the values of a row starting at one height whatever their labels wrap
  // to (the subgrid, D13); seven digits, hectares and the longest label held in
  // every run (arbitrage 1: 22 px on a phone).
  describe('the Key figures band (SMA-437 lot 1, PR B)', () => {
    const BAND_SCENES = LAYOUT_SCENES.filter((scene) => scene.key === 'keyfigures').map((scene) => scene.name);
    /** The band scenes that draw four tiles — every one but the empty band, which draws its invitation. */
    const TILED = BAND_SCENES.filter((name) => name !== 'keyfigures-wide-empty');
    /** The tiles of a scene, grouped by row (their top). */
    const rowsOf = (scene: SceneMeasure) => {
      const rows = new Map<number, SceneMeasure['keyFigureTiles']>();
      for (const tile of scene.keyFigureTiles) rows.set(tile.y, [...(rows.get(tile.y) ?? []), tile]);
      return [...rows.values()];
    };

    it('measures its four scenes in every run — the defaults, the extreme set, no garden, nothing planted', () => {
      expect(BAND_SCENES).toEqual(['keyfigures-wide', 'keyfigures-wide-extreme', 'keyfigures-wide-empty', 'keyfigures-wide-unplanted']);
      for (const run of RUNS) {
        for (const name of TILED) expect(sceneOf(run, name).keyFigureTiles, `${run.id} ${name}`).toHaveLength(4);
        expect(sceneOf(run, 'keyfigures-wide-empty').keyFigureTiles, run.id).toEqual([]);
      }
    });

    it.each(BAND_SCENES)('%s: at 1 280 px, the whole grid (1 152 px) and as tall as its content — under a row of 273 px, no floor (A-N10)', (name) => {
      const scene = sceneOf(runOf(`fr@${DESKTOP_WIDTH}`), name);
      expect(scene.card.w).toBe(gridWidthAt(DESKTOP_WIDTH));
      expect(scene.card.h).toBeLessThan(273);
      // As tall as its content: the body holds all of it, nothing below its fold.
      expect(scene.body.scrollH).toBeLessThanOrEqual(scene.body.h + 1);
    });

    it.each(TABLET_WIDTHS)('spans both columns of the tablet at %i px (A-N12), as tall as its content', (width) => {
      for (const name of BAND_SCENES) {
        const scene = sceneOf(runOf(`fr@${width}`), name);
        expect(scene.card.w, name).toBe(gridWidthAt(width));
        expect(scene.body.scrollH, name).toBeLessThanOrEqual(scene.body.h + 1);
      }
    });

    it.each(PHONE_WIDTHS)('is one card of 200 to 400 px on a phone, at %i px — its tiles two by two', (width) => {
      for (const name of BAND_SCENES) {
        const scene = sceneOf(runOf(`fr@${width}`), name);
        expect(scene.card.h, name).toBeGreaterThanOrEqual(200);
        expect(scene.card.h, name).toBeLessThanOrEqual(400);
      }
    });

    it('draws its four tiles four in a row from 900 px — at 1 024 and 1 280 px — and two by two below — at 768, 600, 390 and 360 px (arbitrage 2)', () => {
      for (const run of RUNS) {
        const expected = run.vw >= 900 ? [4] : [2, 2];
        for (const name of TILED) {
          expect(rowsOf(sceneOf(run, name)).map((row) => row.length), `${run.id} ${name}`).toEqual(expected);
        }
      }
    });

    it('starts the values of a row at one height, whatever their labels wrap to — the subgrid (D13)', () => {
      for (const run of RUNS) {
        for (const name of TILED) {
          for (const row of rowsOf(sceneOf(run, name))) {
            const tops = row.map((tile) => tile.valueTop!);
            expect(Math.max(...tops) - Math.min(...tops), `${run.id} ${name} ${row.map((t) => t.figure).join(',')}`).toBeLessThanOrEqual(0.5);
          }
        }
      }
    });

    it('holds the extreme set — seven digits, 24,56 ha, the longest label — with nothing clipped and nothing spilled, in every run, in both languages', () => {
      for (const run of RUNS) {
        const scene = sceneOf(run, 'keyfigures-wide-extreme');
        expect(defects(scene), run.id).toEqual({ overlaps: [], clipped: [], spills: [], beyondCard: 0 });
      }
    });

    it('keeps every text of every tile inside its tile — no value running past it, in every run (« sept chiffres tiennent dans une tuile »)', () => {
      // Read against the TILE (`overflow`), which the card-level passes cannot
      // do for a flex item: this is what fixes the 22 px of arbitrage 1.
      for (const run of RUNS) {
        for (const name of TILED) {
          const past = sceneOf(run, name).keyFigureTiles.filter((tile) => tile.overflow > 0.5);
          expect(past.map((tile) => `${tile.figure} +${tile.overflow} px in ${tile.w} px`), `${run.id} ${name}`).toEqual([]);
        }
      }
    });

    it('gives the band three Edit-mode controls and no size pill, clear of its title and its tiles — and keeps the ordinary rows around it pinned', () => {
      for (const run of WIDE_RUNS) {
        for (const name of ['grid-expert-edit', 'grid-expert-band-between-edit']) {
          const grid = gridOf(run, name);
          const band = grid.controls.find((card) => card.key === 'keyfigures')!;
          expect(band.controls, `${run.id} ${name}`).toHaveLength(3);
          expect(band.controls.filter((control) => control.sizePill), `${run.id} ${name}`).toEqual([]);
          expect(band.controls.flatMap((control) => control.covers), `${run.id} ${name}`).toEqual([]);
        }
        const between = gridOf(run, 'grid-expert-band-between');
        const band = between.cards.find((card) => card.key === 'keyfigures')!;
        const others = between.cards.filter((card) => card.key !== 'keyfigures');
        expect(others.some((card) => card.box.y < band.box.y), run.id).toBe(true);
        expect(others.some((card) => card.box.y > band.box.y), run.id).toBe(true);
        for (const card of others) expect(card.box.h, `${run.id} ${card.scene}`).toBe(PINNED[card.size]);
      }
    });
  });

  // SMA-437 lot 1, PR B, round 1, S1 — the reorderable list's promise, « ▲ ▼
  // keep the focus on themselves », read where a keyboard user lives: in a
  // browser, bare and inside the Popover the Key figures gear draws it in.
  // jsdom cannot tell: it drops the focus of a moved node as Chrome does, and
  // React gives it back after its commit — the question is what the engine,
  // the Popover's trap and dnd-kit leave in the end (`focusProbe.tsx`).
  describe('the reorderable list leaves the focus on the control pressed (SMA-437 lot 1, PR B, round 1, S1)', () => {
    const caseOf = (run: LayoutRun, probe: string): FocusMeasure => {
      const measure = focusCases.get(run.id)?.get(probe);
      if (!measure) throw new Error(`No focus measurement ${probe} in ${run.id}`);
      return measure;
    };
    const ROWS = ['Cases libres', 'Occupation', 'Variétés', 'À faire aujourd’hui'];
    /** Each gesture: the order it leaves, and where the focus must be — the row moved, the control pressed, an end reached. */
    const EXPECTED: Array<[string, string[], string, string, boolean]> = [
      ['down row 1', [ROWS[1]!, ROWS[0]!, ROWS[2]!, ROWS[3]!], ROWS[0]!, 'down', false],
      ['down row 3', [ROWS[0]!, ROWS[1]!, ROWS[3]!, ROWS[2]!], ROWS[2]!, 'down', true],
      ['up row 3', [ROWS[0]!, ROWS[2]!, ROWS[1]!, ROWS[3]!], ROWS[2]!, 'up', false],
      ['up row 2', [ROWS[1]!, ROWS[0]!, ROWS[2]!, ROWS[3]!], ROWS[1]!, 'up', true],
      ['handle-down row 1', [ROWS[1]!, ROWS[0]!, ROWS[2]!, ROWS[3]!], ROWS[0]!, 'handle', false],
      ['handle-up row 3', [ROWS[0]!, ROWS[2]!, ROWS[1]!, ROWS[3]!], ROWS[2]!, 'handle', false],
    ];

    it('sees a focus the engine drops: a focused row moved by the DOM alone leaves it on the body (the control case)', () => {
      for (const run of RUNS) {
        const control = caseOf(run, 'control/down row 1');
        expect([control.focusedRow, control.focusedControl, control.blurredOnTheWay], run.id).toEqual([null, 'body', true]);
      }
    });

    it.each(['list', 'popover'])('%s: ▲, ▼ and the handle leave the focus on the control pressed, on the row moved — ends included', (container) => {
      for (const run of RUNS) {
        for (const [gesture, order, row, control, disabled] of EXPECTED) {
          const measure = caseOf(run, `${container}/${gesture}`);
          expect([measure.order, measure.focusedRow, measure.focusedControl, measure.focusedDisabled], `${run.id} ${measure.probe}`).toEqual([
            order,
            row,
            control,
            disabled,
          ]);
        }
      }
    });
  });

  // SMA-437, lot V39, step A4 (pre-flight C.6, n° 1) — the header's actions
  // zone, `DashboardActions`, in every state (`ACTIONS_SCENES`). On a phone,
  // the arrangement of § 4.1 of the v3 contract, drawn again by V3-05: the
  // chip and the indicator on one line, then « Modifier » — « Terminé » in
  // Edit mode — and « Personnaliser » in two equal halves, then « Créer un
  // jardin » the whole width; nothing under the finger moves when the
  // indicator speaks, in every state that holds on one line. The one state
  // that does not — the failure beside the adjusted chip — puts the indicator
  // under the chip for as long as it shows (decision (a) of 25/09, SMA-437).
  describe('the header’s actions zone (SMA-437, lot V39)', () => {
    /** The three phone runs of their own: French at 360 and 390 px, English at 360. */
    const PHONE_IDS = ['fr@360', 'fr@390', 'en@360'];
    /** The gap between the chip and the indicator on their line: V3-05, `.vp.ph .a-top { gap: 10px }`. */
    const CHIP_LINE_GAP = 10;
    /** The gap between two parts of the zone from 600 px up: the header's, as before (`.acts { gap: 12px }`). */
    const WIDE_GAP = 12;
    const near = (a: number, b: number) => Math.abs(a - b) <= 0.5;

    const zoneOf = (run: LayoutRun, name: string): ActionsMeasure => {
      const measure = actionsCases.get(run.id)?.get(name);
      if (!measure) throw new Error(`No measurement for the actions scene ${name} in ${run.id}`);
      return measure;
    };
    const partOf = (measure: ActionsMeasure, part: keyof ActionsMeasure['parts']) => {
      const box = measure.parts[part];
      if (!box) throw new Error(`${measure.scene}: no ${part}`);
      return box;
    };
    /** What the zone must be free of: the card's rules — and its own, every text on one line (V3-05, `.btn` and `.save`: `white-space: nowrap`). */
    const zoneDefects = (measure: ActionsMeasure) => ({ ...defects(measure), wrapped: measure.wrapped });
    /** The chip and what the indicator says hold on one line of the zone: there is nothing to put under the chip, or both widths and their gap fit. */
    const holds = (measure: ActionsMeasure) =>
      !measure.parts.chip ||
      measure.statusText === '' ||
      measure.parts.chip.w + CHIP_LINE_GAP + partOf(measure, 'status').w <= measure.zone.w + 0.5;

    it.each(RUNS.map((run) => run.id))('%s: every state of the zone is clean — no overlap, nothing clipped, nothing past the zone, every text on one line', (id) => {
      for (const scene of ACTIONS_SCENES) {
        expect(zoneDefects(zoneOf(runOf(id), scene.name)), scene.name).toEqual({ overlaps: [], clipped: [], spills: [], beyondCard: 0, wrapped: [] });
      }
    });

    it.each(PHONE_IDS)('%s: gives the zone the whole line of the phone', (id) => {
      const run = runOf(id);
      for (const scene of ACTIONS_SCENES) expect(zoneOf(run, scene.name).zone.w, scene.name).toBe(run.vw - 32);
    });

    it.each(PHONE_IDS)('%s: draws the two repeated buttons side by side, two equal halves of the zone, at rest and in Edit mode (§ 4.1, A-10.3)', (id) => {
      const faults = ACTIONS_SCENES.flatMap((scene) => {
        const measure = zoneOf(runOf(id), scene.name);
        const toggle = partOf(measure, 'toggle');
        const customize = partOf(measure, 'customize');
        const found: string[] = [];
        if (!near(toggle.y, customize.y)) found.push(`the toggle at y ${toggle.y}, Customize at y ${customize.y}`);
        if (!near(toggle.w, customize.w)) found.push(`halves of ${toggle.w} and ${customize.w} px`);
        if (!near(toggle.x, 0) || !near(customize.x + customize.w, measure.zone.w)) {
          found.push(`the pair spans ${toggle.x} to ${customize.x + customize.w} of ${measure.zone.w} px`);
        }
        return found.map((fault) => `${scene.name}: ${fault}`);
      });
      expect(faults).toEqual([]);
    });

    // In BOTH modes since the fix round 1 of #291, C1 (A-7 amended, Alexandre
    // 25/09): « Créer un jardin » stays in Edit mode, on its line under the
    // pair, so « Terminé » stands exactly where « Modifier » stood — the same
    // box, state for state.
    it.each(PHONE_IDS)('%s: puts « Créer un jardin » alone under the pair, the whole width of the zone, in both modes — « Terminé » where « Modifier » stood (§ 4.1, A-7 amended 25/09)', (id) => {
      const run = runOf(id);
      const faults = ACTIONS_SCENES.flatMap((scene) => {
        const measure = zoneOf(run, scene.name);
        if (!measure.parts.create) return [`${scene.name}: no « Créer un jardin »`];
        const create = partOf(measure, 'create');
        const toggle = partOf(measure, 'toggle');
        const found: string[] = [];
        if (!near(create.x, 0) || !near(create.w, measure.zone.w)) found.push(`Create spans ${create.x} to ${create.x + create.w} of ${measure.zone.w} px`);
        if (create.y < toggle.y + toggle.h) found.push(`Create at y ${create.y}, above the pair's bottom ${toggle.y + toggle.h}`);
        if (scene.editing) {
          const rest = partOf(zoneOf(run, scene.name.replace('-edit-', '-rest-')), 'toggle');
          if (!near(toggle.x, rest.x) || !near(toggle.y, rest.y) || !near(toggle.w, rest.w) || !near(toggle.h, rest.h)) {
            found.push(`« Terminé » at (${toggle.x}, ${toggle.y}) ${toggle.w} × ${toggle.h}, « Modifier » at (${rest.x}, ${rest.y}) ${rest.w} × ${rest.h}`);
          }
        }
        return found.map((fault) => `${scene.name}: ${fault}`);
      });
      expect(faults).toEqual([]);
    });

    // The desktop (fix round 1 of #291, C1): the header aligns its zone to
    // the right, so what places « Terminé » is its distance to the END of the
    // zone's row — « Personnaliser » and « Créer un jardin » after it. The
    // same distance in both modes keeps its right edge at « Modifier »'s; the
    // label alone changes the width, on the left. The harness mounts the zone
    // outside the header (E3, PR B), hence the distance to the row's end and
    // not to the header's edge.
    it(`fr@${DESKTOP_WIDTH}: keeps the right edge of « Terminé » at the right edge of « Modifier », state for state (A-7 amended 25/09)`, () => {
      const run = runOf(`fr@${DESKTOP_WIDTH}`);
      /** The toggle's right edge, from the end of the zone's row. */
      const fromRowEnd = (measure: ActionsMeasure) => {
        const toggle = partOf(measure, 'toggle');
        const rowEnd = Math.max(...Object.values(measure.parts).map((box) => (box ? box.x + box.w : 0)));
        return Math.round((rowEnd - (toggle.x + toggle.w)) * 10) / 10;
      };
      const faults = (['gardener', 'expert'] as const).flatMap((level) =>
        (['idle', 'pending', 'saved', 'error'] as const).flatMap((state) => {
          const rest = zoneOf(run, `actions-${level}-rest-${state}`);
          const done = zoneOf(run, `actions-${level}-edit-${state}`);
          const found: string[] = [];
          for (const measure of [rest, done]) {
            const toggle = partOf(measure, 'toggle');
            const off = Object.entries(measure.parts).filter(([, box]) => box && !near(box.y + box.h / 2, toggle.y + toggle.h / 2)).map(([part]) => part);
            if (off.length > 0) found.push(`${measure.scene}: ${off.join(', ')} off the toggle's line`);
          }
          if (!near(fromRowEnd(done), fromRowEnd(rest))) {
            found.push(`« Terminé » ${fromRowEnd(done)} px from the row's end, « Modifier » ${fromRowEnd(rest)} px`);
          }
          return found.map((fault) => `${level}-${state}: ${fault}`);
        })
      );
      expect(faults).toEqual([]);
    });

    it.each(PHONE_IDS)('%s: keeps the chip and the indicator on one line whenever they fit — and puts the indicator under the chip in the one state that does not, the failure (decision (a))', (id) => {
      const faults = ACTIONS_SCENES.flatMap((scene) => {
        const measure = zoneOf(runOf(id), scene.name);
        if (!measure.parts.chip || measure.statusText === '') return [];
        const chip = partOf(measure, 'chip');
        const status = partOf(measure, 'status');
        const found: string[] = [];
        if (holds(measure)) {
          if (Math.abs(status.y + status.h / 2 - (chip.y + chip.h / 2)) > 1) found.push(`the indicator at y ${status.y}, off the chip's line (${chip.y}, ${chip.h} px)`);
          if (!near(status.x, chip.x + chip.w + CHIP_LINE_GAP)) found.push(`the indicator at x ${status.x}, not ${CHIP_LINE_GAP} px after the chip`);
        } else {
          if (scene.saveState !== 'error') found.push(`only the failure may leave the chip's line, not « ${measure.statusText} »`);
          if (status.y < chip.y + chip.h || !near(status.x, 0)) found.push(`the indicator at (${status.x}, ${status.y}), not under the chip`);
        }
        return found.map((fault) => `${scene.name}: ${fault}`);
      });
      expect(faults).toEqual([]);
    });

    it.each(PHONE_IDS)('%s: never moves « Terminé » or « Modifier » when the indicator speaks, in every state that holds on one line — one line down in the one that does not (decision (a))', (id) => {
      const run = runOf(id);
      const faults = (['gardener', 'expert'] as const).flatMap((level) =>
        (['rest', 'edit'] as const).flatMap((mode) => {
          const reference = partOf(zoneOf(run, `actions-${level}-${mode}-idle`), 'toggle');
          return (['pending', 'saved', 'error'] as const).flatMap((state) => {
            const measure = zoneOf(run, `actions-${level}-${mode}-${state}`);
            const toggle = partOf(measure, 'toggle');
            const at = `${measure.scene}: the toggle at (${toggle.x}, ${toggle.y}) ${toggle.w} × ${toggle.h}, (${reference.x}, ${reference.y}) ${reference.w} × ${reference.h} before any change`;
            if (holds(measure)) {
              return near(toggle.x, reference.x) && near(toggle.y, reference.y) && near(toggle.w, reference.w) && near(toggle.h, reference.h) ? [] : [at];
            }
            return near(toggle.x, reference.x) && near(toggle.w, reference.w) && toggle.y > reference.y ? [] : [at];
          });
        })
      );
      expect(faults).toEqual([]);
    });

    // SMA-437, lot V39, step A6 — the zone's probe (`probes.tsx`): the
    // instrument must SEE a label too wide for its button. A MUI button wraps
    // it rather than cutting it, so no overlap and no clip say so: the zone's
    // own rule must, and name it.
    it('sees a label too wide for its button: « Personnaliser » forced far too wide is signalled by name, in every run (the zone’s probe)', () => {
      for (const run of RUNS) {
        const probe = actionsProbes.get(run.id)?.get('probe-actions-label-too-wide');
        if (!probe) throw new Error(`No measurement for the zone's probe in ${run.id}`);
        const signalled = Object.values(zoneDefects(probe))
          .flat()
          .filter((entry): entry is string => typeof entry === 'string');
        expect(signalled.join(' | '), run.id).toContain(FORCED_ACTION_LABEL.slice(0, 44));
      }
    });

    it.each(RUNS.filter((run) => run.vw >= 600).map((run) => run.id))('%s: from 600 px up, keeps the header’s row — the pair on one line, and no room for the indicator while it is empty (risk 13)', (id) => {
      const faults = ACTIONS_SCENES.filter((scene) => !scene.unavailable).flatMap((scene) => {
        const measure = zoneOf(runOf(id), scene.name);
        const chip = partOf(measure, 'chip');
        const toggle = partOf(measure, 'toggle');
        const customize = partOf(measure, 'customize');
        const found: string[] = [];
        if (!near(toggle.y, customize.y)) found.push(`the toggle at y ${toggle.y}, Customize at y ${customize.y}`);
        // The gap is read where the toggle shares the chip's line; a zone
        // too narrow for the whole row wraps the pair under it, as before.
        const onChipLine = Math.abs(toggle.y + toggle.h / 2 - (chip.y + chip.h / 2)) <= 1;
        const before = measure.statusText === '' ? chip : partOf(measure, 'status');
        if (onChipLine && !near(toggle.x - (before.x + before.w), WIDE_GAP)) {
          found.push(`${toggle.x - (before.x + before.w)} px from the ${measure.statusText === '' ? 'chip' : 'indicator'} to the toggle`);
        }
        return found.map((fault) => `${scene.name}: ${fault}`);
      });
      expect(faults).toEqual([]);
    });
  });

  // SMA-437, lot V39, PR B, step T0 — the arrangement of the tablet, decided
  // on 25/09 as the first step of this PR (SMA-437, 13:02), then carried up
  // to 1 199 px (option (a) of the T0 report, Alexandre, 25/09): the zone on
  // its own line under the title while the grid has two columns, the pair
  // anchored so that « Terminé » no longer moves when the indicator speaks,
  // in every state. Measured UNDER THE HEADER'S REAL LAYOUT (finding E3 of #291's round
  // 1): the zone beside the page's title, or under it, where the header puts
  // it — never in a frame of its own.
  describe('the header — the actions zone under the header’s real layout (SMA-437, lot V39, T0)', () => {
    /** The runs of 600 px and more — the phone has its own arrangement, pinned above. */
    const WIDE_IDS = RUNS.filter((run) => run.vw >= 600).map((run) => run.id);
    /** Under this width — the grid's four columns — the zone has a line of its own under the title (T0, option (a)); from it, the header's row. */
    const OWN_LINE_BELOW = 1200;
    const OWN_LINE_IDS = WIDE_IDS.filter((id) => runOf(id).vw < OWN_LINE_BELOW);
    const near = (a: number, b: number) => Math.abs(a - b) <= 0.5;

    const headerOf = (run: LayoutRun, name: string): HeaderMeasure => {
      const measure = headerCases.get(run.id)?.get(name);
      if (!measure) throw new Error(`No measurement for the header scene ${name} in ${run.id}`);
      return measure;
    };
    const toggleOf = (measure: HeaderMeasure) => {
      if (!measure.parts.toggle) throw new Error(`${measure.scene}: no toggle`);
      return measure.parts.toggle;
    };
    const boxText = (box: { x: number; y: number; w: number; h: number }) => `(${box.x}, ${box.y}) ${box.w} × ${box.h}`;

    it.each(RUNS.map((run) => run.id))('%s: every state of the header is clean — no overlap, nothing clipped, nothing past the header, every text of the zone on one line', (id) => {
      for (const scene of HEADER_SCENES) {
        const measure = headerOf(runOf(id), scene.name);
        expect({ ...defects(measure), wrapped: measure.wrapped }, scene.name).toEqual({ overlaps: [], clipped: [], spills: [], beyondCard: 0, wrapped: [] });
      }
    });

    // SMA-437, lot V3-06 (A-24) — the title the zone stands beside, drawn by
    // the page's own constant: 28 px on a phone, 34 px from 600 px.
    it.each(RUNS.map((run) => run.id))('%s: draws the title as the page draws it — 28 px under 600 px, 34 px from 600, the h4’s line of 1.235 — in every state (A-24)', (id) => {
      const run = runOf(id);
      const px = run.vw < 600 ? 28 : 34;
      for (const scene of HEADER_SCENES) {
        expect(headerOf(run, scene.name).titleFont, scene.name).toEqual({ px, line: Math.round(px * 1.235 * 10) / 10 });
      }
    });

    it.each(OWN_LINE_IDS)('%s: under 1 200 px, gives the zone its own line under the title, the whole width of the header, in every state (T0)', (id) => {
      const faults = HEADER_SCENES.flatMap((scene) => {
        const measure = headerOf(runOf(id), scene.name);
        const { title, zone } = measure;
        const found: string[] = [];
        if (zone.y < title.y + title.h) found.push(`the zone at y ${zone.y}, beside the title (${title.y} to ${title.y + title.h})`);
        if (!near(zone.x, 0) || !near(zone.w, measure.header.w)) found.push(`the zone spans ${zone.x} to ${zone.x + zone.w} of ${measure.header.w} px`);
        return found.map((fault) => `${scene.name}: ${fault}`);
      });
      expect(faults).toEqual([]);
    });

    it.each(WIDE_IDS)('%s: never moves « Terminé » or « Modifier » when the indicator speaks — saving, saved or failed, from where it stood before any change (T0)', (id) => {
      const run = runOf(id);
      const faults = (['gardener', 'expert'] as const).flatMap((level) =>
        (['rest', 'edit'] as const).flatMap((mode) => {
          const reference = toggleOf(headerOf(run, `header-${level}-${mode}-idle`));
          return (['pending', 'saved', 'error'] as const).flatMap((state) => {
            const toggle = toggleOf(headerOf(run, `header-${level}-${mode}-${state}`));
            const still = near(toggle.x, reference.x) && near(toggle.y, reference.y) && near(toggle.w, reference.w) && near(toggle.h, reference.h);
            return still ? [] : [`header-${level}-${mode}-${state}: the toggle at ${boxText(toggle)}, ${boxText(reference)} before any change`];
          });
        })
      );
      expect(faults).toEqual([]);
    });

    it.each(WIDE_IDS)('%s: puts « Terminé » where « Modifier » stood, state for state — its left edge under 1 200 px, where the pair starts its line; its right edge from 1 200 px, where the header aligns the zone right (T0)', (id) => {
      const run = runOf(id);
      const ownLine = run.vw < OWN_LINE_BELOW;
      const faults = (['gardener', 'expert'] as const).flatMap((level) =>
        (['idle', 'pending', 'saved', 'error'] as const).flatMap((state) => {
          const rest = headerOf(run, `header-${level}-rest-${state}`);
          const edit = headerOf(run, `header-${level}-edit-${state}`);
          const modifier = toggleOf(rest);
          const done = toggleOf(edit);
          const edge = (measure: HeaderMeasure, box: { x: number; w: number }) =>
            ownLine ? box.x : Math.round((measure.header.w - (box.x + box.w)) * 10) / 10;
          const kept = near(edge(edit, done), edge(rest, modifier)) && near(done.y, modifier.y);
          return kept ? [] : [`${level}-${state}: « Terminé » at ${boxText(done)}, « Modifier » at ${boxText(modifier)} (${ownLine ? 'left edge' : 'right edge from the header’s end'} ${edge(edit, done)} and ${edge(rest, modifier)})`];
        })
      );
      expect(faults).toEqual([]);
    });
  });

  describe('the harness itself', () => {
    it('reads the same measurements twice: two identical runs agree on every scene, box for box (#4)', () => {
      // Guards the harness: a card measured differently on two identical
      // runs would make every assertion above a coin toss. `fr@360-twin` is
      // `fr@360` again — the whole measurement is compared, not a width.
      const twin = scenesOf(runOf('fr@360-twin'));
      for (const [name, scene] of scenesOf(runOf('fr@360'))) {
        expect(twin.get(name), name).toEqual(scene);
      }
    });

    it('does not follow the machine’s date: told another day, the same run measures the same, box for box (#8)', () => {
      // The page is told the wall clock says 3 February 2027; the harness
      // freezes its own instant over it (`freeze.ts`), so the fixtures'
      // months, the calendar's column and the relative dates do not move.
      const other = scenesOf(runOf('fr@360-clock'));
      for (const [name, scene] of scenesOf(runOf('fr@360'))) {
        expect(other.get(name), name).toEqual(scene);
      }
    });

    it('draws the same card frame in both languages: fr@360 and en@360 share the card widths (language parity)', () => {
      // Not determinism — the twin above is that: the frame comes from the
      // grid track, and « 2 PM » wider than « 14 h » may only change what
      // is drawn inside it.
      const english = scenesOf(runOf('en@360'));
      for (const [name, scene] of scenesOf(runOf('fr@360'))) {
        expect(english.get(name)?.card.w, name).toBe(scene.card.w);
      }
    });

    it('counts what the CARD cuts inside a scrolling zone as clipped by the card, never as the zone’s fold (#11)', () => {
      // The probe: a 200 px card whose zone runs 60 px past its edge. A line
      // 170 px down the zone fits the zone and is cut by the card; a line past
      // the zone's fold is cut by both, and scrolling the zone to its end
      // still leaves it past the card. Neither is reachable: both are HARD
      // clips, by the card. Measured against the nearest clipping ancestor
      // alone, both read as a scroller's fold and were ignored.
      for (const run of RUNS) {
        const probe = probeOf(run, 'probe-zone-past-card');
        const hard = probe.clipped.filter((c) => !c.scroller).map((c) => [c.label, c.by]);
        expect(hard, run.id).toEqual([
          ['"Past the card, inside the zone"', 'card'],
          ['"Past the fold of the zone"', 'card'],
        ]);
        expect(probe.hardClipped, run.id).toBe(2);
        // The cut is the card's edge, not the zone's: the first line loses
        // under 20 px, the second every pixel of its glyphs.
        expect(probe.clipped.find((c) => c.label === '"Past the card, inside the zone"')?.bottom, run.id).toBeLessThan(20);
      }
    });

    it('still lets a scrolling zone keep its lines under its fold: the fold probe has no hard clip (rule 5, #11)', () => {
      // The same lines in a zone that fits the card: cut by the zone alone,
      // brought back by a scroll — a fold, not a loss.
      for (const run of RUNS) {
        const probe = probeOf(run, 'probe-zone-fold');
        expect(probe.hardClipped, run.id).toBe(0);
        expect(probe.clipped.map((c) => [c.label, c.scroller]), run.id).toEqual([
          ['"Past the card, inside the zone"', true],
          ['"Past the fold of the zone"', true],
        ]);
      }
    });

    it('reads each scroll axis on its own: a hidden axis beside a scrolling one is a hard clip, not a fold (#12)', () => {
      // `overflow-x: hidden; overflow-y: auto`: the wide line is cut on the
      // right by the zone, for good — no scroll brings its end into view —
      // while the lines under the fold come back with a scroll. Read with one
      // `scroller` for both axes, the zone passed for scrolling and the wide
      // line's cut for a fold: a hard horizontal clip, ignored.
      const wide = `"${WIDE_LINE.slice(0, 44)}"`;
      const zone = 'div[probe-zone=true]';
      /** Each clip as [label, by, reachable, the edge it is cut on]. */
      const cuts = (probe: SceneMeasure) =>
        probe.clipped.map((c) => [c.label, c.by, c.scroller, c.right > 1 ? 'right' : c.bottom > 1 ? 'bottom' : 'other']);
      for (const run of RUNS) {
        const xHidden = probeOf(run, 'probe-x-hidden-y-auto');
        expect(cuts(xHidden), run.id).toEqual([
          [wide, zone, false, 'right'],
          ['"Past the card, inside the zone"', zone, true, 'bottom'],
          ['"Past the fold of the zone"', zone, true, 'bottom'],
        ]);
        expect(xHidden.hardClipped, run.id).toBe(1);
        // A zone that scrolls vertically loses nothing below the card's edge.
        expect(xHidden.body.beyondCard, run.id).toBe(0);
        // The symmetric zone, `overflow-x: auto; overflow-y: hidden`: the wide
        // line scrolls into view; the lines under the fold are cut for good —
        // and, hidden vertically, they are lost below the card's edge, which
        // `beyondCard` reads on the vertical axis alone.
        const yHidden = probeOf(run, 'probe-x-auto-y-hidden');
        expect(cuts(yHidden), run.id).toEqual([
          [wide, zone, true, 'right'],
          ['"Past the card, inside the zone"', zone, false, 'bottom'],
          ['"Past the fold of the zone"', zone, false, 'bottom'],
        ]);
        expect(yHidden.hardClipped, run.id).toBe(2);
        expect(yHidden.body.beyondCard, run.id).toBeGreaterThan(0);
      }
    });

    it('holds the card as a hard boundary whatever its computed overflow: a card that scrolls still counts its cuts as hard clips (SMA-446, #13)', () => {
      // The probe: the widgets' 200 px card declared `overflow: auto` — a
      // card that would scroll whole, which no card may: a ZONE scrolls
      // inside the card (rule 5), the card itself never does — over a zone
      // that clips nothing. The card is the only clipper of the line 170 px
      // down and the line 320 px down. Read from the card's computed axes,
      // the card passed for a scroller and both cuts for a fold — `hardClipped`
      // 0, `beyondCard` 0 — and `defects()` saw nothing: a loss the instrument
      // hid. The card is a hard boundary whatever its style says.
      for (const run of RUNS) {
        const probe = probeOf(run, 'probe-card-scrolls');
        // The premise, measured: the card computes `auto` on both axes and its zone clips nothing.
        expect(probe.cardOverflow, run.id).toEqual({ x: 'auto', y: 'auto' });
        expect(probe.zoneOverflow, run.id).toEqual({ x: 'visible', y: 'visible' });
        expect(probe.clipped.map((c) => [c.label, c.by, c.scroller]), run.id).toEqual([
          ['"Past the card, inside the zone"', 'card', false],
          ['"Past the fold of the zone"', 'card', false],
        ]);
        expect(probe.hardClipped, run.id).toBe(2);
        expect(probe.body.beyondCard, run.id).toBeGreaterThan(0);
      }
    });

    it('sees the pinning: a Small card taller than its row is CUT at 273 px from 600 px up, and grows on a phone (SMA-437, A-N10)', () => {
      // 400 px of lines in a card as tall as its cell. From 600 px up the cell
      // is pinned: the card stops at 273 px and the lines below are a hard
      // clip by the card. Without the pinning an `auto` row would have grown
      // to the lines and cut nothing.
      for (const run of WIDE_RUNS) {
        const probe = probeOf(run, 'probe-pinned-overflow');
        expect(probe.card.h, run.id).toBe(273);
        expect(probe.hardClipped, run.id).toBeGreaterThan(0);
        expect(new Set(probe.clipped.map((c) => c.by)), run.id).toEqual(new Set(['card']));
      }
      for (const width of PHONE_WIDTHS) {
        const probe = probeOf(runOf(`fr@${width}`), 'probe-pinned-overflow');
        expect(probe.card.h, `fr@${width}`).toBeGreaterThan(273);
        expect(probe.hardClipped, `fr@${width}`).toBe(0);
      }
    });

    it('sees the Full width take the height of its content — no 273 px floor — across every column (SMA-437, A-N10, A-N12)', () => {
      // One line in a Full-width card: 54 px, far under a row. On develop,
      // whose rows were 273 px tracks, this probe measured 273.
      for (const run of WIDE_RUNS) {
        const probe = probeOf(run, 'probe-wide-short');
        expect(probe.card.h, run.id).toBe(WIDE_SHORT_HEIGHT);
        expect(probe.card.w, run.id).toBe(gridWidthAt(run.vw));
        expect(probe.hardClipped, run.id).toBe(0);
      }
      // The phone keeps its `minmax(200px, auto)` floor (V7): the band is 200 px there.
      for (const width of PHONE_WIDTHS) {
        expect(probeOf(runOf(`fr@${width}`), 'probe-wide-short').card.h, `fr@${width}`).toBe(200);
      }
    });

    it('reads a foot stuck at the BOTTOM of a zone as it reads the axis stuck at the top: what it covers is hidden, what it leaves is seen — the one overlap above it is reported (SMA-437, lot V3-06, A-25)', () => {
      // The probe: a zone whose last child is a 40 px foot, `position:
      // sticky; bottom: 0` — the invitations' foot in Large (A-21, A-22). At
      // rest a line runs wholly under it, another straddles its top edge, and
      // a text is laid over the straddling line's seen half, on purpose. Read
      // as a column stuck to the right — `top` alone meant « vertical » — the
      // straddling line and the text over it were hidden whole, and that
      // overlap went unseen; the line under the foot is covered, never an
      // overlap of the foot's own text.
      for (const run of RUNS) {
        const probe = probeOf(run, 'probe-sticky-foot');
        const seen = probe.overlaps
          .filter((o) => Math.min(o.w, o.h) >= VISIBLE_OVERLAP_PX)
          .map((o) => [o.a, o.b].sort().join(' ∩ '));
        expect(seen, run.id).toEqual(['"Overlay over the straddling line" ∩ "Straddling the foot"']);
        // Nothing of it is lost: the zone scrolls, the foot follows its fold.
        expect(probe.hardClipped, run.id).toBe(0);
      }
    });

    it('measures the CSS rule the scenes rely on: `overflow-y: auto` declared alone computes `overflow-x` to `auto` in the engine (#12)', () => {
      // Every scrolling zone of the widgets declares `overflowY: 'auto'` and
      // nothing for the other axis. CSS Overflow 3 computes that axis to
      // `auto`, so both scroll and the per-axis reading classifies those zones
      // as the merged one did — read from Chrome here, not from the text of
      // the specification. The mixed zones compute as declared: the probes
      // above measure what they claim to.
      for (const run of RUNS) {
        expect(probeOf(run, 'probe-zone-fold').zoneOverflow, run.id).toEqual({ x: 'auto', y: 'auto' });
        expect(probeOf(run, 'probe-zone-past-card').zoneOverflow, run.id).toEqual({ x: 'auto', y: 'auto' });
        expect(probeOf(run, 'probe-x-hidden-y-auto').zoneOverflow, run.id).toEqual({ x: 'hidden', y: 'auto' });
        expect(probeOf(run, 'probe-x-auto-y-hidden').zoneOverflow, run.id).toEqual({ x: 'auto', y: 'hidden' });
        for (const scene of scenesOf(run).values()) expect(scene.zoneOverflow, `${run.id} ${scene.scene}`).toBeNull();
      }
    });
  });
});
