import { NativeModule, requireOptionalNativeModule } from 'expo';

declare class FujinGalleryModule extends NativeModule {
  /**
   * Copies a picture from the app's own storage (file:// URI) into the phone's
   * gallery, album "Fujin Air". `name` without an extension: that comes from
   * the picture itself. Before Android 10 it needs WRITE_EXTERNAL_STORAGE.
   */
  saveImage(uri: string, name: string): Promise<void>;
}

/** Null where the native module is missing (iOS, web, Expo Go). */
export const FujinGallery = requireOptionalNativeModule<FujinGalleryModule>('FujinGallery');
