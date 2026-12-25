import {
  isDashboardBlockKey,
  isDashboardLevel,
  isDashboardSize,
  type DashboardBlock,
  type DashboardBlockKey,
  type DashboardLevel,
  type DashboardPreferences,
  type DashboardSize,
  type DashboardSizeList,
  type FormulaCapabilities,
  type FormulaRefusal,
  type SaveDashboardPreferences,
} from '../types/Dashboard';
import type {
  DashboardData,
  DashboardGardenData,
  DashboardTotals,
  DashboardVarietyData,
} from '../types/DashboardData';
import type { GardenConfig, LightSlot } from '../types/Garden';
import type { PlacementData } from './gardenLayoutApi';
import { permitsBlock, presetOf, sizesFor } from '../constants/dashboardCapabilities';
import { isRefusalReason, normalizeCapabilities } from './formulaWire';
import { fetchJson } from './fetchJson';
import { HttpStatusError } from './httpStatusError';
import { requestFailureKind } from './requestFailure';
import {
  arrayOf,
  isBoolean,
  isFiniteNumber,
  isNullableString,
  isString,
  isWholeNumber,
  matches,
  nullable,
} from './wireChecks';

const API_BASE = '/api';

// DashboardController sits behind [Authorize] — `credentials: 'include'` so the
// HttpOnly auth cookie flows (SMA-280 policy: every call site states it).

/**
 * The size a block takes in its formula's preset — what a size the formula
 * does not permit comes back to. The served preset lists every widget the
 * formula has (`normalizeCapabilities` refuses capabilities where it does
 * not), and `normalizeBlock` drops any other block before asking.
 */
function presetSize(key: DashboardBlockKey, capabilities: FormulaCapabilities): DashboardSize {
  return (
    capabilities.preset.find((block) => block.key === key)?.size ??
    (sizesFor(key, capabilities) as DashboardSizeList)[0]
  );
}

/**
 * SMA-336 — the service boundary is where an untrusted body becomes the typed
 * layout the rest of the app relies on.
 *
 * `fetchJson` parses the body and hands it back as `T` WITHOUT any runtime
 * check, so a block key this build does not know reaches `BLOCK_ICONS`, yields
 * `undefined`, and rendering `<Icon />` throws in the Customize gallery or in a
 * widget. The server is careful, but it is not the only thing that can be on
 * the other end of this call: an older client meeting a newer server, a proxy,
 * a replayed cache. Normalizing here costs one pass and removes the crash.
 *
 * Unknown block keys are DROPPED, an unknown level falls back to the default,
 * and a document from which nothing survives falls back to that level's preset
 * — the same principle the server applies on read: a stored layout must never
 * be able to keep someone out of their own dashboard.
 *
 * A size the level does not permit — unknown, or known but not offered to that
 * block at that level (`sizesFor`) — is brought back to the preset's, IN PLACE
 * (SMA-437, pre-flight D4), exactly as the server's `Merge` does. It used to
 * drop the block whole: the widget vanished from the page, Gardens included,
 * which can never be hidden.
 *
 * A block the level does not have at all — the Key figures band in a
 * Gardener's layout — is DROPPED, and before any size is read (SMA-437 lot 1,
 * PR B, step B1 — pre-flight D4): the blocks of a formula are those of its
 * preset, which holds no size for it to come back to. No write path of this
 * client produces one; the server refuses it on write and drops it on read
 * (`Merge`) — this is the same rule, in defence.
 *
 * SMA-448, lot F1, S5 — « permitted » is what the SERVED capabilities say,
 * never a table of this client's: the server sends the formula's widgets and
 * their sizes with the layout, and they are what a block is read through.
 */
function normalizeBlock(value: unknown, capabilities: FormulaCapabilities): DashboardBlock | null {
  if (typeof value !== 'object' || value === null) return null;

  const block = value as { key?: unknown; size?: unknown; hidden?: unknown; options?: unknown };
  if (typeof block.key !== 'string' || !isDashboardBlockKey(block.key)) return null;
  if (!permitsBlock(capabilities, block.key)) return null;

  const permitted: readonly DashboardSize[] = sizesFor(block.key, capabilities) ?? [];
  const normalized: DashboardBlock = {
    key: block.key,
    size:
      typeof block.size === 'string' && isDashboardSize(block.size) && permitted.includes(block.size)
        ? block.size
        : presetSize(block.key, capabilities),
    hidden: block.hidden === true,
  };

  // `options` is carried only when there is something to carry: an invented
  // `options: null` would make every normalized block differ structurally from
  // the presets the client compares against and re-sends.
  //
  // An array passes `typeof === 'object'`, and one assigned to
  // `Record<string, unknown>` comes straight back out on the next debounced
  // write, where `SaveDashboardBlockRequest.Options` binds a
  // `Dictionary<string, JsonElement>` and the PUT fails validation — an error
  // state the user has no gesture to clear.
  if (
    typeof block.options === 'object' &&
    block.options !== null &&
    !Array.isArray(block.options)
  ) {
    normalized.options = block.options as Record<string, unknown>;
  }

  return normalized;
}

