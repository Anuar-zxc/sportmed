/* Что с отправкой: согласие, связь, отказ сервера. Молчим, если всё в порядке. */
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Glass, Icon, Txt } from './kit';
import { hhmm } from '@/data/dates';
import { consentsOf, sync, useLink } from '@/data/link';

export function SyncNote({ staff }: { staff?: boolean }) {
  const l = useLink(), c = consentsOf(l.me);
  let title = '', text = '', href: string | null = null;
  if (!staff && l.me && !(c.personal && c.health)) {
    title = 'Данные не отправляются';
    text = c.personal && !c.adult ? 'Нужно согласие родителя. Передайте его администратору команды' : 'Разрешите сбор данных в разделе «Согласия»';
    href = '/onboarding/consent';
  } else if (l.problem) { title = 'Сервер не принял данные'; text = l.problem; if (staff) title = 'Не удалось обновить'; }
  else if (l.offline) { title = 'Нет связи с сервером'; text = l.at ? `Показаны данные на ${hhmm(l.at)}` : staff ? 'Проверьте интернет и нажмите, чтобы повторить' : 'Записи сохранены на телефоне и уйдут позже'; }
  if (!title) return null;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}. ${text}`} onPress={() => (href ? router.push(href as never) : sync())}>
      <Glass radius={22} style={{ padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Icon name={href || l.problem ? 'warn' : 'sync'} size={18} />
        <View style={{ flex: 1, gap: 2 }}><Txt v="small">{title}</Txt><Txt v="caption">{text}</Txt></View>
        <Icon name="chev" size={14} />
      </Glass>
    </Pressable>
  );
}
