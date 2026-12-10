import { StyleSheet, Text, View } from 'react-native';

import { ActivePiece } from '@/game/engine';
import { buildPreviewMatrix } from '@/game/ui/board-view-model';
import { TETROMINO_PALETTES, THEME } from '@/game/ui/theme';

interface NextPreviewProps {
  nextQueue: ActivePiece[];
  cellSize: number;
  width: number;
}

function PreviewPiece({ piece, cellSize }: { piece: ActivePiece; cellSize: number }) {
  const matrix = buildPreviewMatrix(piece.type);
  const palette = TETROMINO_PALETTES[piece.type];

  return (
    <View style={styles.pieceSlot}>
      {matrix.map((row, rowIndex) => (
        <View key={rowIndex} style={styles.pieceRow}>
          {row.map((filled, colIndex) => (
            <View
              key={colIndex}
              style={[
                styles.cell,
                { width: cellSize, height: cellSize },
                filled
                  ? {
                      backgroundColor: palette.fill,
                      borderColor: palette.border,
                      borderWidth: 1,
                      borderRadius: 2,
                    }
                  : styles.emptyCell,
              ]}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

export function NextPreview({ nextQueue, cellSize, width }: NextPreviewProps) {
  const visibleQueue = nextQueue.slice(0, 3);

  return (
    <View style={[styles.container, { width }]} testID="next-preview-panel">
      <Text style={styles.heading}>NEXT</Text>
      <View style={styles.slots}>
        {visibleQueue.map((piece) => (
          <PreviewPiece key={piece.id} piece={piece} cellSize={cellSize} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.surfaceBorder,
    borderRadius: 12,
    borderCurve: 'continuous',
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 10,
  },
  heading: {
    color: THEME.textMuted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.4,
  },
  slots: {
    gap: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pieceSlot: {
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  pieceRow: {
    flexDirection: 'row',
    gap: 1,
  },
  cell: {},
  emptyCell: {
    backgroundColor: 'transparent',
  },
});