function normalize(raw: unknown): DashboardPreferences {
  const source = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;

  // What the formula permits comes from the server, or the layout is not read
  // at all (SMA-448, S5): no table of this client's stands in for it.
  const capabilities = normalizeCapabilities(source.capabilities);

  // The account's formula: the level the server read the layout at, which is
  // the formula its capabilities are the account's.
  const level =
    typeof source.level === 'string' && isDashboardLevel(source.level)
      ? source.level
      : capabilities.key;

  // `key` is the identity the grid sorts by: React keys, `SortableContext`
  // items, the `indexOf` of `handleDragEnd`, and the match `patchBlock`
  // updates. The controller rejects duplicates on write and drops them on read,
  // but `normalize` exists precisely for the response THIS server did not write
  // — so the first occurrence wins here too.
  const seen = new Set<DashboardBlockKey>();
  const blocks = (Array.isArray(source.blocks) ? source.blocks : [])
    .map((block) => normalizeBlock(block, capabilities))
    .filter((block): block is DashboardBlock => block !== null)
    .filter((block) => {
      if (seen.has(block.key)) return false;
      seen.add(block.key);
      return true;
    });

  return {
    schemaVersion: typeof source.schemaVersion === 'number' ? source.schemaVersion : 0,
    level,
    isPreset: source.isPreset === true,
    // Nothing usable came back: show the formula's preset rather than an empty
    // grid, which would read as "you have no widgets" instead of "we could not
    // read your layout".
    blocks: blocks.length > 0 ? blocks : presetOf(capabilities),
    updatedAt: typeof source.updatedAt === 'string' ? source.updatedAt : null,
    capabilities,
    // Chosen unless the server says it is not: a body that does not say —
    // an older server — asks nothing of the user (SMA-448, lot F3).
    formulaChosen: source.formulaChosen !== false,
  };
}

/**
 * The caller's layout, normalized. Never 404s: a user who has never saved one
 * receives their level preset with `isPreset: true`.
 */
export async function fetchDashboardPreferences(
  signal?: AbortSignal
): Promise<DashboardPreferences> {
  const raw = await fetchJson<unknown>(`${API_BASE}/dashboard/preferences`, {
    credentials: 'include',
    signal,
  });

  return normalize(raw);
}

/**
 * Replaces the layout wholesale; 204 on success (fetchJson resolves void).
 *
 * `keepalive` is for the page-teardown write only (SMA-336): a plain fetch
 * started from an unload path may be cancelled with the document, while a
 * keepalive request outlives it. Best-effort delivery, not an acknowledgement —
 * and browsers cap the aggregate keepalive body at roughly 64 KiB, which the
 * bounded options of `DashboardController` keep this payload well under.
 *
 * `signal` cancels an ordinary write that a teardown write has superseded: the
 * endpoint replaces the layout wholesale, so an older PUT still on the wire
 * would restore the arrangement the user has just moved past. The teardown
 * write itself is never given one.
 */
export async function saveDashboardPreferences(
  preferences: SaveDashboardPreferences,
  keepalive = false,
  signal?: AbortSignal
): Promise<void> {
  return fetchJson<void>(`${API_BASE}/dashboard/preferences`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    keepalive,
    signal,
    body: JSON.stringify(preferences),
  });
}

/**
 * SMA-448, lot F1 — changes the caller's formula (`PUT /api/formulas/current`).
 * The server archives the layout of the formula left and restores the layout
 * of the formula entered — nothing is lost, in either direction (V4) — so the
 * caller reads the layout back afterwards rather than writing one. A formula
 * too small for the account's gardens is refused in 409 with a
 * `formula.tooSmall` problem, which reaches the caller on the
 * {@link HttpStatusError}'s `problem`.
 */
export async function changeFormula(formula: DashboardLevel): Promise<void> {
  return fetchJson<void>(`${API_BASE}/formulas/current`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ formula }),
  });
}

/**
 * SMA-448 — what a `changeFormula` that failed means for the page: the formula
 * it asked for, refused, and the reasons the server served — those of a 409
 * `formula.tooSmall` problem (RFC 9457), each checked at this boundary as every
 * record is, the ones that do not hold dropped. Lot F3, L4: any other failure
 * is NOT a refusal — it is named for what it is (`requestFailureKind`): a
 * session that expired, a right the account lacks, or a failure a retry may
 * cure — with no reason to say. The account and its layout are as they were
 * either way: nothing is unsaved.
 */
