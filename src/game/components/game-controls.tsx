import { useCallback, useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { THEME } from '@/game/ui/theme';

interface GameControlsProps {
  disabled: boolean;
  /** Short-viewport mode: shorter buttons (still 48px touch targets) and tighter spacing. */
  compact?: boolean;
  onMoveLeft: () => void;
  onMoveRight: () => void;
  onRotate: () => void;
  onSoftDrop: () => void;
  onHardDrop: () => void;
}

interface RepeatableButtonProps {
  label: string;
  sublabel?: string;
  accessibilityLabel: string;
  testID: string;
  disabled: boolean;
  repeat?: boolean;
  primary?: boolean;
  accent?: boolean;
  compact?: boolean;
  onTrigger: () => void;
}

const INITIAL_REPEAT_DELAY_MS = 180;
const REPEAT_INTERVAL_MS = 75;

function ControlButton({
  label,
  sublabel,
  accessibilityLabel,
  testID,
  disabled,
  repeat = false,
  primary = false,
  accent = false,
  compact = false,
  onTrigger,
}: RepeatableButtonProps) {
  const delayRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearRepeat = useCallback(() => {
    if (delayRef.current !== null) {
      clearTimeout(delayRef.current);
      delayRef.current = null;
    }
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (disabled) {
      clearRepeat();
    }
    return clearRepeat;
  }, [disabled, clearRepeat]);

  const handlePressIn = useCallback(() => {
    if (disabled || !repeat) {
      return;
    }
    clearRepeat();
    onTrigger();
    delayRef.current = setTimeout(() => {
      intervalRef.current = setInterval(() => {
        onTrigger();
      }, REPEAT_INTERVAL_MS);
    }, INITIAL_REPEAT_DELAY_MS);
  }, [disabled, repeat, clearRepeat, onTrigger]);

  const handlePress = useCallback(() => {
    if (disabled || repeat) {
      return;
    }
    onTrigger();
  }, [disabled, repeat, onTrigger]);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      disabled={disabled}
      hitSlop={4}
      pressRetentionOffset={12}
      onPressIn={handlePressIn}
      onPressOut={clearRepeat}
      onPress={handlePress}
      style={({ pressed }) => [
        styles.button,
        compact && styles.buttonCompact,
        primary && styles.primaryButton,
        accent && styles.accentButton,
        disabled && styles.buttonDisabled,
        pressed && !disabled && styles.buttonPressed,
      ]}>
      <Text
        style={[
          styles.buttonLabel,
          compact && styles.buttonLabelCompact,
          primary && styles.primaryLabel,
          accent && styles.accentLabel,
        ]}>
        {label}
      </Text>
      {sublabel ? (
        <Text style={[styles.sublabel, primary && styles.primarySublabel]}>{sublabel}</Text>
      ) : null}
    </Pressable>
  );
}

export function GameControls({
  disabled,
  compact = false,
  onMoveLeft,
  onMoveRight,
  onRotate,
  onSoftDrop,
  onHardDrop,
}: GameControlsProps) {
  return (
    <View style={[styles.container, compact && styles.containerCompact]}>
      <View style={styles.row}>
        <ControlButton
          label="◀"
          sublabel="LEFT"
          accessibilityLabel="Move left"
          testID="control-left"
          disabled={disabled}
          compact={compact}
          repeat
          onTrigger={onMoveLeft}
        />
        <ControlButton
          label="▼"
          sublabel="SOFT"
          accessibilityLabel="Soft drop"
          testID="control-soft-drop"
          disabled={disabled}
          compact={compact}
          repeat
          onTrigger={onSoftDrop}
        />
        <ControlButton
          label="▶"
          sublabel="RIGHT"
          accessibilityLabel="Move right"
          testID="control-right"
          disabled={disabled}
          compact={compact}
          repeat
          onTrigger={onMoveRight}
        />
      </View>
      <View style={styles.row}>
        <ControlButton
          label="↻"
          sublabel="ROTATE"
          accessibilityLabel="Rotate clockwise"
          testID="control-rotate"
          disabled={disabled}
          compact={compact}
          accent
          onTrigger={onRotate}
        />
        <ControlButton
          label="▼▼"
          sublabel="HARD DROP"
          accessibilityLabel="Hard drop"
          testID="control-hard-drop"
          disabled={disabled}
          compact={compact}
          primary
          onTrigger={onHardDrop}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 6,
    gap: 8,
  },
  containerCompact: {
    paddingTop: 6,
    paddingBottom: 4,
    gap: 6,
  },
  buttonCompact: {
    minHeight: 48,
  },
  buttonLabelCompact: {
    fontSize: 16,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  button: {
    flex: 1,
    minHeight: 54,
    borderRadius: 14,
    borderCurve: 'continuous',
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.surfaceBorder,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    gap: 2,
  },
  accentButton: {
    backgroundColor: THEME.surfaceElevated,
    borderColor: '#3B4F82',
  },
  primaryButton: {
    backgroundColor: THEME.accent,
    borderColor: THEME.accentDark,
  },
  buttonPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.97 }],
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  buttonLabel: {
    color: THEME.textPrimary,
    fontSize: 18,
    fontWeight: '800',
  },
  accentLabel: {
    color: THEME.accent,
  },
  primaryLabel: {
    color: THEME.accentText,
  },
  sublabel: {
    color: THEME.textSecondary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  primarySublabel: {
    color: THEME.accentText,
  },
});
