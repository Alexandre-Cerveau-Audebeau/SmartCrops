/**
 * SMA-336 mobile lot, step 7 (pre-flight D7) — the in-page measurement of ONE
 * dashboard card, run inside a real layout engine (Chrome headless, see
 * `dashboardLayout.test.tsx`). jsdom lays nothing out — every rect is zero
 * there — so a chevauchement or a clipped line can only be PROVEN absent by a
 * browser. This module is what the pre-flight measured `5282852` with, typed
 * and kept.
 *
 * What it reads, with `getBoundingClientRect`, `Range` rects and
 * `getComputedStyle` only:
 *
 * - the ATOMS of the card: every text node (its own Range rect), every `svg`,
 *   and every painted box (a background or a border) — a chevauchement is a
 *   pair of atoms whose VISIBLE boxes intersect, visible meaning clipped by
 *   every `overflow` ancestor up to the card and by the card's own padding
 *   box, and cut by the sticky occluders that legitimately paint over the
 *   flow (the frozen actions column of the Gardens table, the calendar's
 *   month axis, the invitations' foot stuck at the bottom of a zone);
 * - what the card or an `overflow: hidden` ancestor CLIPS — the « rogné » of
 *   the visual pass — apart from what a scrolling zone merely keeps below its
 *   fold, which rule 5 of the design contract allows. Measured against EVERY
 *   clipping ancestor at once, each edge of the cut owned by the ancestor
 *   whose box is tightest there (fix round 2, #11 — GitHub `5263906213`): a
 *   line a zone holds but the card cuts — a zone running past the card — is
 *   the card's clip, not a fold, whatever the nearest ancestor scrolls. Each
 *   edge is then read on ITS OWN axis (fix round 3, #12 — ledger `ac9da25d`):
 *   an ancestor that hides its horizontal overflow beside a scrolling
 *   vertical one cuts its left and right edges for good, and a single flag
 *   for both axes made that cut pass for a fold. What falls BELOW the card
 *   (`beyondCard`) is read outside every scrolling zone up to the card (fix
 *   round 4, #14 — SMA-448 lot F5-a): an `overflow: hidden` box INSIDE a
 *   scrolling zone is reached by the zone's scroll like the row around it;
 * - the text wider than its own block (a spill), the ellipsized lines, the
 *   scrolling zones and their excess, the smallest font drawn;
 * - a CROP BY DESIGN (`data-crop` — SMA-448, PR #296, fix round 1, V1): a
 *   picture that covers its frame and is cut by it, the Novice card's plan
 *   band, is read as the frame shows it, never as a clip; a text the frame
 *   cuts is a clip still.
 *
 * A chevauchement is VISIBLE from {@link VISIBLE_OVERLAP_PX} in both
 * dimensions; below that, two line boxes touch without their glyphs meeting
 * (the 56 px temperature at `line-height: 1` against the place line above it,
 * measured at 3-4 px on `5282852`) — counted apart, as contacts.
 */

import { emptyCells, type GridCell, type GridPlacement } from '../../utils/dashboardLayoutGrid';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface OverlapMeasure {
  a: string;
  b: string;
  kinds: string;
  w: number;
  h: number;
  x: number;
  y: number;
}

export interface ClipMeasure {
  label: string;
  kind: string;
  /**
   * `card`, or the tag and data attribute of the ancestor whose edge cuts the
   * most — of the ones that cut for good, when a scroller's fold and an outer
   * edge both do (#11).
   */
  by: string;
  /**
   * Every cut edge is reachable by scrolling ITS OWN axis — left and right
   * horizontally, top and bottom vertically (#12): what is hidden is
   * reachable, not lost. False as soon as one edge is not.
   */
  scroller: boolean;
  top: number;
  right: number;
  bottom: number;
  left: number;
  h: number;
}

export interface SpillMeasure {
  label: string;
  container: string;
  containerW: number;
  textW: number;
  spill: number;
}

export interface EllipsisMeasure {
  text: string;
  lost: number;
  where: string;
}

export interface ScrollerMeasure {
  where: string;
  axis: string;
  overflowX: number;
  overflowY: number;
  scrollbar: number;
}

export interface CardMeasure {
  card: { w: number; h: number; padding: string };
  body: {
    h: number;
    scrollH: number;
    overflow: number;
    beyondCard: number;
    /** The atom whose bottom set `beyondCard` — the lowest one outside every scrolling zone —, or null when nothing is below the card. */
    lowest: string | null;
  };
  gridAutoRows: string;
  gridColumns: string;
  atoms: number;
  overlaps: OverlapMeasure[];
  /** Pairs overlapping by at least {@link VISIBLE_OVERLAP_PX} in both dimensions. */
  visibleOverlaps: number;
  /** Pairs overlapping by less: line boxes touching, no glyph under another. */
  contacts: number;
  clipped: ClipMeasure[];
  /** Atoms cut by the card or by an `overflow: hidden` ancestor — never by a scroller. */
  hardClipped: number;
  spills: SpillMeasure[];
  ellipsized: EllipsisMeasure[];
  scrollers: ScrollerMeasure[];
  minFont: number;
  /**
   * Every text or glyph under 14 px, with whether it belongs to a chip, a
   * pill or a missing-data mark of the design — the one exception V11
   * grants to 13 px (PR #296, fix round 1, S2: the exception is theirs, not
   * every 13 px text's).
   */
  smallFonts: { label: string; px: number; chip: boolean }[];
  fontLoaded: boolean;
}

