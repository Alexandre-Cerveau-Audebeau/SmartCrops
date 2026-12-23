import type { CellData } from '../../types/GardenLayout';
import { parseCellsJson, serializeCellsJson } from '../../types/GardenLayout';
import type { ExposureCategory, Moment, Season } from '../../utils/exposure';
import type { InfrastructureType } from '../../utils/infrastructure';
import type { ArmedSoil, SoilType } from '../../utils/soil';
import { SOIL_ERASER } from '../../utils/soil';
import {
  footprintFits,
  partitionPlacementsForTemplate,
} from './placementGeometry';

/**
 * A placement with a CLIENT identity. The `id` is the server placement id
 * when hydrated from a saved layout, or a locally generated one for
 * placements created since the last save — selection is ID-based (5.1-B).
 * The id is stripped before the save payload (SavePlacementData carries no
 * id), so it never reaches the wire.
 */
export interface PlannerPlacement {
  id: string;
  plantId: string;
  startRow: number;
  startCol: number;
  spanRows: number;
  spanCols: number;
  notes: string | null;
}

export interface LayoutSnapshot {
  grid: CellData[][] | null;
  layoutWidth: number;
  layoutHeight: number;
  cellSize: string;
  placements: PlannerPlacement[];
}

/**
 * One history entry, of `past` or of `future`: a draft (cells, placements,
 * cell size) and its save context — the saved plan Cancel restores and the
 * dirty flag. snapshotOf records the five fields as the state holds them;
 * MARK_SAVED then rewrites the save context of every entry (realignedOn).
 * UNDO and REDO write the five back and read the two dimensions from the
 * grid (restoredFrom).
 */
interface DraftSnapshot {
  grid: CellData[][] | null;
  placements: PlannerPlacement[];
  cellSize: string;
  lastSaved: LayoutSnapshot | null;
  isDirty: boolean;
}

/**
 * Why placements were dropped by the last structural action (SMA-18 lot 2):
 * `bounds` — the historical reason (row/column removals, RESIZED, painting a
 * cell inactive, SET_ALL_CELLS); `template` — evicted by APPLY_TEMPLATE
 * because their spot was no longer free. The page picks the toast copy from
 * it; the event channel (removedCount/removedSeq) stays the one it always was.
 */
export type RemovalReason = 'bounds' | 'template';

export interface PlannerState {
  grid: CellData[][] | null;
  layoutWidth: number;
  layoutHeight: number;
  cellSize: string;
  placements: PlannerPlacement[];
  isDirty: boolean;
  shapeEditMode: boolean;
  /** Visual zoom (purely view-state — does not affect saved data). */
  zoom: number;
  /** Drag-to-paint: whether a paint drag is in progress and its polarity. */
  isPainting: boolean;
  paintAction: boolean | null;
  /**
   * Infrastructure paint mode (SMA-15 5.4) — the third mutually exclusive
   * editing mode (selection / shape-edit / infrastructure-paint). Arming a
   * type from the sidebar ENTERS the mode (and leaves shape-edit); the mode
   * cannot be entered without an armed type. `infraPaintValue` is the drag
   * polarity — the type being applied, or null while a drag is CLEARING
   * (started on a cell already carrying the armed type, mirroring
   * shape-edit's toggle-polarity model).
   */
  infraMode: boolean;
  infraType: InfrastructureType | null;
  infraPaintValue: InfrastructureType | null;
  /**
   * Place mode (SMA-193 5.5) — the fourth mutually exclusive editing mode.
   * Arming a plant from the sidebar ENTERS the mode (and leaves shape-edit +
   * infrastructure). Since lot 3 R2 (product ruling 22 Jul) the mode may
   * ALSO be entered WITHOUT an armed plant — the move-only entry, a
   * deliberate divergence from the infra mirror; an armed plant remains
   * required for placing NEW plants. The armed plant stays remembered on
   * every mode exit so the toolbar button can re-enter.
   */
  placeMode: boolean;
  placePlantId: string | null;
  /**
   * Soil paint mode (SMA-14) — the fifth mutually exclusive editing mode,
   * mirroring infrastructure's grammar field for field: arming a type from
   * the sidebar SOLS tab ENTERS the mode (and leaves the others); the mode
   * cannot be entered without an armed type; `soilPaintValue` is the drag
   * polarity — the type being applied, or null while a drag is CLEARING
   * (started on a cell already carrying the armed type, or with the ERASER
   * armed — R3: the sentinel is armable but never storable, so the polarity
   * stays SoilType | null and nothing 'erase'-shaped can reach the grid).
   */
  soilMode: boolean;
  soilType: ArmedSoil | null;
  soilPaintValue: SoilType | null;
  /**
   * Snapshot of the last saved layout. This is the planner's whole "undo":
   * Cancel restores it wholesale (there is no history stack — pre-5.1B the
   * snapshot lived in a ref and handleCancel deep-copied it back).
   */
  lastSaved: LayoutSnapshot | null;
  /**
   * Transient removal event: `removedSeq` bumps each time a structural
   * action drops placements; the page turns it into the info toast +
   * selection clear (the old notifyRemovedPlacements side effects).
   */
  removedCount: number;
  removedSeq: number;
  /** Reason behind the last removal event (see RemovalReason). */
  removedReason: RemovalReason;
  /**
   * Exposure layer (SMA-17 5.3-D) — pure VIEW state, session-only (never
   * persisted, deliberately opt-in per visit): the layer starts hidden, the
   * presets default to the mockup's "été · midi". The moment preset is wired
   * but visually inert until 5.4 ships cast shadows — only the legend title
   * reflects it (honesty: no fake variation).
   */
  exposureVisible: boolean;
  exposureMoment: Moment;
  exposureSeason: Season;
  /**
   * Undo history: the drafts UNDO goes back to, the oldest first. A case
   * that spreads pushHistory appends the draft it replaces; REDO appends the
   * draft it leaves; UNDO takes the newest off. HYDRATE_FROM_LAYOUT,
   * RESTORE_LAST_SAVED and DISCARD_DRAFT empty it (noHistory).
   */
  past: DraftSnapshot[];
  /**
   * Redo history: the drafts REDO goes forward to, the next one last. UNDO
   * appends the draft it leaves; REDO takes the last one off. afterEdit
   * empties it — in every case that spreads pushHistory and in the first
   * SETUP_CONFIRMED — and so does noHistory.
   */
  future: DraftSnapshot[];
}

/** Zoom clamp bounds — single source of truth, shared with the toolbar's
 * disabled checks (GridControls). */
export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 2;

/** Mirrors GardenPlacement.Notes' HasMaxLength(500). The reducer boundary
 * owns the wire/DB ceiling (SET_PLACEMENT_NOTES clamps to it); the panel's
 * input maxLength reads THIS constant so the two can never drift. */
export const NOTES_MAX_LENGTH = 500;

