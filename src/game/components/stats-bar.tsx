import { StyleSheet, Text, View } from 'react-native';

import { THEME } from '@/game/ui/theme';

interface StatsBarProps {
  score: number;
  level: number;
  lines: number;
  /** Persistent best score; the BEST card is shown only when provided. */
  bestScore?: number;
  /** Short-viewport mode: tighter cards and smaller values. */
  compact?: boolean;
}

function StatItem({
  label,
  value,
  testID,
  compact = false,
}: {
  label: string;
  value: number;
  testID: string;
  compact?: boolean;
}) {
  return (
    <View style={[styles.card, compact && styles.cardCompact]}>
      <Text style={[styles.label, compact && styles.labelCompact]}>{label}</Text>
      <Text selectable testID={testID} style={[styles.value, compact && styles.valueCompact]}>
        {value.toLocaleString()}
      </Text>
    </View>
  );
}

export function StatsBar({ score, level, lines, bestScore, compact = false }: StatsBarProps) {
  return (
    <View style={[styles.container, compact && styles.containerCompact]}>
      <StatItem label="SCORE" value={score} testID="stat-score" compact={compact} />
      <StatItem label="LEVEL" value={level} testID="stat-level" compact={compact} />
      <StatItem label="LINES" value={lines} testID="stat-lines" compact={compact} />
      {bestScore !== undefined ? (
        <StatItem
          label="BEST"
          value={Math.max(bestScore, score)}
          testID="stat-best"
          compact={compact}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  containerCompact: {
    paddingBottom: 4,
  },
  cardCompact: {
    paddingVertical: 4,
  },
  labelCompact: {
    fontSize: 9,
  },
  valueCompact: {
    fontSize: 15,
  },
  card: {
    flex: 1,
    backgroundColor: THEME.surface,
    borderWidth: 1,
    borderColor: THEME.surfaceBorder,
    borderRadius: 10,
    borderCurve: 'continuous',
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: 'center',
    gap: 2,
  },
  label: {
    color: THEME.textMuted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  value: {
    color: THEME.textPrimary,
    fontSize: 17,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
});
