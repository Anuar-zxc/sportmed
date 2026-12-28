import { Redirect } from 'expo-router';
import { authReady, useSignedIn } from '@/data/auth';
import { useConnected, useLink } from '@/data/link';
import { isStaff, useSession } from '@/data/session';

export default function Index() {
  const s = useSession(), signedIn = useSignedIn(), connected = useConnected(), { notice } = useLink();
  if (!s.loaded) return null;
  if (!signedIn) return <Redirect href="/onboarding" />;
  if (!connected || !s.onboarded) return <Redirect href={notice || authReady ? '/onboarding/code' : '/onboarding'} />;
  return <Redirect href={isStaff(s.role) ? '/team' : '/today'} />;
}
