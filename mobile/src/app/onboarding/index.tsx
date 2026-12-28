/* A1–A3: три экрана интро — по одной мысли на экран. */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Button, Chip, GradientCard, Screen, Spacer, Title, Txt } from '@/ui/kit';
import { Dots, Glow, PhotoHeader } from '@/ui/visuals';
import { R } from '@/ui/tokens';
import { demo } from '@/data/demo';
import { authReady } from '@/data/auth';

/* Вход по телефону, почте и Google ждёт поддержки на сервере команды; пока входят по коду. */
const ENTER = authReady ? '/auth' as const : '/onboarding/code' as const;

const SLIDES = [
  { title: 'Восстановление\nпод контролем', sub: 'Браслет круглосуточно следит за пульсом, сном и HRV', photo: require('../../../assets/photos/intro-run.jpg') },
  { title: 'Утром — один ответ', sub: 'Можно ли сегодня тренироваться и в каком режиме', photo: null },
  { title: 'Врач и тренер\nрядом', sub: 'Видят сигналы и помогают вовремя. Это подсказки, а не диагноз', photo: require('../../../assets/photos/intro-doctor.jpg') },
];

export default function Intro() {
  const [i, setI] = useState(0);
  const slide = SLIDES[i];
  const last = i === SLIDES.length - 1;
  return (
    <View style={{ flex: 1 }}>
      <Screen scroll={false} footer={<View style={{ gap: 6 }}>
        <Button title={last ? 'Начать' : 'Далее'} onPress={() => (last ? router.push(ENTER) : setI(i + 1))} />
        <Pressable accessibilityRole="button" disabled={last} onPress={() => router.push(ENTER)} style={{ height: 40, alignItems: 'center', justifyContent: 'center', opacity: last ? 0 : 1 }}><Txt v="small">Сразу ко входу</Txt></Pressable>
      </View>}>
        {slide.photo ? <PhotoHeader source={slide.photo} /> : (
          <>
            <Glow metric="readiness" size={380} style={{ top: 60, left: 5 }} />
            <Spacer h={40} />
            <GradientCard metric="readiness" radius={R.hero} style={{ width: 280, alignSelf: 'center', padding: 26, gap: 14 }}>
              <Txt v="caption" white>Готовность сегодня</Txt>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
                <Txt v="num88">{demo.readiness}</Txt>
                <Txt v="body" white style={{ marginBottom: 8 }}>/100</Txt>
              </View>
              <Chip kind="onGradient" title={demo.readinessNote} />
            </GradientCard>
          </>
        )}
        <Spacer />
        <Dots index={i} count={SLIDES.length} />
        <Title title={slide.title} sub={slide.sub} />
      </Screen>
    </View>
  );
}
