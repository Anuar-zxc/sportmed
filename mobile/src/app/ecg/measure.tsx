/* B6 и B6.1–B6.5: замер ЭКГ и его проблемы. Без браслета замера нет: показываем «Нет браслета».
 * Демонстрация идёт только в веб-просмотре и Expo Go (PREVIEW). */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Band, PREVIEW, useBand } from '@/band';
import { saveEcg } from '@/data/bandLog';
import { updateMorning } from '@/data/checkin';
import type { EcgSummary } from '@/band/types';
import { Button, Glass, Icon, Screen, Spacer, TopBar, Txt } from '@/ui/kit';
import { Glow, ProgressRing } from '@/ui/visuals';
import { usePalette } from '@/ui/theme';
import { ECG_PROBLEMS, problemFromHint, type EcgProblem } from '@/data/ecg';

export default function EcgMeasure() {
  const P = usePalette();
  const band = useBand();
  const params = useLocalSearchParams<{ state?: EcgProblem; p?: string }>();
  const frozen = params.p ? Number(params.p) / 100 : null; // для проверки макета: ?p=64
  const live = band.status === 'connected';
  const [demoPct, setDemoPct] = useState(frozen ?? 0.02);
  const started = useRef(0);
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (params.state || frozen != null) return;
    if (live) {
      started.current = Date.now();
      Band.measure('ecg').catch(() => undefined);
      return () => { if (Band.state().measuring) Band.stop(); };
    }
    if (!PREVIEW) return;
    const t = setInterval(() => setDemoPct((p) => Math.min(1, p + 0.04)), 300);
    return () => clearInterval(t);
  }, [live, run, params.state, frozen]);

  // замер закончился — показываем итог
  useEffect(() => {
    if (params.state || frozen != null) return;
    if (live && !band.measuring && started.current) {
      const r = band.results[0];
      if (r && r.kind === 'ecg' && r.t >= started.current) { saveEcg(r as EcgSummary); router.replace('/ecg/result'); }
    }
    if (PREVIEW && !live && demoPct >= 1) { updateMorning({ ecgAt: Date.now() }); router.replace('/ecg/result?sample=1'); }
  }, [band.measuring, band.results, live, demoPct, params.state, frozen]);

  const problem: EcgProblem | null = params.state ?? (live ? problemFromHint(band.hint) : PREVIEW ? null : 'offline');
  const progress = live ? (band.measuring?.progress ?? 0) / 100 : demoPct;
  const bpm = live ? band.live : 72;

  if (problem) {
    const pr = ECG_PROBLEMS[problem];
    return (
      <View style={{ flex: 1, backgroundColor: P.bg }}>
        <Screen footer={<Button kind="secondary" title={pr.action} onPress={() => (problem === 'offline' ? router.push('/onboarding/pair') : pr.action === 'Понятно' ? router.back() : setRun(run + 1))} />}>
          <Glow metric="ecg" size={380} opacity={0.15} style={{ top: 170, left: 5 }} />
          <TopBar title="ЭКГ и HRV" />
          <Spacer />
          <ProgressRing progress={null}>
            <View style={{ alignItems: 'center', gap: 10 }}>
              <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: P.inv, alignItems: 'center', justifyContent: 'center' }}><Icon name={pr.icon} size={28} color={P.onInv} /></View>
              <Txt v="h2">{pr.title}</Txt>
            </View>
          </ProgressRing>
          <Glass radius={20} style={{ paddingVertical: 14, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: P.inv, alignItems: 'center', justifyContent: 'center' }}><Icon name="warn" size={14} color={P.onInv} /></View>
            <Txt v="body" style={{ flex: 1 }}>{pr.hint}</Txt>
          </Glass>
          <Spacer />
        </Screen>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: P.bg }}>
      <Screen footer={<Button kind="secondary" title="Остановить" onPress={() => { if (live) Band.stop(); router.back(); }} />}>
        <Glow metric="ecg" size={380} opacity={0.35} style={{ top: 170, left: 5 }} />
        <TopBar title="ЭКГ и HRV" />
        <Spacer />
        <ProgressRing progress={progress}>
          <View style={{ alignItems: 'center', gap: 6 }} accessibilityLabel={`Готово ${Math.round(progress * 100)} процентов`}>
            <Txt v="num56">{Math.round(progress * 100)}%</Txt>
            {bpm ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Icon name="heart" size={14} color={P.heart} /><Txt v="caption" tone="ink">{bpm} уд/мин</Txt></View> : null}
          </View>
        </ProgressRing>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: P.inv, alignItems: 'center', justifyContent: 'center' }}><Icon name="check" size={14} color={P.onInv} /></View>
          <Txt v="body">{live && !band.live ? 'Прижмите палец к металлу' : 'Есть контакт — не двигайтесь'}</Txt>
        </View>
        <Spacer />
      </Screen>
    </View>
  );
}
