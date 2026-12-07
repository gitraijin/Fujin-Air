import * as nip98 from 'nostr-tools/nip98';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { useAccount } from '@/nostr/account';
import { setMemberRelays, STORM_RELAY } from '@/nostr/relays';

/**
 * RaijinHub donor membership ("part of the storm"), private: the status is
 * asked with a NIP-98 signature, so only you learn your own. Members also
 * post to relay.raijinhub.com, where only supporters write.
 */
export const STORM_API = 'https://relay.raijinhub.com';

type StormValue = {
  /** null while unknown (or for read-only accounts). */
  member: boolean | null;
  until: Date | null;
  refresh: () => Promise<void>;
  /** A donation invoice tied to your pubkey. */
  donate: (sats: number) => Promise<{ invoice: string; hash: string }>;
  isPaid: (hash: string) => Promise<boolean>;
};

const StormContext = createContext<StormValue | null>(null);

async function json<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
}

export function StormProvider({ children }: { children: ReactNode }) {
  const { account, canSign, sign } = useAccount();
  const me = account?.pubkey;
  const [status, setStatus] = useState<{ pubkey: string; member: boolean; until: Date | null } | null>(null);

  const load = useCallback(async () => {
    if (!me || !canSign) return null;
    try {
      const url = `${STORM_API}/api/me`;
      const token = await nip98.getToken(url, 'get', sign, true);
      const body = await json<{ member: boolean; until?: string }>(await fetch(url, { headers: { authorization: token } }));
      return { pubkey: me, member: body.member, until: body.until ? new Date(body.until) : null };
    } catch {
      return null; // offline or relay down: keep what we knew
    }
  }, [me, canSign, sign]);

  const refresh = useCallback(async () => {
    const next = await load();
    if (next) setStatus(next);
  }, [load]);

  useEffect(() => {
    let alive = true;
    load().then((next) => alive && next && setStatus(next));
    return () => {
      alive = false;
    };
  }, [load]);

  const current = status && status.pubkey === me ? status : null;
  const member = current ? current.member : null;

  // Members' posts also go to the RaijinHub relay (see account.publish).
  useEffect(() => {
    setMemberRelays(member ? [STORM_RELAY] : []);
  }, [member]);

  const donate = useCallback(
    async (sats: number) => {
      if (!me) throw new Error('no account');
      return json<{ invoice: string; hash: string }>(
        await fetch(`${STORM_API}/api/donate`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ pubkey: me, sats }),
        }),
      );
    },
    [me],
  );

  const isPaid = useCallback(async (hash: string) => {
    const body = await json<{ paid: boolean }>(await fetch(`${STORM_API}/api/donate/${hash}`));
    return body.paid;
  }, []);

  const value = useMemo(() => ({ member, until: current?.until ?? null, refresh, donate, isPaid }), [member, current?.until, refresh, donate, isPaid]);
  return <StormContext.Provider value={value}>{children}</StormContext.Provider>;
}

export function useStorm(): StormValue {
  const ctx = useContext(StormContext);
  if (!ctx) throw new Error('useStorm must be used inside <StormProvider>');
  return ctx;
}
