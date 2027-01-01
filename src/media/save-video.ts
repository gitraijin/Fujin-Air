import { useSyncExternalStore } from 'react';

import { FujinGallery } from '../../modules/fujin-gallery';
import { RaijinTor } from '../../modules/raijin-tor';
import { localFile, mayWrite, nameOf, notMedia } from '@/media/share';
import { isOnionUrl, mediaViaTor } from '@/net/tor';

/** How often the phone's download service is asked how far it is. */
const POLL_MS = 700;

type Saving = {
  /** 0 to 1, null while the size is unknown. */
  progress: number | null;
  cancelled: boolean;
  /** Stops the download; set once it runs. */
  stop: () => void;
};

// Kept outside the player: a note scrolled away must not lose its download.
const savings = new Map<string, Saving>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Undefined = not being saved, null = saving (size unknown), else the percentage. */
export function useVideoSaving(url: string): number | null | undefined {
  return useSyncExternalStore(subscribe, () => {
    const s = savings.get(url);
    return s && (s.progress === null ? null : Math.round(s.progress * 100));
  });
}

/** Android only. Live streams (playlists) are no file that could be saved. */
export const canSaveVideo = (url: string) => FujinGallery !== null && !/\.m3u8?$/i.test(url.split(/[?#]/)[0]);

export function cancelSaving(url: string) {
  const s = savings.get(url);
  if (!s) return;
  s.cancelled = true;
  s.progress = null;
  s.stop();
  changed();
}

/**
 * Saves a video to the phone's gallery, album "Fujin Air". Links go through
 * the phone's download service (a film goes on with the app closed); over Tor
 * and for files from private messages the app does it itself.
 */
export async function saveVideo(url: string): Promise<'saved' | 'cancelled'> {
  const gallery = FujinGallery;
  if (!gallery) throw new Error('saving unavailable');
  if (savings.has(url)) return 'cancelled';
  const saving: Saving = { progress: null, cancelled: false, stop: () => {} };
  savings.set(url, saving);
  changed();
  try {
    await mayWrite();
    const { name, type } = nameOf(url, 'mp4');
    const own = url.startsWith('file://');
    if (own || mediaViaTor() || isOnionUrl(url)) {
      saving.stop = () => RaijinTor?.cancelDownload(url);
      const file = await localFile(url, name);
      if (!saving.cancelled) await gallery.saveVideo(file.uri, name, type);
      // A film should not take its space twice.
      if (!own && file.exists) file.delete();
      return saving.cancelled ? 'cancelled' : 'saved';
    }
    const id = await gallery.startVideoDownload(url, name);
    for (;;) {
      const now = await gallery.videoDownloadState(id);
      if (now.state === 'gone') return 'cancelled';
      if (saving.cancelled && now.state !== 'done') {
        await gallery.removeVideoDownload(id);
        return 'cancelled';
      }
      if (now.state === 'failed' || (now.state === 'done' && notMedia(now.type))) {
        await gallery.removeVideoDownload(id);
        throw new Error('download failed');
      }
      if (now.state === 'done') return 'saved';
      saving.progress = now.total > 0 ? now.bytes / now.total : null;
      changed();
      // A tap on cancel does not wait for the next look.
      await new Promise<void>((resolve) => {
        saving.stop = resolve;
        setTimeout(resolve, POLL_MS);
      });
    }
  } catch (e) {
    if (saving.cancelled) return 'cancelled';
    throw e;
  } finally {
    savings.delete(url);
    changed();
  }
}
