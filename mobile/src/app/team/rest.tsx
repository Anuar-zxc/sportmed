/* D1b «Остальные · 15»: поиск и список готовых спортсменов. */
import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Glass, Icon, Screen, TopBar, Txt } from '@/ui/kit';
import { AthleteRow } from '@/ui/people';
import { usePalette } from '@/ui/theme';
import { T } from '@/ui/tokens';
import { ATHLETES, TEAM } from '@/data/team';

export default function Rest() {
  const P = usePalette();
  const [q, setQ] = useState('');
  const rest = ATHLETES.filter((a) => !a.flag && a.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <Screen gap={16}>
      <TopBar title="Команда" />
      <View style={{ gap: 2 }}>
        <Txt v="h2">Остальные · {TEAM.ready}</Txt>
        <Txt v="caption">Все готовы · данные за утро</Txt>
      </View>
      <Glass radius={24} style={{ height: 48, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Icon name="search" size={18} color={P.muted} />
        <TextInput value={q} onChangeText={setQ} placeholder="Поиск по имени" placeholderTextColor={P.muted} accessibilityLabel="Поиск по имени" style={[T.text, { flex: 1, color: P.ink, padding: 0 }]} />
      </Glass>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name="sort" size={16} color={P.muted} /><Txt v="caption">Сначала требуют внимания</Txt>
      </View>
      <Glass style={{ padding: 8 }}>
        {rest.map((a, i) => <AthleteRow key={a.id} a={a} last={i === rest.length - 1} onPress={() => router.push(`/athlete/${a.id}`)} />)}
        {!rest.length ? <Txt v="caption" style={{ padding: 16, textAlign: 'center' }}>Никого не нашли</Txt> : null}
      </Glass>
    </Screen>
  );
}
