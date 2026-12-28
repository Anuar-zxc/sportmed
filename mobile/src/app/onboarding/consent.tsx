/* A6: согласия на сбор данных. */
import { Linking, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Button, Glass, Icon, Screen, Spacer, StepHeader, Title, Toggle, TopBar, Txt } from '@/ui/kit';
import { usePalette } from '@/ui/theme';
import { ageOk, updateSession, useSession } from '@/data/session';

const FULL_TEXT = 'https://sportmed-eight.vercel.app/consent';

export default function Consent() {
  const P = usePalette();
  const s = useSession();
  const c = s.consents;
  const set = (k: keyof typeof c) => (v: boolean) => updateSession({ consents: { ...c, [k]: v } });
  const rows: [keyof typeof c, string, string][] = [
    ['personal', 'Персональные данные', 'Имя, команда, контакты'],
    ['health', 'Данные о здоровье', 'Пульс, HRV, SpO2, сон, ЭКГ'],
    ['adult', 'Мне есть 18 лет', 'Иначе — согласие родителя'],
    ...(c.adult ? [] : [['parent', 'Родитель согласен', 'Письменное согласие передано в команду'] as [keyof typeof c, string, string]]),
  ];
  const ready = c.personal && c.health && ageOk(c);
  return (
    <Screen footer={<><Txt v="caption" style={{ textAlign: 'center' }}>Не медицинское изделие · сейчас данные хранятся только на этом телефоне</Txt>
      {s.onboarded ? <Button title="Готово" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        : <Button title="Принимаю" disabled={!ready} onPress={() => router.push('/onboarding/access')} />}</>}>
      {s.onboarded ? <TopBar title="Согласия" /> : <StepHeader step={2} total={5} />}
      <Spacer h={32} />
      <Title title={'Разрешите\nсбор данных'} />
      <Glass style={{ padding: 20, gap: 18 }}>
        {rows.map(([k, t, sub], i) => (
          <View key={k} style={{ gap: 18 }}>
            {i > 0 ? <View style={{ height: 1, backgroundColor: P.divider }} /> : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1, gap: 3 }}><Txt v="body">{t}</Txt><Txt v="caption">{sub}</Txt></View>
              <Toggle value={!!c[k]} onChange={set(k)} label={t} />
            </View>
          </View>
        ))}
      </Glass>
      <Pressable accessibilityRole="link" hitSlop={10} onPress={() => Linking.openURL(FULL_TEXT).catch(() => undefined)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: -6, alignSelf: 'flex-start' }}>
        <Txt v="caption" tone="ink">Читать полностью</Txt><Icon name="chev" size={14} />
      </Pressable>
    </Screen>
  );
}
