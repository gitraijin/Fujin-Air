import { NetImage as Image } from '@/components/NetImage';
import { useEvent } from 'expo';
import { type SourceLoadEventPayload, useVideoPlayer, type VideoPlayer, VideoView } from 'expo-video';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { useIsFocused } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { SaveVideoButton } from '@/components/SaveVideoButton';
import { hostOf } from '@/lib/link-preview';
import { useAudio } from '@/media/audio';
import { useSettled } from '@/lib/settled';
import { type LiveTrack, useLive } from '@/media/live';
import { shareMedia } from '@/media/share';
import { useNoteVisible } from '@/media/visibility';
import { torAvailable, useTorMode } from '@/net/tor';
import { usePreferences } from '@/preferences/PreferencesContext';
import { useReader } from '@/reader/reader';
import { fonts, makeStyles, space, useTheme } from '@/theme';

const SPEEDS = [1, 1.25, 1.5, 2];

/** The player is a native object, changed by assignment (outside the component for the React Compiler). */
function configure(player: VideoPlayer, values: Partial<Pick<VideoPlayer, 'muted' | 'playbackRate' | 'currentTime' | 'staysActiveInBackground' | 'showNowPlayingNotification'>>) {
  Object.assign(player, values);
}
const HIDE_MS = 2500;

function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/**
 * The player with its own controls: the native ones do not take taps inside
 * the scrolling feed and have no speed. A tap anywhere pauses or plays; the
 * controls show while paused and for a moment after each touch: play/pause,
 * seek bar, speed, sound, fullscreen (native controls there). Starts muted
 * when it plays by itself; plays only while `active`.
 */
function Player({ url, active, muted: startMuted }: { url: string; active: boolean; muted: boolean }) {
  // The title shows in the media notification while it plays in the background.
  const player = useVideoPlayer({ uri: url, metadata: { title: hostOf(url), artist: 'Fujin Air' } }, (p) => {
    p.loop = true;
    p.muted = startMuted;
    p.timeUpdateEventInterval = 0.25;
  });
  return <PlayerView player={player} url={url} active={active} startMuted={startMuted} />;
}

/**
 * The view and controls for a player. `shared`: the app-wide live player, which
 * outlives this view (starts from its current state, sound stays as it is).
 */
