import { ProfileView } from '@/components/ProfileView';
import { useAccount } from '@/nostr/account';

/** The "me" tab: your own profile. */
export default function Me() {
  const { account } = useAccount();
  return account ? <ProfileView pubkey={account.pubkey} tab /> : null;
}
