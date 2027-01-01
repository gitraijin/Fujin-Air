import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { PermissionsAndroid, Platform } from 'react-native';

import { FujinGallery } from '../../modules/fujin-gallery';
import { RaijinTor } from '../../modules/raijin-tor';
import { isOnionUrl, mediaViaTor } from '@/net/tor';

const TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  m4v: 'video/mp4',
  mkv: 'video/x-matroska',
  ogv: 'video/ogg',
};

/** What a server sends instead of the file: an error or login page. */
export const notMedia = (type: string) => /^text\/|json|^application\/(xhtml\+)?xml/i.test(type);

/** A file name for the share sheet: the last part of the URL, with an extension. */
export function nameOf(url: string, fallbackExt: string): { name: string; type: string } {
  const last = decodeURIComponent(url.split('?')[0].split('#')[0].split('/').pop() || 'media');
  const clean = last.replace(/[^\w.-]/g, '_').slice(-80) || 'media';
  const ext = clean.includes('.') ? clean.split('.').pop()!.toLowerCase() : '';
  if (TYPES[ext]) return { name: clean, type: TYPES[ext] };
  return { name: `${clean}.${fallbackExt}`, type: TYPES[fallbackExt] ?? 'application/octet-stream' };
}

/**
 * The picture or video as a file on the phone: downloaded into the cache (over
 * Tor when everything goes over Tor). Pictures from private messages already
 * are files (file://, decrypted).
 */
export async function localFile(url: string, name: string): Promise<File> {
  if (url.startsWith('file://')) return new File(url);
  // One file per URL: sharing or saving the same picture again needs no new download.
  let hash = 0;
  for (let i = 0; i < url.length; i++) hash = (Math.imul(hash, 31) + url.charCodeAt(i)) >>> 0;
  const file = new File(Paths.cache, `share-${hash.toString(16)}-${name}`);
  if (!file.exists) {
    if ((mediaViaTor() || isOnionUrl(url)) && RaijinTor) {
      const res = await RaijinTor.download(url, url, file.uri, true, isOnionUrl(url));
      if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
      // An error page is no video.
      if (notMedia(res.contentType)) {
        if (file.exists) file.delete();
        throw new Error(`not a picture or video: ${res.contentType}`);
      }
    } else {
      try {
        await File.downloadFileAsync(url, file);
      } catch (e) {
        // Half a file must not count as the picture next time.
        if (file.exists) file.delete();
        throw e;
      }
    }
  }
  return file;
}

/** Shares only the picture or the video itself (the file, not a link) through the system's share sheet. */
export async function shareMedia(url: string, kind: 'image' | 'video'): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('sharing unavailable');
  const { name, type } = nameOf(url, kind === 'image' ? 'jpg' : 'mp4');
  const file = await localFile(url, name);
  await Sharing.shareAsync(file.uri, { mimeType: type });
}

/** Whether this device can save pictures to its gallery (Android). */
export const canSaveImages = FujinGallery !== null;

/** Only Android 9 and older ask; since Android 10 apps may add pictures and videos freely. */
export async function mayWrite(): Promise<void> {
  if (Platform.OS !== 'android' || Platform.Version >= 29) return;
  const answer = await PermissionsAndroid.request('android.permission.WRITE_EXTERNAL_STORAGE');
  if (answer !== 'granted') throw new Error('no permission');
}

/** Saves a picture to the phone's gallery, album "Fujin Air". */
export async function saveImage(url: string): Promise<void> {
  if (!FujinGallery) throw new Error('saving unavailable');
  await mayWrite();
  const { name } = nameOf(url, 'jpg');
  const file = await localFile(url, name);
  await FujinGallery.saveImage(file.uri, name.replace(/\.[^.]*$/, '') || 'image');
}
