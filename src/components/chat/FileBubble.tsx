import { Image } from 'expo-image';
import { getContentUriAsync } from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Sharing from 'expo-sharing';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { SaveVideoButton } from '@/components/SaveVideoButton';
import { openViewer } from '@/media/viewer';
import { cachedFileUri, type FileMeta, fileKind, humanSize, openFile } from '@/nostr/dm-file';
import { usePreferences } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, useTheme } from '@/theme';

/** Pictures up to this size load by themselves (like other messengers); bigger ones on a tap. */
const AUTO_BYTES = 8 * 1024 * 1024;

/** Opens a file with the app the phone has for it (PDF viewer, video player, …). */
async function openWithApp(uri: string, mime: string) {
  if (Platform.OS === 'android') {
    const content = await getContentUriAsync(uri);
    // FLAG_GRANT_READ_URI_PERMISSION
    await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: content, type: mime, flags: 1 });
    return;
  }
  await Sharing.shareAsync(uri, { mimeType: mime });
}

const ICON: Record<string, string> = { video: '🎬', audio: '🎵', pdf: '📄', file: '📎', image: '🖼️' };

/** A file in a private message: the picture itself, or a card to open the file. */
export function FileBubble({ meta, mine, onLongPress }: { meta: FileMeta; mine: boolean; onLongPress?: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const { t } = usePreferences();
  const kind = fileKind(meta.mime);
  const [uri, setUri] = useState<string | null>(() => cachedFileUri(meta));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    if (uri) return uri;
    setBusy(true);
    setError('');
    try {
      const u = await openFile(meta);
      setUri(u);
      return u;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      setBusy(false);
    }
  };

  // Pictures load by themselves (bigger ones wait for a tap).
  const auto = kind === 'image' && (meta.size ?? 0) <= AUTO_BYTES;
  useEffect(() => {
    if (!auto || cachedFileUri(meta)) return;
    let alive = true;
    openFile(meta).then(
      (u) => alive && setUri(u),
      (e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta.url, auto]);
  const loading = busy || (auto && !uri && !error);

  if (kind === 'image') {
    const ratio = meta.dim ? Math.max(0.5, Math.min(2, meta.dim.w / meta.dim.h)) : 1.33;
    return (
      <Pressable onPress={async () => { const u = await load(); if (u) openViewer([u]); }} style={[s.picture, { aspectRatio: ratio }]} onLongPress={onLongPress}>
        {uri ? (
          <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" autoplay transition={180} />
        ) : (
          <View style={s.placeholder}>
            {loading ? <ActivityIndicator color={colors.primary} /> : <Text style={s.big}>{meta.mime === 'image/gif' ? '🎞️' : '🖼️'}</Text>}
            <Text style={s.small}>{error ? t('file.failed', { message: error }) : loading ? t('file.decrypting') : `${t('file.tapToLoad')} · ${humanSize(meta.size)}`}</Text>
          </View>
        )}
        <View style={s.lock}>
          <Text style={s.lockText}>🔒</Text>
        </View>
      </Pressable>
    );
  }

  const label = meta.name ?? t(`file.kind.${kind}` as 'file.kind.file');
  return (
    <View style={[s.card, mine && s.cardMine]}>
      <Text style={s.icon}>{ICON[kind]}</Text>
      <View style={s.fill}>
        <Text style={s.name} numberOfLines={2}>
          {label}
        </Text>
        <Text style={s.small}>{[meta.mime, humanSize(meta.size), '🔒'].filter(Boolean).join(' · ')}</Text>
        {error ? <Text style={[s.small, { color: colors.danger }]}>{t('file.failed', { message: error })}</Text> : null}
        <View style={s.buttons}>
          <Pressable
            style={s.button}
            disabled={busy}
            onPress={async () => {
              const u = await load();
              if (u) await openWithApp(u, meta.mime).catch((e) => setError(e instanceof Error ? e.message : String(e)));
            }}>
            {busy ? <ActivityIndicator size="small" color={colors.primary} /> : null}
            <Text style={s.buttonText}>{t('file.open')}</Text>
          </Pressable>
          <Pressable
            style={s.button}
            disabled={busy}
            onPress={async () => {
              const u = await load();
              if (u) await Sharing.shareAsync(u, { mimeType: meta.mime }).catch(() => {});
            }}>
            <Text style={s.buttonText}>{t('file.share')}</Text>
          </Pressable>
          {kind === 'video' ? <SaveVideoButton url={uri ?? meta.url} file={load} color={colors.primary} style={s.button} /> : null}
        </View>
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    picture: { width: 240, maxWidth: '100%', borderRadius: 10, overflow: 'hidden', backgroundColor: colors.bg },
    placeholder: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 12 },
    big: { fontSize: 32 },
    lock: { position: 'absolute', right: 6, bottom: 6, backgroundColor: '#0008', borderRadius: 8, paddingHorizontal: 4 },
    lockText: { fontSize: 10 },
    card: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', padding: 8, borderRadius: 10, backgroundColor: colors.bg, minWidth: 220 },
    cardMine: { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.primary },
    icon: { fontSize: 30 },
    fill: { flex: 1, gap: 2 },
    name: { color: colors.text, fontSize: 14, fontWeight: '600' },
    small: { color: colors.textFaint, fontSize: 11, fontFamily: fonts.regular },
    buttons: { flexDirection: 'row', gap: 8, marginTop: 6 },
    button: { flexDirection: 'row', gap: 6, alignItems: 'center', borderWidth: 1, borderColor: colors.primary, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 4 },
    buttonText: { color: colors.primary, fontSize: 12, fontWeight: '600' },
  }),
);
