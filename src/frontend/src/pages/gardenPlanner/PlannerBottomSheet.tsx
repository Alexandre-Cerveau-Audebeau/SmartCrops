import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import CloseIcon from '@mui/icons-material/Close';
import { usePlannerTokens } from '../../theme/usePlannerTokens';

// SMA-18 lot 2: ONE definition of the bottom-sheet family chrome — the
// catalogue sheet (lot 1) and the placement-panel sheet (lot 2) must read as
// one family, so the États numbers (560 capped 85dvh, top radius 18, scrim,
// 42×5 handle, title row metrics) live once. Mode-dependent colours (tk.card,
// tk.track) are added in the component below — tokens come from a hook.
const sheetBackdropSx = { bgcolor: 'rgba(9,22,16,0.45)' } as const;
const sheetPaperSx = {
  height: 560,
  maxHeight: '85dvh',
  borderTopLeftRadius: '18px',
  borderTopRightRadius: '18px',
  display: 'flex',
  flexDirection: 'column',
} as const;
const sheetHandleSx = {
  width: 42,
  height: 5,
  borderRadius: '999px',
  alignSelf: 'center',
  mt: '10px',
  flexShrink: 0,
} as const;
const sheetTitleRowSx = {
  display: 'flex',
  alignItems: 'center',
  gap: 1,
  p: '10px 16px 8px',
  flexShrink: 0,
} as const;

/**
 * What asked the sheet to close: MUI's two Modal reasons, passed through as
 * they come, and the title row's X.
 */
export type PlannerSheetCloseReason =
  'backdropClick' | 'escapeKeyDown' | 'closeButton';

interface PlannerBottomSheetProps {
  /** The Paper's id; the title's id is `${id}-title`. */
  id: string;
  open: boolean;
  title: string;
  /** Rendered in the title row, between the title and the X. */
  titleExtra?: ReactNode;
  /** The X's accessible name. */
  closeLabel: string;
  /** Called with the reason; the sheet closes nothing by itself. */
  onClose: (reason: PlannerSheetCloseReason) => void;
  children: ReactNode;
}

/**
 * The shell both planner bottom sheets render through (SMA-347): the Drawer,
 * the grab handle and the title row, written once.
 * FilterPanel precedent throughout: disableScrollLock (the project's
 * stable-gutter overlay rule) and the dialog identity on the PAPER (MUI's
 * Modal root is role="presentation"), named by the title via aria-labelledby.
 * États chrome: anchor bottom, top radius 18, height 560 CAPPED at 85dvh —
 * the cap bites below ~660px of viewport (landscape phones, short androids),
 * where a fixed 560 would leave almost nothing of the page visible; dvh so
 * the cap tracks the real visible height under mobile browser bars. Scrim
 * rgba(9,22,16,0.45), 42×5 grab handle in the track colour.
 */
export function PlannerBottomSheet({
  id,
  open,
  title,
  titleExtra,
  closeLabel,
  onClose,
  children,
}: PlannerBottomSheetProps) {
  const tk = usePlannerTokens();
  const titleId = `${id}-title`;

  return (
    <Drawer
      anchor="bottom"
      open={open}
      onClose={(_, reason) => onClose(reason)}
      ModalProps={{ disableScrollLock: true }}
      slotProps={{
        backdrop: { sx: sheetBackdropSx },
        paper: {
          id,
          role: 'dialog',
          'aria-modal': true,
          'aria-labelledby': titleId,
          sx: { ...sheetPaperSx, bgcolor: tk.card },
        },
      }}
    >
      <Box aria-hidden sx={{ ...sheetHandleSx, bgcolor: tk.track }} />
      {/* Title row (États): 16/800 title, then titleExtra, then the 21px
          muted close. */}
      <Box sx={sheetTitleRowSx}>
        <Typography
          id={titleId}
          component="h2"
          sx={{ fontSize: 16, fontWeight: 800, color: tk.tTitle }}
        >
          {title}
        </Typography>
        {titleExtra}
        <IconButton
          size="small"
          onClick={() => onClose('closeButton')}
          aria-label={closeLabel}
          sx={{ ml: 'auto', p: '2px', color: tk.muted }}
        >
          <CloseIcon sx={{ fontSize: 21 }} />
        </IconButton>
      </Box>
      {children}
    </Drawer>
  );
}
