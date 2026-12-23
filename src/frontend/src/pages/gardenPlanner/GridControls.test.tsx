import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n/i18n';
import type { Moment, Season } from '../../utils/exposure';
import { GridControls } from './GridControls';

// R2 (SMA-17 5.3-D): GridControls is now the TOOLBAR CARD only — the garden
// title and the Réglages/Annuler/Enregistrer actions moved to the page
// header, so the F3 save/cancel gating pin lives in GardenPlanner.test.tsx.

// SMA-393: the no-stored-choice default is now French — pin English as a returning EN visitor would.
beforeEach(async () => {
  await i18n.changeLanguage('en');
});

function renderControls(
  overrides: {
    isMobile?: boolean;
    canUndo?: boolean;
    canRedo?: boolean;
    shapeEditMode?: boolean;
    exposureVisible?: boolean;
    exposureMoment?: Moment;
    exposureSeason?: Season;
    placeMode?: boolean;
    onUndo?: () => void;
    onRedo?: () => void;
    onShapeEditToggle?: (enabled: boolean) => void;
    onToggleExposure?: () => void;
    onSetExposureMoment?: (moment: Moment) => void;
    onSetExposureSeason?: (season: Season) => void;
    onSelectionMode?: () => void;
    onInfraMode?: () => void;
    onPlaceMode?: () => void;
  } = {}
) {
  return render(
    <GridControls
      hasGrid
      // R3: the breakpoint decision is the PAGE's (threaded prop) — the
      // default exercises the desktop toolbar, where the undo/zoom cluster
      // mounts here rather than in the grid card; R4 adds the mobile case.
      isMobile={overrides.isMobile ?? false}
      shapeEditMode={overrides.shapeEditMode ?? false}
      onShapeEditToggle={overrides.onShapeEditToggle ?? vi.fn()}
      placeMode={overrides.placeMode}
      onSelectionMode={overrides.onSelectionMode}
      onInfraMode={overrides.onInfraMode}
      onPlaceMode={overrides.onPlaceMode}
      zoom={1}
      canUndo={overrides.canUndo ?? false}
      canRedo={overrides.canRedo ?? false}
      exposureVisible={overrides.exposureVisible ?? false}
      exposureMoment={overrides.exposureMoment ?? 'noon'}
      exposureSeason={overrides.exposureSeason ?? 'summer'}
      onSelectAll={vi.fn()}
      onDeselectAll={vi.fn()}
      onUndo={overrides.onUndo ?? vi.fn()}
      onRedo={overrides.onRedo ?? vi.fn()}
      onZoomIn={vi.fn()}
      onZoomOut={vi.fn()}
      onToggleExposure={overrides.onToggleExposure ?? vi.fn()}
      onSetExposureMoment={overrides.onSetExposureMoment ?? vi.fn()}
      onSetExposureSeason={overrides.onSetExposureSeason ?? vi.fn()}
    />
  );
}

