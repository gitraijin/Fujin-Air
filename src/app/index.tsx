import { Redirect } from 'expo-router';

import { useAccount } from '@/nostr/account';

export default function Index() {
  const { account } = useAccount();
  return <Redirect href={account ? '/home' : '/onboarding'} />;
}
