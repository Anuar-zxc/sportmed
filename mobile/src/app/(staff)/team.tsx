/* D1 «Команда»: сначала те, кому нужно внимание. Статус считается так же, как в кабинете на сайте. */
import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Button, Glass, GradientCard, Icon, Screen, Segmented, Txt } from '@/ui/kit';
import { AthleteRow } from '@/ui/people';
import { SyncNote } from '@/ui/SyncNote';
import { usePalette } from '@/ui/theme';
import { T } from '@/ui/tokens';
import { flagsFor, isHot, noData, useTeam } from '@/data/team';
import { hhmm } from '@/data/dates';
import { sync, useLink } from '@/data/link';
import { ROLE_TITLES, teamTitle, useSession } from '@/data/session';

const HEAT = { attention: 3, recovery: 2, nocheckin: 1, nodata: 1, ready: 0 };

export default function Team() {
  const P = usePalette();
  const s = useSession(), team = useTeam(), { at, offline } = useLink();
  const [f, setF] = useState<'all' | 'hot' | 'none'>('all');
  const [q, setQ] = useState('');
  const all = (team ?? []).map((a) => { const flags = flagsFor(a, s.role); return { a, flags, hot: isHot(a, flags) }; })
    .sort((x, y) => Number(y.hot) - Number(x.hot) || HEAT[y.a.now.status] - HEAT[x.a.now.status] || (y.flags[0]?.level ?? 0) - (x.flags[0]?.level ?? 0) || x.a.name.localeCompare(y.a.name));
  const hot = all.filter((x) => x.hot), none = all.filter((x) => noData(x.a));
  const list = (f === 'hot' ? hot : f === 'none' ? none : all).filter((x) => x.a.name.toLowerCase().includes(q.trim().toLowerCase()));
  const ok = all.filter((x) => !x.hot && !noData(x.a)).length;
  const role = ROLE_TITLES[s.role];
  return (
    <Screen padBottom={120} gap={18}>
      <View style={{ gap: 2 }}>
        <Txt v="caption">{role[0].toUpperCase() + role.slice(1)}{team ? ` · спортсменов: ${team.length}` : ''}{at && !offline ? ` · обновлено в ${hhmm(at)}` : ''}</Txt>
        <Txt v="h2">{teamTitle(s)}</Txt>
      </View>
      <SyncNote staff />
      {!team ? (
        <Glass style={{ padding: 28, gap: 14, alignItems: 'center' }}>
          <Icon name="team" size={32} />
          <Txt v="text" style={{ textAlign: 'center' }}>{offline ? 'Данные команды хранятся на сервере. Появятся, когда будет связь' : 'Загружаем команду…'}</Txt>
          {offline ? <Button kind="secondary" title="Повторить" onPress={() => { sync(); }} style={{ alignSelf: 'stretch' }} /> : null}
        </Glass>
      ) : (
        <>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1, padding: 16, gap: 2, borderRadius: 24, backgroundColor: P.inv }}><Txt v="num36" style={{ color: P.onInv }}>{hot.length}</Txt><Txt v="caption" style={{ color: P.onInv }}>внимание</Txt></View>
            <GradientCard metric="readiness" radius={24} style={{ flex: 1, padding: 16, gap: 2 }}><Txt v="num36">{ok}</Txt><Txt v="caption" white>в порядке</Txt></GradientCard>
            <Glass radius={24} style={{ flex: 1, padding: 16, gap: 2 }}><Txt v="num36" tone="ink">{none.length}</Txt><Txt v="caption">без чек-ина</Txt></Glass>
          </View>
          <Segmented items={[{ key: 'all', title: 'Все' }, { key: 'hot', title: 'Внимание' }, { key: 'none', title: 'Без чек-ина' }]} value={f} onChange={setF} />
          <Glass radius={24} style={{ height: 48, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Icon name="search" size={18} color={P.muted} />
            <TextInput value={q} onChangeText={setQ} placeholder="Поиск по имени" placeholderTextColor={P.muted} accessibilityLabel="Поиск по имени" style={[T.text, { flex: 1, color: P.ink, padding: 0 }]} />
          </Glass>
          <Glass style={{ padding: 8 }}>
            {list.map(({ a, flags, hot: h }, i) => <AthleteRow key={a.id} a={a} flags={flags} hot={h} last={i === list.length - 1} onPress={() => router.push(`/athlete/${a.id}`)} />)}
            {!list.length ? <Txt v="caption" style={{ padding: 16, textAlign: 'center' }}>{team.length ? 'Никого' : 'В команде пока никого. Состав добавляют в кабинете на сайте'}</Txt> : null}
          </Glass>
          <Txt v="caption">Код для входа спортсмену выдают в кабинете на сайте: «Настройки» → «Вход в приложение».</Txt>
        </>
      )}
    </Screen>
  );
}