export function refusalOf(error: unknown, formula: DashboardLevel): FormulaRefusal {
  const problem = error instanceof HttpStatusError ? error.problem : undefined;
  if (problem?.code !== 'formula.tooSmall' || !Array.isArray(problem.reasons)) {
    return { kind: requestFailureKind(error), formula, reasons: [] };
  }
  return { kind: 'refused', formula, reasons: (problem.reasons as unknown[]).filter(isRefusalReason) };
}

// The primitives — `matches`, `isString`, `isBoolean`, `nullable`, `arrayOf`,
// `isWholeNumber`, `isNullableString` — MOVED to `wireChecks.ts` (SMA-336 PR
// 3b/5): the weather aggregate reads its body through the same bricks, and one
// owner beats two copies. The record validators below are unchanged; `matches`
// is re-exported so the callers of this module keep their import site.
export { matches };

/**
 * One indoor light slot: two `HH:mm` strings, and nothing weaker.
 *
 * The FORM only, not the clock. `LightScheduleDocument.ValidateSlots` holds the
 * document to a 24 h pattern, an ordering and a ceiling, and a schedule that
 * fails any of them reads as no schedule at all before it reaches the wire — so
 * repeating those rules here would be a second copy of a contract the server
 * already enforces. What this boundary answers for is that `start` and `end`
 * are strings at all, which is what `computeExposureGrid` reads.
 */
const isLightSlot = matches<LightSlot>({
  start: isString,
  end: isString,
});

/**
 * The five exposure inputs, each on its own.
 *
 * Checking that `config` is an OBJECT and stopping there would let `{}` narrow
 * to `GardenConfig`, and two things would then read fields nobody checked:
 * `computeExposureGrid` calls `.filter` on `lightSchedule` in its indoor
 * branch, so a non-array value throws; and the four string fields reach the
 * engine as whatever arrived.
 *
 * `lightSchedule` is `null` or an array of slots — the third state the type
 * allows.
 */
const isGardenConfig = matches<GardenConfig>({
  orientation: isNullableString,
  gardenType: isNullableString,
  lightSchedule: nullable(arrayOf(isLightSlot)),
  hemisphere: isNullableString,
  latitudeBand: isNullableString,
});

/**
 * One placed plant, complete.
 *
 * For a garden with a plan, `[null]` would reach `placementCoverage`, and the
 * clip it calls throws on reading `placement.startRow`. It runs inside
 * `deriveGardenView`, on the page's critical path, and four numbers are
 * dereferenced per element with no guard — so one null in the array takes down
 * the whole dashboard, not one thumbnail.
 *
 * The walk this adds is one pass of eight checks over a few hundred elements,
 * next to an exposure engine that already walks width × height several times
 * per garden.
 */
const isPlacementRecord = matches<PlacementData>({
  id: isString,
  plantId: isString,
  plantScientificName: isNullableString,
  startRow: isWholeNumber,
  startCol: isWholeNumber,
  spanRows: isWholeNumber,
  spanCols: isWholeNumber,
  notes: isNullableString,
});

/**
 * One garden of the aggregate, checked on EVERY field of the type — the map is
 * exhaustive by construction (see {@link matches}).
 *
 * `config` is the reason the whole check exists: `deriveGardenView` enters its
 * planned branch on positive `width`/`height` and reads
 * `garden.config.orientation` in it, so a garden that arrives without a config
 * takes the page down at render — after the load succeeded, where no error
 * state is left to draw it. The same argument holds one level down: a config
 * that is only an object and a placements array that is only an array would
 * narrow values nobody has looked inside.
 */
const isGardenRecord = matches<DashboardGardenData>({
  id: isString,
  name: isString,
  description: isNullableString,
  width: nullable(isWholeNumber),
  height: nullable(isWholeNumber),
  cellSize: isNullableString,
  cellsJson: isNullableString,
  config: isGardenConfig,
  updatedAt: isString,
  // SMA-448, lot F5-a — the three data the widget sorts by, two of them
  // null until the first opening and the first ranking. A server before this
  // lot does not send them, and this guard refuses its records — so the
  // server of this lot must be up before this client is served. `cd.yml`
  // holds that order since SMA-447 § 7 — the api alone, health-gated, then
  // the web — and `rollback.yml` reverses it; no order closes a tab opened
  // before a rollback, which keeps this client until it reloads.
  createdAt: isString,
  lastOpenedAt: isNullableString,
  sortOrder: nullable(isWholeNumber),
  placements: arrayOf(isPlacementRecord),
  placementCount: isWholeNumber,
  varietyCount: isWholeNumber,
  occupiedCells: isWholeNumber,
  isEdible: nullable(isBoolean),
});

