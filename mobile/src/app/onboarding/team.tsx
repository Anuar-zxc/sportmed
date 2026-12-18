/* A5: команда найдена. */
import { View } from 'react-native';
import { router } from 'expo-router';
import { Button, Chip, Icon, Screen, Spacer, StepHeader, Txt } from '@/ui/kit';
import { MetricFill } from '@/ui/MetricFill';
import { ON_GRADIENT } from '@/ui/tokens';
import { ROLE_TITLES, useSession } from '@/data/session';
import { demo } from '@/data/demo';

export default function Team() {
  const s = useSession();
  return (
    <Screen footer={<Button title="Это я" onPress={() => router.push('/onboarding/consent')} />}>
      <StepHeader step={1} total={5} />
      <Spacer />
      <View style={{ alignItems: 'center', gap: 16 }}>
        <View style={{ width: 120, height: 120, borderRadius: 60, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
          <MetricFill metric="readiness" radius={60} />
          <Icon name="team" size={52} color={ON_GRADIENT.text} />
        </View>
        <Txt v="h2" style={{ textAlign: 'center' }}>{demo.athlete.team}</Txt>
        <Chip title={`Вы — ${ROLE_TITLES[s.role]}`} style={{ alignSelf: 'center' }} />
        <Txt v="text" style={{ textAlign: 'center' }}>{demo.athlete.name}</Txt>
      </View>
      <Spacer />
    </Screen>
  );
}
