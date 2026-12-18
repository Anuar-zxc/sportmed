/* D1 «Команда»: кто готов, кому нужно внимание, у кого нет данных. */
import { Image, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Glass, GradientCard, Icon, Screen, Txt } from '@/ui/kit';
import { AthleteRow } from '@/ui/people';
import { usePalette } from '@/ui/theme';
import { ATHLETES, TEAM } from '@/data/team';

export default function Team() {
  const P = usePalette();
  const attention = ATHLETES.filter((a) => a.flag);
  return (
    <Screen padBottom={120} gap={20}>
      <View style={{ gap: 2 }}>
        <Txt v="h2">{TEAM.name}</Txt>
        <Txt v="caption">Сегодня · {TEAM.total} спортсменов</Txt>
      </View>
      <Image source={require('../../../assets/photos/team.jpg')} style={{ width: '100%', height: 112, borderRadius: 28 }} resizeMode="cover" accessibilityIgnoresInvertColors />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <GradientCard metric="readiness" radius={24} style={{ flex: 1, padding: 16, gap: 2 }}>
          <Txt v="num36">{TEAM.ready}</Txt><Txt v="caption" white>готовы</Txt>
        </GradientCard>
        <View style={{ flex: 1, padding: 16, gap: 2, borderRadius: 24, backgroundColor: P.inv }}>
          <Txt v="num36" style={{ color: P.onInv }}>{TEAM.attention}</Txt><Txt v="caption" style={{ color: P.onInv }}>внимание</Txt>
        </View>
        <Glass radius={24} style={{ flex: 1, padding: 16, gap: 2 }}>
          <Txt v="num36" tone="ink">{TEAM.noData}</Txt><Txt v="caption">нет данных</Txt>
        </Glass>
      </View>
      <Txt v="body">Нужно внимание</Txt>
      <Glass style={{ padding: 8 }}>
        {attention.map((a, i) => <AthleteRow key={a.id} a={a} attention last={i === attention.length - 1} onPress={() => router.push(`/athlete/${a.id}`)} />)}
      </Glass>
      <Pressable accessibilityRole="button" onPress={() => router.push('/team/rest')}>
        <Glass radius={24} style={{ padding: 18, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Txt v="body" style={{ flex: 1 }}>Остальные · {TEAM.ready} готовы</Txt>
          <Icon name="chev" size={18} />
        </Glass>
      </Pressable>
    </Screen>
  );
}