/**
 * The one history cap: afterEdit keeps this many entries of `past`, the
 * newest, and empties `future`. UNDO and REDO each take one entry off a
 * stack and append one to the other.
 */
export const UNDO_CAP = 50;

export const initialPlannerState: PlannerState = {
  grid: null,
  layoutWidth: 0,
  layoutHeight: 0,
  cellSize: '50cm',
  placements: [],
  isDirty: false,
  shapeEditMode: false,
  zoom: 1,
  isPainting: false,
  paintAction: null,
  infraMode: false,
  infraType: null,
  infraPaintValue: null,
  placeMode: false,
  placePlantId: null,
  soilMode: false,
  soilType: null,
  soilPaintValue: null,
  lastSaved: null,
  removedCount: 0,
  removedSeq: 0,
  removedReason: 'bounds',
  exposureVisible: false,
  exposureMoment: 'noon',
  exposureSeason: 'summer',
  past: [],
  future: [],
};

export type PlannerAction =
  | {
      type: 'HYDRATE_FROM_LAYOUT';
      width: number;
      height: number;
      cellSize: string;
      cellsJson: string | null;
      placements: PlannerPlacement[];
    }
  | { type: 'SETUP_CONFIRMED'; cols: number; rows: number; cellSize: string }
  | { type: 'RESIZED'; width: number; height: number; cellSize: string }
  /**
   * Apply a garden template (SMA-18 lot 2): the grid, its dimensions, the
   * cellSize and the template's placements arrive ALREADY RESOLVED (plant
   * ids, spans, client ids — the page resolves scientific names against the
   * catalog; the reducer stays pure). One undo entry for the whole change.
   */
  | {
      type: 'APPLY_TEMPLATE';
      grid: CellData[][];
      width: number;
      height: number;
      cellSize: string;
      placements: PlannerPlacement[];
    }
  | { type: 'PAINT_START'; row: number; col: number }
  | { type: 'PAINT_ENTER'; row: number; col: number }
  | { type: 'PAINT_END' }
  | { type: 'SET_ALL_CELLS'; active: boolean }
  | { type: 'ADD_ROW_TOP' }
  | { type: 'ADD_ROW_BOTTOM' }
  | { type: 'ADD_COL_LEFT' }
  | { type: 'ADD_COL_RIGHT' }
  | { type: 'REMOVE_ROW_TOP' }
  | { type: 'REMOVE_ROW_BOTTOM' }
  | { type: 'REMOVE_COL_LEFT' }
  | { type: 'REMOVE_COL_RIGHT' }
  | {
      type: 'ADD_PLACEMENT';
      id: string;
      plantId: string;
      row: number;
      col: number;
      spanRows: number;
      spanCols: number;
    }
  | {
      type: 'REPLACE_PLACEMENT';
      placementId: string;
      plantId: string;
      spanRows: number;
      spanCols: number;
    }
  | {
      type: 'MOVE_PLACEMENT';
      placementId: string;
      startRow: number;
      startCol: number;
    }
  | {
      type: 'SET_PLACEMENT_FOOTPRINT';
      placementId: string;
      spanRows: number;
      spanCols: number;
    }
  | { type: 'SET_PLACEMENT_NOTES'; placementId: string; notes: string | null }
  | { type: 'REMOVE_PLACEMENT'; placementId: string }
  | { type: 'SET_SHAPE_EDIT_MODE'; enabled: boolean }
  | { type: 'SET_INFRA_TYPE'; infraType: InfrastructureType | null }
  | { type: 'SET_INFRA_MODE'; enabled: boolean }
  /** Arm a soil type or the eraser (enters soil mode) or disarm with null. */
  | { type: 'SET_SOIL_TYPE'; soilType: ArmedSoil | null }
  /** Enter (requires an armed type) or leave soil paint mode. */
  | { type: 'SET_SOIL_MODE'; enabled: boolean }
  /** R3: write the armed soil to EVERY active cell (the eraser clears them)
   * in one history entry — a real garden has one dominant soil. */
  | { type: 'SET_ALL_SOIL' }
  | { type: 'SET_PLACE_PLANT'; plantId: string | null }
  | { type: 'SET_PLACE_MODE'; enabled: boolean }
  | { type: 'ENTER_SELECTION_MODE' }
  | { type: 'ZOOM_IN' }
  | { type: 'ZOOM_OUT' }
  | { type: 'MARK_SAVED'; submitted: LayoutSnapshot }
  | { type: 'RESTORE_LAST_SAVED' }
  | { type: 'DISCARD_DRAFT' }
  | { type: 'TOGGLE_EXPOSURE' }
  | { type: 'SET_EXPOSURE_MOMENT'; moment: Moment }
  | { type: 'SET_EXPOSURE_SEASON'; season: Season }
  | {
      type: 'SET_CELL_EXPOSURE_OVERRIDE';
      row: number;
      col: number;
      value: ExposureCategory | null;
    }
  | { type: 'UNDO' }
  | { type: 'REDO' };

const copyGrid = (grid: CellData[][] | null): CellData[][] | null =>
  grid ? grid.map((row) => row.map((cell) => ({ ...cell }))) : null;

/** Paint actions receive pointer-derived coordinates — validate them against
 * the grid BEFORE any indexing (an out-of-bounds read would crash render). */
const isInsideGrid = (
  grid: CellData[][],
  row: number,
  col: number
): boolean =>
  row >= 0 && row < grid.length && col >= 0 && col < (grid[row]?.length ?? 0);

const copyPlacements = (placements: PlannerPlacement[]): PlannerPlacement[] =>
  placements.map((p) => ({ ...p }));

/** Does the placement's span cover the given cell? (F7 — painting a cell
 * inactive must evict whatever occupies it, like RESIZED already does.) */
const occupiesCell = (
  p: PlannerPlacement,
  row: number,
  col: number
): boolean =>
  row >= p.startRow &&
  row < p.startRow + p.spanRows &&
  col >= p.startCol &&
  col < p.startCol + p.spanCols;

/** Painting state must not survive an editing-context change (F6): hydration,
 * restore, draft discard and every mode switch all reset through this. The
 * infra polarity disarms with the shared drag flag (5.4). */
const disarmedPainting = {
  isPainting: false,
  paintAction: null,
  infraPaintValue: null,
  soilPaintValue: null,
} as const;

/** Entering an editing context (fresh setup, another garden's hydration)
 * always lands in SELECTION mode (SMA-303): shape-edit must not leak across
 * garden switches, and a still-armed infra type or plant must not turn the
 * new grid into a paint/place surface — the armed type AND the armed plant
 * stay remembered, like every mode exit. Single shared source for these
 * resets so the entry points can never diverge. Every SET_*_MODE case spreads
 * this FIRST and then flips its own flag on (5.5): mutual exclusion between
 * the four modes is structural, not per-case bookkeeping. The dedicated
 * ENTER_SELECTION_MODE action (R3) is this constant made visible: the
 * toolbar's Sélection button and Escape-in-Place both dispatch it, so
 * "return to selection" is one action, not a per-mode dispatch fan. */