export const VISIBLE_OVERLAP_PX = 5;

/** The id of the `<pre>` the harness page ends on — its results, base64 — and the prefix of its error and progress lines. */
export const RESULTS_ID = 'layout-results';

/** To a tenth of a pixel — what the report prints. */
const round = (v: number) => Math.round(v * 10) / 10;

/** A box with its width and height, from any rect-like. */
const boxOf = (r: { left: number; top: number; right: number; bottom: number }): Box => ({
  left: r.left,
  top: r.top,
  right: r.right,
  bottom: r.bottom,
  width: r.right - r.left,
  height: r.bottom - r.top,
});

/** The element's border box. */
const rectOf = (el: Element): Box => boxOf(el.getBoundingClientRect());

/** The intersection of two boxes — its width or height is ≤ 0 when they do not meet. */
const intersect = (a: Box, b: Box): Box =>
  boxOf({
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  });

/** The element's padding box — its border box less its borders — which is what its own `overflow` clips to. */
const paddingBox = (el: Element): Box => {
  const b = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  return boxOf({
    left: b.left + (parseFloat(cs.borderLeftWidth) || 0),
    top: b.top + (parseFloat(cs.borderTopWidth) || 0),
    right: b.right - (parseFloat(cs.borderRightWidth) || 0),
    bottom: b.bottom - (parseFloat(cs.borderBottomWidth) || 0),
  });
};

/** The union of the Range rects of the element's OWN text nodes, or null when it has none drawn. */
function textRect(el: Element): Box | null {
  let r: Box | null = null;
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType !== Node.TEXT_NODE || !(node.textContent ?? '').trim()) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const b = range.getBoundingClientRect();
    if (b.width === 0 && b.height === 0) continue;
    r = r
      ? boxOf({
          left: Math.min(r.left, b.left),
          top: Math.min(r.top, b.top),
          right: Math.max(r.right, b.right),
          bottom: Math.max(r.bottom, b.bottom),
        })
      : boxOf(b);
  }
  return r;
}

/** The element's OWN text — its direct text nodes, whitespace collapsed. */
export const ownText = (el: Element): string =>
  Array.from(el.childNodes)
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join('')
    .replace(/\s+/g, ' ')
    .trim();

/** The alpha of a CSS colour: 0 for `transparent`, the fourth channel of an `rgba()`, 1 otherwise. */
const alpha = (color: string): number => {
  const m = /rgba?\(([^)]+)\)/.exec(color || '');
  if (!m) return color && color !== 'transparent' ? 1 : 0;
  const parts = m[1]!.split(',').map((s) => parseFloat(s));
  return parts.length === 4 ? parts[3]! : 1;
};

/** The nearest `data-*` attribute (or MUI chip / button class) that names where an element sits. */
function dataTag(el: Element, stop: Element): string {
  let e: Element | null = el;
  while (e && e !== stop.parentElement) {
    for (const attr of Array.from(e.attributes)) {
      if (attr.name.startsWith('data-') && attr.name !== 'data-widget' && attr.name !== 'data-emotion') {
        return attr.name.replace('data-', '') + (attr.value ? `=${attr.value}` : '');
      }
    }
    if (e.classList.contains('MuiChip-root')) return 'chip';
    if (e.classList.contains('MuiButton-root')) return 'button';
    e = e.parentElement;
  }
  return '';
}

/** Drawn at all: not `display: none`, not `visibility: hidden`, not transparent, and wider and taller than a pixel. */
export function visible(el: Element): boolean {
  const cs = getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
  const b = el.getBoundingClientRect();
  return b.width > 1 && b.height > 1;
}

/** The style clips its overflow on at least one axis. */
const clips = (cs: CSSStyleDeclaration) => cs.overflowX !== 'visible' || cs.overflowY !== 'visible';
/**
 * ONE axis of an `overflow` lets its excess scroll (`auto` or `scroll`)
 * rather than hiding it. Read per axis (fix round 3, #12): the two values
 * added together answered « scrolls » for a style that scrolls one axis and
 * hides the other, and every cut of such an ancestor then passed for a fold.
 */
const scrollsAxis = (overflow: string) => /auto|scroll/.test(overflow);

/**
 * One ancestor that bounds what an element can show: its padding box, and
 * whether it scrolls ON EACH AXIS — what it cuts on a scrolling axis is
 * reachable, what it cuts on a hidden one is lost. The axes are kept apart
 * (#12): `overflow-x: hidden; overflow-y: auto` is a scroller downwards and a
 * wall sideways, and the cut says which.
 */
