/* D2 «Сводка» и D3 «Для врача» по спортсмену. Вкладку «Для врача» открывает только врач:
 * в ней ЭКГ и анализ браслета — с пометкой «не диагноз». */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, Chip, Glass, GradientCard, Icon, Screen, TopBar, Txt, glass } from '@/ui/kit';
import { GradientChart } from '@/ui/charts';
import { usePalette } from '@/ui/theme';
import { ON_GRADIENT, R } from '@/ui/tokens';
import { ATHLETES, ATHLETE_DETAIL as D } from '@/data/team';
import { useSession } from '@/data/session';
import { demo } from '@/data/demo';

function Tabs({ tab, setTab, locked }: { tab: 'sum' | 'doc'; setTab: (t: 'sum' | 'doc') => void; locked: boolean }) {
  const P = usePalette();
  const item = (k: 'sum' | 'doc', title: string) => {
    const on = tab === k;
    return (
      <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: on, disabled: k === 'doc' && locked }} onPress={() => setTab(k)}
        style={{ flex: 1, height: 40, borderRadius: 20, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? P.inv : 'transparent' }}>
        {k === 'doc' ? <Icon name="lock" size={14} color={on ? P.onInv : P.muted} /> : null}
        <Txt v="caption" style={{ color: on ? P.onInv : P.muted }}>{title}</Txt>
      </Pressable>
    );
  };
  return <View style={[glass(P), { flexDirection: 'row', padding: 4, gap: 4, borderRadius: 999 }]} accessibilityRole="tablist">{item('sum', 'Сводка')}{item('doc', 'Для врача')}</View>;
}

export default function AthleteCard() {
  const P = usePalette();
  const s = useSession();
  const { id, tab: tab0 } = useLocalSearchParams<{ id: string; tab?: string }>();
  const a = ATHLETES.find((x) => x.id === id) ?? ATHLETES[0];
  const [tab, setTab] = useState<'sum' | 'doc'>(tab0 === 'doctor' ? 'doc' : 'sum');
  const doctor = s.role === 'doctor';
  const readiness = a.readiness ?? D.readiness;

  const summary = (
    <>
      <GradientCard metric="readiness" radius={32} style={{ padding: 18, gap: 8 }}>
        <Txt v="body" white>Готовность сегодня</Txt>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}><Txt v="num88">{readiness}</Txt><Txt v="body" white style={{ marginBottom: 8 }}>/100</Txt></View>
        <Chip kind="attention" title={readiness < 60 ? D.note : 'В норме'} />
      </GradientCard>
      <Txt v="body">Почему</Txt>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {D.why.map((w) => (
          <GradientCard key={w.label} metric={w.metric} radius={R.card} style={{ flex: 1, height: 110, padding: 14, justifyContent: 'space-between' }}>
            <Icon name={w.icon} size={18} color={ON_GRADIENT.text} />
            <View><Txt v="num22" white style={{ fontSize: 18, lineHeight: 22 }}>{w.value}</Txt><Txt v="caption" white>{w.label}</Txt></View>
          </GradientCard>
        ))}
      </View>
      <Glass radius={24} style={{ padding: 16, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1 }}><Txt v="caption">Риск травмы · 7 дней</Txt><Txt v="body">{D.risk}</Txt></View>
        <Chip title="оценка модели" />
      </Glass>
      <Txt v="body">Ночь и утро</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {D.night.map(([k, v]) => (
          <Glass key={k} radius={22} style={{ width: '47.5%', flexGrow: 1, padding: 14 }}>
            <Txt v="caption">{k}</Txt><Txt v="body">{v}</Txt>
          </Glass>
        ))}
      </View>
    </>
  );

  const forDoctor = doctor ? (
    <>
      <GradientCard metric="ecg" radius={32} style={{ padding: 18, gap: 14 }}>
        <Txt v="body" white>ЭКГ · {D.ecg.when}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 }}>
          {([['ЧСС', D.ecg.hr], ['QT', D.ecg.qt], ['QRS', D.ecg.qrs], ['RMSSD', D.ecg.rmssd], ['SDNN', D.ecg.sdnn]] as [string, number][]).map(([k, v]) => (
            <View key={k} style={{ width: '33%' }}><Txt v="caption" white>{k}</Txt><Txt v="num22" white>{v}</Txt></View>
          ))}
        </View>
      </GradientCard>
      <Glass radius={24} style={{ padding: 16, gap: 6, borderColor: P.ink, borderWidth: 1.5 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Icon name="warn" size={18} /><Txt v="body">Анализ браслета — не диагноз</Txt></View>
        <Txt v="caption" tone="ink">{D.ecg.assessment}</Txt>
      </Glass>
      <GradientCard metric="pulse" radius={28} style={{ padding: 16, gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Txt v="body" white style={{ flex: 1 }}>Пульс покоя · 7 дней</Txt>
          <Chip kind="attention" title="растёт 4 дня" />
        </View>
        <GradientChart values={D.pulse7} days={demo.days} norm={[55, 59]} height={70} />
      </GradientCard>
    </>
  ) : (
    <Glass radius={24} style={{ padding: 20, gap: 8, alignItems: 'center' }}>
      <Icon name="lock" size={24} />
      <Txt v="body" style={{ textAlign: 'center' }}>Видит только врач команды</Txt>
      <Txt v="caption" style={{ textAlign: 'center' }}>ЭКГ и анализ браслета открыты врачу. Тренер видит готовность и нагрузку.</Txt>
    </Glass>
  );

  return (
    <Screen gap={16} footer={tab === 'sum'
      ? <Button title="Принять решение" onPress={() => router.push(`/decision/${a.id}`)} />
      : doctor ? <Button kind="secondary" title="Открыть запись ЭКГ" onPress={() => router.push('/ecg/result')} /> : undefined}>
      <TopBar title={a.name} />
      <Tabs tab={tab} setTab={setTab} locked={!doctor} />
      {tab === 'sum' ? summary : forDoctor}
    </Screen>
  );
}
