/* Строки спортсменов и уведомлений для экранов штаба. */
import { Pressable, View } from 'react-native';
import { IconTile, Txt } from './kit';
import { MetricFill } from './MetricFill';
import { usePalette } from './theme';
import type { Athlete } from '@/data/team';

export function Initials({ code }: { code: string }) {
  const P = usePalette();
  return <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: P.chip, alignItems: 'center', justifyContent: 'center' }}><Txt v="caption">{code}</Txt></View>;
}

/** Готовность кружком: «внимание» — инверсный, норма — градиент готовности, нет данных — прочерк. */
export function ScoreBadge({ value, attention, size = 44 }: { value: number | null; attention?: boolean; size?: number }) {
  const P = usePalette();
  if (value == null) return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: P.chip, alignItems: 'center', justifyContent: 'center' }}><Txt v="num22" tone="muted">—</Txt></View>;
  if (attention) return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: P.inv, alignItems: 'center', justifyContent: 'center' }}><Txt v="small" style={{ color: P.onInv }}>{value}</Txt></View>;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      <MetricFill metric="readiness" radius={size / 2} />
      <Txt v={size < 40 ? 'caption' : 'num22'} white>{value}</Txt>
    </View>
  );
}

export function AthleteRow({ a, onPress, last, attention }: { a: Athlete; onPress?: () => void; last?: boolean; attention?: boolean }) {
  const P = usePalette();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${a.name}, готовность ${a.readiness ?? 'нет данных'}`} onPress={onPress}
      style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 10, minHeight: 68 }, !last && { borderBottomWidth: 1, borderBottomColor: P.divider }]}>
      <Initials code={a.code} />
      <View style={{ flex: 1, gap: 3 }}>
        <Txt v="body">{a.name}</Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {a.flag?.metric ? <View style={{ width: 8, height: 8, borderRadius: 4, overflow: 'hidden' }}><MetricFill metric={a.flag.metric} radius={4} /></View> : null}
          <Txt v="caption">{attention && a.flag ? a.flag.text : `данные ${a.synced}`}</Txt>
        </View>
      </View>
      <ScoreBadge value={a.readiness} attention={attention} />
    </Pressable>
  );
}

export { IconTile };