interface Clipper {
  el: Element;
  box: Box;
  scrollX: boolean;
  scrollY: boolean;
}

/**
 * The ancestors that clip, nearest first, the card last: the card bounds every
 * atom — its own `overflow: hidden` — and is listed whatever its style says,
 * as a HARD boundary on both axes (SMA-446, #13): what the card cuts is lost.
 * A card never scrolls whole — a zone scrolls inside it (rule 5) — so its
 * axes are not read from its computed style, which the fallback below never
 * did either: read from the style, a card declaring `overflow: auto` would
 * have passed its own cuts for a fold and `hardClipped` would have
 * under-counted in silence — the invariant the header states (« what the card
 * or an `overflow: hidden` ancestor CLIPS ») held by the code, not by the
 * widgets' habit of declaring `hidden`. The `card-scrolls` probe proves it.
 */
function clippers(el: Element, card: Element): Clipper[] {
  const found: Clipper[] = [];
  let e = el.parentElement;
  while (e) {
    if (e === card) {
      found.push({ el: e, box: paddingBox(e), scrollX: false, scrollY: false });
      break;
    }
    const cs = getComputedStyle(e);
    if (clips(cs)) found.push({ el: e, box: paddingBox(e), scrollX: scrollsAxis(cs.overflowX), scrollY: scrollsAxis(cs.overflowY) });
    e = e.parentElement;
  }
  if (found[found.length - 1]?.el !== card) {
    found.push({ el: card, box: paddingBox(card), scrollX: false, scrollY: false });
  }
  return found;
}

type Edge = 'top' | 'right' | 'bottom' | 'left';
const EDGES: Edge[] = ['top', 'right', 'bottom', 'left'];

/** The cut on this edge is reachable only if its OWN axis scrolls: left and right are horizontal, top and bottom vertical (#12). */
const edgeScrolls = (clipper: Clipper, edge: Edge): boolean =>
  edge === 'left' || edge === 'right' ? clipper.scrollX : clipper.scrollY;

/**
 * Where an element can be seen, and WHO bounds each side of it (#11): the
 * card's padding box cut by every clipping ancestor — one intersection — with
 * each edge owned by the ancestor whose box is tightest there, the nearest one
 * when two coincide. `nearest` is the innermost clipping ancestor. `inScrollY`
 * says whether ANY clipping ancestor up to the card scrolls vertically (#14,
 * SMA-448 lot F5-a): an `overflow: hidden` box INSIDE a scrolling zone — the
 * occupancy bar's track in a row of the Gardens table — is reached by the
 * zone's scroll like the row around it; read on the nearest ancestor alone,
 * it counted its content as lost below the card, and twelve rows found it.
 */
function clipFrame(el: Element, card: Element): { box: Box; owner: Record<Edge, Clipper>; nearest: Clipper; inScrollY: boolean } {
  const all = clippers(el, card);
  const outer = all[all.length - 1]!;
  const owner: Record<Edge, Clipper> = { top: outer, right: outer, bottom: outer, left: outer };
  // From the card inwards, so the nearest ancestor keeps an edge two share.
  for (let i = all.length - 1; i >= 0; i -= 1) {
    const c = all[i]!;
    if (c.box.top >= owner.top.box.top) owner.top = c;
    if (c.box.left >= owner.left.box.left) owner.left = c;
    if (c.box.bottom <= owner.bottom.box.bottom) owner.bottom = c;
    if (c.box.right <= owner.right.box.right) owner.right = c;
  }
  const box = boxOf({ top: owner.top.box.top, left: owner.left.box.left, bottom: owner.bottom.box.bottom, right: owner.right.box.right });
  return { box, owner, nearest: all[0]!, inScrollY: all.some((c) => c.scrollY) };
}

/** The region an element can be seen in: the card's padding box, cut by EVERY clipping ancestor — and, with `includeSelf`, by its own `overflow`. */
function clipBoxFor(el: Element, card: Element, includeSelf: boolean): Box {
  const box = clipFrame(el, card).box;
  return includeSelf && clips(getComputedStyle(el)) ? intersect(box, paddingBox(el)) : box;
}

interface Occluder {
  el: Element;
  box: Box;
  /**
   * A `top`- or `bottom`-stuck element hides what scrolls under it; a
   * `right`-stuck column what scrolls beside it.
   */
  axis: 'vertical' | 'horizontal';
}

