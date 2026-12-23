import { useIsFocused } from 'expo-router';
import { useEffect, useId, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { NetImage as Image } from '@/components/NetImage';
import type { Preview } from '@/lib/link-preview';
import { openLink } from '@/lib/open-link';
import { useLive } from '@/media/live';
import { useNoteVisible } from '@/media/visibility';
import { playYouTube, stopYouTube, useYouTubePlaying } from '@/media/youtube';
import { torAvailable, useTorMode } from '@/net/tor';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space, useTheme } from '@/theme';

import { YouTubePlayer } from './YouTubePlayer';

/**
 * A YouTube link: picture and title; a tap on the picture plays the video right
 * here, a tap on the title opens it in YouTube. It stops when its note leaves
 * the screen or another YouTube video starts.
 */
export function YouTubeCard({ url, data }: { url: string; data: Extract<Preview, { kind: 'page' }> }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = usePreferences();
  const card = useId();
  const visible = useNoteVisible();
  const focused = useIsFocused();
  const live = useLive();
  const playing = useYouTubePlaying(card);
  // The web view has no proxy: with everything over Tor the first tap only says so.
  const torMode = useTorMode();
  const direct = torAvailable && torMode === 'all';
  const [warned, setWarned] = useState(false);

  // Feeds report which notes are on screen, threads and note pages do not:
  // there `visible` is false all the time. So only leaving the screen stops.
  const wasVisible = useRef(visible);
  useEffect(() => {
    if (!focused || (wasVisible.current && !visible)) stopYouTube(card);
    wasVisible.current = visible;
  }, [focused, visible, card]);
  useEffect(() => () => stopYouTube(card), [card]);

  const play = () => {
    if (direct && !warned) return setWarned(true);
    // Two sounds at once help nobody.
    if (live.track && !live.paused) live.setPaused(true);
    playYouTube(card);
  };

  return (
    <View style={styles.card}>
      {/* Claims the touch, so the note around it does not open the thread. */}
      <View style={styles.stage} collapsable={false} onStartShouldSetResponder={() => true}>
        {playing && focused ? (
          <YouTubePlayer url={url} onGone={() => stopYouTube(card)} />
        ) : (
          <Pressable style={styles.cover} onPress={play} accessibilityRole="button" accessibilityLabel="Play video">
            {data.image ? <Image source={{ uri: data.image }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" /> : null}
            <View style={[styles.play, { backgroundColor: colors.primary }]}>
              <Text style={[styles.playText, { color: colors.onPrimary }]}>▶</Text>
            </View>
            {warned ? <Text style={styles.warn}>{t('tor.mediaDirect')}</Text> : null}
          </Pressable>
        )}
      </View>
      <Pressable style={styles.text} onPress={() => openLink(url)} accessibilityRole="link">
        <Text style={styles.site} numberOfLines={1}>
          {data.description ? `YouTube · ${data.description}` : 'YouTube'}
        </Text>
        <Text style={styles.title} numberOfLines={2}>
          {data.title}
        </Text>
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    card: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.surface },
    stage: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000000' },
    cover: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    play: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', opacity: 0.92 },
    playText: { fontSize: 24, marginLeft: 3 },
    warn: {
      position: 'absolute',
      left: 10,
      right: 10,
      bottom: 8,
      padding: 6,
      borderRadius: 8,
      overflow: 'hidden',
      color: '#FFFFFF',
      backgroundColor: 'rgba(0,0,0,0.6)',
      fontFamily: fonts.medium,
      fontSize: 13,
    },
    text: { padding: space.sm + 2, gap: 2 },
    site: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 12 },
    title: { color: colors.text, fontFamily: fonts.bold, fontSize: 14, lineHeight: 19 },
  }),
);
