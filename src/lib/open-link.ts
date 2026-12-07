import { Linking } from 'react-native';

/**
 * Opens a web link in the user's own browser app (not an in-app browser
 * window), so it gets their tabs, logins and blockers.
 */
export function openLink(url: string): void {
  Linking.openURL(url).catch(() => {});
}