/**
 * The sticky elements of the card — the frozen actions column of the Gardens
 * table (`position: sticky; right: 0`, amendment A4), the month axis of the
 * calendar (`position: sticky; top: 0`, V27) and, since SMA-437's lot V3-06,
 * the invitations' foot of the Tips and To-do zones in Large (`position:
 * sticky; bottom: 0`, A-21, A-22). They are opaque — the foot all but: its
 * 92 % ground and its blur leave nothing legible under it — and paint OVER
 * the flow by design: a cell that has scrolled under the column, a tip under
 * the foot, is hidden, not overlapped. What they cover is removed from the
 * visible box of every atom they do not contain. A foot stuck at the BOTTOM
 * lies on the VERTICAL axis as the axis stuck at the top does (A-25): read
 * from `top` alone, it passed for a column stuck to the right, and a line
 * half under it was hidden whole — its seen half and whatever overlapped it
 * with it (the `sticky-foot` probe).
 */
function occluders(card: Element): Occluder[] {
  const found: Occluder[] = [];
  for (const el of Array.from(card.querySelectorAll('*'))) {
    const cs = getComputedStyle(el);
    if (cs.position !== 'sticky' || !visible(el)) continue;
    found.push({ el, box: rectOf(el), axis: cs.top !== 'auto' || cs.bottom !== 'auto' ? 'vertical' : 'horizontal' });
  }
  return found;
}

/** The box less what the sticky occluders paint over it — an occluder hides neither its own subtree nor an ancestor. */
function occlude(box: Box, el: Element, list: Occluder[]): Box {
  let out = box;
  for (const occ of list) {
    if (occ.el === el || occ.el.contains(el) || el.contains(occ.el)) continue;
    const meets = intersect(out, occ.box);
    if (meets.width <= 0 || meets.height <= 0) continue;
    if (occ.axis === 'vertical') {
      out = out.top >= occ.box.top ? boxOf({ ...out, top: Math.max(out.top, occ.box.bottom) }) : boxOf({ ...out, bottom: Math.min(out.bottom, occ.box.top) });
    } else {
      out = out.left < occ.box.left ? boxOf({ ...out, right: Math.min(out.right, occ.box.left) }) : boxOf({ ...out, left: Math.max(out.left, occ.box.right) });
    }
  }
  return out;
}

interface Atom {
  el: Element;
  kind: 'text' | 'svg' | 'box' | 'panel';
  rect: Box;
  vis: Box;
  label: string;
  fontSize: number;
  display: string;
}

/**
 * Measures ONE dashboard card — the `[data-widget]` element — in the engine it
 * is mounted in: its atoms, their visible overlaps, what the card or an
 * `overflow: hidden` ancestor clips, the text drawn past its block, the
 * ellipsized lines, the scrolling zones, the smallest font, and the grid's
 * row and column templates. Pure reading: nothing in the DOM is changed.
 */
