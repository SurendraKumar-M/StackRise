import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { ActivePiece, Board } from '@/game/engine';
import { TetrominoCell } from '@/game/components/tetromino-cell';
import { VisibleCellKind, buildVisibleGrid } from '@/game/ui/board-view-model';
import { THEME } from '@/game/ui/theme';

interface GameBoardProps {
  board: Board;
  activePiece: ActivePiece | null;
  cellSize: number;
  isInteractive: boolean;
  onMoveLeft: () => void;
  onMoveRight: () => void;
  onRotate: () => void;
  onSoftDrop: () => void;
  onHardDrop: () => void;
}

const BoardRow = memo(function BoardRow({
  row,
  cellSize,
}: {
  row: VisibleCellKind[];
  cellSize: number;
}) {
  return (
    <View style={styles.row}>
      {row.map((cell, colIndex) => (
        <TetrominoCell key={colIndex} kind={cell} size={cellSize} />
      ))}
    </View>
  );
});

export function GameBoard({
  board,
  activePiece,
  cellSize,
  isInteractive,
  onMoveLeft,
  onMoveRight,
  onRotate,
  onSoftDrop,
  onHardDrop,
}: GameBoardProps) {
  const grid = useMemo(() => buildVisibleGrid(board, activePiece), [board, activePiece]);

  const stepThreshold = Math.max(18, Math.round(cellSize * 0.85));
  const flickThresholdY = Math.max(28, Math.round(cellSize * 1.5));

  // runOnJS(true) is deliberate: this pan only dispatches discrete engine
  // steps (move/soft/hard drop) when a threshold is crossed, and those steps
  // render through React state either way. Moving recognition to a worklet
  // would still bridge every step to JS, so it would add shared-value
  // tracker complexity without removing the per-step bridge or render cost.
  // Revisit only if a continuous, finger-following animation is added.
  const panGesture = useMemo(() => {
    const tracker: {
      axis: 'x' | 'y' | null;
      lastSteppedX: number;
      lastSteppedY: number;
      didHardDrop: boolean;
    } = {
      axis: null,
      lastSteppedX: 0,
      lastSteppedY: 0,
      didHardDrop: false,
    };

    return Gesture.Pan()
      .enabled(isInteractive)
      .minDistance(10)
      .runOnJS(true)
      .onBegin(() => {
        tracker.axis = null;
        tracker.lastSteppedX = 0;
        tracker.lastSteppedY = 0;
        tracker.didHardDrop = false;
      })
      .onUpdate((event) => {
        if (tracker.didHardDrop) {
          return;
        }

        if (tracker.axis === null) {
          const absX = Math.abs(event.translationX);
          const absY = Math.abs(event.translationY);
          if (absX >= 10 && absX >= absY) {
            tracker.axis = 'x';
          } else if (event.translationY >= 10 && absY > absX) {
            tracker.axis = 'y';
          } else {
            return;
          }
        }

        if (tracker.axis === 'x') {
          while (event.translationX - tracker.lastSteppedX >= stepThreshold) {
            onMoveRight();
            tracker.lastSteppedX += stepThreshold;
          }
          while (tracker.lastSteppedX - event.translationX >= stepThreshold) {
            onMoveLeft();
            tracker.lastSteppedX -= stepThreshold;
          }
          return;
        }

        if (
          event.velocityY > 1050 &&
          event.translationY >= flickThresholdY &&
          tracker.lastSteppedY <= stepThreshold
        ) {
          tracker.didHardDrop = true;
          onHardDrop();
          return;
        }

        while (event.translationY - tracker.lastSteppedY >= stepThreshold) {
          onSoftDrop();
          tracker.lastSteppedY += stepThreshold;
        }
      })
      .onEnd((event, success) => {
        if (
          success &&
          !tracker.didHardDrop &&
          tracker.axis === 'y' &&
          event.velocityY > 1050 &&
          event.translationY >= flickThresholdY &&
          tracker.lastSteppedY <= stepThreshold
        ) {
          tracker.didHardDrop = true;
          onHardDrop();
        }
      });
  }, [
    isInteractive,
    stepThreshold,
    flickThresholdY,
    onMoveLeft,
    onMoveRight,
    onSoftDrop,
    onHardDrop,
  ]);

  const tapGesture = useMemo(
    () =>
      Gesture.Tap()
        .enabled(isInteractive)
        .maxDistance(10)
        .runOnJS(true)
        .onEnd((_event, success) => {
          if (success) {
            onRotate();
          }
        }),
    [isInteractive, onRotate]
  );

  const composedGesture = useMemo(
    () => Gesture.Exclusive(panGesture, tapGesture),
    [panGesture, tapGesture]
  );

  return (
    <GestureDetector gesture={composedGesture}>
      <View testID="game-board" accessibilityLabel="StackRise game board" style={styles.boardFrame}>
        {grid.map((row, rowIndex) => (
          <BoardRow key={rowIndex} row={row} cellSize={cellSize} />
        ))}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  boardFrame: {
    backgroundColor: THEME.boardBg,
    borderWidth: 2,
    borderColor: THEME.boardBorder,
    borderRadius: 10,
    borderCurve: 'continuous',
    padding: 1,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
  },
});
