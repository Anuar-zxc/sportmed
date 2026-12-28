/* Замер по кнопке: пульс (90 с) или кислород (70 с). Только с подключённым браслетом. */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Band, useBand } from '@/band';
import { saveSpot } from '@/data/bandLog';
import { Button, Icon, Screen, Spacer, TopBar, Txt } from '@/ui/kit';
import { ProgressRing } from '@/ui/visuals';

const INFO = { hr: { title: 'Пульс', unit: 'уд/мин', metric: 'pulse' }, spo2: { title: 'Кислород, SpO2', unit: '%', metric: 'spo2' } } as const;

export default function Measure() {
  const { kind: k } = useLocalSearchParams<{ kind: string }>();
  const kind = k === 'spo2' ? 'spo2' : 'hr';
  const info = INFO[kind];
  const band = useBand();
  const live = band.status === 'connected';
  const [run, setRun] = useState(0);
  const [result, setResult] = useState<number | null>(null);
  const [failed, setFailed] = useState('');
  const alive = useRef(true);
  useEffect(() => {
    if (!live) return;
    alive.current = true;
    Band.measure(kind).then((r) => {
      if (!alive.current) return;
      const v = (r as { value?: number } | null)?.value;
      if (v) { saveSpot({ kind, value: v, t: Date.now() }); setResult(v); } else setFailed(Band.state().hint || 'Браслет не прислал значений');
    }).catch((e: Error) => { if (alive.current) setFailed(e.message); });
    return () => { alive.current = false; if (Band.state().measuring?.kind === kind) Band.stop(); };
  }, [live, kind, run]);
  const again = () => { setResult(null); setFailed(''); setRun(run + 1); };
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const busy = live && result == null && !failed;
  return (
    <Screen footer={!live ? <Button title="Подключить браслет" onPress={() => router.push('/onboarding/pair')} /> : busy ? <Button kind="secondary" title="Остановить" onPress={back} />
      : <><Button title="Готово" onPress={back} /><Button kind="secondary" title="Измерить ещё раз" onPress={again} /></>}>
      <TopBar title={info.title} />
      <Spacer />
      <ProgressRing metric={info.metric} progress={!live || failed ? null : result != null ? 1 : (band.measuring?.progress ?? 0) / 100}>
        <View style={{ alignItems: 'center', gap: 6 }}>
          {!live || failed ? <Icon name={live ? 'warn' : 'bluetooth'} size={40} /> : <Txt v="num56">{result ?? band.live ?? '—'}</Txt>}
          <Txt v="caption" tone="ink">{!live ? 'Нет браслета' : failed ? 'Не получилось' : info.unit}</Txt>
        </View>
      </ProgressRing>
      <Txt v="text" style={{ textAlign: 'center' }}>{!live ? 'Подключите браслет, чтобы измерить' : failed || (result != null ? 'Сохранено' : band.hint || 'Сидите спокойно, рука на столе')}</Txt>
      <Spacer />
    </Screen>
  );
}