export function measureCard(card: HTMLElement): CardMeasure {
  const slot = card.parentElement!.parentElement!;
  const grid = slot.parentElement!;
  const cardRect = rectOf(card);
  const clip = paddingBox(card);
  const body = card.lastElementChild as HTMLElement;
  const sticky = occluders(card);

  const atoms: Atom[] = [];
  for (const el of Array.from(card.querySelectorAll('*'))) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'style' || tag === 'script') continue;
    // MUI's outlined field draws its border on a `fieldset` whose `legend`
    // opens a notch UNDER the floating label, and its adornment icon sits
    // inside that border box: the label and the icon are on the frame by
    // design, not over it.
    if (el.classList.contains('MuiOutlinedInput-notchedOutline')) continue;
    if (!visible(el)) continue;
    // MUI's Radio draws its checked state as TWO SVGs stacked in one span —
    // the ring, and the dot scaled over it (SMA-448, lot F5-a: the first
    // radio group a scene measures, the Gardens gear's « Trier par »). One
    // glyph by design, not one over another: the dot is read as part of the
    // ring, and skipped.
    if (tag === 'svg' && el.closest('.MuiRadio-root') !== null && el.previousElementSibling?.tagName.toLowerCase() === 'svg') continue;
    const cs = getComputedStyle(el);
    const txt = ownText(el);
    let kind: Atom['kind'];
    let rect: Box | null;
    let label: string;
    if (tag === 'svg') {
      kind = 'svg';
      rect = rectOf(el);
      label = `svg[${dataTag(el, card)}]`;
    } else if (txt) {
      kind = 'text';
      rect = textRect(el);
      if (!rect) continue;
      label = `"${txt.slice(0, 44)}"`;
    } else {
      const painted =
        alpha(cs.backgroundColor) > 0 ||
        cs.backgroundImage !== 'none' ||
        (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none');
      if (!painted) continue;
      rect = rectOf(el);
      kind = el.children.length === 0 ? 'box' : 'panel';
      label = `${kind}:${tag}[${dataTag(el, card)}]`;
    }
    // A CROP BY DESIGN (`data-crop` — V1: the plan covering its frame,
    // `object-fit: cover`): what the frame cuts of a painted box or a glyph
    // is the design, asserted by the frame's own measure (the plan covers
    // it), so the atom is read as the frame shows it. A TEXT the frame cuts
    // stays a clip: a crop is for a picture, never for words.
    const crop = kind === 'text' ? null : el.parentElement?.closest('[data-crop]');
    if (crop && crop !== card && card.contains(crop)) rect = intersect(rect, paddingBox(crop));
    if (rect.width <= 0.5 || rect.height <= 0.5) continue;
    const vis = occlude(intersect(rect, clipBoxFor(el, card, kind === 'text')), el, sticky);
    atoms.push({ el, kind, rect, vis, label, fontSize: parseFloat(cs.fontSize), display: cs.display });
  }

  const overlaps: OverlapMeasure[] = [];
  for (let a = 0; a < atoms.length; a += 1) {
    for (let b = a + 1; b < atoms.length; b += 1) {
      const A = atoms[a]!;
      const B = atoms[b]!;
      if (A.el.contains(B.el) || B.el.contains(A.el)) continue;
      /** A painted box or panel: two of them may meet by design (a chip on its tinted row), so only text and glyphs count against them. */
      const boxes = (k: Atom['kind']) => k === 'box' || k === 'panel';
      if (boxes(A.kind) && boxes(B.kind)) continue;
      if (A.vis.width <= 0 || A.vis.height <= 0 || B.vis.width <= 0 || B.vis.height <= 0) continue;
      const l = Math.max(A.vis.left, B.vis.left, clip.left);
      const t = Math.max(A.vis.top, B.vis.top, clip.top);
      const r = Math.min(A.vis.right, B.vis.right, clip.right);
      const bo = Math.min(A.vis.bottom, B.vis.bottom, clip.bottom);
      const w = r - l;
      const h = bo - t;
      if (w <= 1 || h <= 1) continue;
      overlaps.push({
        a: A.label,
        b: B.label,
        kinds: `${A.kind}/${B.kind}`,
        w: round(w),
        h: round(h),
        x: round(l - cardRect.left),
        y: round(t - cardRect.top),
      });
    }
  }

  const clipped: ClipMeasure[] = [];
  const spills: SpillMeasure[] = [];
  const smallFonts: { label: string; px: number; chip: boolean }[] = [];
  let minFont = 999;
  let maxBottom = -Infinity;
  let lowest: string | null = null;
  for (const at of atoms) {
    // Against every clipping ancestor at once (#11): the tightest edge on
    // each side, whoever owns it — the card's bottom inside a zone that runs
    // past the card is the card's cut, not the zone's fold.
    const frame = clipFrame(at.el, card);
    const cut: Record<Edge, number> = {
      top: Math.max(0, frame.box.top - at.rect.top),
      right: Math.max(0, at.rect.right - frame.box.right),
      bottom: Math.max(0, at.rect.bottom - frame.box.bottom),
      left: Math.max(0, frame.box.left - at.rect.left),
    };
    const cutEdges = EDGES.filter((edge) => cut[edge] > 1);
    // A line the design ELLIPSIZES is cut on the right by design — « Thym,
    // Romarin, Courgette +7 », a title before its chip — and reported under
    // `ellipsized`, not as a clip. Every other cut is a clip: through the
    // bottom of a line, on the left, or by a container that draws no ellipsis.
    const ellipsis =
      cutEdges.length === 1 &&
      cutEdges[0] === 'right' &&
      (getComputedStyle(at.el).textOverflow === 'ellipsis' || getComputedStyle(frame.owner.right.el).textOverflow === 'ellipsis');
    if (!ellipsis && cutEdges.length > 0) {
      // Reachable only if EVERY cut edge is a scrolling ancestor's, ON THE
      // AXIS OF THAT EDGE (#12): a zone's fold gives back what a scroll asks
      // for; the card's edge, an `overflow: hidden` ancestor's, or the hidden
      // axis of a zone that scrolls the other one, gives nothing back.
      const hard = cutEdges.filter((edge) => !edgeScrolls(frame.owner[edge], edge));
      /** The edge that cuts the most, among the given ones. */
      const worst = (edges: Edge[]): Edge => edges.reduce((a, b) => (cut[b] > cut[a] ? b : a));
      const by = frame.owner[worst(hard.length > 0 ? hard : cutEdges)].el;
      clipped.push({
        label: at.label,
        kind: at.kind,
        by: by === card ? 'card' : `${by.tagName.toLowerCase()}[${dataTag(by, card)}]`,
        scroller: hard.length === 0,
        right: round(cut.right),
        left: round(cut.left),
        bottom: round(cut.bottom),
        top: round(cut.top),
        h: round(at.rect.height),
      });
    }
    if (at.kind === 'text') {
      let container: Element | null = /^inline/.test(at.display) ? at.el.parentElement : at.el;
      while (container && container !== card && /^inline/.test(getComputedStyle(container).display)) {
        container = container.parentElement;
      }
      // Seen past its block: a text its own block clips (an ellipsized title,
      // a name in a 69 px column) is reported by the clip and ellipsis passes.
      if (container && !clips(getComputedStyle(container))) {
        const cb = paddingBox(container);
        const spill = Math.max(0, at.rect.right - cb.right);
        const spillL = Math.max(0, cb.left - at.rect.left);
        if (spill > 1 || spillL > 1) {
          spills.push({
            label: at.label,
            container: `${container.tagName.toLowerCase()}[${dataTag(container, card)}]`,
            containerW: round(cb.width),
            textW: round(at.rect.width),
            spill: round(Math.max(spill, spillL)),
          });
        }
      }
      if (at.fontSize < minFont) minFont = at.fontSize;
      if (at.fontSize < 14) {
        smallFonts.push({
          label: at.label,
          px: at.fontSize,
          chip: at.el.closest('.MuiChip-root, [data-pill], [data-missing-mark]') !== null,
        });
      }
    }
    // Below the card's edge and NOT in a scrolling zone: lost, where a zone's
    // fold is reachable (rule 5: « défile à l'intérieur de la carte »). A zone
    // that itself runs past the card is caught by the clip pass above.
    //
    // ONE edge is read here and it is the BOTTOM (#12): `maxBottom` keeps the
    // lowest `at.rect.bottom` and the value returned is `maxBottom -
    // clip.bottom`, the card's padding box below. Nothing horizontal enters
    // it — a text wider than its block is a `spill`, an atom past the card's
    // side is a clip on `right` or `left`. So the axis that says whether that
    // bottom is reachable is the VERTICAL one, and `scrollY` alone is read —
    // on EVERY clipping ancestor up to the card (#14), not the nearest alone.
    if (!frame.inScrollY && at.rect.bottom > maxBottom) {
      maxBottom = at.rect.bottom;
      lowest = at.label;
    }
  }

  const ellipsized: EllipsisMeasure[] = [];
  const scrollers: ScrollerMeasure[] = [];
  for (const el of Array.from(card.querySelectorAll('*'))) {
    if (!visible(el)) continue;
    const cs = getComputedStyle(el);
    if (cs.textOverflow === 'ellipsis' && cs.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1) {
      ellipsized.push({
        text: (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 44),
        lost: el.scrollWidth - el.clientWidth,
        where: dataTag(el, card),
      });
    }
    const sx = scrollsAxis(cs.overflowX) && el.scrollWidth > el.clientWidth + 1;
    const sy = scrollsAxis(cs.overflowY) && el.scrollHeight > el.clientHeight + 1;
    if (sx || sy) {
      const html = el as HTMLElement;
      scrollers.push({
        where: `${el.tagName.toLowerCase()}[${dataTag(el, card)}]`,
        axis: (sx ? 'x' : '') + (sy ? 'y' : ''),
        overflowX: el.scrollWidth - el.clientWidth,
        overflowY: el.scrollHeight - el.clientHeight,
        scrollbar: round(
          html.offsetWidth - el.clientWidth - (parseFloat(cs.borderLeftWidth) || 0) - (parseFloat(cs.borderRightWidth) || 0)
        ),
      });
    }
  }

  const gridStyle = getComputedStyle(grid);
  const cardStyle = getComputedStyle(card);
  return {
    card: { w: round(cardRect.width), h: round(cardRect.height), padding: `${cardStyle.paddingTop}/${cardStyle.paddingLeft}` },
    body: {
      h: round(rectOf(body).height),
      scrollH: body.scrollHeight,
      overflow: Math.max(0, body.scrollHeight - body.clientHeight),
      beyondCard: round(Math.max(0, maxBottom - clip.bottom)),
      lowest: maxBottom > clip.bottom ? lowest : null,
    },
    gridAutoRows: gridStyle.gridAutoRows,
    gridColumns: gridStyle.gridTemplateColumns,
    atoms: atoms.length,
    overlaps,
    visibleOverlaps: overlaps.filter((o) => Math.min(o.w, o.h) >= VISIBLE_OVERLAP_PX).length,
    contacts: overlaps.filter((o) => Math.min(o.w, o.h) < VISIBLE_OVERLAP_PX).length,
    clipped,
    hardClipped: clipped.filter((c) => !c.scroller).length,
    spills,
    ellipsized,
    scrollers,
    minFont,
    smallFonts,
    fontLoaded: typeof document.fonts !== 'undefined' ? document.fonts.check('16px Inter') : false,
  };
}

