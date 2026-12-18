/* A6: согласия на сбор данных. */
import { View } from 'react-native';
import { router } from 'expo-router';
import { Button, Glass, Icon, Screen, Spacer, StepHeader, Title, Toggle, Txt } from '@/ui/kit';
import { usePalette } from '@/ui/theme';
import { updateSession, useSession } from '@/data/session';

export default function Consent() {
  const P = usePalette();
  const s = useSession();
  const c = s.consents;
  const set = (k: keyof typeof c) => (v: boolean) => updateSession({ consents: { ...c, [k]: v } });
  const rows: [keyof typeof c, string, string][] = [
    ['personal', 'Персональные данные', 'Имя, команда, контакты'],
    ['health', 'Данные о здоровье', 'Пульс, HRV, SpO2, сон, ЭКГ'],
    ['adult', 'Мне есть 18 лет', 'Иначе — согласие родителя'],
  ];
  return (
    <Screen footer={<><Txt v="caption" style={{ textAlign: 'center' }}>Не медицинское изделие · данные хранятся в Казахстане</Txt>
      <Button title="Принимаю" disabled={!c.personal || !c.health} onPress={() => router.push('/onboarding/access')} /></>}>
      <StepHeader step={2} total={5} />
      <Spacer h={32} />
      <Title title={'Разрешите\nсбор данных'} />
      <Glass style={{ padding: 20, gap: 18 }}>
        {rows.map(([k, t, sub], i) => (
          <View key={k} style={{ gap: 18 }}>
            {i > 0 ? <View style={{ height: 1, backgroundColor: P.divider }} /> : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1, gap: 3 }}><Txt v="body">{t}</Txt><Txt v="caption">{sub}</Txt></View>
              <Toggle value={c[k]} onChange={set(k)} label={t} />
            </View>
          </View>
        ))}
      </Glass>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: -6 }}>
        <Txt v="caption" tone="ink">Читать полностью</Txt><Icon name="chev" size={14} />
      </View>
    </Screen>
  );
}
