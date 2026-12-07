import { useMemo } from 'react';

import { useAccount } from './account';
import type { AuthSigner } from './groups';

/**
 * NIP-42 login for group relays. Only group requests carry it, and it is only
 * used when a relay refuses with "auth-required", so ordinary relays never
 * learn who reads them. Read-only accounts cannot log in.
 */
export function useGroupAuth(): AuthSigner | undefined {
  const { canSign, sign } = useAccount();
  return useMemo(() => (canSign ? (sign as AuthSigner) : undefined), [canSign, sign]);
}
