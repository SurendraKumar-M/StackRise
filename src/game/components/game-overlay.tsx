import { Pressable, StyleSheet, Text, View } from 'react-native';

import { GameUiPhase } from '@/game/hooks/use-stack-rise-game';
import { THEME } from '@/game/ui/theme';

interface GameOverlayProps {
  phase: GameUiPhase;
  score: number;
  level: number;
  lines: number;
  onStart: () => void;
  onResume: () => void;
  onRestart: () => void;
}

function OverlayButton({
  title,
  testID,
  variant = 'primary',
  onPress,
}: {
  title: string;
  testID: string;
  variant?: 'primary' | 'secondary';
  onPress: () => void;
}) {
  const isPrimary = variant === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionButton,
        isPrimary ? styles.primaryButton : styles.secondaryButton,
        pressed && styles.buttonPressed,
      ]}>
      <Text style={[styles.actionText, isPrimary ? styles.primaryText : styles.secondaryText]}>
        {title}
      </Text>
    </Pressable>
  );
}

export function GameOverlay({
  phase,
  score,
  level,
  lines,
  onStart,
  onResume,
  onRestart,
}: GameOverlayProps) {
  if (phase === 'running') {
    return null;
  }

  return (
    <View style={styles.backdrop} testID={`overlay-${phase}`}>
      <View style={styles.card}>
        {phase === 'ready' ? (
          <>
            <Text style={styles.eyebrow}>READY TO PLAY</Text>
            <Text style={styles.heading}>STACKRISE</Text>
            <Text style={styles.hint}>
              Tap board or ↻ to rotate. Swipe or use controls to move and drop.
            </Text>
            <View style={styles.actions}>
              <OverlayButton title="Start Game" testID="button-start-game" onPress={onStart} />
            </View>
          </>
        ) : null}

        {phase === 'paused' ? (
          <>
            <Text style={styles.eyebrow}>GAME PAUSED</Text>
            <Text style={styles.heading}>TAKE A BREATHER</Text>
            <View style={styles.summaryRow}>
              <View style={styles.summaryItem}>
                <Text style={styles.summaryLabel}>SCORE</Text>
                <Text selectable style={styles.summaryValue}>
                  {score.toLocaleString()}
                </Text>
              </View>
              <View style={styles.summaryItem}>
                <Text style={styles.summaryLabel}>LEVEL</Text>
                <Text selectable style={styles.summaryValue}>
                  {level}
                </Text>
              </View>
              <View style={styles.summaryItem}>
                <Text style={styles.summaryLabel}>LINES</Text>
                <Text selectable style={styles.summaryValue}>
                  {lines}
                </Text>
              </View>
            </View>
            <View style={styles.actions}>
              <OverlayButton title="Resume" testID="button-resume" onPress={onResume} />
              <OverlayButton
                title="Restart"
                testID="button-restart"
                variant="secondary"
                onPress={onRestart}
              />
            </View>
          </>
        ) : null}

        {phase === 'gameover' ? (
          <>
            <Text style={[styles.eyebrow, styles.dangerText]}>TOP OUT</Text>
            <Text style={styles.heading}>GAME OVER</Text>
            <View style={styles.summaryRow}>
              <View style={styles.summaryItem}>
                <Text style={styles.summaryLabel}>SCORE</Text>
                <Text selectable testID="gameover-score" style={styles.summaryValue}>
                  {score.toLocaleString()}
                </Text>
              </View>
              <View style={styles.summaryItem}>
                <Text style={styles.summaryLabel}>LEVEL</Text>
                <Text selectable testID="gameover-level" style={styles.summaryValue}>
                  {level}
                </Text>
              </View>
              <View style={styles.summaryItem}>
                <Text style={styles.summaryLabel}>LINES</Text>
                <Text selectable testID="gameover-lines" style={styles.summaryValue}>
                  {lines}
                </Text>
              </View>
            </View>
            <View style={styles.actions}>
              <OverlayButton title="Play Again" testID="button-play-again" onPress={onRestart} />
            </View>
          </>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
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
  card: {
    width: '100%',
    maxWidth: 320,
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.boardBorder,
    borderRadius: 18,
    borderCurve: 'continuous',
    padding: 22,
    alignItems: 'center',
    gap: 12,
    boxShadow: '0 14px 32px rgba(0, 0, 0, 0.5)',
  },
  eyebrow: {
    color: THEME.accent,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.8,
  },
  dangerText: {
    color: THEME.danger,
  },
  heading: {
    color: THEME.textPrimary,
    fontSize: 26,
    fontWeight: '900',
    letterSpacing: 1.4,
    textAlign: 'center',
  },
  hint: {
    color: THEME.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  summaryRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 8,
    paddingVertical: 4,
  },
  summaryItem: {
    flex: 1,
    backgroundColor: THEME.boardBg,
    borderRadius: 10,
    borderCurve: 'continuous',
    paddingVertical: 8,
    alignItems: 'center',
    gap: 2,
  },
  summaryLabel: {
    color: THEME.textMuted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  summaryValue: {
    color: THEME.textPrimary,
    fontSize: 16,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  actions: {
    width: '100%',
    gap: 10,
    marginTop: 4,
  },
  actionButton: {
    width: '100%',
    minHeight: 50,
    borderRadius: 12,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButton: {
    backgroundColor: THEME.accent,
  },
  secondaryButton: {
    backgroundColor: THEME.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.surfaceBorder,
  },
  buttonPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
  actionText: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  primaryText: {
    color: THEME.accentText,
  },
  secondaryText: {
    color: THEME.textPrimary,
  },
});