/**
 * SMA-437, lot V39, step A6 — the texts under `root` that run over more than
 * one line: each own text node's line boxes, read from its `Range` rects (one
 * per line fragment), tops further apart than 2 px counted as two lines. The
 * header's actions zone draws every text on one line (V3-05: `.btn` and
 * `.save` are `white-space: nowrap`); a MUI button does not cut a label too
 * wide for it, it WRAPS it and grows a line — no overlap and no clip says so,
 * this does. Labelled as `measureCard` labels its text atoms.
 */
export function wrappedTexts(root: Element): string[] {
  const found: string[] = [];
  for (const el of Array.from(root.querySelectorAll('*'))) {
    if (!visible(el)) continue;
    const wraps = Array.from(el.childNodes).some((node) => {
      if (node.nodeType !== Node.TEXT_NODE || !(node.textContent ?? '').trim()) return false;
      const range = document.createRange();
      range.selectNodeContents(node);
      const tops = Array.from(range.getClientRects())
        .filter((r) => r.width > 0 && r.height > 0)
        .map((r) => r.top)
        .sort((a, b) => a - b);
      return tops.filter((top, index) => index === 0 || top - tops[index - 1]! > 2).length > 1;
    });
    if (wraps) found.push(`"${ownText(el).slice(0, 44)}"`);
  }
  return found;
}

