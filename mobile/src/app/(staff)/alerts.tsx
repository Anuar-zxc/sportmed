/* D5 «Сигналы»: по команде, срочные сверху. Каждая роль видит только своё (flagsFor). */
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Glass, Icon, IconTile, SampleNote, Screen, Txt } from '@/ui/kit';
import { usePalette } from '@/ui/theme';
import { flagsFor, useTeam } from '@/data/team';
import { useSession } from '@/data/session';

export default function Alerts() {
  const P = usePalette();
  const { role } = useSession();
  const all = useTeam().flatMap((a) => flagsFor(a, role).map((f) => ({ a, f })));
  const groups: [3 | 2 | 1, string][] = [[3, 'Срочно'], [2, 'Внимание'], [1, 'К сведению']];
  return (
    <Screen padBottom={120} gap={18}>
      <Txt v="title">Сигналы</Txt>
      <SampleNote text="Команда-пример. Свою увидите, когда подключим сервер" />
      {!all.length ? <Txt v="text">Сигналов нет — всё спокойно</Txt> : null}
      {groups.map(([level, title]) => {
        const items = all.filter((x) => x.f.level === level);
        if (!items.length) return null;
        return (
          <View key={level} style={{ gap: 10 }}>
            <Txt v="body">{title} · {items.length}</Txt>
            <Glass style={{ padding: 8 }}>
              {items.map(({ a, f }, i) => (
                <Pressable key={a.id + f.text} accessibilityRole="button" accessibilityLabel={`${a.name}. ${f.text}`} onPress={() => router.push(`/athlete/${a.id}`)}
                  style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, minHeight: 64 }, i < items.length - 1 && { borderBottomWidth: 1, borderBottomColor: P.divider }]}>
                  <IconTile icon={f.icon} metric={f.metric} size={40} radius={13} />
                  <View style={{ flex: 1, gap: 2 }}><Txt v="body">{a.name}</Txt><Txt v="caption" tone="ink">{f.text}</Txt></View>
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
