import { NativeModule, requireOptionalNativeModule } from 'expo';

export type VideoDownloadState = {
  /** "gone": cancelled in the notification. */
  state: 'running' | 'done' | 'failed' | 'gone';
  bytes: number;
  /** -1 while unknown. */
  total: number;
  /** What the server calls the file, "" if nothing. */
  type: string;
};

declare class FujinGalleryModule extends NativeModule {
  /**
   * Copies a picture from the app's own storage (file:// URI) into the phone's
   * gallery, album "Fujin Air". `name` without an extension: that comes from
   * the picture itself. Before Android 10 it needs WRITE_EXTERNAL_STORAGE.
   */
  saveImage(uri: string, name: string): Promise<void>;
  /** The same for a video in the app's own storage; `fileName` with its extension. */
  saveVideo(uri: string, fileName: string, type: string): Promise<void>;
  /**
   * Hands a video link to the phone's download service, which puts it into
   * Movies/Fujin Air even with the app closed. Resolves with the download's id.
   */
  startVideoDownload(url: string, fileName: string): Promise<string>;
  videoDownloadState(id: string): Promise<VideoDownloadState>;
  /** Stops it and deletes the file. */
  removeVideoDownload(id: string): Promise<void>;
}

/** Null where the native module is missing (iOS, web, Expo Go). */
export const FujinGallery = requireOptionalNativeModule<FujinGalleryModule>('FujinGallery');