/**
 * SMA-452 — how an element is DRAWN, against how it is laid out: the scale its
 * own transform and every ancestor's give its box, and the opacity it is
 * painted at, every ancestor's included. At rest both are 1. An overlay still
 * in its entrance transition is not: MUI's Grow starts a Popover's paper and a
 * toast at 75 % of their width and 56.25 % of their height, transparent, and
 * every rect read on them then measures the animation, not the panel — a
 * paper taller than the screen passes for one that fits. The measure of an
 * overlay carries this reading, and its suite holds it to {@link DRAWN_AT_REST}.
 */
export interface DrawnMeasure {
  scale: { x: number; y: number };
  opacity: number;
}

/** What {@link drawnOf} reads on an element at rest. */
export const DRAWN_AT_REST: DrawnMeasure = { scale: { x: 1, y: 1 }, opacity: 1 };

/** The scale and the opacity `el` is drawn at, read from the computed styles of the element and of its ancestors. */
export function drawnOf(el: Element): DrawnMeasure {
  const thousandth = (value: number) => Math.round(value * 1000) / 1000;
  let x = 1;
  let y = 1;
  let opacity = 1;
  for (let node: Element | null = el; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    opacity *= Number(style.opacity);
    if (style.transform === 'none') continue;
    // A translation leaves the scale at 1 (the Snackbar centres itself with one).
    const matrix = new DOMMatrixReadOnly(style.transform);
    x *= matrix.a;
    y *= matrix.d;
  }
  return { scale: { x: thousandth(x), y: thousandth(y) }, opacity: thousandth(opacity) };
}

/** One Edit-mode control of a card, measured against the card it sits on (SMA-437, pre-flight D19). */
export interface ControlMeasure {
  /** Its accessible name — the language of the run — or its tag. */
  label: string;
  /** Its painted box — the chip, or the glyph of an unpainted button — relative to the card. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Every painted part lies inside the card's border box. */
  inside: boolean;
  /** The card's text a painted part covers by {@link VISIBLE_OVERLAP_PX} or more in both dimensions. */
  covers: string[];
  /**
   * The size pill (SMA-437): the group of the « − » and « + » segments
   * (`data-size-step`), which took the corner grip's place.
   */
  sizePill: boolean;
}

/**
 * SMA-437 lot 1, PR A, step A7 (pre-flight D19) — the Edit-mode controls of a
 * card: the hide cross (or the lock), the drag pill, the gear and, since SMA-437's
 * size stepper, the size pill in the corner grip's place — which
 * `SortableWidget` lays OVER the card, beside it in the DOM, so `measureCard`,
 * which reads the card's own subtree, never sees them. What is read is what
 * is PAINTED: a chip's box — the size pill's whole box, its two segments and
 * their rule —, or the glyphs of a control that paints none. Each must lie
 * inside the card and cover none of the card's text — the top padding the
 * card reserves in Edit mode (34 px, 38 in Large) is where they belong.
 */
