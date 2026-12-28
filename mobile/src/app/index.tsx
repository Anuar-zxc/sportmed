import { Redirect } from 'expo-router';
import { authReady, useSignedIn } from '@/data/auth';
import { isStaff, useSession } from '@/data/session';

export default function Index() {
  const s = useSession(), signedIn = useSignedIn();
  if (!s.loaded) return null;
  if (!signedIn) return <Redirect href={s.onboarded ? '/auth' : '/onboarding'} />;
  if (!s.onboarded) return <Redirect href={authReady ? '/onboarding/role' : '/onboarding'} />;
  return <Redirect href={isStaff(s.role) ? '/team' : '/today'} />;
}
