/* A6: согласия. Их хранит сервер: без них он не принимает ни чек-ины, ни замеры. Утверждённого текста пока нет. */
import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Button, Glass, Icon, Screen, Spacer, StepHeader, Title, Toggle, TopBar, Txt } from '@/ui/kit';
import { FormError } from '@/ui/form';
import { usePalette } from '@/ui/theme';
import { consentsOf, giveConsents, useLink } from '@/data/link';
import type { Consents } from '@/data/server';
import { useSession } from '@/data/session';

const ROWS: [keyof Consents, string, string][] = [
  ['personal', 'Персональные данные', 'Имя и команда'],
  ['health', 'Данные о здоровье', 'Ответы чек-ина, пульс, HRV, SpO2, сон, ЭКГ'],
  ['adult', 'Мне есть 18 лет', 'Если нет — согласие даёт родитель'],
];

export default function Consent() {
  const P = usePalette();
  const s = useSession(), real = consentsOf(useLink().me);
  const [c, setC] = useState<Consents>(real);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  /* Родителя отмечает администратор — на экране health несовершеннолетнего может включиться само. */
  const parentWait = !c.adult && !real.health;
  const changed = ROWS.some(([k]) => c[k] !== real[k]);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const save = () => {
    setErr(''); setBusy(true);
    giveConsents(c).then((e) => { if (e) setErr(e); else if (s.onboarded) back(); else router.push('/onboarding/access'); }).finally(() => setBusy(false));
  };
  const ask = () => (s.onboarded && ((real.personal && !c.personal) || (real.health && !c.health))
    ? Alert.alert('Отозвать согласие?', 'Сервер сразу перестанет принимать ваши данные. Уже собранные удалит администратор команды.', [{ text: 'Отмена', style: 'cancel' }, { text: 'Отозвать', style: 'destructive', onPress: save }]) : save());
  return (
    <Screen footer={<>
      <FormError text={err} />
      <Txt v="caption" style={{ textAlign: 'center' }}>Не медицинское изделие · данные хранит сервер команды</Txt>
      {s.onboarded ? <Button title={busy ? 'Сохраняем…' : changed ? 'Сохранить' : 'Готово'} disabled={busy} onPress={changed ? ask : back} />
        : <Button title={busy ? 'Сохраняем…' : 'Принимаю'} disabled={!c.personal || !c.health || busy} onPress={save} />}</>}>
      {s.onboarded ? <TopBar title="Согласия" /> : <StepHeader step={2} total={5} />}
      <Spacer h={24} />
      <Title title={'Разрешите\nсбор данных'} />
      <Glass style={{ padding: 20, gap: 18 }}>
        {ROWS.map(([k, t, sub], i) => (
          <View key={k} style={{ gap: 18 }}>
            {i > 0 ? <View style={{ height: 1, backgroundColor: P.divider }} /> : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1, gap: 3 }}><Txt v="body">{t}</Txt><Txt v="caption">{sub}</Txt></View>
              <Toggle value={c[k]} onChange={(v) => setC((o) => ({ ...o, [k]: v }))} label={t} />
            </View>
          </View>
        ))}
      </Glass>
      {parentWait && c.personal ? <Txt v="text" tone="ink">Нет 18 лет? Передайте администратору команды письменное согласие родителя. Пока он его не отметит, чек-ины и замеры остаются на телефоне.</Txt> : null}
      {s.onboarded ? null : <Txt v="caption">Это черновик текста: приложение проверяют на вымышленной команде. Отозвать согласие можно в профиле.</Txt>}
      {s.onboarded ? <Pressable accessibilityRole="link" hitSlop={10} onPress={() => router.push('/onboarding/access')} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}>
        <Txt v="caption" tone="ink">Кто видит данные</Txt><Icon name="chev" size={14} />
      </Pressable> : null}
    </Screen>
  );
}
