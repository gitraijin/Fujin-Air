import { useLocalSearchParams } from 'expo-router';

import { FollowList } from '@/components/FollowList';

/** Who follows who: opened by tapping the following / follower numbers on a profile. */
export default function FollowsScreen() {
  const { pubkey, list } = useLocalSearchParams<{ pubkey: string; list?: string }>();
  return <FollowList pubkey={pubkey} kind={list === 'followers' ? 'followers' : 'following'} />;
}
