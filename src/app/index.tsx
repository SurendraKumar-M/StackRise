import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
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
    isHydrating,
    bestScore,
    persistenceWarning,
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

  const previewWidth = metrics.previewColumnWidthPx;
  const isCompactLayout = metrics.layoutMode === 'compact';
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
      <GameHeader phase={phase} compact={isCompactLayout} onPause={pause} onResume={resume} />
      <StatsBar
        score={gameState.score}
        level={gameState.level}
        lines={gameState.totalLines}
        bestScore={bestScore}
        compact={isCompactLayout}
      />

      {persistenceWarning !== null ? (
        <Text accessible testID="persistence-warning" style={styles.persistenceWarning}>
          {persistenceWarning}
        </Text>
      ) : null}

      <View style={[styles.playfieldArea, isCompactLayout && styles.playfieldAreaCompact]}>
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
        compact={isCompactLayout}
        onMoveLeft={moveLeft}
        onMoveRight={moveRight}
        onRotate={rotateClockwise}
        onSoftDrop={softDrop}
        onHardDrop={hardDrop}
      />

      {isHydrating ? (
        <View style={styles.loadingOverlay} testID="hydration-loading">
          <Text style={styles.loadingText}>LOADING SAVED GAME…</Text>
        </View>
      ) : (
        <GameOverlay
          phase={phase}
          score={gameState.score}
          level={gameState.level}
          lines={gameState.totalLines}
          onStart={startNewGame}
          onResume={resume}
          onRestart={restart}
        />
      )}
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
  playfieldAreaCompact: {
    paddingVertical: 4,
  },
  persistenceWarning: {
    color: THEME.danger,
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
    paddingHorizontal: 16,
    paddingBottom: 4,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: THEME.overlayBackdrop,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadingText: {
    color: THEME.textPrimary,
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 1.6,
  },
  playfieldRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
});
