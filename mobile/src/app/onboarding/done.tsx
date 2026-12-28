/* A10: всё готово — забираем историю, которую браслет записал за 3 дня. */
import { useEffect } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { Band, PREVIEW, useBand } from '@/band';
import { Button, Icon, Screen, Spacer, Txt } from '@/ui/kit';
import { MetricFill } from '@/ui/MetricFill';
import { usePalette } from '@/ui/theme';
import { ON_GRADIENT } from '@/ui/tokens';
import { isStaff, updateSession, useSession } from '@/data/session';

export default function Done() {
  const P = usePalette();
  const s = useSession();
  const band = useBand();
  useEffect(() => {
    if (band.status === 'connected' && !band.history) Band.readHistory().catch(() => undefined);
  }, [band.status, band.history]);
  const h = band.history;
  const total = h?.total ?? 3;
  const day = h?.status === 'done' ? total : h?.status === 'reading' ? Math.min((h.day ?? 0) + 1, total) : PREVIEW ? 2 : 0;
  const staff = isStaff(s.role);
  const reading = PREVIEW || band.status === 'connected';
  const finish = () => { updateSession({ onboarded: true }); router.replace('/'); };
  return (
    <Screen footer={<Button title="На главную" onPress={finish} />}>
      <Spacer />
      <View style={{ alignItems: 'center', gap: 16 }}>
        <View style={{ width: 120, height: 120, borderRadius: 60, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', boxShadow: P.shadowLift }}>
          <MetricFill metric="readiness" radius={60} />
          <Icon name="check" size={52} color={ON_GRADIENT.text} />
        </View>
        <Txt v="title" style={{ textAlign: 'center' }}>Всё готово</Txt>
        {staff ? <Txt v="text" style={{ textAlign: 'center' }}>Команда и сигналы — на главной</Txt>
          : !reading ? <Txt v="text" style={{ textAlign: 'center' }}>{'Браслет ещё не подключён.\nЭто можно сделать на вкладке «Браслет»'}</Txt> : (
          <>
            <Txt v="text" style={{ textAlign: 'center' }}>{'Забираем данные, которые браслет\nзаписал за 3 дня'}</Txt>
            <View style={{ width: 210, height: 4, borderRadius: 2, backgroundColor: P.track, marginTop: 8, overflow: 'hidden' }}>
              <View style={{ width: `${(day / total) * 100}%`, height: 4, backgroundColor: P.inv }} />
            </View>
            <Txt v="caption">{h?.status === 'done' ? 'готово' : `день ${day} из ${total}`}</Txt>
          </>
        )}
      </View>
      <Spacer />
    </Screen>
  );
}
