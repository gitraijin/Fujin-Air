import { NetImage as Image } from '@/components/NetImage';
import { openLink } from '@/lib/open-link';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { getPreview, type Preview } from '@/lib/link-preview';
import { youtubeId } from '@/media/youtube';
import { relativeTime } from '@/lib/time';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, space } from '@/theme';

import { FitImage } from './FitImage';
import { YouTubeCard } from './YouTubeCard';

/**
 * A card for a link: an X post with author and text, or a page with picture, site and title.
 * `onShown` says whether a card appears (the note then hides the link itself).
 */
export function LinkPreview({ url, onShown }: { url: string; onShown?: (shown: boolean) => void }) {
  const styles = useStyles();
  const { lang, linkPreviews, youtube } = usePreferences();
  // Switched off in the settings: nothing is asked of Google, the link stays a link.
  const off = youtubeId(url) !== null && !(linkPreviews && youtube);
  const [preview, setPreview] = useState<{ url: string; data: Preview | null } | null>(null);

  useEffect(() => {
    if (off) return;
    let alive = true;
    getPreview(url).then((data) => {
      if (!alive) return;
      setPreview({ url, data });
      onShown?.(data !== null);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onShown is a new arrow on every render
  }, [url, off]);

  const data = preview?.url === url ? preview.data : null;
  if (!data || off) return null;
  const open = () => openLink(url);

  if (data.kind === 'post') {
    return (
      <Pressable style={styles.card} onPress={open} accessibilityRole="link">
        <View style={styles.postHead}>
          {data.avatar ? <Image source={{ uri: data.avatar }} style={styles.avatar} cachePolicy="memory-disk" /> : null}
          <View style={styles.grow}>
            <Text style={styles.author} numberOfLines={1}>
              {data.author}
            </Text>
            <Text style={styles.site} numberOfLines={1}>
              @{data.handle}
              {data.time ? ` · ${relativeTime(data.time, lang)}` : ''}
            </Text>
          </View>
          <Text style={styles.x}>𝕏</Text>
        </View>
        {data.text ? (
          <Text style={styles.postText} numberOfLines={8}>
            {data.text}
          </Text>
        ) : null}
        {data.image ? <FitImage uri={data.image} fallback={1.91} style={styles.image} /> : null}
      </Pressable>
    );
  }

  if (youtubeId(url)) return <YouTubeCard key={url} url={url} data={data} />;

  return (
    <Pressable style={styles.card} onPress={open} accessibilityRole="link">
      {data.image ? <FitImage uri={data.image} fallback={1.91} style={styles.image} /> : null}
      <View style={styles.text}>
        <Text style={styles.site} numberOfLines={1}>
          {data.site}
        </Text>
        <Text style={styles.title} numberOfLines={2}>
          {data.title}
        </Text>
        {data.description ? (
          <Text style={styles.description} numberOfLines={2}>
            {data.description}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    card: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.surface },
    image: { backgroundColor: colors.border },
    text: { padding: space.sm + 2, gap: 2 },
    site: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 12 },
    title: { color: colors.text, fontFamily: fonts.bold, fontSize: 14, lineHeight: 19 },
    description: { color: colors.textDim, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
    postHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm + 2, paddingBottom: 4 },
    avatar: { width: 36, height: 36, borderRadius: 18 },
    grow: { flex: 1 },
    author: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
    x: { color: colors.text, fontSize: 18 },
    postText: { color: colors.text, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, paddingHorizontal: space.sm + 2, paddingBottom: space.sm },
  }),
);
