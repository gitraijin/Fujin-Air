import { requireOptionalNativeModule } from 'expo';

type FujinNightNative = {
  /** Red only for all windows of the app, dimmed to `level` (0–1); `hold` keeps the panel at full brightness. */
  apply(on: boolean, level: number, hold: boolean): void;
};

/** Null where the native module is missing (iOS, web, Expo Go): only the red colours remain there. */
export const FujinNight = requireOptionalNativeModule<FujinNightNative>('FujinNight');
