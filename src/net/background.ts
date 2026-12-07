import { useSyncExternalStore } from 'react';
import { AppRegistry, PermissionsAndroid, Platform } from 'react-native';

import { FujinBackground } from '../../modules/fujin-background';
import * as SecureStore from '@/lib/secure-store';

/**
 * "Stay connected in the background" (Android): a foreground service with an
 * ongoing notification ("8 of 9 relays connected") and the Fujin icon in the
 * status bar. The native side also runs this endless task, because React
 * Native pauses JavaScript timers in the background unless a task is active.
 */
let finishTask: (() => void) | null = null;
if (Platform.OS === 'android') {
  AppRegistry.registerHeadlessTask('FujinKeepAlive', () => () =>
    new Promise<void>((resolve) => {
      finishTask = resolve;
    }),
  );
}

const KEY = 'fujin.background.v1';
export const backgroundAvailable = FujinBackground !== null;

let on = true; // the user wants Fujin Air connected by default
const listeners = new Set<() => void>();

export async function loadBackgroundPref(): Promise<boolean> {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    if (raw) on = (JSON.parse(raw) as { on?: boolean }).on !== false;
  } catch {
    // keep the default
  }
  listeners.forEach((l) => l());
  return on;
}

export async function setBackgroundOn(value: boolean): Promise<void> {
  on = value;
  await SecureStore.setItemAsync(KEY, JSON.stringify({ on: value }));
  listeners.forEach((l) => l());
  if (!value) stopBackground();
}

export function useBackgroundOn(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => on,
  );
}

/** Android 13+ shows the ongoing notification only with this permission. */
export async function ensureNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android' || (Platform.Version as number) < 33) return true;
  const granted = await PermissionsAndroid.check('android.permission.POST_NOTIFICATIONS');
  if (granted) return true;
  return (await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS')) === 'granted';
}

export function startBackground(title: string, text: string, details: string, channelName: string): boolean {
  if (!FujinBackground) return false;
  try {
    return FujinBackground.start(title, text, details, channelName);
  } catch {
    return false; // e.g. started while the app was not in the foreground
  }
}

export function updateBackground(title: string, text: string, details: string): void {
  FujinBackground?.update(title, text, details);
}

export function stopBackground(): void {
  FujinBackground?.stop();
  finishTask?.();
  finishTask = null;
}

export function isBackgroundRunning(): boolean {
  return FujinBackground?.isRunning() ?? false;
}

export function batteryOptimized(): boolean {
  return FujinBackground ? !FujinBackground.isIgnoringBatteryOptimizations() : false;
}

export function askBatteryException(): void {
  FujinBackground?.requestIgnoreBatteryOptimizations();
}

export function notificationsAllowed(): boolean {
  return FujinBackground?.notificationsEnabled() ?? false;
}
