/* D5 «Уведомления»: сигналы по команде. Отметки ЭКГ — только врачу. */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Glass, IconTile, Screen, Txt, glass } from '@/ui/kit';
import { usePalette } from '@/ui/theme';
import { NOTICES, type Notice } from '@/data/team';
import { useSession } from '@/data/session';

const FILTERS: { key: 'all' | Notice['kind']; title: string }[] = [
  { key: 'all', title: 'Все' }, { key: 'flag', title: 'Флаги' }, { key: 'nodata', title: 'Нет данных' }, { key: 'doctor', title: 'Врачу' },
];

export default function Alerts() {
  const P = usePalette();
  const s = useSession();
  const [f, setF] = useState<(typeof FILTERS)[number]['key']>('all');
  const list = NOTICES.filter((n) => (f === 'all' || n.kind === f) && (n.kind !== 'doctor' || s.role === 'doctor' || s.role === 'coach'));
  const groups: [Notice['group'], string][] = [['today', 'Сегодня'], ['earlier', 'Раньше']];
  return (
    <Screen padBottom={120} gap={16}>
      <Txt v="title">Уведомления</Txt>
      <View style={{ flexDirection: 'row', gap: 8 }} accessibilityRole="tablist">
        {FILTERS.map((it) => {
          const on = it.key === f;
          return (
            <Pressable key={it.key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setF(it.key)}
              style={[{ height: 36, paddingHorizontal: 14, borderRadius: 18, justifyContent: 'center' }, on ? { backgroundColor: P.inv } : glass(P)]}>
              <Txt v="caption" style={{ color: on ? P.onInv : P.ink }}>{it.title}</Txt>
            </Pressable>
          );
        })}
      </View>
      {groups.map(([g, title]) => {
        const items = list.filter((n) => n.group === g);
        if (!items.length) return null;
        return (
          <View key={g} style={{ gap: 10 }}>
            <Txt v="caption">{title}</Txt>
            <Glass style={{ padding: 8 }}>
              {items.map((n, i) => (
                <Pressable key={n.who + n.text} accessibilityRole="button" onPress={() => router.push(`/athlete/${n.who.match(/\d+/)?.[0] ?? '1'}${n.kind === 'doctor' ? '?tab=doctor' : ''}`)}
                  style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, minHeight: 60 }, i < items.length - 1 && { borderBottomWidth: 1, borderBottomColor: P.divider }]}>
                  <IconTile icon={n.icon} metric={n.metric} size={36} radius={12} />
                  <View style={{ flex: 1 }}><Txt v="body">{n.who}</Txt><Txt v="caption">{n.text}</Txt></View>
                  <Txt v="caption">{n.time}</Txt>
                </Pressable>
              ))}
            </Glass>
          </View>
        );
      })}
    </Screen>
  );
}
