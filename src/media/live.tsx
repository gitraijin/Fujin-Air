import { useEvent } from 'expo';
import { router } from 'expo-router';
import { useVideoPlayer, type VideoPlayer, VideoView } from 'expo-video';
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSettled } from '@/lib/settled';
import { useReader } from '@/reader/reader';
import { fonts, makeStyles } from '@/theme';

/**
 * One player for live streams, for the whole app: it keeps playing when you
 * leave the stream's screen, in a small floating window over every other
 * screen (drag it anywhere, tap it to go back to the stream, × stops it).
 */
export type LiveTrack = { url: string; title: string; poster?: string; naddr: string };

type LiveValue = {
  player: VideoPlayer;
  track: LiveTrack | null;
  /** The user paused it (a stream that is still loading is not paused). */
  paused: boolean;
  setPaused: (paused: boolean) => void;
  start: (track: LiveTrack) => void;
  stop: () => void;
  /** A stream screen shows this url itself while focused: no floating window for it then. */
  dock: (url: string) => () => void;
  docked: string[];
};

const LiveContext = createContext<LiveValue | null>(null);

export function LiveProvider({ children }: { children: ReactNode }) {
  // Goes on with another app in front or the screen locked, with the media notification.
  const player = useVideoPlayer(null, (p) => {
    p.timeUpdateEventInterval = 0.25;
    p.staysActiveInBackground = true;
    p.showNowPlayingNotification = true;
  });
  const [track, setTrack] = useState<LiveTrack | null>(null);
  const [paused, setPausedState] = useState(false);
  const [docked, setDocked] = useState<string[]>([]);

  const start = useCallback(
    (next: LiveTrack) => {
      setTrack((cur) => {
        if (cur?.url !== next.url) player.replace({ uri: next.url, metadata: { title: next.title, artist: 'Fujin Air Live', artwork: next.poster } });
        return next;
      });
      setPausedState(false);
      player.play();
    },
    [player],
  );
  const stop = useCallback(() => {
    player.pause();
    player.replace(null);
    setTrack(null);
    setPausedState(false);
  }, [player]);
  const setPaused = useCallback(
    (value: boolean) => {
      setPausedState(value);
      if (value) player.pause();
      else player.play();
    },
    [player],
  );
  const dock = useCallback((url: string) => {
    setDocked((d) => [...d, url]);
    return () =>
      setDocked((d) => {
        const i = d.indexOf(url);
        return i < 0 ? d : [...d.slice(0, i), ...d.slice(i + 1)];
      });
  }, []);

  const value = useMemo(() => ({ player, track, paused, setPaused, start, stop, dock, docked }), [player, track, paused, setPaused, start, stop, dock, docked]);
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

export function useLive(): LiveValue {
  const ctx = useContext(LiveContext);
  if (!ctx) throw new Error('useLive must be used inside <LiveProvider>');
  return ctx;
}

const WIDTH = 192;
const HEIGHT = 108;
const MARGIN = 10;

/** The floating window, while a stream plays and its own screen is not in front. */
export function LiveFloat() {
  const { track, docked } = useLive();
  // Appears a frame after the screen's own view of the stream is gone (one player, one view).
  const show = useSettled(!!track && !docked.includes(track.url));
  if (!track || !show) return null;
  return <Floating track={track} />;
}

function Floating({ track }: { track: LiveTrack }) {
  const styles = useStyles();
  const { player, setPaused, stop } = useLive();
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const red = useReader().mode === 'red';
  // Starts bottom right, above the tab bar and the feather button. State, not
  // refs: created once, read during render (the drag position lives in `at`).
  const [drag] = useState(() => {
    const first = { x: width - WIDTH - MARGIN, y: height - insets.bottom - HEIGHT - 150 };
    const at = { ...first };
    const pos = new Animated.ValueXY(first);
    const pan = PanResponder.create({
      // Only a real drag moves the window: taps reach the buttons.
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) + Math.abs(g.dy) > 6,
      onPanResponderMove: (_e, g) => pos.setValue({ x: at.x + g.dx, y: at.y + g.dy }),
      onPanResponderRelease: (_e, g) => {
        at.x = Math.min(Math.max(at.x + g.dx, MARGIN), width - WIDTH - MARGIN);
        at.y = Math.min(Math.max(at.y + g.dy, insets.top + MARGIN), height - insets.bottom - HEIGHT - MARGIN);
        Animated.spring(pos, { toValue: { ...at }, useNativeDriver: false, friction: 7 }).start();
      },
    });
    return { transform: pos.getTranslateTransform(), handlers: pan.panHandlers };
  });

  return (
    <Animated.View style={[styles.box, { transform: drag.transform }]} {...drag.handlers}>
      <VideoView player={player} surfaceType={red ? 'textureView' : 'surfaceView'} style={StyleSheet.absoluteFill} nativeControls={false} contentFit="cover" />
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={() => router.push({ pathname: '/live/[naddr]', params: { naddr: track.naddr } })}
        accessibilityRole="button"
        accessibilityLabel={track.title}
      />
      <Text style={styles.title} numberOfLines={1} pointerEvents="none">
        {track.title}
      </Text>
      <Pressable style={[styles.button, styles.play]} hitSlop={8} onPress={() => setPaused(isPlaying)} accessibilityRole="button" accessibilityLabel={isPlaying ? 'Pause' : 'Play'}>
        <Text style={styles.buttonText}>{isPlaying ? '❚❚' : '▶'}</Text>
      </Pressable>
      <Pressable style={[styles.button, styles.close]} hitSlop={8} onPress={stop} accessibilityRole="button" accessibilityLabel="Stop">
        <Text style={[styles.buttonText, styles.closeText]}>×</Text>
      </Pressable>
    </Animated.View>
  );
}

const useStyles = makeStyles(() =>
  StyleSheet.create({
    box: {
      position: 'absolute',
      left: 0,
      top: 0,
      width: WIDTH,
      height: HEIGHT,
      borderRadius: 12,
      overflow: 'hidden',
      backgroundColor: '#000000',
      elevation: 8,
      shadowColor: '#000000',
      shadowOpacity: 0.35,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 3 },
    },
    title: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      paddingHorizontal: 8,
      paddingVertical: 3,
      color: '#FFFFFF',
      fontFamily: fonts.medium,
      fontSize: 11,
      backgroundColor: 'rgba(0,0,0,0.55)',
    },
    button: { position: 'absolute', top: 6, width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.6)' },
    play: { left: 6 },
    close: { right: 6 },
    buttonText: { color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 12 },
    closeText: { fontSize: 18, lineHeight: 20 },
  }),
);
