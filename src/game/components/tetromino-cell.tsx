import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { VisibleCellKind } from '@/game/ui/board-view-model';
import { LOCKED_CELL_PALETTE, TETROMINO_PALETTES, THEME } from '@/game/ui/theme';

interface TetrominoCellProps {
  kind: VisibleCellKind;
  size: number;
}

function TetrominoCellComponent({ kind, size }: TetrominoCellProps) {
  if (kind === null) {
    return (
      <View
        style={[
          styles.emptyCell,
          {
            width: size,
            height: size,
          },
        ]}
      />
    );
  }

  const palette = kind === 'locked' ? LOCKED_CELL_PALETTE : TETROMINO_PALETTES[kind];

  return (
    <View
      style={[
        styles.filledCell,
        {
          width: size,
          height: size,
          backgroundColor: palette.fill,
          borderColor: palette.border,
        },
      ]}>
      <View
        style={[
          styles.highlightStrip,
          {
            backgroundColor: palette.highlight,
          },
        ]}
      />
    </View>
  );
}

export const TetrominoCell = memo(TetrominoCellComponent);

const styles = StyleSheet.create({
  emptyCell: {
    backgroundColor: THEME.gridCellBg,
    borderWidth: 0.5,
    borderColor: THEME.gridCellBorder,
  },
  filledCell: {
    borderWidth: 1,
    borderRadius: 3,
    padding: 2,
  },
  highlightStrip: {
    height: 3,
    borderRadius: 1,
    opacity: 0.7,
  },
});
