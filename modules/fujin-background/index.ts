import { NativeModule, requireOptionalNativeModule } from 'expo';

declare class FujinBackgroundModule extends NativeModule {
  start(title: string, text: string, details: string, channelName: string): boolean;
  update(title: string, text: string, details: string): boolean;
  stop(): void;
  isRunning(): boolean;
  notify(id: number, channelId: string, channelName: string, title: string, text: string, url: string): boolean;
  cancel(id: number): void;
  notificationsEnabled(): boolean;
  isIgnoringBatteryOptimizations(): boolean;
  requestIgnoreBatteryOptimizations(): void;
}

/** Null where the native module is missing (iOS, web, Expo Go). */
export const FujinBackground = requireOptionalNativeModule<FujinBackgroundModule>('FujinBackground');
