import { Pressable, StyleSheet, Text, View } from 'react-native';

import { GameUiPhase } from '@/game/hooks/use-stack-rise-game';
import { THEME } from '@/game/ui/theme';

interface GameHeaderProps {
  phase: GameUiPhase;
  onPause: () => void;
  onResume: () => void;
}

export function GameHeader({ phase, onPause, onResume }: GameHeaderProps) {
  const canTogglePause = phase === 'running' || phase === 'paused';
  const isPaused = phase === 'paused';

  return (
    <View style={styles.container}>
      <View style={styles.brandBlock}>
        <Text style={styles.title}>STACKRISE</Text>
        <Text style={styles.subtitle}>ARCADE PUZZLE</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={isPaused ? 'Resume game' : 'Pause game'}
        testID="header-pause-button"
        disabled={!canTogglePause}
        hitSlop={6}
        onPress={isPaused ? onResume : onPause}
        style={({ pressed }) => [
          styles.pauseButton,
          !canTogglePause && styles.pauseButtonDisabled,
          pressed && canTogglePause && styles.pauseButtonPressed,
        ]}>
        <Text style={[styles.pauseLabel, !canTogglePause && styles.pauseLabelDisabled]}>
          {isPaused ? '▶ RESUME' : '❚❚ PAUSE'}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  brandBlock: {
    gap: 1,
  },
  title: {
    color: THEME.textPrimary,
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 2,
  },
  subtitle: {
    color: THEME.accent,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.8,
  },
  pauseButton: {
    minWidth: 48,
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderCurve: 'continuous',
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.surfaceBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pauseButtonPressed: {
    backgroundColor: THEME.surfaceElevated,
    transform: [{ scale: 0.96 }],
  },
  pauseButtonDisabled: {
    opacity: 0.4,
  },
  pauseLabel: {
    color: THEME.textPrimary,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
  },
  pauseLabelDisabled: {
    color: THEME.textMuted,
  },
});
