import { useCallback, useEffect, useState } from 'react';

import * as SecureStore from '@/lib/secure-store';

/**
 * Reading bookmarks: one per article, where reading stopped. Kept as a share
 * of the article's length (0 = top, 1 = end), so it still fits after the
 * text size, font or line spacing changed.
 */
export type ReadMark = { at: number; savedAt: number };

/** Store keys may only hold letters, digits, ".", "-" and "_": the address goes in as a hash. */
function keyOf(address: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0;
  for (let i = 0; i < address.length; i++) {
    const c = address.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = (Math.imul(h2, 31) + c) >>> 0;
  }
  return `fujin.readmark.${h1.toString(16)}${h2.toString(16)}`;
}

function sanitize(raw: unknown): ReadMark | null {
  const v = raw as Partial<ReadMark> | null;
  if (!v || typeof v.at !== 'number' || !(v.at >= 0 && v.at <= 1)) return null;
  return { at: v.at, savedAt: typeof v.savedAt === 'number' ? v.savedAt : 0 };
}

/** The bookmark of one article (`address`: kind:pubkey:identifier), and ways to change it. */
export function useReadMark(address: string | null) {
  const [mark, setMark] = useState<{ address: string | null; value: ReadMark | null }>({ address: null, value: null });

  useEffect(() => {
    if (!address) return;
    let alive = true;
    SecureStore.getItemAsync(keyOf(address))
      .then((raw) => alive && setMark({ address, value: raw ? sanitize(JSON.parse(raw)) : null }))
      .catch(() => alive && setMark({ address, value: null }));
    return () => {
      alive = false;
    };
  }, [address]);

  const save = useCallback(
    (at: number) => {
      if (!address) return;
      const value = { at: Math.max(0, Math.min(1, at)), savedAt: Date.now() };
      setMark({ address, value });
      SecureStore.setItemAsync(keyOf(address), JSON.stringify(value)).catch(() => {});
    },
    [address],
  );

  const remove = useCallback(() => {
    if (!address) return;
    setMark({ address, value: null });
    SecureStore.deleteItemAsync(keyOf(address)).catch(() => {});
  }, [address]);

  return { mark: mark.address === address ? mark.value : null, loaded: mark.address === address, save, remove };
}
