import { NWCClient } from '@getalby/sdk/nwc';
import * as Linking from 'expo-linking';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import * as SecureStore from '@/lib/secure-store';
import { useAccount } from '@/nostr/account';
import { PaymentDeclined, SignerTimeout, signerFor } from '@/nostr/signer';

/**
 * How Fujin pays zaps, per account. First the signer app, if it can pay
 * (Kinko keeps the user's wallets and pays within the app's budget); when it
 * cannot (no wallet there, older version, other signer), then:
 *  nwc      Nostr Wallet Connect (NIP-47), pays in the background from one of
 *           several connected wallets (the active one unless chosen per zap)
 *  external opens the invoice in a Lightning wallet app (e.g. Raijin Wallet)
 */
export type PayMethod = 'nwc' | 'external';

/** One NWC connection. `name` is the user's label (default: the wallet's alias). */
export type NwcWallet = { id: string; name: string; uri: string };

/** quickZap: one tap on ⚡ zaps defaultSats at once; a long press opens the zap dialog. */
/** signerPay: let the signer app (Kinko) pay first. */
type Stored = { method: PayMethod; wallets: NwcWallet[]; activeId: string; defaultSats: number; quickZap: boolean; signerPay: boolean };

const DEFAULTS: Stored = { method: 'external', wallets: [], activeId: '', defaultSats: 21, quickZap: false, signerPay: true };
const key = (pubkey: string) => `fujin.wallet.${pubkey}`;
const MAX_WALLETS = 10;

export function isNwcUri(value: string): boolean {
  return /^nostr\+walletconnect:\/\/[0-9a-f]{64}\?/i.test(value.trim());
}

type NwcInfo = { alias: string; canPay: boolean; balanceSats: number | null };

type WalletContextValue = Omit<Stored, 'activeId'> & {
  loaded: boolean;
  /** The wallet zaps go to by default (null: none connected). */
  active: NwcWallet | null;
  /** True when zaps are paid in the background (NWC chosen and a wallet connected). */
  usesNwc: boolean;
  /** The account's signer app can pay (Kinko with pay_invoice). */
  signerCanPay: boolean;
  /** …and is allowed to (setting). */
  usesSigner: boolean;
  signerPay: boolean;
  save: (patch: Partial<Pick<Stored, 'method' | 'defaultSats' | 'quickZap' | 'signerPay'>>) => Promise<void>;
  /** Checks a connection, then adds it (the first one becomes the default). */
  addWallet: (uri: string, name?: string) => Promise<NwcInfo>;
  removeWallet: (id: string) => Promise<void>;
  renameWallet: (id: string, name: string) => Promise<void>;
  setActive: (id: string) => Promise<void>;
  /** Checks an NWC connection; returns the wallet's name and whether it can pay. */
  testNwc: (uri: string) => Promise<NwcInfo>;
  /** Balance of one wallet in sats, or null when it does not tell. */
  balance: (id: string) => Promise<number | null>;
  /** A new invoice from one wallet (make_invoice), for receiving. */
  invoice: (id: string, sats: number, memo?: string) => Promise<string>;
  /** Pays an invoice over NWC: with the given wallet, else the default one when NWC is chosen; otherwise hands it to a wallet app. */
  pay: (invoice: string, walletId?: string) => Promise<'paid' | 'opened'>;
};

const WalletContext = createContext<WalletContextValue | null>(null);

function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function sanitize(raw: unknown): Stored {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  let wallets: NwcWallet[] = Array.isArray(v.wallets)
    ? (v.wallets as Partial<NwcWallet>[])
        .filter((w) => w && typeof w.uri === 'string' && isNwcUri(w.uri))
        .map((w) => ({ id: typeof w.id === 'string' && w.id ? w.id : newId(), name: typeof w.name === 'string' ? w.name : 'NWC', uri: w.uri!.trim() }))
        .slice(0, MAX_WALLETS)
    : [];
  // Before several wallets: one connection under `nwc`.
  if (!wallets.length && typeof v.nwc === 'string' && isNwcUri(v.nwc)) wallets = [{ id: newId(), name: 'NWC', uri: v.nwc.trim() }];
  const activeId = wallets.some((w) => w.id === v.activeId) ? (v.activeId as string) : (wallets[0]?.id ?? '');
  return {
    method: v.method === 'nwc' ? 'nwc' : 'external',
    wallets,
    activeId,
    defaultSats: Number.isInteger(v.defaultSats) && (v.defaultSats as number) > 0 ? (v.defaultSats as number) : 21,
    quickZap: v.quickZap === true,
    signerPay: v.signerPay !== false,
  };
}

