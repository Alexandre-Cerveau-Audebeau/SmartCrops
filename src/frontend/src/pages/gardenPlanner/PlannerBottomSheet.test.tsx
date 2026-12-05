import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PlannerBottomSheet,
  type PlannerSheetCloseReason,
} from './PlannerBottomSheet';

// SMA-347: the shell both planner sheets render through. The page tests
// (GardenPlanner.test.tsx) read what each sheet does with a reason; these
// read what the shell hands over.

afterEach(cleanup);

function renderSheet(onClose: (reason: PlannerSheetCloseReason) => void) {
  render(
    <PlannerBottomSheet
      id="probe-sheet"
      open
      title="Probe title"
      titleExtra={<span>7</span>}
      closeLabel="Close the probe"
      onClose={onClose}
    >
      <p>Probe body</p>
    </PlannerBottomSheet>
  );
  return screen.getByRole('dialog', { name: 'Probe title' });
}

describe('PlannerBottomSheet', () => {
  it('puts the dialog identity on the Paper, named by its title', () => {
    const dialog = renderSheet(vi.fn());

    expect(dialog).toHaveAttribute('id', 'probe-sheet');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('aria-labelledby', 'probe-sheet-title');
    expect(
      within(dialog).getByRole('heading', { level: 2, name: 'Probe title' })
    ).toHaveAttribute('id', 'probe-sheet-title');
    expect(dialog).toHaveClass('MuiDrawer-paper');
  });

  it('renders the title row extra and the children inside the dialog', () => {
    const dialog = renderSheet(vi.fn());

    expect(within(dialog).getByText('7')).toBeInTheDocument();
    expect(within(dialog).getByText('Probe body')).toBeInTheDocument();
  });

  it.each([
    [
      'escapeKeyDown',
      (dialog: HTMLElement) => fireEvent.keyDown(dialog, { key: 'Escape' }),
    ],
    [
      'backdropClick',
      (dialog: HTMLElement) =>
        fireEvent.click(
          dialog.closest('.MuiDrawer-root')!.querySelector('.MuiBackdrop-root')!
        ),
    ],
    [
      'closeButton',
      (dialog: HTMLElement) =>
        fireEvent.click(
          within(dialog).getByRole('button', { name: 'Close the probe' })
        ),
    ],
  ] as const)(
    'hands %s to onClose, once, and stays open',
    (reason, dismiss) => {
      const onClose = vi.fn();
      const dialog = renderSheet(onClose);

      dismiss(dialog);

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledWith(reason);
      // `open` is the caller's: the shell closes nothing by itself.
      expect(screen.getByRole('dialog', { name: 'Probe title' })).toBe(dialog);
    }
  );
});
