import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GameBoard } from '@/game/components/game-board';
import { GameControls } from '@/game/components/game-controls';
import { GameHeader } from '@/game/components/game-header';
import { GameOverlay } from '@/game/components/game-overlay';
import { NextPreview } from '@/game/components/next-preview';
import { StatsBar } from '@/game/components/stats-bar';
import { useStackRiseGame } from '@/game/hooks/use-stack-rise-game';
import { computeLayoutMetrics } from '@/game/ui/board-view-model';
import { THEME } from '@/game/ui/theme';

export default function IndexScreen() {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const {
    phase,
    gameState,
    startNewGame,
    pause,
    resume,
    restart,
    moveLeft,
    moveRight,
    rotateClockwise,
    softDrop,
    hardDrop,
  } = useStackRiseGame();

  const metrics = computeLayoutMetrics({
    windowWidth,
    windowHeight,
    insetTop: insets.top,
    insetBottom: insets.bottom,
  });

  const previewWidth = windowWidth < 360 ? 74 : 88;
  const isRunning = phase === 'running';

  return (
    <View
      style={[
        styles.screen,
        {
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
        },
      ]}>
      <GameHeader phase={phase} onPause={pause} onResume={resume} />
      <StatsBar score={gameState.score} level={gameState.level} lines={gameState.totalLines} />

      <View style={styles.playfieldArea}>
        <View style={styles.playfieldRow}>
          <GameBoard
            board={gameState.board}
            activePiece={gameState.activePiece}
            cellSize={metrics.cellSize}
            isInteractive={isRunning}
            onMoveLeft={moveLeft}
            onMoveRight={moveRight}
            onRotate={rotateClockwise}
            onSoftDrop={softDrop}
            onHardDrop={hardDrop}
          />
          <NextPreview
            nextQueue={gameState.nextQueue}
            cellSize={metrics.previewCellSize}
            width={previewWidth}
          />
        </View>
      </View>

      <GameControls
        disabled={!isRunning}
        onMoveLeft={moveLeft}
        onMoveRight={moveRight}
        onRotate={rotateClockwise}
        onSoftDrop={softDrop}
        onHardDrop={hardDrop}
      />

      <GameOverlay
        phase={phase}
        score={gameState.score}
        level={gameState.level}
        lines={gameState.totalLines}
        onStart={startNewGame}
        onResume={resume}
        onRestart={restart}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: THEME.background,
  },
  playfieldArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  playfieldRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
});
