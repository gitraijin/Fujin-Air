import * as DocumentPicker from 'expo-document-picker';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { AnimatedEmoji } from '@/components/chat/AnimatedEmoji';
import { Sheet } from '@/components/Sheet';
import { type GifHit, searchGifs } from '@/nostr/gif-search';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, useTheme } from '@/theme';

/** A file picked on the phone, not yet encrypted or sent. */
export type Picked = { uri: string; mime: string; name?: string; size?: number; dim?: { w: number; h: number } };

type Tab = 'menu' | 'gif' | 'emoji';

const EMOJI_GROUPS: string[][] = [
  ['❤️', '😂', '👍', '🔥', '🎉', '👋', '😍', '🥰'],
  ['😮', '😢', '😭', '🤯', '😱', '🙈', '🤣', '😅'],
  ['🚀', '⚡', '✨', '💯', '✅', '👏', '🙌', '💪'],
  ['🌀', '🌍', '🪐', '💜', '💖', '🫶', '🥳', '🍾'],
];
const GIF_CHIPS = ['love', 'cat', 'dog', 'happy', 'dance', 'yes', 'no', 'lol', 'wow', 'party'];

/**
 * The "+" next to the input, like other messengers: photo or video from the
 * gallery, any file (PDF, …), a GIF from the search, or an animated emoji.
 */
export function AttachSheet({
  onClose,
  onPick,
  onGif,
  onEmoji,
}: {
  onClose: () => void;
  onPick: (file: Picked) => void;
  onGif: (gif: GifHit) => void;
  onEmoji: (emoji: string) => void;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const { t } = usePreferences();
  const [tab, setTab] = useState<Tab>('menu');
  const [query, setQuery] = useState('');
  const [gifs, setGifs] = useState<GifHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const asked = useRef(0);

  const search = async (q: string) => {
    const word = q.trim();
    const n = ++asked.current;
    setSearching(true);
    setError('');
    try {
      const hits = await searchGifs(word);
      if (n === asked.current) setGifs(hits);
    } catch (e) {
      if (n === asked.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (n === asked.current) setSearching(false);
    }
  };

  const gallery = async (close: () => void) => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 0.85, allowsMultipleSelection: false });
    const a = res.canceled ? null : res.assets[0];
    if (!a) return;
    close();
    onPick({
      uri: a.uri,
      mime: a.mimeType ?? (a.type === 'video' ? 'video/mp4' : 'image/jpeg'),
      name: a.fileName ?? undefined,
      size: a.fileSize ?? undefined,
      dim: a.width && a.height ? { w: a.width, h: a.height } : undefined,
    });
  };
  const document = async (close: () => void) => {
    const res = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
    const a = res.canceled ? null : res.assets[0];
    if (!a) return;
    close();
    onPick({ uri: a.uri, mime: a.mimeType ?? 'application/octet-stream', name: a.name, size: a.size ?? undefined });
  };

  return (
    <Sheet title={tab === 'gif' ? t('attach.gif') : tab === 'emoji' ? t('attach.emoji') : t('attach.title')} onClose={onClose}>
      {(close) =>
        tab === 'menu' ? (
          <View style={s.grid}>
            <Tile icon="🖼️" label={t('attach.gallery')} onPress={() => gallery(close)} />
            <Tile icon="📄" label={t('attach.file')} onPress={() => document(close)} />
            <Tile
              icon="🎞️"
              label={t('attach.gif')}
              onPress={() => {
                setTab('gif');
                if (gifs === null) void search('');
              }}
            />
            <Tile icon="😀" label={t('attach.emoji')} onPress={() => setTab('emoji')} />
            <Text style={s.hint}>{t('attach.hint')}</Text>
          </View>
        ) : tab === 'gif' ? (
          <View style={s.gifBox}>
            <TextInput
              style={s.search}
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={() => search(query)}
              placeholder={t('attach.gifSearch')}
              placeholderTextColor={colors.textFaint}
              returnKeyType="search"
              autoCapitalize="none"
            />
            <View style={s.chips}>
              {GIF_CHIPS.map((c) => (
                <Pressable
                  key={c}
                  style={s.chip}
                  onPress={() => {
                    setQuery(c);
                    void search(c);
                  }}>
                  <Text style={s.chipText}>{c}</Text>
                </Pressable>
              ))}
            </View>
            {searching ? <ActivityIndicator color={colors.primary} style={s.spin} /> : null}
            {error ? <Text style={s.hint}>{error}</Text> : null}
            {gifs && !gifs.length && !searching ? <Text style={s.hint}>{t('attach.gifNone')}</Text> : null}
            <View style={s.gifGrid}>
              {(gifs ?? []).map((g) => (
                <Pressable
                  key={g.url}
                  style={s.gif}
                  onPress={() => {
                    close();
                    onGif(g);
                  }}>
                  <Image source={{ uri: g.thumb ?? g.url }} style={StyleSheet.absoluteFill} contentFit="cover" autoplay />
                </Pressable>
              ))}
            </View>
            <Text style={s.hint}>{t('attach.gifPrivacy')}</Text>
          </View>
        ) : (
          <View style={s.emojiBox}>
            {EMOJI_GROUPS.map((row, r) => (
              <View key={r} style={s.emojiRow}>
                {row.map((e, i) => (
                  <Pressable
                    key={e}
                    style={s.emoji}
                    onPress={() => {
                      close();
                      onEmoji(e);
                    }}>
                    <AnimatedEmoji emoji={e} size={30} delay={(r * 8 + i) * 120} />
                  </Pressable>
                ))}
              </View>
            ))}
            <Text style={s.hint}>{t('attach.emojiHint')}</Text>
          </View>
        )
      }
    </Sheet>
  );
}

function Tile({ icon, label, onPress }: { icon: string; label: string; onPress: () => void }) {
  const s = useStyles();
  return (
    <Pressable style={({ pressed }) => [s.tile, pressed && s.tilePressed]} onPress={onPress}>
      <Text style={s.tileIcon}>{icon}</Text>
      <Text style={s.tileLabel}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingBottom: 8 },
    tile: { width: '47%', flexGrow: 1, alignItems: 'center', gap: 6, paddingVertical: 16, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    tilePressed: { borderColor: colors.primary, transform: [{ scale: 0.97 }] },
    tileIcon: { fontSize: 30 },
    tileLabel: { color: colors.text, fontSize: 14, fontWeight: '600' },
    hint: { color: colors.textFaint, fontSize: 11, fontFamily: fonts.regular, width: '100%', marginTop: 6 },
    gifBox: { gap: 8, paddingBottom: 8 },
    search: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, color: colors.text, fontSize: 15 },
    // A wrapping row: a horizontal ScrollView inside the sheet's ScrollView hid everything below it on Android.
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 },
    chipText: { color: colors.textDim, fontSize: 12 },
    spin: { marginVertical: 8 },
    gifGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    gif: { width: '31.5%', aspectRatio: 1, borderRadius: 8, overflow: 'hidden', backgroundColor: colors.surface },
    emojiBox: { gap: 8, paddingBottom: 8 },
    emojiRow: { flexDirection: 'row', justifyContent: 'space-between' },
    emoji: { width: 40, height: 46, alignItems: 'center', justifyContent: 'center' },
  }),
);
