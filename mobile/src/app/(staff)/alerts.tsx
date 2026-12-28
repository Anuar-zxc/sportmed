/* D5 «Сигналы»: по команде, срочные сверху. Каждая роль видит только своё (flagsFor). */
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Glass, Icon, IconTile, Screen, Txt } from '@/ui/kit';
import { SyncNote } from '@/ui/SyncNote';
import { usePalette } from '@/ui/theme';
import { flagsFor, useTeam } from '@/data/team';
import { useSession } from '@/data/session';

export default function Alerts() {
  const P = usePalette();
  const { role } = useSession();
  const team = useTeam();
  /* Один спортсмен — одна строка: главное сверху, остальное под ним. */
  const all = (team ?? []).map((a) => ({ a, flags: flagsFor(a, role) })).filter((x) => x.flags.length);
  const groups: [3 | 2 | 1, string][] = [[3, 'Срочно'], [2, 'Внимание'], [1, 'К сведению']];
  return (
    <Screen padBottom={120} gap={18}>
      <Txt v="title">Сигналы</Txt>
      <SyncNote staff />
      {!all.length ? <Txt v="text">{team ? 'Сигналов нет — всё спокойно' : 'Данных пока нет'}</Txt> : null}
      {groups.map(([level, title]) => {
        const items = all.filter((x) => x.flags[0].level === level);
        if (!items.length) return null;
        return (
          <View key={level} style={{ gap: 10 }}>
            <Txt v="body">{title} · {items.length}</Txt>
            <Glass style={{ padding: 8 }}>
              {items.map(({ a, flags: [f, ...rest] }, i) => (
                <Pressable key={a.id} accessibilityRole="button" accessibilityLabel={`${a.name}. ${f.text}`} onPress={() => router.push(`/athlete/${a.id}`)}
                  style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, minHeight: 64 }, i < items.length - 1 && { borderBottomWidth: 1, borderBottomColor: P.divider }]}>
                  <IconTile icon={f.icon} metric={f.metric} size={40} radius={13} />
                  <View style={{ flex: 1, gap: 2 }}><Txt v="body">{a.name}</Txt><Txt v="caption" tone="ink">{f.text}</Txt>{rest.length ? <Txt v="caption">{rest.map((x) => x.text).join(' · ')}</Txt> : null}</View>
                  <Icon name="chev" size={16} />
                </Pressable>
              ))}
            </Glass>
          </View>
        );
      })}
    </Screen>
  );
}
