import { StyleSheet, Text, View } from 'react-native';

import { THEME } from '@/game/ui/theme';

interface StatsBarProps {
  score: number;
  level: number;
  lines: number;
}

function StatItem({ label, value, testID }: { label: string; value: number; testID: string }) {
  return (
    <View style={styles.card}>
      <Text style={styles.label}>{label}</Text>
      <Text selectable testID={testID} style={styles.value}>
        {value.toLocaleString()}
      </Text>
    </View>
  );
}

export function StatsBar({ score, level, lines }: StatsBarProps) {
  return (
    <View style={styles.container}>
      <StatItem label="SCORE" value={score} testID="stat-score" />
      <StatItem label="LEVEL" value={level} testID="stat-level" />
      <StatItem label="LINES" value={lines} testID="stat-lines" />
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
