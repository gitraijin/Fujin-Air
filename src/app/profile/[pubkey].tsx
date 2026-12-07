import { useLocalSearchParams } from 'expo-router';

import { ProfileView } from '@/components/ProfileView';

export default function ProfileScreen() {
  const { pubkey } = useLocalSearchParams<{ pubkey: string }>();
  return <ProfileView pubkey={pubkey} />;
}
