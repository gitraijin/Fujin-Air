/**
 * Secure key/value storage: the platform keystore on Android and iOS
 * (expo-secure-store). The web build has its own variant (secure-store.web.ts).
 */
import * as Native from 'expo-secure-store';

export const getItemAsync = (key: string) => Native.getItemAsync(key);
export const setItemAsync = (key: string, value: string) => Native.setItemAsync(key, value);
export const deleteItemAsync = (key: string) => Native.deleteItemAsync(key);
