import '@/lib/polyfills';

import { Manrope_400Regular, Manrope_600SemiBold, Manrope_700Bold, useFonts } from '@expo-google-fonts/manrope';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { type ReactNode, useEffect, useState } from 'react';

import { BackgroundService } from '@/components/BackgroundService';
import { EventNotifier } from '@/components/EventNotifier';
import { ImageViewerHost } from '@/components/ImageViewer';
import { ReaderBackground } from '@/components/ReaderOptions';
import { ReactionLayer } from '@/components/ReactionLayer';
import { AccountProvider, useAccount } from '@/nostr/account';
import { AudioProvider } from '@/media/audio';
import { LiveFloat, LiveProvider } from '@/media/live';
import { StormProvider } from '@/storm/storm';
import { DmProvider } from '@/nostr/dm';
import { PreferencesProvider, usePreferences } from '@/preferences/PreferencesContext';
import { StatusBarOverrideProvider, useStatusBarOverride } from '@/status-bar';
import { ThemeProvider, useTheme } from '@/theme';
import { WalletProvider } from '@/zap/wallet';
import { installTorFetch } from '@/net/fetch';
import { isTorModeLoaded, loadTorMode, startTor } from '@/net/tor';

SplashScreen.preventAutoHideAsync();

/**
 * Nothing goes online before the Tor mode is known: the providers below open
 * relay connections and web requests right away, and those must already take
 * the right route.
 */
function TorGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(isTorModeLoaded);
  useEffect(() => {
    installTorFetch();
    loadTorMode().then((mode) => {
      // Build the first circuit while the app starts.
      if (mode !== 'off') startTor().catch(() => {});
      setReady(true);
    });
  }, []);
  return ready ? children : null;
}

export default function RootLayout() {
  return (
    <TorGate>
    <ThemeProvider>
      <PreferencesProvider>
        <AccountProvider>
          <WalletProvider>
            <DmProvider>
              <StormProvider>
              <AudioProvider>
              <LiveProvider>
              <ReaderBackground>
              <StatusBarOverrideProvider>
              <App />
              </StatusBarOverrideProvider>
              </ReaderBackground>
              </LiveProvider>
              </AudioProvider>
              </StormProvider>
            </DmProvider>
          </WalletProvider>
        </AccountProvider>
      </PreferencesProvider>
    </ThemeProvider>
    </TorGate>
  );
}

function App() {
  const { colors, dark, loaded: themeLoaded } = useTheme();
  const override = useStatusBarOverride();
  const { loaded: prefsLoaded } = usePreferences();
  const { loaded: accountLoaded } = useAccount();
  const [fontsLoaded, fontError] = useFonts({ Manrope_400Regular, Manrope_600SemiBold, Manrope_700Bold });
  const ready = (fontsLoaded || fontError !== null) && themeLoaded && prefsLoaded && accountLoaded;

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;
  return (
    <>
      <StatusBar style={override ?? (dark ? 'light' : 'dark')} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'slide_from_right' }} />
      <LiveFloat />
      <ReactionLayer />
      <BackgroundService />
      <EventNotifier />
      <ImageViewerHost />
    </>
  );
}
