import { useSyncExternalStore } from 'react';

/**
 * Open state of the side menu (left drawer of the main tabs). A module store,
 * so the header logo, the back gesture and the menu itself share it.
 */
let open = false;
const listeners = new Set<() => void>();

function set(value: boolean) {
  if (open === value) return;
  open = value;
  for (const l of listeners) l();
}

export const openSideMenu = () => set(true);
export const closeSideMenu = () => set(false);
export const isSideMenuOpen = () => open;

export function useSideMenuOpen(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => open,
  );
}
