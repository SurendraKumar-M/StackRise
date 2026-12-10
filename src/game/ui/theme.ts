import { TetrominoType } from '@/game/engine';

export interface CellPalette {
  readonly fill: string;
  readonly highlight: string;
  readonly border: string;
}

export const THEME = {
  background: '#090E1C',
  surface: '#11192E',
  surfaceElevated: '#182442',
  surfaceBorder: '#263459',
  boardBg: '#0C1324',
  boardBorder: '#2D3E6B',
  gridCellBg: '#101930',
  gridCellBorder: '#182442',
  textPrimary: '#F4F7FF',
  textSecondary: '#A2B2D6',
  textMuted: '#6879A3',
  accent: '#38BDF8',
  accentDark: '#0284C7',
  accentText: '#041221',
  danger: '#F43F5E',
  overlayBackdrop: 'rgba(6, 10, 22, 0.84)',
} as const;

export const LOCKED_CELL_PALETTE: CellPalette = {
  fill: '#475B82',
  highlight: '#6D83AD',
  border: '#2D3C59',
};

export const TETROMINO_PALETTES: Readonly<Record<TetrominoType, CellPalette>> = {
  I: { fill: '#06B6D4', highlight: '#67E8F9', border: '#0E7490' },
  O: { fill: '#FACC15', highlight: '#FEF08A', border: '#CA8A04' },
  T: { fill: '#A855F7', highlight: '#D8B4FE', border: '#7E22CE' },
  S: { fill: '#22C55E', highlight: '#86EFAC', border: '#15803D' },
  Z: { fill: '#EF4444', highlight: '#FCA5A5', border: '#B91C1C' },
  J: { fill: '#3B82F6', highlight: '#93C5FD', border: '#1D4ED8' },
  L: { fill: '#F97316', highlight: '#FDBA74', border: '#C2410C' },
};