const enterSelectionMode = {
  ...disarmedPainting,
  shapeEditMode: false,
  infraMode: false,
  placeMode: false,
  soilMode: false,
} as const;

/** The two history stacks, always written together. */
type HistoryStacks = Pick<PlannerState, 'past' | 'future'>;

/** The current draft as a history entry: grid and placements deep-copied. */
const snapshotOf = (state: PlannerState): DraftSnapshot => ({
  grid: copyGrid(state.grid),
  placements: copyPlacements(state.placements),
  cellSize: state.cellSize,
  // Save context (R6): lastSaved is immutable once created (MARK_SAVED /
  // HYDRATE build fresh objects), so the reference is safe to share.
  lastSaved: state.lastSaved,
  isDirty: state.isDirty,
});

/**
 * The two stacks after an edit, given the `past` the edit leaves: `past` cut
 * down to its UNDO_CAP newest entries, `future` emptied.
 */
const afterEdit = (past: DraftSnapshot[]): HistoryStacks => ({
  past: past.length > UNDO_CAP ? past.slice(past.length - UNDO_CAP) : past,
  future: [],
});

/**
 * The two stacks after an edit of the CURRENT draft: its snapshot is appended
 * to `past`, then afterEdit. A case spreads it AFTER its guards: one that
 * returns the state before the spread touches neither stack.
 */
const pushHistory = (state: PlannerState): HistoryStacks =>
  afterEdit([...state.past, snapshotOf(state)]);

/** Both stacks empty: a hydration, a restore and a discard spread this. */
const noHistory = (): HistoryStacks => ({ past: [], future: [] });

/**
 * What UNDO and REDO write from the entry they take off a stack: the draft
 * (grid and placements copied again, the two dimensions read from the grid,
 * the cell size) and the save context recorded with it.
 */
const restoredFrom = (
  entry: DraftSnapshot
): Pick<
  PlannerState,
  | 'grid'
  | 'placements'
  | 'layoutWidth'
  | 'layoutHeight'
  | 'cellSize'
  | 'lastSaved'
  | 'isDirty'
> => ({
  grid: copyGrid(entry.grid),
  placements: copyPlacements(entry.placements),
  // Dimensions FOLLOW the restored cells (undoing RESIZED/add-row must
  // restore them); a null grid means back to the pre-setup draft.
  layoutWidth: entry.grid?.[0]?.length ?? 0,
  layoutHeight: entry.grid?.length ?? 0,
  // cellSize restored WITH the cells (SMA-18 lot 2): undoing a RESIZED or
  // an APPLY_TEMPLATE gives the previous cell size back.
  cellSize: entry.cellSize,
  // Save-state restored WITH the content (R6, CR accept): undoing the only
  // post-save edit lands clean, and a lastSaved cleared later
  // (SETUP_CONFIRMED) comes back so Cancel can still reach the saved garden.
  lastSaved: entry.lastSaved,
  isDirty: entry.isDirty,
});

/**
 * Builds the one test of « the same plan »: MARK_SAVED applies it to a draft
 * that is not the submitted revision, and realignedOn to every entry of both
 * stacks. A draft holds `saved` when it does not differ from it in what a
 * save sends: the cell size, the grid's two dimensions, the cells as
 * serializeCellsJson writes them, the number of placements, and each
 * placement's plant, anchor, spans and notes, taken in order. A placement's
 * client id is not sent and is not compared. The saved cells are serialized
 * once, when the test is built.
 */
const holdsPlanOf = (
  saved: LayoutSnapshot
): ((draft: Pick<DraftSnapshot, 'grid' | 'placements' | 'cellSize'>) => boolean) => {
  const savedCells = saved.grid ? serializeCellsJson(saved.grid) : null;
  return (draft) =>
    draft.cellSize === saved.cellSize &&
    (draft.grid?.[0]?.length ?? 0) === saved.layoutWidth &&
    (draft.grid?.length ?? 0) === saved.layoutHeight &&
    (draft.grid ? serializeCellsJson(draft.grid) : null) === savedCells &&
    draft.placements.length === saved.placements.length &&
    draft.placements.every((p, index) => {
      const q = saved.placements[index];
      return (
        p.plantId === q.plantId &&
        p.startRow === q.startRow &&
        p.startCol === q.startCol &&
        p.spanRows === q.spanRows &&
        p.spanCols === q.spanCols &&
        p.notes === q.notes
      );
    });
};

/**
 * Builds the function MARK_SAVED maps over both stacks. It gives an entry
 * `saved` as its lastSaved, and as its isDirty whether the entry does not
 * hold `saved` (holdsPlanOf).
 */
const realignedOn = (
  saved: LayoutSnapshot
): ((entry: DraftSnapshot) => DraftSnapshot) => {
  const holdsSaved = holdsPlanOf(saved);
  return (entry) => ({ ...entry, lastSaved: saved, isDirty: !holdsSaved(entry) });
};


/** Bump the transient removal event only when placements were dropped. The
 * reason defaults to the historical `bounds` so the eight pre-existing
 * callers read unchanged; APPLY_TEMPLATE names its own (SMA-18 lot 2). */
const withRemoval = (
  state: PlannerState,
  removedCount: number,
  reason: RemovalReason = 'bounds'
): Pick<PlannerState, 'removedCount' | 'removedSeq' | 'removedReason'> =>
  removedCount > 0
    ? { removedCount, removedSeq: state.removedSeq + 1, removedReason: reason }
    : {
        removedCount: state.removedCount,
        removedSeq: state.removedSeq,
        removedReason: state.removedReason,
      };

