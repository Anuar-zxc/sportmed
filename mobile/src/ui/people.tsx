/* Строка спортсмена для экранов штаба. */
import { Pressable, View } from 'react-native';
import { Icon, Txt } from './kit';
import { MetricFill } from './MetricFill';
import { usePalette } from './theme';
import type { Row } from '@/data/link';
import type { Flag } from '@/data/team';

/** Готовность кружком: «внимание» — инверсный, норма — градиент, нет данных — прочерк. */
export function ScoreBadge({ value, attention, size = 44 }: { value: number | null; attention?: boolean; size?: number }) {
  const P = usePalette();
  const box = { width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' } as const;
  if (value == null) return <View style={[box, { backgroundColor: P.chip }]}><Txt v="num22" tone="muted">—</Txt></View>;
  if (attention) return <View style={[box, { backgroundColor: P.inv }]}><Txt v="small" style={{ color: P.onInv }}>{value}</Txt></View>;
  return <View style={[box, { overflow: 'hidden' }]}><MetricFill metric="readiness" radius={size / 2} /><Txt v="small" white>{value}</Txt></View>;
}

export function AthleteRow({ a, flags, hot, onPress, last }: { a: Row; flags: Flag[]; hot: boolean; onPress: () => void; last?: boolean }) {
  const P = usePalette();
  const top = flags[0], what = top ? top.text + (flags.length > 1 ? ` и ещё ${flags.length - 1}` : '') : 'всё в порядке';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${a.name}. ${what}`} onPress={onPress}
      style={[{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingHorizontal: 10, minHeight: 72 }, !last && { borderBottomWidth: 1, borderBottomColor: P.divider }]}>
      <ScoreBadge value={a.now.readiness} attention={hot} />
      <View style={{ flex: 1, gap: 3 }}>
        <Txt v="body" lines={1}>{a.name}</Txt>
        <Txt v="caption" tone={hot ? 'ink' : 'muted'}>{what}</Txt>
      </View>
      {a.decision ? <Icon name="check" size={16} /> : null}
      <Icon name="chev" size={16} />
    </Pressable>
  );
}
