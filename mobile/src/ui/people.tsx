/* Строка спортсмена для экранов штаба. */
import { Pressable, View } from 'react-native';
import { Chip, Icon, Txt } from './kit';
import { MetricFill } from './MetricFill';
import { usePalette } from './theme';
import type { Athlete, Flag } from '@/data/team';

/** Готовность кружком: «внимание» — инверсный, норма — градиент, нет данных — прочерк. */
export function ScoreBadge({ value, attention, size = 44 }: { value: number | null; attention?: boolean; size?: number }) {
  const P = usePalette();
  const box = { width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' } as const;
  if (value == null) return <View style={[box, { backgroundColor: P.chip }]}><Txt v="num22" tone="muted">—</Txt></View>;
  if (attention) return <View style={[box, { backgroundColor: P.inv }]}><Txt v="small" style={{ color: P.onInv }}>{value}</Txt></View>;
  return <View style={[box, { overflow: 'hidden' }]}><MetricFill metric="readiness" radius={size / 2} /><Txt v="small" white>{value}</Txt></View>;
}

export function AthleteRow({ a, flags, onPress, last }: { a: Athlete; flags: Flag[]; onPress: () => void; last?: boolean }) {
  const P = usePalette();
  const top = flags[0], hot = (top?.level ?? 0) >= 2;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${a.name}. ${top?.text ?? 'Всё в порядке'}`} onPress={onPress}
      style={[{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingHorizontal: 10, minHeight: 72 }, !last && { borderBottomWidth: 1, borderBottomColor: P.divider }]}>
      <ScoreBadge value={a.score} attention={hot} />
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Txt v="body" lines={1}>{a.name}</Txt>{a.local ? <Chip title="этот телефон" /> : null}</View>
        <Txt v="caption" tone={hot ? 'ink' : 'muted'}>{top ? top.text + (flags.length > 1 ? ` и ещё ${flags.length - 1}` : '') : `всё в порядке · ${a.synced}`}</Txt>
      </View>
      <Icon name="chev" size={16} />
    </Pressable>
  );
}
