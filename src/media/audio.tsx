import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { NetImage as Image } from '@/components/NetImage';

import { fonts, makeStyles, space, useTheme } from '@/theme';

/**
 * One audio player for the whole app (podcasts, audio in notes, live audio):
 * it keeps playing while you scroll, switch tabs or lock the phone, with a
 * small player above the tab bar and controls on the lock screen.
 */
export type Track = { url: string; title: string; artist?: string; artwork?: string };

type AudioValue = {
  track: Track | null;
  play: (track: Track) => void;
  toggle: () => void;
  stop: () => void;
  seekBy: (seconds: number) => void;
  seekTo: (seconds: number) => void;
  status: { playing: boolean; time: number; duration: number; buffering: boolean };
};

const AudioContext = createContext<AudioValue | null>(null);

export function AudioProvider({ children }: { children: ReactNode }) {
  const player = useAudioPlayer(null, { updateInterval: 500 });
  const raw = useAudioPlayerStatus(player);
  const [track, setTrack] = useState<Track | null>(null);

  useEffect(() => {
    setAudioModeAsync({ shouldPlayInBackground: true, interruptionMode: 'doNotMix', playsInSilentMode: true }).catch(() => {});
  }, []);

  const play = useCallback(
    (next: Track) => {
      if (track?.url === next.url) {
        player.play();
        return;
      }
      setTrack(next);
      player.replace({ uri: next.url });
      player.play();
      if (Platform.OS !== 'web') {
        try {
          player.setActiveForLockScreen(true, { title: next.title, artist: next.artist, artworkUrl: next.artwork }, { showSeekForward: true, showSeekBackward: true });
        } catch {
          // Older Android builds without media session support: no lock screen controls.
        }
      }
    },
    [player, track],
  );

  const toggle = useCallback(() => (raw.playing ? player.pause() : player.play()), [player, raw.playing]);
  const stop = useCallback(() => {
    player.pause();
    if (Platform.OS !== 'web') {
      try {
        player.setActiveForLockScreen(false);
      } catch {
        // see above
      }
    }
    setTrack(null);
  }, [player]);
  const seekTo = useCallback((s: number) => player.seekTo(Math.max(0, s)).catch(() => {}), [player]);
  const seekBy = useCallback((s: number) => seekTo(raw.currentTime + s), [seekTo, raw.currentTime]);

  const value = useMemo(
    () => ({
      track,
      play,
      toggle,
      stop,
      seekBy,
      seekTo,
      status: { playing: raw.playing, time: raw.currentTime, duration: raw.duration, buffering: raw.isBuffering },
    }),
    [track, play, toggle, stop, seekBy, seekTo, raw.playing, raw.currentTime, raw.duration, raw.isBuffering],
  );
  return <AudioContext.Provider value={value}>{children}</AudioContext.Provider>;
}

export function useAudio(): AudioValue {
  const ctx = useContext(AudioContext);
  if (!ctx) throw new Error('useAudio must be used inside <AudioProvider>');
  return ctx;
}

export function formatTime(s: number): string {
  if (!Number.isFinite(s) || s < 0) return '0:00';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60)
    .toString()
    .padStart(2, '0');
  return h ? `${h}:${m.toString().padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** The small player above the tab bar: artwork, title, progress, −15 / play / +30, close. */
export function MiniPlayer() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { track, status, toggle, stop, seekBy } = useAudio();
  if (!track) return null;
  const progress = status.duration > 0 ? Math.min(1, status.time / status.duration) : 0;
  return (
    <View style={styles.bar}>
      <View style={[styles.progress, { width: `${progress * 100}%`, backgroundColor: colors.primary }]} />
      <View style={styles.row}>
        {track.artwork ? <Image source={{ uri: track.artwork }} style={styles.art} cachePolicy="memory-disk" /> : <View style={[styles.art, { backgroundColor: colors.primary }]} />}
        <View style={styles.grow}>
          <Text style={styles.title} numberOfLines={1}>
            {track.title}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {status.buffering && !status.playing ? '…' : `${formatTime(status.time)} / ${formatTime(status.duration)}`}
            {track.artist ? ` · ${track.artist}` : ''}
          </Text>
        </View>
        <Pressable hitSlop={8} onPress={() => seekBy(-15)} accessibilityLabel="-15 s">
          <Text style={styles.skip}>↺15</Text>
        </Pressable>
        <Pressable style={[styles.play, { backgroundColor: colors.primary }]} onPress={toggle} accessibilityLabel={status.playing ? 'Pause' : 'Play'}>
          <Text style={[styles.playText, { color: colors.onPrimary }]}>{status.playing ? '❚❚' : '▶'}</Text>
        </Pressable>
        <Pressable hitSlop={8} onPress={() => seekBy(30)} accessibilityLabel="+30 s">
          <Text style={styles.skip}>30↻</Text>
        </Pressable>
        <Pressable hitSlop={10} onPress={stop} accessibilityLabel="Stop">
          <Text style={styles.close}>×</Text>
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    bar: { backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderStrong },
    progress: { height: 2 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: space.md, paddingVertical: 8 },
    art: { width: 38, height: 38, borderRadius: 8 },
    grow: { flex: 1 },
    title: { color: colors.text, fontFamily: fonts.bold, fontSize: 13 },
    meta: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 11 },
    skip: { color: colors.textDim, fontFamily: fonts.bold, fontSize: 12 },
    play: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
    playText: { fontSize: 13, fontFamily: fonts.bold },
    close: { color: colors.textDim, fontSize: 22, paddingLeft: 2 },
  }),
);
