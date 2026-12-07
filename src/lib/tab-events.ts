/**
 * "The tab you are on was tapped again." The tab bar fires it; a feed on that
 * tab shows its waiting notes and jumps to the top.
 */
type Listener = () => void;

const listeners = new Map<string, Set<Listener>>();

export function emitTabReselect(tab: string) {
  listeners.get(tab)?.forEach((l) => l());
}

export function onTabReselect(tab: string, listener: Listener): () => void {
  let set = listeners.get(tab);
  if (!set) {
    set = new Set();
    listeners.set(tab, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
  };
}
