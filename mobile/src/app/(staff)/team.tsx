/* D1 «Команда»: сначала те, кому нужно внимание. Что считается вниманием, зависит от роли. */
import { useState } from 'react';
import { Share, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Button, Glass, GradientCard, Icon, SampleNote, Screen, Segmented, Txt } from '@/ui/kit';
import { AthleteRow } from '@/ui/people';
import { usePalette } from '@/ui/theme';
import { T } from '@/ui/tokens';
import { flagsFor, levelOf, useTeam } from '@/data/team';
import { DEMO_CODE, ROLE_TITLES, teamTitle, useSession } from '@/data/session';

const HOT = { coach: 'внимание', doctor: 'к врачу', psychologist: 'поговорить', athlete: '' };

export default function Team() {
  const P = usePalette();
  const s = useSession();
  const [f, setF] = useState<'all' | 'hot' | 'none'>('all');
  const [q, setQ] = useState('');
  const all = useTeam().map((a) => ({ a, flags: flagsFor(a, s.role) })).sort((x, y) => levelOf(y.flags) - levelOf(x.flags));
  const hot = all.filter((x) => levelOf(x.flags) >= 2), none = all.filter((x) => x.a.score == null);
  const list = (f === 'hot' ? hot : f === 'none' ? none : all).filter((x) => x.a.name.toLowerCase().includes(q.trim().toLowerCase()));
  const ok = all.filter((x) => levelOf(x.flags) < 2 && x.a.score != null).length;
  const invite = () => Share.share({ message: `Вступайте в команду в SportMed.\nКод: ${DEMO_CODE.athlete}\nЕсли приложение уже стоит, откройте ссылку: sportmed://onboarding/code?code=${DEMO_CODE.athlete}` }).catch(() => undefined);
  return (
    <Screen padBottom={120} gap={18}>
      <View style={{ gap: 2 }}>
        <Txt v="caption">{ROLE_TITLES[s.role][0].toUpperCase() + ROLE_TITLES[s.role].slice(1)} · {all.length} спортсменов</Txt>
        <Txt v="h2">{teamTitle(s)}</Txt>
      </View>
      <SampleNote text="Команда-пример: свою увидите, когда подключим сервер. Спортсмен с этого телефона — настоящий" />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1, padding: 16, gap: 2, borderRadius: 24, backgroundColor: P.inv }}><Txt v="num36" style={{ color: P.onInv }}>{hot.length}</Txt><Txt v="caption" style={{ color: P.onInv }}>{HOT[s.role]}</Txt></View>
        <GradientCard metric="readiness" radius={24} style={{ flex: 1, padding: 16, gap: 2 }}><Txt v="num36">{ok}</Txt><Txt v="caption" white>в порядке</Txt></GradientCard>
        <Glass radius={24} style={{ flex: 1, padding: 16, gap: 2 }}><Txt v="num36" tone="ink">{none.length}</Txt><Txt v="caption">нет данных</Txt></Glass>
      </View>
      <Segmented items={[{ key: 'all', title: 'Все' }, { key: 'hot', title: 'Внимание' }, { key: 'none', title: 'Нет данных' }]} value={f} onChange={setF} />
      <Glass radius={24} style={{ height: 48, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Icon name="search" size={18} color={P.muted} />
        <TextInput value={q} onChangeText={setQ} placeholder="Поиск по имени" placeholderTextColor={P.muted} accessibilityLabel="Поиск по имени" style={[T.text, { flex: 1, color: P.ink, padding: 0 }]} />
      </Glass>
      <Glass style={{ padding: 8 }}>
        {list.map(({ a, flags }, i) => <AthleteRow key={a.id} a={a} flags={flags} last={i === list.length - 1} onPress={() => router.push(`/athlete/${a.id}`)} />)}
        {!list.length ? <Txt v="caption" style={{ padding: 16, textAlign: 'center' }}>Никого</Txt> : null}
      </Glass>
      <Button kind="secondary" icon="team" title="Пригласить спортсмена" onPress={invite} />
    </Screen>
  );
}