// SMA-17 5.3-D R2 — the undo arrow: its inert state comes from the history
// stack (canUndo), and a click on the live arrow calls onUndo. Inert, it
// carries `aria-disabled`, never `disabled`, as the redo arrow does: it stays
// in the tab order.
describe('GridControls undo (SMA-17 5.3-D R2)', () => {
  it('is aria-disabled, and not disabled, while the history is empty', () => {
    renderControls({ canUndo: false });
    const undo = screen.getByRole('button', { name: 'Undo last action' });
    expect(undo).toHaveAttribute('aria-disabled', 'true');
    expect(undo).not.toHaveAttribute('disabled');
  });

  it('with a history it carries no aria-disabled, and a click calls onUndo once', () => {
    const onUndo = vi.fn();
    renderControls({ canUndo: true, onUndo });
    const undo = screen.getByRole('button', { name: 'Undo last action' });
    expect(undo).not.toHaveAttribute('aria-disabled');
    fireEvent.click(undo);
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  // jsdom counts any element with a numeric tabindex as focusable, a disabled
  // button that MUI gives tabindex -1 included: focus() proves nothing here.
  // What jsdom can tell apart is read instead; the real focus, in Chrome.
  it('inert, it has no disabled attribute and a tabindex of 0, so it stays in the tab order; it says aria-disabled, and a click on it calls nothing', () => {
    const onUndo = vi.fn();
    renderControls({ canUndo: false, onUndo });
    const undo = screen.getByRole('button', { name: 'Undo last action' });
    expect(undo).not.toHaveAttribute('disabled');
    expect(undo).toHaveAttribute('tabindex', '0');
    expect(undo).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(undo);
    expect(onUndo).not.toHaveBeenCalled();
  });

  // R4 (Extension 141b7798): the component-level leg of the invariant the
  // page tests already pin (the R2 one-control-per-name and
  // breakpoint-crossing tests) — below sm the toolbar's undo/zoom cluster
  // must not mount here at all (its home is the in-grid row).
  it('does not mount the toolbar undo/zoom cluster on mobile', () => {
    renderControls({ isMobile: true });
    // The toolbar IS there: an empty render would pass the absences below.
    expect(screen.getByRole('switch', { name: 'Exposure' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Undo last action' })
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Redo last undone action' })
    ).toBeNull();
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Zoom out' })).toBeNull();
    expect(screen.queryByText('100%')).toBeNull();
  });

  // The readout has no role, its text is its only hold: read here, so the
  // absence above cannot go vacuous on a change of format.
  it('mounts the whole cluster on desktop, the zoom readout included', () => {
    renderControls({ isMobile: false });
    expect(
      screen.getByRole('button', { name: 'Undo last action' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Redo last undone action' })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zoom in' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zoom out' })).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
  });
});

// The redo arrow of the cluster: it follows Undo, and it is inert by
// `aria-disabled` while there is nothing to redo.
describe('GridControls redo', () => {
  const REDO = 'Redo last undone action';

  it('on desktop the cluster reads undo, redo, zoom out, percentage, zoom in', () => {
    const { container } = renderControls({ isMobile: false });
    const cluster = container.querySelector('[data-toolbar-cluster]')!;
    expect(
      Array.from(cluster.children).map(
        (el) => el.getAttribute('aria-label') ?? el.textContent
      )
    ).toEqual(['Undo last action', REDO, 'Zoom out', '100%', 'Zoom in']);
  });

  // As for the undo arrow: jsdom reads the attributes, Chrome the real focus.
  it('without a future it says aria-disabled, has no disabled attribute and a tabindex of 0, so it stays in the tab order; a click calls nothing', () => {
    const onRedo = vi.fn();
    renderControls({ canRedo: false, onRedo });
    const redo = screen.getByRole('button', { name: REDO });
    expect(redo).toHaveAttribute('aria-disabled', 'true');
    expect(redo).not.toHaveAttribute('disabled');
    expect(redo).toHaveAttribute('tabindex', '0');
    fireEvent.click(redo);
    expect(onRedo).not.toHaveBeenCalled();
  });

  it('with a future it carries no aria-disabled and a click calls onRedo once', () => {
    const onRedo = vi.fn();
    renderControls({ canRedo: true, onRedo });
    const redo = screen.getByRole('button', { name: REDO });
    expect(redo).not.toHaveAttribute('aria-disabled');
    fireEvent.click(redo);
    expect(onRedo).toHaveBeenCalledTimes(1);
  });
});

// The shape pencil: the toggle button that ends the exposure row.
describe('GridControls shape pencil', () => {
  it('is a button named « Edit shape », in the slot that ends the exposure row, not pressed while the mode is off; a click asks for the mode on', () => {
    const onShapeEditToggle = vi.fn();
    const { container } = renderControls({ shapeEditMode: false, onShapeEditToggle });
    const pencil = screen.getByRole('button', { name: 'Edit shape' });
    expect(pencil).toHaveAttribute('aria-pressed', 'false');
    const slot = container.querySelector('[data-toolbar-row="exposure"]')!.lastElementChild;
    expect(slot).toHaveAttribute('data-shape-pencil-slot');
    expect(slot).toContainElement(pencil);
    fireEvent.click(pencil);
    expect(onShapeEditToggle.mock.calls).toEqual([[true]]);
  });

  // The visible text is part of the name, the tooltip is the description.
  // jsdom applies no container query: where the text shows is read in Chrome.
  it.each([
    ['English', 'Edit shape', 'Edit', "Edit the garden's shape", 'en'],
    ['French', 'Modifier la forme', 'Modifier', 'Modifier la forme du jardin', 'fr'],
  ])('in %s: named « %s », it holds the text « %s » after its icon; under the pointer its tooltip « %s » is its description, and its name does not change', async (_language, name, text, tip, lang) => {
    await i18n.changeLanguage(lang);
    renderControls();
    const pencil = screen.getByRole('button', { name });
    const label = pencil.querySelector('[data-shape-pencil-text]');
    expect(label?.textContent).toBe(text);
    expect(pencil.querySelector('svg')?.nextElementSibling).toBe(label);
    fireEvent.mouseOver(pencil);
    expect((await screen.findByRole('tooltip')).textContent).toBe(tip);
    expect(pencil).toHaveAccessibleName(name);
    expect(pencil).toHaveAccessibleDescription(tip);
  });

  it('is pressed while the mode is on, and a click asks for the mode off', () => {
    const onShapeEditToggle = vi.fn();
    renderControls({ shapeEditMode: true, onShapeEditToggle });
    const pencil = screen.getByRole('button', { name: 'Edit shape' });
    expect(pencil).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(pencil);
    expect(onShapeEditToggle.mock.calls).toEqual([[false]]);
  });

  it('is mounted on mobile, where the toolbar holds no undo/zoom cluster', () => {
    renderControls({ isMobile: true });
    expect(screen.getByRole('button', { name: 'Edit shape' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull();
  });
});

// The shape row: in shape mode « Select all » and « Deselect all » form a row
// of their own, the last of the toolbar card, so that entering the mode adds a
// row under the pencil's instead of a line to the first row.
describe('GridControls shape row', () => {
  const rowsOf = (container: HTMLElement) => {
    const card = container.querySelector('[data-planner-toolbar]')!;
    return {
      card,
      actions: card.querySelector('[data-toolbar-row="actions"]')!,
      exposure: card.querySelector('[data-toolbar-row="exposure"]')!,
      shape: card.querySelector('[data-toolbar-row="shape"]'),
    };
  };

  it('at rest the card holds no shape row, and neither « Select all » nor « Deselect all »', () => {
    const { container } = renderControls({ shapeEditMode: false });
    const { card, shape } = rowsOf(container);
    expect(shape).toBeNull();
    // The actions row, the divider, the exposure row.
    expect(card.children).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Select all' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Deselect all' })).toBeNull();
  });

  it('in shape mode « Select all » then « Deselect all » form the shape row, the last child of the card, and are in neither the actions row nor the exposure row', () => {
    const { container } = renderControls({ shapeEditMode: true });
    const { card, actions, exposure, shape } = rowsOf(container);
    expect(shape).not.toBeNull();
    expect(card.lastElementChild).toBe(shape);
    // One divider still: the shape row comes with none of its own.
    expect(card.children).toHaveLength(4);
    expect(
      Array.from(shape!.querySelectorAll('button')).map((button) => button.textContent)
    ).toEqual(['Select all', 'Deselect all']);
    for (const name of ['Select all', 'Deselect all']) {
      const button = screen.getByRole('button', { name });
      expect(shape).toContainElement(button);
      expect(actions).not.toContainElement(button);
      expect(exposure).not.toContainElement(button);
    }
  });
});

// SMA-17 5.3-D — toolbar row 2: the Exposition toggle + the moment/season
// presets (tokens §10). The presets are inert while the layer is hidden.
describe('GridControls exposure row (SMA-17 5.3-D)', () => {
  it('renders the toggle with an accessible name and fires onToggleExposure', () => {
    const onToggleExposure = vi.fn();
    renderControls({ onToggleExposure });
    const toggle = screen.getByRole('switch', { name: 'Exposure' });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    expect(onToggleExposure).toHaveBeenCalledTimes(1);
  });

  it('disables every preset option while the layer is hidden', () => {
    renderControls({ exposureVisible: false });
    for (const label of ['Morning', 'Noon', 'Evening', 'Summer', 'Winter']) {
      expect(screen.getByRole('button', { name: label })).toBeDisabled();
    }
  });

  it('enables the presets when the layer is visible and dispatches the choices', () => {
    const onSetExposureMoment = vi.fn();
    const onSetExposureSeason = vi.fn();
    renderControls({
      exposureVisible: true,
      onSetExposureMoment,
      onSetExposureSeason,
    });
    const evening = screen.getByRole('button', { name: 'Evening' });
    expect(evening).toBeEnabled();
    fireEvent.click(evening);
    expect(onSetExposureMoment).toHaveBeenCalledWith('evening');
    fireEvent.click(screen.getByRole('button', { name: 'Winter' }));
    expect(onSetExposureSeason).toHaveBeenCalledWith('winter');
  });

  it('marks the active preset via aria-pressed', () => {
    renderControls({
      exposureVisible: true,
      exposureMoment: 'noon',
      exposureSeason: 'summer',
    });
    expect(screen.getByRole('button', { name: 'Noon' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByRole('button', { name: 'Evening' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    expect(screen.getByRole('button', { name: 'Summer' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });
});

// SMA-193 (5.5 lot 3 R2) — the Placer mode button opens WITHOUT an armed
// plant (product ruling 22 Jul: armless entry = move-only mode; deliberate
// divergence from the Infrastructures button's armed gate).
describe('GridControls Placer button (SMA-193 5.5)', () => {
  const modeHandlers = () => ({
    onSelectionMode: vi.fn(),
    onInfraMode: vi.fn(),
    onPlaceMode: vi.fn(),
  });

  it('is enabled without an armed plant and fires onPlaceMode (move-only entry)', () => {
    const handlers = modeHandlers();
    renderControls({ ...handlers });
    const place = screen.getByRole('button', { name: 'Place' });
    expect(place).toBeEnabled();
    fireEvent.click(place);
    expect(handlers.onPlaceMode).toHaveBeenCalledTimes(1);
  });

  it('stays clickable while ACTIVE', () => {
    renderControls({ ...modeHandlers(), placeMode: true });
    expect(screen.getByRole('button', { name: 'Place' })).toBeEnabled();
  });
});

// SMA-18 — the mockup mode-button icons (Etats L1014: arrow_selector_tool /
// potted_plant / fence). The glyphs are DECORATIVE: each button carries an
// aria-hidden svg and its accessible name must stay strictly the label.
describe('GridControls mode-button icons (SMA-18)', () => {
  it('each mode button contains its aria-hidden svg icon under an unchanged name', () => {
    renderControls({
      onSelectionMode: vi.fn(),
      onInfraMode: vi.fn(),
      onPlaceMode: vi.fn(),
    });
    for (const name of ['Selection', 'Place', 'Infrastructures']) {
      const button = screen.getByRole('button', { name });
      // The name query above IS the a11y-tree pin: an icon leaking into the
      // accessible name would make getByRole fail. The svg itself is hidden.
      expect(button.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    }
  });
});