export function PlayerView({
  player,
  url,
  active,
  startMuted,
  shared = false,
  initialPaused = false,
  onPausedChange,
}: {
  player: VideoPlayer;
  url: string;
  active: boolean;
  startMuted: boolean;
  shared?: boolean;
  initialPaused?: boolean;
  onPausedChange?: (paused: boolean) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const view = useRef<VideoView>(null);
  const red = useReader().mode === 'red';
  const bar = useRef<ComponentRef<typeof View>>(null);
  const barBox = useRef({ x: 0, width: 1 });
  const [muted, setMuted] = useState(shared ? player.muted : startMuted);
  // A shared player may have been paused from outside (the media notification): start from that.
  const [paused, setPaused] = useState(() => initialPaused || (shared && player.status === 'readyToPlay' && !player.playing));
  const [shown, setShown] = useState(false);
  const [full, setFull] = useState(false);
  const [speed, setSpeed] = useState(shared ? player.playbackRate : 1);
  const [sharing, setSharing] = useState(false);
  const [seeking, setSeeking] = useState<number | null>(null);
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { currentTime } = useEvent(player, 'timeUpdate', {
    currentTime: player.currentTime,
    currentLiveTimestamp: null,
    currentOffsetFromLive: null,
    bufferedPosition: 0,
  });
  const { duration } = useEvent(player, 'sourceLoad', { duration: player.duration } as SourceLoadEventPayload);
  const seekable = Number.isFinite(duration) && duration > 0;

  useEffect(() => {
    if (active && !paused) player.play();
    else player.pause();
  }, [active, paused, player]);
  useEffect(() => {
    configure(player, { muted });
  }, [muted, player]);
  // A video you listen to (sound on) goes on with another app in front, with
  // the media notification; a muted one stops there. The live player always does.
  useEffect(() => {
    if (!shared) configure(player, { staysActiveInBackground: !muted, showNowPlayingNotification: !muted });
  }, [muted, player, shared]);
  // Two sounds at once help nobody: a video turned audible pauses the live stream.
  const live = useLive();
  const quietLive = () => {
    if (!shared && live.track && !live.paused) live.setPaused(true);
  };
  useEffect(() => {
    configure(player, { playbackRate: speed });
  }, [speed, player]);
  // Controls fade out while playing; a touch on them starts the timer again.
  const [touched, setTouched] = useState(0);
  useEffect(() => {
    if (!shown || !isPlaying || seeking !== null) return;
    const timer = setTimeout(() => setShown(false), HIDE_MS);
    return () => clearTimeout(timer);
  }, [shown, isPlaying, seeking, touched]);
  const poke = () => setTouched((n) => n + 1);

  const seekTo = (pageX: number) => {
    const { x, width } = barBox.current;
    const at = Math.min(1, Math.max(0, (pageX - x) / width)) * duration;
    setSeeking(at);
    return at;
  };
  const position = seeking ?? currentTime;
  const visible = shown || !isPlaying;

  // Asks the player itself, not the last event: a late playingChange must not turn pause into play.
  const toggle = () => {
    const playing = player.playing;
    if (playing) player.pause();
    else player.play();
    setPaused(playing);
    onPausedChange?.(playing);
    if (!playing && muted && startMuted) setMuted(false);
    if (!playing && (!muted || startMuted)) quietLive();
    setShown(true);
    poke();
  };

  return (
    // Claims the touch, so the note around it does not open the thread.
    <View style={styles.video} onStartShouldSetResponder={() => true}>
      <VideoView
        ref={view}
        // A SurfaceView lies outside the window and would keep its colours in the red night mode.
        surfaceType={red ? 'textureView' : 'surfaceView'}
        player={player}
        style={StyleSheet.absoluteFill}
        nativeControls={full}
        contentFit="contain"
        fullscreenOptions={{ enable: true }}
        onFullscreenEnter={() => setFull(true)}
        onFullscreenExit={() => setFull(false)}
      />
      {/* Every tap lands here, not on the native view (its touches reach React Native unreliably): tap = pause / play. */}
      <Pressable style={StyleSheet.absoluteFill} onPress={toggle} accessibilityRole="button" accessibilityLabel={isPlaying ? 'Pause' : 'Play'} />
      {visible ? (
        <View style={styles.controls} pointerEvents="box-none">
          <Pressable
            style={[styles.bigPlay, { backgroundColor: colors.primary }]}
            hitSlop={8}
            onPress={toggle}
            accessibilityRole="button"
            accessibilityLabel={isPlaying ? 'Pause' : 'Play'}>
            <Text style={[styles.bigPlayText, { color: colors.onPrimary }, isPlaying && styles.pauseText]}>{isPlaying ? '❚❚' : '▶'}</Text>
          </Pressable>
          {/* Away from the seek bar, which needs the width. */}
          <View style={styles.top}>
            <SaveVideoButton url={url} color="#FFFFFF" style={styles.chip} onPress={poke} />
            <Pressable
              style={styles.chip}
              hitSlop={6}
              disabled={sharing}
              onPress={() => {
                // Only the video itself goes to the share sheet (downloaded first).
                setSharing(true);
                poke();
                shareMedia(url, 'video')
                  .catch(() => {})
                  .finally(() => setSharing(false));
              }}
              accessibilityRole="button"
              accessibilityLabel="Share">
              {sharing ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Icon name="share" color="#FFFFFF" size={18} />}
            </Pressable>
          </View>
          <View style={styles.bottom}>
            {seekable ? (
              <>
                <Text style={styles.time}>{clock(position)}</Text>
                <View
                  ref={bar}
                  style={styles.track}
                  onLayout={() => bar.current?.measure((_x, _y, width, _h, pageX) => (barBox.current = { x: pageX, width: width || 1 }))}
                  onStartShouldSetResponder={() => true}
                  onMoveShouldSetResponder={() => true}
                  onResponderTerminationRequest={() => false}
                  onResponderGrant={(e) => {
                    bar.current?.measure((_x, _y, width, _h, pageX) => (barBox.current = { x: pageX, width: width || 1 }));
                    seekTo(e.nativeEvent.pageX);
                  }}
                  onResponderMove={(e) => seekTo(e.nativeEvent.pageX)}
                  onResponderRelease={(e) => {
                    configure(player, { currentTime: seekTo(e.nativeEvent.pageX) });
                    setSeeking(null);
                    poke();
                  }}>
                  <View style={styles.rail}>
                    <View style={[styles.done, { width: `${(position / duration) * 100}%`, backgroundColor: colors.primary }]} />
                  </View>
                  <View style={[styles.knob, { left: `${(position / duration) * 100}%`, backgroundColor: colors.primary }]} />
                </View>
                <Text style={styles.time}>{clock(duration)}</Text>
              </>
            ) : (
              <View style={styles.grow} />
            )}
            <Pressable
              style={styles.chip}
              hitSlop={6}
              onPress={() => {
                setSpeed((v) => SPEEDS[(SPEEDS.indexOf(v) + 1) % SPEEDS.length]);
                poke();
              }}
              accessibilityRole="button"
              accessibilityLabel="Playback speed">
              <Text style={styles.chipText}>{`${speed}×`}</Text>
            </Pressable>
            <Pressable
              style={styles.chip}
              hitSlop={6}
              onPress={() => {
                if (muted) quietLive();
                setMuted(!muted);
                poke();
              }}
              accessibilityRole="button"
              accessibilityLabel={muted ? 'Sound on' : 'Sound off'}>
              <Icon name={muted ? 'muted' : 'sound'} color="#FFFFFF" size={18} />
            </Pressable>
            {/* Fullscreen is a window of its own with its own video surface: not in the red night mode. */}
            {red ? null : (
              <Pressable
                style={styles.chip}
                hitSlop={6}
                onPress={() => view.current?.enterFullscreen().catch(() => {})}
                accessibilityRole="button"
                accessibilityLabel="Fullscreen">
                <Icon name="expand" color="#FFFFFF" size={18} />
              </Pressable>
            )}
          </View>
        </View>
      ) : muted ? (
        // Hidden controls: the sound button stays, a muted video should not need two taps.
        <Pressable style={[styles.chip, styles.soundCorner]} hitSlop={10} onPress={() => {
            quietLive();
            setMuted(false);
          }}
          accessibilityRole="button" accessibilityLabel="Sound on">
          <Icon name="muted" color="#FFFFFF" size={18} />
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * A video in a note (or a live stream). With autoplay on, it loads by itself
 * and plays muted while its note is on screen; otherwise a tap starts it.
 */
export function VideoBlock({ url, poster, label, live = false }: { url: string; poster?: string; label?: string; live?: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { autoplayVideos, t } = usePreferences();
  const visible = useNoteVisible();
  const [tapped, setTapped] = useState(false);
  // With everything over Tor, videos cannot follow (the player has no proxy):
  // no autoplay, and the first tap only says that it would play directly.
  const torMode = useTorMode();
  const direct = torAvailable && torMode === 'all';
  const [warned, setWarned] = useState(false);
  // A player only exists while its note is on screen (or after a tap): a feed
  // full of videos must not keep a dozen decoders alive.
  if (tapped || (autoplayVideos && visible && !direct)) return <Player url={url} active={visible || tapped} muted={!tapped && !live} />;
  return (
    <Pressable style={styles.video} onPress={() => (direct && !warned ? setWarned(true) : setTapped(true))} accessibilityRole="button" accessibilityLabel="Play video">
      {poster ? <PosterImage uri={poster} /> : null}
      <View style={[styles.bigPlay, { backgroundColor: colors.primary }]}>
        <Text style={[styles.bigPlayText, { color: colors.onPrimary }]}>▶</Text>
      </View>
      <Text style={[styles.host, warned && styles.warn]} numberOfLines={2}>
        {warned ? t('tor.mediaDirect') : (label ?? hostOf(url))}
      </Text>
    </Pressable>
  );
}

/**
 * A live stream on its own screen, in the app-wide live player: leaving the
 * screen keeps it playing in the floating window (see media/live). It starts
 * by itself with autoplay on, unless another stream is already playing.
 */
export function LiveBlock({ track, label }: { track: LiveTrack; label?: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { autoplayVideos, t } = usePreferences();
  const live = useLive();
  const focused = useIsFocused();
  const torMode = useTorMode();
  const direct = torAvailable && torMode === 'all';
  const [warned, setWarned] = useState(false);
  const mine = live.track?.url === track.url;
  const { dock, start } = live;
  const busy = live.track !== null;

  // While this screen is in front it shows the stream itself, not the floating window.
  useEffect(() => (focused ? dock(track.url) : undefined), [focused, dock, track.url]);
  const [auto] = useState(() => autoplayVideos && !direct && !busy);
  useEffect(() => {
    if (auto) start(track);
    // Only once, when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto]);

  // Only the focused screen holds the view: the floating window takes the player when it leaves.
  // One player must never sit in two views at once (Android then lost track of
  // its views and the app crashed): the view here appears only a frame after
  // the floating window is gone.
  const docked = live.docked.includes(track.url);
  const holds = useSettled(mine && focused && docked);
  if (holds && mine && focused)
    return <PlayerView player={live.player} url={track.url} active={!live.paused} startMuted={false} shared initialPaused={live.paused} onPausedChange={live.setPaused} />;
  return (
    <Pressable style={styles.video} onPress={() => (direct && !warned ? setWarned(true) : start(track))} accessibilityRole="button" accessibilityLabel="Play video">
      {track.poster ? <PosterImage uri={track.poster} /> : null}
      <View style={[styles.bigPlay, { backgroundColor: colors.primary }]}>
        <Text style={[styles.bigPlayText, { color: colors.onPrimary }]}>▶</Text>
      </View>
      <Text style={[styles.host, warned && styles.warn]} numberOfLines={2}>
        {warned ? t('tor.mediaDirect') : (label ?? hostOf(track.url))}
      </Text>
    </Pressable>
  );
}

function PosterImage({ uri }: { uri: string }) {
  return <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" />;
}

/** An audio file in a note: one tap plays it in the app-wide player (keeps playing while scrolling). */
export function AudioBlock({ url, title, artist, artwork }: { url: string; title?: string; artist?: string; artwork?: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { track, status, play, toggle } = useAudio();
  const { t } = usePreferences();
  const current = track?.url === url;
  const torMode = useTorMode();
  const direct = torAvailable && torMode === 'all';
  const [warned, setWarned] = useState(false);
  const name = title || decodeURIComponent(url.split('/').pop()?.split('?')[0] ?? '') || hostOf(url);
  return (
    <Pressable
      style={[styles.audio, current && { borderColor: colors.primary }]}
      onPress={() => (current ? toggle() : direct && !warned ? setWarned(true) : play({ url, title: name, artist, artwork }))}
      accessibilityRole="button">
      <View style={[styles.audioPlay, { backgroundColor: colors.primary }]}>
        <Text style={[styles.audioPlayText, { color: colors.onPrimary }]}>{current && status.playing ? '❚❚' : '▶'}</Text>
      </View>
      <View style={styles.grow}>
        <Text style={styles.audioTitle} numberOfLines={2}>
          {name}
        </Text>
        <Text style={styles.audioMeta} numberOfLines={1}>
          {warned && !current ? t('tor.mediaDirect') : `${artist ? `${artist} · ` : ''}${hostOf(url)}`}
        </Text>
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    video: {
      width: '100%',
      aspectRatio: 16 / 9,
      borderRadius: 10,
      overflow: 'hidden',
      backgroundColor: '#000000',
      alignItems: 'center',
      justifyContent: 'center',
    },
    controls: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.25)' },
    bottom: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 8,
      paddingVertical: 6,
      backgroundColor: 'rgba(0,0,0,0.55)',
    },
    top: { position: 'absolute', top: 8, right: 8, flexDirection: 'row', gap: 6 },
    time: { color: '#FFFFFF', fontFamily: fonts.medium, fontSize: 11, minWidth: 30, textAlign: 'center' },
    track: { flex: 1, height: 28, justifyContent: 'center' },
    rail: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)', overflow: 'hidden' },
    done: { height: 4 },
    knob: { position: 'absolute', width: 14, height: 14, borderRadius: 7, marginLeft: -7, top: 7 },
    chip: { minWidth: 34, height: 30, paddingHorizontal: 6, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.55)' },
    chipText: { color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 12 },
    soundCorner: { position: 'absolute', top: 8, right: 8 },
    pauseText: { marginLeft: 0, fontSize: 18 },
    bigPlay: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', opacity: 0.92 },
    bigPlayText: { fontSize: 24, marginLeft: 3 },
    host: { position: 'absolute', left: 10, bottom: 8, right: 10, color: '#FFFFFF', fontFamily: fonts.medium, fontSize: 11, opacity: 0.8 },
    warn: { fontSize: 13, opacity: 1, backgroundColor: 'rgba(0,0,0,0.6)', padding: 6, borderRadius: 8, overflow: 'hidden' },
    audio: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm + 2,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      padding: space.sm + 2,
      backgroundColor: colors.surface,
    },
    audioPlay: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
    audioPlayText: { fontSize: 15, fontFamily: fonts.bold },
    grow: { flex: 1 },
    audioTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
    audioMeta: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 12 },
  }),
);