export function measureControls(card: HTMLElement): ControlMeasure[] {
  const wrapper = card.parentElement!;
  const cardBox = rectOf(card);
  const sticky = occluders(card);
  const texts: { label: string; vis: Box }[] = [];
  for (const el of Array.from(card.querySelectorAll('*'))) {
    if (!visible(el)) continue;
    const txt = ownText(el);
    const rect = txt ? textRect(el) : null;
    if (!txt || !rect) continue;
    texts.push({ label: `"${txt.slice(0, 44)}"`, vis: occlude(intersect(rect, clipBoxFor(el, card, true)), el, sticky) });
  }

  const controls: ControlMeasure[] = [];
  for (const control of Array.from(wrapper.children)) {
    if (control === card || !visible(control)) continue;
    const cs = getComputedStyle(control);
    const paintsBox =
      alpha(cs.backgroundColor) > 0 || (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none');
    const parts = paintsBox
      ? [rectOf(control)]
      : Array.from(control.querySelectorAll('svg')).filter(visible).map(rectOf);
    if (parts.length === 0) continue;
    const box = boxOf({
      left: Math.min(...parts.map((p) => p.left)),
      top: Math.min(...parts.map((p) => p.top)),
      right: Math.max(...parts.map((p) => p.right)),
      bottom: Math.max(...parts.map((p) => p.bottom)),
    });
    const covers = texts
      .filter((text) =>
        parts.some((part) => {
          const meet = intersect(part, text.vis);
          return meet.width >= VISIBLE_OVERLAP_PX && meet.height >= VISIBLE_OVERLAP_PX;
        })
      )
      .map((text) => text.label);
    controls.push({
      label: control.getAttribute('aria-label') ?? control.tagName.toLowerCase(),
      x: round(box.left - cardBox.left),
      y: round(box.top - cardBox.top),
      w: round(box.width),
      h: round(box.height),
      inside:
        box.left >= cardBox.left - 0.5 &&
        box.top >= cardBox.top - 0.5 &&
        box.right <= cardBox.right + 0.5 &&
        box.bottom <= cardBox.bottom + 0.5,
      covers,
      sizePill: control.getAttribute('role') === 'group' && control.querySelector('[data-size-step]') !== null,
    });
  }
  return controls;
}

/** The cells of a laid-out dashboard grid, read in the engine ({@link gridCellsOf}). */
export interface GridCellsMeasure {
  /** The column tracks the engine resolved. */
  columns: number;
  /** Each card's cells — `col,row cols×rows`, zero-based — by its `data-widget` key. */
  placed: Record<string, string>;
  /** The empty cells between two cards, each `col,row @x,y w×h` in px from the grid's corner. */
  between: string[];
  /** The empty cells after the last card, in the same form. */
  trailing: string[];
}

/**
 * SMA-437, lot V3-08, step S5 — THE EMPTY CELLS of a dashboard grid as the
 * engine laid it out: each card's grid item placed on the tracks the engine
 * RESOLVED (`grid-template-columns` and `grid-template-rows` in px, with the
 * gutters), then sorted by the model's own rule (`emptyCells`,
 * `dashboardLayoutGrid.ts`) — `between` two cards, where the sparse cursor
 * walked past for good, or `trailing`, after the last. The model says where
 * the cards should go; this reads where they went, so a hole on the page is
 * seen whatever the model believes.
 */
export function gridCellsOf(cards: readonly HTMLElement[]): GridCellsMeasure {
  // card → its wrapper → the grid item → the grid (`measureGrid` walks the same way).
  const items = cards.map((card) => card.parentElement!.parentElement!);
  const grid = items[0]?.parentElement;
  if (!grid) return { columns: 0, placed: {}, between: [], trailing: [] };
  const style = getComputedStyle(grid);
  const tracks = (value: string) =>
    value
      .split(/\s+/)
      .map(parseFloat)
      .filter((size) => Number.isFinite(size));
  const columns = tracks(style.gridTemplateColumns);
  const rows = tracks(style.gridTemplateRows);
  const startsOf = (sizes: number[], gap: number) => {
    const starts: number[] = [];
    let at = 0;
    for (const size of sizes) {
      starts.push(at);
      at += size + gap;
    }
    return starts;
  };
  const columnStarts = startsOf(columns, parseFloat(style.columnGap) || 0);
  const rowStarts = startsOf(rows, parseFloat(style.rowGap) || 0);
  const frame = grid.getBoundingClientRect();
  const originX = frame.left + (parseFloat(style.borderLeftWidth) || 0) + (parseFloat(style.paddingLeft) || 0);
  const originY = frame.top + (parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.paddingTop) || 0);
  /** The track that starts — or, with `end`, ends — within a pixel of `at`; -1 when none does. */
  const trackAt = (starts: number[], sizes: number[], at: number, end: boolean) =>
    starts.findIndex((start, index) => Math.abs((end ? start + sizes[index]! : start) - at) < 1);

  const placements = new Map<string, GridPlacement>();
  const placed: Record<string, string> = {};
  items.forEach((item, index) => {
    const key = cards[index]!.getAttribute('data-widget') ?? `#${index}`;
    const box = item.getBoundingClientRect();
    const x = box.left - originX;
    const y = box.top - originY;
    const col = trackAt(columnStarts, columns, x, false);
    const row = trackAt(rowStarts, rows, y, false);
    const lastCol = trackAt(columnStarts, columns, x + box.width, true);
    const lastRow = trackAt(rowStarts, rows, y + box.height, true);
    if (col < 0 || row < 0 || lastCol < col || lastRow < row) {
      throw new Error(
        `The card ${key} (${round(x)}, ${round(y)}, ${round(box.width)} × ${round(box.height)}) lies on no track of its grid.`
      );
    }
    placements.set(key, { col, row, cols: lastCol - col + 1, rows: lastRow - row + 1 });
    placed[key] = `${col},${row} ${lastCol - col + 1}×${lastRow - row + 1}`;
  });

  const describe = (cell: GridCell) =>
    `${cell.col},${cell.row} @${round(columnStarts[cell.col]!)},${round(rowStarts[cell.row]!)} ${round(columns[cell.col]!)}×${round(rows[cell.row]!)}`;
  const empty = emptyCells(placements, columns.length);
  return { columns: columns.length, placed, between: empty.between.map(describe), trailing: empty.trailing.map(describe) };
}