/**
 * One Counters row, COMPLETE — every field the narrowing promises.
 *
 * Same argument as `isGardenRecord`: this predicate narrows to
 * `DashboardVarietyData`, so a field it did not check would be a field the
 * compiler was told about on this function's word alone. `commonName` is the
 * one with teeth — an object-valued name reaching a React child throws AFTER
 * the load succeeded, where no error state is left to draw; a non-string
 * `gardenIds` element silently drops a variety from the per-garden filter; a
 * non-string `imageUrl` degrades an avatar. The boundary is the one place where
 * « verified » and « narrowed » have to mean the same thing, or none of the
 * predicates in this file can be trusted — which is what `matches` makes the
 * compiler's job.
 */
const isVarietyRecord = matches<DashboardVarietyData>({
  plantId: isString,
  scientificName: isString,
  commonName: isNullableString,
  plantType: isNullableString,
  isEdible: nullable(isBoolean),
  imageUrl: isNullableString,
  imageAttribution: isNullableString,
  count: isWholeNumber,
  cells: isWholeNumber,
  gardenIds: arrayOf(isString),
  // SMA-336 PR 3b/5 — the two facts of the « À faire » block. A tolerance is
  // a temperature: negative, possibly decimal on another provider, hence
  // `isFiniteNumber` and not the count check.
  wateringNeedLevel: isNullableString,
  minToleratedTempC: nullable(isFiniteNumber),
  // SMA-336 PR 4a/5 — the calendar and sunlight facts, every one nullable:
  // the catalog knows none of them for part of its rows, and a null is what
  // the « Pas de calendrier connu pour N variétés » foot counts. The strings
  // travel verbatim (T1); the hours are whole and non-negative (0–24 by the
  // database's own CHECK), hence the count check and not `isFiniteNumber`.
  pruningMonths: isNullableString,
  sowingPeriod: isNullableString,
  harvestPeriod: isNullableString,
  sunlightHoursMin: nullable(isWholeNumber),
  sunlightHoursMax: nullable(isWholeNumber),
  floweringSeason: isNullableString,
  harvestSeason: isNullableString,
});

/** The four page totals. */
const isTotalsRecord = matches<DashboardTotals>({
  gardenCount: isWholeNumber,
  placementCount: isWholeNumber,
  varietyCount: isWholeNumber,
  catalogPlantCount: isWholeNumber,
});

const isAggregate = matches<DashboardData>({
  gardens: arrayOf(isGardenRecord),
  varieties: arrayOf(isVarietyRecord),
  totals: isTotalsRecord,
});

/**
 * Is this body the aggregate?
 *
 * An empty body is not: `fetchJson` resolves `undefined` on a 204, and
 * `Promise<DashboardData>` says nothing about it, so `dashboardData.gardens`
 * would throw during render instead of showing the load-error state the page
 * already draws.
 *
 * The three top-level CONTAINERS are not enough either, and the reason is the
 * signature: `value is DashboardData` narrows to a type that promises every
 * RECORD's fields too. A check that only looked at the containers holding them
 * would tell the compiler more than it had established, and a garden with a
 * width but no `config` would walk through a predicate that had declared it
 * well-formed.
 *
 * The compiler holds that argument: every record predicate is a `keyof`-keyed
 * map, so the narrowing this signature claims is exactly what the checks
 * establish, at every depth, and a field added to a wire type without its check
 * is a build error rather than a runtime surprise. Each entry is a
 * `Check<T[K]>`, so a check that narrows to the wrong type for its field is a
 * build error too, and `isAggregate` IS a `Check<DashboardData>` — this
 * function only names it.
 *
 * Unknown properties are PRESERVED: this reads fields, it never rebuilds the
 * object, so a field a newer server adds travels through untouched.
 */
function isDashboardData(value: unknown): value is DashboardData {
  return isAggregate(value);
}

/**
 * SMA-336 PR 2/5 — the transport aggregate: every garden with its plan, the
 * counts by variety, and the page totals, in one call.
 *
 * Rejects a body that is not the aggregate rather than returning it — see
 * {@link isDashboardData} for where the line is drawn. Throwing puts the
 * failure on the path the page already handles: `useDashboardData` catches it,
 * keeps `EMPTY_DASHBOARD_DATA` and raises `loadError`, which its widgets draw
 * with a Retry button.
 */
export async function fetchDashboardData(
  language: string,
  signal?: AbortSignal
): Promise<DashboardData> {
  const body = await fetchJson<unknown>(
    `${API_BASE}/dashboard?lang=${encodeURIComponent(language)}`,
    { credentials: 'include', signal }
  );

  if (!isDashboardData(body)) {
    // Names every level the predicate can reject at: it used to say the three
    // containers were missing, so a rejection caused by a malformed placement
    // or variety row sent the next debugger to the wrong level.
    throw new Error(
      'Malformed dashboard aggregate: gardens, varieties or totals is missing, ' +
        'or a garden, a placement, a variety row or the totals block does not ' +
        'match the expected shape.'
    );
  }

  return body;
}
