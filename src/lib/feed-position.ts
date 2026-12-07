import * as SecureStore from '@/lib/secure-store';

/** Where a feed was left: the first note on screen. */
export type FeedPosition = { id: string; at: number };

const key = (name: string) => `fujin.pos.${name.replace(/[^\w.-]/g, '_')}`;

export async function loadPosition(name: string): Promise<FeedPosition | null> {
  try {
    const raw = await SecureStore.getItemAsync(key(name));
    const v = raw ? (JSON.parse(raw) as FeedPosition) : null;
    return v && typeof v.id === 'string' && typeof v.at === 'number' ? v : null;
  } catch {
    return null;
  }
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();

/** Saves a little later (scrolling fires often); null = at the top. */
export function savePosition(name: string, pos: FeedPosition | null) {
  clearTimeout(timers.get(name));
  timers.set(
    name,
    setTimeout(() => {
      const k = key(name);
      (pos ? SecureStore.setItemAsync(k, JSON.stringify(pos)) : SecureStore.deleteItemAsync(k)).catch(() => {});
    }, 800),
  );
}
