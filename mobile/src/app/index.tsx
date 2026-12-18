import { Redirect } from 'expo-router';
import { isStaff, useSession } from '@/data/session';

export default function Index() {
  const s = useSession();
  if (!s.loaded) return null;
  if (!s.onboarded) return <Redirect href="/onboarding" />;
  return <Redirect href={isStaff(s.role) ? '/team' : '/today'} />;
}
