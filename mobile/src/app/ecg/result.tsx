/* B7: результат ЭКГ. HRV в мс — это RMSSD из ЭКГ браслета. Оценка ритма — алгоритм браслета,
 * не диагноз: показываем с этой пометкой. Данные-пример — только по ?sample=1 и с подписью. */
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { bandLog } from '@/data/bandLog';
import { rhythmText } from '@/data/ecg';
import { consentsOf, useLink } from '@/data/link';
import { Button, Chip, Glass, GradientCard, Icon, Screen, Spacer, TopBar, Txt } from '@/ui/kit';
import { usePalette } from '@/ui/theme';
import { ON_GRADIENT, R } from '@/ui/tokens';
import { demo } from '@/data/demo';
import { hhmm } from '@/data/dates';

export default function EcgResult() {
  const P = usePalette();
  const log = bandLog.use();
  const { me } = useLink(), c = consentsOf(me);
  const sample = useLocalSearchParams<{ sample?: string }>().sample === '1';
  const r = sample ? undefined : log.ecg.at(0);
  if (!r && !sample) {
    return (
      <Screen footer={<Button title="Снять ЭКГ" onPress={() => router.replace('/ecg')} />}>
        <TopBar title="ЭКГ и HRV" />
        <Spacer />
        <View style={{ alignItems: 'center', gap: 12 }}>
          <Icon name="pulse" size={36} />
          <Txt v="h2" style={{ textAlign: 'center' }}>Замеров пока нет</Txt>
          <Txt v="text" style={{ textAlign: 'center' }}>Подключите браслет и снимите ЭКГ — результат появится здесь</Txt>
        </View>
        <Spacer />
      </Screen>
    );
  }
  const v = r ? { time: hhmm(r.t), rmssd: r.rmssd, bpm: r.bpm ?? r.value, sdnn: r.sdnn, qt: r.qt, qrs: r.qrs, rhythm: rhythmText(r.assessment) }
    : { ...demo.ecg, rhythm: 'степень лёгкая' };
  const count = sample ? 3 : Math.min(7, log.ecg.length);
  return (
    <Screen footer={<Button title="Готово" onPress={() => (sample && router.canGoBack() ? router.back() : router.replace('/'))} />} gap={16}>
      <TopBar title={`Результат · ${v.time}`} />
      {sample ? <Chip title="Пример — не настоящий замер" /> : null}
      <GradientCard metric="hrv" radius={32} style={{ padding: 22, gap: 8 }}>
        <Txt v="body" white>HRV по ЭКГ</Txt>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
          <Txt v="num88">{v.rmssd ?? '—'}</Txt>
          <Txt v="body" white style={{ marginBottom: 10 }}>мс</Txt>
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }} accessibilityLabel={`${count} из 7 замеров до вашей нормы`}>
          {Array.from({ length: 7 }, (_, i) => <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i < count ? ON_GRADIENT.text : ON_GRADIENT.strong }} />)}
        </View>
        <Txt v="caption" white style={{ opacity: 0.85 }}>{count < 7 ? `${count} из 7 замеров до вашей нормы` : 'Замеров хватает для вашей нормы'}</Txt>
      </GradientCard>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <GradientCard metric="pulse" radius={R.card} style={{ flex: 1, padding: 14, gap: 2 }}>
          <Txt v="caption" white>Пульс</Txt>
          <Txt v="num22" white>{v.bpm} <Txt v="caption" white>уд/мин</Txt></Txt>
        </GradientCard>
        <GradientCard metric="hrv" radius={R.card} style={{ flex: 1, padding: 14, gap: 2 }}>
          <Txt v="caption" white>SDNN</Txt>
          <Txt v="num22" white>{v.sdnn ?? '—'} <Txt v="caption" white>мс</Txt></Txt>
        </GradientCard>
      </View>
      <Glass radius={R.card} style={{ paddingHorizontal: 18, height: 50, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name="lock" size={16} />
        <Txt v="body" style={{ flex: 1 }}>Для врача</Txt>
        <Txt v="caption">QT {v.qt || '—'} · QRS {v.qrs || '—'}</Txt>
      </Glass>
      {sample ? null : <Txt v="caption">{!log.dirty ? 'Результат отправлен врачу и тренеру' : c.personal && c.health ? 'Отправим врачу и тренеру, как только будет связь' : 'Результат только на этом телефоне: сбор данных не разрешён'}</Txt>}
      {v.rhythm ? (
        <Glass radius={24} style={{ padding: 18, gap: 8, borderColor: P.ink, borderWidth: 1.5 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Icon name="warn" size={18} /><Txt v="body">Это не диагноз</Txt></View>
          <Txt v="text" tone="ink">{`Браслет отметил возможное отклонение ритма, ${v.rhythm}. Данные могут быть неточными. Покажите результат врачу команды.`}</Txt>
        </Glass>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Icon name="info" size={16} color={P.muted} />
        <Txt v="caption" style={{ flex: 1 }}>Боль в груди, перебои, головокружение или обморок — сразу к врачу</Txt>
      </View>
    </Screen>
  );
}
