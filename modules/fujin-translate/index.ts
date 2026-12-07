import { NativeModule, requireOptionalNativeModule } from 'expo';

declare class FujinTranslateModule extends NativeModule {
  /** True when the on-device translator knows this language (ISO-639-1). */
  supports(code: string): boolean;
  /**
   * Translates each text on the phone. `source` 'auto' detects the language
   * first. Downloads the two language models on first use (~30 MB each).
   */
  translate(texts: string[], source: string, target: string): Promise<{ texts: string[]; detected?: string }>;
  /** Languages whose model is on the phone. */
  downloadedLanguages(): Promise<string[]>;
  /** Removes a language model to free space. */
  deleteLanguage(code: string): Promise<void>;
}

/** Null where the native module is missing (iOS, web, Expo Go). */
export const FujinTranslate = requireOptionalNativeModule<FujinTranslateModule>('FujinTranslate');
