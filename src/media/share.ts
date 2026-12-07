import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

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
};

/** A file name for the share sheet: the last part of the URL, with an extension. */
function nameOf(url: string, fallbackExt: string): { name: string; type: string } {
  const last = decodeURIComponent(url.split('?')[0].split('#')[0].split('/').pop() || 'media');
  const clean = last.replace(/[^\w.-]/g, '_').slice(-80) || 'media';
  const ext = clean.includes('.') ? clean.split('.').pop()!.toLowerCase() : '';
  if (TYPES[ext]) return { name: clean, type: TYPES[ext] };
  return { name: `${clean}.${fallbackExt}`, type: TYPES[fallbackExt] ?? 'application/octet-stream' };
}

/**
 * Shares only the picture or the video itself (the file, not a link): it is
 * downloaded into the cache first (over Tor when everything goes over Tor),
 * then the system's share sheet opens.
 */
export async function shareMedia(url: string, kind: 'image' | 'video'): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('sharing unavailable');
  const { name, type } = nameOf(url, kind === 'image' ? 'jpg' : 'mp4');
  // One file per URL: sharing the same picture again needs no new download.
  let hash = 0;
  for (let i = 0; i < url.length; i++) hash = (Math.imul(hash, 31) + url.charCodeAt(i)) >>> 0;
  const file = new File(Paths.cache, `share-${hash.toString(16)}-${name}`);
  if (!file.exists) {
    if ((mediaViaTor() || isOnionUrl(url)) && RaijinTor) {
      const res = await RaijinTor.request({
        url,
        method: 'GET',
        headers: {},
        timeoutMs: 180_000,
        viaTor: true,
        trustAllCerts: isOnionUrl(url),
        firstLineOnly: false,
        responseBase64: true,
      });
      if (res.status < 200 || res.status >= 300 || !res.body) throw new Error(`HTTP ${res.status}`);
      file.create();
      file.write(res.body, { encoding: 'base64' });
    } else {
      await File.downloadFileAsync(url, file);
    }
  }
  await Sharing.shareAsync(file.uri, { mimeType: type });
}