async function withClient<T>(uri: string, fn: (client: NWCClient) => Promise<T>): Promise<T> {
  const client = new NWCClient({ nostrWalletConnectUrl: uri.trim() });
  try {
    return await fn(client);
  } finally {
    client.close();
  }
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const { account } = useAccount();
  const me = account?.pubkey;
  const [stored, setStored] = useState<{ pubkey: string; value: Stored } | null>(null);

  useEffect(() => {
    if (!me) return;
    SecureStore.getItemAsync(key(me))
      .then((raw) => setStored({ pubkey: me, value: sanitize(raw ? JSON.parse(raw) : null) }))
      .catch(() => setStored({ pubkey: me, value: DEFAULTS }));
  }, [me]);

  const current = stored && stored.pubkey === me ? stored.value : DEFAULTS;
  const loaded = !!stored && stored.pubkey === me;

  const write = useCallback(
    async (next: Stored) => {
      if (!me) return;
      const clean = sanitize(next);
      await SecureStore.setItemAsync(key(me), JSON.stringify(clean));
      setStored({ pubkey: me, value: clean });
    },
    [me],
  );

  const save = useCallback(
    async (patch: Partial<Pick<Stored, 'method' | 'defaultSats' | 'quickZap' | 'signerPay'>>) => write({ ...current, ...patch }),
    [current, write],
  );

  // Whether the account's signer app can pay (checked again when the account changes).
  const [signerCanPay, setSignerCanPay] = useState(false);
  useEffect(() => {
    let live = true;
    signerFor(account ?? null)
      .then((s) => {
        if (live) setSignerCanPay(!!s?.payInvoice);
      })
      .catch(() => {
        if (live) setSignerCanPay(false);
      });
    return () => {
      live = false;
    };
  }, [account]);
  const usesSigner = signerCanPay && current.signerPay;

  const testNwc = useCallback(
    (uri: string) =>
      withClient(uri, async (client) => {
        const info = await client.getInfo();
        const can = (m: string) => info.methods.includes(m as never);
        const balance = can('get_balance') ? await client.getBalance().catch(() => null) : null;
        return { alias: info.alias || 'NWC', canPay: can('pay_invoice'), balanceSats: balance ? Math.floor(balance.balance / 1000) : null };
      }),
    [],
  );

  const addWallet = useCallback(
    async (uri: string, name?: string) => {
      const clean = uri.trim();
      if (current.wallets.some((w) => w.uri === clean)) throw new Error('already connected');
      if (current.wallets.length >= MAX_WALLETS) throw new Error(`at most ${MAX_WALLETS} wallets`);
      const info = await testNwc(clean);
      const wallet = { id: newId(), name: name?.trim() || info.alias, uri: clean };
      const first = !current.wallets.length;
      await write({ ...current, wallets: [...current.wallets, wallet], activeId: first ? wallet.id : current.activeId, method: 'nwc' });
      return info;
    },
    [current, testNwc, write],
  );

  const removeWallet = useCallback(
    async (id: string) => {
      const wallets = current.wallets.filter((w) => w.id !== id);
      await write({ ...current, wallets, method: wallets.length ? current.method : 'external' });
    },
    [current, write],
  );

  const renameWallet = useCallback(
    async (id: string, name: string) => write({ ...current, wallets: current.wallets.map((w) => (w.id === id ? { ...w, name: name.trim() || w.name } : w)) }),
    [current, write],
  );

  const setActive = useCallback(async (id: string) => write({ ...current, activeId: id }), [current, write]);

  const balance = useCallback(
    async (id: string) => {
      const w = current.wallets.find((x) => x.id === id);
      if (!w) return null;
      return withClient(w.uri, async (client) => {
        const b = await client.getBalance();
        return Math.floor(b.balance / 1000);
      }).catch(() => null);
    },
    [current.wallets],
  );

  const invoice = useCallback(
    async (id: string, sats: number, memo?: string) => {
      const w = current.wallets.find((x) => x.id === id);
      if (!w) throw new Error('wallet not found');
      const tx = await withClient(w.uri, (client) => client.makeInvoice({ amount: sats * 1000, description: memo || undefined }));
      if (!tx.invoice) throw new Error('no invoice from the wallet');
      return tx.invoice;
    },
    [current.wallets],
  );

  const active = current.wallets.find((w) => w.id === current.activeId) ?? null;
  const usesNwc = current.method === 'nwc' && !!active;

  const pay = useCallback(
    async (invoice: string, walletId?: string): Promise<'paid' | 'opened'> => {
      // The signer app first, unless a wallet was picked by hand.
      if (!walletId && usesSigner) {
        const signer = await signerFor(account ?? null).catch(() => null);
        if (signer?.payInvoice) {
          try {
            await signer.payInvoice(invoice);
            return 'paid';
          } catch (e) {
            // "No" in the signer app, or no answer (the payment may still go through): never pay twice.
            if (e instanceof PaymentDeclined || e instanceof SignerTimeout) throw e;
            // The signer cannot pay this one: fall through to the wallet set up here.
          }
        }
      }
      // A wallet picked by id (zap dialog, wallet tab) pays even when zaps normally go to an app.
      const wallet = walletId ? (current.wallets.find((w) => w.id === walletId) ?? null) : current.method === 'nwc' ? active : null;
      if (wallet) {
        // pay_invoice only resolves once the payment went through.
        await withClient(wallet.uri, (client) => client.payInvoice({ invoice }));
        return 'paid';
      }
      await Linking.openURL(`lightning:${invoice}`);
      return 'opened';
    },
    [current, active, usesSigner, account],
  );

  const value = useMemo(
    () => ({
      method: current.method,
      wallets: current.wallets,
      defaultSats: current.defaultSats,
      quickZap: current.quickZap,
      loaded,
      active,
      usesNwc,
      signerCanPay,
      usesSigner,
      signerPay: current.signerPay,
      save,
      addWallet,
      removeWallet,
      renameWallet,
      setActive,
      testNwc,
      balance,
      invoice,
      pay,
    }),
    [current, loaded, active, usesNwc, signerCanPay, usesSigner, save, addWallet, removeWallet, renameWallet, setActive, testNwc, balance, invoice, pay],
  );
  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error('useWallet must be used inside <WalletProvider>');
  return ctx;
}
