import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

/**
 * The status bar content style per screen: screens whose top area is dark
 * (a profile banner over the status bar) ask for light icons; `null` leaves
 * the choice to the theme. The root status bar reads the current request.
 */
type Style = 'light' | 'dark' | null;

const Ctx = createContext<{ style: Style; set: (s: Style) => void }>({ style: null, set: () => {} });

export function StatusBarOverrideProvider({ children }: { children: ReactNode }) {
  const [style, set] = useState<Style>(null);
  return <Ctx.Provider value={{ style, set }}>{children}</Ctx.Provider>;
}

/** A screen asks for a status bar style while it is mounted. */
export function useStatusBarStyle(style: Style) {
  const { set } = useContext(Ctx);
  useEffect(() => {
    set(style);
    return () => set(null);
  }, [style, set]);
}

/** The style the root status bar shows (null = no screen asked). */
export function useStatusBarOverride(): Style {
  return useContext(Ctx).style;
}