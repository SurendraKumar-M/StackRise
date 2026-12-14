import { Pressable, StyleSheet, Text, View } from 'react-native';

import { GameUiPhase } from '@/game/hooks/use-stack-rise-game';
import { THEME } from '@/game/ui/theme';

interface GameHeaderProps {
  phase: GameUiPhase;
  /** Short-viewport mode: smaller title and pause button (still a 44px touch target). */
  compact?: boolean;
  onPause: () => void;
  onResume: () => void;
}

export function GameHeader({ phase, compact = false, onPause, onResume }: GameHeaderProps) {
  const canTogglePause = phase === 'running' || phase === 'paused';
  const isPaused = phase === 'paused';

  return (
    <View style={[styles.container, compact && styles.containerCompact]}>
      <View style={styles.brandBlock}>
        <Text style={[styles.title, compact && styles.titleCompact]}>STACKRISE</Text>
        <Text style={[styles.subtitle, compact && styles.subtitleCompact]}>ARCADE PUZZLE</Text>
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
          compact && styles.pauseButtonCompact,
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
  containerCompact: {
    paddingVertical: 4,
  },
  titleCompact: {
    fontSize: 17,
  },
  subtitleCompact: {
    fontSize: 9,
  },
  pauseButtonCompact: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 10,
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
