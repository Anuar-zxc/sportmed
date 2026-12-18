/* D4 «Решение на сегодня»: допущен, снизить нагрузку, отдых или к врачу. */
import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, Glass, Icon, Screen, TopBar, Txt, glass } from '@/ui/kit';
import { ScoreBadge } from '@/ui/people';
import { usePalette } from '@/ui/theme';
import { T } from '@/ui/tokens';
import { ATHLETES, DECISIONS, type Decision } from '@/data/team';

export default function DecisionScreen() {
  const P = usePalette();
  const { id } = useLocalSearchParams<{ id: string }>();
  const a = ATHLETES.find((x) => x.id === id) ?? ATHLETES[0];
  const [d, setD] = useState<Decision>('light');
  const [comment, setComment] = useState('');
  return (
    <Screen gap={14} footer={<>
      <Txt v="caption" style={{ textAlign: 'center' }}>Решение увидит спортсмен. Оно попадёт в журнал команды с вашим именем и временем.</Txt>
      <Button title="Сохранить" onPress={() => router.back()} />
    </>}>
      <TopBar title="Решение на сегодня" />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <ScoreBadge value={a.readiness} size={36} />
        <Txt v="body">{a.name}</Txt>
      </View>
      <Txt v="title" style={{ marginTop: 26 }}>Что делаем?</Txt>
      <View style={{ gap: 10 }} accessibilityRole="radiogroup">
        {DECISIONS.map((it) => {
          const on = it.key === d;
          return (
            <Pressable key={it.key} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setD(it.key)}
              style={[{ flexDirection: 'row', alignItems: 'center', padding: 16, borderRadius: 22, gap: 12 }, on ? { backgroundColor: P.inv } : glass(P)]}>
              <View style={{ flex: 1 }}>
                <Txt v="body" style={{ color: on ? P.onInv : P.ink }}>{it.title}</Txt>
                <Txt v="caption" style={{ color: on ? P.onInv : P.muted }}>{it.sub}</Txt>
              </View>
              <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: on ? 0 : 1.5, borderColor: P.inkSoft, backgroundColor: on ? P.onInv : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                {on ? <Icon name="check" size={14} color={P.inv} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      <Glass radius={22} style={{ padding: 16, gap: 6 }}>
        <Txt v="caption" tone="ink">Комментарий</Txt>
        <TextInput value={comment} onChangeText={setComment} multiline placeholder="Например: заменить беговую часть на велосипед" placeholderTextColor={P.muted}
          accessibilityLabel="Комментарий" style={[T.text, { color: P.ink, minHeight: 44, padding: 0, textAlignVertical: 'top' }]} />
      </Glass>
    </Screen>
  );
}