export function plannerReducer(
  state: PlannerState,
  action: PlannerAction
): PlannerState {
  switch (action.type) {
    case 'HYDRATE_FROM_LAYOUT': {
      const grid = parseCellsJson(action.cellsJson, action.width, action.height);
      return {
        ...state,
        ...enterSelectionMode,
        ...noHistory(), // new garden context — both stacks emptied
        grid,
        layoutWidth: action.width,
        layoutHeight: action.height,
        cellSize: action.cellSize,
        placements: action.placements,
        isDirty: false,
        lastSaved: {
          grid: copyGrid(grid),
          layoutWidth: action.width,
          layoutHeight: action.height,
          cellSize: action.cellSize,
          placements: copyPlacements(action.placements),
        },
      };
    }

    case 'SETUP_CONFIRMED':
      // F5/F8 (SMA-17): a first setup establishes a FRESH layout — placements
      // and the saved snapshot RESET, so the reducer contract no longer leans on
      // UI reachability (setup only opens on a garden with no layout). Editing an
      // existing garden's dimensions goes through RESIZED, which preserves cells
      // and filters out-of-bounds placements — never a wipe. The transient
      // editing fields reset too (CR 496d6f2a): any in-flight paint is disarmed
      // and shape-edit mode is left, so the fresh grid starts in a clean state.
      return {
        ...state,
        ...enterSelectionMode,
        // Undoable content change (5.3-D R2) — but NEVER push the pre-setup
        // null-grid snapshot (R3, CR accept): undoing the very FIRST setup
        // would restore grid:null with lastSaved:null and strand the user on
        // a blank planner (the whole layout is gated on `grid &&`). Without
        // a grid, `past` is handed to afterEdit as it is.
        ...(state.grid ? pushHistory(state) : afterEdit(state.past)),
        grid: parseCellsJson(null, action.cols, action.rows),
        layoutWidth: action.cols,
        layoutHeight: action.rows,
        cellSize: action.cellSize,
        placements: [],
        lastSaved: null,
        isDirty: true,
      };

    case 'RESIZED': {
      const newGrid: CellData[][] = [];
      for (let r = 0; r < action.height; r++) {
        newGrid[r] = [];
        for (let c = 0; c < action.width; c++) {
          if (state.grid && r < state.grid.length && c < state.grid[r].length) {
            newGrid[r][c] = state.grid[r][c];
          } else {
            newGrid[r][c] = { active: true };
          }
        }
      }
      const filtered = state.placements.filter(
        (p) =>
          p.startRow + p.spanRows <= action.height &&
          p.startCol + p.spanCols <= action.width
      );
      // The same state object comes back when the state already has the asked
      // width, height and cell size and the filter above kept every placement.
      if (
        action.width === state.layoutWidth &&
        action.height === state.layoutHeight &&
        action.cellSize === state.cellSize &&
        filtered.length === state.placements.length
      ) {
        return state;
      }
      return {
        ...state,
        ...pushHistory(state),
        grid: newGrid,
        layoutWidth: action.width,
        layoutHeight: action.height,
        cellSize: action.cellSize,
        placements: filtered,
        isDirty: true,
        ...withRemoval(state, state.placements.length - filtered.length),
      };
    }

    case 'APPLY_TEMPLATE': {
      // SMA-18 lot 2: the ONE-entry mass action the templates needed. The
      // grid, dimensions, cellSize and placements are replaced wholesale —
      // like SETUP_CONFIRMED — but `lastSaved` is PRESERVED (Cancel still
      // reaches the saved garden) and existing placements are re-fitted
      // rather than wiped: the ones whose spot stays free on the new grid
      // survive, the others are dropped and reported through the removal
      // event (withRemoval, reason 'template'). The template's own placements
      // are trusted as given — they are compile-time constants pinned by
      // gardenTemplates.test.ts (bounds, no overlap, footprintFits on the
      // derived grid); only the EXISTING placements go through the guard.
      // Guarded no-op without a grid: a template applies to a draft, and the
      // UI can only reach the dialog once SETUP_CONFIRMED / hydration made
      // one (the page's `grid &&` gate).
      if (!state.grid) return state;
      const { kept } = partitionPlacementsForTemplate(
        action.grid,
        action.placements,
        state.placements
      );
      return {
        ...state,
        ...enterSelectionMode,
        // ONE history entry for the whole application (the SET_ALL_SOIL
        // precedent): a single undo brings back cells, placements,
        // dimensions AND cellSize (snapshot extended for this action).
        ...pushHistory(state),
        grid: copyGrid(action.grid)!,
        layoutWidth: action.width,
        layoutHeight: action.height,
        cellSize: action.cellSize,
        placements: [...action.placements, ...kept],
        isDirty: true,
        ...withRemoval(
          state,
          state.placements.length - kept.length,
          'template'
        ),
      };
    }

    case 'PAINT_START': {
      if (!state.grid) return state;
      if (!isInsideGrid(state.grid, action.row, action.col)) return state;
      if (state.shapeEditMode) {
        const currentActive = state.grid[action.row][action.col].active;
        const copy = copyGrid(state.grid)!;
        copy[action.row][action.col] = {
          ...copy[action.row][action.col],
          active: !currentActive,
        };
        // Painting a cell INACTIVE evicts whatever occupied it (F7) — same
        // semantics (filter + removal toast) as the RESIZED out-of-bounds drop.
        const filtered = currentActive
          ? state.placements.filter(
              (p) => !occupiesCell(p, action.row, action.col)
            )
          : state.placements;
        return {
          ...state,
          ...pushHistory(state),
          grid: copy,
          placements: filtered,
          isPainting: true,
          paintAction: !currentActive,
          isDirty: true,
          ...withRemoval(state, state.placements.length - filtered.length),
        };
      }
      // Infrastructure paint (SMA-15 5.4) — same drag pattern, targeting
      // cell.infrastructure. ACTIVE cells only (an inactive cell renders
      // cellOff, so a painted value would be invisible — the shape-edit
      // eligibility precedent); placements do NOT block painting (a plant
      // over a trellis is the documented layering). Starting on a cell that
      // already carries the armed type locks a CLEARING drag — the same
      // toggle-polarity model as shape-edit.
      if (state.infraMode && state.infraType) {
        const cell = state.grid[action.row][action.col];
        if (!cell.active) return state;
        const apply =
          cell.infrastructure === state.infraType ? null : state.infraType;
        const copy = copyGrid(state.grid)!;
        if (apply === null) {
          // Sparse contract (like the override): clearing REMOVES the key.
          delete copy[action.row][action.col].infrastructure;
        } else {
          copy[action.row][action.col].infrastructure = apply;
        }
        return {
          ...state,
          ...pushHistory(state),
          grid: copy,
          isPainting: true,
          infraPaintValue: apply,
          isDirty: true,
        };
      }
      // Soil paint (SMA-14) — the infrastructure branch mirrored onto
      // cell.soil: ACTIVE cells only (a painted value on cellOff would be
      // invisible), placements do NOT block painting (the trame under a
      // plant is the documented §15 layering), and starting on a cell that
      // already carries the armed type locks a CLEARING drag. With the
      // ERASER armed (R3) the drag ALWAYS clears, whatever the cell
      // carries — the discoverable path the same-type toggle never was.
      if (state.soilMode && state.soilType) {
        const cell = state.grid[action.row][action.col];
        if (!cell.active) return state;
        const apply =
          state.soilType === SOIL_ERASER || cell.soil === state.soilType
            ? null
            : state.soilType;
        // Starting a CLEARING drag on a cell with nothing to clear (only
        // reachable with the eraser) must still lock the drag so entered
        // cells erase, but without copying, dirtying or spending an undo
        // entry — the PAINT_ENTER no-op contract applied to the start.
        if ((cell.soil ?? null) === apply) {
          return { ...state, isPainting: true, soilPaintValue: apply };
        }
        const copy = copyGrid(state.grid)!;
        if (apply === null) {
          // Sparse contract (like infrastructure): clearing REMOVES the key.
          delete copy[action.row][action.col].soil;
        } else {
          copy[action.row][action.col].soil = apply;
        }
        return {
          ...state,
          ...pushHistory(state),
          grid: copy,
          isPainting: true,
          soilPaintValue: apply,
          isDirty: true,
        };
      }
      return state;
    }

    case 'PAINT_ENTER': {
      if (!state.isPainting || !state.grid) return state;
      if (!isInsideGrid(state.grid, action.row, action.col)) return state;
      // shapeEditMode is re-checked (F6): leaving shape-edit mid-drag must not
      // let a queued pointer-enter keep mutating the grid.
      if (state.shapeEditMode && state.paintAction !== null) {
        // No-op guard (R3, CR accept): entering a cell that ALREADY matches the
        // paint polarity — with no placement to evict — must not copy the grid,
        // dirty the draft, or push an undo snapshot.
        const alreadyApplied =
          state.grid[action.row][action.col].active === state.paintAction;
        const placementWouldBeEvicted =
          state.paintAction === false &&
          state.placements.some((p) => occupiesCell(p, action.row, action.col));
        if (alreadyApplied && !placementWouldBeEvicted) return state;
        const copy = copyGrid(state.grid)!;
        copy[action.row][action.col] = {
          ...copy[action.row][action.col],
          active: state.paintAction,
        };
        const filtered =
          state.paintAction === false
            ? state.placements.filter(
                (p) => !occupiesCell(p, action.row, action.col)
              )
            : state.placements;
        return {
          ...state,
          ...pushHistory(state),
          grid: copy,
          placements: filtered,
          isDirty: true,
          ...withRemoval(state, state.placements.length - filtered.length),
        };
      }
      // Infrastructure drag (5.4): the mode + armed type are re-checked (same
      // F6 contract), the polarity comes from PAINT_START's lock. The no-op
      // guard mirrors R3's: a cell already matching the polarity must not
      // copy the grid, dirty the draft, or spend an undo entry.
      if (state.infraMode && state.infraType) {
        const cell = state.grid[action.row][action.col];
        if (!cell.active) return state;
        if ((cell.infrastructure ?? null) === state.infraPaintValue) {
          return state;
        }
        const copy = copyGrid(state.grid)!;
        if (state.infraPaintValue === null) {
          delete copy[action.row][action.col].infrastructure;
        } else {
          copy[action.row][action.col].infrastructure = state.infraPaintValue;
        }
        return {
          ...state,
          ...pushHistory(state),
          grid: copy,
          isDirty: true,
        };
      }
      // Soil drag (SMA-14): mode + armed type re-checked (the same F6
      // contract), polarity from PAINT_START's lock, and the same no-op
      // guard — a cell already matching the locked polarity must not copy
      // the grid, dirty the draft, or spend an undo entry.
      if (state.soilMode && state.soilType) {
        const cell = state.grid[action.row][action.col];
        if (!cell.active) return state;
        if ((cell.soil ?? null) === state.soilPaintValue) {
          return state;
        }
        const copy = copyGrid(state.grid)!;
        if (state.soilPaintValue === null) {
          delete copy[action.row][action.col].soil;
        } else {
          copy[action.row][action.col].soil = state.soilPaintValue;
        }
        return {
          ...state,
          ...pushHistory(state),
          grid: copy,
          isDirty: true,
        };
      }
      return state;
    }

    case 'PAINT_END':
      return { ...state, ...disarmedPainting };

    case 'SET_ALL_CELLS': {
      if (!state.grid) return state;
      // Deactivating EVERY cell leaves no garden space — placements cannot
      // survive it (F7); activating all never drops anything.
      const filtered = action.active ? state.placements : [];
      // The same state object comes back when every cell already has the
      // asked flag and no placement is dropped.
      if (
        filtered.length === state.placements.length &&
        state.grid.every((row) =>
          row.every((cell) => cell.active === action.active)
        )
      ) {
        return state;
      }
      return {
        ...state,
        ...pushHistory(state),
        grid: state.grid.map((row) =>
          row.map((cell) => ({ ...cell, active: action.active }))
        ),
        placements: filtered,
        isDirty: true,
        ...withRemoval(state, state.placements.length - filtered.length),
      };
    }

    case 'ADD_ROW_TOP': {
      if (!state.grid) return state;
      const newRow: CellData[] = Array.from(
        { length: state.layoutWidth },
        () => ({ active: true })
      );
      return {
        ...state,
        ...pushHistory(state),
        grid: [newRow, ...state.grid],
        layoutHeight: state.layoutHeight + 1,
        placements: state.placements.map((p) => ({
          ...p,
          startRow: p.startRow + 1,
        })),
        isDirty: true,
      };
    }

    case 'ADD_ROW_BOTTOM': {
      if (!state.grid) return state;
      const newRow: CellData[] = Array.from(
        { length: state.layoutWidth },
        () => ({ active: true })
      );
      return {
        ...state,
        ...pushHistory(state),
        grid: [...state.grid, newRow],
        layoutHeight: state.layoutHeight + 1,
        isDirty: true,
      };
    }

    case 'ADD_COL_LEFT': {
      if (!state.grid) return state;
      return {
        ...state,
        ...pushHistory(state),
        grid: state.grid.map((row) => [{ active: true }, ...row]),
        layoutWidth: state.layoutWidth + 1,
        placements: state.placements.map((p) => ({
          ...p,
          startCol: p.startCol + 1,
        })),
        isDirty: true,
      };
    }

    case 'ADD_COL_RIGHT': {
      if (!state.grid) return state;
      return {
        ...state,
        ...pushHistory(state),
        grid: state.grid.map((row) => [...row, { active: true }]),
        layoutWidth: state.layoutWidth + 1,
        isDirty: true,
      };
    }

    case 'REMOVE_ROW_TOP': {
      if (!state.grid || state.grid.length <= 2) return state;
      const filtered = state.placements
        .filter((p) => p.startRow >= 1)
        .map((p) => ({ ...p, startRow: p.startRow - 1 }));
      return {
        ...state,
        ...pushHistory(state),
        grid: state.grid.slice(1),
        layoutHeight: state.layoutHeight - 1,
        placements: filtered,
        isDirty: true,
        ...withRemoval(state, state.placements.length - filtered.length),
      };
    }

    case 'REMOVE_ROW_BOTTOM': {
      if (!state.grid || state.grid.length <= 2) return state;
      const newHeight = state.grid.length - 1;
      const filtered = state.placements.filter(
        (p) => p.startRow + p.spanRows <= newHeight
      );
      return {
        ...state,
        ...pushHistory(state),
        grid: state.grid.slice(0, -1),
        layoutHeight: state.layoutHeight - 1,
        placements: filtered,
        isDirty: true,
        ...withRemoval(state, state.placements.length - filtered.length),
      };
    }

    case 'REMOVE_COL_LEFT': {
      if (!state.grid || !state.grid[0] || state.grid[0].length <= 2) {
        return state;
      }
      const filtered = state.placements
        .filter((p) => p.startCol >= 1)
        .map((p) => ({ ...p, startCol: p.startCol - 1 }));
      return {
        ...state,
        ...pushHistory(state),
        grid: state.grid.map((row) => row.slice(1)),
        layoutWidth: state.layoutWidth - 1,
        placements: filtered,
        isDirty: true,
        ...withRemoval(state, state.placements.length - filtered.length),
      };
    }

    case 'REMOVE_COL_RIGHT': {
      if (!state.grid || !state.grid[0] || state.grid[0].length <= 2) {
        return state;
      }
      const newWidth = state.grid[0].length - 1;
      const filtered = state.placements.filter(
        (p) => p.startCol + p.spanCols <= newWidth
      );
      return {
        ...state,
        ...pushHistory(state),
        grid: state.grid.map((row) => row.slice(0, -1)),
        layoutWidth: state.layoutWidth - 1,
        placements: filtered,
        isDirty: true,
        ...withRemoval(state, state.placements.length - filtered.length),
      };
    }

    case 'ADD_PLACEMENT': {
      // SMA-193 (5.5): the footprint arrives with the action (spacing→cells
      // rule computed by the UI) and is GUARDED here — out-of-bounds, an
      // inactive covered cell, or an overlap with another placement is a
      // silent reducer no-op; the collision toast is the UI's job.
      if (!state.grid) return state;
      const candidate = {
        startRow: action.row,
        startCol: action.col,
        spanRows: action.spanRows,
        spanCols: action.spanCols,
      };
      if (!footprintFits(state.grid, state.placements, candidate).ok) {
        return state;
      }
      return {
        ...state,
        ...pushHistory(state),
        placements: [
          ...state.placements,
          {
            id: action.id,
            plantId: action.plantId,
            ...candidate,
            notes: null,
          },
        ],
        isDirty: true,
      };
    }

    case 'REPLACE_PLACEMENT': {
      // R2 (GitHub Major, converging Extension finding): swapping the plant
      // re-derives the footprint — the candidate keeps the target's anchor
      // with the NEW spacing-derived spans and revalidates via footprintFits
      // with the target itself excluded, so a replacement can neither keep a
      // stale shape nor bypass the collision/inactive/bounds guards. Failure
      // is a silent no-op, mirroring ADD_PLACEMENT (the toast is UI's job).
      const target = state.placements.find((p) => p.id === action.placementId);
      if (!target || !state.grid) return state;
      // The same plant on the same spans changes nothing: the SAME state
      // object comes back — no undo entry, the future kept, isDirty untouched.
      if (
        action.plantId === target.plantId &&
        action.spanRows === target.spanRows &&
        action.spanCols === target.spanCols
      ) {
        return state;
      }
      const candidate = {
        startRow: target.startRow,
        startCol: target.startCol,
        spanRows: action.spanRows,
        spanCols: action.spanCols,
      };
      if (
        !footprintFits(state.grid, state.placements, candidate, target.id).ok
      ) {
        return state;
      }
      return {
        ...state,
        ...pushHistory(state),
        placements: state.placements.map((p) =>
          p.id === action.placementId
            ? { ...p, plantId: action.plantId, ...candidate }
            : p
        ),
        isDirty: true,
      };
    }

    case 'MOVE_PLACEMENT': {
      // Lot 2 (DnD): moving keeps the placement's existing footprint — the
      // action carries only the new anchor; the candidate revalidates via
      // footprintFits with the target itself excluded (its old cells are
      // legal landing ground). Failure is a silent no-op, mirroring
      // ADD/REPLACE (the toast is the UI's job).
      const target = state.placements.find((p) => p.id === action.placementId);
      if (!target || !state.grid) return state;
      // CR (lot 2 R1): a drop on the placement's own anchor is a pure no-op —
      // the SAME state object comes back, so no undo entry and no dirty flag.
      if (
        action.startRow === target.startRow &&
        action.startCol === target.startCol
      ) {
        return state;
      }
      const candidate = {
        startRow: action.startRow,
        startCol: action.startCol,
        spanRows: target.spanRows,
        spanCols: target.spanCols,
      };
      if (
        !footprintFits(state.grid, state.placements, candidate, target.id).ok
      ) {
        return state;
      }
      return {
        ...state,
        ...pushHistory(state),
        placements: state.placements.map((p) =>
          p.id === action.placementId ? { ...p, ...candidate } : p
        ),
        isDirty: true,
      };
    }

    case 'SET_PLACEMENT_FOOTPRINT': {
      // Lot 3: the suggested footprint is a SUGGESTION — the user owns the
      // size (product ruling 2026-07-21; a 4×4 m tree can live in a pot on
      // one cell). Same grammar as MOVE: revalidate at the placement's own
      // anchor with itself excluded; failure is a silent no-op (the panel
      // warn is the UI's job). footprintFits enforces the ≥1 span invariant
      // itself (lot 1 R4).
      const target = state.placements.find((p) => p.id === action.placementId);
      if (!target || !state.grid) return state;
      // CR R2 (Major, data integrity): this action is a PUBLIC reducer
      // boundary — reject non-integer or non-positive spans outright.
      // footprintFits' comparisons all evaluate false on NaN, which would
      // otherwise let a corrupted footprint persist into the layout.
      if (
        !Number.isInteger(action.spanRows) ||
        !Number.isInteger(action.spanCols) ||
        action.spanRows < 1 ||
        action.spanCols < 1
      ) {
        return state;
      }
      // Idempotence (the MOVE/PAINT_ENTER invariant): unchanged spans return
      // the SAME state object — no undo entry, no dirty flag.
      if (
        action.spanRows === target.spanRows &&
        action.spanCols === target.spanCols
      ) {
        return state;
      }
      const candidate = {
        startRow: target.startRow,
        startCol: target.startCol,
        spanRows: action.spanRows,
        spanCols: action.spanCols,
      };
      if (
        !footprintFits(state.grid, state.placements, candidate, target.id).ok
      ) {
        return state;
      }
      return {
        ...state,
        ...pushHistory(state),
        placements: state.placements.map((p) =>
          p.id === action.placementId ? { ...p, ...candidate } : p
        ),
        isDirty: true,
      };
    }

    case 'SET_PLACEMENT_NOTES': {
      // SMA-309: notes were DEAD DATA — hydrated from the server, carried in
      // this state, written back by every save, and never shown to anyone.
      // Structural reason this matters: SaveLayout does RemoveRange + re-INSERT
      // of the whole placement set, so a note survives ONLY because the client
      // round-trips it. A client that dropped the field would destroy every
      // note in the garden on the next save — which is why the field stayed in
      // the reducer while the UI was missing, and why editing it belongs here
      // (history + dirty) rather than in a component's local state.
      const target = state.placements.find((p) => p.id === action.placementId);
      if (!target) return state;
      // Idempotence (the MOVE / SET_PLACEMENT_FOOTPRINT invariant): an
      // unchanged value returns the SAME state object — no undo entry, no
      // dirty churn. Boundary discipline (R3, the SET_PLACEMENT_FOOTPRINT
      // precedent): this is the ONLY write path for a field the server
      // constrains, so the 500 ceiling is enforced HERE, not only in a
      // presentational input attribute. Trimmed; whitespace-only collapses
      // into the same null "" already maps to (wire and DB store the absence
      // as null).
      const trimmed = (action.notes ?? '').trim();
      const next = trimmed === '' ? null : trimmed.slice(0, NOTES_MAX_LENGTH);
      if ((target.notes ?? null) === next) return state;
      return {
        ...state,
        ...pushHistory(state),
        placements: state.placements.map((p) =>
          p.id === action.placementId ? { ...p, notes: next } : p
        ),
        isDirty: true,
      };
    }

    case 'REMOVE_PLACEMENT':
      // The same state object comes back when no placement has the id.
      if (!state.placements.some((p) => p.id === action.placementId)) {
        return state;
      }
      return {
        ...state,
        ...pushHistory(state),
        placements: state.placements.filter((p) => p.id !== action.placementId),
        isDirty: true,
      };

    case 'SET_SHAPE_EDIT_MODE':
      // Disabling shape-edit disarms any in-flight paint drag (F6). Enabling
      // it LEAVES the other modes (mutual exclusion via enterSelectionMode) —
      // armed type/plant stay remembered so their buttons can re-enter.
      return action.enabled
        ? { ...state, ...enterSelectionMode, shapeEditMode: true }
        : { ...state, ...enterSelectionMode };

    // ── Infrastructure mode (SMA-15 5.4) ─────────────────────────────────────
    case 'SET_INFRA_TYPE':
      // Arming a type ENTERS infrastructure mode (and leaves the others,
      // enterSelectionMode). Disarming (null) exits ONLY infra mode: unlike
      // mode entries, a null-disarm can fire while ANOTHER mode is active
      // (armed values are remembered across mode exits), so it must not
      // eject the user from shape-edit/place (5.5 review). Both disarm any
      // in-flight drag (F6 contract).
      return action.infraType === null
        ? { ...state, ...disarmedPainting, infraType: null, infraMode: false }
        : {
            ...state,
            ...enterSelectionMode,
            infraType: action.infraType,
            infraMode: true,
          };

    case 'SET_INFRA_MODE':
      // Entering REQUIRES an armed type (the sidebar arms it) — a guarded
      // no-op otherwise, mirroring how every reducer guard works. Leaving
      // keeps the type armed for a later re-entry.
      if (action.enabled) {
        if (!state.infraType) return state;
        return { ...state, ...enterSelectionMode, infraMode: true };
      }
      return { ...state, ...enterSelectionMode };

    // ── Soil mode (SMA-14) — exact infra-grammar mirror ──────────────────────
    case 'SET_SOIL_TYPE':
      // Arming a type ENTERS soil mode (and leaves the others); disarming
      // (null) exits ONLY soil mode — the same own-mode exit rule as
      // SET_INFRA_TYPE's null branch (a null-disarm can fire while another
      // mode is active and must not eject the user from it). Both disarm
      // any in-flight drag (F6 contract).
      return action.soilType === null
        ? { ...state, ...disarmedPainting, soilType: null, soilMode: false }
        : {
            ...state,
            ...enterSelectionMode,
            soilType: action.soilType,
            soilMode: true,
          };

    case 'SET_SOIL_MODE':
      // Entering REQUIRES an armed type (the sidebar SOLS tab arms it) — a
      // guarded no-op otherwise, the Infrastructures gate exactly (NOT the
      // Place divergence: soil has no armless function). Leaving keeps the
      // type armed for a later re-entry.
      if (action.enabled) {
        if (!state.soilType) return state;
        return { ...state, ...enterSelectionMode, soilMode: true };
      }
      return { ...state, ...enterSelectionMode };

    case 'SET_ALL_SOIL': {
      // R3: fill the whole garden with the armed soil — ACTIVE cells only
      // (the paint branch's own eligibility), placements do not block
      // (consistent with painting), and infrastructure cells are WRITTEN
      // like the paint branch writes under them today: masking is a RENDER
      // rule, so the soil survives if the infrastructure is later removed.
      // With the ERASER armed the same action clears every cell's soil —
      // that falls out of the shared polarity, deliberately.
      if (!state.grid) return state;
      // Armed type ONLY — deliberately NOT gated on soilMode: the panel's
      // button enables on the armed value (which every mode exit remembers),
      // and a button click is explicit intent, unlike the ambient pointer
      // events that make the PAINT_* branches require their mode.
      if (!state.soilType) return state;
      const value = state.soilType === SOIL_ERASER ? null : state.soilType;
      // Idempotence (the guarded-action contract): if every eligible cell
      // already carries the value, return the SAME state object — no copy,
      // no dirty, no history entry.
      const wouldChange = state.grid.some((row) =>
        row.some((cell) => cell.active && (cell.soil ?? null) !== value)
      );
      if (!wouldChange) return state;
      return {
        ...state,
        // ONE history entry for the whole fill — a single undo restores
        // every cell, unlike a per-cell paint drag.
        ...pushHistory(state),
        grid: state.grid.map((row) =>
          row.map((cell) => {
            if (!cell.active || (cell.soil ?? null) === value) {
              return { ...cell };
            }
            const copy = { ...cell };
            if (value === null) {
              delete copy.soil; // sparse contract, like the paint branches
            } else {
              copy.soil = value;
            }
            return copy;
          })
        ),
        isDirty: true,
      };
    }

    // ── Place mode (SMA-193 5.5) — exact infra-grammar mirror ────────────────
    case 'SET_PLACE_PLANT':
      // Arming a plant ENTERS place mode (and leaves the others); disarming
      // (null) clears the plant and exits ONLY place mode — same own-mode
      // exit rule as SET_INFRA_TYPE's null branch (it can fire while another
      // mode is active).
      return action.plantId === null
        ? { ...state, ...disarmedPainting, placePlantId: null, placeMode: false }
        : {
            ...state,
            ...enterSelectionMode,
            placePlantId: action.plantId,
            placeMode: true,
          };

    case 'SET_PLACE_MODE':
      // Lot 3 R2 (product ruling 2026-07-22): entering NO LONGER requires an
      // armed plant — a DELIBERATE divergence from the infra mirror. Place
      // has TWO functions: placing (needs an armed plant) and moving
      // existing placements (needs none — move-drags check only placeMode
      // since lot 2). An unarmed entry is the move-only mode. Leaving keeps
      // the plant armed for a later re-entry.
      if (action.enabled) {
        return { ...state, ...enterSelectionMode, placeMode: true };
      }
      return { ...state, ...enterSelectionMode };

    case 'ENTER_SELECTION_MODE':
      // R3 (both surfaces converging): the single visible return-to-selection
      // gate — every mode exits, painting disarms, and BOTH armed values
      // (infraType, placePlantId) stay remembered so their toolbar buttons
      // can re-enter. Escape-in-Place and the toolbar's Sélection button
      // route through here; explicit DISARMS stay on the SET_*(null) actions.
      return { ...state, ...enterSelectionMode };

    case 'ZOOM_IN':
      return { ...state, zoom: Math.min(ZOOM_MAX, state.zoom + 0.2) };

    case 'ZOOM_OUT':
      return { ...state, zoom: Math.max(ZOOM_MIN, state.zoom - 0.2) };

    case 'MARK_SAVED': {
      // The snapshot is built from the SUBMITTED revision — what the server
      // actually received — never from post-request state. Edits made while
      // saveLayout was in flight produced fresh grid/placements references
      // (immutable reducer): the referential check below is the fast path,
      // the submitted revision still current is clean.
      const { submitted } = action;
      const isCurrentRevision =
        state.grid === submitted.grid &&
        state.placements === submitted.placements;
      const lastSaved: LayoutSnapshot = {
        grid: copyGrid(submitted.grid),
        layoutWidth: submitted.layoutWidth,
        layoutHeight: submitted.layoutHeight,
        cellSize: submitted.cellSize,
        placements: copyPlacements(submitted.placements),
      };
      // Both stacks keep their entries. Each entry gets this saved plan as
      // its lastSaved, and its isDirty says whether it differs from it.
      const realigned = realignedOn(lastSaved);
      return {
        ...state,
        // Otherwise the draft is clean when it holds the saved plan by the
        // test the two stacks are judged by: UNDO and REDO write a plan back
        // as copies, under new references.
        isDirty: !(isCurrentRevision || holdsPlanOf(lastSaved)(state)),
        lastSaved,
        past: state.past.map(realigned),
        future: state.future.map(realigned),
      };
    }

    case 'RESTORE_LAST_SAVED': {
      if (!state.lastSaved) return state;
      const snap = state.lastSaved;
      return {
        ...state,
        // SMA-14 R3 (GitHub Major, PRE-EXISTING across all four modes): the
        // SMA-303 "always lands in SELECTION mode" contract that HYDRATE and
        // SETUP_CONFIRMED honour was never adopted by the two lifecycle
        // actions — spreading only disarmedPainting left shapeEdit/infra/
        // place (since their birth) and then soil in whatever mode was
        // active, so the pointer action after a Cancel could mutate the
        // freshly restored layout. Armed values stay remembered, as on
        // every mode exit.
        ...enterSelectionMode,
        // Draft-lifecycle reset (like HYDRATE): the abandoned draft's history
        // must not resurface through UNDO or REDO after a wholesale restore.
        ...noHistory(),
        grid: copyGrid(snap.grid),
        layoutWidth: snap.layoutWidth,
        layoutHeight: snap.layoutHeight,
        cellSize: snap.cellSize,
        placements: copyPlacements(snap.placements),
        isDirty: false,
      };
    }

    case 'DISCARD_DRAFT':
      return {
        ...state,
        ...enterSelectionMode, // same SMA-303 adoption as RESTORE_LAST_SAVED
        ...noHistory(), // draft-lifecycle reset, same rationale as RESTORE_LAST_SAVED
        grid: null,
        placements: [],
        layoutWidth: 0,
        layoutHeight: 0,
        isDirty: false,
      };

    // ── Exposure layer (SMA-17 5.3-D) ────────────────────────────────────────
    // The three view-state actions never touch the draft (no isDirty change);
    // only the per-cell override edits the layout itself.
    case 'TOGGLE_EXPOSURE':
      return { ...state, exposureVisible: !state.exposureVisible };

    case 'SET_EXPOSURE_MOMENT':
      return { ...state, exposureMoment: action.moment };

    case 'SET_EXPOSURE_SEASON':
      return { ...state, exposureSeason: action.season };

    case 'SET_CELL_EXPOSURE_OVERRIDE': {
      if (!state.grid) return state;
      if (!isInsideGrid(state.grid, action.row, action.col)) return state;
      // Idempotence (R5, CR accept): re-selecting the current category — or
      // Auto on an already-auto cell — must not dirty the draft or spend an
      // undo entry (nothing would change in the serialized layout).
      const target = state.grid[action.row][action.col];
      if ((target.exposureOverride ?? null) === action.value) return state;
      // Eligibility: a NON-NULL override only applies to an ACTIVE cell — an
      // inactive cell has no exposure to override. Clearing (null) always
      // works, including on an inactive cell carrying a stale persisted
      // override.
      //
      // SMA-309 lifts the "not under a placement" half of this guard (R5 had
      // it mirror the popover's cell-click opening rule). The detail panel now
      // offers the override for the SELECTED placement's anchor cell, which is
      // occupied BY DEFINITION — keeping the check would have made that
      // control a silent no-op. The cell-click path keeps its own opening rule
      // (it never fires on an occupied cell), so nothing regressed there.
      if (action.value !== null && !target.active) return state;
      const copy = copyGrid(state.grid)!;
      if (action.value === null) {
        // Sparse contract: clearing back to Auto REMOVES the key (an
        // `undefined`-valued property would still serialize the cell).
        delete copy[action.row][action.col].exposureOverride;
      } else {
        copy[action.row][action.col].exposureOverride = action.value;
      }
      // Same dirty mechanics as painting: a fresh grid reference, so
      // MARK_SAVED's referential revision check keeps working unchanged.
      return { ...state, ...pushHistory(state), grid: copy, isDirty: true };
    }

    case 'UNDO': {
      if (state.past.length === 0) return state;
      return {
        ...state,
        ...disarmedPainting,
        // The newest entry of `past` is written back; the draft it replaces
        // becomes the last entry of `future`.
        past: state.past.slice(0, -1),
        future: [...state.future, snapshotOf(state)],
        ...restoredFrom(state.past[state.past.length - 1]),
      };
    }

    case 'REDO': {
      if (state.future.length === 0) return state;
      return {
        ...state,
        ...disarmedPainting,
        // UNDO mirrored: the last entry of `future` is written back; the
        // draft it replaces becomes the newest entry of `past`.
        past: [...state.past, snapshotOf(state)],
        future: state.future.slice(0, -1),
        ...restoredFrom(state.future[state.future.length - 1]),
      };
    }

    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}
