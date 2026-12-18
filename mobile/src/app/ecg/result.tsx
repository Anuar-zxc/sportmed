/* B7: результат ЭКГ. HRV в мс — это RMSSD из ЭКГ браслета. Оценка ритма — алгоритм браслета,
 * не диагноз: показываем с этой пометкой и отправляем врачу. */
import { View } from 'react-native';
import { router } from 'expo-router';
import { useBand } from '@/band';
import type { EcgSummary } from '@/band/types';
import { Button, Glass, GradientCard, Icon, Screen, TopBar, Txt } from '@/ui/kit';
import { usePalette } from '@/ui/theme';
import { ON_GRADIENT, R } from '@/ui/tokens';
import { demo } from '@/data/demo';

const hhmm = (t: number) => new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

export default function EcgResult() {
  const P = usePalette();
  const band = useBand();
  const r = band.results.find((x) => x.kind === 'ecg') as EcgSummary | undefined;
  const v = r ? { time: hhmm(r.t), rmssd: r.rmssd, bpm: r.bpm ?? r.value, sdnn: r.sdnn, qt: r.qt, qrs: r.qrs, flagged: !!r.assessment?.rhythm?.length }
    : { ...demo.ecg, flagged: true };
  const count = 3; // замеров ЭКГ у спортсмена — придёт с сервера
  return (
    <Screen footer={<Button title="Готово" onPress={() => router.replace('/today')} />} gap={16}>
      <TopBar title={`Результат · ${v.time}`} />
      <GradientCard metric="hrv" radius={32} style={{ padding: 22, gap: 8 }}>
        <Txt v="body" white>HRV по ЭКГ</Txt>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
          <Txt v="num88">{v.rmssd ?? '—'}</Txt>
          <Txt v="body" white style={{ marginBottom: 10 }}>мс</Txt>
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }} accessibilityLabel={`${count} из 7 замеров до вашей нормы`}>
          {Array.from({ length: 7 }, (_, i) => <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i < count ? ON_GRADIENT.text : ON_GRADIENT.strong }} />)}
        </View>
        <Txt v="caption" white style={{ opacity: 0.85 }}>{count} из 7 замеров до вашей нормы</Txt>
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
        <Txt v="caption">QT {v.qt ?? '—'} · QRS {v.qrs ?? '—'}</Txt>
      </Glass>
      {v.flagged ? (
        <Glass radius={24} style={{ padding: 18, gap: 8, borderColor: P.ink, borderWidth: 1.5 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Icon name="warn" size={18} /><Txt v="body">Это не диагноз</Txt></View>
          <Txt v="text" tone="ink">Браслет отметил возможное отклонение ритма, степень лёгкая. Результат отправлен врачу.</Txt>
        </Glass>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Icon name="info" size={16} color={P.muted} />
        <Txt v="caption" style={{ flex: 1 }}>Боль в груди, перебои, головокружение или обморок — сразу к врачу</Txt>
      </View>
    </Screen>
  );
}
